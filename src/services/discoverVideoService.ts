import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  DiscoverUserPrefs,
  DiscoverVideo,
  DiscoverVideoComment,
  SpotifyTrackAttachment,
} from '../types';
import { extractHashtags, resolveMentionedUsers } from './discoverService';
import { createDiscoverNotification, formatDiscoverTimeAgo } from './discoverSocialExtrasService';
import { deleteMediaAssetByUrl } from './storageCleanupService';
import {
  clampReelMaxSizeMb,
  sanitizeUploadFileName,
  startResumableStorageUpload,
  validateMediaUpload,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from './resumableMediaUpload';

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

export function buildDiscoverVideoLikeId(videoId: string, uid: string): string {
  return `dvl_${videoId}_${uid}`;
}

export function buildDiscoverVideoSaveId(videoId: string, uid: string): string {
  return `dvs_${videoId}_${uid}`;
}

export function buildDiscoverVideoViewId(videoId: string, uid: string): string {
  return `dvv_${videoId}_${uid}`;
}

export function buildDiscoverVideoCommentLikeId(commentId: string, uid: string): string {
  return `dvcl_${commentId}_${uid}`;
}

function normalizeSpotifyAttachment(raw: unknown): SpotifyTrackAttachment | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.trackId !== 'string' || !r.trackId) return undefined;
  return {
    trackId: r.trackId.slice(0, 64),
    trackName: String(r.trackName || 'Track').slice(0, 120),
    artistName: String(r.artistName || 'Artist').slice(0, 120),
    albumName: typeof r.albumName === 'string' ? r.albumName.slice(0, 120) : undefined,
    albumArtUrl: typeof r.albumArtUrl === 'string' ? r.albumArtUrl.slice(0, 500) : undefined,
    previewUrl: typeof r.previewUrl === 'string' ? r.previewUrl.slice(0, 500) : undefined,
    spotifyUrl: String(r.spotifyUrl || `https://open.spotify.com/track/${r.trackId}`).slice(0, 500),
    embedUrl: `https://open.spotify.com/embed/track/${r.trackId.slice(0, 64)}?utm_source=generator&theme=0`,
    durationMs: typeof r.durationMs === 'number' ? r.durationMs : undefined,
  };
}

function mapDocToDiscoverVideo(
  id: string,
  d: Record<string, unknown>,
  likedSet?: Set<string>,
  savedSet?: Set<string>
): DiscoverVideo {
  const createdAtMs = typeof d.createdAtMs === 'number' ? d.createdAtMs : toMillis(d.createdAt);
  const rawHandle = String(d.authorUsername || '@user');
  const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  return {
    id: String(d.id || id),
    authorUid: String(d.authorUid || ''),
    authorName: String(d.authorName || 'Creator'),
    authorUsername,
    authorAvatarUrl:
      typeof d.authorAvatarUrl === 'string' && d.authorAvatarUrl ? d.authorAvatarUrl : undefined,
    authorAvatarColor: String(d.authorAvatarColor || '#00A884'),
    authorVerified: Boolean(d.authorVerified),
    videoUrl: String(d.videoUrl || ''),
    thumbnailUrl: typeof d.thumbnailUrl === 'string' && d.thumbnailUrl ? d.thumbnailUrl : undefined,
    caption: String(d.caption || ''),
    category: String(d.category || 'Entertainment'),
    tags: Array.isArray(d.tags) ? d.tags.map(String).slice(0, 15) : [],
    taggedUids: Array.isArray(d.taggedUids) ? d.taggedUids.map(String).slice(0, 15) : [],
    taggedUsernames: Array.isArray(d.taggedUsernames)
      ? d.taggedUsernames.map(String).slice(0, 15)
      : [],
    durationSec: Math.max(0, Number(d.durationSec) || 0),
    visibility: d.visibility === 'followers' ? 'followers' : 'public',
    status: d.status === 'hidden' || d.status === 'removed' ? d.status : 'published',
    featured: Boolean(d.featured),
    commentsDisabled: Boolean(d.commentsDisabled),
    viewsCount: Math.max(0, Number(d.viewsCount) || 0),
    likesCount: Math.max(0, Number(d.likesCount) || 0),
    commentsCount: Math.max(0, Number(d.commentsCount) || 0),
    sharesCount: Math.max(0, Number(d.sharesCount) || 0),
    savesCount: Math.max(0, Number(d.savesCount) || 0),
    spotifyTrack: normalizeSpotifyAttachment(d.spotifyTrack),
    editedAtMs: typeof d.editedAtMs === 'number' ? d.editedAtMs : undefined,
    createdAtMs,
    createdAtText: formatDiscoverTimeAgo(createdAtMs),
    isLiked: likedSet ? likedSet.has(String(d.id || id)) : false,
    isSaved: savedSet ? savedSet.has(String(d.id || id)) : false,
  };
}

async function captureVideoMetadata(
  file: File
): Promise<{ durationSec: number; thumbnailBlob: Blob | null }> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const objectUrl = URL.createObjectURL(file);
    let settled = false;

    const cleanup = (res: { durationSec: number; thumbnailBlob: Blob | null }) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(res);
    };

    const timeout = window.setTimeout(() => cleanup({ durationSec: 0, thumbnailBlob: null }), 6000);

    video.onloadeddata = () => {
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      try {
        video.currentTime = Math.min(0.8, Math.max(0, (video.duration || 0) * 0.15));
      } catch {
        window.clearTimeout(timeout);
        cleanup({ durationSec: dur, thumbnailBlob: null });
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timeout);
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      try {
        const w = Math.min(720, video.videoWidth || 480);
        const ratio = (video.videoHeight || 640) / Math.max(1, video.videoWidth || 480);
        const h = Math.max(160, Math.round(w * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup({ durationSec: dur, thumbnailBlob: null });
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        canvas.toBlob(
          (blob) => cleanup({ durationSec: dur, thumbnailBlob: blob }),
          'image/jpeg',
          0.78
        );
      } catch {
        cleanup({ durationSec: dur, thumbnailBlob: null });
      }
    };

    video.onerror = () => {
      window.clearTimeout(timeout);
      cleanup({ durationSec: 0, thumbnailBlob: null });
    };

    video.src = objectUrl;
  });
}

export async function uploadDiscoverVideo(params: {
  author: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  file: File;
  caption: string;
  category: string;
  tags: string[];
  visibility?: 'public' | 'followers';
  spotifyTrack?: SpotifyTrackAttachment | null;
  maxVideoSizeMb?: number;
  onProgress?: (pct: number) => void;
  onDetailedProgress?: (progress: ResumableUploadProgress) => void;
  onTaskCreated?: (controller: ResumableUploadController) => void;
}): Promise<DiscoverVideo> {
  if (!auth.currentUser) throw new Error('Please sign in to upload videos.');
  const limitMb = clampReelMaxSizeMb(params.maxVideoSizeMb);
  const validation = validateMediaUpload({
    fileName: params.file.name,
    mimeType: params.file.type,
    sizeBytes: params.file.size,
    category: 'reel',
    maxSizeMbOverride: limitMb,
    ownerUid: params.author.uid,
    currentAuthUid: auth.currentUser.uid,
  });
  if (!validation.ok) {
    throw new Error(validation.error || `Video must be a valid file up to ${limitMb} MB.`);
  }

  const nowMs = Date.now();
  const revTs = String(Math.max(0, 9999999999999 - nowMs)).padStart(13, '0');
  const videoId = `dv_${revTs}_${Math.random().toString(36).slice(2, 7)}`;
  const safeName = sanitizeUploadFileName(params.file.name, 'reel.mp4');

  const meta = await captureVideoMetadata(params.file);
  const uploadResult = await startResumableStorageUpload({
    storagePath: `discover_videos/${params.author.uid}/${videoId}/${nowMs}_${safeName}`,
    file: params.file,
    fileName: safeName,
    contentType: validation.normalizedMimeType || 'video/mp4',
    ownerUid: params.author.uid,
    onTaskCreated: params.onTaskCreated,
    onProgress: (prog) => {
      params.onProgress?.(prog.percent);
      params.onDetailedProgress?.(prog);
    },
  });
  const videoUrl = uploadResult.downloadUrl;

  let thumbnailUrl: string | undefined;
  if (meta.thumbnailBlob && meta.thumbnailBlob.size > 0 && meta.thumbnailBlob.size <= 5 * 1024 * 1024) {
    try {
      const thumbRes = await startResumableStorageUpload({
        storagePath: `discover_thumbnails/${params.author.uid}/${videoId}/${nowMs}_thumb.jpg`,
        file: meta.thumbnailBlob,
        fileName: 'thumb.jpg',
        contentType: 'image/jpeg',
        ownerUid: params.author.uid,
      });
      thumbnailUrl = thumbRes.downloadUrl;
    } catch {
      thumbnailUrl = undefined;
    }
  }

  const extractedTags = extractHashtags(params.caption);
  const mergedTags = Array.from(
    new Set([
      ...params.tags.map((t) => t.trim().toLowerCase().slice(0, 32)).filter(Boolean),
      ...extractedTags,
    ])
  ).slice(0, 15);
  const { taggedUids, taggedUsernames } = await resolveMentionedUsers(params.caption);

  const rawHandle = params.author.username.trim() || '@user';
  const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const videoDoc: Record<string, unknown> = {
    id: videoId,
    authorUid: params.author.uid,
    authorName: (params.author.name || 'Creator').slice(0, 60),
    authorUsername: authorUsername.slice(0, 40),
    authorAvatarColor: (params.author.avatarColor || '#00A884').slice(0, 20),
    authorVerified: Boolean(params.author.verified),
    videoUrl: videoUrl.slice(0, 2000),
    caption: params.caption.trim().slice(0, 1500),
    category: (params.category || 'Entertainment').slice(0, 32),
    tags: mergedTags,
    taggedUids,
    taggedUsernames,
    durationSec: meta.durationSec,
    fileSizeBytes: params.file.size,
    visibility: params.visibility === 'followers' ? 'followers' : 'public',
    status: 'published',
    featured: false,
    commentsDisabled: false,
    viewsCount: 0,
    likesCount: 0,
    commentsCount: 0,
    sharesCount: 0,
    savesCount: 0,
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.author.avatar && params.author.avatar.length <= 65536) {
    videoDoc.authorAvatarUrl = params.author.avatar;
  }
  if (thumbnailUrl && thumbnailUrl.length <= 2000) {
    videoDoc.thumbnailUrl = thumbnailUrl;
  }
  const track = normalizeSpotifyAttachment(params.spotifyTrack);
  if (track) {
    videoDoc.spotifyTrack = track;
  }

  try {
    await setDoc(doc(db, 'discover_videos', videoId), videoDoc);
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
          targetId: videoId,
          targetKind: 'video',
          previewText: params.caption.trim() || 'Mentioned you in a Reel',
        });
      }
    }
    return mapDocToDiscoverVideo(videoId, videoDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `discover_videos/${videoId}`);
  }
}

export async function fetchDiscoverVideos(params: {
  currentUid: string;
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  myAcceptedFollowingUids: Set<string>;
  category?: string;
  sortMode?: 'recommended' | 'trending' | 'latest';
  userPrefs?: DiscoverUserPrefs | null;
  hashtagFilter?: string;
  limitCount?: number;
}): Promise<DiscoverVideo[]> {
  const path = 'discover_videos';
  try {
    const [videosSnap, likesSnap, savesSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'discover_videos'),
          where('status', '==', 'published'),
          where('visibility', '==', 'public'),
          limit(params.limitCount || 36)
        )
      ),
      params.currentUid
        ? getDocs(
            query(
              collection(db, 'discover_video_likes'),
              where('uid', '==', params.currentUid),
              limit(200)
            )
          ).catch(() => null)
        : Promise.resolve(null),
      params.currentUid
        ? getDocs(
            query(
              collection(db, 'discover_video_saves'),
              where('uid', '==', params.currentUid),
              limit(200)
            )
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    const likedSet = new Set<string>();
    likesSnap?.docs.forEach((d) => {
      const vid = d.data().videoId;
      if (typeof vid === 'string') likedSet.add(vid);
    });
    const savedSet = new Set<string>();
    savesSnap?.docs.forEach((d) => {
      const vid = d.data().videoId;
      if (typeof vid === 'string') savedSet.add(vid);
    });

    const hiddenSet = new Set(params.userPrefs?.hiddenVideoIds || []);
    const mutedSet = new Set(params.userPrefs?.mutedUids || []);
    const notInterestedAuthors = new Set(params.userPrefs?.notInterestedAuthorUids || []);
    const notInterestedTags = new Set(
      (params.userPrefs?.notInterestedTags || []).map((t) => t.toLowerCase())
    );
    const normalizedTag = (params.hashtagFilter || '').trim().toLowerCase();

    let items = videosSnap.docs
      .map((d) => mapDocToDiscoverVideo(d.id, d.data(), likedSet, savedSet))
      .filter((v) => {
        if (params.blockedUids.has(v.authorUid) || params.blockedByPeerUids.has(v.authorUid)) {
          return false;
        }
        if (hiddenSet.has(v.id) || mutedSet.has(v.authorUid)) return false;
        if (params.category && params.category !== 'All' && v.category !== params.category) {
          return false;
        }
        if (normalizedTag) {
          const matchesTag =
            v.tags.some((t) => t.toLowerCase() === normalizedTag) ||
            v.caption.toLowerCase().includes(normalizedTag);
          if (!matchesTag) return false;
        }
        return true;
      });

    if (params.sortMode === 'latest') {
      items = items.sort((a, b) => b.createdAtMs - a.createdAtMs);
    } else if (params.sortMode === 'recommended') {
      const scoreReel = (v: DiscoverVideo): number => {
        let s = v.likesCount * 3 + v.commentsCount * 4 + (v.savesCount || 0) * 5 + v.viewsCount * 0.25 + 1;
        if (v.featured) s *= 1.3;
        if (params.myAcceptedFollowingUids.has(v.authorUid)) s *= 1.4;
        if (notInterestedAuthors.has(v.authorUid)) s *= 0.2;
        if (v.tags.some((t) => notInterestedTags.has(t.toLowerCase()))) s *= 0.35;
        return s;
      };
      items = items.sort((a, b) => {
        const diff = scoreReel(b) - scoreReel(a);
        if (Math.abs(diff) > 0.1) return diff;
        return b.createdAtMs - a.createdAtMs;
      });
    } else {
      items = items.sort((a, b) => {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        const scoreB = b.likesCount * 3 + b.commentsCount * 4 + b.viewsCount * 0.2;
        const scoreA = a.likesCount * 3 + a.commentsCount * 4 + a.viewsCount * 0.2;
        if (Math.abs(scoreB - scoreA) > 0.1) return scoreB - scoreA;
        return b.createdAtMs - a.createdAtMs;
      });
    }
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchDiscoverVideoById(
  videoId: string,
  currentUid: string
): Promise<DiscoverVideo | null> {
  if (!videoId) return null;
  try {
    const [snap, likeSnap, saveSnap] = await Promise.all([
      getDoc(doc(db, 'discover_videos', videoId)),
      currentUid
        ? getDoc(doc(db, 'discover_video_likes', buildDiscoverVideoLikeId(videoId, currentUid))).catch(
            () => null
          )
        : Promise.resolve(null),
      currentUid
        ? getDoc(doc(db, 'discover_video_saves', buildDiscoverVideoSaveId(videoId, currentUid))).catch(
            () => null
          )
        : Promise.resolve(null),
    ]);
    if (!snap.exists()) return null;
    const likedSet = likeSnap && likeSnap.exists() ? new Set([videoId]) : new Set<string>();
    const savedSet = saveSnap && saveSnap.exists() ? new Set([videoId]) : new Set<string>();
    return mapDocToDiscoverVideo(snap.id, snap.data(), likedSet, savedSet);
  } catch {
    return null;
  }
}

export async function fetchSavedDiscoverVideos(uid: string): Promise<DiscoverVideo[]> {
  if (!uid) return [];
  try {
    const [savesSnap, likesSnap] = await Promise.all([
      getDocs(query(collection(db, 'discover_video_saves'), where('uid', '==', uid), limit(60))),
      getDocs(query(collection(db, 'discover_video_likes'), where('uid', '==', uid), limit(150))).catch(
        () => null
      ),
    ]);
    const videoIds = savesSnap.docs
      .map((d) => String(d.data().videoId || ''))
      .filter(Boolean)
      .slice(0, 40);
    if (videoIds.length === 0) return [];
    const savedSet = new Set(videoIds);
    const likedSet = new Set<string>();
    likesSnap?.docs.forEach((d) => {
      const vid = d.data().videoId;
      if (typeof vid === 'string') likedSet.add(vid);
    });
    const docs = await Promise.all(
      videoIds.map((vid) => getDoc(doc(db, 'discover_videos', vid)).catch(() => null))
    );
    return docs
      .filter((s): s is NonNullable<typeof s> => Boolean(s && s.exists()))
      .map((s) =>
        mapDocToDiscoverVideo(s.id, s.data() as Record<string, unknown>, likedSet, savedSet)
      )
      .filter((v) => v.status === 'published')
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function toggleLikeDiscoverVideo(params: {
  videoId: string;
  actor: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
  };
}): Promise<{ isLiked: boolean; likesCount: number }> {
  const { videoId, actor } = params;
  const likeId = buildDiscoverVideoLikeId(videoId, actor.uid);
  const path = `discover_video_likes/${likeId}`;
  try {
    let videoAuthorUid = '';
    let videoCaption = '';
    const res = await runTransaction(db, async (tx) => {
      const likeRef = doc(db, 'discover_video_likes', likeId);
      const videoRef = doc(db, 'discover_videos', videoId);
      const [likeSnap, videoSnap] = await Promise.all([tx.get(likeRef), tx.get(videoRef)]);
      if (!videoSnap.exists()) throw new Error('Video no longer exists.');
      const vData = videoSnap.data();
      videoAuthorUid = String(vData.authorUid || '');
      videoCaption = String(vData.caption || 'your video');
      const prev = Math.max(0, Number(vData.likesCount) || 0);
      if (likeSnap.exists()) {
        const nextLikes = Math.max(0, prev - 1);
        tx.delete(likeRef);
        tx.update(videoRef, { likesCount: nextLikes, updatedAt: serverTimestamp() });
        return { isLiked: false, likesCount: nextLikes };
      }
      const nextLikes = prev + 1;
      tx.set(likeRef, { id: likeId, videoId, uid: actor.uid, createdAt: serverTimestamp() });
      tx.update(videoRef, { likesCount: nextLikes, updatedAt: serverTimestamp() });
      return { isLiked: true, likesCount: nextLikes };
    });
    if (res.isLiked && videoAuthorUid && videoAuthorUid !== actor.uid) {
      void createDiscoverNotification({
        recipientUid: videoAuthorUid,
        actorUid: actor.uid,
        actorName: actor.name,
        actorUsername: actor.username,
        actorAvatarUrl: actor.avatar,
        actorAvatarColor: actor.avatarColor,
        type: 'like',
        targetId: videoId,
        targetKind: 'video',
        previewText: videoCaption,
      });
    }
    return res;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function toggleSaveDiscoverVideo(
  videoId: string,
  uid: string
): Promise<{ isSaved: boolean; savesCount: number }> {
  const saveId = buildDiscoverVideoSaveId(videoId, uid);
  const path = `discover_video_saves/${saveId}`;
  try {
    return await runTransaction(db, async (tx) => {
      const saveRef = doc(db, 'discover_video_saves', saveId);
      const videoRef = doc(db, 'discover_videos', videoId);
      const [saveSnap, videoSnap] = await Promise.all([tx.get(saveRef), tx.get(videoRef)]);
      if (!videoSnap.exists()) throw new Error('Video no longer exists.');
      const prevSaves = Math.max(0, Number(videoSnap.data().savesCount) || 0);
      if (saveSnap.exists()) {
        const nextSaves = Math.max(0, prevSaves - 1);
        tx.delete(saveRef);
        tx.update(videoRef, { savesCount: nextSaves, updatedAt: serverTimestamp() });
        return { isSaved: false, savesCount: nextSaves };
      }
      const nextSaves = prevSaves + 1;
      tx.set(saveRef, {
        id: saveId,
        videoId,
        uid,
        createdAt: serverTimestamp(),
      });
      tx.update(videoRef, { savesCount: nextSaves, updatedAt: serverTimestamp() });
      return { isSaved: true, savesCount: nextSaves };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

const recordedVideoViewKeys = new Set<string>();

export async function recordUniqueVideoView(
  videoId: string,
  uid?: string
): Promise<number | null> {
  const viewerUid = uid || auth.currentUser?.uid || '';
  if (!videoId || !viewerUid) return null;
  const viewId = buildDiscoverVideoViewId(videoId, viewerUid);
  if (recordedVideoViewKeys.has(viewId)) return null;
  recordedVideoViewKeys.add(viewId);
  try {
    return await runTransaction(db, async (tx) => {
      const viewRef = doc(db, 'discover_video_views', viewId);
      const videoRef = doc(db, 'discover_videos', videoId);
      const [viewSnap, videoSnap] = await Promise.all([tx.get(viewRef), tx.get(videoRef)]);
      if (!videoSnap.exists()) return null;
      const prevViews = Math.max(0, Number(videoSnap.data().viewsCount) || 0);
      if (viewSnap.exists()) return prevViews;
      const nextViews = prevViews + 1;
      tx.set(viewRef, {
        id: viewId,
        targetId: videoId,
        uid: viewerUid,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp(),
      });
      tx.update(videoRef, { viewsCount: nextViews, updatedAt: serverTimestamp() });
      return nextViews;
    });
  } catch {
    return null;
  }
}

export async function incrementVideoView(videoId: string, uid?: string): Promise<number | null> {
  return recordUniqueVideoView(videoId, uid);
}

export async function updateOwnDiscoverVideo(params: {
  videoId: string;
  caption?: string;
  category?: string;
  visibility?: 'public' | 'followers';
  commentsDisabled?: boolean;
}): Promise<{
  caption?: string;
  category?: string;
  tags?: string[];
  taggedUids?: string[];
  taggedUsernames?: string[];
  visibility?: 'public' | 'followers';
  commentsDisabled?: boolean;
  editedAtMs: number;
}> {
  const path = `discover_videos/${params.videoId}`;
  const editedAtMs = Date.now();
  const patch: Record<string, unknown> = {
    editedAtMs,
    updatedAt: serverTimestamp(),
  };
  const out: {
    caption?: string;
    category?: string;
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
  if (typeof params.category === 'string' && params.category.trim()) {
    patch.category = params.category.trim().slice(0, 32);
    out.category = String(patch.category);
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
    await updateDoc(doc(db, 'discover_videos', params.videoId), patch);
    return out;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function incrementVideoShare(params: {
  videoId: string;
  actor: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
  };
}): Promise<number> {
  const { videoId, actor } = params;
  const videoRef = doc(db, 'discover_videos', videoId);
  try {
    const snap = await getDoc(videoRef);
    if (!snap.exists()) return 0;
    const d = snap.data();
    const nextShares = Math.max(0, Number(d.sharesCount) || 0) + 1;
    await updateDoc(videoRef, {
      sharesCount: nextShares,
      updatedAt: serverTimestamp(),
    });
    if (typeof d.authorUid === 'string' && d.authorUid !== actor.uid) {
      void createDiscoverNotification({
        recipientUid: d.authorUid,
        actorUid: actor.uid,
        actorName: actor.name,
        actorUsername: actor.username,
        actorAvatarUrl: actor.avatar,
        actorAvatarColor: actor.avatarColor,
        type: 'share',
        targetId: videoId,
        targetKind: 'video',
        previewText: String(d.caption || 'Shared your Reel'),
      });
    }
    return nextShares;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `discover_videos/${videoId}`);
  }
}

export async function fetchVideoComments(
  videoId: string,
  pageSize = 60,
  currentUid?: string
): Promise<DiscoverVideoComment[]> {
  if (!videoId) return [];
  const path = `discover_videos/${videoId}/comments`;
  try {
    const [snap, likedCommentsSnap] = await Promise.all([
      getDocs(query(collection(db, 'discover_videos', videoId, 'comments'), limit(pageSize))),
      currentUid
        ? getDocs(
            query(
              collection(db, 'discover_video_comment_likes'),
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
          videoId: String(c.videoId || videoId),
          authorUid: String(c.authorUid || ''),
          authorName: String(c.authorName || 'User'),
          authorUsername: rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`,
          authorAvatarUrl:
            typeof c.authorAvatarUrl === 'string' && c.authorAvatarUrl ? c.authorAvatarUrl : undefined,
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
          createdAtText: formatDiscoverTimeAgo(createdAtMs),
        } as DiscoverVideoComment;
      })
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addDiscoverVideoComment(params: {
  videoId: string;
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
}): Promise<DiscoverVideoComment> {
  const cleanText = params.text.trim().slice(0, 500);
  if (!cleanText) throw new Error('Comment cannot be empty.');
  const nowMs = Date.now();
  const commentId = `dvc_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `discover_videos/${params.videoId}/comments/${commentId}`;
  const rawHandle = params.author.username.trim() || '@user';
  const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;

  const commentDoc: Record<string, unknown> = {
    id: commentId,
    videoId: params.videoId,
    authorUid: params.author.uid,
    authorName: (params.author.name || 'User').slice(0, 60),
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
    let videoAuthorUid = '';
    await runTransaction(db, async (tx) => {
      const videoRef = doc(db, 'discover_videos', params.videoId);
      const videoSnap = await tx.get(videoRef);
      if (!videoSnap.exists()) throw new Error('Reel no longer exists.');
      const vData = videoSnap.data();
      if (Boolean(vData.commentsDisabled)) {
        throw new Error('Comments are disabled for this Reel.');
      }
      videoAuthorUid = String(vData.authorUid || '');
      const nextComments = Math.max(0, Number(vData.commentsCount) || 0) + 1;
      tx.set(doc(db, 'discover_videos', params.videoId, 'comments', commentId), commentDoc);
      tx.update(videoRef, { commentsCount: nextComments, updatedAt: serverTimestamp() });
    });

    const recipientUid =
      params.parentCommentId && params.replyToAuthorUid ? params.replyToAuthorUid : videoAuthorUid;
    if (recipientUid && recipientUid !== params.author.uid) {
      void createDiscoverNotification({
        recipientUid,
        actorUid: params.author.uid,
        actorName: params.author.name,
        actorUsername: authorUsername,
        actorAvatarUrl: params.author.avatar,
        actorAvatarColor: params.author.avatarColor,
        type: params.parentCommentId ? 'reply' : 'comment',
        targetId: params.videoId,
        targetKind: 'video',
        previewText: cleanText,
      });
    }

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
              targetId: params.videoId,
              targetKind: 'video',
              previewText: cleanText,
            });
          }
        }
      })
      .catch(() => {});

    return {
      id: commentId,
      videoId: params.videoId,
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
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleLikeVideoComment(
  videoId: string,
  commentId: string,
  uid: string
): Promise<{ isLiked: boolean; likesCount: number }> {
  if (!videoId || !commentId || !uid) throw new Error('Invalid comment reference.');
  const likeId = buildDiscoverVideoCommentLikeId(commentId, uid);
  const path = `discover_video_comment_likes/${likeId}`;
  try {
    return await runTransaction(db, async (tx) => {
      const likeRef = doc(db, 'discover_video_comment_likes', likeId);
      const commentRef = doc(db, 'discover_videos', videoId, 'comments', commentId);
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
        parentId: videoId,
        commentId,
        uid,
        createdAt: serverTimestamp(),
      });
      tx.update(commentRef, { likesCount: nextLikes });
      return { isLiked: true, likesCount: nextLikes };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteVideoComment(videoId: string, commentId: string): Promise<number> {
  if (!videoId || !commentId) return 0;
  const path = `discover_videos/${videoId}/comments/${commentId}`;
  try {
    return await runTransaction(db, async (tx) => {
      const videoRef = doc(db, 'discover_videos', videoId);
      const commentRef = doc(db, 'discover_videos', videoId, 'comments', commentId);
      const [videoSnap, commentSnap] = await Promise.all([tx.get(videoRef), tx.get(commentRef)]);
      if (commentSnap.exists()) {
        tx.delete(commentRef);
      }
      if (!videoSnap.exists()) return 0;
      const nextComments = Math.max(0, (Number(videoSnap.data().commentsCount) || 0) - 1);
      tx.update(videoRef, { commentsCount: nextComments, updatedAt: serverTimestamp() });
      return nextComments;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteOwnOrAdminDiscoverVideo(videoId: string): Promise<void> {
  const path = `discover_videos/${videoId}`;
  try {
    const videoRef = doc(db, 'discover_videos', videoId);
    const snap = await getDoc(videoRef);
    if (snap.exists()) {
      const data = snap.data();
      const authorUid = String(data.authorUid || '');
      const videoUrl = String(data.videoUrl || '');
      const thumbnailUrl = String(data.thumbnailUrl || '');

      if (videoUrl) {
        await deleteMediaAssetByUrl(videoUrl).catch(() => {});
      }
      if (thumbnailUrl) {
        await deleteMediaAssetByUrl(thumbnailUrl).catch(() => {});
      }

      await deleteDoc(videoRef);

      if (authorUid) {
        const profRef = doc(db, 'discover_profiles', authorUid);
        const profSnap = await getDoc(profRef).catch(() => null);
        if (profSnap && profSnap.exists()) {
          const prev = Math.max(0, Number(profSnap.data().postsCount) || 0);
          await updateDoc(profRef, {
            postsCount: Math.max(0, prev - 1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
    } else {
      await deleteDoc(videoRef);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchAdminDiscoverVideos(maxCount = 80): Promise<DiscoverVideo[]> {
  try {
    const snap = await getDocs(query(collection(db, 'discover_videos'), limit(maxCount)));
    return snap.docs
      .map((d) => mapDocToDiscoverVideo(d.id, d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'discover_videos');
  }
}

export async function updateDiscoverVideoAdmin(
  videoId: string,
  patch: { status?: 'published' | 'hidden' | 'removed'; featured?: boolean }
): Promise<void> {
  const path = `discover_videos/${videoId}`;
  try {
    await updateDoc(doc(db, 'discover_videos', videoId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
