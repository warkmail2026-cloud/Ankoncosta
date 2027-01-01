import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getCountFromServer,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { updateProfile } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType, withTargetIdRetry } from '../firebase';
import {
  MEDIA_UPLOAD_LIMITS_MB,
  sanitizeUploadFileName,
  startResumableStorageUpload,
  validateMediaUpload,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from './resumableMediaUpload';
import {
  AdminLiveStats,
  AdminUser,
  Announcement,
  AppSettings,
  AppUpdateConfig,
  ContactRecord,
  ContentReport,
  PublicUserRecord,
  StatusItem,
  SystemConfig,
  TikTokComment,
  TikTokVideo,
  UserDeviceRecord,
  UserProfile,
} from '../types';
import { INITIAL_SETTINGS, INITIAL_SYSTEM_CONFIG } from '../data/appDefaults';
import {
  cacheSplashConfig,
  sanitizeSplashConfig,
  savePublicSplashMirror,
} from './splashService';
import {
  adminAccessCache,
  coalesceRequest,
  publicProfileCache,
  recordFirestoreOp,
  TtlCache,
  verifiedBadgeCache,
  withFirestoreBackoff,
} from './firestoreCache';
import { shouldThrottleNonCriticalWrites } from './firebaseResilienceService';

export const ONLINE_GRACE_WINDOW_MS = 6 * 60 * 1000;

async function withBootTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

const USERNAME_REGEX = /^[a-zA-Z0-9._]{3,30}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '');
}

export function validateUsernameInput(raw: string): { valid: boolean; clean: string; error?: string } {
  const clean = normalizeUsername(raw);
  if (clean.length < 3 || clean.length > 30) {
    return { valid: false, clean, error: 'Username must be between 3 and 30 characters.' };
  }
  if (!USERNAME_REGEX.test(clean)) {
    return {
      valid: false,
      clean,
      error: 'Username can only contain letters, numbers, dots (.), and underscores (_).',
    };
  }
  return { valid: true, clean };
}

export interface CountryOption {
  code: string;
  name: string;
  dial: string;
  example: string;
}

export const COUNTRY_OPTIONS: CountryOption[] = [
  { code: 'BD', name: 'Bangladesh', dial: '+880', example: '1712 345678' },
  { code: 'US', name: 'United States', dial: '+1', example: '415 555 0192' },
  { code: 'IN', name: 'India', dial: '+91', example: '98765 43210' },
  { code: 'GB', name: 'United Kingdom', dial: '+44', example: '7700 900077' },
  { code: 'AE', name: 'United Arab Emirates', dial: '+971', example: '50 123 4567' },
  { code: 'SA', name: 'Saudi Arabia', dial: '+966', example: '50 123 4567' },
  { code: 'MY', name: 'Malaysia', dial: '+60', example: '12 345 6789' },
  { code: 'SG', name: 'Singapore', dial: '+65', example: '8123 4567' },
  { code: 'CA', name: 'Canada', dial: '+1', example: '416 555 0148' },
  { code: 'DE', name: 'Germany', dial: '+49', example: '1512 3456789' },
  { code: 'AU', name: 'Australia', dial: '+61', example: '412 345 678' },
  { code: 'JP', name: 'Japan', dial: '+81', example: '90 1234 5678' },
];

export function validateLocalPhone(
  country: CountryOption,
  localInput: string
): { valid: boolean; e164: string; error?: string } {
  const digits = localInput.replace(/[^\d]/g, '');
  if (digits.length < 6 || digits.length > 14) {
    return {
      valid: false,
      e164: '',
      error: `Please enter a valid phone number for ${country.name}.`,
    };
  }
  if (country.code === 'BD') {
    const normalizedLocal = digits.startsWith('0') ? digits.slice(1) : digits;
    if (normalizedLocal.length !== 10 || !normalizedLocal.startsWith('1')) {
      return {
        valid: false,
        e164: '',
        error: 'Enter a valid 10 or 11-digit Bangladesh mobile number (e.g. 01712345678).',
      };
    }
  }
  return {
    valid: true,
    e164: normalizePhoneE164(country.dial, localInput),
  };
}

export function savePendingRegistrationPhone(uid: string, phoneE164: string): void {
  try {
    if (uid && phoneE164) {
      localStorage.setItem(`cwf_pending_phone_${uid}`, phoneE164);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function getPendingRegistrationPhone(uid: string): string {
  try {
    return localStorage.getItem(`cwf_pending_phone_${uid}`) || '';
  } catch {
    return '';
  }
}

export function clearPendingRegistrationPhone(uid: string): void {
  try {
    localStorage.removeItem(`cwf_pending_phone_${uid}`);
  } catch {
    // Ignore storage errors
  }
}

export function normalizePhoneE164(countryDialCode: string, localInput: string): string {
  const digits = localInput.replace(/[^\d]/g, '');
  const codeDigits = countryDialCode.replace(/[^\d]/g, '');
  // For Bangladesh (+880) and similar dial codes, strip leading local 0
  const stripped = digits.startsWith('0') ? digits.slice(1) : digits;
  return `+${codeDigits}${stripped}`;
}

export function normalizeSearchPhone(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/[^\d]/g, '');
  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  // If user enters Bangladeshi local 01XXXXXXXXX (11 digits)
  if (digits.startsWith('01') && digits.length === 11) {
    return `+880${digits.slice(1)}`;
  }
  // If user enters 8801XXXXXXXXX without +
  if (digits.startsWith('880') && digits.length >= 12) {
    return `+${digits}`;
  }
  return `+${digits}`;
}

export async function hashPhoneE164(phoneE164: string): Promise<string> {
  const normalized = phoneE164.replace(/\s+/g, '');
  const data = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashAppLockPin(pin: string, uid: string): Promise<string> {
  const clean = pin.trim();
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`cwf_pin:${uid}:${clean}`));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface PublicPrivacyPolicy {
  uid: string;
  lastSeen: 'Everyone' | 'My contacts' | 'Nobody';
  profilePhoto: 'Everyone' | 'My contacts' | 'Nobody';
  about: 'Everyone' | 'My contacts' | 'Nobody';
  groupPrivacy: 'Everyone' | 'My contacts' | 'Nobody';
}

export interface PeerVisibilityPermissions {
  canSeeLastSeen: boolean;
  canSeeProfilePhoto: boolean;
  canSeeAbout: boolean;
  canAddToGroup: boolean;
  groupPrivacy: 'Everyone' | 'My contacts' | 'Nobody';
}

const privacyCache = new Map<string, { atMs: number; policy: PublicPrivacyPolicy; isContactOfPeer: boolean }>();

export function invalidatePeerPrivacyCache(uid?: string): void {
  if (uid) privacyCache.delete(uid);
  else privacyCache.clear();
}

export async function resolvePeerPrivacyPolicy(
  peerUid: string,
  viewerUid?: string,
  viewerOwnLastSeen?: 'Everyone' | 'My contacts' | 'Nobody'
): Promise<PeerVisibilityPermissions> {
  const selfUid = viewerUid || auth.currentUser?.uid || '';
  if (!peerUid || !selfUid || peerUid === selfUid) {
    return {
      canSeeLastSeen: true,
      canSeeProfilePhoto: true,
      canSeeAbout: true,
      canAddToGroup: true,
      groupPrivacy: 'Everyone',
    };
  }

  const cacheKey = `${peerUid}:${selfUid}`;
  const cached = privacyCache.get(cacheKey);
  let policy: PublicPrivacyPolicy;
  let isContactOfPeer: boolean;

  if (cached && Date.now() - cached.atMs < 60_000) {
    policy = cached.policy;
    isContactOfPeer = cached.isContactOfPeer;
  } else {
    const resolved = await coalesceRequest(`peer_privacy:${cacheKey}`, async () => {
      const [policySnap, contactSnap] = await Promise.all([
        getDoc(doc(db, 'user_privacy_public', peerUid)).catch(() => null),
        getDoc(doc(db, 'contacts', peerUid, 'items', selfUid)).catch(() => null),
      ]);
      const pd = policySnap && policySnap.exists() ? policySnap.data() : {};
      const nextPolicy: PublicPrivacyPolicy = {
        uid: peerUid,
        lastSeen: (pd.lastSeen as PublicPrivacyPolicy['lastSeen']) || 'My contacts',
        profilePhoto: (pd.profilePhoto as PublicPrivacyPolicy['profilePhoto']) || 'Everyone',
        about: (pd.about as PublicPrivacyPolicy['about']) || 'Everyone',
        groupPrivacy: (pd.groupPrivacy as PublicPrivacyPolicy['groupPrivacy']) || 'Everyone',
      };
      const nextIsContact = Boolean(contactSnap && contactSnap.exists());
      privacyCache.set(cacheKey, {
        atMs: Date.now(),
        policy: nextPolicy,
        isContactOfPeer: nextIsContact,
      });
      return { policy: nextPolicy, isContactOfPeer: nextIsContact };
    });
    policy = resolved.policy;
    isContactOfPeer = resolved.isContactOfPeer;
  }

  const checkVisibility = (rule: 'Everyone' | 'My contacts' | 'Nobody'): boolean => {
    if (rule === 'Everyone') return true;
    if (rule === 'My contacts') return isContactOfPeer;
    return false;
  };

  // WhatsApp reciprocity: if viewer hides their own Last Seen ('Nobody'), they don't see others' Last Seen
  const canSeeLastSeen =
    viewerOwnLastSeen === 'Nobody' ? false : checkVisibility(policy.lastSeen);

  return {
    canSeeLastSeen,
    canSeeProfilePhoto: checkVisibility(policy.profilePhoto),
    canSeeAbout: checkVisibility(policy.about),
    canAddToGroup: checkVisibility(policy.groupPrivacy),
    groupPrivacy: policy.groupPrivacy,
  };
}

export function cacheAppearanceLocally(appearance: AppSettings['appearance']): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem('cwf_local_appearance', JSON.stringify(appearance));
  } catch {
    // ignore
  }
}

export function getCachedAppearanceLocally(): Partial<AppSettings['appearance']> | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem('cwf_local_appearance');
    if (!raw) return null;
    return JSON.parse(raw) as Partial<AppSettings['appearance']>;
  } catch {
    return null;
  }
}

export function cacheUserSettingsLocally(uid: string, settings: AppSettings): void {
  if (typeof localStorage === 'undefined' || !uid) return;
  try {
    localStorage.setItem(`cwf_settings_${uid}`, JSON.stringify(settings));
    cacheAppearanceLocally(settings.appearance);
  } catch {
    // ignore
  }
}

export function getCachedUserSettings(uid: string): AppSettings | null {
  if (typeof localStorage === 'undefined' || !uid) return null;
  try {
    const raw = localStorage.getItem(`cwf_settings_${uid}`);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<AppSettings>;
    return {
      account: { ...INITIAL_SETTINGS.account, ...(s.account || {}) },
      privacy: { ...INITIAL_SETTINGS.privacy, ...(s.privacy || {}) },
      security: { ...INITIAL_SETTINGS.security, ...(s.security || {}) },
      notifications: { ...INITIAL_SETTINGS.notifications, ...(s.notifications || {}) },
      chats: { ...INITIAL_SETTINGS.chats, ...(s.chats || {}) },
      storage: { ...INITIAL_SETTINGS.storage, ...(s.storage || {}) },
      appearance: { ...INITIAL_SETTINGS.appearance, ...(s.appearance || {}) },
    };
  } catch {
    return null;
  }
}

export function cacheUserProfileLocally(uid: string, profile: UserProfile): void {
  if (typeof localStorage === 'undefined' || !uid || !profile?.profileComplete) return;
  try {
    const safeAvatar =
      profile.avatar && profile.avatar.length <= 40000 ? profile.avatar : undefined;
    localStorage.setItem(
      `cwf_profile_cache_${uid}`,
      JSON.stringify({
        ...profile,
        avatar: safeAvatar,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedUserProfileLocally(uid: string): UserProfile | null {
  if (typeof localStorage === 'undefined' || !uid) return null;
  try {
    const raw = localStorage.getItem(`cwf_profile_cache_${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    if (!parsed || !parsed.name || !parsed.profileComplete) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function compressAvatarImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const validation = validateMediaUpload({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      category: 'profile_photo',
      maxSizeMbOverride: MEDIA_UPLOAD_LIMITS_MB.PROFILE_PHOTO_MAX,
    });
    if (!validation.ok) {
      reject(new Error(validation.error || 'Please choose a valid image up to 15 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode selected image.'));
      img.onload = () => {
        const size = 220;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas compression unavailable.'));
          return;
        }
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        if (dataUrl.length > 60000) {
          resolve(canvas.toDataURL('image/jpeg', 0.52));
        } else {
          resolve(dataUrl);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadProfileAvatarToStorage(
  uid: string,
  file: File,
  options?: {
    onProgress?: (pct: number) => void;
    onDetailedProgress?: (progress: ResumableUploadProgress) => void;
    onTaskCreated?: (controller: ResumableUploadController) => void;
  }
): Promise<string> {
  if (!uid || !auth.currentUser) {
    throw new Error('Please sign in to upload a profile photo.');
  }
  const validation = validateMediaUpload({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    category: 'profile_photo',
    maxSizeMbOverride: MEDIA_UPLOAD_LIMITS_MB.PROFILE_PHOTO_MAX,
    ownerUid: uid,
    currentAuthUid: auth.currentUser.uid,
  });
  if (!validation.ok) {
    throw new Error(validation.error || 'Profile photo must be an image up to 15 MB.');
  }
  const safeName = sanitizeUploadFileName(file.name, 'avatar.jpg');
  const storagePath = `avatars/${uid}/${Date.now()}_${safeName}`;
  const result = await startResumableStorageUpload({
    storagePath,
    file,
    fileName: safeName,
    contentType: validation.normalizedMimeType || 'image/jpeg',
    ownerUid: uid,
    onTaskCreated: options?.onTaskCreated,
    onProgress: (prog) => {
      options?.onProgress?.(prog.percent);
      options?.onDetailedProgress?.(prog);
    },
  });
  return result.downloadUrl;
}

export function formatTimestampLabel(ts: unknown): string {
  if (!ts) return 'Recently';
  let date: Date | null = null;
  if (ts instanceof Timestamp) {
    date = ts.toDate();
  } else if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  }
  if (!date) return 'Recently';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function extractTimestampMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts instanceof Timestamp) return ts.toMillis();
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function isPresenceOnline(
  online: boolean,
  lastActiveAtMs?: number,
  lastSeenTs?: unknown
): boolean {
  if (online) return true;
  const activeMs =
    typeof lastActiveAtMs === 'number' && lastActiveAtMs > 0
      ? lastActiveAtMs
      : extractTimestampMillis(lastSeenTs);
  if (!activeMs) return false;
  return Date.now() - activeMs <= ONLINE_GRACE_WINDOW_MS;
}

export function formatLastSeenLabel(
  online: boolean,
  ts: unknown,
  lastActiveAtMs?: number
): string {
  if (isPresenceOnline(online, lastActiveAtMs, ts)) return 'online';
  const effectiveMs =
    typeof lastActiveAtMs === 'number' && lastActiveAtMs > 0
      ? lastActiveAtMs
      : extractTimestampMillis(ts);
  if (!effectiveMs) return 'offline';
  const nowMs = Date.now();
  const diffMs = Math.max(0, nowMs - effectiveMs);
  if (diffMs < 60_000) {
    return 'Last seen just now';
  }
  if (diffMs < 3_600_000) {
    const mins = Math.max(1, Math.floor(diffMs / 60_000));
    return `Last seen ${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`;
  }
  const date = new Date(effectiveMs);
  const now = new Date(nowMs);
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isToday) {
    const hrs = Math.max(1, Math.floor(diffMs / 3_600_000));
    return `Last seen ${hrs} ${hrs === 1 ? 'hour' : 'hours'} ago`;
  }
  const yesterday = new Date(nowMs - 86_400_000);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (isYesterday) return `Last seen yesterday at ${timeStr}`;
  const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  return `Last seen ${dateStr} at ${timeStr}`;
}

export function getOrCreateDeviceId(uid?: string): string {
  const storageKey = uid ? `cwf_device_id_${uid}` : 'cwf_device_id';
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const fresh = `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    localStorage.setItem(storageKey, fresh);
    return fresh;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

export function detectDeviceMeta(): { deviceName: string; platform: string; userAgent: string } {
  const ua = navigator.userAgent || 'Unknown Browser';
  let platform = 'Web';
  if (/Android/i.test(ua)) platform = 'Android Web';
  else if (/iPhone|iPad|iPod/i.test(ua)) platform = 'iOS Web';
  else if (/Mac OS X/i.test(ua)) platform = 'macOS';
  else if (/Windows/i.test(ua)) platform = 'Windows';
  else if (/Linux/i.test(ua)) platform = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return {
    deviceName: `${browser} on ${platform}`.slice(0, 80),
    platform: platform.slice(0, 40),
    userAgent: ua.slice(0, 256),
  };
}

export async function checkUsernameAvailable(
  rawUsername: string,
  currentUid?: string
): Promise<boolean> {
  const { valid, clean } = validateUsernameInput(rawUsername);
  if (!valid) return false;
  const key = clean.toLowerCase();
  const path = `username_index/${key}`;
  try {
    const snap = await getDoc(doc(db, 'username_index', key));
    if (!snap.exists()) return true;
    const data = snap.data() as { uid?: string };
    return Boolean(currentUid && data.uid === currentUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function completeUserRegistration(params: {
  uid: string;
  phone: string;
  email?: string;
  fullName: string;
  username: string;
  about: string;
  avatarUrl?: string;
  avatarColor: string;
}): Promise<void> {
  const { uid, phone, email, fullName, username, about, avatarUrl, avatarColor } = params;
  const cleanName = fullName.trim().slice(0, 60);
  const cleanPhone = phone.trim().slice(0, 25);
  const cleanEmail = (email || '').trim().slice(0, 120);
  const { valid, clean: cleanUsername, error: usernameErr } = validateUsernameInput(username);
  if (!valid) throw new Error(usernameErr || 'Invalid username.');
  if (cleanName.length < 2) throw new Error('Full name must be at least 2 characters.');
  if (cleanPhone.replace(/[^\d]/g, '').length < 6) {
    throw new Error('A valid phone number is required to complete registration.');
  }

  const usernameLower = cleanUsername.toLowerCase();
  const available = await checkUsernameAvailable(usernameLower, uid);
  if (!available) {
    throw new Error(`@${cleanUsername} is already taken. Please choose another username.`);
  }

  const cleanAbout = about.trim().slice(0, 160);
  const phoneHash = await hashPhoneE164(cleanPhone);

  // Ensure the auth ID token reflects latest verification claims (e.g., email_verified: true)
  if (auth.currentUser && auth.currentUser.uid === uid && auth.currentUser.emailVerified) {
    try {
      await auth.currentUser.getIdToken(true);
    } catch {
      // Proceed with existing token if offline/transient
    }
  }

  // Check phone_index collision before writing batch so rule mismatch never causes opaque permission error
  let existingPhoneUid: string | null = null;
  try {
    const phoneSnap = await getDoc(doc(db, 'phone_index', phoneHash));
    if (phoneSnap.exists()) {
      existingPhoneUid = String((phoneSnap.data() as { uid?: string }).uid || '');
      if (existingPhoneUid && existingPhoneUid !== uid) {
        throw new Error(
          'This phone number is already linked to another account. Please use a different phone number or sign in with Phone OTP.'
        );
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('already linked')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, `phone_index/${phoneHash}`);
  }

  let deviceId = getOrCreateDeviceId(uid);
  const deviceMeta = detectDeviceMeta();

  // Check existing documents so updates preserve immutable createdAt & existing settings/privacy/status
  const [
    existingUserSnap,
    existingPrivateSnap,
    existingSettingsSnap,
    existingPrivacySnap,
    existingStatusSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'users', uid)),
    getDoc(doc(db, 'users', uid, 'private', 'info')),
    getDoc(doc(db, 'user_settings', uid)).catch(() => null),
    getDoc(doc(db, 'user_privacy_public', uid)).catch(() => null),
    getDoc(doc(db, 'user_status', uid)).catch(() => null),
  ]);

  let deviceOwnedByMe = false;
  try {
    const existingDeviceSnap = await getDoc(doc(db, 'user_devices', deviceId));
    if (existingDeviceSnap.exists()) {
      const devOwner = String((existingDeviceSnap.data() as { uid?: string }).uid || '');
      if (devOwner === uid) {
        deviceOwnedByMe = true;
      } else {
        deviceId = `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
        try {
          localStorage.setItem(`cwf_device_id_${uid}`, deviceId);
        } catch {
          // ignore storage errors
        }
      }
    }
  } catch {
    // If permission denied reading an existing deviceId owned by another user, allocate a fresh deviceId
    deviceId = `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    try {
      localStorage.setItem(`cwf_device_id_${uid}`, deviceId);
    } catch {
      // ignore storage errors
    }
  }

  const batch = writeBatch(db);

  if (existingUserSnap.exists()) {
    const prevPub = existingUserSnap.data() || {};
    const userUpdate: Record<string, unknown> = {
      fullName: cleanName || String(prevPub.fullName || ''),
      username: cleanUsername || String(prevPub.username || ''),
      usernameLower: usernameLower || String(prevPub.usernameLower || ''),
      avatarColor: avatarColor.slice(0, 20) || String(prevPub.avatarColor || '#00A884'),
      about: cleanAbout || String(prevPub.about || ''),
      online: true,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
      profileComplete: true,
    };
    if (avatarUrl && avatarUrl.length <= 65536) {
      userUpdate.avatarUrl = avatarUrl;
    } else if (typeof prevPub.avatarUrl === 'string' && prevPub.avatarUrl) {
      userUpdate.avatarUrl = prevPub.avatarUrl;
    }
    batch.update(doc(db, 'users', uid), userUpdate);
  } else {
    const publicUserPayload: Record<string, unknown> = {
      uid,
      fullName: cleanName,
      username: cleanUsername,
      usernameLower,
      avatarColor: avatarColor.slice(0, 20),
      about: cleanAbout,
      online: true,
      lastSeen: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      profileComplete: true,
    };
    if (avatarUrl && avatarUrl.length <= 65536) {
      publicUserPayload.avatarUrl = avatarUrl;
    }
    batch.set(doc(db, 'users', uid), publicUserPayload);
  }

  if (existingPrivateSnap.exists()) {
    const prevPriv = existingPrivateSnap.data() || {};
    batch.update(doc(db, 'users', uid, 'private', 'info'), {
      phone: cleanPhone || String(prevPriv.phone || ''),
      email: cleanEmail || String(prevPriv.email || ''),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'users', uid, 'private', 'info'), {
      uid,
      phone: cleanPhone,
      email: cleanEmail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'username_index', usernameLower), {
    uid,
    username: cleanUsername,
    updatedAt: serverTimestamp(),
  });

  if (existingPhoneUid === uid) {
    batch.update(doc(db, 'phone_index', phoneHash), {
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'phone_index', phoneHash), {
      uid,
      updatedAt: serverTimestamp(),
    });
  }

  // Never overwrite existing user settings, privacy controls, or status stories if already present
  if (!existingSettingsSnap || !existingSettingsSnap.exists()) {
    batch.set(doc(db, 'user_settings', uid), {
      uid,
      ...INITIAL_SETTINGS,
      updatedAt: serverTimestamp(),
    });
  }
  if (!existingPrivacySnap || !existingPrivacySnap.exists()) {
    batch.set(doc(db, 'user_privacy_public', uid), {
      uid,
      lastSeen: INITIAL_SETTINGS.privacy.lastSeen,
      profilePhoto: INITIAL_SETTINGS.privacy.profilePhoto,
      about: INITIAL_SETTINGS.privacy.about,
      groupPrivacy: INITIAL_SETTINGS.privacy.groupPrivacy || 'Everyone',
      updatedAt: serverTimestamp(),
    });
  }
  if (!existingStatusSnap || !existingStatusSnap.exists()) {
    batch.set(doc(db, 'user_status', uid), {
      uid,
      lastUpdatedText: 'Tap to add status update',
      items: [],
      updatedAt: serverTimestamp(),
    });
  }

  if (deviceOwnedByMe) {
    batch.update(doc(db, 'user_devices', deviceId), {
      deviceName: deviceMeta.deviceName,
      platform: deviceMeta.platform,
      userAgent: deviceMeta.userAgent,
      lastActiveAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'user_devices', deviceId), {
      uid,
      deviceName: deviceMeta.deviceName,
      platform: deviceMeta.platform,
      userAgent: deviceMeta.userAgent,
      createdAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    cacheUserProfileLocally(uid, {
      id: uid,
      uid,
      name: cleanName,
      username: `@${cleanUsername}`,
      about: cleanAbout,
      phone: cleanPhone,
      email: cleanEmail,
      avatar: avatarUrl,
      avatarColor: avatarColor.slice(0, 20),
      online: true,
      lastSeen: 'Online',
      createdAt: 'Just now',
      profileComplete: true,
    });
    if (auth.currentUser && auth.currentUser.uid === uid && cleanName) {
      void updateProfile(auth.currentUser, { displayName: cleanName }).catch(() => {});
    }
    clearPendingRegistrationPhone(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export interface RecoveredProfileDraft {
  fullName?: string;
  username?: string;
  about?: string;
  phone?: string;
  email?: string;
  avatarUrl?: string;
  avatarColor?: string;
}

export async function loadUserBundle(uid: string): Promise<{
  profile: UserProfile | null;
  settings: AppSettings | null;
  statusItems: StatusItem[];
  lastUpdatedText: string;
  devices: UserDeviceRecord[];
  serverConfirmedMissing?: boolean;
  recoveredDraft?: RecoveredProfileDraft;
}> {
  const userPath = `users/${uid}`;
  const cachedLocalProfile = getCachedUserProfileLocally(uid);

  const fetchServerDocReliable = async <T = DocumentData>(ref: ReturnType<typeof doc>) => {
    try {
      return await withBootTimeout(
        withTargetIdRetry(() => getDocFromServer(ref)),
        5500,
        `Server profile fetch (${ref.path})`
      );
    } catch {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      return await withBootTimeout(
        withTargetIdRetry(() => getDocFromServer(ref)),
        5500,
        `Server profile retry fetch (${ref.path})`
      );
    }
  };

  try {
    let publicSnap;
    try {
      publicSnap = await withBootTimeout(
        withTargetIdRetry(() => getDoc(doc(db, 'users', uid))),
        5500,
        'User profile fetch'
      );
    } catch {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      publicSnap = await withBootTimeout(
        withTargetIdRetry(() => getDoc(doc(db, 'users', uid))),
        5500,
        'User profile retry fetch'
      );
    }

    // Critical safeguard: never trust an empty or incomplete cache read when deciding if a user is new.
    // Verify directly against Firestore server so offline/cleared-cache/disabled-network reads never misroute
    // existing accounts back to Profile Setup.
    const pubDataPreliminary = publicSnap.exists() ? publicSnap.data() : null;
    const preliminaryComplete = Boolean(
      pubDataPreliminary &&
        (pubDataPreliminary.profileComplete ||
          (String(pubDataPreliminary.fullName || '').trim() &&
            String(pubDataPreliminary.username || '').trim()))
    );

    let verifiedFromServer = !publicSnap.metadata.fromCache;
    if (!publicSnap.exists() || (!preliminaryComplete && publicSnap.metadata.fromCache)) {
      const serverPublicSnap = await fetchServerDocReliable(doc(db, 'users', uid));
      publicSnap = serverPublicSnap;
      verifiedFromServer = true;
    }

    // Fetch secondary user records in parallel; check server for private/settings when publicSnap is absent or incomplete
    const shouldCheckServerEvidence = !publicSnap.exists() || !preliminaryComplete;
    const [privateSnap, settingsSnap, statusSnap, devicesSnap, existingChatsSnap] =
      await Promise.all([
        withBootTimeout(
          withTargetIdRetry(() =>
            shouldCheckServerEvidence
              ? getDocFromServer(doc(db, 'users', uid, 'private', 'info'))
              : getDoc(doc(db, 'users', uid, 'private', 'info'))
          ),
          6000,
          'Private info fetch'
        ).catch(() => null),
        withBootTimeout(
          withTargetIdRetry(() =>
            shouldCheckServerEvidence
              ? getDocFromServer(doc(db, 'user_settings', uid))
              : getDoc(doc(db, 'user_settings', uid))
          ),
          6000,
          'User settings fetch'
        ).catch(() => null),
        withBootTimeout(
          withTargetIdRetry(() => getDoc(doc(db, 'user_status', uid))),
          5000,
          'User status fetch'
        ).catch(() => null),
        withBootTimeout(
          withTargetIdRetry(() =>
            getDocs(query(collection(db, 'user_devices'), where('uid', '==', uid), limit(30)))
          ),
          5000,
          'User devices fetch'
        ).catch(() => null),
        shouldCheckServerEvidence
          ? withBootTimeout(
              withTargetIdRetry(() =>
                getDocs(
                  query(collection(db, 'chats'), where('participantIds', 'array-contains', uid), limit(1))
                )
              ),
              5000,
              'Existing chats check'
            ).catch(() => null)
          : Promise.resolve(null),
      ]);

    const hasExistingChats = Boolean(existingChatsSnap && !existingChatsSnap.empty);
    const hasSecondaryAccountEvidence = Boolean(
      (privateSnap && privateSnap.exists()) ||
        (settingsSnap && settingsSnap.exists()) ||
        hasExistingChats
    );

    let parsedSettings: AppSettings | null = null;
    if (settingsSnap && settingsSnap.exists()) {
      const s = settingsSnap.data();
      parsedSettings = {
        account: { ...INITIAL_SETTINGS.account, ...(s.account || {}) },
        privacy: { ...INITIAL_SETTINGS.privacy, ...(s.privacy || {}) },
        security: { ...INITIAL_SETTINGS.security, ...(s.security || {}) },
        notifications: { ...INITIAL_SETTINGS.notifications, ...(s.notifications || {}) },
        chats: { ...INITIAL_SETTINGS.chats, ...(s.chats || {}) },
        storage: { ...INITIAL_SETTINGS.storage, ...(s.storage || {}) },
        appearance: { ...INITIAL_SETTINGS.appearance, ...(s.appearance || {}) },
      };
      cacheUserSettingsLocally(uid, parsedSettings);
    } else {
      const cached = getCachedUserSettings(uid);
      if (cached) parsedSettings = cached;
    }

    const statusData = statusSnap && statusSnap.exists() ? statusSnap.data() : null;
    const statusItems: StatusItem[] = Array.isArray(statusData?.items) ? statusData.items : [];
    const lastUpdatedText =
      typeof statusData?.lastUpdatedText === 'string'
        ? statusData.lastUpdatedText
        : 'Tap to add status update';

    const devices: UserDeviceRecord[] = devicesSnap
      ? devicesSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: String(data.uid || uid),
            deviceName: String(data.deviceName || 'Web Browser'),
            platform: String(data.platform || 'Web'),
            userAgent: String(data.userAgent || ''),
            lastActiveText: formatTimestampLabel(data.lastActiveAt),
            createdAtText: formatTimestampLabel(data.createdAt),
          };
        })
      : [];

    if (!publicSnap.exists()) {
      // If we have a complete cached profile locally, keep the existing user signed in instead of wiping to Profile Setup
      if (cachedLocalProfile && cachedLocalProfile.profileComplete) {
        return {
          profile: cachedLocalProfile,
          settings: parsedSettings,
          statusItems,
          lastUpdatedText,
          devices,
          serverConfirmedMissing: false,
        };
      }

      const privFallback = privateSnap && privateSnap.exists() ? privateSnap.data() : {};
      const authUserNow = auth.currentUser?.uid === uid ? auth.currentUser : null;
      const candidateName = String(
        authUserNow?.displayName ||
          (authUserNow?.email ? authUserNow.email.split('@')[0] : '') ||
          ''
      ).trim();

      // Recover orphaned existing users (e.g., private info / settings / chats exist without public doc)
      if (hasSecondaryAccountEvidence && candidateName.length >= 2) {
        const fallbackUsername = `user_${uid.slice(0, 6).toLowerCase()}`;
        const recovered: UserProfile = {
          id: uid,
          uid,
          name: candidateName.slice(0, 60),
          username: `@${fallbackUsername}`,
          about: 'Hey there! I am using NEXUS CHAT PRO.',
          phone: String(privFallback.phone || authUserNow?.phoneNumber || ''),
          email: String(privFallback.email || authUserNow?.email || ''),
          avatarColor: '#00A884',
          online: true,
          lastSeen: 'Online',
          createdAt: 'Recovered',
          profileComplete: true,
        };
        cacheUserProfileLocally(uid, recovered);
        void setDoc(
          doc(db, 'users', uid),
          {
            uid,
            fullName: recovered.name,
            username: fallbackUsername,
            usernameLower: fallbackUsername,
            avatarColor: recovered.avatarColor,
            about: recovered.about,
            online: true,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
            profileComplete: true,
          },
          { merge: true }
        ).catch(() => {});
        return {
          profile: recovered,
          settings: parsedSettings,
          statusItems,
          lastUpdatedText,
          devices,
          serverConfirmedMissing: false,
        };
      }

      return {
        profile: null,
        settings: parsedSettings,
        statusItems,
        lastUpdatedText,
        devices,
        serverConfirmedMissing: verifiedFromServer && !hasSecondaryAccountEvidence,
        recoveredDraft: {
          fullName: candidateName || undefined,
          phone: String(privFallback.phone || authUserNow?.phoneNumber || '') || undefined,
          email: String(privFallback.email || authUserNow?.email || '') || undefined,
        },
      };
    }

    const pub = publicSnap.data();
    const priv = privateSnap && privateSnap.exists() ? privateSnap.data() : {};
    const rawFullName = String(pub.fullName || '').trim();
    const rawUsername = String(pub.username || '').trim();
    const hasLegacyIdentity =
      Boolean(pub.profileComplete) ||
      (rawFullName.length >= 2 &&
        (rawUsername.length >= 3 ||
          hasSecondaryAccountEvidence ||
          Boolean(priv.phone || auth.currentUser?.phoneNumber)));

    if (!hasLegacyIdentity && cachedLocalProfile && cachedLocalProfile.profileComplete) {
      return {
        profile: cachedLocalProfile,
        settings: parsedSettings,
        statusItems,
        lastUpdatedText,
        devices,
        serverConfirmedMissing: false,
      };
    }

    const resolvedUsername =
      rawUsername ||
      (hasLegacyIdentity ? `user_${uid.slice(0, 6).toLowerCase()}` : '');
    const resolvedFullName =
      rawFullName ||
      (hasLegacyIdentity ? String(auth.currentUser?.displayName || 'Friend').trim() : '');

    // Self-heal missing profileComplete flag or username on legacy existing accounts
    if (hasLegacyIdentity && (!pub.profileComplete || !rawUsername)) {
      void setDoc(
        doc(db, 'users', uid),
        {
          profileComplete: true,
          ...(rawUsername ? {} : { username: resolvedUsername, usernameLower: resolvedUsername.toLowerCase() }),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }

    const profile: UserProfile = {
      id: uid,
      uid,
      name: resolvedFullName,
      username: resolvedUsername ? `@${resolvedUsername}` : '',
      about: String(pub.about || ''),
      phone: String(priv.phone || auth.currentUser?.phoneNumber || ''),
      email: String(priv.email || auth.currentUser?.email || ''),
      avatar: typeof pub.avatarUrl === 'string' && pub.avatarUrl.length > 0 ? pub.avatarUrl : undefined,
      avatarColor: String(pub.avatarColor || '#00A884'),
      coverUrl: typeof pub.coverUrl === 'string' && pub.coverUrl.length > 0 ? pub.coverUrl : undefined,
      websiteUrl:
        typeof pub.websiteUrl === 'string' && pub.websiteUrl.length > 0 ? pub.websiteUrl : undefined,
      category:
        typeof pub.category === 'string' && pub.category.length > 0 ? pub.category : undefined,
      location:
        typeof pub.location === 'string' && pub.location.length > 0 ? pub.location : undefined,
      verified: Boolean(pub.verified),
      online: Boolean(pub.online),
      lastSeen: formatLastSeenLabel(Boolean(pub.online), pub.lastSeen),
      createdAt: formatTimestampLabel(pub.createdAt),
      profileComplete: Boolean(pub.profileComplete) || hasLegacyIdentity,
    };

    if (!profile.profileComplete) {
      return {
        profile: null,
        settings: parsedSettings,
        statusItems,
        lastUpdatedText,
        devices,
        serverConfirmedMissing: verifiedFromServer && !hasExistingChats,
        recoveredDraft: {
          fullName: resolvedFullName || undefined,
          username: rawUsername || undefined,
          about: String(pub.about || '') || undefined,
          phone: profile.phone || undefined,
          email: profile.email || undefined,
          avatarUrl: profile.avatar,
          avatarColor: profile.avatarColor,
        },
      };
    }

    cacheUserProfileLocally(uid, profile);

    return {
      profile,
      settings: parsedSettings,
      statusItems,
      lastUpdatedText,
      devices,
      serverConfirmedMissing: false,
    };
  } catch (error) {
    if (cachedLocalProfile && cachedLocalProfile.profileComplete) {
      return {
        profile: cachedLocalProfile,
        settings: getCachedUserSettings(uid),
        statusItems: [],
        lastUpdatedText: 'Tap to add status update',
        devices: [],
        serverConfirmedMissing: false,
      };
    }
    handleFirestoreError(error, OperationType.GET, userPath);
  }
}

export async function updateOwnProfile(params: {
  uid: string;
  previousUsername: string;
  name: string;
  username: string;
  about: string;
  email: string;
  avatarUrl?: string;
  avatarColor: string;
  coverUrl?: string;
  websiteUrl?: string;
  category?: string;
  location?: string;
}): Promise<void> {
  const {
    uid,
    previousUsername,
    name,
    username,
    about,
    email,
    avatarUrl,
    avatarColor,
    coverUrl,
    websiteUrl,
    category,
    location,
  } = params;
  const cleanName = name.trim().slice(0, 60);
  if (cleanName.length < 2) throw new Error('Display name must be at least 2 characters.');

  const { valid, clean: cleanUsername, error: uErr } = validateUsernameInput(username);
  if (!valid) throw new Error(uErr || 'Invalid username.');

  const prevLower = normalizeUsername(previousUsername).toLowerCase();
  const nextLower = cleanUsername.toLowerCase();

  if (prevLower !== nextLower) {
    const available = await checkUsernameAvailable(nextLower, uid);
    if (!available) {
      throw new Error(`@${cleanUsername} is already taken.`);
    }
  }

  let cleanWebsite = (websiteUrl || '').trim().slice(0, 220);
  if (cleanWebsite && !/^https?:\/\//i.test(cleanWebsite)) {
    cleanWebsite = `https://${cleanWebsite}`;
  }

  const batch = writeBatch(db);
  const publicUpdate: Record<string, unknown> = {
    fullName: cleanName,
    username: cleanUsername,
    usernameLower: nextLower,
    avatarColor: avatarColor.slice(0, 20),
    about: about.trim().slice(0, 160),
    avatarUrl: avatarUrl && avatarUrl.length <= 65536 ? avatarUrl : '',
    coverUrl: coverUrl && coverUrl.length <= 350000 ? coverUrl : '',
    websiteUrl: cleanWebsite,
    category: (category || '').trim().slice(0, 48),
    location: (location || '').trim().slice(0, 64),
    updatedAt: serverTimestamp(),
  };

  batch.update(doc(db, 'users', uid), publicUpdate);
  batch.update(doc(db, 'users', uid, 'private', 'info'), {
    email: email.trim().slice(0, 120),
    updatedAt: serverTimestamp(),
  });

  if (prevLower !== nextLower) {
    if (prevLower) {
      batch.delete(doc(db, 'username_index', prevLower));
    }
    batch.set(doc(db, 'username_index', nextLower), {
      uid,
      username: cleanUsername,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(doc(db, 'username_index', nextLower), {
      username: cleanUsername,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    if (auth.currentUser && auth.currentUser.uid === uid && cleanName) {
      void updateProfile(auth.currentUser, { displayName: cleanName }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function syncUserSettings(uid: string, settings: AppSettings): Promise<void> {
  const path = `user_settings/${uid}`;
  try {
    await Promise.all([
      setDoc(
        doc(db, 'user_settings', uid),
        {
          uid,
          account: settings.account,
          privacy: settings.privacy,
          security: settings.security,
          notifications: settings.notifications,
          chats: settings.chats,
          storage: settings.storage,
          appearance: settings.appearance,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
      setDoc(
        doc(db, 'user_privacy_public', uid),
        {
          uid,
          lastSeen: settings.privacy.lastSeen,
          profilePhoto: settings.privacy.profilePhoto,
          about: settings.privacy.about,
          groupPrivacy: settings.privacy.groupPrivacy || 'Everyone',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
    ]);
    cacheUserSettingsLocally(uid, settings);
    invalidatePeerPrivacyCache(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserDevice(deviceId: string): Promise<void> {
  const path = `user_devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'user_devices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncUserStatus(
  uid: string,
  lastUpdatedText: string,
  items: StatusItem[]
): Promise<void> {
  const path = `user_status/${uid}`;
  const cleanItems = items.slice(-20).map((it) => {
    const clean: Record<string, unknown> = {
      id: String(it.id || `si_${Date.now()}`).slice(0, 64),
      type: it.type === 'image' ? 'image' : 'text',
      timestamp: String(it.timestamp || 'Just now').slice(0, 40),
      viewsCount: Math.max(0, Math.round(Number(it.viewsCount) || 0)),
    };
    if (it.mediaUrl) clean.mediaUrl = String(it.mediaUrl).slice(0, 350000);
    if (it.text) clean.text = String(it.text).slice(0, 1000);
    if (it.bgColor) clean.bgColor = String(it.bgColor).slice(0, 30);
    if (it.caption) clean.caption = String(it.caption).slice(0, 500);
    return clean;
  });
  try {
    await setDoc(
      doc(db, 'user_status', uid),
      {
        uid,
        lastUpdatedText: lastUpdatedText.slice(0, 60),
        items: cleanItems,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const lastUserPresenceWriteMap = new Map<string, { atMs: number; online: boolean }>();
const lastDevicePresenceWriteMap = new Map<string, number>();

export async function updatePresence(uid: string, online: boolean): Promise<void> {
  if (!uid) return;
  const nowMs = Date.now();
  const prevState = lastUserPresenceWriteMap.get(uid);
  // Skip redundant online heartbeats within 300s (5m) unless status flipped (RTDB keeps instant 25s pulse)
  if (prevState && prevState.online === online && nowMs - prevState.atMs < 300_000) {
    return;
  }
  if (online && shouldThrottleNonCriticalWrites('firestore') && prevState) {
    return;
  }
  lastUserPresenceWriteMap.set(uid, { atMs: nowMs, online });

  const deviceId = getOrCreateDeviceId(uid);
  const deviceMeta = detectDeviceMeta();
  try {
    await updateDoc(doc(db, 'users', uid), {
      online,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    recordFirestoreOp('write', 1, 'presence');

    const lastDevWrite = lastDevicePresenceWriteMap.get(deviceId) || 0;
    const regFlagKey = `cwf_dev_reg_${uid}_${deviceId}`;
    let knownRegistered = false;
    try {
      knownRegistered = localStorage.getItem(regFlagKey) === '1';
    } catch {
      // ignore storage errors
    }

    // Write user_devices at most once per 15 minutes (or first registration) to minimize writes
    if (online && (!knownRegistered || nowMs - lastDevWrite >= 15 * 60_000)) {
      const deviceRef = doc(db, 'user_devices', deviceId);
      if (knownRegistered) {
        try {
          await updateDoc(deviceRef, {
            deviceName: deviceMeta.deviceName,
            platform: deviceMeta.platform,
            userAgent: deviceMeta.userAgent,
            lastActiveAt: serverTimestamp(),
          });
          lastDevicePresenceWriteMap.set(deviceId, nowMs);
          return;
        } catch {
          knownRegistered = false;
        }
      }
      const deviceSnap = await getDoc(deviceRef);
      if (deviceSnap.exists()) {
        await updateDoc(deviceRef, {
          deviceName: deviceMeta.deviceName,
          platform: deviceMeta.platform,
          userAgent: deviceMeta.userAgent,
          lastActiveAt: serverTimestamp(),
        });
      } else {
        await setDoc(deviceRef, {
          uid,
          deviceName: deviceMeta.deviceName,
          platform: deviceMeta.platform,
          userAgent: deviceMeta.userAgent,
          createdAt: serverTimestamp(),
          lastActiveAt: serverTimestamp(),
        });
      }
      lastDevicePresenceWriteMap.set(deviceId, nowMs);
      try {
        localStorage.setItem(regFlagKey, '1');
      } catch {
        // ignore storage errors
      }
    }
  } catch {
    // Presence updates are best-effort on unload/signout
  }
}

export async function searchUserByUsernameOrPhone(rawQuery: string): Promise<PublicUserRecord | null> {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  // Determine whether query is a phone number or a username
  const digitsOnly = trimmed.replace(/[^\d]/g, '');
  const looksLikePhone =
    trimmed.startsWith('+') || (/^[\d\s\-()]{7,20}$/.test(trimmed) && digitsOnly.length >= 7);

  let targetUid: string | null = null;

  if (looksLikePhone) {
    const normalizedPhone = normalizeSearchPhone(trimmed);
    const phoneHash = await hashPhoneE164(normalizedPhone);
    const path = `phone_index/${phoneHash}`;
    try {
      const snap = await getDoc(doc(db, 'phone_index', phoneHash));
      if (snap.exists()) {
        targetUid = String((snap.data() as { uid?: string }).uid || '');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  } else {
    const clean = normalizeUsername(trimmed).toLowerCase();
    if (!USERNAME_REGEX.test(clean)) return null;
    const path = `username_index/${clean}`;
    try {
      const snap = await getDoc(doc(db, 'username_index', clean));
      if (snap.exists()) {
        targetUid = String((snap.data() as { uid?: string }).uid || '');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  if (!targetUid) return null;
  return fetchPublicUserProfile(targetUid);
}

export const PRIMARY_SUPER_ADMIN_EMAIL = 'ankoncosta65@gmail.com';
export const PRIMARY_SUPER_ADMIN_EMAILS = [
  'ankoncosta65@gmail.com',
  'warkmail2026@gmail.com',
] as const;

export function isPrimarySuperAdminEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  return (PRIMARY_SUPER_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export async function hashAdminEmailKey(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(normalized));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyAdminAccess(uid: string): Promise<boolean> {
  if (!uid) return false;

  const current = auth.currentUser;
  if (current && current.uid === uid) {
    if (isPrimarySuperAdminEmail(current.email) && current.emailVerified) {
      await import('./adminGovernanceService')
        .then(({ ensurePrimarySuperAdminRecord }) => ensurePrimarySuperAdminRecord(current))
        .catch(() => null);
      adminAccessCache.set(uid, true);
      return true;
    }
  }

  const cached = adminAccessCache.get(uid);
  if (cached !== undefined) return cached;

  return coalesceRequest(`verify_admin:${uid}`, async () => {
    try {
      // Check three-level hierarchy document first when present
      const hierarchySnap = await withBootTimeout(
        getDoc(doc(db, 'admin_hierarchy_accounts', uid)),
        2500,
        'Hierarchy admin check'
      ).catch(() => null);
      if (hierarchySnap?.exists()) {
        recordFirestoreOp('read', 1, 'admin_panel');
        const hd = hierarchySnap.data();
        const level = String(hd.level || '');
        if (
          hd.active === true &&
          (level === 'main_super_admin' || level === 'vice_super_admin' || level === 'admin')
        ) {
          adminAccessCache.set(uid, true);
          return true;
        }
      }

      const adminDoc = await withBootTimeout(
        withFirestoreBackoff(() => getDoc(doc(db, 'admins', uid))),
        3200,
        'Admin access check'
      );
      recordFirestoreOp('read', 1, 'admin_panel');
      if (adminDoc.exists()) {
        const data = adminDoc.data();
        const role = String(data.role || '');
        const isActive = data.active !== false;
        const emailMatchesPrimary = isPrimarySuperAdminEmail(String(data.email || ''));
        if (role === 'super_admin' || role === 'main_super_admin') {
          const allowed = Boolean(
            isActive &&
              current &&
              current.uid === uid &&
              isPrimarySuperAdminEmail(current.email) &&
              current.emailVerified &&
              emailMatchesPrimary
          );
          adminAccessCache.set(uid, allowed);
          return allowed;
        }
        if (
          isActive &&
          (role === 'vice_super_admin' ||
            role === 'admin' ||
            role === 'moderator' ||
            role === 'support' ||
            role === 'analyst')
        ) {
          const grantId = typeof data.grantId === 'string' ? data.grantId.trim() : '';
          if (grantId) {
            const grantSnap = await withBootTimeout(
              getDoc(doc(db, 'admin_email_grants', grantId)),
              2500,
              'Admin grant lookup'
            ).catch(() => null);
            const grantOk = Boolean(grantSnap?.exists() && grantSnap.data()?.active === true);
            adminAccessCache.set(uid, grantOk);
            return grantOk;
          }
          adminAccessCache.set(uid, true);
          return true;
        }
      }

      // Check Gmail grant for currently authenticated user if admins/{uid} isn't provisioned yet
      if (current && current.uid === uid && current.email && current.emailVerified) {
        const emailHash = await hashAdminEmailKey(current.email);
        const grantSnap = await withBootTimeout(
          getDoc(doc(db, 'admin_email_grants', emailHash)),
          2500,
          'Admin email grant lookup'
        ).catch(() => null);
        if (grantSnap?.exists() && grantSnap.data()?.active === true) {
          await import('./adminGovernanceService')
            .then(({ syncDelegatedAdminFromGrant }) => syncDelegatedAdminFromGrant(current))
            .catch(() => null);
          adminAccessCache.set(uid, true);
          return true;
        }
      }

      adminAccessCache.set(uid, false);
      return false;
    } catch {
      return false;
    }
  });
}

export interface PaginatedAdminUsersResult {
  users: AdminUser[];
  nextCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

const adminUsersCache = new TtlCache<PaginatedAdminUsersResult>({
  maxEntries: 12,
  defaultTtlMs: 45_000,
});

export async function fetchManagedUsersPageForAdmin(options?: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  forceRefresh?: boolean;
}): Promise<PaginatedAdminUsersResult> {
  const path = 'users';
  const pageSize = Math.min(120, Math.max(20, options?.pageSize ?? 60));
  const cursor = options?.cursor ?? null;

  if (!cursor && !options?.forceRefresh) {
    const cached = adminUsersCache.get(`first_page_${pageSize}`);
    if (cached) return cached;
  }

  return coalesceRequest(
    `admin_users_page:${cursor ? cursor.id : 'first'}:${pageSize}`,
    async () => {
      try {
        const usersQuery = cursor
          ? query(collection(db, 'users'), startAfter(cursor), limit(pageSize))
          : query(collection(db, 'users'), limit(pageSize));
        const usersSnap = await withFirestoreBackoff(() => getDocs(usersQuery));

        // Fetch moderation & presence ONLY for the UIDs in the current page (prevents full-collection downloads)
        const pageMetaEntries = await Promise.all(
          usersSnap.docs.map(async (uDoc) => {
            const [modSnap, presSnap] = await Promise.all([
              getDoc(doc(db, 'user_moderation', uDoc.id)).catch(() => null),
              getDoc(doc(db, 'presence', uDoc.id)).catch(() => null),
            ]);
            return [uDoc.id, { modSnap, presSnap }] as const;
          })
        );
        const metaMap = new Map(pageMetaEntries);

        const users: AdminUser[] = usersSnap.docs.map((d) => {
          const u = d.data();
          const entry = metaMap.get(d.id);
          const md = entry?.modSnap?.exists() ? entry.modSnap.data() : null;
          const pd = entry?.presSnap?.exists() ? entry.presSnap.data() : null;

          const modStatus: AdminUser['status'] =
            md && (md.status === 'Suspended' || md.status === 'Banned') ? md.status : 'Active';
          const modRole: AdminUser['role'] =
            md && (md.role === 'Creator' || md.role === 'Moderator') ? md.role : 'User';

          const presOnline = pd ? Boolean(pd.online) : Boolean(u.online);
          const presLastActiveMs = pd
            ? Number(pd.lastActiveAtMs) || extractTimestampMillis(pd.lastSeen)
            : extractTimestampMillis(u.lastSeen);
          const presLastSeen = pd ? pd.lastSeen : u.lastSeen;
          const effectiveOnline = isPresenceOnline(presOnline, presLastActiveMs, presLastSeen);

          return {
            id: d.id,
            name: String(u.fullName || 'Unnamed User'),
            handle: `@${String(u.username || 'user')}`,
            email: 'Protected PII',
            phone: 'Protected PII',
            about: String(u.about || ''),
            avatar: typeof u.avatarUrl === 'string' && u.avatarUrl.length > 0 ? u.avatarUrl : undefined,
            avatarColor: String(u.avatarColor || '#00A884'),
            role: modRole,
            status: modStatus,
            verified: md ? Boolean(md.verified) : Boolean(u.verified),
            online: effectiveOnline,
            lastActiveMs: presLastActiveMs,
            joinedAt: formatTimestampLabel(u.createdAt),
            lastActive: formatLastSeenLabel(presOnline, presLastSeen, presLastActiveMs),
          };
        });

        const nextCursor =
          usersSnap.docs.length >= pageSize ? usersSnap.docs[usersSnap.docs.length - 1] : null;
        const result: PaginatedAdminUsersResult = {
          users,
          nextCursor,
          hasMore: usersSnap.docs.length >= pageSize,
        };
        if (!cursor) {
          adminUsersCache.set(`first_page_${pageSize}`, result);
        }
        return result;
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }
  );
}

export async function fetchManagedUsersForAdmin(): Promise<AdminUser[]> {
  const res = await fetchManagedUsersPageForAdmin({ pageSize: 60 });
  return res.users;
}

export async function upsertUserModeration(
  uid: string,
  params: {
    status: AdminUser['status'];
    verified: boolean;
    role: AdminUser['role'];
  }
): Promise<void> {
  const path = `user_moderation/${uid}`;
  const cleanRole: 'User' | 'Creator' | 'Moderator' =
    params.role === 'Creator' || params.role === 'Moderator' ? params.role : 'User';
  const cleanStatus: 'Active' | 'Suspended' | 'Banned' =
    params.status === 'Suspended' || params.status === 'Banned' ? params.status : 'Active';
  const nextVerified = Boolean(params.verified);
  try {
    await Promise.all([
      setDoc(doc(db, 'user_moderation', uid), {
        uid,
        status: cleanStatus,
        verified: nextVerified,
        role: cleanRole,
        updatedAt: serverTimestamp(),
      }),
      updateDoc(doc(db, 'users', uid), {
        verified: nextVerified,
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        console.warn('Public verified flag sync warning:', err);
      }),
      updateDoc(doc(db, 'discover_profiles', uid), {
        verified: nextVerified,
        suspended: cleanStatus !== 'Active',
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // User may not have initialized discover_profiles yet
      }),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchMyModerationStatus(
  uid: string
): Promise<{ status: AdminUser['status']; verified: boolean; role: AdminUser['role'] } | null> {
  try {
    const snap = await withBootTimeout(
      withTargetIdRetry(() => getDoc(doc(db, 'user_moderation', uid))),
      2500,
      'Moderation check'
    );
    if (!snap.exists()) return null;
    const md = snap.data();
    return {
      status: md.status === 'Suspended' || md.status === 'Banned' ? md.status : 'Active',
      verified: Boolean(md.verified),
      role: md.role === 'Creator' || md.role === 'Moderator' ? md.role : 'User',
    };
  } catch {
    return null;
  }
}

function mapSystemConfigData(c: Record<string, unknown>): SystemConfig {
  const splashConfig = c.splashConfig
    ? sanitizeSplashConfig(c.splashConfig as Record<string, unknown>)
    : undefined;
  if (splashConfig) {
    cacheSplashConfig(splashConfig);
  }
  return {
    appName: String(c.appName || INITIAL_SYSTEM_CONFIG.appName),
    emailSenderName:
      typeof c.emailSenderName === 'string' && c.emailSenderName.trim()
        ? c.emailSenderName.trim().slice(0, 60)
        : String(c.appName || INITIAL_SYSTEM_CONFIG.emailSenderName || INITIAL_SYSTEM_CONFIG.appName),
    allowNewRegistrations:
      typeof c.allowNewRegistrations === 'boolean'
        ? c.allowNewRegistrations
        : INITIAL_SYSTEM_CONFIG.allowNewRegistrations,
    enableDiscoverTab:
      typeof c.enableDiscoverTab === 'boolean' ? c.enableDiscoverTab : true,
    enableTikTokTab:
      typeof c.enableTikTokTab === 'boolean'
        ? c.enableTikTokTab
        : INITIAL_SYSTEM_CONFIG.enableTikTokTab,
    enableCommunitiesTab:
      typeof c.enableCommunitiesTab === 'boolean'
        ? c.enableCommunitiesTab
        : INITIAL_SYSTEM_CONFIG.enableCommunitiesTab,
    maintenanceMode: Boolean(c.maintenanceMode),
    maintenanceTitle: String(c.maintenanceTitle || INITIAL_SYSTEM_CONFIG.maintenanceTitle),
    maintenanceMessage: String(
      c.maintenanceMessage || INITIAL_SYSTEM_CONFIG.maintenanceMessage
    ),
    maintenanceWindow: String(
      c.maintenanceWindow || INITIAL_SYSTEM_CONFIG.maintenanceWindow
    ),
    maintenanceTimerEnabled: Boolean(c.maintenanceTimerEnabled),
    maintenanceStartedAtMs:
      typeof c.maintenanceStartedAtMs === 'number' && Number.isFinite(c.maintenanceStartedAtMs)
        ? c.maintenanceStartedAtMs
        : null,
    maintenanceEndTimeMs:
      typeof c.maintenanceEndTimeMs === 'number' && Number.isFinite(c.maintenanceEndTimeMs)
        ? c.maintenanceEndTimeMs
        : null,
    maintenanceAutoResume:
      typeof c.maintenanceAutoResume === 'boolean' ? c.maintenanceAutoResume : true,
    maintenanceChangesSummary: Array.isArray(c.maintenanceChangesSummary)
      ? c.maintenanceChangesSummary
          .map((item) => String(item || '').trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 25)
      : [],
    maintenanceCompletedAtMs:
      typeof c.maintenanceCompletedAtMs === 'number' &&
      Number.isFinite(c.maintenanceCompletedAtMs)
        ? c.maintenanceCompletedAtMs
        : null,
    maintenanceLastCompletedChanges: Array.isArray(c.maintenanceLastCompletedChanges)
      ? c.maintenanceLastCompletedChanges
          .map((item) => String(item || '').trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 25)
      : [],
    maintenanceCompletionNotifId:
      typeof c.maintenanceCompletionNotifId === 'string'
        ? c.maintenanceCompletionNotifId.slice(0, 80)
        : '',
    maxUploadSizeMb:
      typeof c.maxUploadSizeMb === 'number'
        ? c.maxUploadSizeMb
        : INITIAL_SYSTEM_CONFIG.maxUploadSizeMb,
    messageRetentionDays:
      typeof c.messageRetentionDays === 'number'
        ? c.messageRetentionDays
        : INITIAL_SYSTEM_CONFIG.messageRetentionDays,
    requireEmailVerification:
      typeof c.requireEmailVerification === 'boolean' ? c.requireEmailVerification : true,
    adminSessionTimeoutMin:
      typeof c.adminSessionTimeoutMin === 'number' ? c.adminSessionTimeoutMin : 60,
    passwordMinLength:
      typeof c.passwordMinLength === 'number' ? c.passwordMinLength : 6,
    turnServers: typeof c.turnServers === 'string' ? c.turnServers : '',
    turnUsername: typeof c.turnUsername === 'string' ? c.turnUsername : '',
    turnCredential: typeof c.turnCredential === 'string' ? c.turnCredential : '',
    bgMusicUrl: typeof c.bgMusicUrl === 'string' ? c.bgMusicUrl : '',
    bgMusicAutoPlay: typeof c.bgMusicAutoPlay === 'boolean' ? c.bgMusicAutoPlay : false,
    bgMusicVolume:
      typeof c.bgMusicVolume === 'number'
        ? Math.min(1, Math.max(0, c.bgMusicVolume))
        : 0.4,
    welcomeVoiceEnabled:
      typeof c.welcomeVoiceEnabled === 'boolean' ? c.welcomeVoiceEnabled : true,
    welcomeVoiceMode: c.welcomeVoiceMode === 'url' ? 'url' : 'tts',
    welcomeVoiceText:
      typeof c.welcomeVoiceText === 'string' && c.welcomeVoiceText.trim()
        ? c.welcomeVoiceText
        : INITIAL_SYSTEM_CONFIG.welcomeVoiceText || 'Welcome back to NEXUS CHAT PRO, {name}!',
    welcomeVoiceUrl: typeof c.welcomeVoiceUrl === 'string' ? c.welcomeVoiceUrl : '',
    welcomeVoiceLang:
      typeof c.welcomeVoiceLang === 'string' && c.welcomeVoiceLang.trim()
        ? c.welcomeVoiceLang.trim().slice(0, 24)
        : 'en-US',
    welcomeVoiceRate:
      typeof c.welcomeVoiceRate === 'number'
        ? Math.min(2, Math.max(0.5, c.welcomeVoiceRate))
        : 0.98,
    welcomeVoicePitch:
      typeof c.welcomeVoicePitch === 'number'
        ? Math.min(2, Math.max(0.5, c.welcomeVoicePitch))
        : 1.04,
    welcomeVoiceVolume:
      typeof c.welcomeVoiceVolume === 'number'
        ? Math.min(1, Math.max(0, c.welcomeVoiceVolume))
        : 0.88,
    splashConfig,
    appUpdateConfig:
      c.appUpdateConfig && typeof c.appUpdateConfig === 'object'
        ? (() => {
            const raw = c.appUpdateConfig as Record<string, unknown>;
            const next: AppUpdateConfig = {
              appId: typeof raw.appId === 'string' && raw.appId.trim() ? raw.appId.trim().slice(0, 64) : 'cwf_web_pwa',
              appName: typeof raw.appName === 'string' ? raw.appName.slice(0, 80) : '',
              releaseVersion: typeof raw.releaseVersion === 'string' ? raw.releaseVersion.slice(0, 40) : '',
              minRequiredVersion: typeof raw.minRequiredVersion === 'string' ? raw.minRequiredVersion.slice(0, 40) : '',
              latestTitle: typeof raw.latestTitle === 'string' ? raw.latestTitle.slice(0, 120) : '',
              description: typeof raw.description === 'string' ? raw.description.slice(0, 400) : '',
              releaseNotes: typeof raw.releaseNotes === 'string' ? raw.releaseNotes.slice(0, 1000) : '',
              releaseDate: typeof raw.releaseDate === 'string' ? raw.releaseDate.slice(0, 40) : '',
              updateUrl: typeof raw.updateUrl === 'string' ? raw.updateUrl.slice(0, 500) : '',
              fcmTopic: typeof raw.fcmTopic === 'string' && raw.fcmTopic.trim() ? raw.fcmTopic.trim().slice(0, 100) : 'app_updates_cwf_web_pwa',
              notificationsEnabled:
                typeof raw.notificationsEnabled === 'boolean' ? raw.notificationsEnabled : true,
              activeReleaseId:
                typeof raw.activeReleaseId === 'string' ? raw.activeReleaseId.slice(0, 128) : '',
              autoApplyWhenIdle: Boolean(raw.autoApplyWhenIdle),
              mandatory: Boolean(raw.mandatory),
              forceSyncNonce: typeof raw.forceSyncNonce === 'number' ? raw.forceSyncNonce : 0,
              updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : undefined,
            };
            return next;
          })()
        : INITIAL_SYSTEM_CONFIG.appUpdateConfig,
    publicBackendUrl:
      typeof c.publicBackendUrl === 'string' ? c.publicBackendUrl.trim().slice(0, 300) : '',
  };
}

const systemConfigBundleCache = new TtlCache<{
  systemConfig: SystemConfig | null;
  announcements: Announcement[] | null;
}>({ maxEntries: 4, defaultTtlMs: 60_000 });

export function subscribeSystemConfig(
  onData: (config: SystemConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'system'),
    (snap) => {
      if (!snap.exists()) return;
      const mapped = mapSystemConfigData(snap.data() as Record<string, unknown>);
      const existing = systemConfigBundleCache.get('global');
      systemConfigBundleCache.set('global', {
        systemConfig: mapped,
        announcements: existing?.announcements ?? null,
      });
      onData(mapped);
    },
    () => {
      // Keep current/cached config if offline or unauthenticated
    }
  );
}

export async function fetchSystemConfigAndAnnouncements(options?: {
  forceRefresh?: boolean;
}): Promise<{
  systemConfig: SystemConfig | null;
  announcements: Announcement[] | null;
}> {
  if (!options?.forceRefresh) {
    const cached = systemConfigBundleCache.get('global');
    if (cached) return cached;
  }

  return coalesceRequest('system_config_and_announcements', async () => {
    try {
      const [configSnap, annSnap] = await Promise.all([
        getDoc(doc(db, 'app_config', 'system')).catch(() => null),
        getDocs(query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(20))).catch(
          () => null
        ),
      ]);

      let systemConfig: SystemConfig | null = null;
      if (configSnap && configSnap.exists()) {
        systemConfig = mapSystemConfigData(configSnap.data() as Record<string, unknown>);
      }

      let announcements: Announcement[] | null = null;
      if (annSnap && !annSnap.empty) {
        announcements = annSnap.docs.map((d) => {
          const a = d.data();
          const type: Announcement['type'] =
            a.type === 'update' || a.type === 'maintenance' ? a.type : 'info';
          return {
            id: String(a.id || d.id),
            title: String(a.title || ''),
            message: String(a.message || ''),
            type,
            active: Boolean(a.active),
            createdAt: formatTimestampLabel(a.createdAt),
          };
        });
      }

      const result = { systemConfig, announcements };
      systemConfigBundleCache.set('global', result);
      return result;
    } catch {
      return { systemConfig: null, announcements: null };
    }
  });
}

export async function saveSystemConfigToFirestore(config: SystemConfig): Promise<void> {
  const path = 'app_config/system';
  const rawVol = typeof config.bgMusicVolume === 'number' ? config.bgMusicVolume : 0.4;
  const clampedVol = Math.round(Math.min(1, Math.max(0, rawVol)) * 100) / 100;
  const cleanSplash = config.splashConfig ? sanitizeSplashConfig(config.splashConfig) : undefined;
  const cleanAppName = (config.appName || 'NEXUS CHAT PRO').trim().slice(0, 60) || 'NEXUS CHAT PRO';
  const cleanEmailSenderName =
    (config.emailSenderName ?? cleanAppName).trim().slice(0, 60) || cleanAppName;
  const payload: Record<string, unknown> = {
    appName: cleanAppName,
    emailSenderName: cleanEmailSenderName,
    allowNewRegistrations: Boolean(config.allowNewRegistrations),
    enableDiscoverTab: typeof config.enableDiscoverTab === 'boolean' ? config.enableDiscoverTab : true,
    enableTikTokTab: Boolean(config.enableTikTokTab),
    enableCommunitiesTab: Boolean(config.enableCommunitiesTab),
    maintenanceMode: Boolean(config.maintenanceMode),
    maintenanceTitle: (config.maintenanceTitle || '').slice(0, 120),
    maintenanceMessage: (config.maintenanceMessage || '').slice(0, 400),
    maintenanceWindow: (config.maintenanceWindow || '').slice(0, 80),
    maintenanceTimerEnabled: Boolean(config.maintenanceTimerEnabled),
    maintenanceStartedAtMs:
      typeof config.maintenanceStartedAtMs === 'number' &&
      Number.isFinite(config.maintenanceStartedAtMs)
        ? Math.round(config.maintenanceStartedAtMs)
        : null,
    maintenanceEndTimeMs:
      typeof config.maintenanceEndTimeMs === 'number' &&
      Number.isFinite(config.maintenanceEndTimeMs)
        ? Math.round(config.maintenanceEndTimeMs)
        : null,
    maintenanceAutoResume: config.maintenanceAutoResume !== false,
    maintenanceChangesSummary: Array.isArray(config.maintenanceChangesSummary)
      ? config.maintenanceChangesSummary
          .map((item) => String(item || '').trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 25)
      : [],
    maintenanceCompletedAtMs:
      typeof config.maintenanceCompletedAtMs === 'number' &&
      Number.isFinite(config.maintenanceCompletedAtMs)
        ? Math.round(config.maintenanceCompletedAtMs)
        : null,
    maintenanceLastCompletedChanges: Array.isArray(config.maintenanceLastCompletedChanges)
      ? config.maintenanceLastCompletedChanges
          .map((item) => String(item || '').trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 25)
      : [],
    maintenanceCompletionNotifId: String(config.maintenanceCompletionNotifId || '').slice(0, 80),
    maxUploadSizeMb: Math.min(2000, Math.max(1, Math.round(Number(config.maxUploadSizeMb) || 300))),
    messageRetentionDays: Math.min(
      3650,
      Math.max(1, Math.round(Number(config.messageRetentionDays) || 30))
    ),
    requireEmailVerification:
      typeof config.requireEmailVerification === 'boolean' ? config.requireEmailVerification : true,
    adminSessionTimeoutMin: Math.min(
      1440,
      Math.max(5, Math.round(Number(config.adminSessionTimeoutMin) || 60))
    ),
    passwordMinLength: Math.min(64, Math.max(6, Math.round(Number(config.passwordMinLength) || 6))),
    turnServers: String(config.turnServers || '').slice(0, 500),
    turnUsername: String(config.turnUsername || '').slice(0, 120),
    turnCredential: String(config.turnCredential || '').slice(0, 200),
    bgMusicUrl: String(config.bgMusicUrl || '').trim().slice(0, 1000),
    bgMusicAutoPlay: Boolean(config.bgMusicAutoPlay),
    bgMusicVolume: clampedVol,
    welcomeVoiceEnabled: Boolean(config.welcomeVoiceEnabled),
    welcomeVoiceMode: config.welcomeVoiceMode === 'url' ? 'url' : 'tts',
    welcomeVoiceText: String(config.welcomeVoiceText || '').slice(0, 400),
    welcomeVoiceUrl: String(config.welcomeVoiceUrl || '').trim().slice(0, 1000),
    welcomeVoiceLang: String(config.welcomeVoiceLang || 'en-US').trim().slice(0, 24) || 'en-US',
    welcomeVoiceRate:
      Math.round(Math.min(2, Math.max(0.5, Number(config.welcomeVoiceRate) || 1)) * 100) / 100,
    welcomeVoicePitch:
      Math.round(Math.min(2, Math.max(0.5, Number(config.welcomeVoicePitch) || 1)) * 100) / 100,
    welcomeVoiceVolume:
      Math.round(
        Math.min(
          1,
          Math.max(
            0,
            typeof config.welcomeVoiceVolume === 'number' ? config.welcomeVoiceVolume : 0.85
          )
        ) * 100
      ) / 100,
    updatedAt: serverTimestamp(),
  };
  if (cleanSplash) {
    payload.splashConfig = {
      enabled: cleanSplash.enabled,
      brandName: cleanSplash.brandName,
      textColor: cleanSplash.textColor,
      backgroundColor: cleanSplash.backgroundColor,
      logoUrl: cleanSplash.logoUrl,
      animation: cleanSplash.animation,
      animationSpeed: cleanSplash.animationSpeed,
      durationMs: cleanSplash.durationMs,
      loadingStyle: cleanSplash.loadingStyle || 'bar',
      loadingText: cleanSplash.loadingText || '',
      tapToSkip: cleanSplash.tapToSkip !== false,
      showProgressIndicator: cleanSplash.showProgressIndicator !== false,
      customBgImageUrl: cleanSplash.customBgImageUrl || '',
      bgEffect: cleanSplash.bgEffect || 'glow',
      updatedAtMs: Date.now(),
    };
  }
  if (config.appUpdateConfig) {
    payload.appUpdateConfig = {
      appId: String(config.appUpdateConfig.appId || 'cwf_web_pwa').trim().slice(0, 64) || 'cwf_web_pwa',
      appName: String(config.appUpdateConfig.appName || cleanAppName).trim().slice(0, 80),
      releaseVersion: String(config.appUpdateConfig.releaseVersion || '').trim().slice(0, 40),
      minRequiredVersion: String(config.appUpdateConfig.minRequiredVersion || '').trim().slice(0, 40),
      latestTitle: String(config.appUpdateConfig.latestTitle || '').trim().slice(0, 120),
      description: String(config.appUpdateConfig.description || '').trim().slice(0, 400),
      releaseNotes: String(config.appUpdateConfig.releaseNotes || '').trim().slice(0, 1000),
      releaseDate: String(config.appUpdateConfig.releaseDate || '').trim().slice(0, 40),
      updateUrl: String(config.appUpdateConfig.updateUrl || '').trim().slice(0, 500),
      fcmTopic: String(config.appUpdateConfig.fcmTopic || 'app_updates_cwf_web_pwa').trim().slice(0, 100),
      notificationsEnabled: config.appUpdateConfig.notificationsEnabled !== false,
      activeReleaseId: String(config.appUpdateConfig.activeReleaseId || '').trim().slice(0, 128),
      autoApplyWhenIdle: Boolean(config.appUpdateConfig.autoApplyWhenIdle),
      mandatory: Boolean(config.appUpdateConfig.mandatory),
      forceSyncNonce: Math.max(0, Math.round(Number(config.appUpdateConfig.forceSyncNonce) || 0)),
      updatedAtMs: Date.now(),
    };
  }
  if (typeof config.publicBackendUrl === 'string' && config.publicBackendUrl.trim()) {
    payload.publicBackendUrl = config.publicBackendUrl.trim().slice(0, 300);
  }
  try {
    await setDoc(doc(db, 'app_config', 'system'), payload);
    if (cleanSplash) {
      await savePublicSplashMirror(cleanSplash).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createAnnouncementInFirestore(ann: Announcement): Promise<void> {
  const path = `announcements/${ann.id}`;
  const cleanType: Announcement['type'] =
    ann.type === 'update' || ann.type === 'maintenance' ? ann.type : 'info';
  try {
    await setDoc(doc(db, 'announcements', ann.id), {
      id: ann.id.slice(0, 64),
      title: ann.title.trim().slice(0, 100),
      message: ann.message.trim().slice(0, 500),
      type: cleanType,
      active: Boolean(ann.active),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleAnnouncementInFirestore(id: string, active: boolean): Promise<void> {
  const path = `announcements/${id}`;
  try {
    await updateDoc(doc(db, 'announcements', id), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAnnouncementInFirestore(id: string): Promise<void> {
  const path = `announcements/${id}`;
  try {
    await deleteDoc(doc(db, 'announcements', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sanitizeTikTokComments(comments: TikTokComment[]): Array<{
  id: string;
  author: string;
  handle: string;
  avatarColor: string;
  text: string;
  time: string;
  likes: number;
}> {
  return (comments || []).slice(0, 200).map((c, idx) => ({
    id: String(c.id || `cm_${idx}`).slice(0, 64),
    author: String(c.author || 'User').slice(0, 80),
    handle: String(c.handle || '@user').slice(0, 60),
    avatarColor: String(c.avatarColor || '#00A884').slice(0, 20),
    text: String(c.text || '').slice(0, 500),
    time: String(c.time || 'Just now').slice(0, 40),
    likes: Math.max(0, Math.round(Number(c.likes) || 0)),
  }));
}

function buildTikTokVideoFirestoreDoc(video: TikTokVideo) {
  const cleanId = (video.id || `tt_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const status: TikTokVideo['status'] =
    video.status === 'hidden' || video.status === 'flagged' || video.status === 'removed'
      ? video.status
      : 'published';

  return {
    id: cleanId,
    videoUrl: String(video.videoUrl || '').trim().slice(0, 500),
    embedUrl: String(video.embedUrl || '').trim().slice(0, 500),
    tikTokVideoId: String(video.tikTokVideoId || '').trim().slice(0, 64),
    embeddable: Boolean(video.embeddable),
    creatorName: (String(video.creatorName || '').trim() || 'TikTok Creator').slice(0, 80),
    creatorHandle: (String(video.creatorHandle || '').trim() || '@tiktok.creator').slice(0, 60),
    creatorAvatarColor: (String(video.creatorAvatarColor || '').trim() || '#00A884').slice(0, 20),
    verified: Boolean(video.verified),
    caption: String(video.caption || '').trim().slice(0, 500),
    hashtags: (video.hashtags || [])
      .map((h) => String(h).trim())
      .filter(Boolean)
      .slice(0, 15),
    musicTitle: String(video.musicTitle || 'Original sound').trim().slice(0, 120),
    musicArtist: String(video.musicArtist || '@creator').trim().slice(0, 120),
    posterUrl: String(video.posterUrl || '').trim().slice(0, 1000),
    accentGradient: (
      String(video.accentGradient || '').trim() || 'from-emerald-950 via-slate-900 to-teal-950'
    ).slice(0, 100),
    durationSec: Math.min(600, Math.max(1, Math.round(Number(video.durationSec) || 30))),
    likes: Math.max(0, Math.round(Number(video.likes) || 0)),
    shares: Math.max(0, Math.round(Number(video.shares) || 0)),
    views: String(video.views || 'Live').trim().slice(0, 30) || 'Live',
    status,
    comments: sanitizeTikTokComments(video.comments || []),
  };
}

function mapDocToTikTokVideo(docId: string, d: Record<string, unknown>): {
  video: TikTokVideo;
  createdAtMs: number;
} {
  const status: TikTokVideo['status'] =
    d.status === 'hidden' || d.status === 'flagged' || d.status === 'removed'
      ? d.status
      : 'published';

  const rawComments = Array.isArray(d.comments) ? d.comments : [];
  const comments: TikTokComment[] = rawComments
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((c, idx) => ({
      id: String(c.id || `cm_${idx}`),
      author: String(c.author || 'User'),
      handle: String(c.handle || '@user'),
      avatarColor: String(c.avatarColor || '#00A884'),
      text: String(c.text || ''),
      time: String(c.time || 'Just now'),
      likes: Number(c.likes) || 0,
    }));

  const createdAt = d.createdAt;
  let createdAtMs = 0;
  if (createdAt instanceof Timestamp) {
    createdAtMs = createdAt.toMillis();
  }

  return {
    video: {
      id: String(d.id || docId),
      videoUrl: typeof d.videoUrl === 'string' && d.videoUrl.length > 0 ? d.videoUrl : undefined,
      embedUrl: typeof d.embedUrl === 'string' && d.embedUrl.length > 0 ? d.embedUrl : undefined,
      tikTokVideoId:
        typeof d.tikTokVideoId === 'string' && d.tikTokVideoId.length > 0
          ? d.tikTokVideoId
          : undefined,
      embeddable: typeof d.embeddable === 'boolean' ? d.embeddable : false,
      creatorName: String(d.creatorName || 'TikTok Creator'),
      creatorHandle: String(d.creatorHandle || '@tiktok.creator'),
      creatorAvatarColor: String(d.creatorAvatarColor || '#00A884'),
      verified: Boolean(d.verified),
      isFollowing: false,
      caption: String(d.caption || ''),
      hashtags: Array.isArray(d.hashtags) ? d.hashtags.map((h) => String(h)) : [],
      musicTitle: String(d.musicTitle || 'Original sound'),
      musicArtist: String(d.musicArtist || '@creator'),
      posterUrl: typeof d.posterUrl === 'string' && d.posterUrl.length > 0 ? d.posterUrl : undefined,
      accentGradient: String(d.accentGradient || 'from-emerald-950 via-slate-900 to-teal-950'),
      durationSec: Number(d.durationSec) || 30,
      likes: Number(d.likes) || 0,
      isLiked: false,
      isSaved: false,
      shares: Number(d.shares) || 0,
      views: String(d.views || 'Live'),
      status,
      comments,
    },
    createdAtMs,
  };
}

export function subscribeTikTokVideos(
  isAdminMode: boolean,
  onData: (videos: TikTokVideo[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'tiktok_videos';
  const q = isAdminMode
    ? query(collection(db, 'tiktok_videos'), limit(80))
    : query(collection(db, 'tiktok_videos'), where('status', '==', 'published'), limit(60));

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((docSnap) => mapDocToTikTokVideo(docSnap.id, docSnap.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .map((item) => item.video);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        console.error('TikTok subscription error:', wrapped);
        onError?.(wrapped);
      }
    }
  );
}

export async function saveTikTokVideoToFirestore(video: TikTokVideo): Promise<void> {
  const payload = buildTikTokVideoFirestoreDoc(video);
  const path = `tiktok_videos/${payload.id}`;
  try {
    await setDoc(doc(db, 'tiktok_videos', payload.id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTikTokVideoInFirestore(video: TikTokVideo): Promise<void> {
  const payload = buildTikTokVideoFirestoreDoc(video);
  const path = `tiktok_videos/${payload.id}`;
  try {
    await updateDoc(doc(db, 'tiktok_videos', payload.id), {
      videoUrl: payload.videoUrl,
      embedUrl: payload.embedUrl,
      tikTokVideoId: payload.tikTokVideoId,
      embeddable: payload.embeddable,
      creatorName: payload.creatorName,
      creatorHandle: payload.creatorHandle,
      creatorAvatarColor: payload.creatorAvatarColor,
      verified: payload.verified,
      caption: payload.caption,
      hashtags: payload.hashtags,
      musicTitle: payload.musicTitle,
      musicArtist: payload.musicArtist,
      posterUrl: payload.posterUrl,
      accentGradient: payload.accentGradient,
      durationSec: payload.durationSec,
      views: payload.views,
      status: payload.status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTikTokVideoStatusInFirestore(
  videoId: string,
  status: TikTokVideo['status']
): Promise<void> {
  const path = `tiktok_videos/${videoId}`;
  try {
    await updateDoc(doc(db, 'tiktok_videos', videoId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTikTokVideoEngagementInFirestore(
  videoId: string,
  engagement: { likes: number; shares: number; comments: TikTokComment[] }
): Promise<void> {
  const path = `tiktok_videos/${videoId}`;
  try {
    await updateDoc(doc(db, 'tiktok_videos', videoId), {
      likes: Math.max(0, Math.round(Number(engagement.likes) || 0)),
      shares: Math.max(0, Math.round(Number(engagement.shares) || 0)),
      comments: sanitizeTikTokComments(engagement.comments || []),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTikTokVideoFromFirestore(videoId: string): Promise<void> {
  const path = `tiktok_videos/${videoId}`;
  try {
    await deleteDoc(doc(db, 'tiktok_videos', videoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchPublicUserProfile(
  uid: string,
  viewerOwnLastSeen?: 'Everyone' | 'My contacts' | 'Nobody'
): Promise<PublicUserRecord | null> {
  if (!uid) return null;
  const path = `users/${uid}`;
  const viewerUid = auth.currentUser?.uid || '';
  const cacheKey = `pub_${uid}_${viewerUid}_${viewerOwnLastSeen || 'default'}`;
  const cached = publicProfileCache.get(cacheKey) as PublicUserRecord | null | undefined;
  if (cached !== undefined) return cached;

  return coalesceRequest(`public_profile:${cacheKey}`, async () => {
    try {
      const [userSnap, presSnap, perms] = await Promise.all([
        withFirestoreBackoff(() => getDoc(doc(db, 'users', uid))),
        getDoc(doc(db, 'presence', uid)).catch(() => null),
        resolvePeerPrivacyPolicy(uid, viewerUid, viewerOwnLastSeen),
      ]);
      if (!userSnap.exists()) return null;
      const pub = userSnap.data();
      const pd = presSnap && presSnap.exists() ? presSnap.data() : null;
      const onlineRaw = perms.canSeeLastSeen ? (pd ? Boolean(pd.online) : Boolean(pub.online)) : false;
      const activeMs = pd
        ? Number(pd.lastActiveAtMs) || extractTimestampMillis(pd.lastSeen)
        : extractTimestampMillis(pub.lastSeen);
      const lastSeenTs = pd ? pd.lastSeen : pub.lastSeen;

      const record: PublicUserRecord = {
        uid: String(pub.uid || uid),
        fullName: String(pub.fullName || 'Chat User'),
        username: `@${String(pub.username || '')}`,
        usernameLower: String(pub.usernameLower || ''),
        avatarUrl:
          perms.canSeeProfilePhoto && typeof pub.avatarUrl === 'string' && pub.avatarUrl.length > 0
            ? pub.avatarUrl
            : undefined,
        avatarColor: String(pub.avatarColor || '#00A884'),
        about: perms.canSeeAbout ? String(pub.about || '') : '',
        verified: Boolean(pub.verified),
        online: perms.canSeeLastSeen ? isPresenceOnline(onlineRaw, activeMs, lastSeenTs) : false,
        lastSeenText: perms.canSeeLastSeen ? formatLastSeenLabel(onlineRaw, lastSeenTs, activeMs) : '',
        createdAtText: formatTimestampLabel(pub.createdAt),
        profileComplete: Boolean(pub.profileComplete),
      };
      verifiedBadgeCache.set(uid, Boolean(record.verified));
      publicProfileCache.set(cacheKey, record);
      return record;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  });
}

export async function fetchPeersVerifiedMap(uids: string[]): Promise<Record<string, boolean>> {
  const unique = Array.from(new Set(uids.filter((id) => Boolean(id)))).slice(0, 120);
  if (unique.length === 0) return {};

  const map: Record<string, boolean> = {};
  const missingUids: string[] = [];

  unique.forEach((uid) => {
    const cached = verifiedBadgeCache.get(uid);
    if (cached !== undefined) {
      map[uid] = cached;
    } else {
      missingUids.push(uid);
    }
  });

  if (missingUids.length === 0) return map;

  await coalesceRequest(`verified_batch:${missingUids.join(',')}`, async () => {
    const entries = await Promise.all(
      missingUids.map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'users', uid));
          const v = Boolean(snap.exists() && snap.data()?.verified);
          verifiedBadgeCache.set(uid, v);
          return [uid, v] as const;
        } catch {
          return [uid, false] as const;
        }
      })
    );
    entries.forEach(([uid, v]) => {
      map[uid] = v;
    });
  });

  return map;
}

export function subscribeContacts(
  ownerUid: string,
  onData: (contacts: ContactRecord[]) => void
): () => void {
  const path = `contacts/${ownerUid}/items`;
  return onSnapshot(
    collection(db, 'contacts', ownerUid, 'items'),
    (snapshot) => {
      const items: ContactRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid || ownerUid),
            contactUid: String(data.contactUid || d.id),
            fullName: String(data.fullName || 'Contact'),
            username: String(data.username || '@friend'),
            avatarUrl:
              typeof data.avatarUrl === 'string' && data.avatarUrl ? data.avatarUrl : undefined,
            avatarColor: String(data.avatarColor || '#00A884'),
            about: typeof data.about === 'string' ? data.about : '',
            addedAtText: formatTimestampLabel(data.addedAt),
          };
        })
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.error(e);
      }
    }
  );
}

export async function addContactToFirestore(
  ownerUid: string,
  peer: PublicUserRecord
): Promise<void> {
  if (!ownerUid || !peer.uid || ownerUid === peer.uid) return;
  const path = `contacts/${ownerUid}/items/${peer.uid}`;
  const docRef = doc(db, 'contacts', ownerUid, 'items', peer.uid);
  try {
    const existing = await getDoc(docRef);
    const payload: Record<string, unknown> = {
      uid: ownerUid,
      contactUid: peer.uid,
      fullName: peer.fullName.slice(0, 80),
      username: peer.username.slice(0, 60),
      avatarColor: (peer.avatarColor || '#00A884').slice(0, 20),
      about: (peer.about || '').slice(0, 160),
      updatedAt: serverTimestamp(),
    };
    if (peer.avatarUrl && peer.avatarUrl.length <= 65536) {
      payload.avatarUrl = peer.avatarUrl;
    }
    if (existing.exists()) {
      await updateDoc(docRef, payload);
    } else {
      await setDoc(docRef, {
        ...payload,
        addedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeContactFromFirestore(
  ownerUid: string,
  contactUid: string
): Promise<void> {
  if (!ownerUid || !contactUid) return;
  const path = `contacts/${ownerUid}/items/${contactUid}`;
  try {
    await deleteDoc(doc(db, 'contacts', ownerUid, 'items', contactUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitReportToFirestore(params: {
  targetType: ContentReport['targetType'];
  targetId: string;
  targetName: string;
  reason: string;
  reporterUid: string;
  reporterHandle: string;
  severity?: ContentReport['severity'];
  targetParentId?: string;
  targetKind?: 'post' | 'video';
  targetAuthorUid?: string;
  targetPreview?: string;
}): Promise<string> {
  const id = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `reports/${id}`;
  const cleanReason = params.reason.trim().slice(0, 500);
  if (cleanReason.length < 3) {
    throw new Error('Please enter at least 3 characters describing the issue.');
  }
  const nowMs = Date.now();
  const payload: Record<string, unknown> = {
    id,
    targetType: params.targetType,
    targetId: params.targetId.slice(0, 128),
    targetName: params.targetName.trim().slice(0, 120) || 'Reported item',
    reason: cleanReason,
    reporterUid: params.reporterUid,
    reporterHandle: params.reporterHandle.slice(0, 60) || '@user',
    severity: params.severity || 'Medium',
    status: 'Pending',
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.targetParentId) {
    payload.targetParentId = params.targetParentId.slice(0, 128);
  }
  if (params.targetKind) {
    payload.targetKind = params.targetKind;
  }
  if (params.targetAuthorUid) {
    payload.targetAuthorUid = params.targetAuthorUid.slice(0, 128);
  }
  if (params.targetPreview) {
    payload.targetPreview = params.targetPreview.trim().slice(0, 240);
  }
  try {
    await setDoc(doc(db, 'reports', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeReportsForAdmin(
  onData: (reports: ContentReport[]) => void
): () => void {
  const path = 'reports';
  return onSnapshot(
    query(collection(db, 'reports'), limit(150)),
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => {
          const r = d.data();
          const createdAtMs =
            typeof r.createdAtMs === 'number' ? r.createdAtMs : extractTimestampMillis(r.createdAt);
          const targetType: ContentReport['targetType'] =
            r.targetType === 'Video' ||
            r.targetType === 'Reel' ||
            r.targetType === 'Group' ||
            r.targetType === 'Story' ||
            r.targetType === 'Message' ||
            r.targetType === 'Post' ||
            r.targetType === 'Comment' ||
            r.targetType === 'Community'
              ? r.targetType
              : 'User';
          const severity: ContentReport['severity'] =
            r.severity === 'High' || r.severity === 'Low' ? r.severity : 'Medium';
          const status: ContentReport['status'] =
            r.status === 'Resolved' || r.status === 'Dismissed' ? r.status : 'Pending';
          return {
            createdAtMs,
            report: {
              id: String(r.id || d.id),
              targetType,
              targetId: String(r.targetId || ''),
              targetParentId:
                typeof r.targetParentId === 'string' && r.targetParentId
                  ? r.targetParentId
                  : undefined,
              targetKind:
                r.targetKind === 'post' || r.targetKind === 'video' ? r.targetKind : undefined,
              targetAuthorUid:
                typeof r.targetAuthorUid === 'string' && r.targetAuthorUid
                  ? r.targetAuthorUid
                  : undefined,
              targetPreview:
                typeof r.targetPreview === 'string' && r.targetPreview
                  ? r.targetPreview
                  : undefined,
              targetName: String(r.targetName || 'Unknown'),
              reason: String(r.reason || ''),
              reporterUid:
                typeof r.reporterUid === 'string' && r.reporterUid ? r.reporterUid : undefined,
              reporterHandle: String(r.reporterHandle || '@user'),
              severity,
              status,
              createdAtMs,
              createdAt: formatTimestampLabel(r.createdAt),
            } as ContentReport,
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .map((x) => x.report);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.error(e);
      }
    }
  );
}

export async function resolveReportInFirestore(
  reportId: string,
  status: 'Resolved' | 'Dismissed'
): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const adminLiveStatsCache = new TtlCache<AdminLiveStats>({
  maxEntries: 4,
  defaultTtlMs: 60_000,
});

export async function fetchAdminLiveMetrics(options?: {
  forceRefresh?: boolean;
}): Promise<AdminLiveStats> {
  if (!options?.forceRefresh) {
    const cached = adminLiveStatsCache.get('live_stats');
    if (cached) return cached;
  }

  return coalesceRequest('admin_live_metrics', async () => {
    const nowMs = Date.now();
    const onlineCutoffMs = nowMs - ONLINE_GRACE_WINDOW_MS;
    // Use server-side aggregation (getCountFromServer) instead of downloading up to 500 presence docs
    const [
      usersCountSnap,
      onlinePresenceCountSnap,
      chatsCountSnap,
      groupsCountSnap,
      recentChatsSnap,
      recentGroupsSnap,
      activeStoriesCountSnap,
      videosCountSnap,
      pendingReportsCountSnap,
    ] = await Promise.all([
      getCountFromServer(collection(db, 'users')).catch(() => null),
      getCountFromServer(
        query(
          collection(db, 'presence'),
          where('online', '==', true),
          where('lastActiveAtMs', '>=', onlineCutoffMs)
        )
      ).catch(() =>
        getCountFromServer(query(collection(db, 'presence'), where('online', '==', true))).catch(
          () => null
        )
      ),
      getCountFromServer(collection(db, 'chats')).catch(() => null),
      getCountFromServer(collection(db, 'groupChats')).catch(() => null),
      getDocs(query(collection(db, 'chats'), orderBy('lastMessageAt', 'desc'), limit(8))).catch(
        () => null
      ),
      getDocs(
        query(collection(db, 'groupChats'), orderBy('lastMessageAt', 'desc'), limit(8))
      ).catch(() => null),
      getCountFromServer(
        query(collection(db, 'stories'), where('expiresAtMs', '>', nowMs))
      ).catch(() => null),
      getCountFromServer(collection(db, 'tiktok_videos')).catch(() => null),
      getCountFromServer(
        query(collection(db, 'reports'), where('status', '==', 'Pending'))
      ).catch(() => null),
    ]);

    recordFirestoreOp(
      'read',
      7 + (recentChatsSnap?.docs.length || 0) + (recentGroupsSnap?.docs.length || 0),
      'admin_panel'
    );

    const totalUsers = usersCountSnap ? usersCountSnap.data().count : 0;
    const onlineUsers = onlinePresenceCountSnap ? onlinePresenceCountSnap.data().count : 0;
    const totalPrivateChats = chatsCountSnap ? chatsCountSnap.data().count : 0;
    const totalGroups = groupsCountSnap ? groupsCountSnap.data().count : 0;

    const countPromises: Promise<number>[] = [];
    if (recentChatsSnap) {
      recentChatsSnap.docs.forEach((c) => {
        countPromises.push(
          getCountFromServer(collection(db, 'chats', c.id, 'messages'))
            .then((res) => res.data().count)
            .catch(() => 0)
        );
      });
    }
    if (recentGroupsSnap) {
      recentGroupsSnap.docs.forEach((g) => {
        countPromises.push(
          getCountFromServer(collection(db, 'groupChats', g.id, 'groupMessages'))
            .then((res) => res.data().count)
            .catch(() => 0)
        );
      });
    }

    let totalMessages = 0;
    if (countPromises.length > 0) {
      const counts = await Promise.all(countPromises);
      recordFirestoreOp('read', countPromises.length, 'admin_panel');
      totalMessages = counts.reduce((sum, n) => sum + n, 0);
    }

    const totalStories = activeStoriesCountSnap ? activeStoriesCountSnap.data().count : 0;
    const totalVideos = videosCountSnap ? videosCountSnap.data().count : 0;
    const pendingReports = pendingReportsCountSnap ? pendingReportsCountSnap.data().count : 0;

    const stats: AdminLiveStats = {
      totalUsers,
      onlineUsers,
      offlineUsers: Math.max(0, totalUsers - onlineUsers),
      totalPrivateChats,
      totalGroups,
      totalMessages,
      totalStories,
      totalVideos,
      pendingReports,
    };

    adminLiveStatsCache.set('live_stats', stats);
    return stats;
  });
}



