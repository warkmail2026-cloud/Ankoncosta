import { initializeApp } from 'firebase/app';
import {
  ActionCodeSettings,
  browserLocalPersistence,
  FacebookAuthProvider,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  User as FirebaseUser,
  UserCredential,
} from 'firebase/auth';
import { Database, getDatabase } from 'firebase/database';
import {
  doc,
  Firestore,
  FirestoreSettings,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import defaultFirebaseConfig from '../firebase-applet-config.json';
import {
  registerFirebaseRecoveryProbe,
  reportFirebaseFailure,
  reportFirebaseSuccess,
} from './services/firebaseResilienceService';

export interface ActiveFirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId: string;
  databaseURL?: string;
  measurementId?: string;
}

export const ACTIVE_FIREBASE_OVERRIDE_KEY = 'nexus_active_firebase_override_v1';

function resolveActiveFirebaseConfig(): {
  config: ActiveFirebaseWebConfig;
  isOverride: boolean;
} {
  const fallback: ActiveFirebaseWebConfig = {
    ...(defaultFirebaseConfig as ActiveFirebaseWebConfig),
    firestoreDatabaseId:
      (defaultFirebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || '(default)',
  };

  if (typeof window === 'undefined') {
    return { config: fallback, isOverride: false };
  }

  try {
    const raw = window.localStorage.getItem(ACTIVE_FIREBASE_OVERRIDE_KEY);
    if (!raw) return { config: fallback, isOverride: false };
    const parsed = JSON.parse(raw) as Partial<ActiveFirebaseWebConfig>;
    if (
      parsed &&
      typeof parsed.apiKey === 'string' &&
      parsed.apiKey.trim().length >= 16 &&
      typeof parsed.projectId === 'string' &&
      /^[a-z0-9][a-z0-9-]{4,61}[a-z0-9]$/.test(parsed.projectId.trim()) &&
      typeof parsed.authDomain === 'string' &&
      parsed.authDomain.trim().includes('.') &&
      typeof parsed.appId === 'string' &&
      parsed.appId.trim().includes(':')
    ) {
      return {
        config: {
          apiKey: parsed.apiKey.trim(),
          authDomain: parsed.authDomain.trim(),
          projectId: parsed.projectId.trim(),
          storageBucket: (parsed.storageBucket || `${parsed.projectId.trim()}.firebasestorage.app`).trim(),
          messagingSenderId: String(parsed.messagingSenderId || '').trim(),
          appId: parsed.appId.trim(),
          firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)').trim() || '(default)',
          ...(typeof parsed.databaseURL === 'string' && parsed.databaseURL.trim().startsWith('https://')
            ? { databaseURL: parsed.databaseURL.trim() }
            : {}),
          ...(typeof parsed.measurementId === 'string' && parsed.measurementId.trim()
            ? { measurementId: parsed.measurementId.trim() }
            : {}),
        },
        isOverride: true,
      };
    }
  } catch {
    // Fallback safely to bundled config if localStorage override is corrupt
  }

  return { config: fallback, isOverride: false };
}

const resolvedFirebase = resolveActiveFirebaseConfig();
export const activeFirebaseConfig: ActiveFirebaseWebConfig = resolvedFirebase.config;
export const isUsingTransferredFirebaseOverride: boolean = resolvedFirebase.isOverride;
const firebaseConfig = activeFirebaseConfig;

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  const isBrowser = typeof window !== 'undefined';
  const settings: FirestoreSettings = {};
  if (isBrowser) {
    // Keep memoryLocalCache in iframe, Cloud Run, and mobile WebView environments
    // to avoid IndexedDB tab lock conflicts and stale offline write queues.
    // Use auto-detect long polling instead of forcing legacy long-polling, which
    // can mis-sequence PersistentWriteStream handshakes (assertion da08).
    settings.localCache = memoryLocalCache();
    settings.experimentalAutoDetectLongPolling = true;
  }
  try {
    return initializeFirestore(app, settings, firebaseConfig.firestoreDatabaseId);
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const storage = getStorage(app);

let rtdbInstance: Database | null = null;
try {
  const databaseUrl =
    firebaseConfig.databaseURL ||
    `https://${firebaseConfig.projectId}-default-rtdb.firebaseio.com`;
  rtdbInstance = getDatabase(app, databaseUrl);
} catch (err) {
  console.warn('Realtime Database initialization skipped:', err);
}
export const rtdb = rtdbInstance;

export { app };

// Persist authenticated sessions across reloads and expose readiness promise
export const authPersistenceReady: Promise<void> = setPersistence(
  auth,
  browserLocalPersistence
).catch((err) => {
  console.warn('Auth persistence setup warning:', err);
});

export function isTransientAuthNetworkError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code.toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'auth/network-request-failed' ||
    msg.includes('auth/network-request-failed') ||
    msg.includes('fetching auth token failed')
  );
}

export function isOfflineFirestoreError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code.toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    isTransientAuthNetworkError(error) ||
    msg.includes('the client is offline') ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('could not reach cloud firestore backend')
  );
}

/**
 * Only provide a custom continue URL to Firebase email actions when running on
 * a real HTTPS web domain. Localhost, Capacitor APK schemes, and Android WebView
 * appassets origins would otherwise trigger auth/unauthorized-continue-uri.
 */
export function buildSafeActionCodeSettings(): ActionCodeSettings | undefined {
  if (typeof window === 'undefined' || !window.location) return undefined;
  const { protocol, hostname, origin } = window.location;
  if (protocol !== 'https:') return undefined;
  const host = hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === 'appassets.androidplatform.net'
  ) {
    return undefined;
  }
  return {
    url: `${origin}/`,
    handleCodeInApp: false,
  };
}

/**
 * Send a Firebase email verification link with a safe continue URL, and
 * automatically retry using Firebase's default authorized handler URL if the
 * current origin is not yet allowlisted (auth/unauthorized-continue-uri).
 */
export async function sendEmailVerificationSmart(user: FirebaseUser): Promise<void> {
  const settings = buildSafeActionCodeSettings();
  if (!settings) {
    await sendEmailVerification(user);
    return;
  }
  try {
    await sendEmailVerification(user, settings);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (
      code === 'auth/unauthorized-continue-uri' ||
      code === 'auth/invalid-continue-uri' ||
      code === 'auth/missing-continue-uri'
    ) {
      await sendEmailVerification(user);
      return;
    }
    throw err;
  }
}

export function createGoogleAuthProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export async function signInWithGoogleSmart(): Promise<UserCredential | null> {
  const provider = createGoogleAuthProvider();
  try {
    return await signInWithPopup(auth, provider);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      try {
        sessionStorage.setItem('cwf_pending_oauth_redirect', '1');
      } catch {
        // Ignore sessionStorage restriction
      }
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export function createFacebookAuthProvider(): FacebookAuthProvider {
  const provider = new FacebookAuthProvider();
  provider.addScope('email');
  provider.addScope('public_profile');
  provider.setCustomParameters({ display: 'popup' });
  return provider;
}

export async function signInWithFacebookSmart(): Promise<UserCredential | null> {
  const provider = createFacebookAuthProvider();
  try {
    return await signInWithPopup(auth, provider);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      try {
        sessionStorage.setItem('cwf_pending_oauth_redirect', '1');
      } catch {
        // Ignore sessionStorage restriction
      }
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

// Verify Firestore server connectivity after auth settles (non-blocking, retryable & offline-aware)
let connectionVerified = false;
let connectionTestPromise: Promise<void> | null = null;
const CONNECTION_RETRY_DELAYS_MS = [1500];

export function hasPersistedFirebaseAuthSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('firebase:authUser:')) {
        return true;
      }
    }
  } catch {
    // Ignore storage access restrictions
  }
  return false;
}

export async function waitForAuthSettlement(timeoutMs = 8000): Promise<void> {
  await authPersistenceReady.catch(() => {});
  if (typeof auth.authStateReady === 'function') {
    await Promise.race([
      auth.authStateReady().catch(() => {}),
      new Promise<void>((resolve) => {
        if (typeof window !== 'undefined') {
          window.setTimeout(resolve, timeoutMs);
        } else {
          resolve();
        }
      }),
    ]);
  }
}

async function verifyFirestoreRestReachable(): Promise<
  'reachable' | 'invalid-config' | 'network-error'
> {
  if (typeof fetch !== 'function') return 'network-error';
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  if (!projectId) return 'invalid-config';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/test/connection`;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 5000)
      : null;
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller?.signal,
    });
    if (res.ok || res.status === 403) return 'reachable';
    const bodyText = await res.text().catch(() => '');
    const lower = bodyText.toLowerCase();
    if (
      res.status === 404 &&
      lower.includes('document') &&
      lower.includes('not found') &&
      !lower.includes('does not exist')
    ) {
      return 'reachable';
    }
    if (
      lower.includes('does not exist') ||
      res.status === 400
    ) {
      return 'invalid-config';
    }
    return 'reachable';
  } catch {
    return 'network-error';
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

async function testConnection() {
  if (connectionVerified) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return;
  }
  if (connectionTestPromise) return connectionTestPromise;
  connectionTestPromise = (async () => {
    try {
      await waitForAuthSettlement();
      let lastError: unknown = null;
      for (let attempt = 0; attempt <= CONNECTION_RETRY_DELAYS_MS.length; attempt += 1) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          return;
        }
        try {
          await getDocFromServer(doc(db, 'test', 'connection'));
          connectionVerified = true;
          reportFirebaseSuccess('firestore');
          return;
        } catch (error) {
          lastError = error;
          if (!isOfflineFirestoreError(error) || attempt >= CONNECTION_RETRY_DELAYS_MS.length) {
            break;
          }
          const delayMs = CONNECTION_RETRY_DELAYS_MS[attempt];
          await new Promise<void>((resolve) => {
            if (typeof window !== 'undefined') {
              window.setTimeout(resolve, delayMs);
            } else {
              resolve();
            }
          });
        }
      }

      if (
        lastError &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        if (isTransientAuthNetworkError(lastError)) {
          reportFirebaseFailure('auth', lastError, 'testConnection');
          console.warn(
            'Firestore connectivity check deferred after transient auth network error; will retry when network stabilizes.'
          );
        } else if (
          lastError instanceof Error &&
          lastError.message.includes('the client is offline')
        ) {
          const restStatus = await verifyFirestoreRestReachable();
          if (restStatus === 'invalid-config') {
            reportFirebaseFailure('firestore', lastError, 'testConnection:invalid-config');
            console.error('Please check your Firebase configuration.');
          } else if (restStatus === 'reachable') {
            connectionVerified = true;
            reportFirebaseSuccess('firestore');
            console.warn(
              'Firestore streaming channel timed out; REST endpoint verified reachable.'
            );
          } else {
            reportFirebaseFailure('firestore', lastError, 'testConnection:unreachable');
            console.warn(
              'Firestore connectivity check deferred due to temporary network unavailability; client will auto-reconnect.'
            );
          }
        } else {
          reportFirebaseFailure('firestore', lastError, 'testConnection');
        }
      }
    } finally {
      connectionTestPromise = null;
    }
  })();
  return connectionTestPromise;
}

registerFirebaseRecoveryProbe(async () => {
  const restStatus = await verifyFirestoreRestReachable();
  return restStatus === 'reachable';
});
if (typeof window !== 'undefined') {
  const scheduleCheck = () => {
    window.setTimeout(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        const onVisible = () => {
          if (document.visibilityState === 'visible') {
            document.removeEventListener('visibilitychange', onVisible);
            void testConnection().catch(() => {});
          }
        };
        document.addEventListener('visibilitychange', onVisible);
        return;
      }
      void testConnection().catch(() => {});
    }, 2000);
  };
  if ('requestIdleCallback' in window) {
    (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void })
      .requestIdleCallback(scheduleCheck, { timeout: 2500 });
  } else {
    scheduleCheck();
  }
  window.addEventListener('online', () => {
    void testConnection().catch(() => {});
  });
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  reportFirebaseFailure('firestore', error, path || operationType);
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isTargetIdConflictError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return msg.includes('Target ID already exists');
}

export async function withTargetIdRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 2
): Promise<T> {
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (!isTargetIdConflictError(error) || attempt >= maxRetries) {
        throw error;
      }
      attempt += 1;
      const delayMs = attempt === 1 ? 120 : 280;
      await new Promise((resolve) => window.setTimeout(resolve, delayMs));
    }
  }
}
