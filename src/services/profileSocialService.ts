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
  DiscoverPost,
  DiscoverVideo,
  SpotifyTrackAttachment,
  StoryHighlight,
  StoryHighlightSlide,
} from '../types';
import { formatDiscoverTimeAgo } from './discoverSocialExtrasService';
import {
  MEDIA_UPLOAD_LIMITS_MB,
  sanitizeUploadFileName,
  startResumableStorageUpload,
  validateMediaUpload,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from './resumableMediaUpload';

function toMs(val: unknown): number {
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

function formatRelTime(ms: number): string {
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

export function buildProfileRepostId(uid: string, postId: string): string {
  return `pr_${uid}_${postId}`;
}

export async function uploadProfileCoverMedia(
  uid: string,
  file: File,
  options?: {
    onProgress?: (pct: number) => void;
    onDetailedProgress?: (progress: ResumableUploadProgress) => void;
    onTaskCreated?: (controller: ResumableUploadController) => void;
  }
): Promise<string> {
  if (!uid || !auth.currentUser) throw new Error('Authentication required.');
  const validation = validateMediaUpload({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    category: 'cover_photo',
    maxSizeMbOverride: MEDIA_UPLOAD_LIMITS_MB.COVER_PHOTO_MAX,
    ownerUid: uid,
    currentAuthUid: auth.currentUser.uid,
  });
  if (!validation.ok) {
    throw new Error(validation.error || 'Cover photo failed upload validation.');
  }
  const safeName = sanitizeUploadFileName(file.name, 'cover.jpg');
  const path = `discover_covers/${uid}/cover_${Date.now()}_${safeName}`;
  const result = await startResumableStorageUpload({
    storagePath: path,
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

export async function uploadHighlightSlideMedia(
  uid: string,
  highlightId: string,
  file: File,
  options?: {
    onProgress?: (pct: number) => void;
    onDetailedProgress?: (progress: ResumableUploadProgress) => void;
    onTaskCreated?: (controller: ResumableUploadController) => void;
  }
): Promise<{ mediaUrl: string; mediaType: 'image' | 'video' }> {
  if (!uid || !auth.currentUser) throw new Error('Authentication required.');
  const isVideo =
    file.type.startsWith('video/') ||
    /\.(mp4|m4v|webm|mov|mkv|ogv|ogg|3gp|3g2|avi|mpeg|mpg)$/i.test(file.name || '');

  const validation = validateMediaUpload({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    category: isVideo ? 'highlight_video' : 'highlight_photo',
    maxSizeMbOverride: isVideo
      ? MEDIA_UPLOAD_LIMITS_MB.HIGHLIGHT_VIDEO_MAX
      : MEDIA_UPLOAD_LIMITS_MB.PHOTO_MAX,
    ownerUid: uid,
    currentAuthUid: auth.currentUser.uid,
  });
  if (!validation.ok) {
    throw new Error(validation.error || 'Highlight media failed validation.');
  }

  const safeName = sanitizeUploadFileName(file.name, isVideo ? 'highlight.mp4' : 'highlight.jpg');
  const path = `discover_media/${uid}/hl_${highlightId}/${Date.now()}_${safeName}`;
  const result = await startResumableStorageUpload({
    storagePath: path,
    file,
    fileName: safeName,
    contentType: validation.normalizedMimeType || (isVideo ? 'video/mp4' : 'image/jpeg'),
    ownerUid: uid,
    onTaskCreated: options?.onTaskCreated,
    onProgress: (prog) => {
      options?.onProgress?.(prog.percent);
      options?.onDetailedProgress?.(prog);
    },
  });
  return { mediaUrl: result.downloadUrl, mediaType: isVideo ? 'video' : 'image' };
}

function normalizeHighlightDoc(id: string, d: Record<string, unknown>): StoryHighlight {
  const slidesRaw = Array.isArray(d.slides) ? d.slides : [];
  const slides: StoryHighlightSlide[] = slidesRaw
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s) => ({
      id: String(s.id || `hls_${Math.random().toString(36).slice(2, 8)}`),
      mediaUrl: String(s.mediaUrl || ''),
      mediaType: (s.mediaType === 'video' ? 'video' : 'image') as 'image' | 'video',
      caption: typeof s.caption === 'string' && s.caption ? s.caption : undefined,
      createdAtMs: typeof s.createdAtMs === 'number' ? s.createdAtMs : Date.now(),
    }))
    .filter((s) => Boolean(s.mediaUrl))
    .slice(0, 20);

  return {
    id: String(d.id || id),
    uid: String(d.uid || ''),
    title: String(d.title || 'Highlight').slice(0, 32),
    coverUrl: String(d.coverUrl || slides[0]?.mediaUrl || ''),
    slides,
    createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : toMs(d.createdAt),
    updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : toMs(d.updatedAt),
  };
}

export async function fetchUserHighlights(uid: string): Promise<StoryHighlight[]> {
  if (!uid) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'profile_highlights'), where('uid', '==', uid), limit(24))
    );
    return snap.docs
      .map((d) => normalizeHighlightDoc(d.id, d.data()))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (err) {
    console.warn('Fetch highlights fallback:', err);
    return [];
  }
}

export async function createProfileHighlight(params: {
  uid: string;
  title: string;
  coverFile?: File | null;
  coverUrl?: string;
  initialSlides?: StoryHighlightSlide[];
}): Promise<StoryHighlight> {
  if (!params.uid || !auth.currentUser) throw new Error('Authentication required.');
  const nowMs = Date.now();
  const highlightId = `hl_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
  const cleanTitle = params.title.trim().slice(0, 32) || 'Highlights';

  let slides = (params.initialSlides || []).slice(0, 20);
  let coverUrl = (params.coverUrl || '').trim();

  if (params.coverFile) {
    const uploaded = await uploadHighlightSlideMedia(params.uid, highlightId, params.coverFile);
    coverUrl = uploaded.mediaUrl;
    if (slides.length === 0) {
      slides = [
        {
          id: `hls_${nowMs}`,
          mediaUrl: uploaded.mediaUrl,
          mediaType: uploaded.mediaType,
          createdAtMs: nowMs,
        },
      ];
    }
  }
  if (!coverUrl && slides[0]?.mediaUrl) {
    coverUrl = slides[0].mediaUrl;
  }

  const payload: Record<string, unknown> = {
    id: highlightId,
    uid: params.uid,
    title: cleanTitle,
    coverUrl: coverUrl.slice(0, 350000),
    slides,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'profile_highlights', highlightId), payload);
    return normalizeHighlightDoc(highlightId, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `profile_highlights/${highlightId}`);
  }
}

export async function updateProfileHighlight(params: {
  highlightId: string;
  uid: string;
  title?: string;
  coverUrl?: string;
  slides?: StoryHighlightSlide[];
}): Promise<void> {
  if (!params.highlightId || !params.uid) return;
  const payload: Record<string, unknown> = {
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };
  if (typeof params.title === 'string') {
    payload.title = params.title.trim().slice(0, 32) || 'Highlights';
  }
  if (typeof params.coverUrl === 'string') {
    payload.coverUrl = params.coverUrl.slice(0, 350000);
  }
  if (Array.isArray(params.slides)) {
    payload.slides = params.slides.slice(0, 20);
  }
  try {
    await updateDoc(doc(db, 'profile_highlights', params.highlightId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `profile_highlights/${params.highlightId}`);
  }
}

export async function deleteProfileHighlight(highlightId: string): Promise<void> {
  if (!highlightId) return;
  try {
    await deleteDoc(doc(db, 'profile_highlights', highlightId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `profile_highlights/${highlightId}`);
  }
}

export async function fetchRepostedPostIdsForUser(uid: string): Promise<Set<string>> {
  if (!uid) return new Set();
  try {
    const snap = await getDocs(
      query(collection(db, 'profile_reposts'), where('uid', '==', uid), limit(250))
    );
    const set = new Set<string>();
    snap.docs.forEach((d) => {
      const pid = d.data().postId;
      if (typeof pid === 'string' && pid) set.add(pid);
    });
    return set;
  } catch {
    return new Set();
  }
}

export async function toggleRepostDiscoverPost(
  postId: string,
  authorUid: string,
  uid: string
): Promise<{ isReposted: boolean; repostsCount: number }> {
  if (!postId || !uid) throw new Error('Invalid post or user.');
  const repostId = buildProfileRepostId(uid, postId);
  try {
    return await runTransaction(db, async (tx) => {
      const repostRef = doc(db, 'profile_reposts', repostId);
      const postRef = doc(db, 'discover_posts', postId);
      const [repostSnap, postSnap] = await Promise.all([tx.get(repostRef), tx.get(postRef)]);
      if (!postSnap.exists()) {
        throw new Error('Post no longer exists.');
      }
      const pData = postSnap.data();
      const prevCount = Math.max(0, Number(pData.repostsCount) || 0);
      if (repostSnap.exists()) {
        const nextCount = Math.max(0, prevCount - 1);
        tx.delete(repostRef);
        tx.update(postRef, {
          repostsCount: nextCount,
          updatedAt: serverTimestamp(),
        });
        return { isReposted: false, repostsCount: nextCount };
      } else {
        const nextCount = prevCount + 1;
        tx.set(repostRef, {
          id: repostId,
          uid,
          postId,
          authorUid,
          createdAtMs: Date.now(),
          createdAt: serverTimestamp(),
        });
        tx.update(postRef, {
          repostsCount: nextCount,
          updatedAt: serverTimestamp(),
        });
        return { isReposted: true, repostsCount: nextCount };
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `profile_reposts/${repostId}`);
  }
}

function hydratePostRecord(
  id: string,
  d: Record<string, unknown>,
  likedSet: Set<string>,
  repostedSet: Set<string>
): DiscoverPost {
  const createdAtMs = typeof d.createdAtMs === 'number' ? d.createdAtMs : toMs(d.createdAt);
  const rawHandle = String(d.authorUsername || '@user');
  const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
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
    spotifyTrack:
      d.spotifyTrack && typeof d.spotifyTrack === 'object'
        ? (d.spotifyTrack as SpotifyTrackAttachment)
        : undefined,
    visibility: d.visibility === 'followers' ? 'followers' : 'public',
    status: d.status === 'hidden' || d.status === 'removed' ? d.status : 'published',
    likesCount: Math.max(0, Number(d.likesCount) || 0),
    commentsCount: Math.max(0, Number(d.commentsCount) || 0),
    sharesCount: Math.max(0, Number(d.sharesCount) || 0),
    repostsCount: Math.max(0, Number(d.repostsCount) || 0),
    viewsCount: Math.max(0, Number(d.viewsCount) || 0),
    savesCount: Math.max(0, Number(d.savesCount) || 0),
    commentsDisabled: Boolean(d.commentsDisabled),
    trendingScore: typeof d.trendingScore === 'number' ? d.trendingScore : 0,
    createdAtMs,
    createdAtText: formatRelTime(createdAtMs),
    isLiked: likedSet.has(String(d.id || id)),
    isReposted: repostedSet.has(String(d.id || id)),
  };
}

export async function fetchUserDiscoverVideos(params: {
  targetUid: string;
  currentUid: string;
  isApprovedFollower: boolean;
  isPrivateAccount: boolean;
  pageSize?: number;
}): Promise<DiscoverVideo[]> {
  if (!params.targetUid) return [];
  const isOwner = params.targetUid === params.currentUid;
  if (params.isPrivateAccount && !isOwner && !params.isApprovedFollower) {
    return [];
  }
  try {
    const q = isOwner
      ? query(
          collection(db, 'discover_videos'),
          where('authorUid', '==', params.targetUid),
          where('status', '==', 'published'),
          limit(params.pageSize || 24)
        )
      : query(
          collection(db, 'discover_videos'),
          where('authorUid', '==', params.targetUid),
          where('status', '==', 'published'),
          where('visibility', '==', 'public'),
          limit(params.pageSize || 24)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        const createdAtMs = typeof d.createdAtMs === 'number' ? d.createdAtMs : toMs(d.createdAt);
        const rawHandle = String(d.authorUsername || '@user');
        return {
          id: String(d.id || docSnap.id),
          authorUid: String(d.authorUid || ''),
          authorName: String(d.authorName || 'Creator'),
          authorUsername: rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`,
          authorAvatarUrl:
            typeof d.authorAvatarUrl === 'string' && d.authorAvatarUrl ? d.authorAvatarUrl : undefined,
          authorAvatarColor: String(d.authorAvatarColor || '#00A884'),
          authorVerified: Boolean(d.authorVerified),
          videoUrl: String(d.videoUrl || ''),
          thumbnailUrl:
            typeof d.thumbnailUrl === 'string' && d.thumbnailUrl ? d.thumbnailUrl : undefined,
          caption: String(d.caption || ''),
          category: String(d.category || 'Entertainment'),
          tags: Array.isArray(d.tags) ? d.tags.map(String).slice(0, 15) : [],
          durationSec: Math.max(0, Number(d.durationSec) || 0),
          visibility: (d.visibility === 'followers' ? 'followers' : 'public') as 'public' | 'followers',
          status: 'published' as const,
          featured: Boolean(d.featured),
          viewsCount: Math.max(0, Number(d.viewsCount) || 0),
          likesCount: Math.max(0, Number(d.likesCount) || 0),
          commentsCount: Math.max(0, Number(d.commentsCount) || 0),
          sharesCount: Math.max(0, Number(d.sharesCount) || 0),
          createdAtMs,
          createdAtText: formatDiscoverTimeAgo(createdAtMs),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    console.warn('User reels load fallback:', err);
    return [];
  }
}

export async function fetchUserTaggedPosts(params: {
  targetUid: string;
  currentUid: string;
  isApprovedFollower: boolean;
  isPrivateAccount: boolean;
  blockedUids?: Set<string>;
  blockedByPeerUids?: Set<string>;
  pageSize?: number;
}): Promise<DiscoverPost[]> {
  if (!params.targetUid) return [];
  const isOwner = params.targetUid === params.currentUid;
  if (params.isPrivateAccount && !isOwner && !params.isApprovedFollower) {
    return [];
  }
  try {
    const [snap, likesSnap, repostSet] = await Promise.all([
      getDocs(
        query(
          collection(db, 'discover_posts'),
          where('taggedUids', 'array-contains', params.targetUid),
          where('status', '==', 'published'),
          where('visibility', '==', 'public'),
          limit(params.pageSize || 24)
        )
      ),
      params.currentUid
        ? getDocs(
            query(
              collection(db, 'discover_post_likes'),
              where('uid', '==', params.currentUid),
              limit(200)
            )
          ).catch(() => null)
        : Promise.resolve(null),
      fetchRepostedPostIdsForUser(params.currentUid),
    ]);

    const likedSet = new Set<string>();
    likesSnap?.docs.forEach((d) => {
      const pid = d.data().postId;
      if (typeof pid === 'string') likedSet.add(pid);
    });

    return snap.docs
      .map((d) => hydratePostRecord(d.id, d.data(), likedSet, repostSet))
      .filter((p) => {
        if (params.blockedUids?.has(p.authorUid) || params.blockedByPeerUids?.has(p.authorUid)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    console.warn('Tagged posts load fallback:', err);
    return [];
  }
}

export async function fetchUserRepostedPosts(params: {
  targetUid: string;
  currentUid: string;
  isApprovedFollower: boolean;
  isPrivateAccount: boolean;
  blockedUids?: Set<string>;
  blockedByPeerUids?: Set<string>;
}): Promise<DiscoverPost[]> {
  if (!params.targetUid) return [];
  const isOwner = params.targetUid === params.currentUid;
  if (params.isPrivateAccount && !isOwner && !params.isApprovedFollower) {
    return [];
  }
  try {
    const [repostSnap, likesSnap, myReposts] = await Promise.all([
      getDocs(
        query(collection(db, 'profile_reposts'), where('uid', '==', params.targetUid), limit(24))
      ),
      params.currentUid
        ? getDocs(
            query(
              collection(db, 'discover_post_likes'),
              where('uid', '==', params.currentUid),
              limit(200)
            )
          ).catch(() => null)
        : Promise.resolve(null),
      fetchRepostedPostIdsForUser(params.currentUid),
    ]);

    const likedSet = new Set<string>();
    likesSnap?.docs.forEach((d) => {
      const pid = d.data().postId;
      if (typeof pid === 'string') likedSet.add(pid);
    });

    const orderedPostIds = repostSnap.docs
      .map((d) => ({
        postId: String(d.data().postId || ''),
        createdAtMs:
          typeof d.data().createdAtMs === 'number' ? d.data().createdAtMs : toMs(d.data().createdAt),
      }))
      .filter((r) => Boolean(r.postId))
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 20);

    const postSnaps = await Promise.all(
      orderedPostIds.map((item) =>
        getDoc(doc(db, 'discover_posts', item.postId)).catch(() => null)
      )
    );

    const results: DiscoverPost[] = [];
    postSnaps.forEach((pSnap) => {
      if (!pSnap || !pSnap.exists()) return;
      const d = pSnap.data();
      if (d.status !== 'published') return;
      if (d.visibility !== 'public' && d.authorUid !== params.currentUid) return;
      const post = hydratePostRecord(pSnap.id, d, likedSet, myReposts);
      if (
        params.blockedUids?.has(post.authorUid) ||
        params.blockedByPeerUids?.has(post.authorUid)
      ) {
        return;
      }
      results.push(post);
    });
    return results;
  } catch (err) {
    console.warn('Reposted posts load fallback:', err);
    return [];
  }
}

export async function removeFollowerEdge(
  followerUid: string,
  currentUid: string
): Promise<boolean> {
  if (!followerUid || !currentUid || followerUid === currentUid) return false;
  const edgeId = `df_${followerUid}_${currentUid}`;
  try {
    const edgeRef = doc(db, 'discover_follows', edgeId);
    const snap = await getDoc(edgeRef);
    if (!snap.exists()) return false;
    const wasAccepted = snap.data().status === 'accepted';
    await deleteDoc(edgeRef);
    if (wasAccepted) {
      const meRef = doc(db, 'discover_profiles', currentUid);
      const followerRef = doc(db, 'discover_profiles', followerUid);
      await Promise.all([
        getDoc(meRef)
          .then((s) => {
            if (!s.exists()) return;
            const prev = Math.max(0, Number(s.data().followersCount) || 0);
            return updateDoc(meRef, {
              followersCount: Math.max(0, prev - 1),
              updatedAt: serverTimestamp(),
            });
          })
          .catch(() => {}),
        getDoc(followerRef)
          .then((s) => {
            if (!s.exists()) return;
            const prev = Math.max(0, Number(s.data().followingCount) || 0);
            return updateDoc(followerRef, {
              followingCount: Math.max(0, prev - 1),
              updatedAt: serverTimestamp(),
            });
          })
          .catch(() => {}),
      ]);
    }
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `discover_follows/${edgeId}`);
  }
}
