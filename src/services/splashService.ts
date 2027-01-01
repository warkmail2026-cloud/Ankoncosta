import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  DEFAULT_SPLASH_SCREEN_CONFIG,
  SplashAnimationType,
  SplashScreenConfig,
} from '../types';

export const SPLASH_CACHE_KEY = 'cwf_splash_config_cache';

export const SPLASH_ANIMATION_OPTIONS: Array<{
  id: SplashAnimationType;
  label: string;
  description: string;
}> = [
  { id: 'fade-in', label: 'Fade In', description: 'Clean opacity & soft scale reveal' },
  { id: 'zoom-in', label: 'Zoom In', description: 'Dynamic spring scale pop entrance' },
  { id: 'bounce', label: 'Bounce', description: 'Elastic drop-in bounce motion' },
  { id: 'slide-up', label: 'Slide Up', description: 'Smooth vertical rise reveal' },
  { id: 'rotate', label: 'Rotate', description: 'Crisp rotational spin reveal' },
  { id: 'pulse', label: 'Pulse', description: 'Rhythmic breathing scale pulse' },
  { id: 'glow', label: 'Glow', description: 'Luminous radial aura shimmer' },
  { id: '3d', label: '3D Animation', description: 'Perspective 3D depth flip & settle' },
];

const VALID_ANIMATIONS = new Set<SplashAnimationType>([
  'fade-in',
  'zoom-in',
  'bounce',
  'slide-up',
  'rotate',
  'pulse',
  'glow',
  '3d',
]);

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(val)) {
    return val;
  }
  return fallback;
}

export function sanitizeSplashConfig(
  raw?: Partial<SplashScreenConfig> | Record<string, unknown> | null
): SplashScreenConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SPLASH_SCREEN_CONFIG };
  }
  const r = raw as Record<string, unknown>;
  const animRaw = typeof r.animation === 'string' ? (r.animation as SplashAnimationType) : undefined;
  const animation: SplashAnimationType =
    animRaw && VALID_ANIMATIONS.has(animRaw) ? animRaw : DEFAULT_SPLASH_SCREEN_CONFIG.animation;

  const rawSpeed = Number(r.animationSpeed);
  const animationSpeed = Number.isFinite(rawSpeed)
    ? Math.round(Math.min(2.5, Math.max(0.5, rawSpeed)) * 100) / 100
    : DEFAULT_SPLASH_SCREEN_CONFIG.animationSpeed;

  const rawDur = Number(r.durationMs);
  const durationMs = Number.isFinite(rawDur)
    ? Math.round(Math.min(5000, Math.max(500, rawDur)))
    : DEFAULT_SPLASH_SCREEN_CONFIG.durationMs;

  const brandName =
    typeof r.brandName === 'string' && r.brandName.trim()
      ? r.brandName.trim().slice(0, 60)
      : DEFAULT_SPLASH_SCREEN_CONFIG.brandName;

  const logoUrl =
    typeof r.logoUrl === 'string' ? r.logoUrl.trim().slice(0, 400000) : DEFAULT_SPLASH_SCREEN_CONFIG.logoUrl;

  const loadingStyleRaw = String(r.loadingStyle || '');
  const loadingStyle: SplashScreenConfig['loadingStyle'] =
    loadingStyleRaw === 'none' ||
    loadingStyleRaw === 'bar' ||
    loadingStyleRaw === 'spinner' ||
    loadingStyleRaw === 'dots' ||
    loadingStyleRaw === 'pulse-ring' ||
    loadingStyleRaw === 'orbit' ||
    loadingStyleRaw === 'skeleton-shimmer'
      ? loadingStyleRaw
      : 'bar';

  const loadingText =
    typeof r.loadingText === 'string'
      ? r.loadingText.trim().slice(0, 80)
      : DEFAULT_SPLASH_SCREEN_CONFIG.loadingText;

  const tapToSkip =
    typeof r.tapToSkip === 'boolean' ? r.tapToSkip : true;

  const bgEffectRaw = String(r.bgEffect || '');
  const bgEffect: SplashScreenConfig['bgEffect'] =
    bgEffectRaw === 'none' ||
    bgEffectRaw === 'gradient-wave' ||
    bgEffectRaw === 'particles' ||
    bgEffectRaw === 'floating-orbs' ||
    bgEffectRaw === 'glow'
      ? bgEffectRaw
      : 'glow';

  const customBgImageUrl =
    typeof r.customBgImageUrl === 'string' ? r.customBgImageUrl.trim().slice(0, 350000) : '';

  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_SPLASH_SCREEN_CONFIG.enabled,
    brandName,
    textColor: sanitizeHexColor(r.textColor, DEFAULT_SPLASH_SCREEN_CONFIG.textColor),
    backgroundColor: sanitizeHexColor(
      r.backgroundColor,
      DEFAULT_SPLASH_SCREEN_CONFIG.backgroundColor
    ),
    logoUrl: logoUrl || DEFAULT_SPLASH_SCREEN_CONFIG.logoUrl,
    animation,
    animationSpeed,
    durationMs,
    loadingStyle,
    loadingText,
    tapToSkip,
    showProgressIndicator:
      typeof r.showProgressIndicator === 'boolean' ? r.showProgressIndicator : true,
    customBgImageUrl,
    bgEffect,
    updatedAtMs: typeof r.updatedAtMs === 'number' ? r.updatedAtMs : undefined,
  };
}

export function getCachedSplashConfig(): SplashScreenConfig {
  try {
    const raw = localStorage.getItem(SPLASH_CACHE_KEY);
    if (!raw) return { ...DEFAULT_SPLASH_SCREEN_CONFIG };
    return sanitizeSplashConfig(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    return { ...DEFAULT_SPLASH_SCREEN_CONFIG };
  }
}

export function cacheSplashConfig(cfg: SplashScreenConfig): void {
  try {
    localStorage.setItem(SPLASH_CACHE_KEY, JSON.stringify(sanitizeSplashConfig(cfg)));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function subscribePublicSplashConfig(
  onData: (cfg: SplashScreenConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'splash'),
    (snap) => {
      if (!snap.exists()) return;
      const clean = sanitizeSplashConfig(snap.data() as Record<string, unknown>);
      cacheSplashConfig(clean);
      onData(clean);
    },
    () => {
      // Keep cached splash config on offline/network errors
    }
  );
}

export async function savePublicSplashMirror(cfg: SplashScreenConfig): Promise<void> {
  const clean = sanitizeSplashConfig(cfg);
  cacheSplashConfig(clean);
  await setDoc(doc(db, 'app_config', 'splash'), {
    enabled: clean.enabled,
    brandName: clean.brandName,
    textColor: clean.textColor,
    backgroundColor: clean.backgroundColor,
    logoUrl: clean.logoUrl,
    animation: clean.animation,
    animationSpeed: clean.animationSpeed,
    durationMs: clean.durationMs,
    loadingStyle: clean.loadingStyle || 'bar',
    loadingText: clean.loadingText || '',
    tapToSkip: clean.tapToSkip !== false,
    showProgressIndicator: clean.showProgressIndicator !== false,
    customBgImageUrl: clean.customBgImageUrl || '',
    bgEffect: clean.bgEffect || 'glow',
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Converts any uploaded image file (PNG/JPG/WebP/SVG) into a compact,
 * transparency-preserving data URL capped at 256x256px for instant cached startup.
 */
export function processSplashLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (PNG, JPG, WebP, or SVG).'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      reject(new Error('Logo file must be 5 MB or smaller.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read the selected logo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unable to decode this image file.'));
      img.onload = () => {
        const maxDim = 256;
        let width = img.naturalWidth || 256;
        let height = img.naturalHeight || 256;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.max(1, Math.round((height * maxDim) / width));
            width = maxDim;
          } else {
            width = Math.max(1, Math.round((width * maxDim) / height));
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image optimization is unavailable in this browser.'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/webp', 0.88);
        if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 180000) {
          dataUrl = canvas.toDataURL('image/png');
        }
        if (dataUrl.length > 220000) {
          const smallCanvas = document.createElement('canvas');
          const sW = Math.max(64, Math.round(width * 0.65));
          const sH = Math.max(64, Math.round(height * 0.65));
          smallCanvas.width = sW;
          smallCanvas.height = sH;
          const sCtx = smallCanvas.getContext('2d');
          if (sCtx) {
            sCtx.drawImage(canvas, 0, 0, sW, sH);
            dataUrl = smallCanvas.toDataURL('image/png');
          }
        }
        if (dataUrl.length > 240000) {
          reject(new Error('Compressed logo still exceeds size limit. Please use a simpler or smaller image.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const parse = (hex: string): [number, number, number] | null => {
    const clean = hex.replace('#', '');
    if (clean.length === 3) {
      return [
        parseInt(clean[0] + clean[0], 16),
        parseInt(clean[1] + clean[1], 16),
        parseInt(clean[2] + clean[2], 16),
      ];
    }
    if (clean.length >= 6) {
      return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
      ];
    }
    return null;
  };
  const a = parse(hexA);
  const b = parse(hexB);
  if (!a || !b) return 7;
  const lum = (rgb: [number, number, number]) => {
    const [r, g, bl] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const l1 = lum(a);
  const l2 = lum(b);
  const brightest = Math.max(l1, l2);
  const darkest = Math.min(l1, l2);
  return Math.round(((brightest + 0.05) / (darkest + 0.05)) * 10) / 10;
}
