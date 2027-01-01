import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getCountFromServer,
  getDoc,
  getDocFromCache,
  getDocs,
  limit,
  onSnapshot,
  query,
  QueryDocumentSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isOfflineFirestoreError,
  OperationType,
} from '../firebase';
import { apiFetch } from './apiClient';
import { deleteMediaAssetByUrl } from './storageCleanupService';
import { coalesceRequest, likedPostIdsCache } from './firestoreCache';
import {
  clampVideoPostMaxSizeMb,
  MEDIA_UPLOAD_LIMITS_MB,
  sanitizeUploadFileName,
  startResumableStorageUpload,
  validateMediaUpload,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from './resumableMediaUpload';
import {
  Community,
  ContactRecord,
  DiscoverAccountPrivacy,
  DiscoverComment,
  DiscoverFollowRecord,
  DiscoverPost,
  DiscoverProfile,
  DiscoverUserPrefs,
  PublicUserRecord,
  SpotifyTrackAttachment,
  SuggestedFriendItem,
} from '../types';
import { compressImageFile } from './chatMediaService';
import { createDiscoverNotification } from './discoverSocialExtrasService';
import { fetchPublicUserProfile } from './firebaseUserService';
import { emitClientGlobalNotificationEvent } from './globalNotificationService';
import { fetchRepostedPostIdsForUser } from './profileSocialService';

export function parseFriendlyFirestoreError(
  err: unknown,
  fallback = 'Action could not be completed. Please try again.'
): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message || '';
  if (raw.startsWith('{') && raw.includes('"error"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed.error) {
        if (parsed.error.toLowerCase().includes('missing or insufficient permissions')) {
          return 'Permission denied for this action. Make sure your account is verified and neither user is blocked or suspended.';
        }
        return parsed.error;
      }
    } catch {
      // fall through
    }
  }
  if (raw.toLowerCase().includes('missing or insufficient permissions')) {
    return 'Permission denied for this action. Make sure your account is verified and neither user is blocked or suspended.';
  }
  return raw || fallback;
}

// ===== PURE HELPERS & DETERMINISTIC IDS =====
export function buildDiscoverFollowId(followerUid: string, targetUid: string): string {
  return `df_${followerUid}_${targetUid}`;
}

export function buildDiscoverLikeId(postId: string, uid: string): string {
  return `dpl_${postId}_${uid}`;
}

export function buildDiscoverPostSaveId(postId: string, uid: string): string {
  return `dps_${postId}_${uid}`;
}

export function buildDiscoverPostViewId(postId: string, uid: string): string {
  return `dpv_${postId}_${uid}`;
}

export function buildDiscoverPostCommentLikeId(commentId: string, uid: string): string {
  return `dpcl_${commentId}_${uid}`;
}

export function extractHashtags(text: string): string[] {
  return Array.from(
    new Set(
      (text.match(/#[a-zA-Z0-9_]{1,32}/g) || []).map((t) => t.toLowerCase().slice(0, 32))
    )
  ).slice(0, 15);
}

export function extractMentionHandles(text: string): string[] {
  return Array.from(
    new Set(
      (text.match(/@([a-zA-Z0-9._]{3,30})/g) || []).map((m) =>
        m.replace(/^@/, '').toLowerCase()
      )
    )
  ).slice(0, 10);
}

export async function resolveMentionedUsers(
  text: string
): Promise<{ taggedUids: string[]; taggedUsernames: string[] }> {
  const handles = extractMentionHandles(text);
  const taggedUids: string[] = [];
  const taggedUsernames: string[] = [];
  if (handles.length === 0) return { taggedUids, taggedUsernames };

  const resolved = await Promise.all(
    handles.map((handleLower) => getDoc(doc(db, 'username_index', handleLower)).catch(() => null))
  );
  resolved.forEach((snap, idx) => {
    if (snap && snap.exists()) {
      const resolvedUid = String(snap.data().uid || '');
      if (resolvedUid && !taggedUids.includes(resolvedUid)) {
        taggedUids.push(resolvedUid);
        taggedUsernames.push(`@${handles[idx]}`);
      }
    }
  });
  return { taggedUids, taggedUsernames };
}

export async function resolveUsernameToUid(handle: string): Promise<string | null> {
  const clean = handle.trim().replace(/^@/, '').toLowerCase();
  if (clean.length < 3) return null;
  try {
    const snap = await getDoc(doc(db, 'username_index', clean));
    if (snap.exists()) {
      const uid = String(snap.data().uid || '');
      return uid || null;
    }
  } catch {
    return null;
  }
  return null;
}

export interface MentionCandidate {
  uid: string;
  fullName: string;
  username: string;
  avatarUrl?: string;
  avatarColor: string;
  verified?: boolean;
}

let cachedDiscoverCandidates: { ts: number; items: MentionCandidate[] } | null = null;

export async function searchMentionCandidates(params: {
  queryPrefix: string;
  currentUid: string;
  contacts?: ContactRecord[];
  blockedUids?: Set<string>;
}): Promise<MentionCandidate[]> {
  const q = params.queryPrefix.trim().replace(/^@/, '').toLowerCase();
  const byUid = new Map<string, MentionCandidate>();

  for (const c of params.contacts || []) {
    const friendUid = c.contactUid || c.uid;
    if (!friendUid || friendUid === params.currentUid || params.blockedUids?.has(friendUid)) continue;
    const rawHandle = (c.username || '').trim();
    const handle = rawHandle.startsWith('@') ? rawHandle : rawHandle ? `@${rawHandle}` : '';
    if (!handle) continue;
    byUid.set(friendUid, {
      uid: friendUid,
      fullName: c.fullName || 'User',
      username: handle,
      avatarUrl: c.avatarUrl,
      avatarColor: c.avatarColor || '#00A884',
      verified: c.verified,
    });
  }

  const now = Date.now();
  if (!cachedDiscoverCandidates || now - cachedDiscoverCandidates.ts > 60_000) {
    try {
      const snap = await getDocs(
        query(collection(db, 'discover_profiles'), where('discoverable', '==', true), limit(60))
      );
      const items: MentionCandidate[] = snap.docs
        .map((d) => mapDocToDiscoverProfile(d.id, d.data()))
        .filter((p) => !p.suspended)
        .map((p) => ({
          uid: p.uid,
          fullName: p.fullName,
          username: p.username,
          avatarUrl: p.avatarUrl,
          avatarColor: p.avatarColor,
          verified: p.verified,
        }));
      cachedDiscoverCandidates = { ts: now, items };
    } catch {
      cachedDiscoverCandidates = cachedDiscoverCandidates || { ts: now, items: [] };
    }
  }

  for (const item of cachedDiscoverCandidates.items) {
    if (!item.uid || item.uid === params.currentUid || params.blockedUids?.has(item.uid)) continue;
    if (!byUid.has(item.uid)) {
      byUid.set(item.uid, item);
    }
  }

  const all = Array.from(byUid.values());
  const filtered = !q
    ? all
    : all.filter(
        (c) =>
          c.username.replace(/^@/, '').toLowerCase().includes(q) ||
          c.fullName.toLowerCase().includes(q)
      );

  if (q.length >= 3 && filtered.length === 0) {
    const exactSnap = await getDoc(doc(db, 'username_index', q)).catch(() => null);
    if (exactSnap && exactSnap.exists()) {
      const targetUid = String(exactSnap.data().uid || '');
      if (targetUid && targetUid !== params.currentUid && !params.blockedUids?.has(targetUid)) {
        const pub = await fetchPublicUserProfile(targetUid).catch(() => null);
        if (pub) {
          filtered.push({
            uid: pub.uid,
            fullName: pub.fullName,
            username: pub.username,
            avatarUrl: pub.avatarUrl,
            avatarColor: pub.avatarColor,
            verified: pub.verified,
          });
        }
      }
    }
  }

  return filtered.slice(0, 7);
}

export function computeDiscoverTrendingScore(
  likesCount: number,
  commentsCount: number,
  sharesCount: number,
  createdAtMs: number,
  nowMs = Date.now()
): number {
  const safeLikes = Math.max(0, Number(likesCount) || 0);
  const safeComments = Math.max(0, Number(commentsCount) || 0);
  const safeShares = Math.max(0, Number(sharesCount) || 0);
  const engagement = safeLikes * 3 + safeComments * 4 + safeShares * 5 + 1;
  const ageHours = Math.max(0, (nowMs - (createdAtMs || nowMs)) / (1000 * 60 * 60));
  const recencyBoost = Math.pow(ageHours + 2, 1.35);
  return Math.round((engagement / recencyBoost) * 1000) / 1000;
}

function toMillis(val: unknown): number {
  if (!val) return Date.now();
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return Date.now();
    }
  }
  return Date.now();
}

function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function mapDocToDiscoverProfile(uid: string, d: Record<string, unknown>): DiscoverProfile {
  const rawUsername = String(d.username || '@user');
  const normalizedUsername = rawUsername.startsWith('@') ? rawUsername : `@${rawUsername}`;
  return {
    uid: String(d.uid || uid),
    fullName: String(d.fullName || 'Chat User'),
    username: normalizedUsername,
    usernameLower: String(d.usernameLower || normalizedUsername.replace(/^@/, '').toLowerCase()),
    avatarUrl: typeof d.avatarUrl === 'string' && d.avatarUrl ? d.avatarUrl : undefined,
    avatarColor: String(d.avatarColor || '#00A884'),
    coverUrl: typeof d.coverUrl === 'string' && d.coverUrl ? d.coverUrl : undefined,
    about: String(d.about || ''),
    websiteUrl:
      typeof d.websiteUrl === 'string' && d.websiteUrl ? d.websiteUrl : undefined,
    category: typeof d.category === 'string' && d.category ? d.category : undefined,
    location: typeof d.location === 'string' && d.location ? d.location : undefined,
    verified: Boolean(d.verified),
    accountPrivacy: d.accountPrivacy === 'private' ? 'private' : 'public',
    discoverable: typeof d.discoverable === 'boolean' ? d.discoverable : true,
    followersCount: Math.max(0, Number(d.followersCount) || 0),
    followingCount: Math.max(0, Number(d.followingCount) || 0),
    postsCount: Math.max(0, Number(d.postsCount) || 0),
    suspended: Boolean(d.suspended),
    updatedAtMs: toMillis(d.updatedAt),
  };
}

function mapDocToDiscoverPost(
  id: string,
  d: Record<string, unknown>,
  likedSet?: Set<string>,
  repostedSet?: Set<string>,
  savedSet?: Set<string>
): DiscoverPost {
  const createdAtMs = typeof d.createdAtMs === 'number' ? d.createdAtMs : toMillis(d.createdAt);
  const rawHandle = String(d.authorUsername || '@user');
  const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const likesCount = Math.max(0, Number(d.likesCount) || 0);
  const commentsCount = Math.max(0, Number(d.commentsCount) || 0);
  const sharesCount = Math.max(0, Number(d.sharesCount) || 0);
  const repostsCount = Math.max(0, Number(d.repostsCount) || 0);
  const savesCount = Math.max(0, Number(d.savesCount) || 0);
  const viewsCount = Math.max(0, Number(d.viewsCount) || 0);
  const status: DiscoverPost['status'] =
    d.status === 'hidden' || d.status === 'removed' ? d.status : 'published';
  return {
    id: String(d.id || id),
    authorUid: String(d.authorUid || ''),
    authorName: String(d.authorName || 'Chat User'),
    authorUsername,
    authorAvatarUrl:
      typeof d.authorAvatarUrl === 'string' && d.authorAvatarUrl ? d.authorAvatarUrl : undefined,
    authorAvatarColor: String(d.authorAvatarColor || '#00A884'),
    authorVerified: Boolean(d.authorVerified),
    caption: String(d.caption || ''),
    mediaUrl: typeof d.mediaUrl === 'string' && d.mediaUrl ? d.mediaUrl : undefined,
    mediaType:
      d.mediaType === 'video' ? 'video' : d.mediaType === 'image' ? 'image' : 'text',
    communityId: typeof d.communityId === 'string' && d.communityId ? d.communityId : undefined,
    communityName:
      typeof d.communityName === 'string' && d.communityName ? d.communityName : undefined,
    tags: Array.isArray(d.tags) ? d.tags.map(String).slice(0, 15) : [],
    taggedUids: Array.isArray(d.taggedUids) ? d.taggedUids.map(String).slice(0, 15) : [],
    taggedUsernames: Array.isArray(d.taggedUsernames)
      ? d.taggedUsernames.map(String).slice(0, 15)
      : [],
    featured: Boolean(d.featured),
    commentsDisabled: Boolean(d.commentsDisabled),
    spotifyTrack:
      d.spotifyTrack && typeof d.spotifyTrack === 'object'
        ? (d.spotifyTrack as SpotifyTrackAttachment)
        : undefined,
    visibility: d.visibility === 'followers' ? 'followers' : 'public',
    status,
    likesCount,
    commentsCount,
    sharesCount,
    repostsCount,
    savesCount,
    viewsCount,
    trendingScore:
      typeof d.trendingScore === 'number' && d.trendingScore > 0
        ? d.trendingScore
        : computeDiscoverTrendingScore(likesCount, commentsCount, sharesCount, createdAtMs),
    editedAtMs: typeof d.editedAtMs === 'number' ? d.editedAtMs : undefined,
    createdAtMs,
    createdAtText: formatRelativeTime(createdAtMs),
    isLiked: likedSet ? likedSet.has(String(d.id || id)) : false,
    isReposted: repostedSet ? repostedSet.has(String(d.id || id)) : false,
    isSaved: savedSet ? savedSet.has(String(d.id || id)) : false,
  };
}

function mapDocToFollowRecord(id: string, d: Record<string, unknown>): DiscoverFollowRecord {
  return {
    id: String(d.id || id),
    followerUid: String(d.followerUid || ''),
    targetUid: String(d.targetUid || ''),
    followerName: typeof d.followerName === 'string' ? d.followerName : undefined,
    followerUsername: typeof d.followerUsername === 'string' ? d.followerUsername : undefined,
    followerAvatarUrl:
      typeof d.followerAvatarUrl === 'string' && d.followerAvatarUrl
        ? d.followerAvatarUrl
        : undefined,
    followerAvatarColor:
      typeof d.followerAvatarColor === 'string' ? d.followerAvatarColor : '#00A884',
    targetName: typeof d.targetName === 'string' ? d.targetName : undefined,
    targetUsername: typeof d.targetUsername === 'string' ? d.targetUsername : undefined,
    targetAvatarUrl:
      typeof d.targetAvatarUrl === 'string' && d.targetAvatarUrl ? d.targetAvatarUrl : undefined,
    targetAvatarColor:
      typeof d.targetAvatarColor === 'string' ? d.targetAvatarColor : '#00A884',
    status: d.status === 'pending' ? 'pending' : 'accepted',
    createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : toMillis(d.createdAt),
  };
}

// ===== SERVER-SIDE ACTION VALIDATION HELPER =====
async function validateDiscoverActionOnBackend(payload: {
  action: 'follow' | 'post' | 'comment' | 'like' | 'report' | 'community_join';
  targetUid?: string;
  postId?: string;
  communityId?: string;
}): Promise<void> {
  try {
    const res = await apiFetch('/api/discover/validate-action', {
      method: 'POST',
      withAuth: true,
      timeoutMs: 10_000,
      body: JSON.stringify(payload),
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || 'Action denied by server security policy.');
    }
  } catch (err) {
    // Re-throw explicit policy rejections; allow offline resilience so Firestore rules remain authoritative
    if (
      err instanceof Error &&
      (err.message.includes('denied') ||
        err.message.includes('suspended') ||
        err.message.includes('blocked') ||
        err.message.includes('cannot follow') ||
        err.message.includes('Private communities'))
    ) {
      throw err;
    }
  }
}

// ===== MEDIA UPLOAD (DIRECT CLIENT -> FIREBASE STORAGE RESUMABLE UPLOAD) =====
export interface UploadDiscoverMediaOptions {
  maxVideoPostSizeMb?: number;
  onProgress?: (pct: number) => void;
  onDetailedProgress?: (progress: ResumableUploadProgress) => void;
  onTaskCreated?: (controller: ResumableUploadController) => void;
}

export async function uploadDiscoverMedia(
  uid: string,
  itemId: string,
  file: File,
  kind: 'post' | 'cover',
  onProgress?: (pct: number) => void,
  options?: UploadDiscoverMediaOptions
): Promise<string> {
  if (!auth.currentUser) {
    throw new Error('Please sign in before uploading media.');
  }
  const isVideo =
    kind === 'post' &&
    (file.type.startsWith('video/') ||
      /\.(mp4|m4v|webm|mov|mkv|ogv|ogg|3gp|3g2|avi|mpeg|mpg)$/i.test(file.name || ''));

  const maxVideoMb = clampVideoPostMaxSizeMb(options?.maxVideoPostSizeMb);
  const validation = validateMediaUpload({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    category: kind === 'cover' ? 'cover_photo' : isVideo ? 'video_post' : 'photo',
    maxSizeMbOverride:
      kind === 'cover'
        ? MEDIA_UPLOAD_LIMITS_MB.COVER_PHOTO_MAX
        : isVideo
          ? maxVideoMb
          : MEDIA_UPLOAD_LIMITS_MB.PHOTO_MAX,
    ownerUid: uid,
    currentAuthUid: auth.currentUser.uid,
  });
  if (!validation.ok) {
    throw new Error(validation.error || 'Selected file failed upload validation.');
  }

  const safeName = sanitizeUploadFileName(file.name, isVideo ? 'video.mp4' : 'image.jpg');
  const storagePath =
    kind === 'cover'
      ? `discover_covers/${uid}/${Date.now()}_${safeName}`
      : `discover_media/${uid}/${itemId}/${Date.now()}_${safeName}`;

  const result = await startResumableStorageUpload({
    storagePath,
    file,
    fileName: safeName,
    contentType: validation.normalizedMimeType || (isVideo ? 'video/mp4' : 'image/jpeg'),
    ownerUid: uid,
    onTaskCreated: options?.onTaskCreated,
    onProgress: (prog) => {
      onProgress?.(prog.percent);
      options?.onProgress?.(prog.percent);
      options?.onDetailedProgress?.(prog);
    },
  });

  return result.downloadUrl;
}

// ===== DISCOVER PROFILE SYNC & PRIVACY SETTINGS =====
const lastSyncedDiscoverHashByUid = new Map<string, { hash: string; profile: DiscoverProfile }>();

export async function syncOwnDiscoverProfile(params: {
  uid: string;
  fullName: string;
  username: string;
  avatarUrl?: string;
  avatarColor: string;
  about: string;
  verified?: boolean;
  coverUrl?: string;
  websiteUrl?: string;
  category?: string;
  location?: string;
}): Promise<DiscoverProfile | null> {
  if (!params.uid) return null;
  const cleanHandle = (params.username || '@user').trim();
  const normalizedUsername = cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`;
  const usernameLower = normalizedUsername.replace(/^@/, '').toLowerCase();
  const payloadHash = JSON.stringify([
    params.fullName.trim(),
    usernameLower,
    params.avatarUrl || '',
    params.avatarColor || '',
    params.about || '',
    params.coverUrl || '',
    params.websiteUrl || '',
    params.category || '',
    params.location || '',
  ]);
  const prevSync = lastSyncedDiscoverHashByUid.get(params.uid);
  if (prevSync && prevSync.hash === payloadHash) {
    return prevSync.profile;
  }

  return coalesceRequest(`sync_discover:${params.uid}:${payloadHash}`, async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return null;
    }
    const path = `discover_profiles/${params.uid}`;
    try {
      const docRef = doc(db, 'discover_profiles', params.uid);
      let snap;
      try {
        snap = await getDoc(docRef);
      } catch (readErr) {
        if (isOfflineFirestoreError(readErr)) {
          try {
            snap = await getDocFromCache(docRef);
          } catch {
            return null;
          }
        } else {
          throw readErr;
        }
      }
      const baseFields: Record<string, unknown> = {
        uid: params.uid,
        fullName: (params.fullName || 'Chat User').trim().slice(0, 80),
        username: normalizedUsername.slice(0, 40),
        usernameLower: usernameLower.slice(0, 40),
        avatarColor: (params.avatarColor || '#00A884').slice(0, 20),
        about: (params.about || '').slice(0, 200),
        updatedAt: serverTimestamp(),
      };
      if (params.avatarUrl && params.avatarUrl.length <= 65536) {
        baseFields.avatarUrl = params.avatarUrl;
      }
      if (typeof params.coverUrl === 'string') {
        baseFields.coverUrl = params.coverUrl.slice(0, 320000);
      }
      if (typeof params.websiteUrl === 'string') {
        baseFields.websiteUrl = params.websiteUrl.trim().slice(0, 220);
      }
      if (typeof params.category === 'string') {
        baseFields.category = params.category.trim().slice(0, 48);
      }
      if (typeof params.location === 'string') {
        baseFields.location = params.location.trim().slice(0, 64);
      }

      if (snap.exists()) {
        await updateDoc(docRef, baseFields);
        const mergedProfile = mapDocToDiscoverProfile(params.uid, {
          ...snap.data(),
          ...baseFields,
        });
        lastSyncedDiscoverHashByUid.set(params.uid, { hash: payloadHash, profile: mergedProfile });
        return mergedProfile;
      } else {
        const initialDoc: Record<string, unknown> = {
          ...baseFields,
          verified: false,
          accountPrivacy: 'public',
          discoverable: true,
          followersCount: 0,
          followingCount: 0,
          postsCount: 0,
          suspended: false,
        };
        await setDoc(docRef, initialDoc);
        const createdProfile = mapDocToDiscoverProfile(params.uid, {
          ...initialDoc,
          verified: Boolean(params.verified),
        });
        lastSyncedDiscoverHashByUid.set(params.uid, { hash: payloadHash, profile: createdProfile });
        return createdProfile;
      }
    } catch (error) {
      if (isOfflineFirestoreError(error)) {
        return null;
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function fetchOwnDiscoverProfile(uid: string): Promise<DiscoverProfile | null> {
  if (!uid) return null;
  const path = `discover_profiles/${uid}`;
  const docRef = doc(db, 'discover_profiles', uid);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    return mapDocToDiscoverProfile(uid, snap.data());
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      try {
        const cached = await getDocFromCache(docRef);
        return cached.exists() ? mapDocToDiscoverProfile(uid, cached.data()) : null;
      } catch {
        return null;
      }
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateDiscoverPrivacySettings(
  uid: string,
  patch: {
    accountPrivacy?: DiscoverAccountPrivacy;
    discoverable?: boolean;
    about?: string;
    coverUrl?: string;
    websiteUrl?: string;
    category?: string;
    location?: string;
  }
): Promise<void> {
  if (!uid) return;
  const path = `discover_profiles/${uid}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.accountPrivacy === 'private' || patch.accountPrivacy === 'public') {
    payload.accountPrivacy = patch.accountPrivacy;
  }
  if (typeof patch.discoverable === 'boolean') {
    payload.discoverable = patch.discoverable;
  }
  if (typeof patch.about === 'string') {
    payload.about = patch.about.trim().slice(0, 200);
  }
  if (typeof patch.coverUrl === 'string') {
    payload.coverUrl = patch.coverUrl.slice(0, 320000);
  }
  if (typeof patch.websiteUrl === 'string') {
    let w = patch.websiteUrl.trim().slice(0, 220);
    if (w && !/^https?:\/\//i.test(w)) w = `https://${w}`;
    payload.websiteUrl = w;
  }
  if (typeof patch.category === 'string') {
    payload.category = patch.category.trim().slice(0, 48);
  }
  if (typeof patch.location === 'string') {
    payload.location = patch.location.trim().slice(0, 64);
  }

  try {
    await updateDoc(doc(db, 'discover_profiles', uid), payload);
    lastSyncedDiscoverHashByUid.delete(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ===== DISCOVER PEOPLE & PAGINATION =====
export async function fetchDiscoverPeoplePage(params: {
  currentUid: string;
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): Promise<{
  profiles: DiscoverProfile[];
  nextCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const path = 'discover_profiles';
  const size = Math.min(40, Math.max(6, params.pageSize || 18));
  try {
    const q = params.cursor
      ? query(
          collection(db, 'discover_profiles'),
          where('discoverable', '==', true),
          startAfter(params.cursor),
          limit(size)
        )
      : query(
          collection(db, 'discover_profiles'),
          where('discoverable', '==', true),
          limit(size)
        );
    const snap = await getDocs(q);
    const profiles = snap.docs
      .map((d) => mapDocToDiscoverProfile(d.id, d.data()))
      .filter(
        (p) =>
          p.uid !== params.currentUid &&
          !p.suspended &&
          !params.blockedUids.has(p.uid) &&
          !params.blockedByPeerUids.has(p.uid)
      );
    const nextCursor = snap.docs.length === size ? snap.docs[snap.docs.length - 1] : null;
    return {
      profiles,
      nextCursor,
      hasMore: snap.docs.length === size,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ===== PURE + FIRESTORE SUGGESTED FRIENDS ENGINE =====
export function buildSuggestedFriendsList(params: {
  currentUid: string;
  candidates: DiscoverProfile[];
  myFollows: DiscoverFollowRecord[];
  secondDegreeEdges: DiscoverFollowRecord[];
  savedContacts: ContactRecord[];
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  maxResults?: number;
}): SuggestedFriendItem[] {
  const excluded = new Set<string>([params.currentUid]);
  params.blockedUids.forEach((id) => excluded.add(id));
  params.blockedByPeerUids.forEach((id) => excluded.add(id));

  const myAcceptedFollowing = new Map<string, string>();
  params.myFollows.forEach((edge) => {
    if (edge.followerUid === params.currentUid) {
      excluded.add(edge.targetUid);
      if (edge.status === 'accepted') {
        myAcceptedFollowing.set(edge.targetUid, edge.targetName || edge.targetUsername || 'Friend');
      }
    }
  });

  const contactUidSet = new Set(params.savedContacts.map((c) => c.contactUid));
  const candidateMap = new Map<string, DiscoverProfile>();
  params.candidates.forEach((c) => {
    if (!excluded.has(c.uid) && !c.suspended && c.discoverable) {
      candidateMap.set(c.uid, c);
    }
  });

  // Mutual followers: users followed by people currentUid follows
  const mutualMap = new Map<string, string[]>();
  params.secondDegreeEdges.forEach((edge) => {
    if (edge.status !== 'accepted') return;
    if (!myAcceptedFollowing.has(edge.followerUid)) return;
    if (excluded.has(edge.targetUid)) return;
    const connectorName =
      edge.followerName || myAcceptedFollowing.get(edge.followerUid) || 'A friend';
    const existing = mutualMap.get(edge.targetUid) || [];
    if (!existing.includes(connectorName)) {
      existing.push(connectorName);
      mutualMap.set(edge.targetUid, existing);
    }
  });

  const scored: Array<{ item: SuggestedFriendItem; rank: number }> = [];
  candidateMap.forEach((profile, uid) => {
    const mutualNames = mutualMap.get(uid) || [];
    const mutualCount = mutualNames.length;
    const isContact = contactUidSet.has(uid);
    const rank =
      mutualCount * 100 +
      (isContact ? 45 : 0) +
      (profile.verified ? 12 : 0) +
      Math.min(20, profile.followersCount);

    let reason = 'Popular on Nexus Discover';
    if (mutualCount > 0) {
      reason =
        mutualCount === 1
          ? `Followed by ${mutualNames[0]}`
          : `Followed by ${mutualNames[0]} and ${mutualCount - 1} more`;
    } else if (isContact) {
      reason = 'In your Nexus contacts';
    } else if (profile.verified) {
      reason = 'Verified creator on Nexus';
    }

    scored.push({
      rank,
      item: {
        profile,
        mutualCount,
        mutualNames,
        reason,
      },
    });
  });

  return scored
    .sort((a, b) => b.rank - a.rank)
    .slice(0, params.maxResults || 12)
    .map((s) => s.item);
}

export async function fetchSuggestedFriends(params: {
  currentUid: string;
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  savedContacts: ContactRecord[];
  myFollows: DiscoverFollowRecord[];
  candidatePool?: DiscoverProfile[];
}): Promise<SuggestedFriendItem[]> {
  try {
    const myAcceptedUids = params.myFollows
      .filter((f) => f.followerUid === params.currentUid && f.status === 'accepted')
      .map((f) => f.targetUid)
      .slice(0, 10);

    const [poolRes, secondDegreeSnaps] = await Promise.all([
      params.candidatePool && params.candidatePool.length > 0
        ? Promise.resolve(params.candidatePool)
        : fetchDiscoverPeoplePage({
            currentUid: params.currentUid,
            blockedUids: params.blockedUids,
            blockedByPeerUids: params.blockedByPeerUids,
            pageSize: 30,
          }).then((r) => r.profiles),
      myAcceptedUids.length > 0
        ? getDocs(
            query(
              collection(db, 'discover_follows'),
              where('followerUid', 'in', myAcceptedUids),
              where('status', '==', 'accepted'),
              limit(60)
            )
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    const secondDegreeEdges = secondDegreeSnaps
      ? secondDegreeSnaps.docs
          .filter((d) => d.data()?.edgeKind !== 'facebook_friend')
          .map((d) => mapDocToFollowRecord(d.id, d.data()))
      : [];

    return buildSuggestedFriendsList({
      currentUid: params.currentUid,
      candidates: poolRes,
      myFollows: params.myFollows,
      secondDegreeEdges,
      savedContacts: params.savedContacts,
      blockedUids: params.blockedUids,
      blockedByPeerUids: params.blockedByPeerUids,
    });
  } catch (error) {
    console.warn('Suggested friends fallback:', error);
    return [];
  }
}

// ===== PUBLIC PROFILES =====
export async function fetchPublicUserProfileFull(
  targetUid: string,
  viewerLastSeen?: 'Everyone' | 'My contacts' | 'Nobody'
): Promise<DiscoverProfile | null> {
  if (!targetUid) return null;
  const path = `discover_profiles/${targetUid}`;
  try {
    const [discSnap, userPub] = await Promise.all([
      getDoc(doc(db, 'discover_profiles', targetUid)).catch(() => null),
      fetchPublicUserProfile(targetUid, viewerLastSeen).catch(() => null),
    ]);

    if (discSnap && discSnap.exists()) {
      const base = mapDocToDiscoverProfile(targetUid, discSnap.data());
      return {
        ...base,
        verified: base.verified || Boolean(userPub?.verified),
        online: userPub?.online ?? false,
        lastSeenText: userPub?.lastSeenText || '',
        avatarUrl: userPub?.avatarUrl ?? base.avatarUrl,
        about: userPub ? userPub.about || base.about : base.about,
      };
    }

    if (userPub) {
      return {
        uid: userPub.uid,
        fullName: userPub.fullName,
        username: userPub.username,
        usernameLower: userPub.usernameLower,
        avatarUrl: userPub.avatarUrl,
        avatarColor: userPub.avatarColor,
        about: userPub.about,
        verified: Boolean(userPub.verified),
        accountPrivacy: 'public',
        discoverable: true,
        followersCount: 0,
        followingCount: 0,
        postsCount: 0,
        online: userPub.online,
        lastSeenText: userPub.lastSeenText,
      };
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

// ===== FOLLOW GRAPH & REQUESTS =====
export async function fetchMyFollowEdges(uid: string): Promise<DiscoverFollowRecord[]> {
  if (!uid) return [];
  const path = 'discover_follows';
  try {
    const [followingSnap, followersSnap] = await Promise.all([
      getDocs(query(collection(db, 'discover_follows'), where('followerUid', '==', uid), limit(500))),
      getDocs(query(collection(db, 'discover_follows'), where('targetUid', '==', uid), limit(500))),
    ]);
    const map = new Map<string, DiscoverFollowRecord>();
    followingSnap.docs.forEach((d) => {
      if (d.data()?.edgeKind === 'facebook_friend') return;
      map.set(d.id, mapDocToFollowRecord(d.id, d.data()));
    });
    followersSnap.docs.forEach((d) => {
      if (d.data()?.edgeKind === 'facebook_friend') return;
      map.set(d.id, mapDocToFollowRecord(d.id, d.data()));
    });
    return Array.from(map.values());
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeIncomingFollowRequests(
  targetUid: string,
  onData: (requests: DiscoverFollowRecord[]) => void
): () => void {
  if (!targetUid) return () => {};
  const path = 'discover_follows';
  const q = query(
    collection(db, 'discover_follows'),
    where('targetUid', '==', targetUid),
    where('status', '==', 'pending')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .filter((d) => d.data()?.edgeKind !== 'facebook_friend')
        .map((d) => mapDocToFollowRecord(d.id, d.data()))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (error) => {
      if (isOfflineFirestoreError(error)) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.error(e);
      }
    }
  );
}

export async function fetchFollowEdge(
  followerUid: string,
  targetUid: string
): Promise<DiscoverFollowRecord | null> {
  if (!followerUid || !targetUid || followerUid === targetUid) return null;
  const edgeId = buildDiscoverFollowId(followerUid, targetUid);
  const path = `discover_follows/${edgeId}`;
  try {
    const snap = await getDoc(doc(db, 'discover_follows', edgeId));
    if (!snap.exists()) return null;
    return mapDocToFollowRecord(snap.id, snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchProfileFollowConnections(
  targetUid: string,
  direction: 'followers' | 'following'
): Promise<DiscoverFollowRecord[]> {
  if (!targetUid) return [];
  const path = 'discover_follows';
  try {
    const field = direction === 'followers' ? 'targetUid' : 'followerUid';
    const q = query(
      collection(db, 'discover_follows'),
      where(field, '==', targetUid),
      where('status', '==', 'accepted'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .filter((d) => d.data()?.edgeKind !== 'facebook_friend')
      .map((d) => mapDocToFollowRecord(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function followUser(params: {
  currentUser: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
  };
  targetProfile: DiscoverProfile;
}): Promise<DiscoverFollowRecord> {
  const { currentUser, targetProfile } = params;
  if (!currentUser.uid || !targetProfile.uid || currentUser.uid === targetProfile.uid) {
    throw new Error('You cannot follow your own account.');
  }
  const activeAuth = auth.currentUser;
  if (!activeAuth) {
    throw new Error('Please sign in to follow creators.');
  }
  if (!activeAuth.emailVerified && !activeAuth.phoneNumber) {
    throw new Error('Please verify your email address before following people in Discover.');
  }

  await validateDiscoverActionOnBackend({
    action: 'follow',
    targetUid: targetProfile.uid,
  });

  const edgeId = buildDiscoverFollowId(currentUser.uid, targetProfile.uid);
  const path = `discover_follows/${edgeId}`;
  const status = targetProfile.accountPrivacy === 'private' ? 'pending' : 'accepted';

  try {
    const existing = await getDoc(doc(db, 'discover_follows', edgeId));
    if (existing.exists()) {
      return mapDocToFollowRecord(existing.id, existing.data());
    }

    const safeFollowerUsername = (currentUser.username || '@user').trim().slice(0, 40);
    const safeTargetUsername = (targetProfile.username || '@user').trim().slice(0, 40);

    const edgePayload: Record<string, unknown> = {
      id: edgeId,
      followerUid: currentUser.uid,
      targetUid: targetProfile.uid,
      followerName: (currentUser.name || 'Chat User').trim().slice(0, 60),
      followerUsername: safeFollowerUsername,
      followerAvatarColor: (currentUser.avatarColor || '#00A884').slice(0, 20),
      targetName: (targetProfile.fullName || 'Chat User').trim().slice(0, 60),
      targetUsername: safeTargetUsername,
      targetAvatarColor: (targetProfile.avatarColor || '#00A884').slice(0, 20),
      status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (currentUser.avatar && currentUser.avatar.length <= 65536) {
      edgePayload.followerAvatarUrl = currentUser.avatar;
    }
    if (targetProfile.avatarUrl && targetProfile.avatarUrl.length <= 65536) {
      edgePayload.targetAvatarUrl = targetProfile.avatarUrl;
    }

    await setDoc(doc(db, 'discover_follows', edgeId), edgePayload);

    if (status === 'accepted') {
      const targetRef = doc(db, 'discover_profiles', targetProfile.uid);
      const followerRef = doc(db, 'discover_profiles', currentUser.uid);
      await Promise.all([
        getDoc(targetRef)
          .then((tSnap) => {
            if (!tSnap.exists()) return;
            const prev = Math.max(0, Number(tSnap.data().followersCount) || 0);
            return updateDoc(targetRef, {
              followersCount: prev + 1,
              updatedAt: serverTimestamp(),
            });
          })
          .catch(() => {}),
        getDoc(followerRef)
          .then((fSnap) => {
            if (!fSnap.exists()) return;
            const prev = Math.max(0, Number(fSnap.data().followingCount) || 0);
            return updateDoc(followerRef, {
              followingCount: prev + 1,
              updatedAt: serverTimestamp(),
            });
          })
          .catch(() => {}),
      ]);
    }

    void createDiscoverNotification({
      recipientUid: targetProfile.uid,
      actorUid: currentUser.uid,
      actorName: currentUser.name,
      actorUsername: safeFollowerUsername,
      actorAvatarUrl: currentUser.avatar,
      actorAvatarColor: currentUser.avatarColor,
      type: status === 'pending' ? 'follow_request' : 'follow',
      targetId: currentUser.uid,
      targetKind: 'profile',
      previewText: status === 'pending' ? 'Requested to follow you' : 'Started following you',
    });

    void emitClientGlobalNotificationEvent({
      targetUid: targetProfile.uid,
      category: 'messages',
      eventType: status === 'pending' ? 'friend_request' : 'new_follower',
      title:
        status === 'pending'
          ? `${currentUser.name || 'Someone'} sent a connection request`
          : `${currentUser.name || 'Someone'} started following you`,
      message:
        status === 'pending'
          ? `${currentUser.name} (${safeFollowerUsername}) requested to connect with you on NEXUS CHAT PRO.`
          : `${currentUser.name} (${safeFollowerUsername}) is now following your Discover profile.`,
      priority: 'normal',
      destination: { kind: 'discover_requests', targetId: currentUser.uid },
      dedupeKey: `follow_${currentUser.uid}_${targetProfile.uid}_${status}`,
    });

    return mapDocToFollowRecord(edgeId, { ...edgePayload, createdAtMs: Date.now() });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function unfollowOrCancelFollow(
  followerUid: string,
  targetUid: string
): Promise<'accepted' | 'pending' | null> {
  if (!followerUid || !targetUid || followerUid === targetUid) return null;
  const edgeId = buildDiscoverFollowId(followerUid, targetUid);
  const path = `discover_follows/${edgeId}`;
  try {
    const edgeRef = doc(db, 'discover_follows', edgeId);
    const snap = await getDoc(edgeRef);
    if (!snap.exists()) return null;
    const prevStatus = snap.data().status === 'pending' ? 'pending' : 'accepted';
    await deleteDoc(edgeRef);

    if (prevStatus === 'accepted') {
      const targetRef = doc(db, 'discover_profiles', targetUid);
      const followerRef = doc(db, 'discover_profiles', followerUid);
      await Promise.all([
        getDoc(targetRef)
          .then((tSnap) => {
            if (!tSnap.exists()) return;
            const prev = Math.max(0, Number(tSnap.data().followersCount) || 0);
            return updateDoc(targetRef, {
              followersCount: Math.max(0, prev - 1),
              updatedAt: serverTimestamp(),
            });
          })
          .catch(() => {}),
        getDoc(followerRef)
          .then((fSnap) => {
            if (!fSnap.exists()) return;
            const prev = Math.max(0, Number(fSnap.data().followingCount) || 0);
            return updateDoc(followerRef, {
              followingCount: Math.max(0, prev - 1),
              updatedAt: serverTimestamp(),
            });
          })
          .catch(() => {}),
      ]);
    }

    return prevStatus;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function approveFollowRequest(followerUid: string, targetUid: string): Promise<void> {
  const edgeId = buildDiscoverFollowId(followerUid, targetUid);
  const path = `discover_follows/${edgeId}`;
  try {
    const edgeRef = doc(db, 'discover_follows', edgeId);
    const snap = await getDoc(edgeRef);
    if (!snap.exists()) return;
    if (snap.data().status === 'accepted') return;

    const edgeData = snap.data();
    await updateDoc(edgeRef, {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });

    const targetRef = doc(db, 'discover_profiles', targetUid);
    const followerRef = doc(db, 'discover_profiles', followerUid);
    await Promise.all([
      getDoc(targetRef)
        .then((tSnap) => {
          if (!tSnap.exists()) return;
          const prev = Math.max(0, Number(tSnap.data().followersCount) || 0);
          return updateDoc(targetRef, {
            followersCount: prev + 1,
            updatedAt: serverTimestamp(),
          });
        })
        .catch(() => {}),
      getDoc(followerRef)
        .then((fSnap) => {
          if (!fSnap.exists()) return;
          const prev = Math.max(0, Number(fSnap.data().followingCount) || 0);
          return updateDoc(followerRef, {
            followingCount: prev + 1,
            updatedAt: serverTimestamp(),
          });
        })
        .catch(() => {}),
    ]);

    void createDiscoverNotification({
      recipientUid: followerUid,
      actorUid: targetUid,
      actorName: String(edgeData.targetName || 'Creator'),
      actorUsername: String(edgeData.targetUsername || '@user'),
      actorAvatarUrl:
        typeof edgeData.targetAvatarUrl === 'string' ? edgeData.targetAvatarUrl : undefined,
      actorAvatarColor: String(edgeData.targetAvatarColor || '#00A884'),
      type: 'follow_accepted',
      targetId: targetUid,
      targetKind: 'profile',
      previewText: 'Accepted your follow request',
    });

    void emitClientGlobalNotificationEvent({
      targetUid: followerUid,
      category: 'messages',
      eventType: 'friend_accepted',
      title: `${String(edgeData.targetName || 'Creator')} accepted your request`,
      message: `${String(edgeData.targetName || 'Creator')} accepted your follow/connection request.`,
      priority: 'normal',
      destination: { kind: 'discover_requests', targetId: targetUid },
      dedupeKey: `follow_acc_${followerUid}_${targetUid}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function declineFollowRequest(followerUid: string, targetUid: string): Promise<void> {
  const edgeId = buildDiscoverFollowId(followerUid, targetUid);
  const path = `discover_follows/${edgeId}`;
  try {
    await deleteDoc(doc(db, 'discover_follows', edgeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ===== TRENDING POSTS, LIKES, COMMENTS & PAGINATION =====
export async function createDiscoverPost(params: {
  author: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  caption: string;
  mediaFile?: File | null;
  communityId?: string;
  communityName?: string;
  visibility?: 'public' | 'followers';
  spotifyTrack?: SpotifyTrackAttachment | null;
  tags?: string[];
  maxVideoPostSizeMb?: number;
  onProgress?: (pct: number) => void;
  onDetailedProgress?: (progress: ResumableUploadProgress) => void;
  onTaskCreated?: (controller: ResumableUploadController) => void;
}): Promise<DiscoverPost> {
  const cleanCaption = params.caption.trim().slice(0, 1500);
  if (!cleanCaption && !params.mediaFile && !params.spotifyTrack) {
    throw new Error('Add a caption, photo, video, or Spotify track to publish.');
  }

  await validateDiscoverActionOnBackend({ action: 'post' });

  const nowMs = Date.now();
  // Reversed timestamp prefix yields natural newest-first order with __name__ without composite indexes
  const revTs = String(Math.max(0, 9999999999999 - nowMs)).padStart(13, '0');
  const postId = `dp_${revTs}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `discover_posts/${postId}`;

  let mediaUrl: string | undefined;
  let mediaType: 'text' | 'image' | 'video' = 'text';
  if (params.mediaFile) {
    const isVideo =
      params.mediaFile.type.startsWith('video/') ||
      /\.(mp4|m4v|webm|mov|mkv|ogv|ogg|3gp|3g2|avi|mpeg|mpg)$/i.test(params.mediaFile.name || '');
    mediaUrl = await uploadDiscoverMedia(
      params.author.uid,
      postId,
      params.mediaFile,
      'post',
      params.onProgress,
      {
        maxVideoPostSizeMb: params.maxVideoPostSizeMb,
        onProgress: params.onProgress,
        onDetailedProgress: params.onDetailedProgress,
        onTaskCreated: params.onTaskCreated,
      }
    );
    mediaType = isVideo ? 'video' : 'image';
  }

  const extractedTags = extractHashtags(cleanCaption);
  const tags = Array.from(
    new Set([
      ...(params.tags || []).map((t) => t.trim().toLowerCase().slice(0, 32)).filter(Boolean),
      ...extractedTags,
    ])
  ).slice(0, 15);

  const { taggedUids, taggedUsernames } = await resolveMentionedUsers(cleanCaption);

  const rawHandle = params.author.username.trim() || '@user';
  const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const visibility = params.visibility === 'followers' ? 'followers' : 'public';
  const trendingScore = computeDiscoverTrendingScore(0, 0, 0, nowMs, nowMs);

  const postDoc: Record<string, unknown> = {
    id: postId,
    authorUid: params.author.uid,
    authorName: (params.author.name || 'Chat User').trim().slice(0, 60),
    authorUsername: authorUsername.slice(0, 40),
    authorAvatarColor: (params.author.avatarColor || '#00A884').slice(0, 20),
    authorVerified: Boolean(params.author.verified),
    caption: cleanCaption,
    mediaType,
    tags,
    taggedUids,
    taggedUsernames,
    featured: false,
    commentsDisabled: false,
    visibility,
    status: 'published',
    likesCount: 0,
    commentsCount: 0,
    sharesCount: 0,
    repostsCount: 0,
    savesCount: 0,
    viewsCount: 0,
    trendingScore,
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.author.avatar && params.author.avatar.length <= 65536) {
    postDoc.authorAvatarUrl = params.author.avatar;
  }
  if (mediaUrl && mediaUrl.length <= 350000) {
    postDoc.mediaUrl = mediaUrl;
  }
  if (params.communityId) {
    postDoc.communityId = params.communityId.slice(0, 64);
  }
  if (params.communityName) {
    postDoc.communityName = params.communityName.slice(0, 80);
  }
  if (params.spotifyTrack && params.spotifyTrack.trackId) {
    postDoc.spotifyTrack = params.spotifyTrack;
  }

  try {
    await setDoc(doc(db, 'discover_posts', postId), postDoc);
    const authorProfileRef = doc(db, 'discover_profiles', params.author.uid);
    getDoc(authorProfileRef)
      .then((snap) => {
        if (!snap.exists()) return;
        const prev = Math.max(0, Number(snap.data().postsCount) || 0);
        return updateDoc(authorProfileRef, {
          postsCount: prev + 1,
          updatedAt: serverTimestamp(),
        });
      })
      .catch(() => {});

    for (const targetUid of taggedUids) {
      if (targetUid !== params.author.uid) {
        void createDiscoverNotification({
          recipientUid: targetUid,
          actorUid: params.author.uid,
          actorName: params.author.name,
          actorUsername: authorUsername,
          actorAvatarUrl: params.author.avatar,
          actorAvatarColor: params.author.avatarColor,
          type: 'mention',
          targetId: postId,
          targetKind: 'post',
          previewText: cleanCaption || 'Mentioned you in a post',
        });
      }
    }

    return mapDocToDiscoverPost(postId, postDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

async function fetchLikedPostIdsForUser(uid: string): Promise<Set<string>> {
  if (!uid) return new Set();
  const cached = likedPostIdsCache.get(uid);
  if (cached) return cached;

  return coalesceRequest(`discover_likes:${uid}`, async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'discover_post_likes'), where('uid', '==', uid), limit(250))
      );
      const liked = new Set<string>();
      snap.docs.forEach((d) => {
        const pid = d.data().postId;
        if (typeof pid === 'string' && pid) liked.add(pid);
      });
      likedPostIdsCache.set(uid, liked);
      return liked;
    } catch {
      return new Set<string>();
    }
  });
}

const savedPostIdsCache = new Map<string, { ts: number; ids: Set<string> }>();

export async function fetchSavedPostIdsForUser(uid: string): Promise<Set<string>> {
  if (!uid) return new Set();
  const existing = savedPostIdsCache.get(uid);
  if (existing && Date.now() - existing.ts < 60_000) return existing.ids;

  return coalesceRequest(`discover_post_saves:${uid}`, async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'discover_post_saves'), where('uid', '==', uid), limit(250))
      );
      const saved = new Set<string>();
      snap.docs.forEach((d) => {
        const pid = d.data().postId;
        if (typeof pid === 'string' && pid) saved.add(pid);
      });
      savedPostIdsCache.set(uid, { ts: Date.now(), ids: saved });
      return saved;
    } catch {
      return new Set<string>();
    }
  });
}

export async function fetchDiscoverPostsPage(params: {
  currentUid: string;
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  myAcceptedFollowingUids: Set<string>;
  privateAuthorUids?: Set<string>;
  suspendedAuthorUids?: Set<string>;
  sortMode: 'recommended' | 'trending' | 'latest';
  userPrefs?: DiscoverUserPrefs | null;
  hashtagFilter?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): Promise<{
  posts: DiscoverPost[];
  nextCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const path = 'discover_posts';
  const size = Math.min(36, Math.max(6, params.pageSize || 12));
  try {
    const q = params.cursor
      ? query(
          collection(db, 'discover_posts'),
          where('status', '==', 'published'),
          where('visibility', '==', 'public'),
          startAfter(params.cursor),
          limit(size)
        )
      : query(
          collection(db, 'discover_posts'),
          where('status', '==', 'published'),
          where('visibility', '==', 'public'),
          limit(size)
        );

    const [snap, likedSet, repostedSet, savedSet] = await Promise.all([
      getDocs(q),
      fetchLikedPostIdsForUser(params.currentUid),
      fetchRepostedPostIdsForUser(params.currentUid),
      fetchSavedPostIdsForUser(params.currentUid),
    ]);

    const hiddenSet = new Set(params.userPrefs?.hiddenPostIds || []);
    const mutedSet = new Set(params.userPrefs?.mutedUids || []);
    const notInterestedAuthors = new Set(params.userPrefs?.notInterestedAuthorUids || []);
    const notInterestedTags = new Set(
      (params.userPrefs?.notInterestedTags || []).map((t) => t.toLowerCase())
    );
    const normalizedTag = (params.hashtagFilter || '').trim().toLowerCase();

    let posts = snap.docs
      .map((d) => mapDocToDiscoverPost(d.id, d.data(), likedSet, repostedSet, savedSet))
      .filter((p) => {
        if (params.blockedUids.has(p.authorUid) || params.blockedByPeerUids.has(p.authorUid)) {
          return false;
        }
        if (params.suspendedAuthorUids?.has(p.authorUid)) return false;
        if (hiddenSet.has(p.id) || mutedSet.has(p.authorUid)) return false;
        if (
          params.privateAuthorUids?.has(p.authorUid) &&
          p.authorUid !== params.currentUid &&
          !params.myAcceptedFollowingUids.has(p.authorUid)
        ) {
          return false;
        }
        if (normalizedTag) {
          const matchesTag =
            (p.tags || []).some((t) => t.toLowerCase() === normalizedTag) ||
            p.caption.toLowerCase().includes(normalizedTag);
          if (!matchesTag) return false;
        }
        return true;
      });

    if (params.sortMode === 'trending') {
      posts = posts.sort((a, b) => {
        const scoreDiff =
          computeDiscoverTrendingScore(b.likesCount, b.commentsCount, b.sharesCount, b.createdAtMs) -
          computeDiscoverTrendingScore(a.likesCount, a.commentsCount, a.sharesCount, a.createdAtMs);
        if (Math.abs(scoreDiff) > 0.001) return scoreDiff;
        return b.createdAtMs - a.createdAtMs;
      });
    } else if (params.sortMode === 'recommended') {
      const scoreForYou = (p: DiscoverPost): number => {
        let score = computeDiscoverTrendingScore(
          p.likesCount + (p.savesCount || 0) * 1.5,
          p.commentsCount,
          p.sharesCount,
          p.createdAtMs
        );
        if (params.myAcceptedFollowingUids.has(p.authorUid)) score *= 1.45;
        if (p.featured) score *= 1.35;
        if (p.mediaType === 'image') score *= 1.2;
        if (notInterestedAuthors.has(p.authorUid)) score *= 0.2;
        if ((p.tags || []).some((t) => notInterestedTags.has(t.toLowerCase()))) score *= 0.35;
        return score;
      };
      posts = posts.sort((a, b) => {
        const diff = scoreForYou(b) - scoreForYou(a);
        if (Math.abs(diff) > 0.001) return diff;
        return b.createdAtMs - a.createdAtMs;
      });
    } else {
      posts = posts.sort((a, b) => b.createdAtMs - a.createdAtMs);
    }

    const nextCursor = snap.docs.length === size ? snap.docs[snap.docs.length - 1] : null;
    return {
      posts,
      nextCursor,
      hasMore: snap.docs.length === size,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserDiscoverPosts(params: {
  targetUid: string;
  currentUid: string;
  isApprovedFollower: boolean;
  isPrivateAccount: boolean;
  pageSize?: number;
}): Promise<DiscoverPost[]> {
  if (!params.targetUid) return [];
  const isOwner = params.targetUid === params.currentUid;
  if (params.isPrivateAccount && !isOwner && !params.isApprovedFollower) {
    return [];
  }
  const path = 'discover_posts';
  const size = Math.min(30, Math.max(5, params.pageSize || 15));
  try {
    const q = isOwner
      ? query(
          collection(db, 'discover_posts'),
          where('authorUid', '==', params.targetUid),
          where('status', '==', 'published'),
          limit(size)
        )
      : query(
          collection(db, 'discover_posts'),
          where('authorUid', '==', params.targetUid),
          where('status', '==', 'published'),
          where('visibility', '==', 'public'),
          limit(size)
        );
    const [snap, likedSet, repostedSet, savedSet] = await Promise.all([
      getDocs(q),
      fetchLikedPostIdsForUser(params.currentUid),
      fetchRepostedPostIdsForUser(params.currentUid),
      fetchSavedPostIdsForUser(params.currentUid),
    ]);
    return snap.docs
      .map((d) => mapDocToDiscoverPost(d.id, d.data(), likedSet, repostedSet, savedSet))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchDiscoverPostById(
  postId: string,
  currentUid: string
): Promise<DiscoverPost | null> {
  if (!postId) return null;
  try {
    const [snap, likedSet, repostedSet, savedSet] = await Promise.all([
      getDoc(doc(db, 'discover_posts', postId)),
      fetchLikedPostIdsForUser(currentUid),
      fetchRepostedPostIdsForUser(currentUid),
      fetchSavedPostIdsForUser(currentUid),
    ]);
    if (!snap.exists()) return null;
    return mapDocToDiscoverPost(snap.id, snap.data(), likedSet, repostedSet, savedSet);
  } catch {
    return null;
  }
}

export async function fetchSavedDiscoverPosts(uid: string): Promise<DiscoverPost[]> {
  if (!uid) return [];
  try {
    const [savedSnap, likedSet, repostedSet] = await Promise.all([
      getDocs(query(collection(db, 'discover_post_saves'), where('uid', '==', uid), limit(60))),
      fetchLikedPostIdsForUser(uid),
      fetchRepostedPostIdsForUser(uid),
    ]);
    const postIds = savedSnap.docs
      .map((d) => String(d.data().postId || ''))
      .filter(Boolean)
      .slice(0, 40);
    if (postIds.length === 0) return [];
    const savedSet = new Set(postIds);
    const docs = await Promise.all(
      postIds.map((pid) => getDoc(doc(db, 'discover_posts', pid)).catch(() => null))
    );
    return docs
      .filter((s): s is NonNullable<typeof s> => Boolean(s && s.exists()))
      .map((s) => mapDocToDiscoverPost(s.id, s.data() as Record<string, unknown>, likedSet, repostedSet, savedSet))
      .filter((p) => p.status === 'published')
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function toggleSaveDiscoverPost(
  postId: string,
  uid: string
): Promise<{ isSaved: boolean; savesCount: number }> {
  if (!postId || !uid) throw new Error('Invalid post or user.');
  const saveId = buildDiscoverPostSaveId(postId, uid);
  const path = `discover_post_saves/${saveId}`;
  try {
    const result = await runTransaction(db, async (tx) => {
      const saveRef = doc(db, 'discover_post_saves', saveId);
      const postRef = doc(db, 'discover_posts', postId);
      const [saveSnap, postSnap] = await Promise.all([tx.get(saveRef), tx.get(postRef)]);
      if (!postSnap.exists()) throw new Error('Post no longer exists.');
      const prevSaves = Math.max(0, Number(postSnap.data().savesCount) || 0);
      if (saveSnap.exists()) {
        const nextSaves = Math.max(0, prevSaves - 1);
        tx.delete(saveRef);
        tx.update(postRef, { savesCount: nextSaves, updatedAt: serverTimestamp() });
        return { isSaved: false, savesCount: nextSaves };
      }
      const nextSaves = prevSaves + 1;
      tx.set(saveRef, {
        id: saveId,
        postId,
        uid,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp(),
      });
      tx.update(postRef, { savesCount: nextSaves, updatedAt: serverTimestamp() });
      return { isSaved: true, savesCount: nextSaves };
    });

    const cached = savedPostIdsCache.get(uid);
    if (cached) {
      const nextIds = new Set(cached.ids);
      if (result.isSaved) nextIds.add(postId);
      else nextIds.delete(postId);
      savedPostIdsCache.set(uid, { ts: Date.now(), ids: nextIds });
    }
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const recordedPostViewKeys = new Set<string>();

export async function recordUniquePostView(postId: string, uid: string): Promise<number | null> {
  if (!postId || !uid) return null;
  const viewId = buildDiscoverPostViewId(postId, uid);
  if (recordedPostViewKeys.has(viewId)) return null;
  recordedPostViewKeys.add(viewId);

  try {
    return await runTransaction(db, async (tx) => {
      const viewRef = doc(db, 'discover_post_views', viewId);
      const postRef = doc(db, 'discover_posts', postId);
      const [viewSnap, postSnap] = await Promise.all([tx.get(viewRef), tx.get(postRef)]);
      if (!postSnap.exists()) return null;
      const prevViews = Math.max(0, Number(postSnap.data().viewsCount) || 0);
      if (viewSnap.exists()) return prevViews;
      const nextViews = prevViews + 1;
      tx.set(viewRef, {
        id: viewId,
        targetId: postId,
        uid,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp(),
      });
      tx.update(postRef, { viewsCount: nextViews, updatedAt: serverTimestamp() });
      return nextViews;
    });
  } catch {
    return null;
  }
}

export async function updateOwnDiscoverPost(params: {
  postId: string;
  caption?: string;
  visibility?: 'public' | 'followers';
  commentsDisabled?: boolean;
}): Promise<{
  caption?: string;
  tags?: string[];
  taggedUids?: string[];
  taggedUsernames?: string[];
  visibility?: 'public' | 'followers';
  commentsDisabled?: boolean;
  editedAtMs: number;
}> {
  const path = `discover_posts/${params.postId}`;
  const editedAtMs = Date.now();
  const patch: Record<string, unknown> = {
    editedAtMs,
    updatedAt: serverTimestamp(),
  };
  const out: {
    caption?: string;
    tags?: string[];
    taggedUids?: string[];
    taggedUsernames?: string[];
    visibility?: 'public' | 'followers';
    commentsDisabled?: boolean;
    editedAtMs: number;
  } = { editedAtMs };

  if (typeof params.caption === 'string') {
    const cleanCaption = params.caption.trim().slice(0, 1500);
    const tags = extractHashtags(cleanCaption);
    const { taggedUids, taggedUsernames } = await resolveMentionedUsers(cleanCaption);
    patch.caption = cleanCaption;
    patch.tags = tags;
    patch.taggedUids = taggedUids;
    patch.taggedUsernames = taggedUsernames;
    out.caption = cleanCaption;
    out.tags = tags;
    out.taggedUids = taggedUids;
    out.taggedUsernames = taggedUsernames;
  }
  if (params.visibility === 'public' || params.visibility === 'followers') {
    patch.visibility = params.visibility;
    out.visibility = params.visibility;
  }
  if (typeof params.commentsDisabled === 'boolean') {
    patch.commentsDisabled = params.commentsDisabled;
    out.commentsDisabled = params.commentsDisabled;
  }

  try {
    await updateDoc(doc(db, 'discover_posts', params.postId), patch);
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleLikeDiscoverPost(
  postId: string,
  uid: string
): Promise<{ isLiked: boolean; likesCount: number }> {
  if (!postId || !uid) throw new Error('Invalid post or user.');
  const likeId = buildDiscoverLikeId(postId, uid);
  const path = `discover_post_likes/${likeId}`;
  try {
    const result = await runTransaction(db, async (tx) => {
      const likeRef = doc(db, 'discover_post_likes', likeId);
      const postRef = doc(db, 'discover_posts', postId);
      const [likeSnap, postSnap] = await Promise.all([tx.get(likeRef), tx.get(postRef)]);
      if (!postSnap.exists()) {
        throw new Error('Post no longer exists.');
      }
      const pData = postSnap.data();
      const prevLikes = Math.max(0, Number(pData.likesCount) || 0);
      const commentsCount = Math.max(0, Number(pData.commentsCount) || 0);
      const sharesCount = Math.max(0, Number(pData.sharesCount) || 0);
      const createdAtMs = typeof pData.createdAtMs === 'number' ? pData.createdAtMs : Date.now();

      if (likeSnap.exists()) {
        const nextLikes = Math.max(0, prevLikes - 1);
        tx.delete(likeRef);
        tx.update(postRef, {
          likesCount: nextLikes,
          trendingScore: computeDiscoverTrendingScore(
            nextLikes,
            commentsCount,
            sharesCount,
            createdAtMs
          ),
          updatedAt: serverTimestamp(),
        });
        return { isLiked: false, likesCount: nextLikes };
      } else {
        const nextLikes = prevLikes + 1;
        tx.set(likeRef, {
          id: likeId,
          postId,
          uid,
          createdAt: serverTimestamp(),
        });
        tx.update(postRef, {
          likesCount: nextLikes,
          trendingScore: computeDiscoverTrendingScore(
            nextLikes,
            commentsCount,
            sharesCount,
            createdAtMs
          ),
          updatedAt: serverTimestamp(),
        });
        return { isLiked: true, likesCount: nextLikes };
      }
    });
    const cachedLikes = likedPostIdsCache.get(uid);
    if (cachedLikes) {
      const nextSet = new Set(cachedLikes);
      if (result.isLiked) nextSet.add(postId);
      else nextSet.delete(postId);
      likedPostIdsCache.set(uid, nextSet);
    }
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchPostComments(
  postId: string,
  pageSize = 60,
  currentUid?: string
): Promise<DiscoverComment[]> {
  if (!postId) return [];
  const path = `discover_posts/${postId}/comments`;
  try {
    const [snap, likedCommentsSnap] = await Promise.all([
      getDocs(query(collection(db, 'discover_posts', postId, 'comments'), limit(pageSize))),
      currentUid
        ? getDocs(
            query(
              collection(db, 'discover_post_comment_likes'),
              where('uid', '==', currentUid),
              limit(200)
            )
          ).catch(() => null)
        : Promise.resolve(null),
    ]);
    const likedCommentIds = new Set<string>();
    likedCommentsSnap?.docs.forEach((d) => {
      const cid = d.data().commentId;
      if (typeof cid === 'string' && cid) likedCommentIds.add(cid);
    });

    return snap.docs
      .map((d) => {
        const c = d.data();
        const id = String(c.id || d.id);
        const createdAtMs = typeof c.createdAtMs === 'number' ? c.createdAtMs : toMillis(c.createdAt);
        const rawHandle = String(c.authorUsername || '@user');
        return {
          id,
          postId: String(c.postId || postId),
          authorUid: String(c.authorUid || ''),
          authorName: String(c.authorName || 'Chat User'),
          authorUsername: rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`,
          authorAvatarUrl:
            typeof c.authorAvatarUrl === 'string' && c.authorAvatarUrl
              ? c.authorAvatarUrl
              : undefined,
          authorAvatarColor: String(c.authorAvatarColor || '#00A884'),
          authorVerified: Boolean(c.authorVerified),
          parentCommentId:
            typeof c.parentCommentId === 'string' && c.parentCommentId ? c.parentCommentId : undefined,
          replyToAuthorName:
            typeof c.replyToAuthorName === 'string' && c.replyToAuthorName
              ? c.replyToAuthorName
              : undefined,
          text: String(c.text || ''),
          likesCount: Math.max(0, Number(c.likesCount) || 0),
          isLiked: likedCommentIds.has(id),
          editedAtMs: typeof c.editedAtMs === 'number' ? c.editedAtMs : undefined,
          createdAtMs,
          createdAtText: formatRelativeTime(createdAtMs),
        } as DiscoverComment;
      })
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addDiscoverComment(params: {
  postId: string;
  author: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  text: string;
  parentCommentId?: string;
  replyToAuthorUid?: string;
  replyToAuthorName?: string;
}): Promise<DiscoverComment> {
  const cleanText = params.text.trim().slice(0, 500);
  if (!cleanText) throw new Error('Comment cannot be empty.');
  await validateDiscoverActionOnBackend({ action: 'comment', postId: params.postId });

  const nowMs = Date.now();
  const commentId = `dc_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `discover_posts/${params.postId}/comments/${commentId}`;
  const rawHandle = params.author.username.trim() || '@user';
  const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;

  const commentDoc: Record<string, unknown> = {
    id: commentId,
    postId: params.postId,
    authorUid: params.author.uid,
    authorName: (params.author.name || 'Chat User').trim().slice(0, 60),
    authorUsername: authorUsername.slice(0, 40),
    authorAvatarColor: (params.author.avatarColor || '#00A884').slice(0, 20),
    authorVerified: Boolean(params.author.verified),
    text: cleanText,
    likesCount: 0,
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  };
  if (params.author.avatar && params.author.avatar.length <= 65536) {
    commentDoc.authorAvatarUrl = params.author.avatar;
  }
  if (params.parentCommentId) {
    commentDoc.parentCommentId = params.parentCommentId.slice(0, 80);
  }
  if (params.replyToAuthorName) {
    commentDoc.replyToAuthorName = params.replyToAuthorName.slice(0, 60);
  }

  try {
    let postAuthorUid = '';
    await runTransaction(db, async (tx) => {
      const postRef = doc(db, 'discover_posts', params.postId);
      const postSnap = await tx.get(postRef);
      if (!postSnap.exists()) throw new Error('Post no longer exists.');
      const pData = postSnap.data();
      if (Boolean(pData.commentsDisabled)) {
        throw new Error('Comments are disabled for this post.');
      }
      postAuthorUid = String(pData.authorUid || '');
      const nextComments = Math.max(0, Number(pData.commentsCount) || 0) + 1;
      const likesCount = Math.max(0, Number(pData.likesCount) || 0);
      const sharesCount = Math.max(0, Number(pData.sharesCount) || 0);
      const createdAtMs = typeof pData.createdAtMs === 'number' ? pData.createdAtMs : nowMs;
      tx.set(doc(db, 'discover_posts', params.postId, 'comments', commentId), commentDoc);
      tx.update(postRef, {
        commentsCount: nextComments,
        trendingScore: computeDiscoverTrendingScore(
          likesCount,
          nextComments,
          sharesCount,
          createdAtMs
        ),
        updatedAt: serverTimestamp(),
      });
    });

    const recipientUid =
      params.parentCommentId && params.replyToAuthorUid ? params.replyToAuthorUid : postAuthorUid;
    if (recipientUid && recipientUid !== params.author.uid) {
      void createDiscoverNotification({
        recipientUid,
        actorUid: params.author.uid,
        actorName: params.author.name,
        actorUsername: authorUsername,
        actorAvatarUrl: params.author.avatar,
        actorAvatarColor: params.author.avatarColor,
        type: params.parentCommentId ? 'reply' : 'comment',
        targetId: params.postId,
        targetKind: 'post',
        previewText: cleanText,
      });
    }

    // Resolve @username mentions in comment text and send mention notifications
    void resolveMentionedUsers(cleanText)
      .then(({ taggedUids }) => {
        for (const targetUid of taggedUids) {
          if (targetUid !== params.author.uid && targetUid !== recipientUid) {
            void createDiscoverNotification({
              recipientUid: targetUid,
              actorUid: params.author.uid,
              actorName: params.author.name,
              actorUsername: authorUsername,
              actorAvatarUrl: params.author.avatar,
              actorAvatarColor: params.author.avatarColor,
              type: 'mention',
              targetId: params.postId,
              targetKind: 'post',
              previewText: cleanText,
            });
          }
        }
      })
      .catch(() => {});

    return {
      id: commentId,
      postId: params.postId,
      authorUid: params.author.uid,
      authorName: String(commentDoc.authorName),
      authorUsername,
      authorAvatarUrl: params.author.avatar,
      authorAvatarColor: String(commentDoc.authorAvatarColor),
      authorVerified: Boolean(params.author.verified),
      parentCommentId: params.parentCommentId,
      replyToAuthorName: params.replyToAuthorName,
      text: cleanText,
      likesCount: 0,
      isLiked: false,
      createdAtMs: nowMs,
      createdAtText: 'Just now',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleLikePostComment(
  postId: string,
  commentId: string,
  uid: string
): Promise<{ isLiked: boolean; likesCount: number }> {
  if (!postId || !commentId || !uid) throw new Error('Invalid comment reference.');
  const likeId = buildDiscoverPostCommentLikeId(commentId, uid);
  const path = `discover_post_comment_likes/${likeId}`;
  try {
    return await runTransaction(db, async (tx) => {
      const likeRef = doc(db, 'discover_post_comment_likes', likeId);
      const commentRef = doc(db, 'discover_posts', postId, 'comments', commentId);
      const [likeSnap, commentSnap] = await Promise.all([tx.get(likeRef), tx.get(commentRef)]);
      if (!commentSnap.exists()) throw new Error('Comment no longer exists.');
      const prevLikes = Math.max(0, Number(commentSnap.data().likesCount) || 0);
      if (likeSnap.exists()) {
        const nextLikes = Math.max(0, prevLikes - 1);
        tx.delete(likeRef);
        tx.update(commentRef, { likesCount: nextLikes });
        return { isLiked: false, likesCount: nextLikes };
      }
      const nextLikes = prevLikes + 1;
      tx.set(likeRef, {
        id: likeId,
        parentId: postId,
        commentId,
        uid,
        createdAt: serverTimestamp(),
      });
      tx.update(commentRef, { likesCount: nextLikes });
      return { isLiked: true, likesCount: nextLikes };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePostComment(postId: string, commentId: string): Promise<number> {
  if (!postId || !commentId) return 0;
  const path = `discover_posts/${postId}/comments/${commentId}`;
  try {
    return await runTransaction(db, async (tx) => {
      const postRef = doc(db, 'discover_posts', postId);
      const commentRef = doc(db, 'discover_posts', postId, 'comments', commentId);
      const [postSnap, commentSnap] = await Promise.all([tx.get(postRef), tx.get(commentRef)]);
      if (commentSnap.exists()) {
        tx.delete(commentRef);
      }
      if (!postSnap.exists()) return 0;
      const pData = postSnap.data();
      const nextComments = Math.max(0, (Number(pData.commentsCount) || 0) - 1);
      const likesCount = Math.max(0, Number(pData.likesCount) || 0);
      const sharesCount = Math.max(0, Number(pData.sharesCount) || 0);
      const createdAtMs = typeof pData.createdAtMs === 'number' ? pData.createdAtMs : Date.now();
      tx.update(postRef, {
        commentsCount: nextComments,
        trendingScore: computeDiscoverTrendingScore(likesCount, nextComments, sharesCount, createdAtMs),
        updatedAt: serverTimestamp(),
      });
      return nextComments;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function incrementPostShareCount(postId: string): Promise<number> {
  if (!postId) return 0;
  const path = `discover_posts/${postId}`;
  try {
    const snap = await getDoc(doc(db, 'discover_posts', postId));
    if (!snap.exists()) return 0;
    const d = snap.data();
    const nextShares = Math.max(0, Number(d.sharesCount) || 0) + 1;
    const likesCount = Math.max(0, Number(d.likesCount) || 0);
    const commentsCount = Math.max(0, Number(d.commentsCount) || 0);
    const createdAtMs = typeof d.createdAtMs === 'number' ? d.createdAtMs : Date.now();
    await updateDoc(doc(db, 'discover_posts', postId), {
      sharesCount: nextShares,
      trendingScore: computeDiscoverTrendingScore(
        likesCount,
        commentsCount,
        nextShares,
        createdAtMs
      ),
      updatedAt: serverTimestamp(),
    });
    return nextShares;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOwnDiscoverPost(postId: string, authorUid: string): Promise<void> {
  const path = `discover_posts/${postId}`;
  try {
    const postRef = doc(db, 'discover_posts', postId);
    const snap = await getDoc(postRef);
    if (snap.exists()) {
      const data = snap.data();
      const mediaUrl = String(data.mediaUrl || '');
      if (mediaUrl) {
        await deleteMediaAssetByUrl(mediaUrl).catch(() => {});
      }
      await deleteDoc(postRef);
    } else {
      await deleteDoc(postRef);
    }

    const profRef = doc(db, 'discover_profiles', authorUid);
    const profSnap = await getDoc(profRef).catch(() => null);
    if (profSnap && profSnap.exists()) {
      const prev = Math.max(0, Number(profSnap.data().postsCount) || 0);
      await updateDoc(profRef, {
        postsCount: Math.max(0, prev - 1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ===== UNIFIED SEARCH (PEOPLE, COMMUNITIES, PUBLIC POSTS) =====
export async function searchDiscoverAll(params: {
  queryText: string;
  currentUid: string;
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  myAcceptedFollowingUids: Set<string>;
  communities: Community[];
}): Promise<{
  people: DiscoverProfile[];
  communities: Community[];
  posts: DiscoverPost[];
}> {
  const needle = params.queryText.trim().toLowerCase();
  const cleanHandle = needle.replace(/^@/, '');
  if (!needle) {
    return { people: [], communities: [], posts: [] };
  }

  const [peopleSnap, postsSnap, likedSet, savedSet, exactUsernameSnap] = await Promise.all([
    getDocs(
      query(collection(db, 'discover_profiles'), where('discoverable', '==', true), limit(50))
    ).catch(() => null),
    getDocs(
      query(
        collection(db, 'discover_posts'),
        where('status', '==', 'published'),
        where('visibility', '==', 'public'),
        limit(50)
      )
    ).catch(() => null),
    fetchLikedPostIdsForUser(params.currentUid),
    fetchSavedPostIdsForUser(params.currentUid),
    cleanHandle.length >= 3
      ? getDoc(doc(db, 'username_index', cleanHandle)).catch(() => null)
      : Promise.resolve(null),
  ]);

  const peopleMap = new Map<string, DiscoverProfile>();
  if (peopleSnap) {
    peopleSnap.docs.forEach((d) => {
      const prof = mapDocToDiscoverProfile(d.id, d.data());
      if (
        prof.uid !== params.currentUid &&
        !prof.suspended &&
        !params.blockedUids.has(prof.uid) &&
        !params.blockedByPeerUids.has(prof.uid) &&
        (prof.fullName.toLowerCase().includes(needle) ||
          prof.username.toLowerCase().includes(needle) ||
          prof.usernameLower.includes(cleanHandle) ||
          prof.about.toLowerCase().includes(needle))
      ) {
        peopleMap.set(prof.uid, prof);
      }
    });
  }

  // Fallback exact handle match for newly registered users who haven't synced discover_profiles yet
  if (exactUsernameSnap && exactUsernameSnap.exists()) {
    const targetUid = String(exactUsernameSnap.data().uid || '');
    if (
      targetUid &&
      targetUid !== params.currentUid &&
      !peopleMap.has(targetUid) &&
      !params.blockedUids.has(targetUid) &&
      !params.blockedByPeerUids.has(targetUid)
    ) {
      const full = await fetchPublicUserProfileFull(targetUid).catch(() => null);
      if (full && !full.suspended && full.discoverable) {
        peopleMap.set(targetUid, full);
      }
    }
  }

  const matchingCommunities = params.communities.filter(
    (c) =>
      !c.suspended &&
      c.isPublic !== false &&
      (c.name.toLowerCase().includes(needle) ||
        c.description.toLowerCase().includes(needle) ||
        (c.category || '').toLowerCase().includes(needle))
  );

  const matchingPosts = postsSnap
    ? postsSnap.docs
        .map((d) => mapDocToDiscoverPost(d.id, d.data(), likedSet, undefined, savedSet))
        .filter((p) => {
          if (params.blockedUids.has(p.authorUid) || params.blockedByPeerUids.has(p.authorUid)) {
            return false;
          }
          return (
            p.caption.toLowerCase().includes(needle) ||
            p.authorName.toLowerCase().includes(needle) ||
            p.authorUsername.toLowerCase().includes(needle) ||
            (p.communityName || '').toLowerCase().includes(needle) ||
            (p.tags || []).some((t) => t.toLowerCase().includes(needle))
          );
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
    : [];

  return {
    people: Array.from(peopleMap.values()),
    communities: matchingCommunities,
    posts: matchingPosts,
  };
}

// ===== COMMUNITY MEMBERS HYDRATION =====
export async function fetchCommunityMemberProfiles(
  memberIds: string[]
): Promise<PublicUserRecord[]> {
  const unique = Array.from(new Set(memberIds.filter(Boolean))).slice(0, 40);
  if (unique.length === 0) return [];
  const results = await Promise.all(
    unique.map((uid) => fetchPublicUserProfile(uid).catch(() => null))
  );
  return results.filter((p): p is PublicUserRecord => Boolean(p));
}

// ===== ADMIN PANEL MODERATION HELPERS =====
export async function fetchAdminDiscoverPosts(maxCount = 80): Promise<DiscoverPost[]> {
  const path = 'discover_posts';
  try {
    const snap = await getDocs(query(collection(db, 'discover_posts'), limit(maxCount)));
    return snap.docs
      .map((d) => mapDocToDiscoverPost(d.id, d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAdminDiscoverProfiles(maxCount = 100): Promise<DiscoverProfile[]> {
  const path = 'discover_profiles';
  try {
    const snap = await getDocs(query(collection(db, 'discover_profiles'), limit(maxCount)));
    return snap.docs
      .map((d) => mapDocToDiscoverProfile(d.id, d.data()))
      .sort((a, b) => b.followersCount - a.followersCount);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function setDiscoverPostModerationStatus(
  postId: string,
  status: 'published' | 'hidden' | 'removed'
): Promise<void> {
  const path = `discover_posts/${postId}`;
  try {
    await updateDoc(doc(db, 'discover_posts', postId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setDiscoverPostFeaturedAdmin(
  postId: string,
  featured: boolean
): Promise<void> {
  const path = `discover_posts/${postId}`;
  try {
    await updateDoc(doc(db, 'discover_posts', postId), {
      featured,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDiscoverPostAdmin(postId: string): Promise<void> {
  const path = `discover_posts/${postId}`;
  try {
    await deleteDoc(doc(db, 'discover_posts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const lastDiscoverReconcileAtMap = new Map<string, number>();

export async function reconcileOwnDiscoverCounts(uid: string): Promise<void> {
  if (!uid) return;
  const now = Date.now();
  const prev = lastDiscoverReconcileAtMap.get(uid) || 0;
  if (now - prev < 10 * 60 * 1000) return;

  return coalesceRequest(`discover_reconcile:${uid}`, async () => {
    lastDiscoverReconcileAtMap.set(uid, Date.now());
    try {
      const [followersCountRes, followingCountRes, fbFollowersRes, fbFollowingRes, postsCountRes] =
        await Promise.all([
          getCountFromServer(
            query(
              collection(db, 'discover_follows'),
              where('targetUid', '==', uid),
              where('status', '==', 'accepted')
            )
          ).catch(() => null),
          getCountFromServer(
            query(
              collection(db, 'discover_follows'),
              where('followerUid', '==', uid),
              where('status', '==', 'accepted')
            )
          ).catch(() => null),
          getCountFromServer(
            query(
              collection(db, 'discover_follows'),
              where('targetUid', '==', uid),
              where('edgeKind', '==', 'facebook_friend'),
              where('status', '==', 'accepted')
            )
          ).catch(() => null),
          getCountFromServer(
            query(
              collection(db, 'discover_follows'),
              where('followerUid', '==', uid),
              where('edgeKind', '==', 'facebook_friend'),
              where('status', '==', 'accepted')
            )
          ).catch(() => null),
          getCountFromServer(
            query(
              collection(db, 'discover_posts'),
              where('authorUid', '==', uid),
              where('status', '==', 'published')
            )
          ).catch(() => null),
        ]);

      const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (followersCountRes) {
        patch.followersCount = Math.max(
          0,
          followersCountRes.data().count - (fbFollowersRes?.data().count || 0)
        );
      }
      if (followingCountRes) {
        patch.followingCount = Math.max(
          0,
          followingCountRes.data().count - (fbFollowingRes?.data().count || 0)
        );
      }
      if (postsCountRes) patch.postsCount = postsCountRes.data().count;

      if (Object.keys(patch).length > 1) {
        await updateDoc(doc(db, 'discover_profiles', uid), patch).catch(() => {});
      }
    } catch {
      // Non-fatal background reconciliation
    }
  });
}

// Re-export writeBatch to keep imports balanced when used across future extensions
export { writeBatch };
