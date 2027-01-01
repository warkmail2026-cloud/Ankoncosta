import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, storage } from '../firebase';
import type { MarketplaceProduct } from '../types/marketplace';

export const MAX_PRODUCT_IMAGES = 12;
export const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB (matches storage.rules)

const ALLOWED_IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif|heic|heif|avif)$/i;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/avif',
]);

export interface UploadedMarketplaceMedia {
  downloadUrl: string;
  storagePath: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface ProductMediaUploadOptions {
  folder?: 'product_images' | 'store_logos' | 'store_covers' | 'review_photos' | 'return_evidence';
  maxWidth?: number;
  quality?: number;
  onProgress?: (percent: number) => void;
}

export function validateProductImageFile(file: File): { valid: boolean; error?: string } {
  if (!file) return { valid: false, error: 'No image file provided.' };
  const mime = (file.type || '').toLowerCase();
  const hasValidMime = mime ? ALLOWED_MIME_TYPES.has(mime) || mime.startsWith('image/') : false;
  const hasValidExt = ALLOWED_IMAGE_EXT_RE.test(file.name || '');

  if (!hasValidMime && !hasValidExt) {
    return {
      valid: false,
      error: `Unsupported file format "${file.name}". Please upload JPG, PNG, WebP, GIF, HEIC, or AVIF images.`,
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: `File "${file.name}" is empty.` };
  }
  if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Image "${file.name}" is ${sizeMb} MB, exceeding the 10 MB per-image limit.`,
    };
  }
  return { valid: true };
}

export function validateAndNormalizeImageUrl(rawUrl: string): {
  valid: boolean;
  url: string;
  error?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, url: '', error: 'Please enter an image URL.' };
  }
  if (trimmed.length > 2048) {
    return { valid: false, url: '', error: 'Image URL exceeds 2048 characters.' };
  }
  if (trimmed.startsWith('data:image/')) {
    return {
      valid: false,
      url: '',
      error: 'Direct base64 data URLs cannot be pasted here. Upload the image file or use an HTTPS image URL.',
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      url: '',
      error: 'Invalid URL format. Please enter a full URL starting with https://',
    };
  }
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    return {
      valid: false,
      url: '',
      error: 'Only secure HTTPS image URLs (https://...) are allowed.',
    };
  }
  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    if (!isLocalHttp) {
      return { valid: false, url: '', error: 'Image URL host is not valid.' };
    }
  }
  return { valid: true, url: parsed.toString() };
}

export function parseMultipleImageUrls(rawText: string): string[] {
  return String(rawText || '')
    .split(/[\n,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function probeImageUrlReachable(url: string, timeoutMs = 9000): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve({ ok: true });
      return;
    }
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        error: 'Timed out verifying image URL. Check that the link is public and fast to load.',
      });
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({ ok: true });
      } else {
        resolve({ ok: false, error: 'URL did not return a valid renderable image.' });
      }
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve({
        ok: false,
        error: 'Broken or unreachable image URL (failed to load image preview).',
      });
    };

    img.src = url;
  });
}

async function optimizeImageBlobForStorage(
  file: File,
  maxWidth = 1400,
  quality = 0.84
): Promise<{ blob: Blob; ext: string; contentType: string }> {
  const mime = (file.type || '').toLowerCase();
  // Preserve animated GIFs directly when within size limits
  if (mime === 'image/gif' || file.name.toLowerCase().endsWith('.gif')) {
    return { blob: file, ext: 'gif', contentType: 'image/gif' };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          const fallbackExt = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
          resolve({ blob: file, ext: fallbackExt, contentType: mime || 'image/jpeg' });
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (webpBlob) => {
            if (webpBlob && webpBlob.size > 0) {
              URL.revokeObjectURL(objectUrl);
              resolve({ blob: webpBlob, ext: 'webp', contentType: 'image/webp' });
            } else {
              canvas.toBlob(
                (jpegBlob) => {
                  URL.revokeObjectURL(objectUrl);
                  if (jpegBlob && jpegBlob.size > 0) {
                    resolve({ blob: jpegBlob, ext: 'jpg', contentType: 'image/jpeg' });
                  } else {
                    const fallbackExt = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
                    resolve({ blob: file, ext: fallbackExt, contentType: mime || 'image/jpeg' });
                  }
                },
                'image/jpeg',
                quality
              );
            }
          },
          'image/webp',
          quality
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        const fallbackExt = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        resolve({ blob: file, ext: fallbackExt, contentType: mime || 'image/jpeg' });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const fallbackExt = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      resolve({ blob: file, ext: fallbackExt, contentType: mime || 'image/jpeg' });
    };
    img.src = objectUrl;
  });
}

function formatStorageUploadError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  if (code === 'storage/unauthorized') {
    return 'Permission denied uploading to Firebase Storage. Verify your account email in Security Settings or use an HTTPS Image URL.';
  }
  if (code === 'storage/canceled') {
    return 'Upload was cancelled.';
  }
  if (code === 'storage/quota-exceeded') {
    return 'Storage quota temporarily reached. Please try again later or paste an HTTPS Image URL.';
  }
  if (code === 'storage/retry-limit-exceeded') {
    return 'Network timeout during upload. Please check your connection and retry.';
  }
  return err instanceof Error ? err.message : 'Failed to upload image to Firebase Storage.';
}

export async function uploadMarketplaceImageToStorage(
  file: File,
  opts: ProductMediaUploadOptions = {}
): Promise<UploadedMarketplaceMedia> {
  const user = auth.currentUser;
  if (!user?.uid) {
    throw new Error('You must be signed in to upload marketplace images.');
  }

  const check = validateProductImageFile(file);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid image file.');
  }

  const folder = opts.folder || 'product_images';
  const optimized = await optimizeImageBlobForStorage(
    file,
    opts.maxWidth ?? (folder === 'store_logos' ? 512 : 1400),
    opts.quality ?? 0.84
  );
  if (optimized.blob.size > MAX_PRODUCT_IMAGE_BYTES) {
    throw new Error('Optimized image still exceeds the 10 MB Storage limit.');
  }

  const baseStem = (file.name || 'product_img')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .slice(0, 36) || 'image';
  const safeExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'avif'].includes(optimized.ext)
    ? optimized.ext
    : 'webp';
  const uniqueName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${baseStem}.${safeExt}`;
  const storagePath = `marketplace_media/${folder}/${user.uid}/${uniqueName}`;
  const storageRef = ref(storage, storagePath);

  opts.onProgress?.(5);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, optimized.blob, {
      contentType: optimized.contentType,
      cacheControl: 'public, max-age=31536000',
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0) {
          const pct = Math.max(5, Math.min(98, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)));
          opts.onProgress?.(pct);
        }
      },
      (error) => {
        reject(new Error(formatStorageUploadError(error)));
      },
      () => {
        void getDownloadURL(task.snapshot.ref)
          .then((downloadUrl) => {
            opts.onProgress?.(100);
            resolve({
              downloadUrl,
              storagePath,
              fileName: uniqueName,
              contentType: optimized.contentType,
              sizeBytes: optimized.blob.size,
            });
          })
          .catch((err) => {
            reject(new Error(formatStorageUploadError(err)));
          });
      }
    );
  });
}

export function isOwnedMarketplaceStorageUrl(url: string, uid?: string | null): boolean {
  const cleanUid = (uid || auth.currentUser?.uid || '').trim();
  if (!cleanUid || !url) return false;
  return (
    url.includes('firebasestorage.googleapis.com') &&
    url.includes(encodeURIComponent(`marketplace_media/product_images/${cleanUid}/`))
  );
}

/**
 * Safely deletes Firebase Storage product image objects ONLY when no active/non-removed
 * marketplace product still references the same download URL.
 */
export async function safelyDeleteUnreferencedStorageImages(
  removedUrls: string[],
  remainingActiveProducts: MarketplaceProduct[]
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !removedUrls.length) return;

  const referencedUrls = new Set<string>();
  for (const prod of remainingActiveProducts) {
    if (prod.status === 'removed') continue;
    for (const img of prod.images || []) {
      referencedUrls.add(img);
    }
  }

  const candidates = Array.from(new Set(removedUrls)).filter(
    (u) => isOwnedMarketplaceStorageUrl(u, uid) && !referencedUrls.has(u)
  );
  if (!candidates.length) return;

  await Promise.all(
    candidates.map(async (url) => {
      try {
        await deleteObject(ref(storage, url));
      } catch {
        // Ignore non-existent or already-deleted storage files safely
      }
    })
  );
}
