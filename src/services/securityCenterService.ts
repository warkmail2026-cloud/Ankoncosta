import QRCode from 'qrcode';
import { useSyncExternalStore } from 'react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithCustomToken,
  updatePassword,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { apiFetch, resolveApiUrl } from './apiClient';
import {
  PasskeyCredentialRecord,
  SecurityEventRecord,
  SecuritySessionRecord,
  TotpStatusRecord,
} from '../types';
import {
  detectDeviceMeta,
  formatTimestampLabel,
  getOrCreateDeviceId,
  hashAppLockPin,
} from './firebaseUserService';
import { emitClientGlobalNotificationEvent } from './globalNotificationService';

// ============================================================
// A. GENUINE RFC 6238 TOTP (HMAC-SHA1 via Web Crypto API)
// ============================================================
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(byteLen = 20): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(base32: string): Uint8Array {
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export async function generateTotpCodeAt(secretBase32: string, epochMs = Date.now()): Promise<string> {
  const keyBytes = decodeBase32(secretBase32);
  const counter = Math.floor(epochMs / 1000 / 30);
  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  view.setUint32(0, Math.floor(counter / 0x100000000));
  view.setUint32(4, counter >>> 0);

  const rawKeyBytes = new Uint8Array(keyBytes.length);
  rawKeyBytes.set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    rawKeyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counterBuf));
  const offset = sig[sig.length - 1] & 0x0f;
  const codeInt =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(codeInt % 1000000).padStart(6, '0');
}

export async function verifyTotpCode(
  secretBase32: string,
  inputCode: string,
  skewWindows = 1
): Promise<boolean> {
  const clean = inputCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const now = Date.now();
  for (let w = -skewWindows; w <= skewWindows; w++) {
    const expected = await generateTotpCodeAt(secretBase32, now + w * 30_000);
    if (expected === clean) return true;
  }
  return false;
}

export function buildTotpUri(params: {
  secretBase32: string;
  accountLabel: string;
  issuer?: string;
}): string {
  const issuer = params.issuer || 'NEXUS CHAT PRO';
  const label = encodeURIComponent(`${issuer}:${params.accountLabel}`);
  return `otpauth://totp/${label}?secret=${params.secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 220,
    margin: 2,
    color: { dark: '#0B141A', light: '#FFFFFF' },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function generateBackupRecoveryCodes(count = 8): Promise<{
  plaintextCodes: string[];
  hashedCodes: string[];
}> {
  const plaintextCodes: string[] = [];
  const hashedCodes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = new Uint8Array(5);
    crypto.getRandomValues(raw);
    const hex = Array.from(raw)
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join('');
    const formatted = `${hex.slice(0, 5)}-${hex.slice(5, 10)}`;
    plaintextCodes.push(formatted);
    hashedCodes.push(await sha256Hex(formatted));
  }
  return { plaintextCodes, hashedCodes };
}

export async function enableTotpForUser(params: {
  uid: string;
  secretBase32: string;
  verificationCode: string;
}): Promise<{ backupCodes: string[] }> {
  const valid = await verifyTotpCode(params.secretBase32, params.verificationCode, 1);
  if (!valid) {
    throw new Error('Invalid 6-digit authenticator code. Check your device clock and try again.');
  }
  const { plaintextCodes, hashedCodes } = await generateBackupRecoveryCodes(8);
  const existing = await getDoc(doc(db, 'user_security', params.uid));
  const minValidSessionMs = existing.exists()
    ? Number(existing.data().minValidSessionMs || 0)
    : 0;

  await setDoc(
    doc(db, 'user_security', params.uid),
    {
      uid: params.uid,
      totpEnabled: true,
      totpSecretBase32: params.secretBase32,
      totpVerifiedAtMs: Date.now(),
      backupCodeHashes: hashedCodes,
      minValidSessionMs,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await logSecurityEvent(params.uid, 'totp_enabled', 'Two-factor authenticator app (TOTP) enabled.');
  void emitClientGlobalNotificationEvent({
    category: 'security',
    eventType: 'security_credential_updated',
    title: 'Two-Factor Authentication Enabled',
    message: 'Authenticator app (TOTP) protection is now active on your NEXUS account.',
    priority: 'urgent',
    destination: { kind: 'security_settings' },
    dedupeKey: `totp_on_${Math.floor(Date.now() / 15000)}`,
  });
  return { backupCodes: plaintextCodes };
}

export async function disableTotpForUser(uid: string): Promise<void> {
  const existing = await getDoc(doc(db, 'user_security', uid));
  const minValidSessionMs = existing.exists()
    ? Number(existing.data().minValidSessionMs || 0)
    : 0;
  await setDoc(
    doc(db, 'user_security', uid),
    {
      uid,
      totpEnabled: false,
      totpSecretBase32: '',
      totpVerifiedAtMs: 0,
      backupCodeHashes: [],
      minValidSessionMs,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await logSecurityEvent(uid, 'totp_disabled', 'Two-factor authenticator app (TOTP) disabled.');
  void emitClientGlobalNotificationEvent({
    category: 'security',
    eventType: 'security_credential_updated',
    title: 'Two-Factor Authentication Disabled',
    message: 'Authenticator app (TOTP) 2FA was disabled on your NEXUS account.',
    priority: 'urgent',
    destination: { kind: 'security_settings' },
    dedupeKey: `totp_off_${Math.floor(Date.now() / 15000)}`,
  });
}

export async function verifyUserTotpOrBackupCode(uid: string, code: string): Promise<boolean> {
  const snap = await getDoc(doc(db, 'user_security', uid));
  if (!snap.exists()) return false;
  const d = snap.data();
  if (!d.totpEnabled || !d.totpSecretBase32) return false;

  if (await verifyTotpCode(String(d.totpSecretBase32), code, 1)) {
    return true;
  }

  const normalized = code.trim().toUpperCase();
  const hashes: string[] = Array.isArray(d.backupCodeHashes) ? d.backupCodeHashes : [];
  const candidateHash = await sha256Hex(normalized);
  if (hashes.includes(candidateHash)) {
    const remaining = hashes.filter((h) => h !== candidateHash);
    await updateDoc(doc(db, 'user_security', uid), {
      backupCodeHashes: remaining,
      updatedAt: serverTimestamp(),
    });
    return true;
  }
  return false;
}

export function subscribeUserSecurity(
  uid: string,
  onData: (status: TotpStatusRecord & { minValidSessionMs: number; passkeyEnabled?: boolean }) => void
): () => void {
  return onSnapshot(
    doc(db, 'user_security', uid),
    (snap) => {
      if (!snap.exists()) {
        onData({ enabled: false, remainingBackupCodes: 0, minValidSessionMs: 0 });
        return;
      }
      const d = snap.data();
      const hashes = Array.isArray(d.backupCodeHashes) ? d.backupCodeHashes : [];
      onData({
        enabled: Boolean(d.totpEnabled),
        secretBase32: typeof d.totpSecretBase32 === 'string' ? d.totpSecretBase32 : undefined,
        verifiedAtMs: typeof d.totpVerifiedAtMs === 'number' ? d.totpVerifiedAtMs : undefined,
        remainingBackupCodes: hashes.length,
        minValidSessionMs: Number(d.minValidSessionMs || 0),
        passkeyEnabled: typeof d.passkeyEnabled === 'boolean' ? d.passkeyEnabled : undefined,
      });
    },
    () => {
      onData({ enabled: false, remainingBackupCodes: 0, minValidSessionMs: 0 });
    }
  );
}

// ============================================================
// B & C. ENVIRONMENT-AWARE WEBAUTHN PASSKEYS & PERMISSIONS POLICY
// ============================================================
export type BiometricKind = 'fingerprint' | 'face' | 'biometric' | 'security_key';

interface AndroidBiometricBridge {
  authenticate?: (reason?: string) => Promise<boolean> | boolean;
  isAvailable?: () => Promise<boolean> | boolean;
}

function getAndroidBiometricBridge(): AndroidBiometricBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { AndroidBiometric?: AndroidBiometricBridge }).AndroidBiometric;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

export async function authenticateNativeAndroidBiometric(reason = 'Verify your identity'): Promise<boolean> {
  const bridge = getAndroidBiometricBridge();
  if (!bridge || typeof bridge.authenticate !== 'function') return false;
  const res = await Promise.resolve(bridge.authenticate(reason));
  return Boolean(res);
}

export interface BiometricCapabilities {
  webAuthnSupported: boolean;
  hasCredentialsGet: boolean;
  hasCredentialsCreate: boolean;
  permissionsPolicyGetAllowed: boolean;
  permissionsPolicyCreateAllowed: boolean;
  canUseGet: boolean;
  canUseCreate: boolean;
  platformAuthenticatorAvailable: boolean;
  secureContext: boolean;
  inIframe: boolean;
  crossOriginIframe: boolean;
  nativeAndroidBiometric: boolean;
  androidWebViewDetected: boolean;
  productionOrigin: string;
  environmentLabel: 'production' | 'iframe-restricted' | 'insecure' | 'unsupported';
  shortStatusLabel: string;
  reasonIfUnavailable: string;
}

export interface WebAuthnServerConfig {
  ok: boolean;
  productionRpId: string;
  productionOrigin: string;
  configuredRpId: string;
  requestOrigin: string | null;
  isProductionHost: boolean;
  passwordlessSignInReady: boolean;
  challengeSecretConfigured: boolean;
}

export const PRODUCTION_PASSKEY_ORIGIN = 'https://nexuschatporbd.netlify.app';

export async function fetchWebAuthnServerConfig(): Promise<WebAuthnServerConfig | null> {
  try {
    const res = await apiFetch('/api/webauthn/config', { method: 'GET' });
    if (!res.ok) return null;
    const data = (await res.json()) as WebAuthnServerConfig;
    return data.ok ? data : null;
  } catch {
    return null;
  }
}

let runtimePolicyBlockedGet = false;
let runtimePolicyBlockedCreate = false;

interface DocumentWithPolicy extends Document {
  permissionsPolicy?: {
    allowsFeature?: (feature: string, origin?: string) => boolean;
  };
  featurePolicy?: {
    allowsFeature?: (feature: string, origin?: string) => boolean;
  };
}

function checkDocumentFeatureAllowed(feature: 'publickey-credentials-get' | 'publickey-credentials-create'): boolean | null {
  if (typeof document === 'undefined') return null;
  const docPolicy = document as DocumentWithPolicy;
  try {
    if (typeof docPolicy.permissionsPolicy?.allowsFeature === 'function') {
      return Boolean(docPolicy.permissionsPolicy.allowsFeature(feature));
    }
  } catch {
    // ignore introspection errors
  }
  try {
    if (typeof docPolicy.featurePolicy?.allowsFeature === 'function') {
      return Boolean(docPolicy.featurePolicy.allowsFeature(feature));
    }
  } catch {
    // ignore introspection errors
  }
  return null;
}

function detectCrossOriginIframe(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.self === window.top) return false;
  try {
    const topOrigin = window.top?.location?.origin;
    return !topOrigin || topOrigin !== window.location.origin;
  } catch {
    return true;
  }
}

export async function getBiometricCapabilities(): Promise<BiometricCapabilities> {
  const secureContext = typeof window !== 'undefined' && Boolean(window.isSecureContext);
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  const crossOriginIframe = detectCrossOriginIframe();

  const hasPublicKeyCredential =
    typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined';
  const hasCredentialsCreate =
    hasPublicKeyCredential &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials?.create === 'function';
  const hasCredentialsGet =
    hasPublicKeyCredential &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials?.get === 'function';
  const webAuthnSupported = hasCredentialsCreate && hasCredentialsGet;

  const nativeAndroidBiometric =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { AndroidBiometric?: unknown }).AndroidBiometric);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const androidWebViewDetected =
    /Android/i.test(ua) && (/; wv\)/i.test(ua) || /Version\/\d+\.\d+.*Chrome/i.test(ua) && !/EdgA|OPR/i.test(ua));

  const policyGetResult = checkDocumentFeatureAllowed('publickey-credentials-get');
  const policyCreateResult = checkDocumentFeatureAllowed('publickey-credentials-create');

  // If browser cannot report Permissions Policy inside a cross-origin iframe, fail safely if previously blocked or warn clearly
  const permissionsPolicyGetAllowed =
    !runtimePolicyBlockedGet && (policyGetResult === null ? !crossOriginIframe : policyGetResult);
  const permissionsPolicyCreateAllowed =
    !runtimePolicyBlockedCreate && (policyCreateResult === null ? !crossOriginIframe : policyCreateResult);

  const canUseGet = secureContext && hasCredentialsGet && permissionsPolicyGetAllowed;
  const canUseCreate = secureContext && hasCredentialsCreate && permissionsPolicyCreateAllowed;

  let platformAuthenticatorAvailable = false;
  if (
    (canUseGet || canUseCreate) &&
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
  ) {
    try {
      platformAuthenticatorAvailable =
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch {
      platformAuthenticatorAvailable = false;
    }
  }

  let environmentLabel: BiometricCapabilities['environmentLabel'] = 'production';
  let shortStatusLabel = 'Supported on this device';
  let reasonIfUnavailable = '';

  if (!secureContext) {
    environmentLabel = 'insecure';
    shortStatusLabel = 'Requires HTTPS';
    reasonIfUnavailable =
      `Passkeys & biometrics require HTTPS. Open ${PRODUCTION_PASSKEY_ORIGIN} in Chrome to register a real Google Password Manager passkey.`;
  } else if (!webAuthnSupported) {
    environmentLabel = 'unsupported';
    shortStatusLabel = androidWebViewDetected ? 'Android WebView unsupported' : 'Browser unsupported';
    reasonIfUnavailable = androidWebViewDetected
      ? `This Android WebView wrapper does not expose WebAuthn. Open ${PRODUCTION_PASSKEY_ORIGIN} in Google Chrome or install the PWA to use Google Password Manager passkeys.`
      : 'This browser does not support passkeys or device biometrics. PIN and password authentication remain active.';
  } else if (!permissionsPolicyGetAllowed || !permissionsPolicyCreateAllowed) {
    environmentLabel = 'iframe-restricted';
    shortStatusLabel = inIframe ? 'Unavailable in embedded preview' : 'Blocked by browser policy';
    reasonIfUnavailable =
      `Passkeys & biometric prompts are disabled in this embedded preview window by browser Permissions Policy. Open ${PRODUCTION_PASSKEY_ORIGIN} directly in Chrome (not inside an embedded preview) to register a real Google Password Manager passkey.`;
  } else if (!platformAuthenticatorAvailable && !nativeAndroidBiometric) {
    shortStatusLabel = 'Google / Security Key ready';
    reasonIfUnavailable =
      'No built-in fingerprint or Face ID sensor detected here. Make sure device screen lock is enabled, or use Google Password Manager / a USB security key.';
  } else {
    shortStatusLabel = 'Google Password Manager ready';
  }

  return {
    webAuthnSupported,
    hasCredentialsGet,
    hasCredentialsCreate,
    permissionsPolicyGetAllowed,
    permissionsPolicyCreateAllowed,
    canUseGet,
    canUseCreate,
    platformAuthenticatorAvailable,
    secureContext,
    inIframe,
    crossOriginIframe,
    nativeAndroidBiometric,
    androidWebViewDetected,
    productionOrigin: PRODUCTION_PASSKEY_ORIGIN,
    environmentLabel,
    shortStatusLabel,
    reasonIfUnavailable,
  };
}

export function mapWebAuthnError(err: unknown, mode: 'create' | 'get'): string {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: string }).name || '')
      : '';
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lower = rawMsg.toLowerCase();

  // Catch Permissions Policy & cross-origin iframe restrictions without falsely blaming standalone browsers
  const isPolicyText =
    lower.includes('publickey-credentials') ||
    lower.includes('not enabled in this document') ||
    lower.includes('permissions policy') ||
    lower.includes('feature policy');
  if (isPolicyText || (name === 'SecurityError' && detectCrossOriginIframe())) {
    if (mode === 'get' || lower.includes('publickey-credentials-get')) {
      runtimePolicyBlockedGet = true;
    }
    if (mode === 'create' || lower.includes('publickey-credentials-create')) {
      runtimePolicyBlockedCreate = true;
    }
    return 'Passkeys and biometrics are blocked inside this embedded preview window. Open this same app directly in its own Chrome tab to register a real device Passkey.';
  }

  if (name === 'SecurityError') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return rawMsg
      ? `Domain security check failed (${host}): ${rawMsg}`
      : 'Passkeys require HTTPS and opening this app directly in Chrome (not inside an embedded preview).';
  }

  if (name === 'NotAllowedError' || lower.includes('not allowed') || lower.includes('timed out')) {
    return mode === 'create'
      ? 'Passkey setup was cancelled or timed out. You can try again anytime from Security settings.'
      : 'Biometric / passkey verification was cancelled or timed out. Use your PIN or password instead.';
  }

  if (name === 'AbortError' || lower.includes('cancel')) {
    return mode === 'create'
      ? 'Passkey registration was cancelled.'
      : 'Passkey verification was cancelled.';
  }

  if (name === 'InvalidStateError') {
    return 'A passkey for this device is already registered on your account.';
  }

  if (name === 'NotSupportedError') {
    return 'Your browser or device does not support this passkey type. Please use PIN or password authentication.';
  }

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network')) {
    return 'Network connection interrupted while verifying your passkey. Please check your internet or use your PIN.';
  }

  if (
    lower.includes('challenge') ||
    lower.includes('signature') ||
    lower.includes('rp id') ||
    lower.includes('origin') ||
    lower.includes('counter') ||
    lower.includes('different site domain') ||
    lower.includes('no registered passkeys')
  ) {
    return rawMsg;
  }

  return mode === 'create'
    ? 'Could not register this passkey right now. Try again or use PIN protection.'
    : 'Passkey verification could not be completed. Please use your App Lock PIN or password.';
}

function bytesToBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const b64 = (b64url + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function getFirebaseIdToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in again before verifying a passkey.');
  }
  return user.getIdToken();
}

async function requestServerWebAuthnChallenge(purpose: 'register' | 'assert'): Promise<{
  challengeId: string;
  challengeBytes: Uint8Array;
  rpId: string;
}> {
  const res = await apiFetch('/api/webauthn/challenge', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({
      purpose,
      origin: window.location.origin,
      rpId: window.location.hostname,
    }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    challengeId?: string;
    challenge?: string;
    rpId?: string;
    error?: string;
  };
  if (!res.ok || !payload.challengeId || !payload.challenge) {
    throw new Error(payload.error || 'Unable to start passkey security challenge.');
  }
  return {
    challengeId: payload.challengeId,
    challengeBytes: base64UrlToBytes(payload.challenge),
    rpId: payload.rpId || window.location.hostname,
  };
}

export async function registerPasskeyCredential(params: {
  uid: string;
  email: string;
  displayName: string;
  label: string;
  authenticatorType: 'platform' | 'cross-platform' | 'any';
  biometricKind?: BiometricKind;
  existingCredentials?: PasskeyCredentialRecord[];
}): Promise<PasskeyCredentialRecord> {
  const caps = await getBiometricCapabilities();
  if (!caps.secureContext || !caps.hasCredentialsCreate) {
    throw new Error(
      caps.reasonIfUnavailable ||
        'Passkey creation requires HTTPS in a supported browser (open this app directly in Chrome).'
    );
  }

  try {
    const { challengeId, challengeBytes, rpId } = await requestServerWebAuthnChallenge('register');
    const challengeBuf = new ArrayBuffer(challengeBytes.length);
    new Uint8Array(challengeBuf).set(challengeBytes);

    const userHandle = new TextEncoder().encode(params.uid);
    const excludeCredentials: PublicKeyCredentialDescriptor[] = (params.existingCredentials || [])
      .filter((c) => !c.rpId || c.rpId === rpId)
      .map((c) => {
        const raw = base64UrlToBytes(c.credentialIdB64);
        const buf = new ArrayBuffer(raw.length);
        new Uint8Array(buf).set(raw);
        return { type: 'public-key' as const, id: buf };
      });

    const resolvedKind: BiometricKind =
      params.biometricKind ||
      (params.authenticatorType === 'cross-platform' ? 'security_key' : 'biometric');

    // Omitting authenticatorAttachment allows Google Password Manager synced passkeys on Android Chrome & Desktop
    const authenticatorSelection: AuthenticatorSelectionCriteria = {
      userVerification: 'required',
      residentKey: 'required',
    };
    if (params.authenticatorType === 'platform' || params.authenticatorType === 'cross-platform') {
      authenticatorSelection.authenticatorAttachment = params.authenticatorType;
    }

    const buildCreateOptions = (residentKey: ResidentKeyRequirement): CredentialCreationOptions => ({
      publicKey: {
        challenge: challengeBuf,
        rp: {
          name: 'NEXUS CHAT PRO',
          id: rpId,
        },
        user: {
          id: userHandle,
          name: params.email || params.displayName || params.uid,
          displayName: params.displayName || 'NEXUS User',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256 (Google Password Manager default)
          { type: 'public-key', alg: -8 }, // Ed25519 / EdDSA
          { type: 'public-key', alg: -257 }, // RS256
        ],
        excludeCredentials,
        authenticatorSelection: {
          ...authenticatorSelection,
          residentKey,
        },
        timeout: 60000,
        attestation: 'none',
      },
    });

    let credential: PublicKeyCredential | null = null;
    try {
      credential = (await navigator.credentials.create(
        buildCreateOptions('required')
      )) as PublicKeyCredential | null;
    } catch (firstErr) {
      const errName =
        typeof firstErr === 'object' && firstErr !== null && 'name' in firstErr
          ? String((firstErr as { name?: string }).name || '')
          : '';
      if (errName === 'ConstraintError' || errName === 'NotSupportedError' || errName === 'TypeError') {
        credential = (await navigator.credentials.create(
          buildCreateOptions('preferred')
        )) as PublicKeyCredential | null;
      } else {
        throw firstErr;
      }
    }

    if (!credential) {
      throw new Error('Passkey registration was cancelled.');
    }

    const response = credential.response as AuthenticatorAttestationResponse;
    const credentialIdB64 = bytesToBase64Url(credential.rawId);
    const clientDataJSONB64 = bytesToBase64Url(response.clientDataJSON);
    const attestationObjectB64 = bytesToBase64Url(response.attestationObject);
    const spki = typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
    const clientSpkiB64 = spki ? bytesToBase64Url(spki) : undefined;
    const transports =
      typeof response.getTransports === 'function'
        ? response.getTransports()
        : params.authenticatorType === 'cross-platform'
          ? []
          : ['internal'];
    const defaultLabel =
      resolvedKind === 'fingerprint'
        ? 'Fingerprint Passkey'
        : resolvedKind === 'face'
          ? 'Face Lock Passkey'
          : resolvedKind === 'security_key'
            ? 'Security Key'
            : 'Biometric Passkey';
    const cleanLabel = params.label.trim().slice(0, 80) || defaultLabel;

    const verifyRes = await apiFetch('/api/webauthn/register/verify', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        challengeId,
        credentialIdB64,
        clientDataJSONB64,
        attestationObjectB64,
        clientSpkiB64,
        label: cleanLabel,
        authenticatorType: params.authenticatorType,
        transports,
      }),
    });

    const verifiedPayload = (await verifyRes.json().catch(() => ({}))) as {
      verified?: boolean;
      credentialIdB64?: string;
      publicKeyB64?: string;
      signCount?: number;
      rpId?: string;
      error?: string;
    };

    if (!verifyRes.ok || !verifiedPayload.verified || !verifiedPayload.publicKeyB64) {
      throw new Error(verifiedPayload.error || 'Server could not verify the new passkey.');
    }

    const docId = `pk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const nowMs = Date.now();
    const deviceMeta = detectDeviceMeta();

    const storedAuthType: 'platform' | 'cross-platform' =
      params.authenticatorType === 'cross-platform' ? 'cross-platform' : 'platform';

    await setDoc(doc(db, 'user_passkeys', docId), {
      id: docId,
      uid: params.uid,
      credentialIdB64: verifiedPayload.credentialIdB64 || credentialIdB64,
      publicKeyB64: verifiedPayload.publicKeyB64,
      label: cleanLabel,
      authenticatorType: storedAuthType,
      biometricKind: resolvedKind,
      transports,
      rpId: verifiedPayload.rpId || rpId,
      signCount: Number(verifiedPayload.signCount || 0),
      deviceName: deviceMeta.deviceName,
      platform: deviceMeta.platform,
      createdAtMs: nowMs,
      createdAt: serverTimestamp(),
    });

    await setPasskeyEnabledForUser(params.uid, true).catch(() => {});

    await logSecurityEvent(
      params.uid,
      'passkey_added',
      `Registered ${
        params.authenticatorType === 'any'
          ? 'Google Password Manager'
          : resolvedKind === 'fingerprint'
            ? 'Fingerprint'
            : resolvedKind === 'face'
              ? 'Face Lock'
              : storedAuthType === 'platform'
                ? 'Biometric/Platform'
                : 'Security Key'
      } passkey "${cleanLabel}" on ${deviceMeta.deviceName}`
    );

    return {
      id: docId,
      uid: params.uid,
      credentialIdB64: verifiedPayload.credentialIdB64 || credentialIdB64,
      publicKeyB64: verifiedPayload.publicKeyB64,
      label: cleanLabel,
      authenticatorType: storedAuthType,
      biometricKind: resolvedKind,
      transports,
      rpId: verifiedPayload.rpId || rpId,
      signCount: Number(verifiedPayload.signCount || 0),
      deviceName: deviceMeta.deviceName,
      platform: deviceMeta.platform,
      createdAtMs: nowMs,
      createdAtText: 'Just now',
    };
  } catch (err) {
    throw new Error(mapWebAuthnError(err, 'create'));
  }
}

export async function verifyPasskeyAssertion(
  credentials: PasskeyCredentialRecord[]
): Promise<PasskeyCredentialRecord> {
  if (credentials.length === 0) {
    throw new Error('No registered passkeys found for this account.');
  }
  const caps = await getBiometricCapabilities();
  if (!caps.canUseGet) {
    throw new Error(
      caps.reasonIfUnavailable ||
        'Passkey authentication is unavailable in this environment. Use your PIN or password instead.'
    );
  }

  const currentHost = window.location.hostname;
  const matchingRpCreds = credentials.filter((c) => !c.rpId || c.rpId === currentHost);
  if (matchingRpCreds.length === 0) {
    const otherRp = credentials[0]?.rpId || 'another domain';
    throw new Error(
      `Your passkey was registered on ${otherRp} and cannot verify on ${currentHost}. Use your PIN or password instead.`
    );
  }

  try {
    const { challengeId, challengeBytes, rpId } = await requestServerWebAuthnChallenge('assert');
    const challengeBuf = new ArrayBuffer(challengeBytes.length);
    new Uint8Array(challengeBuf).set(challengeBytes);

    const allowCredentials: PublicKeyCredentialDescriptor[] = matchingRpCreds.map((c) => {
      const raw = base64UrlToBytes(c.credentialIdB64);
      const idBuf = new ArrayBuffer(raw.length);
      new Uint8Array(idBuf).set(raw);
      return {
        type: 'public-key',
        id: idBuf,
      };
    });

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: challengeBuf,
        rpId,
        allowCredentials,
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      throw new Error('Passkey verification was cancelled.');
    }

    const matchedId = bytesToBase64Url(assertion.rawId);
    const matched = matchingRpCreds.find((c) => c.credentialIdB64 === matchedId);
    if (!matched) {
      throw new Error('Selected passkey does not match any credential on this account.');
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    const clientDataJSONB64 = bytesToBase64Url(response.clientDataJSON);
    const authenticatorDataB64 = bytesToBase64Url(response.authenticatorData);
    const signatureB64 = bytesToBase64Url(response.signature);

    const verifyRes = await apiFetch('/api/webauthn/assert/verify', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        challengeId,
        credentialIdB64: matched.credentialIdB64,
        publicKeyB64: matched.publicKeyB64,
        previousSignCount: matched.signCount || 0,
        clientDataJSONB64,
        authenticatorDataB64,
        signatureB64,
      }),
    });

    const verifiedPayload = (await verifyRes.json().catch(() => ({}))) as {
      verified?: boolean;
      signCount?: number;
      error?: string;
    };

    if (!verifyRes.ok || !verifiedPayload.verified) {
      throw new Error(verifiedPayload.error || 'Passkey cryptographic verification failed.');
    }

    await updateDoc(doc(db, 'user_passkeys', matched.id), {
      lastUsedAt: serverTimestamp(),
      signCount: Number(verifiedPayload.signCount ?? matched.signCount ?? 0),
    });

    return {
      ...matched,
      signCount: Number(verifiedPayload.signCount ?? matched.signCount ?? 0),
    };
  } catch (err) {
    throw new Error(mapWebAuthnError(err, 'get'));
  }
}

const syncedPasskeySessions = new Set<string>();

export async function syncAllPasskeysToServerIndex(
  uid: string,
  passkeys: PasskeyCredentialRecord[],
  force = false
): Promise<{ ok: boolean; synced: number; cloudSynced: number }> {
  if (!uid || passkeys.length === 0) {
    return { ok: true, synced: 0, cloudSynced: 0 };
  }
  const sig = `${uid}:${passkeys.map((p) => `${p.credentialIdB64}:${p.label}:${p.signCount}:${p.lastUsedText || ''}`).join(',')}`;
  if (!force && syncedPasskeySessions.has(sig)) {
    return { ok: true, synced: passkeys.length, cloudSynced: passkeys.length };
  }
  try {
    const res = await apiFetch('/api/webauthn/credentials/sync', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        credentials: passkeys.map((p) => ({
          credentialIdB64: p.credentialIdB64,
          publicKeyB64: p.publicKeyB64,
          rpId: p.rpId,
          label: p.label,
          authenticatorType: p.authenticatorType,
          transports: p.transports,
          signCount: p.signCount,
          createdAtMs: p.createdAtMs,
        })),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      synced?: number;
      cloudSynced?: number;
    };
    if (res.ok) {
      syncedPasskeySessions.add(sig);
      return {
        ok: true,
        synced: Number(data.synced || 0),
        cloudSynced: Number(data.cloudSynced || 0),
      };
    }
    return { ok: false, synced: 0, cloudSynced: 0 };
  } catch {
    return { ok: false, synced: 0, cloudSynced: 0 };
  }
}

export async function updatePasskeyLastUsedAfterLogin(
  uid: string,
  credentialIdB64: string,
  signCount: number
): Promise<void> {
  if (!uid || !credentialIdB64) return;
  try {
    const q = query(
      collection(db, 'user_passkeys'),
      where('uid', '==', uid),
      where('credentialIdB64', '==', credentialIdB64),
      limit(1)
    );
    const snap = await getDocs(q);
    const targetDoc = snap.docs[0];
    if (!targetDoc) return;
    await updateDoc(doc(db, 'user_passkeys', targetDoc.id), {
      lastUsedAt: serverTimestamp(),
      signCount: Math.max(Number(signCount || 0), Number(targetDoc.data()?.signCount || 0)),
    });
  } catch {
    // Non-fatal real-time telemetry sync
  }
}

export interface PublicPasskeyLoginResult {
  credentialIdB64: string;
  rpId: string;
  uid: string;
  label: string;
  signCount: number;
  user: FirebaseUser | null;
  requiresTotp: boolean;
  requiresServiceAccount: boolean;
}

export async function verifyPublicLoginPasskey(emailHint?: string): Promise<PublicPasskeyLoginResult> {
  const caps = await getBiometricCapabilities();
  if (!caps.canUseGet) {
    throw new Error(
      caps.reasonIfUnavailable ||
        'Passkey & biometric prompt is unavailable here. Use Google, Email, or Phone OTP.'
    );
  }

  try {
    const rpIdDefault = window.location.hostname;
    let allowCredentials: PublicKeyCredentialDescriptor[] | undefined;

    const cleanHint = (emailHint || '').trim().toLowerCase();
    if (cleanHint && cleanHint.includes('@')) {
      try {
        const lookupRes = await apiFetch('/api/webauthn/public-lookup', {
          method: 'POST',
          withAuth: false,
          body: JSON.stringify({ email: cleanHint, rpId: rpIdDefault }),
        });
        if (lookupRes.ok) {
          const lookupData = (await lookupRes.json().catch(() => ({}))) as {
            allowCredentials?: Array<{ id?: string; transports?: string[] }>;
          };
          const list = Array.isArray(lookupData.allowCredentials) ? lookupData.allowCredentials : [];
          if (list.length > 0) {
            allowCredentials = list
              .filter((item) => typeof item.id === 'string' && item.id.length > 0)
              .map((item) => {
                const raw = base64UrlToBytes(String(item.id));
                const idBuf = new ArrayBuffer(raw.length);
                new Uint8Array(idBuf).set(raw);
                return {
                  type: 'public-key' as const,
                  id: idBuf,
                  ...(Array.isArray(item.transports) && item.transports.length > 0
                    ? { transports: item.transports as AuthenticatorTransport[] }
                    : {}),
                };
              });
          }
        }
      } catch {
        // Proceed with discoverable credential ceremony
      }
    }

    const challengeRes = await apiFetch('/api/webauthn/public-challenge', {
      method: 'POST',
      withAuth: false,
      body: JSON.stringify({
        origin: window.location.origin,
        rpId: rpIdDefault,
      }),
    });
    const challengeData = (await challengeRes.json().catch(() => ({}))) as {
      challengeId?: string;
      challenge?: string;
      rpId?: string;
      error?: string;
    };
    if (!challengeRes.ok || !challengeData.challengeId || !challengeData.challenge) {
      throw new Error(challengeData.error || 'Unable to start server passkey challenge.');
    }

    const challengeBytes = base64UrlToBytes(challengeData.challenge);
    const challengeBuf = new ArrayBuffer(challengeBytes.length);
    new Uint8Array(challengeBuf).set(challengeBytes);
    const rpId = challengeData.rpId || rpIdDefault;

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: challengeBuf,
        rpId,
        ...(allowCredentials && allowCredentials.length > 0 ? { allowCredentials } : {}),
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      throw new Error('Passkey sign-in was cancelled.');
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    const credentialIdB64 = bytesToBase64Url(assertion.rawId);
    const clientDataJSONB64 = bytesToBase64Url(response.clientDataJSON);
    const authenticatorDataB64 = bytesToBase64Url(response.authenticatorData);
    const signatureB64 = bytesToBase64Url(response.signature);

    const verifyRes = await apiFetch('/api/webauthn/public-assert/verify', {
      method: 'POST',
      withAuth: false,
      body: JSON.stringify({
        challengeId: challengeData.challengeId,
        credentialIdB64,
        clientDataJSONB64,
        authenticatorDataB64,
        signatureB64,
      }),
    });
    const verified = (await verifyRes.json().catch(() => ({}))) as {
      verified?: boolean;
      signatureVerified?: boolean;
      uid?: string;
      label?: string;
      signCount?: number;
      rpId?: string;
      customToken?: string | null;
      requiresServiceAccount?: boolean;
      requiresTotp?: boolean;
      error?: string;
    };
    if (!verifyRes.ok || !verified.verified || !verified.signatureVerified || !verified.uid) {
      throw new Error(verified.error || 'Server passkey verification failed.');
    }

    let signedInUser: FirebaseUser | null = null;
    if (verified.customToken) {
      if (verified.requiresTotp) {
        setPendingPasskeyGate({
          active: true,
          phase: 'totp_required',
          uid: verified.uid,
          email: cleanHint || undefined,
        });
      }
      try {
        const cred = await signInWithCustomToken(auth, verified.customToken);
        signedInUser = cred.user;
      } catch (signErr) {
        if (verified.requiresTotp) clearPendingPasskeyGate();
        throw signErr;
      }
    }

    return {
      credentialIdB64,
      rpId: verified.rpId || rpId,
      uid: verified.uid,
      label: verified.label || 'Passkey',
      signCount: Number(verified.signCount || 0),
      user: signedInUser,
      requiresTotp: Boolean(verified.requiresTotp),
      requiresServiceAccount: Boolean(verified.requiresServiceAccount),
    };
  } catch (err) {
    throw new Error(mapWebAuthnError(err, 'get'));
  }
}

export function subscribeUserPasskeys(
  uid: string,
  onData: (items: PasskeyCredentialRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, 'user_passkeys'), where('uid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: String(data.uid || uid),
            credentialIdB64: String(data.credentialIdB64 || ''),
            publicKeyB64: String(data.publicKeyB64 || ''),
            label: String(data.label || 'Device Passkey'),
            authenticatorType:
              data.authenticatorType === 'cross-platform' ? 'cross-platform' : 'platform',
            biometricKind:
              data.biometricKind === 'fingerprint' ||
              data.biometricKind === 'face' ||
              data.biometricKind === 'security_key' ||
              data.biometricKind === 'biometric'
                ? data.biometricKind
                : data.authenticatorType === 'cross-platform'
                  ? 'security_key'
                  : 'biometric',
            transports: Array.isArray(data.transports) ? data.transports.map(String) : [],
            rpId: String(data.rpId || ''),
            signCount: Number(data.signCount || 0),
            deviceName: typeof data.deviceName === 'string' ? data.deviceName : undefined,
            platform: typeof data.platform === 'string' ? data.platform : undefined,
            createdAtMs: Number(data.createdAtMs || 0),
            createdAtText: formatTimestampLabel(data.createdAt),
            lastUsedText: data.lastUsedAt ? formatTimestampLabel(data.lastUsedAt) : undefined,
          } as PasskeyCredentialRecord;
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(list);
    },
    (err) => {
      console.warn('user_passkeys listener error:', err);
      onError?.(err);
    }
  );
}

export async function verifySensitiveActionAuth(params: {
  uid: string;
  method: 'pin' | 'password' | 'totp' | 'passkey' | 'phone' | 'google';
  secret?: string;
  appLockPinHash?: string;
  passkeys?: PasskeyCredentialRecord[];
  expectedPhone?: string;
}): Promise<void> {
  if (params.method === 'pin') {
    if (!params.appLockPinHash) {
      throw new Error('No App Lock PIN is set on this account.');
    }
    const clean = (params.secret || '').trim();
    if (!/^\d{4,6}$/.test(clean)) {
      throw new Error('Enter your 4 to 6 digit App Lock PIN.');
    }
    const hashed = await hashAppLockPin(clean, params.uid);
    if (hashed !== params.appLockPinHash) {
      throw new Error('Incorrect App Lock PIN.');
    }
    return;
  }

  if (params.method === 'google') {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Sign in with Google first to continue.');
    }
    const hasGoogle = user.providerData.some((p) => p.providerId === 'google.com');
    if (!hasGoogle) {
      throw new Error('This account does not use Google Sign-In.');
    }
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
    return;
  }

  if (params.method === 'password') {
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new Error('Password verification is only available for email-linked accounts.');
    }
    const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
    if (!hasPasswordProvider) {
      throw new Error('This account uses Google Sign-In instead of a password. Verify with Google or your App Lock PIN.');
    }
    if (!params.secret) {
      throw new Error('Enter your account password.');
    }
    try {
      const cred = EmailAuthProvider.credential(user.email, params.secret);
      await reauthenticateWithCredential(user, cred);
    } catch {
      throw new Error('Incorrect account password. Please try again.');
    }
    return;
  }

  if (params.method === 'totp') {
    const ok = await verifyUserTotpOrBackupCode(params.uid, params.secret || '');
    if (!ok) {
      throw new Error('Invalid 6-digit authenticator code or backup code.');
    }
    return;
  }

  if (params.method === 'passkey') {
    await verifyPasskeyAssertion(params.passkeys || []);
    return;
  }

  if (params.method === 'phone') {
    const user = auth.currentUser;
    const targetDigits = (user?.phoneNumber || params.expectedPhone || '').replace(/[^\d]/g, '');
    const inputDigits = (params.secret || '').replace(/[^\d]/g, '');
    if (!targetDigits || inputDigits.length < 6) {
      throw new Error('Enter your linked phone number to confirm.');
    }
    const tailTarget = targetDigits.slice(-8);
    const tailInput = inputDigits.slice(-8);
    if (tailTarget !== tailInput) {
      throw new Error('Phone number does not match the number linked to this account.');
    }
    // Also verify live Firebase Auth session token freshness
    if (user) {
      await user.getIdToken(true);
    }
    return;
  }

  throw new Error('Unsupported verification method.');
}

export async function renamePasskeyCredential(
  uid: string,
  credId: string,
  previousLabel: string,
  nextLabel: string,
  credentialIdB64?: string
): Promise<string> {
  const cleanLabel = nextLabel.trim().slice(0, 80);
  if (!cleanLabel) {
    throw new Error('Passkey label cannot be empty.');
  }
  let targetCredB64 = credentialIdB64 || '';
  if (!targetCredB64) {
    const existing = await getDoc(doc(db, 'user_passkeys', credId)).catch(() => null);
    targetCredB64 = String(existing?.data()?.credentialIdB64 || '');
  }
  await updateDoc(doc(db, 'user_passkeys', credId), {
    label: cleanLabel,
  });
  if (targetCredB64) {
    await apiFetch('/api/webauthn/credentials/rename', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({ credentialIdB64: targetCredB64, label: cleanLabel }),
    }).catch(() => {});
  }
  await logSecurityEvent(
    uid,
    'passkey_renamed',
    `Renamed passkey "${previousLabel}" to "${cleanLabel}".`
  );
  return cleanLabel;
}

export async function setPasskeyEnabledForUser(uid: string, enabled: boolean): Promise<void> {
  await setDoc(
    doc(db, 'user_security', uid),
    {
      uid,
      passkeyEnabled: Boolean(enabled),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await updateDoc(doc(db, 'users', uid), {
    'settings.security.passkeyEnabled': Boolean(enabled),
  }).catch(() => {});
}

export async function removePasskeyCredential(
  uid: string,
  credId: string,
  label: string,
  credentialIdB64?: string
): Promise<void> {
  let targetCredB64 = credentialIdB64 || '';
  if (!targetCredB64) {
    const existing = await getDoc(doc(db, 'user_passkeys', credId)).catch(() => null);
    targetCredB64 = String(existing?.data()?.credentialIdB64 || '');
  }
  await deleteDoc(doc(db, 'user_passkeys', credId));
  if (targetCredB64) {
    await apiFetch('/api/webauthn/credentials', {
      method: 'DELETE',
      withAuth: true,
      body: JSON.stringify({ credentialIdB64: targetCredB64 }),
    }).catch(() => {});
  }
  await logSecurityEvent(uid, 'passkey_removed', `Removed passkey "${label}".`);
  try {
    const remaining = await getDocs(
      query(collection(db, 'user_passkeys'), where('uid', '==', uid))
    );
    if (remaining.empty) {
      await setPasskeyEnabledForUser(uid, false);
    }
  } catch {
    // non-fatal
  }
}

export async function getUserPasskeyRequirement(uid: string): Promise<{
  required: boolean;
  passkeyEnabled: boolean;
  credentials: PasskeyCredentialRecord[];
}> {
  if (!uid) {
    return { required: false, passkeyEnabled: false, credentials: [] };
  }
  try {
    const [pkSnap, secSnap, userSnap] = await Promise.all([
      getDocs(query(collection(db, 'user_passkeys'), where('uid', '==', uid), limit(50))),
      getDoc(doc(db, 'user_security', uid)).catch(() => null),
      getDoc(doc(db, 'users', uid)).catch(() => null),
    ]);
    const credentials: PasskeyCredentialRecord[] = pkSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: String(data.uid || uid),
          credentialIdB64: String(data.credentialIdB64 || ''),
          publicKeyB64: String(data.publicKeyB64 || ''),
          label: String(data.label || 'Device Passkey'),
          authenticatorType:
            data.authenticatorType === 'cross-platform' ? 'cross-platform' : 'platform',
          biometricKind:
            data.biometricKind === 'fingerprint' ||
            data.biometricKind === 'face' ||
            data.biometricKind === 'security_key' ||
            data.biometricKind === 'biometric'
              ? data.biometricKind
              : data.authenticatorType === 'cross-platform'
                ? 'security_key'
                : 'biometric',
          transports: Array.isArray(data.transports) ? data.transports.map(String) : [],
          rpId: String(data.rpId || ''),
          signCount: Number(data.signCount || 0),
          deviceName: typeof data.deviceName === 'string' ? data.deviceName : undefined,
          platform: typeof data.platform === 'string' ? data.platform : undefined,
          createdAtMs: Number(data.createdAtMs || 0),
          createdAtText: formatTimestampLabel(data.createdAt),
          lastUsedText: data.lastUsedAt ? formatTimestampLabel(data.lastUsedAt) : undefined,
        } as PasskeyCredentialRecord;
      })
      .filter((c) => Boolean(c.credentialIdB64 && c.publicKeyB64))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);

    if (credentials.length === 0) {
      return { required: false, passkeyEnabled: false, credentials: [] };
    }

    const secPasskey = secSnap?.exists() ? secSnap.data()?.passkeyEnabled : undefined;
    const userSettingsPasskey = userSnap?.exists()
      ? (userSnap.data()?.settings?.security?.passkeyEnabled as boolean | undefined)
      : undefined;
    const passkeyEnabled =
      typeof secPasskey === 'boolean'
        ? secPasskey
        : typeof userSettingsPasskey === 'boolean'
          ? userSettingsPasskey
          : true;

    return {
      required: credentials.length > 0 && passkeyEnabled,
      passkeyEnabled,
      credentials,
    };
  } catch {
    // If passkey status check fails transiently, do not block users without passkeys
    return { required: false, passkeyEnabled: false, credentials: [] };
  }
}

// ============================================================
// C2. POST-PASSWORD CONDITIONAL PASSKEY VERIFICATION GATE
// ============================================================
export interface PendingPasskeyGateState {
  active: boolean;
  phase: 'idle' | 'checking' | 'passkey_required' | 'totp_required';
  uid?: string;
  email?: string;
}

const PENDING_PASSKEY_UID_KEY = 'cwf_pending_passkey_uid';

function readPersistedPendingPasskeyUid(): string | undefined {
  try {
    const val = sessionStorage.getItem(PENDING_PASSKEY_UID_KEY) || '';
    return val.trim() || undefined;
  } catch {
    return undefined;
  }
}

function writePersistedPendingPasskeyUid(uid?: string): void {
  try {
    if (uid) {
      sessionStorage.setItem(PENDING_PASSKEY_UID_KEY, uid);
    } else {
      sessionStorage.removeItem(PENDING_PASSKEY_UID_KEY);
    }
  } catch {
    // ignore storage limits
  }
}

const initialPersistedUid = readPersistedPendingPasskeyUid();
let pendingPasskeyGateState: PendingPasskeyGateState = initialPersistedUid
  ? { active: true, phase: 'passkey_required', uid: initialPersistedUid }
  : { active: false, phase: 'idle' };

const pendingPasskeyGateListeners = new Set<() => void>();

export function getPendingPasskeyGate(): PendingPasskeyGateState {
  return pendingPasskeyGateState;
}

export function setPendingPasskeyGate(next: PendingPasskeyGateState): void {
  pendingPasskeyGateState = next;
  if (next.active && (next.phase === 'passkey_required' || next.phase === 'totp_required') && next.uid) {
    writePersistedPendingPasskeyUid(next.uid);
  } else if (!next.active) {
    writePersistedPendingPasskeyUid(undefined);
  }
  pendingPasskeyGateListeners.forEach((cb) => cb());
}

export function clearPendingPasskeyGate(): void {
  setPendingPasskeyGate({ active: false, phase: 'idle' });
}

function subscribePendingPasskeyGate(cb: () => void): () => void {
  pendingPasskeyGateListeners.add(cb);
  return () => pendingPasskeyGateListeners.delete(cb);
}

export function usePendingPasskeyGate(): PendingPasskeyGateState {
  return useSyncExternalStore(
    subscribePendingPasskeyGate,
    getPendingPasskeyGate,
    getPendingPasskeyGate
  );
}

// ============================================================
// D. REAL SESSION TRACKING, DEVICE TRUST & LOGOUT ALL DEVICES
// ============================================================
let cachedSessionContext: {
  data: { ipAddress: string; userAgent: string; nowMs: number };
  fetchedAtMs: number;
} | null = null;
let inFlightSessionContext: Promise<{
  ipAddress: string;
  userAgent: string;
  nowMs: number;
}> | null = null;

export async function fetchRealSessionContext(): Promise<{
  ipAddress: string;
  userAgent: string;
  nowMs: number;
}> {
  if (cachedSessionContext && Date.now() - cachedSessionContext.fetchedAtMs < 5 * 60 * 1000) {
    return { ...cachedSessionContext.data, nowMs: Date.now() };
  }
  if (inFlightSessionContext) {
    return inFlightSessionContext;
  }

  inFlightSessionContext = (async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/session-context'), { cache: 'no-store' });
      if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
        const data = await res.json();
        const resolved = {
          ipAddress: String(data.ipAddress || 'unknown').slice(0, 64),
          userAgent: String(data.userAgent || navigator.userAgent || '').slice(0, 256),
          nowMs: Number(data.nowMs || Date.now()),
        };
        cachedSessionContext = { data: resolved, fetchedAtMs: Date.now() };
        return resolved;
      }
    } catch {
      // Fallback to browser context if Express endpoint unreachable
    } finally {
      inFlightSessionContext = null;
    }
    return {
      ipAddress: 'client-direct',
      userAgent: (navigator.userAgent || '').slice(0, 256),
      nowMs: Date.now(),
    };
  })();

  return inFlightSessionContext;
}

export interface SessionTrustResult {
  sessionStartedMs: number;
  sessionId: string;
  deviceId: string;
  deviceName: string;
  platform: string;
  ipAddress: string;
  isTrustedDevice: boolean;
  isNewDevice: boolean;
  isSuspiciousIp: boolean;
  needsDeviceVerification: boolean;
  hasPasskeys: boolean;
  hasTotp: boolean;
}

export async function recordCurrentSecuritySession(
  uid: string,
  opts?: { hasAppLockPin?: boolean }
): Promise<SessionTrustResult> {
  const deviceId = getOrCreateDeviceId(uid);
  const meta = detectDeviceMeta();
  const ctx = await fetchRealSessionContext();
  const sessionId = `${uid}_${deviceId}`;
  const sessionStartedMs = Date.now();
  try {
    localStorage.setItem(`cwf_session_started_${uid}`, String(sessionStartedMs));
  } catch {
    // ignore
  }

  let isTrustedDevice = true;
  let isNewDevice = false;
  let isSuspiciousIp = false;
  let needsDeviceVerification = false;
  let hasPasskeys = false;
  let hasTotp = false;

  try {
    const [recentSnap, passkeySnap, secSnap] = await Promise.all([
      getDocs(query(collection(db, 'security_sessions'), where('uid', '==', uid), limit(50))),
      getDocs(query(collection(db, 'user_passkeys'), where('uid', '==', uid), limit(50))),
      getDoc(doc(db, 'user_security', uid)).catch(() => null),
    ]);

    hasPasskeys = passkeySnap.size > 0;
    hasTotp = Boolean(secSnap?.exists() && secSnap.data()?.totpEnabled);
    const hasSecurityFactor = hasPasskeys || hasTotp || Boolean(opts?.hasAppLockPin);

    const existingCurrentDoc = recentSnap.docs.find((d) => d.id === sessionId);
    const otherDocs = recentSnap.docs.filter((d) => d.id !== sessionId);

    const knownIps = new Set(recentSnap.docs.map((d) => String(d.data().ipAddress || '')));
    isSuspiciousIp =
      otherDocs.length > 0 &&
      ctx.ipAddress !== 'unknown' &&
      ctx.ipAddress !== 'client-direct' &&
      !knownIps.has(ctx.ipAddress);

    if (!existingCurrentDoc) {
      // First device on this account is automatically trusted on initial login
      if (otherDocs.length === 0) {
        isTrustedDevice = true;
        isNewDevice = false;
        needsDeviceVerification = false;
      } else {
        isNewDevice = true;
        isTrustedDevice = false;
        needsDeviceVerification = hasSecurityFactor || isSuspiciousIp;
      }
    } else {
      const existingData = existingCurrentDoc.data();
      if (existingData.revoked === true || existingData.trusted === false) {
        isNewDevice = existingData.revoked === true;
        isTrustedDevice = false;
        needsDeviceVerification = hasSecurityFactor || isSuspiciousIp || existingData.revoked === true;
      } else {
        // Already trusted (or legacy unrevoked same-browser session) -> never repeatedly challenge!
        isTrustedDevice = true;
        isNewDevice = false;
        needsDeviceVerification = false;
      }
    }

    const nextTrusted = isTrustedDevice && !needsDeviceVerification;

    await setDoc(
      doc(db, 'security_sessions', sessionId),
      {
        id: sessionId,
        uid,
        deviceId,
        deviceName: meta.deviceName,
        platform: meta.platform,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent || meta.userAgent,
        createdAtMs: existingCurrentDoc
          ? Number(existingCurrentDoc.data().createdAtMs || sessionStartedMs)
          : sessionStartedMs,
        lastActiveMs: sessionStartedMs,
        revoked: false,
        suspicious: isSuspiciousIp,
        trusted: nextTrusted,
        verifiedAtMs: nextTrusted
          ? Number(existingCurrentDoc?.data().verifiedAtMs || sessionStartedMs)
          : 0,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    if (isSuspiciousIp) {
      await logSecurityEvent(
        uid,
        'suspicious_login',
        `New login from unrecognized IP ${ctx.ipAddress} (${meta.deviceName})`,
        ctx.ipAddress,
        meta.deviceName
      );
    } else if (isNewDevice) {
      await logSecurityEvent(
        uid,
        'login',
        `New device detected: ${meta.deviceName}`,
        ctx.ipAddress,
        meta.deviceName
      );
    }
  } catch {
    // Fail safe without locking out offline startup if device was not explicitly untrusted
  }

  return {
    sessionStartedMs,
    sessionId,
    deviceId,
    deviceName: meta.deviceName,
    platform: meta.platform,
    ipAddress: ctx.ipAddress,
    isTrustedDevice,
    isNewDevice,
    isSuspiciousIp,
    needsDeviceVerification,
    hasPasskeys,
    hasTotp,
  };
}

export async function markCurrentDeviceTrusted(uid: string, methodLabel: string): Promise<void> {
  const deviceId = getOrCreateDeviceId(uid);
  const meta = detectDeviceMeta();
  const sessionId = `${uid}_${deviceId}`;
  const nowMs = Date.now();
  await updateDoc(doc(db, 'security_sessions', sessionId), {
    trusted: true,
    verifiedAtMs: nowMs,
    suspicious: false,
    revoked: false,
    lastActiveMs: nowMs,
    updatedAt: serverTimestamp(),
  });
  await logSecurityEvent(
    uid,
    'device_verified',
    `Trusted device "${meta.deviceName}" verified via ${methodLabel}.`,
    undefined,
    meta.deviceName
  );
}

export function getLocalSessionStartedMs(uid: string): number {
  try {
    return Number(localStorage.getItem(`cwf_session_started_${uid}`) || 0);
  } catch {
    return 0;
  }
}

export async function logSecurityEvent(
  uid: string,
  eventType: SecurityEventRecord['eventType'],
  summary: string,
  knownIp?: string,
  knownDevice?: string
): Promise<void> {
  const ctx = knownIp ? { ipAddress: knownIp } : await fetchRealSessionContext();
  const deviceName = knownDevice || detectDeviceMeta().deviceName;
  const id = `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  await setDoc(doc(db, 'security_events', id), {
    id,
    uid,
    eventType,
    summary: summary.slice(0, 240),
    ipAddress: String(ctx.ipAddress || 'unknown').slice(0, 64),
    deviceName: deviceName.slice(0, 80),
    acknowledged: eventType === 'login' || eventType === 'device_verified',
    createdAtMs: Date.now(),
    createdAt: serverTimestamp(),
  });
}

export function subscribeSecuritySessions(
  uid: string,
  onData: (sessions: SecuritySessionRecord[]) => void
): () => void {
  const q = query(collection(db, 'security_sessions'), where('uid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: String(data.uid || uid),
            deviceId: String(data.deviceId || ''),
            deviceName: String(data.deviceName || 'Web Browser'),
            platform: String(data.platform || 'Web'),
            ipAddress: String(data.ipAddress || 'unknown'),
            userAgent: String(data.userAgent || ''),
            createdAtMs: Number(data.createdAtMs || 0),
            lastActiveMs: Number(data.lastActiveMs || 0),
            lastActiveText: formatTimestampLabel(data.updatedAt),
            revoked: Boolean(data.revoked),
            suspicious: Boolean(data.suspicious),
            trusted: data.trusted === undefined ? true : Boolean(data.trusted),
            verifiedAtMs: Number(data.verifiedAtMs || 0),
          } as SecuritySessionRecord;
        })
        .sort((a, b) => b.lastActiveMs - a.lastActiveMs);
      onData(items);
    },
    () => onData([])
  );
}

export function subscribeSecurityEvents(
  uid: string,
  onData: (events: SecurityEventRecord[]) => void
): () => void {
  const q = query(
    collection(db, 'security_events'),
    where('uid', '==', uid),
    orderBy('createdAtMs', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.slice(0, 40).map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: String(data.uid || uid),
          eventType: (data.eventType || 'login') as SecurityEventRecord['eventType'],
          summary: String(data.summary || ''),
          ipAddress: String(data.ipAddress || 'unknown'),
          deviceName: String(data.deviceName || ''),
          acknowledged: Boolean(data.acknowledged),
          createdAtMs: Number(data.createdAtMs || 0),
          createdAtText: formatTimestampLabel(data.createdAt),
        } as SecurityEventRecord;
      });
      onData(list);
    },
    () => onData([])
  );
}

export async function acknowledgeSecurityEvent(eventId: string): Promise<void> {
  await updateDoc(doc(db, 'security_events', eventId), { acknowledged: true });
}

export async function revokeAllOtherSessions(uid: string): Promise<void> {
  const currentDeviceId = getOrCreateDeviceId(uid);
  const nowMs = Date.now();
  try {
    localStorage.setItem(`cwf_session_started_${uid}`, String(nowMs + 500));
  } catch {
    // ignore
  }

  const existing = await getDoc(doc(db, 'user_security', uid));
  const curData = existing.exists() ? existing.data() : {};
  await setDoc(
    doc(db, 'user_security', uid),
    {
      uid,
      totpEnabled: Boolean(curData.totpEnabled),
      totpSecretBase32: String(curData.totpSecretBase32 || ''),
      totpVerifiedAtMs: Number(curData.totpVerifiedAtMs || 0),
      backupCodeHashes: Array.isArray(curData.backupCodeHashes) ? curData.backupCodeHashes : [],
      minValidSessionMs: nowMs,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  const sessionsSnap = await getDocs(
    query(collection(db, 'security_sessions'), where('uid', '==', uid))
  );
  const batch = writeBatch(db);
  sessionsSnap.docs.forEach((d) => {
    if (d.data().deviceId !== currentDeviceId) {
      batch.update(d.ref, {
        revoked: true,
        trusted: false,
        updatedAt: serverTimestamp(),
      });
    }
  });
  await batch.commit();
  await logSecurityEvent(uid, 'sessions_revoked', 'Signed out all other active devices & sessions.');
  void emitClientGlobalNotificationEvent({
    category: 'security',
    eventType: 'security_credential_updated',
    title: 'All Other Sessions Signed Out',
    message: 'All other active sessions and devices were revoked from Security Center.',
    priority: 'high',
    destination: { kind: 'security_settings' },
    dedupeKey: `sess_rev_${Math.floor(Date.now() / 15000)}`,
  });
}

export async function changeAccountPasswordWithReauth(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Password changes require an email-based authenticated account.');
  }
  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  if (!hasPasswordProvider) {
    throw new Error('Password changes are not supported for Google-only Sign-In accounts.');
  }
  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, newPassword);
  await logSecurityEvent(user.uid, 'password_changed', 'Account password updated after reauthentication.');
  void emitClientGlobalNotificationEvent({
    category: 'security',
    eventType: 'security_credential_updated',
    title: 'Account Password Updated',
    message: 'Your NEXUS account password was changed. Review Security Settings immediately if this was not you.',
    priority: 'urgent',
    destination: { kind: 'security_settings' },
    dedupeKey: `pwd_chg_${Math.floor(Date.now() / 15000)}`,
  });
}

// ============================================================
// E. LOGIN BRUTE-FORCE PROTECTION, CAPTCHA & ADMIN MONITORING
// ============================================================
export interface LoginCaptchaChallenge {
  challengeId: string;
  prompt: string;
  expiresAtMs: number;
  turnstileSiteKey?: string;
}

export interface LoginPreflightResponse {
  ok: boolean;
  allowed: boolean;
  locked?: boolean;
  retryAfterSec?: number;
  failCount?: number;
  remainingBeforeLock?: number;
  captchaRequired?: boolean;
  captcha?: LoginCaptchaChallenge;
  guardToken?: string;
  error?: string;
}

export interface AdminSecurityLoginPolicy {
  maxFailedAttempts: number;
  lockoutDurationSec: number;
  captchaAfterFailures: number;
  enforceCaptchaOnSuspicious: boolean;
  alertOnNewDevice: boolean;
  updatedAtMs: number;
  updatedByEmail?: string;
}

export interface AdminSecurityOverviewResponse {
  ok: boolean;
  policy: AdminSecurityLoginPolicy;
  activeLocks: Array<{
    key: string;
    maskedEmail: string;
    ipAddress: string;
    failCount: number;
    locked: boolean;
    remainingLockSec: number;
    suspicious: boolean;
    lastAttemptMs: number;
  }>;
  recentEvents: Array<{
    id: string;
    kind: string;
    maskedTarget: string;
    ipAddress: string;
    detail: string;
    createdAtMs: number;
  }>;
  capabilities: {
    turnstileConfigured: boolean;
    builtInCaptchaReady: boolean;
    webAuthnReady: boolean;
  };
}

function getGuardStorageKey(email: string): string {
  return `cwf_login_guard_${email.trim().toLowerCase()}`;
}

function readGuardToken(email: string): string {
  try {
    return sessionStorage.getItem(getGuardStorageKey(email)) || '';
  } catch {
    return '';
  }
}

function writeGuardToken(email: string, token?: string): void {
  try {
    const key = getGuardStorageKey(email);
    if (token) sessionStorage.setItem(key, token);
    else sessionStorage.removeItem(key);
  } catch {
    // ignore storage limits
  }
}

export async function loginPreflightCheck(params: {
  email: string;
  captchaChallengeId?: string;
  captchaAnswer?: string;
  turnstileToken?: string;
}): Promise<LoginPreflightResponse> {
  try {
    const res = await apiFetch('/api/security/login-preflight', {
      method: 'POST',
      withAuth: false,
      body: JSON.stringify({
        email: params.email,
        guardToken: readGuardToken(params.email),
        captchaChallengeId: params.captchaChallengeId,
        captchaAnswer: params.captchaAnswer,
        turnstileToken: params.turnstileToken,
      }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json') || res.status >= 500) {
      return { ok: true, allowed: true };
    }
    const data = (await res.json().catch(() => null)) as LoginPreflightResponse | null;
    if (!data || typeof data !== 'object') {
      return { ok: true, allowed: true };
    }
    if (data.guardToken) {
      writeGuardToken(params.email, data.guardToken);
    }
    const isRateLocked = Boolean(data.locked);
    return {
      ok: isRateLocked ? false : true,
      allowed: !isRateLocked,
      locked: isRateLocked,
      retryAfterSec: data.retryAfterSec,
      failCount: data.failCount,
      remainingBeforeLock: data.remainingBeforeLock,
      captchaRequired: false,
      guardToken: data.guardToken,
      error: isRateLocked ? data.error : undefined,
    };
  } catch {
    // Allow Firebase sign-in cleanly if offline or local proxy unreachable
    return { ok: true, allowed: true };
  }
}

export async function reportLoginAttemptResult(params: {
  email: string;
  outcome: 'success' | 'failure';
}): Promise<LoginPreflightResponse> {
  try {
    const res = await apiFetch('/api/security/login-attempt', {
      method: 'POST',
      withAuth: params.outcome === 'success',
      body: JSON.stringify({
        email: params.email,
        outcome: params.outcome,
        guardToken: readGuardToken(params.email),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as LoginPreflightResponse;
    if (params.outcome === 'success') {
      writeGuardToken(params.email, '');
    } else if (data.guardToken) {
      writeGuardToken(params.email, data.guardToken);
    }
    return data;
  } catch {
    return { ok: true, allowed: true };
  }
}

export async function fetchLoginCaptchaChallenge(): Promise<LoginCaptchaChallenge | null> {
  try {
    const res = await apiFetch('/api/security/captcha-challenge', {
      method: 'GET',
      withAuth: false,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean } & Partial<LoginCaptchaChallenge>;
    if (!data.challengeId || !data.prompt) return null;
    return {
      challengeId: data.challengeId,
      prompt: data.prompt,
      expiresAtMs: Number(data.expiresAtMs || Date.now() + 180_000),
      turnstileSiteKey: data.turnstileSiteKey,
    };
  } catch {
    return null;
  }
}

export async function fetchAdminSecurityOverview(): Promise<AdminSecurityOverviewResponse> {
  const res = await apiFetch('/api/admin/security/overview', {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as AdminSecurityOverviewResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to load server login protection telemetry.');
  }
  return data;
}

export async function updateAdminSecurityPolicy(
  patch: Partial<AdminSecurityLoginPolicy>
): Promise<AdminSecurityLoginPolicy> {
  const res = await apiFetch('/api/admin/security/policy', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    policy?: AdminSecurityLoginPolicy;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.policy) {
    throw new Error(data.error || 'Unable to update login security policy.');
  }
  return data.policy;
}

export async function unblockLoginGuardKey(key: string): Promise<void> {
  const res = await apiFetch('/api/admin/security/unblock', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ key }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to clear temporary lock.');
  }
}

export async function recordTrustedLoginSession(opts?: {
  activityType?: 'login' | 'session_resume' | 'password_login' | 'google_login' | 'passkey_login' | 'phone_login' | 'admin_login';
  force?: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const sessionKey = `nexus_legal_session_logged_${user.uid}`;
  try {
    if (!opts?.force && sessionStorage.getItem(sessionKey) === '1') {
      return;
    }
  } catch {
    // ignore storage limits
  }

  const deviceId = getOrCreateDeviceId(user.uid);
  const sessionId = `${user.uid}_${deviceId}`;
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true);
  const isAndroidBridge =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { AndroidBiometric?: unknown }).AndroidBiometric || /wv|Android.*Version\/\d/i.test(navigator.userAgent || ''));

  const platformOrigin: 'web' | 'pwa' | 'android_apk' = isAndroidBridge
    ? 'android_apk'
    : isStandalone
      ? 'pwa'
      : 'web';

  const providerId = user.providerData?.[0]?.providerId || '';
  const inferredActivity =
    opts?.activityType ||
    (providerId === 'google.com'
      ? 'google_login'
      : providerId === 'phone'
        ? 'phone_login'
        : providerId === 'password'
          ? 'password_login'
          : 'session_resume');

  try {
    const res = await apiFetch('/api/legal/record-session', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        sessionId,
        activityType: inferredActivity,
        platformOrigin,
      }),
    });
    if (res.ok) {
      try {
        sessionStorage.setItem(sessionKey, '1');
      } catch {
        // ignore
      }
    }
  } catch {
    // Non-blocking legal telemetry ping
  }
}


