import { getDownloadURL, ref, uploadBytesResumable, type UploadTask } from 'firebase/storage';
import { auth, storage } from '../firebase';
import { getStorageForModule } from './multiFirebaseManager';
import { tryHybridR2Upload } from './hybridStorageService';

/**
 * Centralized NEXUS CHAT media upload size limits (in MB and bytes).
 * All large media uploads go directly from the client to Firebase Storage
 * via `uploadBytesResumable()` — never through Express JSON/base64 bodies.
 */
export const MEDIA_UPLOAD_LIMITS_MB = {
  REEL_MIN: 5,
  REEL_DEFAULT: 300,
  REEL_MAX: 300,
  VIDEO_POST_MIN: 50,
  VIDEO_POST_DEFAULT: 2000,
  VIDEO_POST_MAX: 2000,
  VIDEO_POST_PRESETS: [500, 1000, 2000] as readonly number[],
  PHOTO_MAX: 20,
  PROFILE_PHOTO_MAX: 15,
  COVER_PHOTO_MAX: 20,
  HIGHLIGHT_VIDEO_MAX: 300,
  CHAT_VIDEO_MAX: 2000,
  CHAT_PHOTO_MAX: 20,
  CHAT_AUDIO_MAX: 50,
  CHAT_DOCUMENT_MAX: 300,
  STORY_VIDEO_MAX: 300,
  STORY_PHOTO_MAX: 20,
} as const;

export const BYTES_PER_MB = 1024 * 1024;

export type MediaValidationCategory =
  | 'reel'
  | 'video_post'
  | 'photo'
  | 'profile_photo'
  | 'cover_photo'
  | 'highlight_video'
  | 'highlight_photo'
  | 'chat_media'
  | 'story_media';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/avif',
]);

export const ALLOWED_IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'heic',
  'heif',
  'avif',
]);

export const ALLOWED_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
  'video/mkv',
  'video/ogg',
  'video/3gpp',
  'video/3gpp2',
  'video/x-msvideo',
  'video/mpeg',
]);

export const ALLOWED_VIDEO_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'webm',
  'mov',
  'mkv',
  'ogv',
  'ogg',
  '3gp',
  '3g2',
  'avi',
  'mpeg',
  'mpg',
]);

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/flac',
]);

export const ALLOWED_AUDIO_EXTENSIONS = new Set([
  'mp3',
  'm4a',
  'aac',
  'wav',
  'webm',
  'ogg',
  'oga',
  'opus',
  'flac',
]);

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
  'application/json',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

export const ALLOWED_DOCUMENT_EXTENSIONS = new Set([
  'pdf',
  'txt',
  'csv',
  'zip',
  'json',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
]);

export type UploadLifecycleState =
  | 'idle'
  | 'running'
  | 'paused'
  | 'success'
  | 'canceled'
  | 'error';

export interface ResumableUploadProgress {
  bytesTransferred: number;
  totalBytes: number;
  percent: number;
  state: UploadLifecycleState;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  fileName: string;
  errorMessage?: string;
}

export interface ResumableUploadController {
  pause: () => boolean;
  resume: () => boolean;
  cancel: () => boolean;
  getState: () => UploadLifecycleState;
  task: UploadTask;
}

export interface MediaValidationInput {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: MediaValidationCategory;
  maxSizeMbOverride?: number;
  ownerUid?: string;
  currentAuthUid?: string | null;
}

export interface MediaValidationResult {
  ok: boolean;
  kind: 'image' | 'video' | 'audio' | 'document';
  normalizedMimeType: string;
  extension: string;
  maxSizeMb: number;
  error?: string;
}

export function extractFileExtension(fileName: string): string {
  const clean = (fileName || '').trim().toLowerCase();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot < 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1).replace(/[^a-z0-9]/g, '');
}

export function sanitizeUploadFileName(fileName: string, fallback = 'media.bin'): string {
  const raw = (fileName || fallback).trim();
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return (cleaned || fallback).slice(0, 100);
}

export function formatBytesCompact(bytes?: number | null): string {
  const b = Number(bytes) || 0;
  if (b <= 0) return '0 B';
  if (b < 1024) return `${Math.round(b)} B`;
  if (b < BYTES_PER_MB) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * BYTES_PER_MB) return `${(b / BYTES_PER_MB).toFixed(b >= 100 * BYTES_PER_MB ? 0 : 1)} MB`;
  return `${(b / (1024 * BYTES_PER_MB)).toFixed(2)} GB`;
}

export function inferMimeFromExtension(ext: string): string {
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'heic':
      return 'image/heic';
    case 'heif':
      return 'image/heif';
    case 'avif':
      return 'image/avif';
    case 'mp4':
    case 'm4v':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    case 'mkv':
      return 'video/x-matroska';
    case 'ogv':
      return 'video/ogg';
    case '3gp':
      return 'video/3gpp';
    case '3g2':
      return 'video/3gpp2';
    case 'avi':
      return 'video/x-msvideo';
    case 'mpeg':
    case 'mpg':
      return 'video/mpeg';
    case 'mp3':
      return 'audio/mpeg';
    case 'm4a':
      return 'audio/mp4';
    case 'aac':
      return 'audio/aac';
    case 'wav':
      return 'audio/wav';
    case 'ogg':
    case 'oga':
    case 'opus':
      return 'audio/ogg';
    case 'flac':
      return 'audio/flac';
    case 'pdf':
      return 'application/pdf';
    case 'txt':
      return 'text/plain';
    case 'csv':
      return 'text/csv';
    case 'zip':
      return 'application/zip';
    case 'json':
      return 'application/json';
    case 'doc':
      return 'application/msword';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'ppt':
      return 'application/vnd.ms-powerpoint';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    default:
      return '';
  }
}

export function clampReelMaxSizeMb(value?: number): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return MEDIA_UPLOAD_LIMITS_MB.REEL_DEFAULT;
  return Math.min(MEDIA_UPLOAD_LIMITS_MB.REEL_MAX, Math.max(MEDIA_UPLOAD_LIMITS_MB.REEL_MIN, Math.round(num)));
}

export function clampVideoPostMaxSizeMb(value?: number): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return MEDIA_UPLOAD_LIMITS_MB.VIDEO_POST_DEFAULT;
  return Math.min(
    MEDIA_UPLOAD_LIMITS_MB.VIDEO_POST_MAX,
    Math.max(MEDIA_UPLOAD_LIMITS_MB.VIDEO_POST_MIN, Math.round(num))
  );
}

/**
 * Pure validation function for MIME types, file extensions, size limits,
 * and authenticated ownership. Also reused by unit tests.
 */
export function validateMediaUpload(input: MediaValidationInput): MediaValidationResult {
  const rawMime = (input.mimeType || '').trim().toLowerCase().split(';')[0];
  const ext = extractFileExtension(input.fileName);
  const inferredMime = inferMimeFromExtension(ext);
  const mime = rawMime && rawMime !== 'application/octet-stream' ? rawMime : inferredMime;

  const isImageMime = ALLOWED_IMAGE_MIME_TYPES.has(mime);
  const isImageExt = !ext || ALLOWED_IMAGE_EXTENSIONS.has(ext);
  const isVideoMime = ALLOWED_VIDEO_MIME_TYPES.has(mime);
  const isVideoExt = !ext || ALLOWED_VIDEO_EXTENSIONS.has(ext);
  const isAudioMime = ALLOWED_AUDIO_MIME_TYPES.has(mime);
  const isAudioExt = !ext || ALLOWED_AUDIO_EXTENSIONS.has(ext);
  const isDocMime = ALLOWED_DOCUMENT_MIME_TYPES.has(mime);
  const isDocExt = !ext || ALLOWED_DOCUMENT_EXTENSIONS.has(ext);

  const fail = (error: string, maxSizeMb = 0, kind: MediaValidationResult['kind'] = 'document'): MediaValidationResult => ({
    ok: false,
    kind,
    normalizedMimeType: mime,
    extension: ext,
    maxSizeMb,
    error,
  });

  if (input.ownerUid !== undefined && input.currentAuthUid !== undefined) {
    if (!input.currentAuthUid) {
      return fail('Please sign in before uploading media.');
    }
    if (input.currentAuthUid !== input.ownerUid) {
      return fail('Upload denied: authenticated user does not match media owner.');
    }
  }

  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return fail('The selected file is empty.');
  }

  const checkImage = (maxMb: number, label: string): MediaValidationResult => {
    if (!isImageMime || !isImageExt) {
      return fail(
        `Invalid ${label} format. Allowed: JPG, PNG, WebP, GIF, HEIC, or AVIF.`,
        maxMb,
        'image'
      );
    }
    if (input.sizeBytes > maxMb * BYTES_PER_MB) {
      return fail(
        `${label} size (${formatBytesCompact(input.sizeBytes)}) exceeds the ${maxMb} MB limit.`,
        maxMb,
        'image'
      );
    }
    return {
      ok: true,
      kind: 'image',
      normalizedMimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
      extension: ext,
      maxSizeMb: maxMb,
    };
  };

  const checkVideo = (maxMb: number, label: string): MediaValidationResult => {
    if (!isVideoMime || !isVideoExt) {
      return fail(
        `Invalid ${label} format. Allowed: MP4, WebM, MOV, MKV, OGG, 3GP, or AVI.`,
        maxMb,
        'video'
      );
    }
    if (input.sizeBytes > maxMb * BYTES_PER_MB) {
      return fail(
        `${label} size (${formatBytesCompact(input.sizeBytes)}) exceeds the ${maxMb} MB limit.`,
        maxMb,
        'video'
      );
    }
    return {
      ok: true,
      kind: 'video',
      normalizedMimeType: mime === 'video/mkv' ? 'video/x-matroska' : mime,
      extension: ext,
      maxSizeMb: maxMb,
    };
  };

  switch (input.category) {
    case 'profile_photo':
      return checkImage(
        input.maxSizeMbOverride
          ? Math.min(MEDIA_UPLOAD_LIMITS_MB.PROFILE_PHOTO_MAX, Math.max(1, input.maxSizeMbOverride))
          : MEDIA_UPLOAD_LIMITS_MB.PROFILE_PHOTO_MAX,
        'Profile photo'
      );
    case 'cover_photo':
      return checkImage(
        input.maxSizeMbOverride
          ? Math.min(MEDIA_UPLOAD_LIMITS_MB.COVER_PHOTO_MAX, Math.max(1, input.maxSizeMbOverride))
          : MEDIA_UPLOAD_LIMITS_MB.COVER_PHOTO_MAX,
        'Cover photo'
      );
    case 'photo':
    case 'highlight_photo':
      return checkImage(
        input.maxSizeMbOverride
          ? Math.min(MEDIA_UPLOAD_LIMITS_MB.PHOTO_MAX, Math.max(1, input.maxSizeMbOverride))
          : MEDIA_UPLOAD_LIMITS_MB.PHOTO_MAX,
        'Photo'
      );
    case 'reel':
      return checkVideo(clampReelMaxSizeMb(input.maxSizeMbOverride), 'Reel');
    case 'video_post':
      return checkVideo(clampVideoPostMaxSizeMb(input.maxSizeMbOverride), 'Video post');
    case 'highlight_video':
      return checkVideo(
        input.maxSizeMbOverride
          ? Math.min(MEDIA_UPLOAD_LIMITS_MB.HIGHLIGHT_VIDEO_MAX, Math.max(5, input.maxSizeMbOverride))
          : MEDIA_UPLOAD_LIMITS_MB.HIGHLIGHT_VIDEO_MAX,
        'Highlight video'
      );
    case 'story_media': {
      if (isImageMime && isImageExt) {
        return checkImage(
          input.maxSizeMbOverride
            ? Math.min(MEDIA_UPLOAD_LIMITS_MB.STORY_PHOTO_MAX, Math.max(1, input.maxSizeMbOverride))
            : MEDIA_UPLOAD_LIMITS_MB.STORY_PHOTO_MAX,
          'Story photo'
        );
      }
      if (isVideoMime && isVideoExt) {
        return checkVideo(
          input.maxSizeMbOverride
            ? Math.min(MEDIA_UPLOAD_LIMITS_MB.STORY_VIDEO_MAX, Math.max(5, input.maxSizeMbOverride))
            : MEDIA_UPLOAD_LIMITS_MB.STORY_VIDEO_MAX,
          'Story video'
        );
      }
      if (isAudioMime && isAudioExt) {
        const maxMb = MEDIA_UPLOAD_LIMITS_MB.CHAT_AUDIO_MAX;
        if (input.sizeBytes > maxMb * BYTES_PER_MB) {
          return fail(`Story audio exceeds the ${maxMb} MB limit.`, maxMb, 'audio');
        }
        return { ok: true, kind: 'audio', normalizedMimeType: mime, extension: ext, maxSizeMb: maxMb };
      }
      return fail('Unsupported story media format.', MEDIA_UPLOAD_LIMITS_MB.STORY_VIDEO_MAX);
    }
    case 'chat_media': {
      if (isImageMime && isImageExt) {
        const maxMb = input.maxSizeMbOverride
          ? Math.min(MEDIA_UPLOAD_LIMITS_MB.CHAT_PHOTO_MAX, Math.max(1, input.maxSizeMbOverride))
          : MEDIA_UPLOAD_LIMITS_MB.CHAT_PHOTO_MAX;
        return checkImage(maxMb, 'Photo');
      }
      if (isVideoMime && isVideoExt) {
        const maxMb = input.maxSizeMbOverride
          ? Math.min(MEDIA_UPLOAD_LIMITS_MB.CHAT_VIDEO_MAX, Math.max(5, input.maxSizeMbOverride))
          : MEDIA_UPLOAD_LIMITS_MB.CHAT_VIDEO_MAX;
        return checkVideo(maxMb, 'Video');
      }
      if (isAudioMime && isAudioExt) {
        const maxMb = input.maxSizeMbOverride
          ? Math.min(MEDIA_UPLOAD_LIMITS_MB.CHAT_AUDIO_MAX, Math.max(1, input.maxSizeMbOverride))
          : MEDIA_UPLOAD_LIMITS_MB.CHAT_AUDIO_MAX;
        if (input.sizeBytes > maxMb * BYTES_PER_MB) {
          return fail(`Audio file exceeds the ${maxMb} MB limit.`, maxMb, 'audio');
        }
        return { ok: true, kind: 'audio', normalizedMimeType: mime, extension: ext, maxSizeMb: maxMb };
      }
      if (isDocMime && isDocExt) {
        const maxMb = input.maxSizeMbOverride
          ? Math.min(MEDIA_UPLOAD_LIMITS_MB.CHAT_DOCUMENT_MAX, Math.max(1, input.maxSizeMbOverride))
          : MEDIA_UPLOAD_LIMITS_MB.CHAT_DOCUMENT_MAX;
        if (input.sizeBytes > maxMb * BYTES_PER_MB) {
          return fail(`Document exceeds the ${maxMb} MB limit.`, maxMb, 'document');
        }
        return { ok: true, kind: 'document', normalizedMimeType: mime, extension: ext, maxSizeMb: maxMb };
      }
      return fail(
        'Unsupported or unsafe file type. Allowed: images, videos, audio, PDF, Office docs, TXT, CSV, JSON, or ZIP.',
        MEDIA_UPLOAD_LIMITS_MB.CHAT_VIDEO_MAX
      );
    }
    default:
      return fail('Unsupported upload category.');
  }
}

export function mapStorageUploadError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  const rawMsg = err instanceof Error ? err.message : String(err || '');

  if (code === 'storage/canceled' || /cancel/i.test(rawMsg)) {
    return 'Upload canceled.';
  }
  if (code === 'storage/unauthorized') {
    return 'Upload blocked by Storage permissions. Make sure your account is signed in & verified and storage.rules are deployed.';
  }
  if (code === 'storage/unauthenticated') {
    return 'Please sign in again to upload media.';
  }
  if (code === 'storage/quota-exceeded') {
    return 'Firebase Storage quota exceeded. Contact the admin.';
  }
  if (code === 'storage/retry-limit-exceeded') {
    return 'Network interruption exceeded retry limit. Check your connection and try uploading again.';
  }
  if (code === 'storage/invalid-checksum') {
    return 'File transfer verification failed due to a network error. Please retry.';
  }
  if (code === 'storage/object-not-found' || code === 'storage/bucket-not-found') {
    return 'Firebase Storage bucket is unavailable or not configured.';
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You appear to be offline. Reconnect and resume or retry the upload.';
  }
  if (/network|fetch|offline|timeout/i.test(rawMsg)) {
    return 'Network interrupted during upload. Check your connection and try again.';
  }
  return rawMsg || 'Upload failed. Please try again.';
}

export interface ResumableStorageUploadParams {
  storagePath: string;
  file: File | Blob;
  fileName: string;
  contentType: string;
  ownerUid: string;
  customMetadata?: Record<string, string>;
  onProgress?: (progress: ResumableUploadProgress) => void;
  onTaskCreated?: (controller: ResumableUploadController) => void;
}

export interface ResumableStorageUploadResult {
  downloadUrl: string;
  storagePath: string;
  bytesTransferred: number;
  contentType: string;
}

/**
 * Direct client-to-Firebase Storage resumable upload using `uploadBytesResumable()`.
 * Supports real-time progress (bytes, percent, speed, ETA), pause, resume, cancel,
 * and automatic handling of browser offline/online interruptions.
 * Never fakes success on failure.
 */
export function startResumableStorageUpload(
  params: ResumableStorageUploadParams
): Promise<ResumableStorageUploadResult> {
  const currentUid = auth.currentUser?.uid || null;
  if (!currentUid) {
    return Promise.reject(new Error('Please sign in before uploading media.'));
  }
  if (currentUid !== params.ownerUid) {
    return Promise.reject(new Error('Upload denied: authenticated user does not match media owner.'));
  }
  if (!params.file || params.file.size <= 0) {
    return Promise.reject(new Error('Cannot upload an empty file.'));
  }

  return new Promise<ResumableStorageUploadResult>((resolve, reject) => {
    let targetStorage = storage;
    try {
      targetStorage = getStorageForModule('media_storage');
    } catch {
      targetStorage = storage;
    }
    const storageRef = ref(targetStorage, params.storagePath);
    const task = uploadBytesResumable(storageRef, params.file, {
      contentType: params.contentType,
      customMetadata: {
        ownerUid: params.ownerUid,
        originalName: sanitizeUploadFileName(params.fileName),
        ...params.customMetadata,
      },
    });

    let currentState: UploadLifecycleState = 'running';
    let lastBytes = 0;
    let lastTime = Date.now();
    let smoothedSpeed = 0;
    let autoPausedForOffline = false;
    let settled = false;

    const emit = (
      bytesTransferred: number,
      totalBytes: number,
      state: UploadLifecycleState,
      errorMessage?: string
    ) => {
      currentState = state;
      const now = Date.now();
      const dtSec = (now - lastTime) / 1000;
      if (state === 'running' && dtSec >= 0.25 && bytesTransferred >= lastBytes) {
        const instantSpeed = (bytesTransferred - lastBytes) / dtSec;
        smoothedSpeed =
          smoothedSpeed > 0 ? smoothedSpeed * 0.65 + instantSpeed * 0.35 : instantSpeed;
        lastBytes = bytesTransferred;
        lastTime = now;
      } else if (state !== 'running') {
        lastTime = now;
      }
      const safeTotal = totalBytes > 0 ? totalBytes : params.file.size;
      const percent =
        safeTotal > 0 ? Math.min(100, Math.round((bytesTransferred / safeTotal) * 100)) : 0;
      const remaining = Math.max(0, safeTotal - bytesTransferred);
      const etaSeconds =
        state === 'running' && smoothedSpeed > 1024 ? Math.ceil(remaining / smoothedSpeed) : null;

      params.onProgress?.({
        bytesTransferred,
        totalBytes: safeTotal,
        percent,
        state,
        speedBytesPerSec: state === 'running' ? smoothedSpeed : 0,
        etaSeconds,
        fileName: params.fileName,
        errorMessage,
      });
    };

    const handleOffline = () => {
      if (settled || currentState !== 'running') return;
      try {
        if (task.pause()) {
          autoPausedForOffline = true;
          emit(
            task.snapshot.bytesTransferred,
            task.snapshot.totalBytes,
            'paused',
            'Connection lost — paused automatically. Will resume when back online.'
          );
        }
      } catch {
        // ignore
      }
    };

    const handleOnline = () => {
      if (settled || !autoPausedForOffline) return;
      autoPausedForOffline = false;
      try {
        if (task.resume()) {
          lastTime = Date.now();
          lastBytes = task.snapshot.bytesTransferred;
          emit(task.snapshot.bytesTransferred, task.snapshot.totalBytes, 'running');
        }
      } catch {
        // ignore
      }
    };

    const cleanupNetworkListeners = () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('offline', handleOffline);
        window.removeEventListener('online', handleOnline);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('offline', handleOffline);
      window.addEventListener('online', handleOnline);
    }

    const controller: ResumableUploadController = {
      pause: () => {
        if (settled) return false;
        autoPausedForOffline = false;
        const ok = task.pause();
        if (ok) {
          emit(task.snapshot.bytesTransferred, task.snapshot.totalBytes, 'paused');
        }
        return ok;
      },
      resume: () => {
        if (settled) return false;
        autoPausedForOffline = false;
        const ok = task.resume();
        if (ok) {
          lastTime = Date.now();
          lastBytes = task.snapshot.bytesTransferred;
          emit(task.snapshot.bytesTransferred, task.snapshot.totalBytes, 'running');
        }
        return ok;
      },
      cancel: () => {
        if (settled) return false;
        autoPausedForOffline = false;
        return task.cancel();
      },
      getState: () => currentState,
      task,
    };

    params.onTaskCreated?.(controller);
    emit(0, params.file.size, 'running');

    task.on(
      'state_changed',
      (snap) => {
        if (settled) return;
        const nextState: UploadLifecycleState =
          snap.state === 'paused' ? 'paused' : snap.state === 'canceled' ? 'canceled' : 'running';
        emit(
          snap.bytesTransferred,
          snap.totalBytes,
          nextState,
          autoPausedForOffline && nextState === 'paused'
            ? 'Connection lost — paused automatically. Will resume when back online.'
            : undefined
        );
      },
      async (err) => {
        if (settled) return;
        const errCode = String((err as { code?: string })?.code || '').toLowerCase();
        const errMsg = err instanceof Error ? err.message : String(err || '');
        const isQuotaOrOutage =
          errCode === 'storage/quota-exceeded' ||
          errCode === 'storage/retry-limit-exceeded' ||
          errCode === 'storage/unknown' ||
          errCode === 'storage/server-file-wrong-size' ||
          /quota|resource-exhausted|503|504|too-many-requests|429/i.test(errMsg);

        // Automatic smart failover to Cloudflare R2 (never switch for permission/auth/file errors)
        if (isQuotaOrOutage) {
          try {
            emit(
              task.snapshot.bytesTransferred,
              task.snapshot.totalBytes,
              'running',
              'Firebase Storage quota limit reached. Automatically switching to Cloudflare R2...'
            );
            const r2Result = await tryHybridR2Upload({
              mediaType: (params.storagePath.split('/')[0] as any) || 'chat',
              file: params.file,
              fileName: params.fileName,
              mimeType: params.contentType,
              onProgress: (pct) => {
                emit(Math.round((pct / 100) * params.file.size), params.file.size, 'running');
              },
            });
            if (r2Result && r2Result.url) {
              settled = true;
              cleanupNetworkListeners();
              emit(params.file.size, params.file.size, 'success');
              resolve({
                downloadUrl: r2Result.url,
                storagePath: r2Result.objectKey,
                bytesTransferred: params.file.size,
                contentType: params.contentType,
              });
              return;
            }
          } catch {
            // fall through to standard error handling
          }
        }

        settled = true;
        cleanupNetworkListeners();
        const friendly = mapStorageUploadError(err);
        const isCancel =
          (err as { code?: string })?.code === 'storage/canceled' || /canceled/i.test(friendly);
        emit(
          task.snapshot.bytesTransferred,
          task.snapshot.totalBytes,
          isCancel ? 'canceled' : 'error',
          friendly
        );
        reject(new Error(friendly));
      },
      async () => {
        if (settled) return;
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          settled = true;
          cleanupNetworkListeners();
          emit(task.snapshot.totalBytes, task.snapshot.totalBytes, 'success');
          resolve({
            downloadUrl,
            storagePath: params.storagePath,
            bytesTransferred: task.snapshot.bytesTransferred,
            contentType: params.contentType,
          });
        } catch (err) {
          settled = true;
          cleanupNetworkListeners();
          const friendly = mapStorageUploadError(err);
          emit(task.snapshot.bytesTransferred, task.snapshot.totalBytes, 'error', friendly);
          reject(new Error(friendly));
        }
      }
    );
  });
}
