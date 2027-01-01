import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { sendEmailVerificationSmart } from '../firebase';
import { DEFAULT_SECONDARY_FIREBASE_CONFIG } from './multiFirebaseManager';

export type MarketplaceAccountStatus = 'active' | 'pending_verification' | 'suspended';
export type MarketplaceUserRole = 'buyer' | 'seller' | 'admin';

export interface MarketplaceUserProfileDoc {
  uid: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  profilePictureUrl: string;
  createdAtIso: string;
  accountStatus: MarketplaceAccountStatus;
  role: MarketplaceUserRole;
  emailVerified: boolean;
  phoneVerified: boolean;
  authProvider: 'password' | 'google';
}

export enum MarketplaceFsOperation {
  GET = 'get',
  CREATE = 'create',
  UPDATE = 'update',
}

export interface MarketplaceFsErrorInfo {
  error: string;
  operationType: MarketplaceFsOperation;
  path: string;
  projectId: string;
  authInfo: {
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
  };
}

// Reuse the exact secondary Firebase project already defined in multiFirebaseManager.ts
// App name matches multiFirebaseManager so initializeApp() is NEVER duplicated.
export const MARKETPLACE_SECONDARY_PROJECT_ID = DEFAULT_SECONDARY_FIREBASE_CONFIG.projectId;
const SECONDARY_APP_NAME = `nexus-sec-${MARKETPLACE_SECONDARY_PROJECT_ID}`;

function getOrInitMarketplaceSecondaryApp(): FirebaseApp {
  const existing = getApps().find((a) => a.name === SECONDARY_APP_NAME);
  if (existing) return existing;
  return initializeApp(
    {
      apiKey: DEFAULT_SECONDARY_FIREBASE_CONFIG.apiKey,
      authDomain: DEFAULT_SECONDARY_FIREBASE_CONFIG.authDomain,
      projectId: DEFAULT_SECONDARY_FIREBASE_CONFIG.projectId,
      storageBucket: DEFAULT_SECONDARY_FIREBASE_CONFIG.storageBucket,
      messagingSenderId: DEFAULT_SECONDARY_FIREBASE_CONFIG.messagingSenderId,
      appId: DEFAULT_SECONDARY_FIREBASE_CONFIG.appId,
      ...(DEFAULT_SECONDARY_FIREBASE_CONFIG.measurementId
        ? { measurementId: DEFAULT_SECONDARY_FIREBASE_CONFIG.measurementId }
        : {}),
    },
    SECONDARY_APP_NAME
  );
}

export const marketplaceSecondaryApp: FirebaseApp = getOrInitMarketplaceSecondaryApp();
export const marketplaceAuth: Auth = getAuth(marketplaceSecondaryApp);
export const marketplaceDb: Firestore =
  DEFAULT_SECONDARY_FIREBASE_CONFIG.firestoreDatabaseId &&
  DEFAULT_SECONDARY_FIREBASE_CONFIG.firestoreDatabaseId !== '(default)'
    ? getFirestore(marketplaceSecondaryApp, DEFAULT_SECONDARY_FIREBASE_CONFIG.firestoreDatabaseId)
    : getFirestore(marketplaceSecondaryApp);

export const MARKETPLACE_USERS_COLLECTION = 'users';

export function logMarketplaceFirestoreError(
  error: unknown,
  operationType: MarketplaceFsOperation,
  path: string
): MarketplaceFsErrorInfo {
  const current = marketplaceAuth.currentUser;
  const info: MarketplaceFsErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    projectId: MARKETPLACE_SECONDARY_PROJECT_ID,
    authInfo: {
      userId: current?.uid,
      email: current?.email,
      emailVerified: current?.emailVerified,
    },
  };
  console.warn('[Marketplace Secondary Firestore Error]', info);
  return info;
}

export async function applyMarketplacePersistence(rememberMe: boolean): Promise<void> {
  try {
    await setPersistence(
      marketplaceAuth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence
    );
  } catch {
    // Browser storage restrictions may fall back to in-memory persistence
  }
}

export function getActiveMarketplaceUser(): FirebaseUser | null {
  return marketplaceAuth.currentUser;
}

export async function getMarketplaceIdToken(forceRefresh = false): Promise<string | null> {
  const user = marketplaceAuth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

function sanitizeField(val: string | null | undefined, maxLen: number): string {
  return String(val || '').trim().slice(0, maxLen);
}

/**
 * Create or update the user's profile in the SECOND Firebase Firestore `users/{uid}` collection.
 * NEVER stores plain-text passwords.
 */
export async function upsertMarketplaceUserProfile(params: {
  user: FirebaseUser;
  fullName?: string;
  phoneNumber?: string;
  authProvider: 'password' | 'google';
  accountStatus?: MarketplaceAccountStatus;
  phoneVerified?: boolean;
}): Promise<MarketplaceUserProfileDoc> {
  const { user, authProvider } = params;
  const docPath = `${MARKETPLACE_USERS_COLLECTION}/${user.uid}`;
  const ref = doc(marketplaceDb, MARKETPLACE_USERS_COLLECTION, user.uid);
  const nowIso = new Date().toISOString();

  let existingData: Record<string, unknown> | null = null;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      existingData = snap.data() as Record<string, unknown>;
    }
  } catch (err) {
    logMarketplaceFirestoreError(err, MarketplaceFsOperation.GET, docPath);
  }

  const resolvedFullName =
    sanitizeField(params.fullName, 120) ||
    sanitizeField(user.displayName, 120) ||
    sanitizeField(typeof existingData?.fullName === 'string' ? existingData.fullName : '', 120) ||
    sanitizeField(user.email?.split('@')[0], 120) ||
    'Marketplace User';

  const resolvedEmail = sanitizeField(
    user.email || (typeof existingData?.email === 'string' ? existingData.email : ''),
    160
  );

  const resolvedPhone =
    sanitizeField(params.phoneNumber, 32) ||
    sanitizeField(user.phoneNumber, 32) ||
    sanitizeField(typeof existingData?.phoneNumber === 'string' ? existingData.phoneNumber : '', 32);

  const resolvedPhoto =
    sanitizeField(user.photoURL, 500) ||
    sanitizeField(
      typeof existingData?.profilePictureUrl === 'string' ? existingData.profilePictureUrl : '',
      500
    );

  if (!existingData) {
    const initialStatus: MarketplaceAccountStatus =
      params.accountStatus || (user.emailVerified ? 'active' : 'pending_verification');
    const createPayload = {
      uid: user.uid,
      fullName: resolvedFullName,
      email: resolvedEmail,
      phoneNumber: resolvedPhone,
      profilePictureUrl: resolvedPhoto,
      createdAt: serverTimestamp(),
      createdAtIso: nowIso,
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      accountStatus: initialStatus,
      role: 'buyer' as MarketplaceUserRole,
      emailVerified: Boolean(user.emailVerified),
      phoneVerified: Boolean(params.phoneVerified),
      authProvider,
    };
    try {
      await setDoc(ref, createPayload);
    } catch (err) {
      logMarketplaceFirestoreError(err, MarketplaceFsOperation.CREATE, docPath);
      throw err;
    }
    return {
      uid: user.uid,
      fullName: resolvedFullName,
      email: resolvedEmail,
      phoneNumber: resolvedPhone,
      profilePictureUrl: resolvedPhoto,
      createdAtIso: nowIso,
      accountStatus: initialStatus,
      role: 'buyer',
      emailVerified: Boolean(user.emailVerified),
      phoneVerified: Boolean(params.phoneVerified),
      authProvider,
    };
  }

  const updatePayload: Record<string, unknown> = {
    fullName: resolvedFullName,
    phoneNumber: resolvedPhone,
    profilePictureUrl: resolvedPhoto,
    updatedAt: serverTimestamp(),
    lastLoginAt: serverTimestamp(),
    emailVerified: Boolean(user.emailVerified),
  };
  if (typeof params.phoneVerified === 'boolean') {
    updatePayload.phoneVerified = params.phoneVerified;
  }

  try {
    await updateDoc(ref, updatePayload);
  } catch (err) {
    logMarketplaceFirestoreError(err, MarketplaceFsOperation.UPDATE, docPath);
  }

  const existingRole = existingData.role;
  const role: MarketplaceUserRole =
    existingRole === 'admin' || existingRole === 'seller' || existingRole === 'buyer'
      ? existingRole
      : 'buyer';
  const existingStatus = existingData.accountStatus;
  const accountStatus: MarketplaceAccountStatus =
    existingStatus === 'suspended' || existingStatus === 'pending_verification' || existingStatus === 'active'
      ? existingStatus
      : 'active';

  return {
    uid: user.uid,
    fullName: resolvedFullName,
    email: resolvedEmail,
    phoneNumber: resolvedPhone,
    profilePictureUrl: resolvedPhoto,
    createdAtIso:
      typeof existingData.createdAtIso === 'string' && existingData.createdAtIso
        ? existingData.createdAtIso
        : nowIso,
    accountStatus,
    role,
    emailVerified: Boolean(user.emailVerified),
    phoneVerified: Boolean(params.phoneVerified ?? existingData.phoneVerified),
    authProvider: existingData.authProvider === 'google' ? 'google' : authProvider,
  };
}

export async function fetchMarketplaceUserProfile(
  uid: string
): Promise<MarketplaceUserProfileDoc | null> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return null;
  const docPath = `${MARKETPLACE_USERS_COLLECTION}/${cleanUid}`;
  try {
    const snap = await getDoc(doc(marketplaceDb, MARKETPLACE_USERS_COLLECTION, cleanUid));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      uid: cleanUid,
      fullName: String(d.fullName || ''),
      email: String(d.email || ''),
      phoneNumber: String(d.phoneNumber || ''),
      profilePictureUrl: String(d.profilePictureUrl || ''),
      createdAtIso: String(d.createdAtIso || ''),
      accountStatus:
        d.accountStatus === 'suspended' || d.accountStatus === 'pending_verification'
          ? d.accountStatus
          : 'active',
      role: d.role === 'admin' || d.role === 'seller' ? d.role : 'buyer',
      emailVerified: Boolean(d.emailVerified),
      phoneVerified: Boolean(d.phoneVerified),
      authProvider: d.authProvider === 'google' ? 'google' : 'password',
    };
  } catch (err) {
    logMarketplaceFirestoreError(err, MarketplaceFsOperation.GET, docPath);
    return null;
  }
}

export async function signUpMarketplaceWithEmail(params: {
  fullName: string;
  email: string;
  phoneNumber: string;
  password: string;
  rememberMe: boolean;
}): Promise<{ user: FirebaseUser; profile: MarketplaceUserProfileDoc; firestoreWarning?: string }> {
  await applyMarketplacePersistence(params.rememberMe);
  const cred = await createUserWithEmailAndPassword(
    marketplaceAuth,
    params.email.trim(),
    params.password
  );
  await updateProfile(cred.user, {
    displayName: params.fullName.trim().slice(0, 120),
  }).catch(() => {});

  // Send Firebase email verification link automatically with fallback continue URL
  let verifyWarning: string | undefined;
  try {
    marketplaceAuth.useDeviceLanguage();
    await sendEmailVerificationSmart(cred.user);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    verifyWarning = code.includes('too-many-requests')
      ? 'Too many verification emails sent. Please wait a minute and tap Resend.'
      : err instanceof Error
        ? `Could not send verification email automatically: ${err.message}`
        : 'Could not send verification email automatically. Tap Resend to try again.';
  }

  let profile: MarketplaceUserProfileDoc;
  let firestoreWarning: string | undefined;
  try {
    profile = await upsertMarketplaceUserProfile({
      user: cred.user,
      fullName: params.fullName,
      phoneNumber: params.phoneNumber,
      authProvider: 'password',
      accountStatus: 'pending_verification',
      phoneVerified: false,
    });
  } catch (err) {
    firestoreWarning =
      err instanceof Error
        ? `Account created, but Firestore profile sync needs rules deployed on ${MARKETPLACE_SECONDARY_PROJECT_ID}: ${err.message}`
        : 'Account created, waiting for Firestore security rules sync.';
    profile = {
      uid: cred.user.uid,
      fullName: params.fullName.trim(),
      email: params.email.trim(),
      phoneNumber: params.phoneNumber.trim(),
      profilePictureUrl: cred.user.photoURL || '',
      createdAtIso: new Date().toISOString(),
      accountStatus: 'pending_verification',
      role: 'buyer',
      emailVerified: Boolean(cred.user.emailVerified),
      phoneVerified: false,
      authProvider: 'password',
    };
  }

  return {
    user: cred.user,
    profile,
    firestoreWarning: firestoreWarning || verifyWarning,
  };
}

export async function signInMarketplaceWithEmail(params: {
  email: string;
  password: string;
  rememberMe: boolean;
}): Promise<{ user: FirebaseUser; profile: MarketplaceUserProfileDoc | null }> {
  await applyMarketplacePersistence(params.rememberMe);
  const cred = await signInWithEmailAndPassword(
    marketplaceAuth,
    params.email.trim(),
    params.password
  );
  let profile: MarketplaceUserProfileDoc | null = null;
  try {
    profile = await upsertMarketplaceUserProfile({
      user: cred.user,
      authProvider: 'password',
    });
  } catch {
    profile = await fetchMarketplaceUserProfile(cred.user.uid);
  }
  return { user: cred.user, profile };
}

export async function signInMarketplaceWithGoogle(
  rememberMe: boolean
): Promise<{ user: FirebaseUser; profile: MarketplaceUserProfileDoc | null }> {
  await applyMarketplacePersistence(rememberMe);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(marketplaceAuth, provider);
  let profile: MarketplaceUserProfileDoc | null = null;
  try {
    profile = await upsertMarketplaceUserProfile({
      user: cred.user,
      authProvider: 'google',
      accountStatus: 'active',
    });
  } catch {
    profile = await fetchMarketplaceUserProfile(cred.user.uid);
  }
  return { user: cred.user, profile };
}

export async function sendMarketplacePasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(marketplaceAuth, email.trim());
}

export async function resendMarketplaceEmailVerification(user?: FirebaseUser | null): Promise<void> {
  const target = user || marketplaceAuth.currentUser;
  if (!target) throw new Error('Please sign in first to resend the verification email.');
  marketplaceAuth.useDeviceLanguage();
  await sendEmailVerificationSmart(target);
}

export async function refreshMarketplaceEmailVerification(
  user?: FirebaseUser | null
): Promise<{ verified: boolean; user: FirebaseUser | null }> {
  const target = user || marketplaceAuth.currentUser;
  if (!target) return { verified: false, user: null };
  await target.reload();
  const refreshed = marketplaceAuth.currentUser || target;
  if (refreshed.emailVerified) {
    await refreshed.getIdToken(true);
    const isGoogle = refreshed.providerData.some((p) => p.providerId === 'google.com');
    await upsertMarketplaceUserProfile({
      user: refreshed,
      authProvider: isGoogle ? 'google' : 'password',
      accountStatus: 'active',
    }).catch(() => {});
  }
  return { verified: Boolean(refreshed.emailVerified), user: refreshed };
}

export async function signOutMarketplace(): Promise<void> {
  await signOut(marketplaceAuth);
}
