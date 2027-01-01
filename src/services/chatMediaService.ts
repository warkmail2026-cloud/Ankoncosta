import { auth } from '../firebase';
import {
  MEDIA_UPLOAD_LIMITS_MB,
  sanitizeUploadFileName,
  startResumableStorageUpload,
  validateMediaUpload,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from './resumableMediaUpload';

export interface UploadedChatMedia {
  url: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  usedFallback?: boolean;
  savedBytes?: number;
}

export function compressImageFile(file: File, maxDim = 960, quality = 0.76): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image processing unavailable in this browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > 280000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.55);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function compressImageToBlob(
  file: Blob,
  maxDim = 640,
  quality = 0.56
): Promise<Blob> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(file);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(file);
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob && blob.size > 0 && blob.size < file.size) {
              resolve(blob);
            } else {
              resolve(file);
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadChatMediaFile(params: {
  chatId: string;
  senderId: string;
  file: File | Blob;
  fileName: string;
  mimeType: string;
  maxUploadSizeMb?: number;
  dataSaverEnabled?: boolean;
  onProgress?: (pct: number) => void;
  onDetailedProgress?: (progress: ResumableUploadProgress) => void;
  onTaskCreated?: (controller: ResumableUploadController) => void;
}): Promise<UploadedChatMedia> {
  const {
    chatId,
    senderId,
    file,
    fileName,
    mimeType,
    maxUploadSizeMb,
    dataSaverEnabled = false,
    onProgress,
    onDetailedProgress,
    onTaskCreated,
  } = params;

  if (!auth.currentUser) {
    throw new Error('Please sign in before uploading chat media.');
  }

  const originalSize = file.size;
  let uploadBlob: File | Blob = file;
  let effectiveMime = mimeType;

  if (dataSaverEnabled && mimeType.startsWith('image/') && !mimeType.includes('gif')) {
    const compressed = await compressImageToBlob(file, 640, 0.56);
    if (compressed.size < file.size) {
      uploadBlob = compressed;
      effectiveMime = compressed.type || 'image/jpeg';
    }
  }

  const validation = validateMediaUpload({
    fileName,
    mimeType: effectiveMime,
    sizeBytes: uploadBlob.size,
    category: 'chat_media',
    maxSizeMbOverride: maxUploadSizeMb,
    ownerUid: senderId,
    currentAuthUid: auth.currentUser.uid,
  });
  if (!validation.ok) {
    throw new Error(validation.error || 'Selected file failed validation.');
  }

  const safeName = sanitizeUploadFileName(fileName, 'attachment');
  const storagePath = `chat_media/${chatId}/${senderId}/${Date.now()}_${safeName}`;

  const result = await startResumableStorageUpload({
    storagePath,
    file: uploadBlob,
    fileName: safeName,
    contentType: validation.normalizedMimeType || 'application/octet-stream',
    ownerUid: senderId,
    onTaskCreated,
    onProgress: (prog) => {
      onProgress?.(prog.percent);
      onDetailedProgress?.(prog);
    },
  });

  const savedBytes = Math.max(0, originalSize - uploadBlob.size);
  return {
    url: result.downloadUrl,
    fileName: safeName,
    fileSize: uploadBlob.size,
    mimeType: result.contentType,
    usedFallback: false,
    savedBytes,
  };
}

export async function uploadStoryMediaFile(params: {
  uid: string;
  storyId: string;
  file: File | Blob;
  fileName: string;
  mimeType: string;
  maxUploadSizeMb?: number;
  onProgress?: (pct: number) => void;
  onDetailedProgress?: (progress: ResumableUploadProgress) => void;
  onTaskCreated?: (controller: ResumableUploadController) => void;
}): Promise<UploadedChatMedia> {
  const {
    uid,
    storyId,
    file,
    fileName,
    mimeType,
    maxUploadSizeMb = MEDIA_UPLOAD_LIMITS_MB.STORY_VIDEO_MAX,
    onProgress,
    onDetailedProgress,
    onTaskCreated,
  } = params;

  if (!auth.currentUser) {
    throw new Error('Please sign in before uploading story media.');
  }

  const validation = validateMediaUpload({
    fileName,
    mimeType,
    sizeBytes: file.size,
    category: 'story_media',
    maxSizeMbOverride: maxUploadSizeMb,
    ownerUid: uid,
    currentAuthUid: auth.currentUser.uid,
  });
  if (!validation.ok) {
    throw new Error(validation.error || 'Story media failed validation.');
  }

  const safeName = sanitizeUploadFileName(fileName, 'story_media');
  const storagePath = `stories/${uid}/${storyId}/${Date.now()}_${safeName}`;

  const result = await startResumableStorageUpload({
    storagePath,
    file,
    fileName: safeName,
    contentType: validation.normalizedMimeType || 'application/octet-stream',
    ownerUid: uid,
    onTaskCreated,
    onProgress: (prog) => {
      onProgress?.(prog.percent);
      onDetailedProgress?.(prog);
    },
  });

  return {
    url: result.downloadUrl,
    fileName: safeName,
    fileSize: file.size,
    mimeType: result.contentType,
    usedFallback: false,
  };
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
