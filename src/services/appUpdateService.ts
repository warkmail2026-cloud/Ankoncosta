import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  APP_BUILD_ID,
  APP_BUILT_AT,
  APP_VERSION,
  AppUpdateState,
  AppVersionManifest,
  compareSemver,
  normalizeSemver,
  RemoteUpdatePolicy,
  UpdateDetectionSource,
} from '../version';

const RELOAD_GUARD_KEY = 'cwf_update_reload_guard_v1';
const DISMISSED_KEYS_STORAGE = 'cwf_dismissed_update_keys_v1';
const APPLIED_KEYS_STORAGE = 'cwf_applied_update_keys_v1';
const PENDING_APPLY_STORAGE = 'cwf_pending_apply_v1';
const AUTO_CHECK_MIN_INTERVAL_MS = 5 * 60 * 1000;
const RATE_LIMIT_COOLDOWN_MS = 120_000;

function isPreviewGatewayOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return /^ais-(dev|pre)-/i.test(window.location.hostname || '');
  } catch {
    return false;
  }
}

interface PendingApplyRecord {
  key: string;
  prevVersion: string;
  prevBuildId: string;
  remoteVersion: string;
  remoteBuildId: string;
  ts: number;
}

const APP_ASSET_CACHE_PREFIXES = [
  'workbox-precache',
  'workbox-runtime',
  'vite-pwa',
  'cwf-static-assets',
];

let state: AppUpdateState = {
  appId: 'cwf_web_pwa',
  appName: 'NEXUS CHAT PRO',
  currentVersion: APP_VERSION,
  currentBuildId: APP_BUILD_ID,
  currentBuiltAt: APP_BUILT_AT,
  latestVersion: APP_VERSION,
  minRequiredVersion: '1.0.0',
  latestBuildId: APP_BUILD_ID,
  latestBuiltAt: APP_BUILT_AT,
  latestTitle: '',
  description: '',
  releaseNotes: '',
  releaseDate: '',
  updateUrl: '',
  fcmTopic: 'app_updates_cwf_web_pwa',
  notificationsEnabled: true,
  activeReleaseId: '',
  updateAvailable: false,
  mandatory: false,
  autoApplyWhenIdle: false,
  dismissed: false,
  isChecking: false,
  isUpdating: false,
  updateStage: 'idle',
  source: null,
  swStatus:
    typeof window !== 'undefined' && 'serviceWorker' in navigator
      ? 'initializing'
      : 'unsupported',
  lastCheckedAtMs: null,
  checkResultMessage: null,
  error: null,
};

const listeners = new Set<(next: AppUpdateState) => void>();

let initialized = false;
let swRegistration: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let reloadInitiated = false;
let userInitiatedUpdate = false;
let lastAutoCheckTs = 0;
let rateLimitedUntilTs = 0;
let inFlightUpdateCheck: Promise<{ updateAvailable: boolean; manifest: AppVersionManifest | null }> | null = null;
let lastObservedForceNonce: number | null = null;
let hasActiveCallCheck: (() => boolean) | null = null;
let onBeforeApplyUpdateCb: ((stateSnapshot: AppUpdateState) => Promise<void> | void) | null = null;

export function setBeforeApplyUpdateHook(
  fn: ((stateSnapshot: AppUpdateState) => Promise<void> | void) | null
): void {
  onBeforeApplyUpdateCb = fn;
}

function emit(patch: Partial<AppUpdateState>) {
  state = { ...state, ...patch };
  listeners.forEach((cb) => {
    try {
      cb(state);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getAppUpdateState(): AppUpdateState {
  return state;
}

export function subscribeAppUpdateState(listener: (next: AppUpdateState) => void): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

export function setUpdateCallActivityGuard(fn: (() => boolean) | null): void {
  hasActiveCallCheck = fn;
}

function getUpdateStorageKey(releaseId?: string, version?: string): string {
  const cleanRel = (releaseId || '').trim();
  if (cleanRel) return `rel:${cleanRel}`;
  const cleanVer = normalizeSemver(version);
  return cleanVer ? `ver:${cleanVer}` : '';
}

function readStoredUpdateKeys(storageKey: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string' && v.length > 0)
      : [];
  } catch {
    return [];
  }
}

function isUpdateKeyStored(storageKey: string, key: string): boolean {
  if (!key) return false;
  return readStoredUpdateKeys(storageKey).includes(key);
}

function storeUpdateKey(storageKey: string, key: string): void {
  if (!key || typeof window === 'undefined') return;
  try {
    const prev = readStoredUpdateKeys(storageKey).filter((k) => k !== key);
    prev.push(key);
    window.localStorage.setItem(storageKey, JSON.stringify(prev.slice(-40)));
  } catch {
    // Ignore storage quota/access errors
  }
}

function savePendingApply(record: PendingApplyRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PENDING_APPLY_STORAGE, JSON.stringify(record));
  } catch {
    // Ignore storage access errors
  }
}

function consumeAndFinalizePendingApply(remote?: AppVersionManifest | null): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(PENDING_APPLY_STORAGE);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<PendingApplyRecord>;
    if (!parsed || typeof parsed.ts !== 'number') {
      window.localStorage.removeItem(PENDING_APPLY_STORAGE);
      return;
    }
    const buildChanged =
      (parsed.prevBuildId && parsed.prevBuildId !== APP_BUILD_ID) ||
      (parsed.prevVersion && parsed.prevVersion !== APP_VERSION);
    const matchesLatestRemote = Boolean(
      remote &&
        remote.buildId === APP_BUILD_ID &&
        (!remote.version || compareSemver(remote.version, APP_VERSION) <= 0)
    );
    const staleEntry = Date.now() - parsed.ts > 5 * 60 * 1000;

    if (buildChanged || matchesLatestRemote || (!remote && Date.now() - parsed.ts < 90_000)) {
      if (parsed.key) {
        storeUpdateKey(APPLIED_KEYS_STORAGE, parsed.key);
        storeUpdateKey(DISMISSED_KEYS_STORAGE, parsed.key);
      }
      window.localStorage.removeItem(PENDING_APPLY_STORAGE);
    } else if (staleEntry) {
      window.localStorage.removeItem(PENDING_APPLY_STORAGE);
    }
  } catch {
    try {
      window.localStorage.removeItem(PENDING_APPLY_STORAGE);
    } catch {
      // Ignore
    }
  }
}

function getReloadGuard(): { buildId: string; ts: number } | null {
  try {
    const raw = sessionStorage.getItem(RELOAD_GUARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { buildId?: string; ts?: number };
    if (typeof parsed.buildId === 'string' && typeof parsed.ts === 'number') {
      return { buildId: parsed.buildId, ts: parsed.ts };
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function setReloadGuard(buildId: string): void {
  try {
    sessionStorage.setItem(
      RELOAD_GUARD_KEY,
      JSON.stringify({ buildId, ts: Date.now() })
    );
  } catch {
    // Ignore storage access errors
  }
}

function isReloadLoopBlocked(targetBuildId: string): boolean {
  const guard = getReloadGuard();
  if (!guard) return false;
  return guard.buildId === targetBuildId && Date.now() - guard.ts < 15_000;
}

/**
 * Clears ONLY static app-shell & precache CacheStorage buckets.
 * Preserves Firebase Auth (IndexedDB), Firestore offline cache, Push SW IndexedDB,
 * localStorage preferences, and sessionStorage state.
 */
export async function invalidateOutdatedAppCaches(): Promise<number> {
  if (typeof window === 'undefined' || !('caches' in window)) return 0;
  let cleared = 0;
  try {
    const keys = await window.caches.keys();
    await Promise.all(
      keys.map(async (cacheName) => {
        const shouldPurge = APP_ASSET_CACHE_PREFIXES.some((prefix) =>
          cacheName.startsWith(prefix)
        );
        if (shouldPurge) {
          const ok = await window.caches.delete(cacheName);
          if (ok) cleared += 1;
        }
      })
    );
  } catch {
    // Ignore restricted cache storage environments
  }
  return cleared;
}

async function unregisterAppShellServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
      regs.map(async (reg) => {
        const scriptUrl =
          reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
        // Preserve Firebase Cloud Messaging push worker so notifications stay subscribed
        if (scriptUrl.includes('firebase-messaging-sw.js')) return;
        await reg.unregister().catch(() => {});
      })
    );
  } catch {
    // Ignore restricted SW environments
  }
}

export async function fetchRemoteVersionManifest(): Promise<AppVersionManifest | null> {
  if (typeof window === 'undefined') return null;
  if (Date.now() < rateLimitedUntilTs) return null;

  const cacheBust = `t=${Date.now()}`;
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '')
      : '';
  let runtimeBase = '';
  try {
    runtimeBase = String(localStorage.getItem('cwf_api_base_url') || '').trim().replace(/\/+$/, '');
  } catch {
    // Ignore storage access errors
  }
  const apiBase = runtimeBase || envBase;
  const apiVersionUrl = apiBase ? `${apiBase}/api/version?${cacheBust}` : `/api/version?${cacheBust}`;
  // Avoid double-hitting /version.json on same-origin preview unless cross-origin apiBase fails
  const urls = apiBase ? [apiVersionUrl, `/version.json?${cacheBust}`] : [apiVersionUrl];

  for (const url of urls) {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      const isCrossOrigin = /^https?:\/\//i.test(url) && !url.startsWith(window.location.origin);
      const res = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        credentials: isCrossOrigin ? 'omit' : 'same-origin',
        headers: {
          'Cache-Control': 'no-cache, no-store',
          Pragma: 'no-cache',
        },
        signal: controller.signal,
      }).finally(() => window.clearTimeout(timeout));

      if (res.status === 429) {
        const retryAfterSec = Number(res.headers.get('retry-after') || '0');
        const cooldownMs = Math.max(RATE_LIMIT_COOLDOWN_MS, retryAfterSec > 0 ? retryAfterSec * 1000 : 0);
        rateLimitedUntilTs = Date.now() + cooldownMs;
        return null;
      }
      if (!res.ok) continue;
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) continue;
      const data = (await res.json()) as Partial<AppVersionManifest>;
      if (typeof data.version === 'string' && typeof data.buildId === 'string') {
        return {
          version: data.version,
          buildId: data.buildId,
          builtAt: typeof data.builtAt === 'string' ? data.builtAt : '',
          env: typeof data.env === 'string' ? data.env : undefined,
          checkedAtMs: Date.now(),
        };
      }
    } catch {
      // Try fallback endpoint
    }
  }
  return null;
}

function markUpdateDetected(params: {
  source: Exclude<UpdateDetectionSource, null>;
  version?: string;
  buildId?: string;
  builtAt?: string;
  mandatory?: boolean;
  releaseNotes?: string;
  unDismiss?: boolean;
}) {
  const nextVersion = params.version || state.latestVersion || APP_VERSION;
  const nextBuildId = params.buildId || state.latestBuildId || APP_BUILD_ID;
  const nextBuiltAt = params.builtAt || state.latestBuiltAt || APP_BUILT_AT;

  emit({
    updateAvailable: true,
    latestVersion: nextVersion,
    latestBuildId: nextBuildId,
    latestBuiltAt: nextBuiltAt,
    source: state.source === 'chunk-error' ? 'chunk-error' : params.source,
    mandatory: state.mandatory || Boolean(params.mandatory),
    releaseNotes: params.releaseNotes ?? state.releaseNotes,
    dismissed: params.unDismiss ? false : state.dismissed,
    checkResultMessage: `Update ready: v${nextVersion}`,
    error: null,
  });
}

function performSafePageReload(targetBuildId: string) {
  if (reloadInitiated) return;
  reloadInitiated = true;
  setReloadGuard(targetBuildId || APP_BUILD_ID);
  emit({ updateStage: 'reloading', isUpdating: true });

  try {
    window.location.reload();
  } catch {
    window.location.assign(window.location.href);
  }
}

export async function checkForAppUpdate(options?: {
  manual?: boolean;
}): Promise<{ updateAvailable: boolean; manifest: AppVersionManifest | null }> {
  const manual = Boolean(options?.manual);
  if (state.isUpdating) {
    return { updateAvailable: state.updateAvailable, manifest: null };
  }

  const now = Date.now();
  if (!manual && now < rateLimitedUntilTs) {
    return { updateAvailable: state.updateAvailable, manifest: null };
  }
  if (!manual && now - lastAutoCheckTs < AUTO_CHECK_MIN_INTERVAL_MS) {
    return { updateAvailable: state.updateAvailable, manifest: null };
  }
  if (inFlightUpdateCheck) {
    return inFlightUpdateCheck;
  }
  lastAutoCheckTs = now;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (manual) {
      emit({
        checkResultMessage: 'You appear to be offline. Connect to the internet to check for updates.',
        error: 'Offline',
      });
    }
    return { updateAvailable: state.updateAvailable, manifest: null };
  }

  emit({
    isChecking: true,
    error: null,
    ...(manual ? { checkResultMessage: null } : {}),
  });

  inFlightUpdateCheck = (async () => {
    try {
      const skipSwInPreview = import.meta.env.DEV || isPreviewGatewayOrigin();
      const swPromise = (async () => {
        if (skipSwInPreview || !('serviceWorker' in navigator)) return false;
        try {
          const reg =
            swRegistration || (await navigator.serviceWorker.getRegistration('/')) || null;
          if (reg) {
            swRegistration = reg;
            await reg.update();
            if (reg.waiting) {
              emit({ swStatus: 'waiting' });
              return true;
            }
          }
        } catch {
          // Ignore SW update check errors in restricted contexts
        }
        return false;
      })();

      const [swHasWaiting, remote] = await Promise.all([
        swPromise,
        fetchRemoteVersionManifest(),
      ]);

      consumeAndFinalizePendingApply(remote);

      const isDevOrPreviewBuild = Boolean(
        import.meta.env.DEV ||
          isPreviewGatewayOrigin() ||
          remote?.buildId?.includes('-dev-') ||
          APP_BUILD_ID.includes('-dev-')
      );
      const hasRemoteBuildIdDiff = Boolean(
        !isDevOrPreviewBuild &&
          remote?.buildId &&
          APP_BUILD_ID &&
          remote.buildId !== APP_BUILD_ID &&
          remote.buildId !== 'dev-build' &&
          APP_BUILD_ID !== 'dev-build'
      );
      const hasRemoteVersionDiff = Boolean(
        remote?.version && compareSemver(remote.version, APP_VERSION) > 0
      );
      const hasRemoteBuildNewer = Boolean(
        remote &&
          (hasRemoteVersionDiff || hasRemoteBuildIdDiff) &&
          !isReloadLoopBlocked(remote.buildId)
      );

    const activeKey = getUpdateStorageKey(state.activeReleaseId, state.latestVersion);
    const alreadyApplied = isUpdateKeyStored(APPLIED_KEYS_STORAGE, activeKey);

    const hasRemotePolicyNewer =
      !alreadyApplied &&
      Boolean(state.activeReleaseId) &&
      (compareSemver(state.latestVersion, APP_VERSION) > 0 ||
        (Boolean(state.minRequiredVersion) &&
          compareSemver(APP_VERSION, state.minRequiredVersion) < 0));

    if (swHasWaiting && (manual || hasRemoteBuildNewer || state.source === 'chunk-error')) {
      markUpdateDetected({
        source: 'sw',
        version: remote?.version || state.latestVersion,
        buildId: remote?.buildId || state.latestBuildId,
        builtAt: remote?.builtAt || state.latestBuiltAt,
        unDismiss: manual,
      });
      emit({ isChecking: false, lastCheckedAtMs: Date.now() });
      return { updateAvailable: true, manifest: remote };
    }

    if (hasRemoteBuildNewer && remote) {
      markUpdateDetected({
        source: 'manifest',
        version: remote.version,
        buildId: remote.buildId,
        builtAt: remote.builtAt,
        unDismiss: manual,
      });
      emit({ isChecking: false, lastCheckedAtMs: Date.now() });
      return { updateAvailable: true, manifest: remote };
    }

    if (hasRemotePolicyNewer) {
      markUpdateDetected({
        source: 'admin',
        version: state.latestVersion,
        mandatory: state.mandatory,
        unDismiss: manual,
      });
      emit({ isChecking: false, lastCheckedAtMs: Date.now() });
      return { updateAvailable: true, manifest: remote };
    }

      emit({
        isChecking: false,
        lastCheckedAtMs: Date.now(),
        checkResultMessage: manual
          ? `You are on the latest version (v${APP_VERSION}).`
          : state.checkResultMessage,
      });
      return { updateAvailable: state.updateAvailable, manifest: remote };
    } catch (err) {
      emit({
        isChecking: false,
        lastCheckedAtMs: Date.now(),
        error: err instanceof Error ? err.message : 'Unable to check for updates.',
        ...(manual
          ? { checkResultMessage: 'Could not reach update server. Try again shortly.' }
          : {}),
      });
      return { updateAvailable: state.updateAvailable, manifest: null };
    } finally {
      inFlightUpdateCheck = null;
    }
  })();

  return inFlightUpdateCheck;
}

export async function applyAppUpdate(): Promise<void> {
  if (state.isUpdating) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    emit({ error: 'Offline: Reconnect to download the latest version.' });
    return;
  }

  userInitiatedUpdate = true;
  const targetBuild = state.latestBuildId || APP_BUILD_ID;
  const activeKey = getUpdateStorageKey(state.activeReleaseId, state.latestVersion);
  if (activeKey) {
    // Store pending-apply record so we finalize APPLIED_KEYS_STORAGE cleanly after reload succeeds
    savePendingApply({
      key: activeKey,
      prevVersion: APP_VERSION,
      prevBuildId: APP_BUILD_ID,
      remoteVersion: state.latestVersion,
      remoteBuildId: targetBuild,
      ts: Date.now(),
    });
    storeUpdateKey(DISMISSED_KEYS_STORAGE, activeKey);
  }
  emit({
    isUpdating: true,
    updateStage: 'activating-sw',
    error: null,
  });

  try {
    if (onBeforeApplyUpdateCb) {
      await Promise.race([
        Promise.resolve(onBeforeApplyUpdateCb(state)),
        new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
      ]).catch(() => {});
    }

    // If admin configured an external store/APK URL for a different origin, navigate to it after recording receipt
    const trimmedUpdateUrl = (state.updateUrl || '').trim();
    if (trimmedUpdateUrl && /^https?:\/\//i.test(trimmedUpdateUrl)) {
      try {
        const parsed = new URL(trimmedUpdateUrl);
        if (parsed.origin !== window.location.origin) {
          if (activeKey) {
            storeUpdateKey(APPLIED_KEYS_STORAGE, activeKey);
          }
          emit({
            isUpdating: false,
            updateStage: 'idle',
            updateAvailable: false,
            dismissed: true,
            mandatory: false,
          });
          window.location.assign(trimmedUpdateUrl);
          return;
        }
      } catch {
        // Ignore malformed external URL and proceed with PWA reload
      }
    }

    // 1. Try cleanly activating any waiting Service Worker BEFORE touching its precache
    const reg =
      swRegistration ||
      ('serviceWorker' in navigator
        ? (await navigator.serviceWorker.getRegistration('/')) || null
        : null);

    if (reg && !reg.waiting) {
      await reg.update().catch(() => {});
    }

    let controllerSwitched = false;
    if (reg?.waiting && 'serviceWorker' in navigator) {
      emit({ swStatus: 'updating' });
      const controllerSwitchPromise = new Promise<boolean>((resolve) => {
        const timer = window.setTimeout(() => resolve(false), 1200);
        const onChange = () => {
          window.clearTimeout(timer);
          navigator.serviceWorker.removeEventListener('controllerchange', onChange);
          resolve(true);
        };
        navigator.serviceWorker.addEventListener('controllerchange', onChange);
      });
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      if (updateSWFn) {
        void updateSWFn(false).catch(() => {});
      }
      controllerSwitched = await controllerSwitchPromise;
    }

    // 2. If no waiting SW activated cleanly (e.g., chunk-error or stale precached index.html),
    // unregister old app-shell service workers and purge app-shell caches right before reload.
    emit({ updateStage: 'clearing-cache' });
    if (!controllerSwitched) {
      await unregisterAppShellServiceWorkers();
    }
    await invalidateOutdatedAppCaches();

    // 3. Always execute safe cache-revalidated reload without relying solely on SW controllerchange
    performSafePageReload(targetBuild);
  } catch {
    await unregisterAppShellServiceWorkers().catch(() => {});
    await invalidateOutdatedAppCaches().catch(() => {});
    performSafePageReload(targetBuild);
  }
}

export function dismissUpdateNotification(): void {
  if (state.mandatory) return;
  const activeKey = getUpdateStorageKey(state.activeReleaseId, state.latestVersion);
  if (activeKey) {
    storeUpdateKey(DISMISSED_KEYS_STORAGE, activeKey);
  }
  emit({ dismissed: true });
}

export function syncRemoteUpdatePolicy(policy?: RemoteUpdatePolicy | null): void {
  if (!policy) return;

  const nextAuto = Boolean(policy.autoApplyWhenIdle);
  const nextTitle = typeof policy.latestTitle === 'string' ? policy.latestTitle.trim() : '';
  const nextDescription = typeof policy.description === 'string' ? policy.description.trim() : '';
  const nextNotes = typeof policy.releaseNotes === 'string' ? policy.releaseNotes.trim() : '';
  const nextDate = typeof policy.releaseDate === 'string' ? policy.releaseDate.trim() : '';
  const nextUpdateUrl = typeof policy.updateUrl === 'string' ? policy.updateUrl.trim() : '';
  const nextAppId = typeof policy.appId === 'string' && policy.appId.trim() ? policy.appId.trim() : 'cwf_web_pwa';
  const nextAppName = typeof policy.appName === 'string' && policy.appName.trim() ? policy.appName.trim() : state.appName;
  const nextFcmTopic = typeof policy.fcmTopic === 'string' && policy.fcmTopic.trim() ? policy.fcmTopic.trim() : `app_updates_${nextAppId}`;
  const nextNotifEnabled =
    typeof policy.notificationsEnabled === 'boolean' ? policy.notificationsEnabled : true;
  const nextReleaseId =
    typeof policy.activeReleaseId === 'string' ? policy.activeReleaseId.trim() : '';
  const hasPublishedRelease =
    typeof policy.hasPublishedRelease === 'boolean'
      ? policy.hasPublishedRelease
      : Boolean(nextReleaseId);

  const cleanRemoteVersion = normalizeSemver(policy.releaseVersion);
  const cleanMinVersion = normalizeSemver(policy.minRequiredVersion);
  const belowMinRequired = Boolean(
    hasPublishedRelease &&
      cleanMinVersion &&
      compareSemver(APP_VERSION, cleanMinVersion) < 0
  );
  const nextMandatory = hasPublishedRelease && (Boolean(policy.mandatory) || belowMinRequired);
  const remoteIsNewer = Boolean(
    hasPublishedRelease &&
      ((cleanRemoteVersion && compareSemver(cleanRemoteVersion, APP_VERSION) > 0) ||
        belowMinRequired)
  );

  const releaseKey = getUpdateStorageKey(nextReleaseId, cleanRemoteVersion);
  const alreadyApplied =
    Boolean(policy.isReceiptUpdated) ||
    isUpdateKeyStored(APPLIED_KEYS_STORAGE, releaseKey);
  const alreadyDismissed =
    Boolean(policy.isReceiptRead) ||
    isUpdateKeyStored(DISMISSED_KEYS_STORAGE, releaseKey);

  const isForceNonceBump = Boolean(
    typeof policy.forceSyncNonce === 'number' &&
      policy.forceSyncNonce > 0 &&
      lastObservedForceNonce !== null &&
      policy.forceSyncNonce !== lastObservedForceNonce
  );
  if (typeof policy.forceSyncNonce === 'number' && policy.forceSyncNonce > 0) {
    lastObservedForceNonce = policy.forceSyncNonce;
  }

  const patch: Partial<AppUpdateState> = {
    appId: nextAppId,
    appName: nextAppName,
    autoApplyWhenIdle: nextAuto,
    mandatory:
      state.source === 'chunk-error'
        ? true
        : alreadyApplied
          ? false
          : nextMandatory,
    notificationsEnabled: nextNotifEnabled,
    latestTitle: nextTitle,
    description: nextDescription,
    releaseNotes: nextNotes,
    releaseDate: nextDate,
    updateUrl: nextUpdateUrl,
    fcmTopic: nextFcmTopic,
    activeReleaseId: nextReleaseId,
  };

  if (cleanRemoteVersion) {
    patch.latestVersion = cleanRemoteVersion;
  }
  if (cleanMinVersion) {
    patch.minRequiredVersion = cleanMinVersion;
  }

  if (remoteIsNewer && !alreadyApplied) {
    patch.updateAvailable = true;
    patch.source = state.source === 'chunk-error' ? 'chunk-error' : 'admin';
    if (nextMandatory) {
      patch.dismissed = false;
    } else if (alreadyDismissed) {
      patch.dismissed = true;
    } else if (nextReleaseId !== state.activeReleaseId || isForceNonceBump) {
      patch.dismissed = false;
    }
    patch.checkResultMessage = cleanRemoteVersion
      ? `Update available: v${cleanRemoteVersion}`
      : `Minimum required version: v${cleanMinVersion}`;
  } else if (state.source === 'admin' || alreadyApplied || !hasPublishedRelease) {
    // Either Admin hasn't published a newer release, or the user already applied this release
    if (state.source !== 'chunk-error') {
      patch.updateAvailable = false;
      patch.source = null;
      patch.mandatory = false;
      if (alreadyApplied) {
        patch.dismissed = true;
        patch.checkResultMessage = `You are on the latest version (v${cleanRemoteVersion || APP_VERSION}).`;
      }
    }
  }

  emit(patch);
}

function watchRegistration(reg: ServiceWorkerRegistration) {
  swRegistration = reg;
  if (reg.waiting) {
    emit({ swStatus: 'waiting' });
  } else if (reg.active) {
    emit({ swStatus: 'active' });
  }

  reg.addEventListener('updatefound', () => {
    const installing = reg.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed') {
        if (navigator.serviceWorker.controller) {
          emit({ swStatus: 'waiting' });
        } else {
          emit({ swStatus: 'active' });
        }
      }
    });
  });
}

export function initAppUpdateManager(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Finalize any pending update receipt once the newly booted build loads
  consumeAndFinalizePendingApply();

  // Listen for dynamic JS chunk failures without swallowing the rejection (preventDefault resolves __vitePreload to undefined and crashes React.lazy)
  window.addEventListener('vite:preloadError', () => {
    if (isPreviewGatewayOrigin() && Date.now() < rateLimitedUntilTs) {
      return;
    }
    markUpdateDetected({
      source: 'chunk-error',
      mandatory: !isPreviewGatewayOrigin(),
      unDismiss: !isPreviewGatewayOrigin(),
      releaseNotes:
        'A newer deployment or temporary network limit interrupted a module download. Wait a moment and tap Reload if needed.',
    });
  });

  if ('serviceWorker' in navigator) {
    // Reload only when user explicitly accepted an update or autoApplyWhenIdle is enabled for an admin-published update
    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (userInitiatedUpdate || (state.updateAvailable && state.autoApplyWhenIdle)) {
        if (hasActiveCallCheck && hasActiveCallCheck() && !userInitiatedUpdate) {
          return;
        }
        performSafePageReload(state.latestBuildId || APP_BUILD_ID);
      }
    });

    if (import.meta.env.DEV || isPreviewGatewayOrigin()) {
      // Disable Workbox precaching on dev and AI Studio preview gateways so 85+ chunk files are never bulk-fetched on boot
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          regs.forEach((reg) => {
            const scriptUrl =
              reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
            if (scriptUrl.includes('firebase-messaging-sw.js')) return;
            void reg.unregister();
          });
        })
        .catch(() => {});
      emit({ swStatus: 'unregistered' });
    } else {
      try {
        updateSWFn = registerSW({
          immediate: true,
          onNeedRefresh() {
            emit({ swStatus: 'waiting' });
            markUpdateDetected({
              source: 'sw',
              version: state.latestVersion,
              buildId: state.latestBuildId,
              builtAt: state.latestBuiltAt,
            });
          },
          onOfflineReady() {
            if (state.swStatus === 'initializing') {
              emit({ swStatus: 'active' });
            }
          },
          onRegisteredSW(_swUrl, reg) {
            if (reg) {
              watchRegistration(reg);
            }
          },
          onRegisterError() {
            emit({ swStatus: 'unregistered' });
          },
        });
      } catch {
        emit({ swStatus: 'unregistered' });
      }
    }
  } else {
    emit({ swStatus: 'unsupported' });
  }

  // Automatic background version manifest checks on boot (delayed), visibility resume, and every 5 minutes
  window.setTimeout(() => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdate({ manual: false });
    }
  }, 6000);

  const onResumeCheck = () => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdate({ manual: false });
    }
  };
  document.addEventListener('visibilitychange', onResumeCheck);
  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdate({ manual: false });
    }
  }, 5 * 60 * 1000);
}

export function useAppUpdate() {
  const [updateState, setUpdateState] = useState<AppUpdateState>(() => getAppUpdateState());

  useEffect(() => {
    return subscribeAppUpdateState(setUpdateState);
  }, []);

  return {
    ...updateState,
    checkForUpdates: () => checkForAppUpdate({ manual: true }),
    applyUpdate: () => applyAppUpdate(),
    dismissUpdate: () => dismissUpdateNotification(),
  };
}
