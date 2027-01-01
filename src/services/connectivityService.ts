import { off, onValue, ref } from 'firebase/database';
import { rtdb } from '../firebase';
import { ConnectivityMode, ConnectivitySnapshot } from '../types';
import { resolveApiBaseUrl, resolveApiUrl } from './apiClient';

const PROBE_INTERVAL_MS = 90_000;
const PROBE_TIMEOUT_MS = 5_000;
let lastProbeAttemptTs = 0;
let rateLimitedUntilTs = 0;
let consecutiveProbeFailures = 0;
const CLOCK_OFFSET_STORAGE_KEY = 'cwf_server_clock_offset_ms';

type ConnectivityListener = (snapshot: ConnectivitySnapshot) => void;

function readCachedClockOffset(): number {
  try {
    const raw = localStorage.getItem(CLOCK_OFFSET_STORAGE_KEY);
    const num = Number(raw || '0');
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

function writeCachedClockOffset(offsetMs: number): void {
  try {
    if (Number.isFinite(offsetMs)) {
      localStorage.setItem(CLOCK_OFFSET_STORAGE_KEY, String(Math.round(offsetMs)));
    }
  } catch {
    // Ignore storage error
  }
}

function readNetworkEffectiveType(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string };
    mozConnection?: { effectiveType?: string };
    webkitConnection?: { effectiveType?: string };
  };
  return (
    nav.connection?.effectiveType ||
    nav.mozConnection?.effectiveType ||
    nav.webkitConnection?.effectiveType
  );
}

let state: ConnectivitySnapshot = {
  mode:
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'offline'
      : 'connecting',
  navigatorOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  serverReachable: typeof navigator !== 'undefined' ? navigator.onLine : true,
  rtdbConnected: null,
  isSyncing: false,
  effectiveType: readNetworkEffectiveType(),
  serverClockOffsetMs: readCachedClockOffset(),
  lastCheckedAtMs: Date.now(),
  lastOnlineAtMs: typeof navigator !== 'undefined' && navigator.onLine ? Date.now() : 0,
};

const listeners = new Set<ConnectivityListener>();
let monitorStarted = false;
let probeInFlight: Promise<boolean> | null = null;
let periodicTimer: number | null = null;
let rtdbUnsub: (() => void) | null = null;

function computeMode(s: ConnectivitySnapshot): ConnectivityMode {
  if (!s.navigatorOnline) return 'offline';
  if (!s.serverReachable) {
    // If browser thinks online and RTDB is also false/unavailable after check -> offline
    if (s.rtdbConnected === false) return 'offline';
    return 'connecting';
  }
  if (s.isSyncing) return 'connecting';
  if (s.rtdbConnected === false && Date.now() - s.lastOnlineAtMs < 8_000) {
    return 'connecting';
  }
  return 'online';
}

function emit(): void {
  const mode = computeMode(state);
  const next: ConnectivitySnapshot = { ...state, mode };
  state = next;
  listeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // Listener error should not break other subscribers
    }
  });
}

export async function probeServerConnectivity(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    state = {
      ...state,
      navigatorOnline: false,
      serverReachable: false,
      effectiveType: readNetworkEffectiveType(),
      lastCheckedAtMs: Date.now(),
    };
    emit();
    return false;
  }

  if (probeInFlight) return probeInFlight;

  const now = Date.now();
  if (now < rateLimitedUntilTs) {
    return Promise.resolve(state.serverReachable);
  }
  const minInterval = consecutiveProbeFailures > 1 ? 60_000 : 30_000;
  if (now - lastProbeAttemptTs < minInterval) {
    return Promise.resolve(state.serverReachable);
  }
  lastProbeAttemptTs = now;

  probeInFlight = (async () => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      if (resolveApiBaseUrl().source === 'unconfigured_apk') {
        throw new Error('Unconfigured APK backend URL');
      }
      const reqStart = Date.now();
      const res = await fetch(resolveApiUrl('/api/system/time'), {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      const reqEnd = Date.now();
      if (res.status === 429) {
        // Rate limited by proxy: back off cleanly for at least 2 minutes without chaining /api/health
        const retryAfterSec = Number(res.headers.get('retry-after') || '0');
        rateLimitedUntilTs = reqEnd + Math.max(120_000, retryAfterSec > 0 ? retryAfterSec * 1000 : 0);
        consecutiveProbeFailures += 1;
        throw new Error('HTTP 429 Rate limited');
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        throw new Error('Non-JSON server time response');
      }
      const data = (await res.json().catch(() => ({}))) as { serverTimeMs?: number };
      let nextOffset = state.serverClockOffsetMs;
      if (typeof data.serverTimeMs === 'number' && Number.isFinite(data.serverTimeMs)) {
        const midpoint = Math.round((reqStart + reqEnd) / 2);
        nextOffset = data.serverTimeMs - midpoint;
        writeCachedClockOffset(nextOffset);
      }

      consecutiveProbeFailures = 0;
      state = {
        ...state,
        navigatorOnline: true,
        serverReachable: true,
        serverClockOffsetMs: nextOffset,
        effectiveType: readNetworkEffectiveType(),
        lastCheckedAtMs: reqEnd,
        lastOnlineAtMs: reqEnd,
      };
      emit();
      return true;
    } catch (err) {
      consecutiveProbeFailures += 1;
      const isRateLimited = err instanceof Error && err.message.includes('429');

      // Only attempt fallback ping on /api/health if not already rate-limited
      if (!isRateLimited) {
        try {
          if (resolveApiBaseUrl().source === 'unconfigured_apk') {
            throw new Error('Unconfigured APK backend URL');
          }
          const res2 = await fetch(resolveApiUrl('/api/health'), {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
          });
          if (res2.status === 429) {
            const retryAfterSec = Number(res2.headers.get('retry-after') || '0');
            rateLimitedUntilTs =
              Date.now() + Math.max(120_000, retryAfterSec > 0 ? retryAfterSec * 1000 : 0);
            throw new Error('HTTP 429 Rate limited');
          }
          const ct2 = (res2.headers.get('content-type') || '').toLowerCase();
          if (res2.ok && ct2.includes('application/json')) {
            const data2 = (await res2.json().catch(() => ({}))) as { nowMs?: number };
            const nowMs = Date.now();
            let nextOffset = state.serverClockOffsetMs;
            if (typeof data2.nowMs === 'number' && Number.isFinite(data2.nowMs)) {
              nextOffset = data2.nowMs - nowMs;
              writeCachedClockOffset(nextOffset);
            }
            consecutiveProbeFailures = 0;
            state = {
              ...state,
              navigatorOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
              serverReachable: true,
              serverClockOffsetMs: nextOffset,
              effectiveType: readNetworkEffectiveType(),
              lastCheckedAtMs: nowMs,
              lastOnlineAtMs: nowMs,
            };
            emit();
            return true;
          }
        } catch {
          // Offline or unreachable
        }
      }

      state = {
        ...state,
        navigatorOnline: typeof navigator !== 'undefined' ? navigator.onLine : false,
        serverReachable: false,
        effectiveType: readNetworkEffectiveType(),
        lastCheckedAtMs: Date.now(),
      };
      emit();
      return false;
    } finally {
      window.clearTimeout(timeoutId);
      probeInFlight = null;
    }
  })();

  return probeInFlight;
}

function startMonitorIfNeeded(): void {
  if (monitorStarted || typeof window === 'undefined') return;
  monitorStarted = true;

  const handleOnline = () => {
    state = {
      ...state,
      navigatorOnline: true,
      effectiveType: readNetworkEffectiveType(),
      lastCheckedAtMs: Date.now(),
    };
    emit();
    void probeServerConnectivity();
  };

  const handleOffline = () => {
    state = {
      ...state,
      navigatorOnline: false,
      serverReachable: false,
      isSyncing: false,
      effectiveType: readNetworkEffectiveType(),
      lastCheckedAtMs: Date.now(),
    };
    emit();
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      void probeServerConnectivity();
    }
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  document.addEventListener('visibilitychange', handleVisibility);

  const nav = navigator as Navigator & {
    connection?: { addEventListener?: (ev: string, fn: () => void) => void };
  };
  nav.connection?.addEventListener?.('change', () => {
    state = {
      ...state,
      effectiveType: readNetworkEffectiveType(),
    };
    void probeServerConnectivity();
  });

  if (rtdb) {
    try {
      const connRef = ref(rtdb, '.info/connected');
      const unsub = onValue(
        connRef,
        (snap) => {
          const connected = Boolean(snap.val());
          state = {
            ...state,
            rtdbConnected: connected,
            lastOnlineAtMs: connected ? Date.now() : state.lastOnlineAtMs,
          };
          emit();
        },
        () => {
          // Ignore RTDB info listener permission/init fallback
        }
      );
      rtdbUnsub = () => {
        try {
          off(connRef);
        } catch {
          // Ignore
        }
        unsub();
      };
    } catch {
      rtdbUnsub = null;
    }
  }

  window.setTimeout(() => {
    if (document.visibilityState === 'visible') {
      void probeServerConnectivity();
    }
  }, state.serverClockOffsetMs !== 0 ? 3000 : 1200);
  periodicTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void probeServerConnectivity();
    }
  }, PROBE_INTERVAL_MS);
}

export function subscribeConnectivity(listener: ConnectivityListener): () => void {
  startMonitorIfNeeded();
  listeners.add(listener);
  listener({ ...state, mode: computeMode(state) });
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && periodicTimer !== null) {
      window.clearInterval(periodicTimer);
      periodicTimer = null;
      rtdbUnsub?.();
      rtdbUnsub = null;
      monitorStarted = false;
    }
  };
}

export function setConnectivitySyncing(isSyncing: boolean): void {
  if (state.isSyncing === isSyncing) return;
  state = { ...state, isSyncing };
  emit();
}

export function getCurrentConnectivitySnapshot(): ConnectivitySnapshot {
  return { ...state, mode: computeMode(state) };
}

export function getTrustedServerNowMs(): number {
  return Date.now() + (Number.isFinite(state.serverClockOffsetMs) ? state.serverClockOffsetMs : 0);
}
