/**
 * End-to-End Encryption & Protected Local Storage for NEXUS Hybrid Free Chat
 * - Transport session encryption: ECDH P-256 key exchange -> AES-256-GCM per peer session
 * - Integrity & Safety verification: SHA-256 fingerprint over sorted ECDH public keys (6-char SAS + 8-char ID)
 * - At-rest protection: IndexedDB non-extractable AES-256-GCM CryptoKey wraps local caches & offline queues
 */

const KEYSTORE_DB_NAME = 'nexus_keystore_db';
const KEYSTORE_STORE = 'device_keys';
const ENVELOPE_VERSION = 2;

export interface NearbyIdentitySession {
  uid: string;
  ecdhKeyPair: CryptoKeyPair;
  ecdhPublicJwk: JsonWebKey;
  identityFingerprint: string;
}

export interface EncryptedLocalEnvelope {
  v: number;
  enc: 'aes-gcm';
  iv: string;
  ct: string;
}

const sessionCache = new Map<string, NearbyIdentitySession>();
const localStorageKeyCache = new Map<string, CryptoKey>();
let keystorePromise: Promise<IDBDatabase | null> | null = null;

export function isWebCryptoAvailable(): boolean {
  return Boolean(
    typeof globalThis !== 'undefined' &&
      globalThis.crypto &&
      globalThis.crypto.subtle &&
      typeof globalThis.crypto.getRandomValues === 'function'
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function canonicalizeJwk(jwk: JsonWebKey): string {
  return `${jwk.kty || ''}|${jwk.crv || ''}|${jwk.x || ''}|${jwk.y || ''}`;
}

export async function computeKeyFingerprint(jwk: JsonWebKey): Promise<string> {
  if (!isWebCryptoAvailable()) return 'UNVERIFIED';
  const encoded = new TextEncoder().encode(canonicalizeJwk(jwk));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 4)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

export async function computePairSafetyFingerprint(
  jwkA: JsonWebKey,
  jwkB: JsonWebKey
): Promise<string> {
  if (!isWebCryptoAvailable()) return 'NO-CRYPTO';
  const parts = [canonicalizeJwk(jwkA), canonicalizeJwk(jwkB)].sort();
  const encoded = new TextEncoder().encode(parts.join('::'));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  const bytes = new Uint8Array(digest);
  const digits = ((bytes[0] << 16) | (bytes[1] << 8) | bytes[2]) % 1_000_000;
  return String(digits).padStart(6, '0');
}

export async function getOrCreateIdentitySession(uid: string): Promise<NearbyIdentitySession> {
  const cleanUid = uid || 'anon';
  const existing = sessionCache.get(cleanUid);
  if (existing) return existing;

  if (!isWebCryptoAvailable()) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }

  const ecdhKeyPair = await globalThis.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey', 'deriveBits']
  );
  const ecdhPublicJwk = await globalThis.crypto.subtle.exportKey('jwk', ecdhKeyPair.publicKey);
  const identityFingerprint = await computeKeyFingerprint(ecdhPublicJwk);

  const session: NearbyIdentitySession = {
    uid: cleanUid,
    ecdhKeyPair,
    ecdhPublicJwk,
    identityFingerprint,
  };
  sessionCache.set(cleanUid, session);
  return session;
}

export async function derivePeerSharedKey(
  myPrivKey: CryptoKey,
  myPubJwk: JsonWebKey,
  peerPubJwk: JsonWebKey
): Promise<{ aesKey: CryptoKey; safetyCode: string }> {
  if (!isWebCryptoAvailable()) {
    throw new Error('Web Crypto API is unavailable.');
  }
  const peerCryptoPub = await globalThis.crypto.subtle.importKey(
    'jwk',
    peerPubJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    []
  );
  const rawBits = await globalThis.crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerCryptoPub },
    myPrivKey,
    256
  );

  // Domain-separated HKDF-like SHA-256 key derivation with sorted pair binding
  const sortedKeys = [canonicalizeJwk(myPubJwk), canonicalizeJwk(peerPubJwk)].sort().join('|');
  const domainInput = new TextEncoder().encode(`nexus-nearby-v2|${sortedKeys}`);
  const combined = new Uint8Array(rawBits.byteLength + domainInput.byteLength);
  combined.set(new Uint8Array(rawBits), 0);
  combined.set(domainInput, rawBits.byteLength);
  const sessionMaterial = await globalThis.crypto.subtle.digest('SHA-256', combined);

  const aesKey = await globalThis.crypto.subtle.importKey(
    'raw',
    sessionMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  const safetyCode = await computePairSafetyFingerprint(myPubJwk, peerPubJwk);
  return { aesKey, safetyCode };
}

export async function encryptNearbyText(
  aesKey: CryptoKey,
  plaintext: string,
  aad: string
): Promise<{ iv: string; ciphertext: string }> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encodedText = new TextEncoder().encode(plaintext);
  const additionalData = new TextEncoder().encode(aad);

  const encryptedBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData },
    aesKey,
    encodedText
  );

  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuf)),
  };
}

export async function decryptNearbyText(
  aesKey: CryptoKey,
  ivB64: string,
  ciphertextB64: string,
  aad: string
): Promise<string> {
  const iv = base64ToBytes(ivB64);
  const ciphertext = base64ToBytes(ciphertextB64);
  const additionalData = new TextEncoder().encode(aad);

  const decryptedBuf = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(iv),
      additionalData,
    },
    aesKey,
    new Uint8Array(ciphertext)
  );
  return new TextDecoder().decode(decryptedBuf);
}

// ============================================================
// PROTECTED LOCAL STORAGE (IndexedDB Non-Extractable Master Key)
// ============================================================

function openKeystore(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (keystorePromise) return keystorePromise;

  keystorePromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(KEYSTORE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KEYSTORE_STORE)) {
          db.createObjectStore(KEYSTORE_STORE, { keyPath: 'uid' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return keystorePromise;
}

async function getOrCreateLocalStorageKey(uid: string): Promise<CryptoKey | null> {
  if (!isWebCryptoAvailable()) return null;
  const cached = localStorageKeyCache.get(uid);
  if (cached) return cached;

  const db = await openKeystore();
  if (db) {
    const existing = await new Promise<CryptoKey | null>((resolve) => {
      try {
        const tx = db.transaction(KEYSTORE_STORE, 'readonly');
        const req = tx.objectStore(KEYSTORE_STORE).get(uid);
        req.onsuccess = () => {
          const row = req.result as { key?: CryptoKey } | undefined;
          resolve(row?.key || null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (existing) {
      localStorageKeyCache.set(uid, existing);
      return existing;
    }
  }

  // Non-extractable AES-256-GCM key stored as a structured CryptoKey handle in IndexedDB
  const key = await globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  localStorageKeyCache.set(uid, key);

  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(KEYSTORE_STORE, 'readwrite');
        tx.objectStore(KEYSTORE_STORE).put({ uid, key, createdAtMs: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  return key;
}

export function isEncryptedLocalEnvelope(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as Partial<EncryptedLocalEnvelope>;
    return Boolean(
      parsed &&
        parsed.v === ENVELOPE_VERSION &&
        parsed.enc === 'aes-gcm' &&
        typeof parsed.iv === 'string' &&
        typeof parsed.ct === 'string'
    );
  } catch {
    return false;
  }
}

export async function encryptLocalJson(uid: string, value: unknown): Promise<string> {
  const plain = JSON.stringify(value);
  const key = await getOrCreateLocalStorageKey(uid);
  if (!key || !isWebCryptoAvailable()) {
    return plain;
  }
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode(`nexus-local:${uid}`);
  const ctBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    key,
    new TextEncoder().encode(plain)
  );
  const env: EncryptedLocalEnvelope = {
    v: ENVELOPE_VERSION,
    enc: 'aes-gcm',
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
  };
  return JSON.stringify(env);
}

export async function decryptLocalJson<T>(uid: string, raw: string | null): Promise<T | null> {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<EncryptedLocalEnvelope> | T;
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as Partial<EncryptedLocalEnvelope>).v === ENVELOPE_VERSION &&
      (parsed as Partial<EncryptedLocalEnvelope>).enc === 'aes-gcm' &&
      typeof (parsed as Partial<EncryptedLocalEnvelope>).iv === 'string' &&
      typeof (parsed as Partial<EncryptedLocalEnvelope>).ct === 'string'
    ) {
      const env = parsed as EncryptedLocalEnvelope;
      const key = await getOrCreateLocalStorageKey(uid);
      if (!key || !isWebCryptoAvailable()) return null;
      const aad = new TextEncoder().encode(`nexus-local:${uid}`);
      const ptBuf = await globalThis.crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: new Uint8Array(base64ToBytes(env.iv)),
          additionalData: aad,
        },
        key,
        new Uint8Array(base64ToBytes(env.ct))
      );
      return JSON.parse(new TextDecoder().decode(ptBuf)) as T;
    }
    // Seamless migration path from unencrypted legacy JSON
    return parsed as T;
  } catch {
    return null;
  }
}
