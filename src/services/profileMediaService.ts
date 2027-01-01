import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { deleteObject, ref } from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from '../firebase';
import type { DiscoverPost, DiscoverVideo } from '../types';
import {
  BYTES_PER_MB,
  formatBytesCompact,
  sanitizeUploadFileName,
  startResumableStorageUpload,
  validateMediaUpload,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from './resumableMediaUpload';
import { extractHashtags, resolveMentionedUsers } from './discoverService';
import { formatDiscoverTimeAgo } from './discoverSocialExtrasService';

/**
 * Profile-scoped Firebase-only upload limits (free-tier friendly).
 * No third-party video hosting (Cloudflare Stream, Bunny, Mux) is used.
 */
export const PROFILE_MEDIA_LIMITS_MB = {
  AVATAR: 5,
  PHOTO: 5,
  COVER: 5,
  REEL: 50,
  VIDEO_POST: 50,
  MAX_CAROUSEL_PHOTOS: 10,
} as const;

/**
 * Firebase Spark/free-tier reference quotas (reset/managed by Google Firebase).
 * These are informational guards — this app never upgrades billing automatically.
 */
export const FIREBASE_FREE_TIER_REFERENCE = {
  STORAGE_BYTES: 5 * 1024 * 1024 * 1024, // 5 GB
  DAILY_DOWNLOAD_BYTES: 1 * 1024 * 1024 * 1024, // 1 GB/day
} as const;

export type ProfileMediaVisibility = 'public' | 'followers' | 'private';

export interface ProfileMediaSlide {
  url: string;
  storagePath: string;
  type: 'image' | 'video';
  sizeBytes: number;
  width?: number;
  height?: number;
}

export interface ProfilePostRecord extends DiscoverPost {
  storagePath?: string;
  thumbnailUrl?: string;
  thumbnailPath?: string;
  location?: string;
  fileSizeBytes?: number;
  fileFingerprint?: string;
  mediaItems?: ProfileMediaSlide[];
  visibilityMode: ProfileMediaVisibility;
}

export interface ProfileVideoRecord extends DiscoverVideo {
  storagePath?: string;
  thumbnailPath?: string;
  location?: string;
  fileFingerprint?: string;
  visibilityMode: ProfileMediaVisibility;
}

export interface ProfileDraftItem {
  id: string;
  mode: 'post' | 'reel';
  caption: string;
  location: string;
  category: string;
  visibility: ProfileMediaVisibility;
  updatedAtMs: number;
  note?: string;
}

export interface ProfileQuotaSummary {
  storedBytes: number;
  storedLimitBytes: number;
  storedPercent: number;
  sessionDownloadBytes: number;
  dailyDownloadLimitBytes: number;
  downloadPercent: number;
  status: 'ok' | 'warning' | 'critical';
}

const FINGERPRINT_KEY_PREFIX = 'cwf_profile_fp_';
const DRAFT_KEY_PREFIX = 'cwf_profile_drafts_';
const BW_KEY_PREFIX = 'cwf_profile_bw_';
const activeFingerprints = new Set<string>();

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

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function trackProfileMediaBandwidth(uid: string, approxBytes: number): void {
  if (!uid || !Number.isFinite(approxBytes) || approxBytes <= 0 || typeof localStorage === 'undefined') {
    return;
  }
  try {
    const key = `${BW_KEY_PREFIX}${uid}`;
    const today = getTodayKey();
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as { day?: string; bytes?: number }) : {};
    const current = parsed.day === today ? Math.max(0, Number(parsed.bytes) || 0) : 0;
    localStorage.setItem(key, JSON.stringify({ day: today, bytes: current + Math.round(approxBytes) }));
  } catch {
    // ignore storage quota errors
  }
}

export function getProfileQuotaSummary(
  uid: string,
  posts: ProfilePostRecord[],
  reels: ProfileVideoRecord[],
  privateVideos: ProfileVideoRecord[]
): ProfileQuotaSummary {
  const seenIds = new Set<string>();
  let storedBytes = 0;

  for (const p of posts) {
    if (seenIds.has(p.id)) continue;
    seenIds.add(p.id);
    if (p.mediaItems && p.mediaItems.length > 0) {
      for (const m of p.mediaItems) storedBytes += Math.max(0, Number(m.sizeBytes) || 0);
    } else {
      storedBytes += Math.max(0, Number(p.fileSizeBytes) || 0);
    }
  }
  for (const r of [...reels, ...privateVideos]) {
    if (seenIds.has(r.id)) continue;
    seenIds.add(r.id);
    storedBytes += Math.max(0, Number(r.fileSizeBytes) || 0);
  }

  let sessionDownloadBytes = 0;
  if (uid && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(`${BW_KEY_PREFIX}${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { day?: string; bytes?: number };
        if (parsed.day === getTodayKey()) {
          sessionDownloadBytes = Math.max(0, Number(parsed.bytes) || 0);
        }
      }
    } catch {
      sessionDownloadBytes = 0;
    }
  }

  const storedPercent = Math.min(
    100,
    Math.round((storedBytes / FIREBASE_FREE_TIER_REFERENCE.STORAGE_BYTES) * 1000) / 10
  );
  const downloadPercent = Math.min(
    100,
    Math.round((sessionDownloadBytes / FIREBASE_FREE_TIER_REFERENCE.DAILY_DOWNLOAD_BYTES) * 1000) / 10
  );
  const maxPct = Math.max(storedPercent, downloadPercent);

  return {
    storedBytes,
    storedLimitBytes: FIREBASE_FREE_TIER_REFERENCE.STORAGE_BYTES,
    storedPercent,
    sessionDownloadBytes,
    dailyDownloadLimitBytes: FIREBASE_FREE_TIER_REFERENCE.DAILY_DOWNLOAD_BYTES,
    downloadPercent,
    status: maxPct >= 90 ? 'critical' : maxPct >= 75 ? 'warning' : 'ok',
  };
}

/**
 * Lightweight deterministic fingerprint for duplicate upload prevention.
 * Samples head + middle + tail slices for large videos so hashing stays instant.
 */
export async function computeFileFingerprint(file: File): Promise<string> {
  const meta = `${file.name.toLowerCase()}|${file.size}|${file.lastModified}|${file.type.toLowerCase()}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const chunkSize = 64 * 1024;
      const head = await file.slice(0, chunkSize).arrayBuffer();
      const midStart = Math.max(0, Math.floor(file.size / 2) - chunkSize / 2);
      const mid = file.size > chunkSize ? await file.slice(midStart, midStart + chunkSize).arrayBuffer() : new ArrayBuffer(0);
      const tailStart = Math.max(0, file.size - chunkSize);
      const tail = file.size > chunkSize * 2 ? await file.slice(tailStart, file.size).arrayBuffer() : new ArrayBuffer(0);
      const metaBytes = new TextEncoder().encode(meta);
      const combined = new Uint8Array(metaBytes.byteLength + head.byteLength + mid.byteLength + tail.byteLength);
      let offset = 0;
      combined.set(metaBytes, offset);
      offset += metaBytes.byteLength;
      combined.set(new Uint8Array(head), offset);
      offset += head.byteLength;
      combined.set(new Uint8Array(mid), offset);
      offset += mid.byteLength;
      combined.set(new Uint8Array(tail), offset);
      const digest = await crypto.subtle.digest('SHA-256', combined);
      return Array.from(new Uint8Array(digest))
        .slice(0, 16)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fallback below
  }
  return `fp_${file.size}_${file.lastModified}_${sanitizeUploadFileName(file.name, 'f').slice(0, 24)}`;
}

export function isRecentDuplicateFingerprint(uid: string, fingerprint: string): boolean {
  if (!fingerprint) return false;
  if (activeFingerprints.has(`${uid}:${fingerprint}`)) return true;
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(`${FINGERPRINT_KEY_PREFIX}${uid}`);
    if (!raw) return false;
    const list = JSON.parse(raw) as Array<{ fp: string; ts: number }>;
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return list.some((item) => item.fp === fingerprint && item.ts >= cutoff);
  } catch {
    return false;
  }
}

function recordUploadedFingerprint(uid: string, fingerprint: string): void {
  if (!uid || !fingerprint || typeof localStorage === 'undefined') return;
  try {
    const key = `${FINGERPRINT_KEY_PREFIX}${uid}`;
    const raw = localStorage.getItem(key);
    const prev = raw ? (JSON.parse(raw) as Array<{ fp: string; ts: number }>) : [];
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const next = [{ fp: fingerprint, ts: Date.now() }, ...prev.filter((i) => i.fp !== fingerprint && i.ts >= cutoff)].slice(0, 60);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore
  }
}

/**
 * Compresses an image file on the client before uploading to Firebase Storage
 * to save free-tier storage and bandwidth. Animated GIFs are kept intact.
 */
export async function compressImageFileForProfile(
  file: File,
  maxDim = 1440,
  quality = 0.8
): Promise<{ blob: Blob; contentType: string; fileName: string; width: number; height: number }> {
  if (file.type === 'image/gif') {
    return {
      blob: file,
      contentType: 'image/gif',
      fileName: sanitizeUploadFileName(file.name, 'image.gif'),
      width: 0,
      height: 0,
    };
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({
        blob: file,
        contentType: file.type || 'image/jpeg',
        fileName: sanitizeUploadFileName(file.name, 'photo.jpg'),
        width: 0,
        height: 0,
      });
    };
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.max(1, Math.round((h * maxDim) / w));
          w = maxDim;
        } else {
          w = Math.max(1, Math.round((w * maxDim) / h));
          h = maxDim;
        }
      }
      try {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            blob: file,
            contentType: file.type || 'image/jpeg',
            fileName: sanitizeUploadFileName(file.name, 'photo.jpg'),
            width: w,
            height: h,
          });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (blob && blob.size > 0 && (blob.size < file.size || file.size > PROFILE_MEDIA_LIMITS_MB.PHOTO * BYTES_PER_MB)) {
              const baseName = sanitizeUploadFileName(file.name, 'photo').replace(/\.[^.]+$/, '');
              resolve({
                blob,
                contentType: 'image/jpeg',
                fileName: `${baseName}.jpg`,
                width: w,
                height: h,
              });
            } else {
              resolve({
                blob: file,
                contentType: file.type || 'image/jpeg',
                fileName: sanitizeUploadFileName(file.name, 'photo.jpg'),
                width: w,
                height: h,
              });
            }
          },
          'image/jpeg',
          quality
        );
      } catch {
        resolve({
          blob: file,
          contentType: file.type || 'image/jpeg',
          fileName: sanitizeUploadFileName(file.name, 'photo.jpg'),
          width: w,
          height: h,
        });
      }
    };
    img.src = url;
  });
}

/**
 * Generates an optimized JPEG thumbnail and duration metadata from a local video file.
 */
export function captureProfileVideoThumbnail(
  file: File
): Promise<{ durationSec: number; thumbnailBlob: Blob | null; previewDataUrl: string | null }> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const objectUrl = URL.createObjectURL(file);
    let settled = false;

    const cleanup = (res: { durationSec: number; thumbnailBlob: Blob | null; previewDataUrl: string | null }) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(res);
    };

    const timer = window.setTimeout(() => cleanup({ durationSec: 0, thumbnailBlob: null, previewDataUrl: null }), 7000);

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      try {
        video.currentTime = Math.min(1.0, Math.max(0.05, (video.duration || 0) * 0.12));
      } catch {
        window.clearTimeout(timer);
        cleanup({ durationSec: dur, thumbnailBlob: null, previewDataUrl: null });
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      try {
        const w = Math.min(640, video.videoWidth || 480);
        const ratio = (video.videoHeight || 640) / Math.max(1, video.videoWidth || 480);
        const h = Math.max(160, Math.round(w * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup({ durationSec: dur, thumbnailBlob: null, previewDataUrl: null });
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        const previewDataUrl = canvas.toDataURL('image/jpeg', 0.65);
        canvas.toBlob(
          (blob) => cleanup({ durationSec: dur, thumbnailBlob: blob, previewDataUrl }),
          'image/jpeg',
          0.74
        );
      } catch {
        cleanup({ durationSec: dur, thumbnailBlob: null, previewDataUrl: null });
      }
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup({ durationSec: 0, thumbnailBlob: null, previewDataUrl: null });
    };

    video.src = objectUrl;
  });
}

export function validateProfileFile(
  file: File,
  kind: 'avatar' | 'photo' | 'cover' | 'reel' | 'video_post',
  uid: string
): { ok: boolean; normalizedMimeType: string; error?: string } {
  const maxMb =
    kind === 'avatar'
      ? PROFILE_MEDIA_LIMITS_MB.AVATAR
      : kind === 'photo'
        ? PROFILE_MEDIA_LIMITS_MB.PHOTO
        : kind === 'cover'
          ? PROFILE_MEDIA_LIMITS_MB.COVER
          : kind === 'reel'
            ? PROFILE_MEDIA_LIMITS_MB.REEL
            : PROFILE_MEDIA_LIMITS_MB.VIDEO_POST;

  const res = validateMediaUpload({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    category: kind === 'avatar' ? 'profile_photo' : kind === 'cover' ? 'cover_photo' : kind,
    maxSizeMbOverride: maxMb,
    ownerUid: uid,
    currentAuthUid: auth.currentUser?.uid ?? uid,
  });

  if (!res.ok) {
    return {
      ok: false,
      normalizedMimeType: res.normalizedMimeType,
      error: res.error || `File exceeds the ${maxMb} MB Profile free-tier limit.`,
    };
  }
  return { ok: true, normalizedMimeType: res.normalizedMimeType };
}

export async function uploadProfileAvatarCompressed(
  uid: string,
  file: File,
  options?: {
    onDetailedProgress?: (prog: ResumableUploadProgress) => void;
    onTaskCreated?: (ctrl: ResumableUploadController) => void;
  }
): Promise<{ downloadUrl: string; storagePath: string }> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Please sign in to upload your profile photo.');
  }
  const check = validateProfileFile(file, 'avatar', uid);
  if (!check.ok) throw new Error(check.error || 'Profile photo must be an image up to 5 MB.');

  const compressed = await compressImageFileForProfile(file, 512, 0.82);
  if (compressed.blob.size > PROFILE_MEDIA_LIMITS_MB.AVATAR * BYTES_PER_MB) {
    throw new Error(`Profile photo must be ${PROFILE_MEDIA_LIMITS_MB.AVATAR} MB or smaller.`);
  }

  const storagePath = `avatars/${uid}/${Date.now()}_${compressed.fileName}`;
  const res = await startResumableStorageUpload({
    storagePath,
    file: compressed.blob,
    fileName: compressed.fileName,
    contentType: compressed.contentType,
    ownerUid: uid,
    onTaskCreated: options?.onTaskCreated,
    onProgress: options?.onDetailedProgress,
  });
  return { downloadUrl: res.downloadUrl, storagePath: res.storagePath };
}

function hydrateProfilePost(
  id: string,
  d: Record<string, unknown>,
  likedSet: Set<string>,
  repostedSet: Set<string>,
  savedSet: Set<string>
): ProfilePostRecord {
  const createdAtMs = typeof d.createdAtMs === 'number' ? d.createdAtMs : toMillis(d.createdAt);
  const rawHandle = String(d.authorUsername || '@user');
  const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const rawVis = String(d.visibility || 'public');
  const visibilityMode: ProfileMediaVisibility =
    rawVis === 'private' ? 'private' : rawVis === 'followers' ? 'followers' : 'public';

  const mediaItemsRaw = Array.isArray(d.mediaItems) ? d.mediaItems : [];
  const mediaItems: ProfileMediaSlide[] = mediaItemsRaw
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object' && typeof m.url === 'string'))
    .map((m) => ({
      url: String(m.url),
      storagePath: String(m.storagePath || ''),
      type: m.type === 'video' ? 'video' : 'image',
      sizeBytes: Math.max(0, Number(m.sizeBytes) || 0),
      width: typeof m.width === 'number' ? m.width : undefined,
      height: typeof m.height === 'number' ? m.height : undefined,
    }));

  const postId = String(d.id || id);
  return {
    id: postId,
    authorUid: String(d.authorUid || ''),
    authorName: String(d.authorName || 'Chat User'),
    authorUsername,
    authorAvatarUrl: typeof d.authorAvatarUrl === 'string' && d.authorAvatarUrl ? d.authorAvatarUrl : undefined,
    authorAvatarColor: String(d.authorAvatarColor || '#00A884'),
    authorVerified: Boolean(d.authorVerified),
    caption: String(d.caption || ''),
    mediaUrl: typeof d.mediaUrl === 'string' && d.mediaUrl ? d.mediaUrl : mediaItems[0]?.url,
    mediaType: d.mediaType === 'video' ? 'video' : d.mediaType === 'image' || mediaItems.length > 0 ? 'image' : 'text',
    storagePath: typeof d.storagePath === 'string' && d.storagePath ? d.storagePath : undefined,
    thumbnailUrl: typeof d.thumbnailUrl === 'string' && d.thumbnailUrl ? d.thumbnailUrl : undefined,
    thumbnailPath: typeof d.thumbnailPath === 'string' && d.thumbnailPath ? d.thumbnailPath : undefined,
    location: typeof d.location === 'string' && d.location ? d.location : undefined,
    fileSizeBytes: typeof d.fileSizeBytes === 'number' ? d.fileSizeBytes : undefined,
    fileFingerprint: typeof d.fileFingerprint === 'string' ? d.fileFingerprint : undefined,
    mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
    tags: Array.isArray(d.tags) ? d.tags.map(String).slice(0, 15) : [],
    taggedUids: Array.isArray(d.taggedUids) ? d.taggedUids.map(String).slice(0, 15) : [],
    taggedUsernames: Array.isArray(d.taggedUsernames) ? d.taggedUsernames.map(String).slice(0, 15) : [],
    featured: Boolean(d.featured),
    commentsDisabled: Boolean(d.commentsDisabled),
    visibility: visibilityMode === 'followers' ? 'followers' : 'public',
    visibilityMode,
    status: d.status === 'hidden' || d.status === 'removed' ? d.status : 'published',
    viewsCount: Math.max(0, Number(d.viewsCount) || 0),
    likesCount: Math.max(0, Number(d.likesCount) || 0),
    commentsCount: Math.max(0, Number(d.commentsCount) || 0),
    sharesCount: Math.max(0, Number(d.sharesCount) || 0),
    repostsCount: Math.max(0, Number(d.repostsCount) || 0),
    savesCount: Math.max(0, Number(d.savesCount) || 0),
    trendingScore: typeof d.trendingScore === 'number' ? d.trendingScore : 0,
    editedAtMs: typeof d.editedAtMs === 'number' ? d.editedAtMs : undefined,
    createdAtMs,
    createdAtText: formatDiscoverTimeAgo(createdAtMs),
    isLiked: likedSet.has(postId),
    isReposted: repostedSet.has(postId),
    isSaved: savedSet.has(postId),
  };
}

function hydrateProfileVideo(
  id: string,
  d: Record<string, unknown>,
  likedSet: Set<string>,
  savedSet: Set<string>
): ProfileVideoRecord {
  const createdAtMs = typeof d.createdAtMs === 'number' ? d.createdAtMs : toMillis(d.createdAt);
  const rawHandle = String(d.authorUsername || '@user');
  const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const rawVis = String(d.visibility || 'public');
  const visibilityMode: ProfileMediaVisibility =
    rawVis === 'private' ? 'private' : rawVis === 'followers' ? 'followers' : 'public';
  const vidId = String(d.id || id);

  return {
    id: vidId,
    authorUid: String(d.authorUid || ''),
    authorName: String(d.authorName || 'Creator'),
    authorUsername,
    authorAvatarUrl: typeof d.authorAvatarUrl === 'string' && d.authorAvatarUrl ? d.authorAvatarUrl : undefined,
    authorAvatarColor: String(d.authorAvatarColor || '#00A884'),
    authorVerified: Boolean(d.authorVerified),
    caption: String(d.caption || ''),
    category: String(d.category || 'Entertainment'),
    videoUrl: String(d.videoUrl || ''),
    storagePath: typeof d.storagePath === 'string' && d.storagePath ? d.storagePath : undefined,
    thumbnailUrl: typeof d.thumbnailUrl === 'string' && d.thumbnailUrl ? d.thumbnailUrl : undefined,
    thumbnailPath: typeof d.thumbnailPath === 'string' && d.thumbnailPath ? d.thumbnailPath : undefined,
    location: typeof d.location === 'string' && d.location ? d.location : undefined,
    durationSec: Math.max(0, Number(d.durationSec) || 0),
    fileSizeBytes: typeof d.fileSizeBytes === 'number' ? d.fileSizeBytes : undefined,
    fileFingerprint: typeof d.fileFingerprint === 'string' ? d.fileFingerprint : undefined,
    tags: Array.isArray(d.tags) ? d.tags.map(String).slice(0, 15) : [],
    taggedUids: Array.isArray(d.taggedUids) ? d.taggedUids.map(String).slice(0, 15) : [],
    taggedUsernames: Array.isArray(d.taggedUsernames) ? d.taggedUsernames.map(String).slice(0, 15) : [],
    visibility: visibilityMode === 'followers' ? 'followers' : 'public',
    visibilityMode,
    status: d.status === 'hidden' || d.status === 'removed' ? d.status : 'published',
    featured: Boolean(d.featured),
    commentsDisabled: Boolean(d.commentsDisabled),
    viewsCount: Math.max(0, Number(d.viewsCount) || 0),
    likesCount: Math.max(0, Number(d.likesCount) || 0),
    commentsCount: Math.max(0, Number(d.commentsCount) || 0),
    sharesCount: Math.max(0, Number(d.sharesCount) || 0),
    savesCount: Math.max(0, Number(d.savesCount) || 0),
    editedAtMs: typeof d.editedAtMs === 'number' ? d.editedAtMs : undefined,
    createdAtMs,
    createdAtText: formatDiscoverTimeAgo(createdAtMs),
    isLiked: likedSet.has(vidId),
    isSaved: savedSet.has(vidId),
  };
}

export async function publishProfilePost(params: {
  author: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  caption: string;
  files: File[];
  coverFile?: File | null;
  location?: string;
  visibility: ProfileMediaVisibility;
  allowDuplicate?: boolean;
  onDetailedProgress?: (prog: ResumableUploadProgress) => void;
  onTaskCreated?: (ctrl: ResumableUploadController) => void;
}): Promise<ProfilePostRecord> {
  const { author, files, coverFile, visibility } = params;
  if (!auth.currentUser || auth.currentUser.uid !== author.uid) {
    throw new Error('Please sign in to publish a post.');
  }
  const cleanCaption = params.caption.trim().slice(0, 1500);
  const cleanLocation = (params.location || '').trim().slice(0, 80);
  if (!cleanCaption && files.length === 0) {
    throw new Error('Add a caption, photo, or video to publish.');
  }

  const hasVideo = files.some((f) => f.type.startsWith('video/') || /\.(mp4|m4v|webm|mov|mkv|ogv|ogg|3gp|3g2|avi|mpeg|mpg)$/i.test(f.name));
  if (hasVideo && files.length > 1) {
    throw new Error('Upload one video per post, or multiple photos for a carousel.');
  }
  if (!hasVideo && files.length > PROFILE_MEDIA_LIMITS_MB.MAX_CAROUSEL_PHOTOS) {
    throw new Error(`Maximum ${PROFILE_MEDIA_LIMITS_MB.MAX_CAROUSEL_PHOTOS} photos allowed per carousel post.`);
  }

  for (const f of files) {
    const check = validateProfileFile(f, hasVideo ? 'video_post' : 'photo', author.uid);
    if (!check.ok) throw new Error(check.error || 'Selected file failed validation.');
  }
  if (coverFile) {
    const cCheck = validateProfileFile(coverFile, 'photo', author.uid);
    if (!cCheck.ok) throw new Error(cCheck.error || 'Cover image must be up to 5 MB.');
  }

  const primaryFp = files.length > 0 ? await computeFileFingerprint(files[0]) : '';
  if (primaryFp && !params.allowDuplicate && isRecentDuplicateFingerprint(author.uid, primaryFp)) {
    throw new Error('DUPLICATE_UPLOAD:This file was already uploaded recently. Tap "Upload anyway" if you want to post it again.');
  }
  if (primaryFp) activeFingerprints.add(`${author.uid}:${primaryFp}`);

  const nowMs = Date.now();
  const revTs = String(Math.max(0, 9999999999999 - nowMs)).padStart(13, '0');
  const postId = `dp_${revTs}_${Math.random().toString(36).slice(2, 7)}`;

  try {
    let mediaUrl: string | undefined;
    let storagePath: string | undefined;
    let thumbnailUrl: string | undefined;
    let thumbnailPath: string | undefined;
    let totalBytes = 0;
    let mediaType: 'text' | 'image' | 'video' = 'text';
    const mediaItems: ProfileMediaSlide[] = [];

    if (hasVideo && files[0]) {
      const videoFile = files[0];
      mediaType = 'video';
      const safeName = sanitizeUploadFileName(videoFile.name, 'video.mp4');
      const vPath = `discover_media/${author.uid}/${postId}/${nowMs}_${safeName}`;
      const meta = await captureProfileVideoThumbnail(videoFile);

      const uploaded = await startResumableStorageUpload({
        storagePath: vPath,
        file: videoFile,
        fileName: safeName,
        contentType: videoFile.type || 'video/mp4',
        ownerUid: author.uid,
        onTaskCreated: params.onTaskCreated,
        onProgress: params.onDetailedProgress,
      });
      mediaUrl = uploaded.downloadUrl;
      storagePath = uploaded.storagePath;
      totalBytes = videoFile.size;

      // Upload custom cover or auto-generated thumbnail
      const thumbBlob = coverFile
        ? (await compressImageFileForProfile(coverFile, 720, 0.78)).blob
        : meta.thumbnailBlob;
      if (thumbBlob && thumbBlob.size > 0 && thumbBlob.size <= PROFILE_MEDIA_LIMITS_MB.PHOTO * BYTES_PER_MB) {
        try {
          const tPath = `discover_thumbnails/${author.uid}/${postId}/${nowMs}_thumb.jpg`;
          const thumbRes = await startResumableStorageUpload({
            storagePath: tPath,
            file: thumbBlob,
            fileName: 'thumb.jpg',
            contentType: 'image/jpeg',
            ownerUid: author.uid,
          });
          thumbnailUrl = thumbRes.downloadUrl;
          thumbnailPath = thumbRes.storagePath;
        } catch {
          thumbnailUrl = undefined;
        }
      }
    } else if (files.length > 0) {
      mediaType = 'image';
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        const compressed = await compressImageFileForProfile(f, 1440, 0.8);
        if (compressed.blob.size > PROFILE_MEDIA_LIMITS_MB.PHOTO * BYTES_PER_MB) {
          throw new Error(`Photo "${f.name}" is still over ${PROFILE_MEDIA_LIMITS_MB.PHOTO} MB after compression.`);
        }
        const slidePath = `discover_media/${author.uid}/${postId}/${nowMs}_${i}_${compressed.fileName}`;
        const res = await startResumableStorageUpload({
          storagePath: slidePath,
          file: compressed.blob,
          fileName: files.length > 1 ? `(${i + 1}/${files.length}) ${f.name}` : f.name,
          contentType: compressed.contentType,
          ownerUid: author.uid,
          onTaskCreated: params.onTaskCreated,
          onProgress: params.onDetailedProgress,
        });
        totalBytes += compressed.blob.size;
        mediaItems.push({
          url: res.downloadUrl,
          storagePath: res.storagePath,
          type: 'image',
          sizeBytes: compressed.blob.size,
          width: compressed.width || undefined,
          height: compressed.height || undefined,
        });
      }
      mediaUrl = mediaItems[0]?.url;
      storagePath = mediaItems[0]?.storagePath;
    }

    const tags = extractHashtags(cleanCaption).slice(0, 15);
    const { taggedUids, taggedUsernames } = await resolveMentionedUsers(cleanCaption);
    const rawHandle = author.username.trim() || '@user';
    const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;

    const postDoc: Record<string, unknown> = {
      id: postId,
      authorUid: author.uid,
      authorName: (author.name || 'Chat User').trim().slice(0, 60),
      authorUsername: authorUsername.slice(0, 40),
      authorAvatarColor: (author.avatarColor || '#00A884').slice(0, 20),
      authorVerified: Boolean(author.verified),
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
      trendingScore: 0,
      fileSizeBytes: totalBytes,
      createdAtMs: nowMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (author.avatar && author.avatar.length <= 65536) postDoc.authorAvatarUrl = author.avatar;
    if (mediaUrl && mediaUrl.length <= 2000) postDoc.mediaUrl = mediaUrl;
    if (storagePath) postDoc.storagePath = storagePath;
    if (thumbnailUrl && thumbnailUrl.length <= 2000) postDoc.thumbnailUrl = thumbnailUrl;
    if (thumbnailPath) postDoc.thumbnailPath = thumbnailPath;
    if (cleanLocation) postDoc.location = cleanLocation;
    if (primaryFp) postDoc.fileFingerprint = primaryFp;
    if (mediaItems.length > 0) postDoc.mediaItems = mediaItems;

    await setDoc(doc(db, 'discover_posts', postId), postDoc);
    if (primaryFp) recordUploadedFingerprint(author.uid, primaryFp);

    // Increment author's postsCount safely
    const profRef = doc(db, 'discover_profiles', author.uid);
    void getDoc(profRef)
      .then((snap) => {
        if (!snap.exists()) return;
        const prev = Math.max(0, Number(snap.data().postsCount) || 0);
        return updateDoc(profRef, { postsCount: prev + 1, updatedAt: serverTimestamp() });
      })
      .catch(() => {});

    return hydrateProfilePost(postId, postDoc, new Set(), new Set(), new Set());
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('DUPLICATE_UPLOAD:')) throw err;
    handleFirestoreError(err, OperationType.CREATE, `discover_posts/${postId}`);
    throw err;
  } finally {
    if (primaryFp) activeFingerprints.delete(`${author.uid}:${primaryFp}`);
  }
}

export async function publishProfileReel(params: {
  author: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  file: File;
  coverFile?: File | null;
  caption: string;
  category: string;
  location?: string;
  visibility: ProfileMediaVisibility;
  allowDuplicate?: boolean;
  onDetailedProgress?: (prog: ResumableUploadProgress) => void;
  onTaskCreated?: (ctrl: ResumableUploadController) => void;
}): Promise<ProfileVideoRecord> {
  const { author, file, coverFile, visibility } = params;
  if (!auth.currentUser || auth.currentUser.uid !== author.uid) {
    throw new Error('Please sign in to upload a Reel.');
  }
  const check = validateProfileFile(file, 'reel', author.uid);
  if (!check.ok) throw new Error(check.error || `Reel must be a valid video up to ${PROFILE_MEDIA_LIMITS_MB.REEL} MB.`);
  if (coverFile) {
    const cCheck = validateProfileFile(coverFile, 'photo', author.uid);
    if (!cCheck.ok) throw new Error(cCheck.error || 'Cover image must be up to 5 MB.');
  }

  const fp = await computeFileFingerprint(file);
  if (!params.allowDuplicate && isRecentDuplicateFingerprint(author.uid, fp)) {
    throw new Error('DUPLICATE_UPLOAD:This Reel was already uploaded recently. Tap "Upload anyway" if you want to post it again.');
  }
  activeFingerprints.add(`${author.uid}:${fp}`);

  const nowMs = Date.now();
  const revTs = String(Math.max(0, 9999999999999 - nowMs)).padStart(13, '0');
  const videoId = `dv_${revTs}_${Math.random().toString(36).slice(2, 7)}`;
  const safeName = sanitizeUploadFileName(file.name, 'reel.mp4');
  const vPath = `discover_videos/${author.uid}/${videoId}/${nowMs}_${safeName}`;

  try {
    const meta = await captureProfileVideoThumbnail(file);
    const uploaded = await startResumableStorageUpload({
      storagePath: vPath,
      file,
      fileName: safeName,
      contentType: check.normalizedMimeType || 'video/mp4',
      ownerUid: author.uid,
      onTaskCreated: params.onTaskCreated,
      onProgress: params.onDetailedProgress,
    });

    let thumbnailUrl: string | undefined;
    let thumbnailPath: string | undefined;
    const thumbBlob = coverFile
      ? (await compressImageFileForProfile(coverFile, 720, 0.78)).blob
      : meta.thumbnailBlob;
    if (thumbBlob && thumbBlob.size > 0 && thumbBlob.size <= PROFILE_MEDIA_LIMITS_MB.PHOTO * BYTES_PER_MB) {
      try {
        const tPath = `discover_thumbnails/${author.uid}/${videoId}/${nowMs}_thumb.jpg`;
        const thumbRes = await startResumableStorageUpload({
          storagePath: tPath,
          file: thumbBlob,
          fileName: 'thumb.jpg',
          contentType: 'image/jpeg',
          ownerUid: author.uid,
        });
        thumbnailUrl = thumbRes.downloadUrl;
        thumbnailPath = thumbRes.storagePath;
      } catch {
        thumbnailUrl = undefined;
      }
    }

    const cleanCaption = params.caption.trim().slice(0, 1500);
    const cleanLocation = (params.location || '').trim().slice(0, 80);
    const tags = extractHashtags(cleanCaption).slice(0, 15);
    const { taggedUids, taggedUsernames } = await resolveMentionedUsers(cleanCaption);
    const rawHandle = author.username.trim() || '@user';
    const authorUsername = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;

    const videoDoc: Record<string, unknown> = {
      id: videoId,
      authorUid: author.uid,
      authorName: (author.name || 'Creator').slice(0, 60),
      authorUsername: authorUsername.slice(0, 40),
      authorAvatarColor: (author.avatarColor || '#00A884').slice(0, 20),
      authorVerified: Boolean(author.verified),
      videoUrl: uploaded.downloadUrl.slice(0, 2000),
      storagePath: uploaded.storagePath,
      caption: cleanCaption,
      category: (params.category || 'Entertainment').slice(0, 32),
      tags,
      taggedUids,
      taggedUsernames,
      durationSec: meta.durationSec,
      fileSizeBytes: file.size,
      fileFingerprint: fp,
      visibility,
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
    if (author.avatar && author.avatar.length <= 65536) videoDoc.authorAvatarUrl = author.avatar;
    if (thumbnailUrl && thumbnailUrl.length <= 2000) videoDoc.thumbnailUrl = thumbnailUrl;
    if (thumbnailPath) videoDoc.thumbnailPath = thumbnailPath;
    if (cleanLocation) videoDoc.location = cleanLocation;

    await setDoc(doc(db, 'discover_videos', videoId), videoDoc);
    recordUploadedFingerprint(author.uid, fp);
    return hydrateProfileVideo(videoId, videoDoc, new Set(), new Set());
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `discover_videos/${videoId}`);
    throw err;
  } finally {
    activeFingerprints.delete(`${author.uid}:${fp}`);
  }
}

export async function updateProfilePostMetadata(params: {
  postId: string;
  caption: string;
  location?: string;
  visibility: ProfileMediaVisibility;
}): Promise<{ caption: string; location: string; visibilityMode: ProfileMediaVisibility; tags: string[] }> {
  const cleanCaption = params.caption.trim().slice(0, 1500);
  const cleanLocation = (params.location || '').trim().slice(0, 80);
  const tags = extractHashtags(cleanCaption).slice(0, 15);
  const { taggedUids, taggedUsernames } = await resolveMentionedUsers(cleanCaption);

  await updateDoc(doc(db, 'discover_posts', params.postId), {
    caption: cleanCaption,
    location: cleanLocation,
    visibility: params.visibility,
    tags,
    taggedUids,
    taggedUsernames,
    editedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
  return { caption: cleanCaption, location: cleanLocation, visibilityMode: params.visibility, tags };
}

export async function updateProfileReelMetadata(params: {
  videoId: string;
  caption: string;
  location?: string;
  category?: string;
  visibility: ProfileMediaVisibility;
}): Promise<{ caption: string; location: string; visibilityMode: ProfileMediaVisibility; tags: string[] }> {
  const cleanCaption = params.caption.trim().slice(0, 1500);
  const cleanLocation = (params.location || '').trim().slice(0, 80);
  const tags = extractHashtags(cleanCaption).slice(0, 15);
  const { taggedUids, taggedUsernames } = await resolveMentionedUsers(cleanCaption);

  const patch: Record<string, unknown> = {
    caption: cleanCaption,
    location: cleanLocation,
    visibility: params.visibility,
    tags,
    taggedUids,
    taggedUsernames,
    editedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };
  if (params.category) patch.category = params.category.slice(0, 32);

  await updateDoc(doc(db, 'discover_videos', params.videoId), patch);
  return { caption: cleanCaption, location: cleanLocation, visibilityMode: params.visibility, tags };
}

async function safeDeleteStoragePath(path?: string): Promise<void> {
  if (!path) return;
  try {
    await deleteObject(ref(storage, path));
  } catch {
    // ignore missing or already deleted object
  }
}

export async function deleteProfilePostWithMedia(post: ProfilePostRecord): Promise<void> {
  if (post.mediaItems && post.mediaItems.length > 0) {
    await Promise.all(post.mediaItems.map((m) => safeDeleteStoragePath(m.storagePath)));
  } else {
    await safeDeleteStoragePath(post.storagePath);
  }
  await safeDeleteStoragePath(post.thumbnailPath);
  await deleteDoc(doc(db, 'discover_posts', post.id));
  if (post.authorUid) {
    const profRef = doc(db, 'discover_profiles', post.authorUid);
    void getDoc(profRef)
      .then((snap) => {
        if (!snap.exists()) return;
        const prev = Math.max(0, Number(snap.data().postsCount) || 0);
        return updateDoc(profRef, { postsCount: Math.max(0, prev - 1), updatedAt: serverTimestamp() });
      })
      .catch(() => {});
  }
}

export async function deleteProfileReelWithMedia(video: ProfileVideoRecord): Promise<void> {
  await Promise.all([
    safeDeleteStoragePath(video.storagePath),
    safeDeleteStoragePath(video.thumbnailPath),
  ]);
  await deleteDoc(doc(db, 'discover_videos', video.id));
}

export async function fetchAllProfileTabData(uid: string): Promise<{
  posts: ProfilePostRecord[];
  reels: ProfileVideoRecord[];
  privateVideos: ProfileVideoRecord[];
  savedPosts: ProfilePostRecord[];
  savedReels: ProfileVideoRecord[];
  likedPosts: ProfilePostRecord[];
  likedReels: ProfileVideoRecord[];
}> {
  if (!uid) {
    return { posts: [], reels: [], privateVideos: [], savedPosts: [], savedReels: [], likedPosts: [], likedReels: [] };
  }

  const [
    postsSnap,
    videosSnap,
    postLikesSnap,
    videoLikesSnap,
    postSavesSnap,
    videoSavesSnap,
    repostsSnap,
  ] = await Promise.all([
    getDocs(query(collection(db, 'discover_posts'), where('authorUid', '==', uid), limit(60))).catch(() => null),
    getDocs(query(collection(db, 'discover_videos'), where('authorUid', '==', uid), limit(60))).catch(() => null),
    getDocs(query(collection(db, 'discover_post_likes'), where('uid', '==', uid), limit(100))).catch(() => null),
    getDocs(query(collection(db, 'discover_video_likes'), where('uid', '==', uid), limit(100))).catch(() => null),
    getDocs(query(collection(db, 'discover_post_saves'), where('uid', '==', uid), limit(60))).catch(() => null),
    getDocs(query(collection(db, 'discover_video_saves'), where('uid', '==', uid), limit(60))).catch(() => null),
    getDocs(query(collection(db, 'profile_reposts'), where('uid', '==', uid), limit(60))).catch(() => null),
  ]);

  const likedPostIds = new Set<string>();
  postLikesSnap?.docs.forEach((d) => {
    const pid = d.data().postId;
    if (typeof pid === 'string' && pid) likedPostIds.add(pid);
  });

  const likedVideoIds = new Set<string>();
  videoLikesSnap?.docs.forEach((d) => {
    const vid = d.data().videoId;
    if (typeof vid === 'string' && vid) likedVideoIds.add(vid);
  });

  const savedPostIds = new Set<string>();
  postSavesSnap?.docs.forEach((d) => {
    const pid = d.data().postId;
    if (typeof pid === 'string' && pid) savedPostIds.add(pid);
  });

  const savedVideoIds = new Set<string>();
  videoSavesSnap?.docs.forEach((d) => {
    const vid = d.data().videoId;
    if (typeof vid === 'string' && vid) savedVideoIds.add(vid);
  });

  const repostedIds = new Set<string>();
  repostsSnap?.docs.forEach((d) => {
    const pid = d.data().postId;
    if (typeof pid === 'string' && pid) repostedIds.add(pid);
  });

  const ownPosts: ProfilePostRecord[] = (postsSnap?.docs || [])
    .filter((s) => s.data().status !== 'removed')
    .map((s) => hydrateProfilePost(s.id, s.data(), likedPostIds, repostedIds, savedPostIds))
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  const ownVideosAll: ProfileVideoRecord[] = (videosSnap?.docs || [])
    .filter((s) => s.data().status !== 'removed')
    .map((s) => hydrateProfileVideo(s.id, s.data(), likedVideoIds, savedVideoIds))
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  const posts = ownPosts.filter((p) => !(p.mediaType === 'video' && p.visibilityMode === 'private'));
  const reels = ownVideosAll.filter((v) => v.visibilityMode !== 'private');
  const privateVideos: ProfileVideoRecord[] = [
    ...ownVideosAll.filter((v) => v.visibilityMode === 'private'),
    ...ownPosts
      .filter((p) => p.mediaType === 'video' && p.visibilityMode === 'private' && Boolean(p.mediaUrl))
      .map(
        (p): ProfileVideoRecord => ({
          id: p.id,
          authorUid: p.authorUid,
          authorName: p.authorName,
          authorUsername: p.authorUsername,
          authorAvatarUrl: p.authorAvatarUrl,
          authorAvatarColor: p.authorAvatarColor,
          authorVerified: p.authorVerified,
          caption: p.caption,
          category: 'Video Post',
          videoUrl: p.mediaUrl || '',
          storagePath: p.storagePath,
          thumbnailUrl: p.thumbnailUrl,
          thumbnailPath: p.thumbnailPath,
          location: p.location,
          durationSec: 0,
          fileSizeBytes: p.fileSizeBytes,
          tags: p.tags || [],
          visibility: 'followers',
          visibilityMode: 'private',
          status: p.status,
          viewsCount: p.viewsCount,
          likesCount: p.likesCount,
          commentsCount: p.commentsCount,
          sharesCount: p.sharesCount,
          savesCount: p.savesCount,
          createdAtMs: p.createdAtMs,
          createdAtText: p.createdAtText,
          isLiked: p.isLiked,
          isSaved: p.isSaved,
        })
      ),
  ].sort((a, b) => b.createdAtMs - a.createdAtMs);

  // Fetch saved & liked docs in bounded batches (respecting free-tier read quotas)
  const ownPostMap = new Map(ownPosts.map((p) => [p.id, p]));
  const ownVideoMap = new Map(ownVideosAll.map((v) => [v.id, v]));

  const loadPostsByIds = async (ids: string[]): Promise<ProfilePostRecord[]> => {
    const out: ProfilePostRecord[] = [];
    const missing: string[] = [];
    for (const id of ids.slice(0, 24)) {
      const cached = ownPostMap.get(id);
      if (cached) out.push(cached);
      else missing.push(id);
    }
    if (missing.length > 0) {
      const snaps = await Promise.all(
        missing.map((id) => getDoc(doc(db, 'discover_posts', id)).catch(() => null))
      );
      snaps.forEach((s) => {
        if (!s || !s.exists()) return;
        const d = s.data();
        if (d.status !== 'published') return;
        if (d.visibility === 'private' && d.authorUid !== uid) return;
        out.push(hydrateProfilePost(s.id, d, likedPostIds, repostedIds, savedPostIds));
      });
    }
    return out.sort((a, b) => b.createdAtMs - a.createdAtMs);
  };

  const loadVideosByIds = async (ids: string[]): Promise<ProfileVideoRecord[]> => {
    const out: ProfileVideoRecord[] = [];
    const missing: string[] = [];
    for (const id of ids.slice(0, 24)) {
      const cached = ownVideoMap.get(id);
      if (cached) out.push(cached);
      else missing.push(id);
    }
    if (missing.length > 0) {
      const snaps = await Promise.all(
        missing.map((id) => getDoc(doc(db, 'discover_videos', id)).catch(() => null))
      );
      snaps.forEach((s) => {
        if (!s || !s.exists()) return;
        const d = s.data();
        if (d.status !== 'published') return;
        if (d.visibility === 'private' && d.authorUid !== uid) return;
        out.push(hydrateProfileVideo(s.id, d, likedVideoIds, savedVideoIds));
      });
    }
    return out.sort((a, b) => b.createdAtMs - a.createdAtMs);
  };

  const [savedPosts, savedReels, likedPosts, likedReels] = await Promise.all([
    loadPostsByIds(Array.from(savedPostIds)),
    loadVideosByIds(Array.from(savedVideoIds)),
    loadPostsByIds(Array.from(likedPostIds)),
    loadVideosByIds(Array.from(likedVideoIds)),
  ]);

  return {
    posts,
    reels,
    privateVideos,
    savedPosts,
    savedReels,
    likedPosts,
    likedReels,
  };
}

// ===== LOCAL DRAFTS (Zero Firestore write cost!) =====
export function loadProfileDrafts(uid: string): ProfileDraftItem[] {
  if (!uid || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${DRAFT_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ProfileDraftItem[];
    return Array.isArray(parsed) ? parsed.sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, 15) : [];
  } catch {
    return [];
  }
}

export function saveProfileDraft(uid: string, draft: Omit<ProfileDraftItem, 'updatedAtMs'>): ProfileDraftItem[] {
  if (!uid || typeof localStorage === 'undefined') return [];
  const nextItem: ProfileDraftItem = { ...draft, updatedAtMs: Date.now() };
  const existing = loadProfileDrafts(uid).filter((d) => d.id !== draft.id);
  const next = [nextItem, ...existing].slice(0, 15);
  try {
    localStorage.setItem(`${DRAFT_KEY_PREFIX}${uid}`, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteProfileDraft(uid: string, draftId: string): ProfileDraftItem[] {
  if (!uid || typeof localStorage === 'undefined') return [];
  const next = loadProfileDrafts(uid).filter((d) => d.id !== draftId);
  try {
    localStorage.setItem(`${DRAFT_KEY_PREFIX}${uid}`, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export { formatBytesCompact };
