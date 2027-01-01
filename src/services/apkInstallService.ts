import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { apiFetch, parseApiJson, resolveApiUrl } from './apiClient';

export type AppUpdateMode = 'optional' | 'recommended' | 'force';

export interface ApkReleaseStatus {
  ok: boolean;
  available: boolean;
  enabled: boolean;
  isPublished?: boolean;
  publishedAtMs?: number;
  source: 'local_file' | 'external_url' | 'unavailable' | 'disabled';
  versionName: string;
  versionCode: number;
  minimumSupportedVersionCode?: number;
  updateMode?: AppUpdateMode;
  releaseDate?: string;
  fileName: string;
  fileSizeBytes: number | null;
  fileSizeLabel?: string;
  sha256: string | null;
  releaseNotes: string;
  minAndroidSdk: number;
  signingVerified: boolean;
  downloadUrl: string | null;
  externalUrlConfigured: boolean;
  telegramChannelUrl?: string;
  downloadCount?: number;
  lastDownloadAtMs?: number;
  updatedAtMs: number;
  setupInstructions?: string;
}

export interface ApkReleaseConfig {
  enabled: boolean;
  versionName: string;
  versionCode: number;
  minimumSupportedVersionCode?: number;
  updateMode?: AppUpdateMode;
  isPublished?: boolean;
  publishedAtMs?: number;
  releaseDate?: string;
  externalApkUrl: string;
  telegramChannelUrl?: string;
  fileSizeLabel?: string;
  sha256: string;
  minAndroidSdk: number;
  releaseNotes: string;
  signingVerified: boolean;
  createdBy?: string;
  updatedAtMs: number;
}

export interface UpdateHistoryEntry {
  id: string;
  versionName: string;
  versionCode: number;
  minimumSupportedVersionCode: number;
  updateMode: AppUpdateMode;
  releaseDate: string;
  releaseNotes: string;
  fileSizeBytes: number | null;
  fileSizeLabel: string;
  sha256: string;
  externalApkUrl: string;
  telegramChannelUrl: string;
  isPublished: boolean;
  publishedAtMs: number;
  createdBy: string;
  downloadCount: number;
}

export interface UpdateAdminStatsResponse {
  ok: boolean;
  stats: {
    downloadCount: number;
    completedCount: number;
    failedCount: number;
    telegramClickCount: number;
    pwaInstallCount: number;
    lastDownloadAtMs: number;
    byVersion: Record<string, number>;
  };
  history: UpdateHistoryEntry[];
  recentEvents: Array<{
    eventType: string;
    versionName: string;
    versionCode: number;
    platform: string;
    atMs: number;
  }>;
  serverApkAvailable: boolean;
  serverApkFileName: string | null;
  serverApkSizeBytes: number | null;
  serverApkSha256: string | null;
  meta: ApkReleaseConfig;
}

export const DEFAULT_APK_RELEASE_CONFIG: ApkReleaseConfig = {
  enabled: true,
  versionName: '2.27.0',
  versionCode: 2270,
  minimumSupportedVersionCode: 0,
  updateMode: 'optional',
  isPublished: true,
  publishedAtMs: 0,
  releaseDate: '',
  externalApkUrl: '',
  telegramChannelUrl: '',
  fileSizeLabel: '',
  sha256: '',
  minAndroidSdk: 26,
  releaseNotes: '',
  signingVerified: false,
  createdBy: '',
  updatedAtMs: 0,
};

export function validateTelegramChannelUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (host !== 't.me' && host !== 'telegram.me' && !host.endsWith('.t.me')) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function isRunningInsideNativeAndroidShell(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };
  try {
    if (w.Capacitor?.isNativePlatform?.() && w.Capacitor.getPlatform?.() === 'android') {
      return true;
    }
  } catch {
    // Ignore
  }
  return false;
}

export function isRunningAsPwaStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    (window.navigator as unknown as { standalone?: boolean })?.standalone === true
  );
}

export function detectClientPlatformLabel(): string {
  if (typeof navigator === 'undefined') return 'web';
  if (isRunningInsideNativeAndroidShell()) return 'android_apk';
  if (isRunningAsPwaStandalone()) return 'pwa_standalone';
  const ua = navigator.userAgent.toLowerCase();
  if (/android/.test(ua)) return 'android_browser';
  if (/iphone|ipad|ipod/.test(ua)) return 'ios_browser';
  return 'desktop_web';
}

export function isForceUpdateRequired(params: {
  installedVersionCode?: number;
  latestVersionCode?: number;
  minimumSupportedVersionCode?: number;
  updateMode?: AppUpdateMode;
}): boolean {
  const installed = Number(params.installedVersionCode || 0);
  const minSupported = Number(params.minimumSupportedVersionCode || 0);
  if (!Number.isFinite(installed) || installed <= 0) return false;
  if (minSupported > 0 && installed < minSupported) return true;
  if (
    params.updateMode === 'force' &&
    typeof params.latestVersionCode === 'number' &&
    params.latestVersionCode > installed &&
    minSupported <= 0
  ) {
    return true;
  }
  return false;
}

export async function fetchApkReleaseStatus(): Promise<ApkReleaseStatus> {
  const res = await apiFetch('/api/apk/status', {
    withAuth: false,
    timeoutMs: 12_000,
  });
  return parseApiJson<ApkReleaseStatus>(res, 'Unable to load APK release status.');
}

export async function fetchLatestUpdateInfo(): Promise<ApkReleaseStatus> {
  const res = await apiFetch('/api/updates/latest', {
    withAuth: false,
    timeoutMs: 12_000,
  });
  return parseApiJson<ApkReleaseStatus>(res, 'Unable to check latest update info.');
}

export async function fetchUpdateHistory(): Promise<{
  ok: boolean;
  history: UpdateHistoryEntry[];
}> {
  const res = await apiFetch('/api/updates/history', {
    withAuth: false,
    timeoutMs: 12_000,
  });
  return parseApiJson<{ ok: boolean; history: UpdateHistoryEntry[] }>(
    res,
    'Unable to load update history.'
  );
}

export async function trackUpdateEvent(params: {
  eventType: 'started' | 'completed' | 'failed' | 'telegram_click' | 'pwa_install';
  versionName?: string;
  versionCode?: number;
}): Promise<void> {
  try {
    await apiFetch('/api/updates/download-track', {
      method: 'POST',
      withAuth: false,
      timeoutMs: 6_000,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType: params.eventType,
        versionName: params.versionName || '',
        versionCode: params.versionCode || 0,
        platform: detectClientPlatformLabel(),
      }),
    });
  } catch {
    // Telemetry tracking should never block user flows
  }
}

export async function fetchAdminUpdateStats(): Promise<UpdateAdminStatsResponse> {
  const res = await apiFetch('/api/updates/admin/stats', {
    withAuth: true,
    timeoutMs: 12_000,
  });
  return parseApiJson<UpdateAdminStatsResponse>(res, 'Unable to load update statistics.');
}

export async function publishUpdateReleaseAdmin(
  payload: Partial<ApkReleaseConfig> & { recordHistory?: boolean }
): Promise<{ ok: boolean; meta: ApkReleaseConfig; historyCount: number }> {
  const res = await apiFetch('/api/updates/admin/publish', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 15_000,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiJson<{ ok: boolean; meta: ApkReleaseConfig; historyCount: number }>(
    res,
    'Unable to publish update release.'
  );
}

export function getApkDownloadHref(): string {
  return resolveApiUrl('/api/apk/download');
}

export interface ApkDownloadProgress {
  loadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  stage: 'downloading' | 'verifying' | 'saving';
}

export interface ApkDownloadResult {
  usedDirectFallback: boolean;
  verifiedSha256: boolean;
  computedSha256: string | null;
  byteLength: number;
}

export function triggerDirectApkDownload(fileName?: string): void {
  if (typeof document === 'undefined') return;
  const href = getApkDownloadHref();
  const link = document.createElement('a');
  link.href = href;
  link.download = fileName || 'chat-with-friend-latest.apk';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    try {
      document.body.removeChild(link);
    } catch {
      // Ignore cleanup race
    }
  }, 500);
}

async function computeArrayBufferSha256(buffer: ArrayBuffer): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function downloadApkWithProgress(params: {
  fileName?: string;
  expectedSha256?: string | null;
  knownSizeBytes?: number | null;
  signal?: AbortSignal;
  onProgress?: (progress: ApkDownloadProgress) => void;
}): Promise<ApkDownloadResult> {
  const cleanName = params.fileName || 'chat-with-friend-latest.apk';
  const href = getApkDownloadHref();

  let res: Response;
  try {
    res = await fetch(href, {
      method: 'GET',
      signal: params.signal,
      credentials: 'omit',
      cache: 'no-store',
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Download cancelled.');
    }
    // Cross-origin redirect/CORS restricted downloads still work cleanly via browser anchor download
    triggerDirectApkDownload(cleanName);
    return {
      usedDirectFallback: true,
      verifiedSha256: false,
      computedSha256: null,
      byteLength: 0,
    };
  }

  if (!res.ok) {
    let errMsg = `APK download failed (HTTP ${res.status}).`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json?.error) errMsg = json.error;
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(errMsg);
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json')) {
    throw new Error('The server did not return a valid Android APK binary.');
  }

  const headerSize = Number(res.headers.get('content-length') || '0');
  const totalBytes =
    Number.isFinite(headerSize) && headerSize > 0
      ? headerSize
      : params.knownSizeBytes && params.knownSizeBytes > 0
        ? params.knownSizeBytes
        : null;
  const serverSha256 = (res.headers.get('x-apk-sha256') || params.expectedSha256 || '')
    .trim()
    .toLowerCase();

  let blob: Blob;
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    let loadedBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const copy = new Uint8Array(value.byteLength);
        copy.set(value);
        chunks.push(copy);
        loadedBytes += value.byteLength;
        params.onProgress?.({
          loadedBytes,
          totalBytes,
          percent: totalBytes ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100)) : null,
          stage: 'downloading',
        });
      }
    }
    blob = new Blob(chunks, { type: 'application/vnd.android.package-archive' });
  } else {
    blob = await res.blob();
    params.onProgress?.({
      loadedBytes: blob.size,
      totalBytes: blob.size || totalBytes,
      percent: 100,
      stage: 'downloading',
    });
  }

  if (blob.size < 1024) {
    throw new Error('Downloaded APK file appears incomplete. Please retry.');
  }

  let computedSha256: string | null = null;
  let verifiedSha256 = false;
  if (serverSha256 && /^[a-f0-9]{64}$/.test(serverSha256)) {
    params.onProgress?.({
      loadedBytes: blob.size,
      totalBytes: blob.size,
      percent: 100,
      stage: 'verifying',
    });
    const arrBuf = await blob.arrayBuffer();
    computedSha256 = await computeArrayBufferSha256(arrBuf);
    if (computedSha256) {
      if (computedSha256 !== serverSha256) {
        throw new Error('APK SHA-256 integrity verification failed. Please retry download.');
      }
      verifiedSha256 = true;
    }
  }

  params.onProgress?.({
    loadedBytes: blob.size,
    totalBytes: blob.size,
    percent: 100,
    stage: 'saving',
  });

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = cleanName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
    try {
      document.body.removeChild(link);
    } catch {
      // Ignore cleanup race
    }
  }, 5000);

  return {
    usedDirectFallback: false,
    verifiedSha256,
    computedSha256,
    byteLength: blob.size,
  };
}

export function formatApkFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return 'Release Binary';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function sdkToAndroidVersionLabel(sdk?: number): string {
  const code = Number(sdk || 26);
  if (code >= 35) return 'Android 15+';
  if (code === 34) return 'Android 14+';
  if (code === 33) return 'Android 13+';
  if (code >= 31) return 'Android 12+';
  if (code === 30) return 'Android 11+';
  if (code === 29) return 'Android 10+';
  if (code === 28) return 'Android 9+';
  return 'Android 8.0+';
}

export async function fetchApkReleaseConfig(): Promise<ApkReleaseConfig> {
  try {
    const snap = await getDoc(doc(db, 'app_config', 'apk_release'));
    if (!snap.exists()) return { ...DEFAULT_APK_RELEASE_CONFIG };
    const data = snap.data() as Partial<ApkReleaseConfig>;
    const rawMode = data.updateMode;
    const updateMode: AppUpdateMode =
      rawMode === 'force' || rawMode === 'recommended' ? rawMode : 'optional';
    return {
      enabled: data.enabled ?? true,
      versionName: String(data.versionName || DEFAULT_APK_RELEASE_CONFIG.versionName).slice(0, 40),
      versionCode: Number(data.versionCode || DEFAULT_APK_RELEASE_CONFIG.versionCode),
      minimumSupportedVersionCode: Number(data.minimumSupportedVersionCode || 0),
      updateMode,
      isPublished: data.isPublished ?? true,
      publishedAtMs: Number(data.publishedAtMs || 0),
      releaseDate: String(data.releaseDate || '').slice(0, 40),
      externalApkUrl: String(data.externalApkUrl || '').slice(0, 800),
      telegramChannelUrl: String(data.telegramChannelUrl || '').slice(0, 400),
      fileSizeLabel: String(data.fileSizeLabel || '').slice(0, 40),
      sha256: String(data.sha256 || '').replace(/[^a-fA-F0-9]/g, '').slice(0, 64),
      minAndroidSdk: Number(data.minAndroidSdk || 26),
      releaseNotes: String(data.releaseNotes || '').slice(0, 2000),
      signingVerified: Boolean(data.signingVerified),
      createdBy: String(data.createdBy || '').slice(0, 120),
      updatedAtMs: Number(data.updatedAtMs || 0),
    };
  } catch {
    return { ...DEFAULT_APK_RELEASE_CONFIG };
  }
}

export async function saveApkReleaseConfig(cfg: ApkReleaseConfig): Promise<void> {
  const now = Date.now();
  await setDoc(
    doc(db, 'app_config', 'apk_release'),
    {
      enabled: Boolean(cfg.enabled),
      versionName: cfg.versionName.trim().slice(0, 40) || '2.27.0',
      versionCode: Math.max(1, Math.round(Number(cfg.versionCode || 1))),
      minimumSupportedVersionCode: Math.max(
        0,
        Math.round(Number(cfg.minimumSupportedVersionCode || 0))
      ),
      updateMode:
        cfg.updateMode === 'force' || cfg.updateMode === 'recommended'
          ? cfg.updateMode
          : 'optional',
      isPublished: cfg.isPublished !== false,
      publishedAtMs: cfg.isPublished !== false ? Number(cfg.publishedAtMs || now) : 0,
      releaseDate: String(cfg.releaseDate || new Date(now).toISOString().slice(0, 10))
        .trim()
        .slice(0, 40),
      externalApkUrl: cfg.externalApkUrl.trim().slice(0, 800),
      telegramChannelUrl: String(cfg.telegramChannelUrl || '').trim().slice(0, 400),
      fileSizeLabel: String(cfg.fileSizeLabel || '').trim().slice(0, 40),
      sha256: cfg.sha256.trim().replace(/[^a-fA-F0-9]/g, '').slice(0, 64),
      minAndroidSdk: Math.max(21, Math.min(36, Math.round(Number(cfg.minAndroidSdk || 26)))),
      releaseNotes: cfg.releaseNotes.trim().slice(0, 2000),
      signingVerified: Boolean(cfg.signingVerified),
      createdBy: String(cfg.createdBy || '').trim().slice(0, 120),
      updatedAtMs: now,
    },
    { merge: true }
  );
}
