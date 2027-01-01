import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_DISCOVER_MODULE_CONFIG,
  DEFAULT_DISCOVER_NOTIFICATION_PREFS,
  DiscoverModuleConfig,
  DiscoverNotificationPrefs,
  DiscoverNotificationRecord,
  DiscoverNotificationType,
  DiscoverUserPrefs,
} from '../types';

const DISCOVER_SEARCH_HISTORY_KEY = 'cwf_discover_search_history_v1';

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

export function formatDiscoverTimeAgo(ms: number): string {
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

// ===== SEARCH HISTORY (PERSISTED PER USER LOCALLY) =====
export function getDiscoverSearchHistory(uid: string): string[] {
  if (!uid || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${DISCOVER_SEARCH_HISTORY_KEY}:${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 12)
      : [];
  } catch {
    return [];
  }
}

export function saveDiscoverSearchQuery(uid: string, queryText: string): string[] {
  const clean = queryText.trim().slice(0, 60);
  if (!uid || !clean || typeof window === 'undefined') return getDiscoverSearchHistory(uid);
  const existing = getDiscoverSearchHistory(uid).filter(
    (item) => item.toLowerCase() !== clean.toLowerCase()
  );
  const next = [clean, ...existing].slice(0, 12);
  try {
    window.localStorage.setItem(`${DISCOVER_SEARCH_HISTORY_KEY}:${uid}`, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function clearDiscoverSearchHistory(uid: string): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${DISCOVER_SEARCH_HISTORY_KEY}:${uid}`);
  } catch {
    // ignore
  }
}

// ===== DISCOVER NOTIFICATIONS =====
export async function createDiscoverNotification(params: {
  recipientUid: string;
  actorUid: string;
  actorName: string;
  actorUsername: string;
  actorAvatarUrl?: string;
  actorAvatarColor?: string;
  type: DiscoverNotificationType;
  targetId?: string;
  targetKind?: 'post' | 'video' | 'profile' | 'community';
  previewText?: string;
}): Promise<void> {
  if (!params.recipientUid || !params.actorUid || params.recipientUid === params.actorUid) {
    return;
  }
  const nowMs = Date.now();
  const revTs = String(Math.max(0, 9999999999999 - nowMs)).padStart(13, '0');
  const id = `dn_${revTs}_${Math.random().toString(36).slice(2, 7)}`;
  const rawHandle = (params.actorUsername || '@user').trim();
  const actorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;

  const payload: Record<string, unknown> = {
    id,
    recipientUid: params.recipientUid,
    actorUid: params.actorUid,
    actorName: (params.actorName || 'Chat User').slice(0, 60),
    actorUsername: actorUsername.slice(0, 40),
    actorAvatarColor: (params.actorAvatarColor || '#00A884').slice(0, 20),
    type: params.type,
    read: false,
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  };
  if (params.actorAvatarUrl && params.actorAvatarUrl.length <= 65536) {
    payload.actorAvatarUrl = params.actorAvatarUrl;
  }
  if (params.targetId) {
    payload.targetId = params.targetId.slice(0, 128);
  }
  if (params.targetKind) {
    payload.targetKind = params.targetKind;
  }
  if (params.previewText) {
    payload.previewText = params.previewText.trim().slice(0, 160);
  }

  try {
    await setDoc(doc(db, 'discover_notifications', id), payload);
  } catch {
    // Non-fatal notification delivery
  }
}

export function subscribeToDiscoverNotifications(
  uid: string,
  callback: (items: DiscoverNotificationRecord[]) => void
): () => void {
  if (!uid) {
    callback([]);
    return () => {};
  }
  const q = query(
    collection(db, 'discover_notifications'),
    where('recipientUid', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const mapped = snap.docs
        .map((d) => {
          const data = d.data();
          const createdAtMs =
            typeof data.createdAtMs === 'number' ? data.createdAtMs : toMillis(data.createdAt);
          return {
            id: String(data.id || d.id),
            recipientUid: String(data.recipientUid || uid),
            actorUid: String(data.actorUid || ''),
            actorName: String(data.actorName || 'User'),
            actorUsername: String(data.actorUsername || '@user'),
            actorAvatarUrl:
              typeof data.actorAvatarUrl === 'string' && data.actorAvatarUrl
                ? data.actorAvatarUrl
                : undefined,
            actorAvatarColor: String(data.actorAvatarColor || '#00A884'),
            type: (data.type as DiscoverNotificationType) || 'like',
            targetId: typeof data.targetId === 'string' ? data.targetId : undefined,
            targetKind: data.targetKind as DiscoverNotificationRecord['targetKind'],
            previewText: typeof data.previewText === 'string' ? data.previewText : undefined,
            read: Boolean(data.read),
            createdAtMs,
            createdAtText: formatDiscoverTimeAgo(createdAtMs),
          } as DiscoverNotificationRecord;
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      callback(mapped);
    },
    () => callback([])
  );
}

export async function markDiscoverNotificationRead(id: string): Promise<void> {
  if (!id) return;
  try {
    await updateDoc(doc(db, 'discover_notifications', id), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `discover_notifications/${id}`);
  }
}

export async function markAllDiscoverNotificationsRead(
  items: DiscoverNotificationRecord[]
): Promise<void> {
  const unread = items.filter((item) => !item.read).slice(0, 40);
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  unread.forEach((item) => {
    batch.update(doc(db, 'discover_notifications', item.id), { read: true });
  });
  await batch.commit();
}

export async function deleteDiscoverNotification(id: string): Promise<void> {
  if (!id) return;
  try {
    await deleteDoc(doc(db, 'discover_notifications', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `discover_notifications/${id}`);
  }
}

export function filterNotificationsByPrefs(
  items: DiscoverNotificationRecord[],
  prefs: DiscoverNotificationPrefs
): DiscoverNotificationRecord[] {
  return items.filter((n) => {
    if (n.type === 'like') return prefs.likes;
    if (n.type === 'comment' || n.type === 'reply' || n.type === 'mention') {
      return prefs.commentsAndReplies;
    }
    if (n.type === 'follow' || n.type === 'follow_request' || n.type === 'follow_accepted') {
      return prefs.follows;
    }
    if (n.type === 'share') return prefs.shares;
    if (n.type === 'video_upload') return prefs.videoActivity;
    return true;
  });
}

// ===== DISCOVER MODULE ADMIN CONFIGURATION =====
function normalizeDiscoverModuleConfig(d: Record<string, unknown>): DiscoverModuleConfig {
  const cats = Array.isArray(d.videoCategories)
    ? d.videoCategories
        .map((c) => String(c || '').trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 15)
    : DEFAULT_DISCOVER_MODULE_CONFIG.videoCategories;
  return {
    discoverEnabled:
      typeof d.discoverEnabled === 'boolean'
        ? d.discoverEnabled
        : DEFAULT_DISCOVER_MODULE_CONFIG.discoverEnabled,
    videoUploadEnabled:
      typeof d.videoUploadEnabled === 'boolean'
        ? d.videoUploadEnabled
        : DEFAULT_DISCOVER_MODULE_CONFIG.videoUploadEnabled,
    musicEnabled:
      typeof d.musicEnabled === 'boolean'
        ? d.musicEnabled
        : DEFAULT_DISCOVER_MODULE_CONFIG.musicEnabled,
    spotifyEnabled:
      typeof d.spotifyEnabled === 'boolean'
        ? d.spotifyEnabled
        : DEFAULT_DISCOVER_MODULE_CONFIG.spotifyEnabled,
    allowUserCommunities:
      typeof d.allowUserCommunities === 'boolean'
        ? d.allowUserCommunities
        : DEFAULT_DISCOVER_MODULE_CONFIG.allowUserCommunities,
    maxVideoSizeMb:
      typeof d.maxVideoSizeMb === 'number' && Number.isFinite(d.maxVideoSizeMb)
        ? Math.min(300, Math.max(5, Math.round(d.maxVideoSizeMb)))
        : DEFAULT_DISCOVER_MODULE_CONFIG.maxVideoSizeMb,
    maxVideoPostSizeMb:
      typeof d.maxVideoPostSizeMb === 'number' && Number.isFinite(d.maxVideoPostSizeMb)
        ? Math.min(2000, Math.max(50, Math.round(d.maxVideoPostSizeMb)))
        : DEFAULT_DISCOVER_MODULE_CONFIG.maxVideoPostSizeMb,
    videoCategories: cats.length > 0 ? cats : DEFAULT_DISCOVER_MODULE_CONFIG.videoCategories,
    updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : toMillis(d.updatedAt),
  };
}

export function subscribeToDiscoverModuleConfig(
  callback: (cfg: DiscoverModuleConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'discover_settings'),
    (snap) => {
      if (!snap.exists()) {
        callback({ ...DEFAULT_DISCOVER_MODULE_CONFIG });
        return;
      }
      callback(normalizeDiscoverModuleConfig(snap.data()));
    },
    () => callback({ ...DEFAULT_DISCOVER_MODULE_CONFIG })
  );
}

export async function saveDiscoverModuleConfig(config: DiscoverModuleConfig): Promise<void> {
  const path = 'app_config/discover_settings';
  const payload = {
    discoverEnabled: Boolean(config.discoverEnabled),
    videoUploadEnabled: Boolean(config.videoUploadEnabled),
    musicEnabled: Boolean(config.musicEnabled),
    spotifyEnabled: Boolean(config.spotifyEnabled),
    allowUserCommunities: Boolean(config.allowUserCommunities),
    maxVideoSizeMb: Math.min(300, Math.max(5, Math.round(Number(config.maxVideoSizeMb) || 300))),
    maxVideoPostSizeMb: Math.min(
      2000,
      Math.max(50, Math.round(Number(config.maxVideoPostSizeMb) || 2000))
    ),
    videoCategories: (config.videoCategories || DEFAULT_DISCOVER_MODULE_CONFIG.videoCategories)
      .map((c) => c.trim().slice(0, 32))
      .filter(Boolean)
      .slice(0, 15),
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'app_config', 'discover_settings'), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface DiscoverAdminAnalyticsSummary {
  totalProfiles: number;
  totalPosts: number;
  totalVideos: number;
  totalFollows: number;
  totalReports: number;
}

export async function fetchDiscoverAnalyticsSummary(): Promise<DiscoverAdminAnalyticsSummary> {
  const [profilesRes, postsRes, videosRes, followsRes, reportsRes] = await Promise.all([
    getCountFromServer(collection(db, 'discover_profiles')).catch(() => null),
    getCountFromServer(collection(db, 'discover_posts')).catch(() => null),
    getCountFromServer(collection(db, 'discover_videos')).catch(() => null),
    getCountFromServer(collection(db, 'discover_follows')).catch(() => null),
    getCountFromServer(collection(db, 'reports')).catch(() => null),
  ]);
  return {
    totalProfiles: profilesRes ? profilesRes.data().count : 0,
    totalPosts: postsRes ? postsRes.data().count : 0,
    totalVideos: videosRes ? videosRes.data().count : 0,
    totalFollows: followsRes ? followsRes.data().count : 0,
    totalReports: reportsRes ? reportsRes.data().count : 0,
  };
}

export async function loadDiscoverNotificationPrefsFromProfile(
  uid: string
): Promise<DiscoverNotificationPrefs> {
  if (!uid) return { ...DEFAULT_DISCOVER_NOTIFICATION_PREFS };
  try {
    const snap = await getDoc(doc(db, 'user_music_prefs', uid));
    if (!snap.exists()) return { ...DEFAULT_DISCOVER_NOTIFICATION_PREFS };
    const np = snap.data().discoverNotificationPrefs;
    if (!np || typeof np !== 'object') return { ...DEFAULT_DISCOVER_NOTIFICATION_PREFS };
    return {
      likes: typeof np.likes === 'boolean' ? np.likes : true,
      commentsAndReplies: typeof np.commentsAndReplies === 'boolean' ? np.commentsAndReplies : true,
      follows: typeof np.follows === 'boolean' ? np.follows : true,
      shares: typeof np.shares === 'boolean' ? np.shares : true,
      videoActivity: typeof np.videoActivity === 'boolean' ? np.videoActivity : true,
    };
  } catch {
    return { ...DEFAULT_DISCOVER_NOTIFICATION_PREFS };
  }
}

// ===== DISCOVER USER PREFERENCES (HIDE / NOT INTERESTED / MUTE) =====
function emptyDiscoverUserPrefs(uid: string): DiscoverUserPrefs {
  return {
    uid,
    hiddenPostIds: [],
    hiddenVideoIds: [],
    mutedUids: [],
    notInterestedPostIds: [],
    notInterestedTags: [],
    notInterestedAuthorUids: [],
    updatedAtMs: Date.now(),
  };
}

function normalizeDiscoverUserPrefs(uid: string, d: Record<string, unknown>): DiscoverUserPrefs {
  const cleanList = (val: unknown, maxLen: number) =>
    Array.isArray(val)
      ? Array.from(new Set(val.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, maxLen)
      : [];
  return {
    uid: String(d.uid || uid),
    hiddenPostIds: cleanList(d.hiddenPostIds, 250),
    hiddenVideoIds: cleanList(d.hiddenVideoIds, 250),
    mutedUids: cleanList(d.mutedUids, 200),
    notInterestedPostIds: cleanList(d.notInterestedPostIds, 250),
    notInterestedTags: cleanList(d.notInterestedTags, 100),
    notInterestedAuthorUids: cleanList(d.notInterestedAuthorUids, 200),
    updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : toMillis(d.updatedAt),
  };
}

export async function fetchDiscoverUserPrefs(uid: string): Promise<DiscoverUserPrefs> {
  if (!uid) return emptyDiscoverUserPrefs('');
  try {
    const snap = await getDoc(doc(db, 'discover_user_prefs', uid));
    if (!snap.exists()) return emptyDiscoverUserPrefs(uid);
    return normalizeDiscoverUserPrefs(uid, snap.data());
  } catch {
    return emptyDiscoverUserPrefs(uid);
  }
}

export function subscribeDiscoverUserPrefs(
  uid: string,
  callback: (prefs: DiscoverUserPrefs) => void
): () => void {
  if (!uid) {
    callback(emptyDiscoverUserPrefs(''));
    return () => {};
  }
  return onSnapshot(
    doc(db, 'discover_user_prefs', uid),
    (snap) => {
      if (!snap.exists()) {
        callback(emptyDiscoverUserPrefs(uid));
        return;
      }
      callback(normalizeDiscoverUserPrefs(uid, snap.data()));
    },
    () => callback(emptyDiscoverUserPrefs(uid))
  );
}

async function saveDiscoverUserPrefs(prefs: DiscoverUserPrefs): Promise<DiscoverUserPrefs> {
  if (!prefs.uid) return prefs;
  const path = `discover_user_prefs/${prefs.uid}`;
  const nowMs = Date.now();
  const payload = {
    uid: prefs.uid,
    hiddenPostIds: prefs.hiddenPostIds.slice(0, 250),
    hiddenVideoIds: prefs.hiddenVideoIds.slice(0, 250),
    mutedUids: prefs.mutedUids.slice(0, 200),
    notInterestedTags: prefs.notInterestedTags.slice(0, 100),
    notInterestedAuthorUids: prefs.notInterestedAuthorUids.slice(0, 200),
    updatedAtMs: nowMs,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'discover_user_prefs', prefs.uid), payload, { merge: true });
    return { ...prefs, updatedAtMs: nowMs };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function hideDiscoverPost(uid: string, postId: string): Promise<DiscoverUserPrefs> {
  const current = await fetchDiscoverUserPrefs(uid);
  const nextIds = Array.from(new Set([postId, ...current.hiddenPostIds])).slice(0, 250);
  return saveDiscoverUserPrefs({ ...current, hiddenPostIds: nextIds });
}

export async function hideDiscoverVideo(uid: string, videoId: string): Promise<DiscoverUserPrefs> {
  const current = await fetchDiscoverUserPrefs(uid);
  const nextIds = Array.from(new Set([videoId, ...current.hiddenVideoIds])).slice(0, 250);
  return saveDiscoverUserPrefs({ ...current, hiddenVideoIds: nextIds });
}

export async function markDiscoverNotInterested(params: {
  uid: string;
  postId?: string;
  videoId?: string;
  authorUid?: string;
  tags?: string[];
}): Promise<DiscoverUserPrefs> {
  const current = await fetchDiscoverUserPrefs(params.uid);
  const hiddenPostIds = params.postId
    ? Array.from(new Set([params.postId, ...current.hiddenPostIds])).slice(0, 250)
    : current.hiddenPostIds;
  const hiddenVideoIds = params.videoId
    ? Array.from(new Set([params.videoId, ...current.hiddenVideoIds])).slice(0, 250)
    : current.hiddenVideoIds;
  const notInterestedAuthorUids =
    params.authorUid && params.authorUid !== params.uid
      ? Array.from(new Set([params.authorUid, ...current.notInterestedAuthorUids])).slice(0, 200)
      : current.notInterestedAuthorUids;
  const normalizedTags = (params.tags || [])
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const notInterestedTags = Array.from(
    new Set([...normalizedTags, ...current.notInterestedTags])
  ).slice(0, 100);

  return saveDiscoverUserPrefs({
    ...current,
    hiddenPostIds,
    hiddenVideoIds,
    notInterestedAuthorUids,
    notInterestedTags,
  });
}

export async function muteDiscoverAuthor(uid: string, targetUid: string): Promise<DiscoverUserPrefs> {
  if (!uid || !targetUid || uid === targetUid) return fetchDiscoverUserPrefs(uid);
  const current = await fetchDiscoverUserPrefs(uid);
  const mutedUids = Array.from(new Set([targetUid, ...current.mutedUids])).slice(0, 200);
  return saveDiscoverUserPrefs({ ...current, mutedUids });
}

export async function unmuteDiscoverAuthor(
  uid: string,
  targetUid: string
): Promise<DiscoverUserPrefs> {
  const current = await fetchDiscoverUserPrefs(uid);
  const mutedUids = current.mutedUids.filter((id) => id !== targetUid);
  return saveDiscoverUserPrefs({ ...current, mutedUids });
}
