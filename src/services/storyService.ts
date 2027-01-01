import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, ref as storageRef } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../firebase';
import {
  StatusContact,
  StatusItem,
  StoryDisplayDurationSec,
  StoryExpirationHours,
  StoryFontStyle,
  StoryPrivacyOption,
  StoryTextAlign,
  StoryViewRecord,
  UserProfile,
  UserStoryPrefs,
} from '../types';
import { uploadStoryMediaFile } from './chatMediaService';
import { formatTimestampLabel } from './firebaseUserService';
import { coalesceRequest, recordFirestoreOp, storyViewersCache } from './firestoreCache';
import { shouldThrottleNonCriticalReads } from './firebaseResilienceService';

export interface FirestoreStoryRecord {
  id: string;
  uid: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl?: string;
  authorAvatarColor: string;
  type: 'image' | 'video' | 'audio' | 'text';
  mediaUrl?: string;
  mimeType?: string;
  text?: string;
  caption?: string;
  bgColor?: string;
  fontStyle?: StoryFontStyle;
  textAlign?: StoryTextAlign;
  stickerEmoji?: string;
  displayDurationSec: StoryDisplayDurationSec;
  videoDurationSec?: number;
  durationHours: StoryExpirationHours;
  expiresAtMs: number;
  privacy: StoryPrivacyOption;
  allowedViewerIds: string[];
  excludedViewerIds: string[];
  reactions: Record<string, string[]>;
  viewsCount: number;
  repliesCount: number;
  createdAtMs: number;
}

function formatRelativeStoryTime(ms: number): string {
  if (!ms) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function cleanDurationHours(val: unknown): StoryExpirationHours {
  if (val === 48 || val === 72) return val;
  return 24;
}

function cleanDisplayDurationSec(val: unknown): StoryDisplayDurationSec {
  if (val === 5 || val === 10 || val === 15) return val;
  return 5;
}

function cleanFontStyle(val: unknown): StoryFontStyle {
  if (val === 'display' || val === 'mono' || val === 'serif') return val;
  return 'sans';
}

function cleanTextAlign(val: unknown): StoryTextAlign {
  if (val === 'left' || val === 'right') return val;
  return 'center';
}

function cleanStoryPrivacy(val: unknown): StoryPrivacyOption {
  if (
    val === 'Everyone' ||
    val === 'Friends' ||
    val === 'My contacts' ||
    val === 'Close Friends' ||
    val === 'My contacts except...' ||
    val === 'Only share with...' ||
    val === 'Custom audience'
  ) {
    return val;
  }
  return 'Everyone';
}

function cleanStoryType(val: unknown): StatusItem['type'] {
  if (val === 'image' || val === 'video' || val === 'audio') return val;
  return 'text';
}

function mapStoryDoc(
  docId: string,
  d: Record<string, unknown>,
  nowMs: number
): FirestoreStoryRecord | null {
  const expiresAtMs = Number(d.expiresAtMs) || 0;
  if (expiresAtMs <= nowMs) return null;

  const uid = String(d.uid || '');
  const excluded = Array.isArray(d.excludedViewerIds) ? d.excludedViewerIds.map(String) : [];
  const allowed = Array.isArray(d.allowedViewerIds) ? d.allowedViewerIds.map(String) : [];
  const privacy = cleanStoryPrivacy(d.privacy);

  const rawReactions =
    d.reactions && typeof d.reactions === 'object'
      ? (d.reactions as Record<string, unknown>)
      : {};
  const reactions: Record<string, string[]> = {};
  Object.entries(rawReactions).forEach(([emoji, list]) => {
    if (Array.isArray(list) && list.length > 0) {
      reactions[emoji] = list.map(String);
    }
  });

  const videoDur = Number(d.videoDurationSec);

  return {
    id: String(d.id || docId),
    uid,
    authorName: String(d.authorName || 'Friend'),
    authorUsername: String(d.authorUsername || '@friend'),
    authorAvatarUrl:
      typeof d.authorAvatarUrl === 'string' && d.authorAvatarUrl ? d.authorAvatarUrl : undefined,
    authorAvatarColor: String(d.authorAvatarColor || '#00A884'),
    type: cleanStoryType(d.type),
    mediaUrl: typeof d.mediaUrl === 'string' && d.mediaUrl ? d.mediaUrl : undefined,
    mimeType: typeof d.mimeType === 'string' && d.mimeType ? d.mimeType : undefined,
    text: typeof d.text === 'string' && d.text ? d.text : undefined,
    caption: typeof d.caption === 'string' && d.caption ? d.caption : undefined,
    bgColor: typeof d.bgColor === 'string' && d.bgColor ? d.bgColor : undefined,
    fontStyle: cleanFontStyle(d.fontStyle),
    textAlign: cleanTextAlign(d.textAlign),
    stickerEmoji:
      typeof d.stickerEmoji === 'string' && d.stickerEmoji ? d.stickerEmoji : undefined,
    displayDurationSec: cleanDisplayDurationSec(d.displayDurationSec),
    videoDurationSec: Number.isFinite(videoDur) && videoDur > 0 ? videoDur : undefined,
    durationHours: cleanDurationHours(d.durationHours),
    expiresAtMs,
    privacy,
    allowedViewerIds: allowed,
    excludedViewerIds: excluded,
    reactions,
    viewsCount: Math.max(0, Number(d.viewsCount) || 0),
    repliesCount: Math.max(0, Number(d.repliesCount) || 0),
    createdAtMs: Number(d.createdAtMs) || nowMs,
  };
}

export function subscribeActiveStories(
  currentUid: string,
  onData: (stories: FirestoreStoryRecord[]) => void
): () => void {
  if (!currentUid) {
    onData([]);
    return () => {};
  }

  const buckets: {
    own: Map<string, FirestoreStoryRecord>;
    shared: Map<string, FirestoreStoryRecord>;
    allowed: Map<string, FirestoreStoryRecord>;
  } = {
    own: new Map(),
    shared: new Map(),
    allowed: new Map(),
  };

  const emitMerged = () => {
    const nowMs = Date.now();
    const merged = new Map<string, FirestoreStoryRecord>();
    [buckets.own, buckets.shared, buckets.allowed].forEach((bucket) => {
      bucket.forEach((story, id) => {
        if (story.expiresAtMs <= nowMs) return;
        if (story.uid !== currentUid) {
          if (story.excludedViewerIds.includes(currentUid)) return;
          if (
            (story.privacy === 'Only share with...' ||
              story.privacy === 'Custom audience' ||
              story.privacy === 'Close Friends' ||
              story.privacy === 'Friends') &&
            !story.allowedViewerIds.includes(currentUid)
          ) {
            return;
          }
        }
        merged.set(id, story);
      });
    });
    const list = Array.from(merged.values()).sort((a, b) => a.createdAtMs - b.createdAtMs);
    onData(list);
  };

  const applySnapshot = (
    target: Map<string, FirestoreStoryRecord>,
    docs: Array<{ id: string; data: () => Record<string, unknown> }>
  ) => {
    const nowMs = Date.now();
    target.clear();
    docs.forEach((docSnap) => {
      const mapped = mapStoryDoc(docSnap.id, docSnap.data(), nowMs);
      if (mapped) target.set(mapped.id, mapped);
    });
    emitMerged();
  };

  const handleErr = (label: string, error: unknown) => {
    console.warn(`Stories listener (${label}) warning:`, error);
  };

  const qOwn = query(collection(db, 'stories'), where('uid', '==', currentUid), limit(30));
  const qShared = query(
    collection(db, 'stories'),
    where('privacy', 'in', ['Everyone', 'My contacts', 'My contacts except...']),
    limit(80)
  );
  const qAllowed = query(
    collection(db, 'stories'),
    where('allowedViewerIds', 'array-contains', currentUid),
    limit(60)
  );

  const unsubOwn = onSnapshot(
    qOwn,
    (snap) => applySnapshot(buckets.own, snap.docs),
    (err) => handleErr('own', err)
  );
  const unsubShared = onSnapshot(
    qShared,
    (snap) => applySnapshot(buckets.shared, snap.docs),
    (err) => handleErr('shared', err)
  );
  const unsubAllowed = onSnapshot(
    qAllowed,
    (snap) => applySnapshot(buckets.allowed, snap.docs),
    (err) => handleErr('allowed', err)
  );

  return () => {
    unsubOwn();
    unsubShared();
    unsubAllowed();
  };
}

export async function publishStory(params: {
  author: UserProfile;
  type: StatusItem['type'];
  text?: string;
  caption?: string;
  bgColor?: string;
  fontStyle?: StoryFontStyle;
  textAlign?: StoryTextAlign;
  stickerEmoji?: string;
  mediaFile?: File | Blob | null;
  mediaFileName?: string;
  mediaMimeType?: string;
  mediaDataUrl?: string;
  displayDurationSec?: StoryDisplayDurationSec;
  videoDurationSec?: number;
  durationHours: StoryExpirationHours;
  privacy: StoryPrivacyOption;
  allowedViewerIds?: string[];
  excludedViewerIds?: string[];
  maxUploadSizeMb?: number;
  onProgress?: (pct: number) => void;
}): Promise<string> {
  const uid = params.author.uid || params.author.id;
  const storyId = `st_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const nowMs = Date.now();
  const durationHours = cleanDurationHours(params.durationHours);
  const expiresAtMs = nowMs + durationHours * 60 * 60 * 1000;

  let mediaUrl = params.mediaDataUrl || '';
  let mimeType = params.mediaMimeType || '';

  if (params.mediaFile) {
    const uploaded = await uploadStoryMediaFile({
      uid,
      storyId,
      file: params.mediaFile,
      fileName: params.mediaFileName || `story_${Date.now()}`,
      mimeType: mimeType || params.mediaFile.type || 'application/octet-stream',
      maxUploadSizeMb: params.maxUploadSizeMb,
      onProgress: params.onProgress,
    });
    mediaUrl = uploaded.url;
    mimeType = uploaded.mimeType;
  }

  // Deduplicate viewer allow/exclude lists cleanly within blueprint bounds
  const uniqueAllowed = Array.from(
    new Set((params.allowedViewerIds || []).filter((id) => Boolean(id) && id !== uid))
  ).slice(0, 500);
  const uniqueExcluded = Array.from(
    new Set((params.excludedViewerIds || []).filter((id) => Boolean(id) && id !== uid))
  ).slice(0, 500);

  const payload: Record<string, unknown> = {
    id: storyId,
    uid,
    authorName: (params.author.name || 'Me').slice(0, 80),
    authorUsername: (params.author.username || '@me').slice(0, 60),
    authorAvatarColor: (params.author.avatarColor || '#00A884').slice(0, 20),
    type: params.type,
    displayDurationSec: cleanDisplayDurationSec(params.displayDurationSec),
    durationHours,
    expiresAtMs,
    privacy: params.privacy,
    allowedViewerIds: uniqueAllowed,
    excludedViewerIds: uniqueExcluded,
    reactions: {},
    viewsCount: 0,
    repliesCount: 0,
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.videoDurationSec && Number.isFinite(params.videoDurationSec)) {
    payload.videoDurationSec = Math.max(1, Math.min(600, Math.round(params.videoDurationSec)));
  }
  if (params.author.avatar && params.author.avatar.length <= 65536) {
    payload.authorAvatarUrl = params.author.avatar;
  }
  if (mediaUrl) {
    payload.mediaUrl = mediaUrl.slice(0, 350000);
  }
  if (mimeType) {
    payload.mimeType = mimeType.slice(0, 100);
  }
  if (params.text) {
    payload.text = params.text.trim().slice(0, 1000);
  }
  if (params.caption) {
    payload.caption = params.caption.trim().slice(0, 500);
  }
  if (params.bgColor) {
    payload.bgColor = params.bgColor.slice(0, 30);
  }
  if (params.fontStyle) {
    payload.fontStyle = cleanFontStyle(params.fontStyle);
  }
  if (params.textAlign) {
    payload.textAlign = cleanTextAlign(params.textAlign);
  }
  if (params.stickerEmoji) {
    payload.stickerEmoji = params.stickerEmoji.slice(0, 16);
  }

  const path = `stories/${storyId}`;
  try {
    await setDoc(doc(db, 'stories', storyId), payload);
    return storyId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function recordStoryView(params: {
  storyId: string;
  viewer: UserProfile;
}): Promise<void> {
  const viewerUid = params.viewer.uid || params.viewer.id;
  if (!viewerUid || !params.storyId) return;
  const viewDocRef = doc(db, 'stories', params.storyId, 'views', viewerUid);
  const storyDocRef = doc(db, 'stories', params.storyId);

  try {
    await runTransaction(db, async (tx) => {
      const [existingView, storySnap] = await Promise.all([
        tx.get(viewDocRef),
        tx.get(storyDocRef),
      ]);
      if (!storySnap.exists()) return;
      const storyData = storySnap.data();
      if (String(storyData.uid || '') === viewerUid) return;
      if ((Number(storyData.expiresAtMs) || 0) <= Date.now()) return;

      const viewPayload: Record<string, unknown> = {
        viewerUid,
        viewerName: (params.viewer.name || 'Friend').slice(0, 80),
        viewerUsername: (params.viewer.username || '@friend').slice(0, 60),
        viewerAvatarColor: (params.viewer.avatarColor || '#00A884').slice(0, 20),
        viewedAt: serverTimestamp(),
      };
      if (params.viewer.avatar && params.viewer.avatar.length <= 65536) {
        viewPayload.viewerAvatarUrl = params.viewer.avatar;
      }

      if (!existingView.exists()) {
        const currentViews = Math.max(0, Number(storyData.viewsCount) || 0);
        tx.set(viewDocRef, viewPayload);
        tx.update(storyDocRef, {
          viewsCount: currentViews + 1,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch {
    // Non-blocking: view tracking never interrupts playback
  }
}

export async function fetchStoryViewers(storyId: string): Promise<StoryViewRecord[]> {
  if (!storyId) return [];
  const cached = storyViewersCache.get(storyId) as StoryViewRecord[] | undefined;
  if (cached) return cached;

  return coalesceRequest(`story_viewers:${storyId}`, async () => {
    const path = `stories/${storyId}/views`;
    try {
      const snap = await getDocs(query(collection(db, 'stories', storyId, 'views'), limit(150)));
      const list = snap.docs
        .map((d) => {
          const data = d.data();
          const viewedAtTs = data.viewedAt as { toMillis?: () => number } | undefined;
          const viewedAtMs =
            viewedAtTs && typeof viewedAtTs.toMillis === 'function' ? viewedAtTs.toMillis() : 0;
          return {
            viewerUid: String(data.viewerUid || d.id),
            viewerName: String(data.viewerName || 'User'),
            viewerUsername: typeof data.viewerUsername === 'string' ? data.viewerUsername : undefined,
            viewerAvatarUrl:
              typeof data.viewerAvatarUrl === 'string' && data.viewerAvatarUrl
                ? data.viewerAvatarUrl
                : undefined,
            viewerAvatarColor:
              typeof data.viewerAvatarColor === 'string' ? data.viewerAvatarColor : '#00A884',
            viewedAtText: formatTimestampLabel(data.viewedAt),
            viewedAtMs,
          };
        })
        .sort((a, b) => b.viewedAtMs - a.viewedAtMs);
      storyViewersCache.set(storyId, list);
      return list;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  });
}

export async function toggleStoryReaction(params: {
  storyId: string;
  emoji: string;
  uid: string;
}): Promise<void> {
  const { storyId, emoji, uid } = params;
  const docRef = doc(db, 'stories', storyId);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return;
    const reactions = { ...((snap.data().reactions as Record<string, string[]>) || {}) };
    const existingList = Array.isArray(reactions[emoji]) ? [...reactions[emoji]] : [];

    Object.keys(reactions).forEach((key) => {
      if (key !== emoji && Array.isArray(reactions[key])) {
        const cleaned = reactions[key].filter((u) => u !== uid);
        if (cleaned.length > 0) reactions[key] = cleaned;
        else delete reactions[key];
      }
    });

    if (existingList.includes(uid)) {
      const cleaned = existingList.filter((u) => u !== uid);
      if (cleaned.length > 0) reactions[emoji] = cleaned;
      else delete reactions[emoji];
    } else {
      reactions[emoji] = [...existingList, uid];
    }

    await updateDoc(docRef, {
      reactions,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stories/${storyId}`);
  }
}

export async function deleteStory(storyId: string): Promise<void> {
  const path = `stories/${storyId}`;
  try {
    await deleteDoc(doc(db, 'stories', storyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function extractStoragePathFromUrl(mediaUrl: string): string | null {
  try {
    if (!mediaUrl.includes('firebasestorage.googleapis.com')) return null;
    const u = new URL(mediaUrl);
    const marker = '/o/';
    const idx = u.pathname.indexOf(marker);
    if (idx < 0) return null;
    return decodeURIComponent(u.pathname.slice(idx + marker.length));
  } catch {
    return null;
  }
}

const lastStoryCleanupAtMap = new Map<string, number>();

export async function cleanupExpiredStoriesForUser(uid: string): Promise<void> {
  if (!uid) return;
  const nowMs = Date.now();
  const prev = lastStoryCleanupAtMap.get(uid) || 0;
  if (nowMs - prev < 15 * 60_000 || shouldThrottleNonCriticalReads('firestore')) {
    return;
  }
  lastStoryCleanupAtMap.set(uid, nowMs);

  try {
    const snap = await getDocs(query(collection(db, 'stories'), where('uid', '==', uid), limit(100)));
    recordFirestoreOp('read', Math.max(1, snap.docs.length), 'stories');
    const activeMediaUrls = new Set<string>();
    const expiredDocs: Array<{ ref: (typeof snap.docs)[number]['ref']; mediaUrl?: string }> = [];

    snap.docs.forEach((d) => {
      const data = d.data();
      const exp = Number(data.expiresAtMs) || 0;
      const mUrl = typeof data.mediaUrl === 'string' ? data.mediaUrl : '';
      if (exp > nowMs) {
        if (mUrl) activeMediaUrls.add(mUrl);
      } else {
        expiredDocs.push({ ref: d.ref, mediaUrl: mUrl });
      }
    });

    if (expiredDocs.length === 0) return;

    const batch = writeBatch(db);
    expiredDocs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    recordFirestoreOp('delete', expiredDocs.length, 'stories');

    // Safely delete expired Storage media ONLY when not referenced by any active story
    for (const item of expiredDocs) {
      if (!item.mediaUrl || activeMediaUrls.has(item.mediaUrl)) continue;
      const objPath = extractStoragePathFromUrl(item.mediaUrl);
      if (objPath && objPath.startsWith(`stories/${uid}/`)) {
        await deleteObject(storageRef(storage, objPath)).catch(() => {});
      }
    }
  } catch {
    // Non-fatal cleanup
  }
}

// ===== USER STORY PREFERENCES (CLOSE FRIENDS + MUTED AUTHORS) =====
export function subscribeUserStoryPrefs(
  uid: string,
  onData: (prefs: UserStoryPrefs) => void
): () => void {
  if (!uid) {
    onData({ uid: '', closeFriendIds: [], mutedStoryUids: [] });
    return () => {};
  }
  const path = `user_story_prefs/${uid}`;
  return onSnapshot(
    doc(db, 'user_story_prefs', uid),
    (snap) => {
      if (!snap.exists()) {
        onData({ uid, closeFriendIds: [], mutedStoryUids: [] });
        return;
      }
      const d = snap.data();
      onData({
        uid,
        closeFriendIds: Array.isArray(d.closeFriendIds) ? d.closeFriendIds.map(String) : [],
        mutedStoryUids: Array.isArray(d.mutedStoryUids) ? d.mutedStoryUids.map(String) : [],
      });
    },
    (error) => {
      console.warn(`Story preferences subscription warning (${path}):`, error?.message || error);
      onData({ uid, closeFriendIds: [], mutedStoryUids: [] });
    }
  );
}

export async function saveUserStoryPrefs(params: {
  uid: string;
  closeFriendIds: string[];
  mutedStoryUids: string[];
}): Promise<void> {
  const { uid } = params;
  if (!uid) return;
  const path = `user_story_prefs/${uid}`;
  try {
    await setDoc(doc(db, 'user_story_prefs', uid), {
      uid,
      closeFriendIds: Array.from(new Set(params.closeFriendIds.filter((id) => id !== uid))).slice(0, 500),
      mutedStoryUids: Array.from(new Set(params.mutedStoryUids.filter((id) => id !== uid))).slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function groupStoriesIntoContacts(params: {
  stories: FirestoreStoryRecord[];
  currentUser: UserProfile;
  contactUids: Set<string>;
  viewedIds: Set<string>;
  blockedUids: Set<string>;
  mutedStoryUids?: Set<string>;
  friendUids?: Set<string>;
}): StatusContact[] {
  const {
    stories,
    currentUser,
    contactUids,
    viewedIds,
    blockedUids,
    mutedStoryUids = new Set<string>(),
    friendUids = contactUids,
  } = params;
  const myUid = currentUser.uid || currentUser.id;
  const nowMs = Date.now();

  const grouped = new Map<string, FirestoreStoryRecord[]>();

  stories.forEach((story) => {
    if (story.expiresAtMs <= nowMs) return;
    if (story.uid !== myUid) {
      if (blockedUids.has(story.uid)) return;
      if (story.excludedViewerIds.includes(myUid)) return;
      if (
        (story.privacy === 'My contacts' || story.privacy === 'Friends') &&
        !friendUids.has(story.uid) &&
        !story.allowedViewerIds.includes(myUid)
      ) {
        return;
      }
      if (
        (story.privacy === 'Only share with...' ||
          story.privacy === 'Custom audience' ||
          story.privacy === 'Close Friends') &&
        !story.allowedViewerIds.includes(myUid)
      ) {
        return;
      }
    }
    const existing = grouped.get(story.uid) || [];
    existing.push(story);
    grouped.set(story.uid, existing);
  });

  const toStatusItem = (s: FirestoreStoryRecord): StatusItem => ({
    id: s.id,
    type: s.type,
    authorUid: s.uid,
    mediaUrl: s.mediaUrl,
    mimeType: s.mimeType,
    text: s.text,
    bgColor: s.bgColor,
    fontStyle: s.fontStyle,
    textAlign: s.textAlign,
    stickerEmoji: s.stickerEmoji,
    caption: s.caption,
    timestamp: formatRelativeStoryTime(s.createdAtMs),
    createdAtMs: s.createdAtMs,
    displayDurationSec: s.displayDurationSec,
    videoDurationSec: s.videoDurationSec,
    durationHours: s.durationHours,
    expiresAtMs: s.expiresAtMs,
    privacy: s.privacy,
    allowedViewerIds: s.allowedViewerIds,
    excludedViewerIds: s.excludedViewerIds,
    reactions: s.reactions,
    viewsCount: s.viewsCount,
    repliesCount: s.repliesCount,
  });

  const myStories = grouped.get(myUid) || [];
  const latestMyMs = myStories.length > 0 ? myStories[myStories.length - 1].createdAtMs : 0;
  const myContact: StatusContact = {
    id: 'my_status',
    name: 'My status',
    username: currentUser.username,
    avatar: currentUser.avatar,
    avatarColor: currentUser.avatarColor || '#00A884',
    verified: currentUser.verified,
    isMe: true,
    viewed: true,
    muted: false,
    lastUpdated:
      myStories.length > 0 ? formatRelativeStoryTime(latestMyMs) : 'Tap to add status update',
    lastCreatedAtMs: latestMyMs,
    items: myStories.map(toStatusItem),
  };

  const peerContacts: StatusContact[] = [];
  grouped.forEach((list, uid) => {
    if (uid === myUid || list.length === 0) return;
    const latest = list[list.length - 1];
    peerContacts.push({
      id: uid,
      name: latest.authorName,
      username: latest.authorUsername,
      avatar: latest.authorAvatarUrl,
      avatarColor: latest.authorAvatarColor || '#00A884',
      isMe: false,
      viewed: viewedIds.has(uid),
      muted: mutedStoryUids.has(uid),
      lastUpdated: formatRelativeStoryTime(latest.createdAtMs),
      lastCreatedAtMs: latest.createdAtMs,
      items: list.map(toStatusItem),
    });
  });

  peerContacts.sort((a, b) => (b.lastCreatedAtMs || 0) - (a.lastCreatedAtMs || 0));
  return [myContact, ...peerContacts];
}

// ===== PURE AUTO-NAVIGATION RESOLVER FOR NEXUS MOMENTS =====
export interface StoryQueuePosition {
  contactIndex: number;
  itemIndex: number;
}

export function advanceStoryQueue(
  queue: StatusContact[],
  pos: StoryQueuePosition,
  nowMs = Date.now()
): StoryQueuePosition | null {
  const currentContact = queue[pos.contactIndex];
  if (currentContact) {
    for (let i = pos.itemIndex + 1; i < currentContact.items.length; i++) {
      const item = currentContact.items[i];
      if (!item.expiresAtMs || item.expiresAtMs > nowMs) {
        return { contactIndex: pos.contactIndex, itemIndex: i };
      }
    }
  }
  for (let c = pos.contactIndex + 1; c < queue.length; c++) {
    const nextContact = queue[c];
    for (let i = 0; i < nextContact.items.length; i++) {
      const item = nextContact.items[i];
      if (!item.expiresAtMs || item.expiresAtMs > nowMs) {
        return { contactIndex: c, itemIndex: i };
      }
    }
  }
  return null;
}

export function rewindStoryQueue(
  queue: StatusContact[],
  pos: StoryQueuePosition,
  nowMs = Date.now()
): StoryQueuePosition | null {
  const currentContact = queue[pos.contactIndex];
  if (currentContact) {
    for (let i = pos.itemIndex - 1; i >= 0; i--) {
      const item = currentContact.items[i];
      if (!item.expiresAtMs || item.expiresAtMs > nowMs) {
        return { contactIndex: pos.contactIndex, itemIndex: i };
      }
    }
  }
  for (let c = pos.contactIndex - 1; c >= 0; c--) {
    const prevContact = queue[c];
    for (let i = prevContact.items.length - 1; i >= 0; i--) {
      const item = prevContact.items[i];
      if (!item.expiresAtMs || item.expiresAtMs > nowMs) {
        return { contactIndex: c, itemIndex: i };
      }
    }
  }
  return null;
}

export async function incrementStoryReplyCount(storyId: string): Promise<void> {
  if (!storyId) return;
  try {
    const storyRef = doc(db, 'stories', storyId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(storyRef);
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      const prev = Math.max(0, Number(data.repliesCount) || 0);
      tx.update(storyRef, {
        repliesCount: prev + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    console.warn('Story reply count update warning:', err);
  }
}
