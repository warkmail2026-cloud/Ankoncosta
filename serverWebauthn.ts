import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  createFirebaseCustomToken,
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  hasFirebaseServiceAccountConfigured,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const WEBAUTHN_INDEX_FILE = getServerDataFilePath('.webauthn-index.json', __dirname);

export type WebAuthnPurpose = 'register' | 'assert';

export interface WebAuthnIndexedCredential {
  credHash: string;
  uid: string;
  emailHash?: string;
  credentialIdB64: string;
  publicKeyB64: string;
  rpId: string;
  label: string;
  authenticatorType: 'platform' | 'cross-platform';
  transports: string[];
  signCount: number;
  active: boolean;
  createdAtMs: number;
  lastUsedAtMs?: number;
}

interface ChallengeRecord {
  challengeId: string;
  challenge: string;
  uid: string;
  purpose: WebAuthnPurpose;
  origin: string;
  rpId: string;
  expiresAtMs: number;
}

const CHALLENGE_TTL_MS = 120_000;
const MAX_ACTIVE_CHALLENGES = 5000;
const challengeStore = new Map<string, ChallengeRecord>();
const consumedChallengeIds = new Map<string, number>();

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');

function getWebAuthnChallengeHmacKey(): string {
  const configured =
    process.env.WEBAUTHN_CHALLENGE_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.GEMINI_API_KEY ||
    EPHEMERAL_FALLBACK_KEY;
  return crypto
    .createHash('sha256')
    .update(`nexus-webauthn-hmac:${configured}`)
    .digest('hex');
}

function signChallengeToken(record: Omit<ChallengeRecord, 'challengeId'> & { id: string }): string {
  const payloadB64 = Buffer.from(JSON.stringify(record), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getWebAuthnChallengeHmacKey())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySignedChallengeToken(token: string): ChallengeRecord | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  if (!payloadB64 || !sigB64) return null;
  const expectedSig = crypto
    .createHmac('sha256', getWebAuthnChallengeHmacKey())
    .update(payloadB64)
    .digest('base64url');
  const bufA = Buffer.from(sigB64, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      id?: string;
      challenge?: string;
      uid?: string;
      purpose?: WebAuthnPurpose;
      origin?: string;
      rpId?: string;
      expiresAtMs?: number;
    };
    if (
      !parsed.id ||
      !parsed.challenge ||
      !parsed.uid ||
      (parsed.purpose !== 'register' && parsed.purpose !== 'assert') ||
      !parsed.origin ||
      !parsed.rpId ||
      typeof parsed.expiresAtMs !== 'number'
    ) {
      return null;
    }
    return {
      challengeId: parsed.id,
      challenge: parsed.challenge,
      uid: parsed.uid,
      purpose: parsed.purpose,
      origin: parsed.origin,
      rpId: parsed.rpId,
      expiresAtMs: parsed.expiresAtMs,
    };
  } catch {
    return null;
  }
}

function getFirebaseProjectId(): string {
  return readFirebaseAppletConfig(__dirname).projectId;
}

let cachedCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function fetchGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCerts.expiresAtMs) {
    return cachedCerts.certs;
  }
  const url =
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) {
      if (cachedCerts) return cachedCerts.certs;
      throw new Error('Unable to fetch authentication verification certificates.');
    }
    const certs = (await res.json()) as Record<string, string>;
    const cc = res.headers.get('cache-control') || '';
    const maxAgeMatch = cc.match(/max-age=(\d+)/i);
    const maxAgeMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3_600_000;
    cachedCerts = { certs, expiresAtMs: now + maxAgeMs };
    return certs;
  } catch (err) {
    if (cachedCerts) return cachedCerts.certs;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Timed out fetching Firebase verification certificates.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function warmGoogleSecureTokenCerts(): Promise<void> {
  try {
    await fetchGoogleSecureTokenCerts(false);
  } catch {
    // Non-fatal background warm-up; verifyFirebaseBearerToken will retry on demand
  }
}

function decodeJwtPart<T>(b64url: string): T {
  const json = Buffer.from(b64url, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

const TOKEN_CACHE_MAX_ENTRIES = 1000;
const verifiedTokenCache = new Map<
  string,
  { uid: string; email?: string; emailVerified?: boolean; expiresAtMs: number }
>();

function pruneVerifiedTokenCache(now: number): void {
  for (const [k, entry] of verifiedTokenCache.entries()) {
    if (entry.expiresAtMs <= now) {
      verifiedTokenCache.delete(k);
    }
  }
  if (verifiedTokenCache.size > TOKEN_CACHE_MAX_ENTRIES) {
    const excess = verifiedTokenCache.size - TOKEN_CACHE_MAX_ENTRIES;
    let removed = 0;
    for (const k of verifiedTokenCache.keys()) {
      verifiedTokenCache.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
  options?: { allowedProjectIds?: string[] }
): Promise<{ uid: string; email?: string; emailVerified?: boolean }> {
  const bearerMatch = typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
  if (!bearerMatch || !bearerMatch[1].trim()) {
    throw new Error('Missing Firebase authentication token.');
  }
  const token = bearerMatch[1].trim();
  const primaryProjectId = getFirebaseProjectId();
  const allowedList = (
    options?.allowedProjectIds && options.allowedProjectIds.length > 0
      ? options.allowedProjectIds
      : [primaryProjectId]
  )
    .map((p) => String(p || '').trim())
    .filter(Boolean);
  const uniqueAllowed = Array.from(new Set(allowedList)).sort();
  if (uniqueAllowed.length === 0) {
    throw new Error('Server Firebase project configuration is missing.');
  }
  const tokenDigest = crypto
    .createHash('sha256')
    .update(`${uniqueAllowed.join('|')}::${token}`)
    .digest('base64url');
  const nowMs = Date.now();
  const cached = verifiedTokenCache.get(tokenDigest);
  if (cached && nowMs < cached.expiresAtMs) {
    return { uid: cached.uid, email: cached.email, emailVerified: cached.emailVerified };
  }
  if (cached) {
    verifiedTokenCache.delete(tokenDigest);
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeJwtPart<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeJwtPart<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid authentication token signature algorithm.');
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (typeof payload.exp !== 'number' || payload.exp + 30 < nowSec) {
    throw new Error('Authentication session expired. Please refresh and sign in again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat - 300 > nowSec) {
    throw new Error('Authentication token issued-at timestamp is invalid.');
  }
  const aud = String(payload.aud || '').trim();
  if (!aud || !uniqueAllowed.includes(aud)) {
    throw new Error('Authentication token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${aud}`) {
    throw new Error('Authentication token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Authentication token subject missing.');
  }

  let certs = await fetchGoogleSecureTokenCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGoogleSecureTokenCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('Authentication signing certificate not recognized.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBytes = Buffer.from(sigB64, 'base64url');
  const validSig = verifier.verify(pem, sigBytes);
  if (!validSig) {
    throw new Error('Invalid authentication token signature.');
  }

  const result = {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: Boolean(payload.email_verified),
  };
  const cacheUntilMs = Math.min(nowMs + 120_000, payload.exp * 1000 - 15_000);
  if (cacheUntilMs > nowMs + 5_000) {
    if (verifiedTokenCache.size >= TOKEN_CACHE_MAX_ENTRIES) {
      pruneVerifiedTokenCache(nowMs);
    }
    verifiedTokenCache.set(tokenDigest, {
      uid: result.uid,
      email: result.email,
      emailVerified: result.emailVerified,
      expiresAtMs: cacheUntilMs,
    });
  }

  return result;
}

function pruneExpiredChallenges(): void {
  const now = Date.now();
  for (const [id, entry] of challengeStore.entries()) {
    if (entry.expiresAtMs <= now) {
      challengeStore.delete(id);
    }
  }
  for (const [id, expMs] of consumedChallengeIds.entries()) {
    if (expMs <= now) {
      consumedChallengeIds.delete(id);
    }
  }
  if (challengeStore.size > MAX_ACTIVE_CHALLENGES) {
    const excess = challengeStore.size - MAX_ACTIVE_CHALLENGES;
    let deleted = 0;
    for (const key of challengeStore.keys()) {
      challengeStore.delete(key);
      deleted += 1;
      if (deleted >= excess) break;
    }
  }
}

export const PRODUCTION_WEBAUTHN_RP_ID = 'nexuschatporbd.netlify.app';
export const PRODUCTION_WEBAUTHN_ORIGIN = `https://${PRODUCTION_WEBAUTHN_RP_ID}`;

export function getPublicWebAuthnConfig(reqOrigin?: string): {
  ok: true;
  productionRpId: string;
  productionOrigin: string;
  configuredRpId: string;
  requestOrigin: string | null;
  isProductionHost: boolean;
  passwordlessSignInReady: boolean;
  challengeSecretConfigured: boolean;
} {
  const configuredRpId = (process.env.WEBAUTHN_RP_ID || PRODUCTION_WEBAUTHN_RP_ID)
    .trim()
    .toLowerCase();
  let host = '';
  if (reqOrigin) {
    try {
      host = new URL(reqOrigin).hostname.toLowerCase();
    } catch {
      host = '';
    }
  }
  const isProductionHost =
    host === PRODUCTION_WEBAUTHN_RP_ID || host.endsWith(`.${PRODUCTION_WEBAUTHN_RP_ID}`);
  const appUrlRaw = (process.env.APP_URL || '').trim().replace(/\/$/, '');
  let productionOrigin = PRODUCTION_WEBAUTHN_ORIGIN;
  if (appUrlRaw.startsWith('https://')) {
    try {
      const appHost = new URL(appUrlRaw).hostname.toLowerCase();
      const isPreviewHost =
        appHost === 'aistudio.google.com' ||
        appHost.endsWith('.aistudio.google.com') ||
        appHost.endsWith('.run.app');
      if (
        !isPreviewHost &&
        (appHost === configuredRpId || appHost.endsWith(`.${configuredRpId}`))
      ) {
        productionOrigin = appUrlRaw;
      }
    } catch {
      productionOrigin = PRODUCTION_WEBAUTHN_ORIGIN;
    }
  }
  return {
    ok: true,
    productionRpId: PRODUCTION_WEBAUTHN_RP_ID,
    productionOrigin,
    configuredRpId,
    requestOrigin: reqOrigin || null,
    isProductionHost,
    passwordlessSignInReady: hasFirebaseServiceAccountConfigured(),
    challengeSecretConfigured: Boolean(
      (
        process.env.WEBAUTHN_CHALLENGE_SECRET ||
        process.env.SESSION_SECRET ||
        process.env.GEMINI_API_KEY ||
        ''
      ).trim()
    ),
  };
}

export function validateOriginAndRpId(originRaw: string, rpIdRaw: string, reqOriginHeader?: string): {
  origin: string;
  rpId: string;
} {
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originRaw);
  } catch {
    throw new Error('Invalid application origin.');
  }

  const isLocalhost =
    parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1';
  const isCapacitorOrigin =
    parsedOrigin.protocol === 'capacitor:' ||
    parsedOrigin.protocol === 'ionic:' ||
    parsedOrigin.origin === 'https://appassets.androidplatform.net';
  if (
    parsedOrigin.protocol !== 'https:' &&
    !isCapacitorOrigin &&
    !(isLocalhost && parsedOrigin.protocol === 'http:')
  ) {
    throw new Error('Passkeys require a secure HTTPS origin.');
  }

  if (reqOriginHeader) {
    try {
      const headerUrl = new URL(reqOriginHeader);
      if (headerUrl.origin !== parsedOrigin.origin) {
        throw new Error('Origin mismatch between request header and WebAuthn payload.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Origin mismatch')) throw err;
      throw new Error('Invalid request origin.');
    }
  }

  const host = parsedOrigin.hostname.toLowerCase();
  const envRpId = (process.env.WEBAUTHN_RP_ID || '').trim().toLowerCase();
  const requestedRpId = (rpIdRaw || host).trim().toLowerCase();
  // Never allow aistudio.google.com as the passkey RP ID
  if (
    requestedRpId === 'aistudio.google.com' ||
    requestedRpId.endsWith('.aistudio.google.com')
  ) {
    throw new Error(
      'Passkeys cannot be registered inside the embedded AI Studio preview frame. Open this same app directly in its own Chrome tab to register a Passkey.'
    );
  }
  const rpId =
    envRpId && (host === envRpId || host.endsWith(`.${envRpId}`)) ? envRpId : requestedRpId;
  const validRp = rpId === host || (host.endsWith(`.${rpId}`) && rpId.includes('.'));
  if (!validRp) {
    throw new Error('RP ID does not match the current domain.');
  }

  return { origin: parsedOrigin.origin, rpId };
}

export function issueWebAuthnChallenge(params: {
  uid: string;
  purpose: WebAuthnPurpose;
  origin: string;
  rpId: string;
  reqOriginHeader?: string;
}): { challengeId: string; challenge: string; rpId: string; origin: string; expiresAtMs: number } {
  pruneExpiredChallenges();
  const { origin, rpId } = validateOriginAndRpId(params.origin, params.rpId, params.reqOriginHeader);
  const nonceId = crypto.randomUUID();
  const challenge = crypto.randomBytes(32).toString('base64url');
  const expiresAtMs = Date.now() + CHALLENGE_TTL_MS;
  const challengeId = signChallengeToken({
    id: nonceId,
    challenge,
    uid: params.uid,
    purpose: params.purpose,
    origin,
    rpId,
    expiresAtMs,
  });

  challengeStore.set(challengeId, {
    challengeId: nonceId,
    challenge,
    uid: params.uid,
    purpose: params.purpose,
    origin,
    rpId,
    expiresAtMs,
  });

  return { challengeId, challenge, rpId, origin, expiresAtMs };
}

function consumeWebAuthnChallenge(
  challengeId: string,
  uid: string,
  expectedPurpose: WebAuthnPurpose
): ChallengeRecord {
  pruneExpiredChallenges();
  let entry = challengeStore.get(challengeId);
  if (entry) {
    challengeStore.delete(challengeId);
    consumedChallengeIds.set(entry.challengeId, entry.expiresAtMs);
  } else {
    const signedEntry = verifySignedChallengeToken(challengeId);
    if (signedEntry) {
      if (consumedChallengeIds.has(signedEntry.challengeId)) {
        throw new Error('Verification challenge has already been used. Please try again.');
      }
      consumedChallengeIds.set(signedEntry.challengeId, signedEntry.expiresAtMs);
      entry = signedEntry;
    }
  }
  if (!entry) {
    throw new Error('Verification challenge expired or already used. Please try again.');
  }
  if (entry.uid !== uid || entry.purpose !== expectedPurpose) {
    throw new Error('Verification challenge does not belong to this session.');
  }
  if (Date.now() > entry.expiresAtMs) {
    throw new Error('Verification challenge expired. Please try again.');
  }
  return entry;
}

function normalizeBase64Url(value: string): string {
  return String(value || '')
    .trim()
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ============================================================
// MINIMAL DETERMINISTIC CBOR DECODER FOR WEBAUTHN ATTESTATION
// ============================================================
interface CborCursor {
  buf: Uint8Array;
  pos: number;
}

function readCborLength(c: CborCursor, addl: number): number {
  if (addl < 24) return addl;
  if (addl === 24) {
    const v = c.buf[c.pos];
    c.pos += 1;
    return v;
  }
  if (addl === 25) {
    const v = (c.buf[c.pos] << 8) | c.buf[c.pos + 1];
    c.pos += 2;
    return v;
  }
  if (addl === 26) {
    const v =
      ((c.buf[c.pos] << 24) >>> 0) +
      (c.buf[c.pos + 1] << 16) +
      (c.buf[c.pos + 2] << 8) +
      c.buf[c.pos + 3];
    c.pos += 4;
    return v;
  }
  throw new Error('Unsupported CBOR integer length.');
}

function decodeCborValue(c: CborCursor): unknown {
  if (c.pos >= c.buf.length) throw new Error('Unexpected end of CBOR payload.');
  const initial = c.buf[c.pos];
  c.pos += 1;
  const major = initial >> 5;
  const addl = initial & 0x1f;

  if (major === 0) {
    return readCborLength(c, addl);
  }
  if (major === 1) {
    return -1 - readCborLength(c, addl);
  }
  if (major === 2) {
    const len = readCborLength(c, addl);
    const slice = c.buf.slice(c.pos, c.pos + len);
    c.pos += len;
    return slice;
  }
  if (major === 3) {
    const len = readCborLength(c, addl);
    const slice = c.buf.slice(c.pos, c.pos + len);
    c.pos += len;
    return Buffer.from(slice).toString('utf8');
  }
  if (major === 4) {
    const len = readCborLength(c, addl);
    const arr: unknown[] = [];
    for (let i = 0; i < len; i++) arr.push(decodeCborValue(c));
    return arr;
  }
  if (major === 5) {
    const len = readCborLength(c, addl);
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < len; i++) {
      const k = decodeCborValue(c);
      const v = decodeCborValue(c);
      map.set(k, v);
    }
    return map;
  }
  if (major === 7) {
    if (addl === 20) return false;
    if (addl === 21) return true;
    if (addl === 22 || addl === 23) return null;
  }
  throw new Error(`Unsupported CBOR major type ${major}.`);
}

function derLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  if (len <= 0xff) return Buffer.from([0x81, len]);
  return Buffer.from([0x82, (len >> 8) & 0xff, len & 0xff]);
}

function derSequence(parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([0x30]), derLength(body.length), body]);
}

function derBitString(bytes: Buffer): Buffer {
  const payload = Buffer.concat([Buffer.from([0x00]), bytes]);
  return Buffer.concat([Buffer.from([0x03]), derLength(payload.length), payload]);
}

function derInteger(unsignedBytes: Buffer): Buffer {
  let b = unsignedBytes;
  while (b.length > 1 && b[0] === 0 && (b[1] & 0x80) === 0) {
    b = b.subarray(1);
  }
  if (b[0] & 0x80) {
    b = Buffer.concat([Buffer.from([0x00]), b]);
  }
  return Buffer.concat([Buffer.from([0x02]), derLength(b.length), b]);
}

function coseKeyToSpkiDer(coseMap: Map<unknown, unknown>): Buffer {
  const kty = Number(coseMap.get(1));
  if (kty === 1) {
    // OKP Ed25519 (-1: crv=6, -2: x 32-byte key)
    const crv = Number(coseMap.get(-1));
    const x = coseMap.get(-2);
    if (crv !== 6 || !(x instanceof Uint8Array) || x.length !== 32) {
      throw new Error('Only Ed25519 OKP keys are supported for EdDSA passkeys.');
    }
    // OID 1.3.101.112 (id-Ed25519) SPKI header + 32-byte raw public key
    const edPrefix = Buffer.from('302a300506032b6570032100', 'hex');
    return Buffer.concat([edPrefix, Buffer.from(x)]);
  }
  if (kty === 2) {
    // EC2 P-256 (-1: crv=1, -2: x, -3: y)
    const crv = Number(coseMap.get(-1));
    const x = coseMap.get(-2);
    const y = coseMap.get(-3);
    if (crv !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array)) {
      throw new Error('Only EC2 P-256 keys are supported for ECDSA passkeys.');
    }
    const padTo32 = (coord: Uint8Array): Buffer => {
      const b = Buffer.from(coord);
      if (b.length === 32) return b;
      if (b.length > 32) return b.subarray(b.length - 32);
      return Buffer.concat([Buffer.alloc(32 - b.length, 0), b]);
    };
    const uncompressed = Buffer.concat([Buffer.from([0x04]), padTo32(x), padTo32(y)]);
    // OID 1.2.840.10045.2.1 (ecPublicKey) + OID 1.2.840.10045.3.1.7 (prime256v1)
    const algId = Buffer.from('301306072a8648ce3d020106082a8648ce3d030107', 'hex');
    return derSequence([algId, derBitString(uncompressed)]);
  }
  if (kty === 3) {
    // RSA (-1: n, -2: e)
    const n = coseMap.get(-1);
    const e = coseMap.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array)) {
      throw new Error('Malformed RSA COSE public key.');
    }
    const rsaPubKey = derSequence([derInteger(Buffer.from(n)), derInteger(Buffer.from(e))]);
    // OID 1.2.840.113549.1.1.1 (rsaEncryption) + NULL
    const algId = Buffer.from('300d06092a864886f70d0101010500', 'hex');
    return derSequence([algId, derBitString(rsaPubKey)]);
  }
  throw new Error('Unsupported WebAuthn public key type.');
}

function parseClientDataJson(
  clientDataJSONB64: string,
  expectedType: 'webauthn.create' | 'webauthn.get',
  expectedChallenge: string,
  expectedOrigin: string
): { origin: string; crossOrigin: boolean } {
  const rawBytes = Buffer.from(clientDataJSONB64, 'base64url');
  let parsed: { type?: string; challenge?: string; origin?: string; crossOrigin?: boolean };
  try {
    parsed = JSON.parse(rawBytes.toString('utf8')) as {
      type?: string;
      challenge?: string;
      origin?: string;
      crossOrigin?: boolean;
    };
  } catch {
    throw new Error('Malformed WebAuthn clientDataJSON.');
  }

  if (parsed.type !== expectedType) {
    throw new Error('Invalid WebAuthn ceremony type.');
  }
  if (typeof parsed.challenge !== 'string' || !timingSafeEqualStrings(parsed.challenge, expectedChallenge)) {
    throw new Error('WebAuthn challenge verification failed.');
  }
  if (typeof parsed.origin !== 'string' || parsed.origin !== expectedOrigin) {
    throw new Error('WebAuthn origin verification failed.');
  }

  return {
    origin: parsed.origin,
    crossOrigin: Boolean(parsed.crossOrigin),
  };
}

function parseAuthenticatorDataHeader(authData: Uint8Array, expectedRpId: string): {
  userPresent: boolean;
  userVerified: boolean;
  attestedDataIncluded: boolean;
  signCount: number;
} {
  if (authData.length < 37) {
    throw new Error('Malformed WebAuthn authenticatorData.');
  }
  const rpIdHash = Buffer.from(authData.slice(0, 32));
  const expectedHash = crypto.createHash('sha256').update(expectedRpId).digest();
  if (!crypto.timingSafeEqual(rpIdHash, expectedHash)) {
    throw new Error('WebAuthn RP ID verification failed.');
  }
  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  const attestedDataIncluded = (flags & 0x40) !== 0;
  const signCount =
    ((authData[33] << 24) >>> 0) + (authData[34] << 16) + (authData[35] << 8) + authData[36];

  if (!userPresent) {
    throw new Error('WebAuthn user presence check failed.');
  }

  return { userPresent, userVerified, attestedDataIncluded, signCount };
}

export function verifyRegistrationResponse(params: {
  uid: string;
  challengeId: string;
  credentialIdB64: string;
  clientDataJSONB64: string;
  attestationObjectB64: string;
  clientSpkiB64?: string;
}): {
  verified: boolean;
  credentialIdB64: string;
  publicKeyB64: string;
  signCount: number;
  rpId: string;
  userVerified: boolean;
} {
  const challengeEntry = consumeWebAuthnChallenge(params.challengeId, params.uid, 'register');
  parseClientDataJson(
    params.clientDataJSONB64,
    'webauthn.create',
    challengeEntry.challenge,
    challengeEntry.origin
  );

  const attBytes = new Uint8Array(Buffer.from(params.attestationObjectB64, 'base64url'));
  const decoded = decodeCborValue({ buf: attBytes, pos: 0 });
  if (!(decoded instanceof Map)) {
    throw new Error('Invalid WebAuthn attestationObject.');
  }
  const authData = decoded.get('authData');
  if (!(authData instanceof Uint8Array)) {
    throw new Error('Missing authenticator data in passkey registration.');
  }

  const header = parseAuthenticatorDataHeader(authData, challengeEntry.rpId);
  if (!header.attestedDataIncluded || authData.length < 55) {
    throw new Error('Missing attested credential data in passkey registration.');
  }

  // Bytes 37..53: AAGUID (16), Bytes 53..55: credentialIdLength (uint16BE)
  const credIdLen = (authData[53] << 8) | authData[54];
  const credIdStart = 55;
  const credIdEnd = credIdStart + credIdLen;
  if (credIdEnd >= authData.length) {
    throw new Error('Truncated credential ID in passkey registration.');
  }

  const attestedCredIdB64 = Buffer.from(authData.slice(credIdStart, credIdEnd)).toString('base64url');
  if (!timingSafeEqualStrings(normalizeBase64Url(attestedCredIdB64), normalizeBase64Url(params.credentialIdB64))) {
    throw new Error('Registered credential ID mismatch.');
  }

  const coseCursor: CborCursor = { buf: authData, pos: credIdEnd };
  const coseKey = decodeCborValue(coseCursor);
  if (!(coseKey instanceof Map)) {
    throw new Error('Invalid COSE public key in passkey registration.');
  }

  const spkiDer = coseKeyToSpkiDer(coseKey);
  const publicKeyB64 = spkiDer.toString('base64url');

  // Verify the SPKI parses cleanly as a public key in Node crypto
  crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });

  return {
    verified: true,
    credentialIdB64: attestedCredIdB64,
    publicKeyB64,
    signCount: header.signCount,
    rpId: challengeEntry.rpId,
    userVerified: header.userVerified,
  };
}

export function verifyAssertionResponse(params: {
  uid: string;
  challengeId: string;
  credentialIdB64: string;
  publicKeyB64: string;
  previousSignCount?: number;
  clientDataJSONB64: string;
  authenticatorDataB64: string;
  signatureB64: string;
}): {
  verified: boolean;
  signCount: number;
  userVerified: boolean;
  verifiedAtMs: number;
} {
  const challengeEntry = consumeWebAuthnChallenge(params.challengeId, params.uid, 'assert');
  parseClientDataJson(
    params.clientDataJSONB64,
    'webauthn.get',
    challengeEntry.challenge,
    challengeEntry.origin
  );

  const authDataBytes = new Uint8Array(Buffer.from(params.authenticatorDataB64, 'base64url'));
  const header = parseAuthenticatorDataHeader(authDataBytes, challengeEntry.rpId);

  if (!header.userVerified) {
    throw new Error('Biometric or device PIN verification was not completed.');
  }

  const prevCount = Number(params.previousSignCount || 0);
  if ((prevCount > 0 || header.signCount > 0) && header.signCount <= prevCount) {
    throw new Error('Security check rejected an outdated or cloned passkey counter.');
  }

  const clientDataBytes = Buffer.from(params.clientDataJSONB64, 'base64url');
  const clientDataHash = crypto.createHash('sha256').update(clientDataBytes).digest();
  const signedPayload = Buffer.concat([Buffer.from(authDataBytes), clientDataHash]);

  let publicKeyObj: crypto.KeyObject;
  try {
    const spkiBuf = Buffer.from(params.publicKeyB64, 'base64url');
    publicKeyObj = crypto.createPublicKey({ key: spkiBuf, format: 'der', type: 'spki' });
  } catch {
    throw new Error('Stored passkey public key is invalid or incompatible.');
  }

  const signatureBytes = Buffer.from(params.signatureB64, 'base64url');
  const verifyAlg = publicKeyObj.asymmetricKeyType === 'ed25519' ? null : 'sha256';
  const signatureValid = crypto.verify(verifyAlg, signedPayload, publicKeyObj, signatureBytes);
  if (!signatureValid) {
    throw new Error('Passkey cryptographic signature verification failed.');
  }

  return {
    verified: true,
    signCount: header.signCount,
    userVerified: header.userVerified,
    verifiedAtMs: Date.now(),
  };
}

// ============================================================
// FIDO2 PUBLIC-KEY CREDENTIAL INDEX & PASSWORDLESS LOGIN
// ============================================================
const credentialIndexCache = new Map<string, WebAuthnIndexedCredential>();
let credentialIndexHydrated = false;

export function hashWebAuthnCredentialId(credentialIdB64: string): string {
  return crypto
    .createHash('sha256')
    .update(`cred:${String(credentialIdB64 || '').trim()}`)
    .digest('hex')
    .slice(0, 48);
}

export function hashEmailForPasskeyLookup(email: string): string {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return '';
  return crypto.createHash('sha256').update(`email:${normalized}`).digest('hex').slice(0, 48);
}

function hydrateCredentialIndexFromDisk(): void {
  if (credentialIndexHydrated) return;
  credentialIndexHydrated = true;
  try {
    if (!fs.existsSync(WEBAUTHN_INDEX_FILE)) return;
    const raw = fs.readFileSync(WEBAUTHN_INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, WebAuthnIndexedCredential>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, rec] of Object.entries(parsed)) {
      if (rec && rec.credentialIdB64 && rec.publicKeyB64 && rec.uid) {
        credentialIndexCache.set(k, rec);
      }
    }
  } catch {
    // Non-fatal
  }
}

function persistCredentialIndexToDisk(): void {
  try {
    const out: Record<string, WebAuthnIndexedCredential> = {};
    for (const [k, rec] of credentialIndexCache.entries()) {
      out[k] = rec;
    }
    fs.writeFileSync(WEBAUTHN_INDEX_FILE, JSON.stringify(out, null, 2), 'utf8');
  } catch {
    // Read-only filesystem in some serverless workers is tolerated via Firestore
  }
}

function getFirestoreDocBase(): string {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return '';
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

function encodeFsValue(v: unknown): Record<string, unknown> {
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.map((item) => encodeFsValue(item)) } };
  }
  if (v && typeof v === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (val !== undefined) fields[k] = encodeFsValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v ?? '') };
}

function decodeFsFields(fields: Record<string, any> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  const decodeVal = (raw: any): unknown => {
    if (!raw || typeof raw !== 'object') return undefined;
    if ('stringValue' in raw) return String(raw.stringValue);
    if ('booleanValue' in raw) return Boolean(raw.booleanValue);
    if ('integerValue' in raw) return Number(raw.integerValue);
    if ('doubleValue' in raw) return Number(raw.doubleValue);
    if ('arrayValue' in raw) {
      const vals = Array.isArray(raw.arrayValue?.values) ? raw.arrayValue.values : [];
      return vals.map(decodeVal);
    }
    if ('mapValue' in raw) {
      return decodeFsFields(raw.mapValue?.fields);
    }
    return undefined;
  };
  for (const [k, v] of Object.entries(fields)) {
    const d = decodeVal(v);
    if (d !== undefined) out[k] = d;
  }
  return out;
}

async function resolveAuthTokenForIndex(preferredToken?: string): Promise<string> {
  const sa = await getOptionalServiceAccountAccessToken();
  if (sa) return sa;
  return (preferredToken || '').trim();
}

async function writeIndexedCredentialToFirestore(
  rec: WebAuthnIndexedCredential,
  bearerToken?: string
): Promise<boolean> {
  const base = getFirestoreDocBase();
  const token = await resolveAuthTokenForIndex(bearerToken);
  if (!base || !token) return false;
  try {
    const docFields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      if (v !== undefined) docFields[k] = encodeFsValue(v);
    }
    const res = await fetch(`${base}/webauthn_credential_index/${encodeURIComponent(rec.credHash)}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields: docFields }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function readIndexedCredentialFromFirestore(
  credHash: string,
  bearerToken?: string
): Promise<WebAuthnIndexedCredential | null> {
  const base = getFirestoreDocBase();
  const token = await resolveAuthTokenForIndex(bearerToken);
  if (!base || !token) return null;
  try {
    const res = await fetch(`${base}/webauthn_credential_index/${encodeURIComponent(credHash)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, any> };
    const decoded = decodeFsFields(json.fields);
    if (!decoded.uid || !decoded.credentialIdB64 || !decoded.publicKeyB64) return null;
    return {
      credHash: String(decoded.credHash || credHash),
      uid: String(decoded.uid),
      emailHash: typeof decoded.emailHash === 'string' ? decoded.emailHash : undefined,
      credentialIdB64: String(decoded.credentialIdB64),
      publicKeyB64: String(decoded.publicKeyB64),
      rpId: String(decoded.rpId || ''),
      label: String(decoded.label || 'Passkey'),
      authenticatorType: decoded.authenticatorType === 'cross-platform' ? 'cross-platform' : 'platform',
      transports: Array.isArray(decoded.transports) ? decoded.transports.map(String) : [],
      signCount: Number(decoded.signCount || 0),
      active: decoded.active !== false,
      createdAtMs: Number(decoded.createdAtMs || Date.now()),
      lastUsedAtMs: typeof decoded.lastUsedAtMs === 'number' ? decoded.lastUsedAtMs : undefined,
    };
  } catch {
    return null;
  }
}

async function lookupLegacyPasskeyInFirestoreViaSa(
  credentialIdB64: string
): Promise<WebAuthnIndexedCredential | null> {
  const base = getFirestoreDocBase();
  const saToken = await getOptionalServiceAccountAccessToken();
  if (!base || !saToken) return null;
  try {
    const parentUrl = base.replace(/\/documents$/, '/documents:runQuery');
    const queryRes = await fetch(parentUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${saToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'user_passkeys' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'credentialIdB64' },
              op: 'EQUAL',
              value: { stringValue: credentialIdB64 },
            },
          },
          limit: 1,
        },
      }),
    });
    if (!queryRes.ok) return null;
    const rows = (await queryRes.json()) as Array<{ document?: { fields?: Record<string, any> } }>;
    const first = rows.find((r) => r.document?.fields);
    if (!first?.document?.fields) return null;
    const d = decodeFsFields(first.document.fields);
    if (!d.uid || !d.publicKeyB64) return null;
    const rec: WebAuthnIndexedCredential = {
      credHash: hashWebAuthnCredentialId(credentialIdB64),
      uid: String(d.uid),
      credentialIdB64,
      publicKeyB64: String(d.publicKeyB64),
      rpId: String(d.rpId || ''),
      label: String(d.label || 'Passkey'),
      authenticatorType: d.authenticatorType === 'cross-platform' ? 'cross-platform' : 'platform',
      transports: Array.isArray(d.transports) ? d.transports.map(String) : [],
      signCount: Number(d.signCount || 0),
      active: true,
      createdAtMs: Number(d.createdAtMs || Date.now()),
    };
    credentialIndexCache.set(rec.credHash, rec);
    persistCredentialIndexToDisk();
    return rec;
  } catch {
    return null;
  }
}

export async function syncIndexedPasskeyCredential(params: {
  uid: string;
  email?: string;
  idToken?: string;
  credentialIdB64: string;
  publicKeyB64: string;
  rpId?: string;
  label?: string;
  authenticatorType?: 'platform' | 'cross-platform';
  transports?: string[];
  signCount?: number;
  createdAtMs?: number;
  lastUsedAtMs?: number;
}): Promise<WebAuthnIndexedCredential & { cloudSynced: boolean }> {
  hydrateCredentialIndexFromDisk();
  if (!params.uid || !params.credentialIdB64 || !params.publicKeyB64) {
    throw new Error('Missing credential identifier or public key.');
  }
  const spkiBuf = Buffer.from(params.publicKeyB64, 'base64url');
  crypto.createPublicKey({ key: spkiBuf, format: 'der', type: 'spki' });

  const normalizedCredId = normalizeBase64Url(params.credentialIdB64);
  const credHash = hashWebAuthnCredentialId(normalizedCredId);
  const existing =
    credentialIndexCache.get(credHash) ||
    (await readIndexedCredentialFromFirestore(credHash, params.idToken));
  if (existing && existing.uid !== params.uid) {
    throw new Error('Passkey credential belongs to another account.');
  }

  const record: WebAuthnIndexedCredential = {
    credHash,
    uid: params.uid,
    emailHash: params.email ? hashEmailForPasskeyLookup(params.email) : existing?.emailHash,
    credentialIdB64: normalizedCredId,
    publicKeyB64: params.publicKeyB64,
    rpId: (params.rpId || existing?.rpId || '').trim().toLowerCase(),
    label: (params.label || existing?.label || 'Passkey').trim().slice(0, 80),
    authenticatorType:
      params.authenticatorType === 'cross-platform' ? 'cross-platform' : existing?.authenticatorType || 'platform',
    transports: Array.isArray(params.transports)
      ? params.transports.map(String).slice(0, 8)
      : existing?.transports || [],
    signCount: Math.max(Number(params.signCount || 0), Number(existing?.signCount || 0)),
    active: true,
    createdAtMs: Number(params.createdAtMs || existing?.createdAtMs || Date.now()),
    lastUsedAtMs:
      typeof params.lastUsedAtMs === 'number' && params.lastUsedAtMs > 0
        ? Math.max(params.lastUsedAtMs, Number(existing?.lastUsedAtMs || 0))
        : existing?.lastUsedAtMs,
  };

  credentialIndexCache.set(credHash, record);
  persistCredentialIndexToDisk();
  const cloudSynced = await writeIndexedCredentialToFirestore(record, params.idToken);
  return { ...record, cloudSynced };
}

export async function updateIndexedPasskeyUsage(params: {
  uid: string;
  idToken?: string;
  credentialIdB64: string;
  signCount: number;
  lastUsedAtMs: number;
}): Promise<boolean> {
  hydrateCredentialIndexFromDisk();
  const normalizedCredId = normalizeBase64Url(params.credentialIdB64);
  const credHash = hashWebAuthnCredentialId(normalizedCredId);
  const existing =
    credentialIndexCache.get(credHash) ||
    (await readIndexedCredentialFromFirestore(credHash, params.idToken));
  if (!existing || existing.uid !== params.uid) return false;
  const updated: WebAuthnIndexedCredential = {
    ...existing,
    signCount: Math.max(Number(params.signCount || 0), Number(existing.signCount || 0)),
    lastUsedAtMs: Math.max(Number(params.lastUsedAtMs || Date.now()), Number(existing.lastUsedAtMs || 0)),
  };
  credentialIndexCache.set(credHash, updated);
  persistCredentialIndexToDisk();
  return writeIndexedCredentialToFirestore(updated, params.idToken);
}

export async function renameIndexedPasskeyCredential(params: {
  uid: string;
  idToken?: string;
  credentialIdB64: string;
  label: string;
}): Promise<boolean> {
  hydrateCredentialIndexFromDisk();
  const credHash = hashWebAuthnCredentialId(params.credentialIdB64);
  let record = credentialIndexCache.get(credHash) || (await readIndexedCredentialFromFirestore(credHash, params.idToken));
  if (!record || record.uid !== params.uid) return false;
  record = {
    ...record,
    label: params.label.trim().slice(0, 80) || 'Passkey',
  };
  credentialIndexCache.set(credHash, record);
  persistCredentialIndexToDisk();
  await writeIndexedCredentialToFirestore(record, params.idToken);
  return true;
}

export async function removeIndexedPasskeyCredential(params: {
  uid: string;
  idToken?: string;
  credentialIdB64: string;
}): Promise<boolean> {
  hydrateCredentialIndexFromDisk();
  const credHash = hashWebAuthnCredentialId(params.credentialIdB64);
  const existing = credentialIndexCache.get(credHash) || (await readIndexedCredentialFromFirestore(credHash, params.idToken));
  if (existing && existing.uid !== params.uid) {
    return false;
  }
  credentialIndexCache.delete(credHash);
  persistCredentialIndexToDisk();

  const base = getFirestoreDocBase();
  const token = await resolveAuthTokenForIndex(params.idToken);
  if (base && token) {
    await fetch(`${base}/webauthn_credential_index/${encodeURIComponent(credHash)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }
  return true;
}

export async function lookupPublicPasskeysByEmail(
  email: string,
  rpId?: string
): Promise<Array<{ id: string; type: 'public-key'; transports?: string[] }>> {
  hydrateCredentialIndexFromDisk();
  const emailHash = hashEmailForPasskeyLookup(email);
  if (!emailHash) return [];
  const cleanRp = (rpId || '').trim().toLowerCase();

  const matched = new Map<string, { id: string; type: 'public-key'; transports?: string[] }>();
  for (const rec of credentialIndexCache.values()) {
    if (!rec.active) continue;
    if (rec.emailHash !== emailHash) continue;
    if (cleanRp && rec.rpId && rec.rpId !== cleanRp) continue;
    matched.set(rec.credentialIdB64, {
      id: rec.credentialIdB64,
      type: 'public-key',
      transports: rec.transports.length > 0 ? rec.transports : undefined,
    });
  }

  const base = getFirestoreDocBase();
  const saToken = await getOptionalServiceAccountAccessToken();
  if (base && saToken) {
    try {
      const queryUrl = base.replace(/\/documents$/, '/documents:runQuery');
      const res = await fetch(queryUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${saToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'webauthn_credential_index' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'emailHash' },
                op: 'EQUAL',
                value: { stringValue: emailHash },
              },
            },
            limit: 10,
          },
        }),
      });
      if (res.ok) {
        const rows = (await res.json()) as Array<{ document?: { fields?: Record<string, any> } }>;
        for (const row of rows) {
          if (!row.document?.fields) continue;
          const d = decodeFsFields(row.document.fields);
          if (d.active === false || !d.credentialIdB64 || !d.publicKeyB64 || !d.uid) continue;
          const recRp = String(d.rpId || '').toLowerCase();
          if (cleanRp && recRp && recRp !== cleanRp) continue;
          const credId = String(d.credentialIdB64);
          const credHash = String(d.credHash || hashWebAuthnCredentialId(credId));
          const rec: WebAuthnIndexedCredential = {
            credHash,
            uid: String(d.uid),
            emailHash,
            credentialIdB64: credId,
            publicKeyB64: String(d.publicKeyB64),
            rpId: recRp,
            label: String(d.label || 'Passkey'),
            authenticatorType: d.authenticatorType === 'cross-platform' ? 'cross-platform' : 'platform',
            transports: Array.isArray(d.transports) ? d.transports.map(String) : [],
            signCount: Number(d.signCount || 0),
            active: true,
            createdAtMs: Number(d.createdAtMs || Date.now()),
          };
          credentialIndexCache.set(credHash, rec);
          matched.set(credId, {
            id: credId,
            type: 'public-key',
            transports: rec.transports.length > 0 ? rec.transports : undefined,
          });
        }
      }
    } catch {
      // Non-fatal
    }
  }

  return Array.from(matched.values());
}

async function checkUserTotpEnabledViaSa(uid: string): Promise<boolean> {
  const base = getFirestoreDocBase();
  const saToken = await getOptionalServiceAccountAccessToken();
  if (!base || !saToken) return false;
  try {
    const res = await fetch(`${base}/user_security/${encodeURIComponent(uid)}`, {
      headers: { Authorization: `Bearer ${saToken}` },
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { fields?: Record<string, any> };
    return Boolean(json.fields?.totpEnabled?.booleanValue);
  } catch {
    return false;
  }
}

export async function verifyPublicLoginCeremonyResponse(params: {
  challengeId: string;
  credentialIdB64: string;
  clientDataJSONB64: string;
  authenticatorDataB64: string;
  signatureB64: string;
}): Promise<{
  verified: boolean;
  signatureVerified: boolean;
  challengeChecked: boolean;
  credentialIdB64: string;
  uid: string;
  label: string;
  signCount: number;
  userVerified: boolean;
  rpId: string;
  customToken: string | null;
  requiresServiceAccount: boolean;
  requiresTotp: boolean;
  verifiedAtMs: number;
}> {
  if (!params.credentialIdB64 || !params.signatureB64) {
    throw new Error('Missing passkey credential or signature.');
  }
  hydrateCredentialIndexFromDisk();

  const challengeEntry = consumeWebAuthnChallenge(params.challengeId, 'public-login', 'assert');
  parseClientDataJson(
    params.clientDataJSONB64,
    'webauthn.get',
    challengeEntry.challenge,
    challengeEntry.origin
  );

  const authDataBytes = new Uint8Array(Buffer.from(params.authenticatorDataB64, 'base64url'));
  const header = parseAuthenticatorDataHeader(authDataBytes, challengeEntry.rpId);
  if (!header.userVerified) {
    throw new Error('Biometric or device screen-lock verification was not completed.');
  }

  const credHash = hashWebAuthnCredentialId(params.credentialIdB64);
  let stored = credentialIndexCache.get(credHash) || null;
  if (!stored) {
    stored = await readIndexedCredentialFromFirestore(credHash);
    if (stored) credentialIndexCache.set(credHash, stored);
  }
  if (!stored) {
    stored = await lookupLegacyPasskeyInFirestoreViaSa(params.credentialIdB64);
  }
  if (!stored) {
    throw new Error(
      'This passkey is not yet synced for instant passwordless sign-in. Sign in once with Password or Google, then open Security Settings to sync your passkeys.'
    );
  }
  if (!stored.active) {
    throw new Error('This passkey has been deactivated or removed.');
  }
  if (stored.rpId && stored.rpId !== challengeEntry.rpId) {
    throw new Error(
      `This passkey was registered for ${stored.rpId} and cannot sign in on ${challengeEntry.rpId}.`
    );
  }

  const prevCount = Number(stored.signCount || 0);
  if ((prevCount > 0 || header.signCount > 0) && header.signCount <= prevCount) {
    throw new Error('Security check rejected an outdated or cloned passkey counter.');
  }

  const clientDataBytes = Buffer.from(params.clientDataJSONB64, 'base64url');
  const clientDataHash = crypto.createHash('sha256').update(clientDataBytes).digest();
  const signedPayload = Buffer.concat([Buffer.from(authDataBytes), clientDataHash]);

  let publicKeyObj: crypto.KeyObject;
  try {
    const spkiBuf = Buffer.from(stored.publicKeyB64, 'base64url');
    publicKeyObj = crypto.createPublicKey({ key: spkiBuf, format: 'der', type: 'spki' });
  } catch {
    throw new Error('Stored passkey public key is invalid or incompatible.');
  }

  const signatureBytes = Buffer.from(params.signatureB64, 'base64url');
  const verifyAlg = publicKeyObj.asymmetricKeyType === 'ed25519' ? null : 'sha256';
  const signatureValid = crypto.verify(verifyAlg, signedPayload, publicKeyObj, signatureBytes);
  if (!signatureValid) {
    throw new Error('Passkey cryptographic signature verification failed.');
  }

  const nowMs = Date.now();
  const updatedRecord: WebAuthnIndexedCredential = {
    ...stored,
    signCount: header.signCount,
    lastUsedAtMs: nowMs,
  };
  credentialIndexCache.set(credHash, updatedRecord);
  persistCredentialIndexToDisk();
  await writeIndexedCredentialToFirestore(updatedRecord);

  const requiresTotp = await checkUserTotpEnabledViaSa(stored.uid);
  const saReady = hasFirebaseServiceAccountConfigured();
  const customToken = saReady
    ? createFirebaseCustomToken(stored.uid, {
        authMethod: 'passkey',
        passkeyLabel: stored.label || 'Passkey',
      })
    : null;

  return {
    verified: true,
    signatureVerified: true,
    challengeChecked: true,
    credentialIdB64: params.credentialIdB64,
    uid: stored.uid,
    label: stored.label || 'Passkey',
    signCount: header.signCount,
    userVerified: header.userVerified,
    rpId: challengeEntry.rpId,
    customToken,
    requiresServiceAccount: !customToken,
    requiresTotp,
    verifiedAtMs: nowMs,
  };
}

