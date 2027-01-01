export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.27.0';

export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : '2.27.0-local';

export const APP_BUILT_AT: string =
  typeof __APP_BUILT_AT__ !== 'undefined' ? __APP_BUILT_AT__ : new Date().toISOString();

export const APP_SHORT_BUILD_ID: string = (() => {
  const plusIdx = APP_BUILD_ID.indexOf('+');
  if (plusIdx !== -1) return APP_BUILD_ID.slice(plusIdx + 1).toUpperCase();
  const parts = APP_BUILD_ID.split('-');
  return (parts[parts.length - 1] || APP_BUILD_ID).toUpperCase();
})();

export interface AppVersionManifest {
  version: string;
  buildId: string;
  builtAt: string;
  env?: string;
  checkedAtMs?: number;
}

export interface RemoteUpdatePolicy {
  appId?: string;
  appName?: string;
  releaseVersion?: string;
  minRequiredVersion?: string;
  latestTitle?: string;
  description?: string;
  releaseNotes?: string;
  releaseDate?: string;
  updateUrl?: string;
  fcmTopic?: string;
  notificationsEnabled?: boolean;
  activeReleaseId?: string;
  hasPublishedRelease?: boolean;
  isReceiptUpdated?: boolean;
  isReceiptRead?: boolean;
  autoApplyWhenIdle?: boolean;
  mandatory?: boolean;
  forceSyncNonce?: number;
}

export type UpdateDetectionSource = 'sw' | 'manifest' | 'admin' | 'chunk-error' | null;

export interface AppUpdateState {
  appId: string;
  appName: string;
  currentVersion: string;
  currentBuildId: string;
  currentBuiltAt: string;
  latestVersion: string;
  minRequiredVersion: string;
  latestBuildId: string;
  latestBuiltAt: string;
  latestTitle: string;
  description: string;
  releaseNotes: string;
  releaseDate: string;
  updateUrl: string;
  fcmTopic: string;
  notificationsEnabled: boolean;
  activeReleaseId: string;
  updateAvailable: boolean;
  mandatory: boolean;
  autoApplyWhenIdle: boolean;
  dismissed: boolean;
  isChecking: boolean;
  isUpdating: boolean;
  updateStage: 'idle' | 'clearing-cache' | 'activating-sw' | 'reloading';
  source: UpdateDetectionSource;
  swStatus: 'unsupported' | 'initializing' | 'active' | 'waiting' | 'updating' | 'unregistered';
  lastCheckedAtMs: number | null;
  checkResultMessage: string | null;
  error: string | null;
}

export function normalizeSemver(raw?: string): string {
  return String(raw || '').trim().replace(/^v/i, '').split('-')[0].split('+')[0];
}

export function compareSemver(aRaw?: string, bRaw?: string): number {
  const aParts = normalizeSemver(aRaw)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const bParts = normalizeSemver(bRaw)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(3, aParts.length, bParts.length);
  for (let i = 0; i < len; i += 1) {
    const aVal = aParts[i] || 0;
    const bVal = bParts[i] || 0;
    if (aVal > bVal) return 1;
    if (aVal < bVal) return -1;
  }
  return 0;
}

