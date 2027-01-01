// Centralized Firestore In-Memory TTL/LRU Cache, Request Deduplication, Tracked Operations & Quota Backoff
import {
  type FirestoreFeatureBucket,
  recordFirebaseUsage,
  registerTrackedListener,
  reportFirebaseFailure,
  reportFirebaseSuccess,
} from './firebaseResilienceService';

export class TtlCache<V> {
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly feature: FirestoreFeatureBucket;
  private readonly store = new Map<string, { value: V; expiresAtMs: number }>();

  constructor(options?: { maxEntries?: number; defaultTtlMs?: number; feature?: FirestoreFeatureBucket }) {
    this.maxEntries = Math.max(16, options?.maxEntries ?? 500);
    this.defaultTtlMs = Math.max(1_000, options?.defaultTtlMs ?? 60_000);
    this.feature = options?.feature ?? 'other';
  }

  get(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    recordFirestoreOp('cacheHit', 1, this.feature);
    return entry.value;
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  set(key: string, value: V, ttlMs = this.defaultTtlMs): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAtMs: Date.now() + ttlMs,
    });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

// ============================================================
// IN-FLIGHT REQUEST DEDUPLICATION (COALESCING)
// ============================================================
const inflightRequests = new Map<string, Promise<unknown>>();

export function coalesceRequest<T>(
  key: string,
  factory: () => Promise<T>,
  feature: FirestoreFeatureBucket = 'other'
): Promise<T> {
  const existing = inflightRequests.get(key) as Promise<T> | undefined;
  if (existing) {
    recordFirestoreOp('deduped', 1, feature);
    return existing;
  }
  const promise = factory().finally(() => {
    if (inflightRequests.get(key) === promise) {
      inflightRequests.delete(key);
    }
  });
  inflightRequests.set(key, promise);
  return promise;
}

// ============================================================
// QUOTA & TRANSIENT ERROR RESILIENCE + EXPONENTIAL BACKOFF
// ============================================================
export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  const code =
    typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code.toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    msg.includes('resource_exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota exceeded')
  );
}

export function isMissingIndexError(err: unknown): boolean {
  if (!err) return false;
  const code =
    typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code.toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return code.includes('failed-precondition') || msg.includes('requires an index');
}

export function isTransientFirestoreError(err: unknown): boolean {
  if (!err) return false;
  const code =
    typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code.toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    code.includes('aborted') ||
    code.includes('resource-exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('deadline') ||
    msg.includes('resource_exhausted')
  );
}

const quotaListeners = new Set<(message: string | null) => void>();
let lastQuotaWarningAtMs = 0;

export function subscribeFirestoreQuotaWarning(cb: (message: string | null) => void): () => void {
  quotaListeners.add(cb);
  return () => {
    quotaListeners.delete(cb);
  };
}

export function notifyQuotaWarningIfNeeded(err: unknown): boolean {
  if (!isQuotaExceededError(err)) return false;
  reportFirebaseFailure('firestore', err, 'firestoreCache');
  const now = Date.now();
  if (now - lastQuotaWarningAtMs > 15_000) {
    lastQuotaWarningAtMs = now;
    const msg =
      'Firestore daily free quota reached. Live sync will resume automatically when quota resets at midnight Pacific. Existing cached data remains available.';
    quotaListeners.forEach((cb) => cb(msg));
    if (typeof window !== 'undefined') {
      setTimeout(() => {
        clearQuotaWarning();
      }, 10_000);
    }
  }
  return true;
}

export function clearQuotaWarning(): void {
  quotaListeners.forEach((cb) => cb(null));
}

export async function withFirestoreBackoff<T>(
  operation: () => Promise<T>,
  options?: { maxRetries?: number; baseDelayMs?: number; maxDelayMs?: number }
): Promise<T> {
  const maxRetries = Math.min(4, Math.max(0, options?.maxRetries ?? 2));
  const baseDelayMs = Math.max(150, options?.baseDelayMs ?? 350);
  const maxDelayMs = Math.max(baseDelayMs, options?.maxDelayMs ?? 4000);

  let attempt = 0;
  while (true) {
    try {
      const res = await operation();
      reportFirebaseSuccess('firestore');
      return res;
    } catch (err) {
      notifyQuotaWarningIfNeeded(err);
      // Do NOT retry immediately when quota itself is exhausted — multiplying quota-exceeded calls makes quota worse
      if (isQuotaExceededError(err) || attempt >= maxRetries || !isTransientFirestoreError(err)) {
        reportFirebaseFailure('firestore', err, 'withFirestoreBackoff');
        throw err;
      }
      const jitter = Math.floor(Math.random() * 140);
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt + jitter);
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

// ============================================================
// INSTRUMENTED OPS & LISTENER REGISTRY HELPERS
// ============================================================
export type FirestoreOpKind = 'read' | 'write' | 'delete' | 'cacheHit' | 'deduped';

const opStats: Record<FirestoreOpKind, number> = {
  read: 0,
  write: 0,
  delete: 0,
  cacheHit: 0,
  deduped: 0,
};

export function recordFirestoreOp(
  kind: FirestoreOpKind,
  count = 1,
  feature: FirestoreFeatureBucket = 'other',
  estimatedBytesPerDoc = 1400
): void {
  opStats[kind] += count;
  if (kind === 'deduped') {
    recordFirebaseUsage('dedupedRead', count, feature, estimatedBytesPerDoc);
  } else {
    recordFirebaseUsage(kind, count, feature, estimatedBytesPerDoc);
  }
}

export function getFirestoreOpStats(): Readonly<Record<FirestoreOpKind, number>> {
  return { ...opStats };
}

export function trackFirestoreListener(
  key: string,
  feature: FirestoreFeatureBucket,
  path: string
) {
  return registerTrackedListener(key, feature, path);
}

// ============================================================
// SHARED DOMAIN CACHES ACROSS SERVICES
// ============================================================
export const adminAccessCache = new TtlCache<boolean>({ maxEntries: 64, defaultTtlMs: 5 * 60_000, feature: 'admin_panel' });
export const verifiedBadgeCache = new TtlCache<boolean>({ maxEntries: 1000, defaultTtlMs: 5 * 60_000, feature: 'users' });
export const publicProfileCache = new TtlCache<unknown>({ maxEntries: 400, defaultTtlMs: 2 * 60_000, feature: 'users' });
export const blockPairCache = new TtlCache<boolean>({ maxEntries: 500, defaultTtlMs: 60_000, feature: 'users' });
export const likedPostIdsCache = new TtlCache<Set<string>>({ maxEntries: 32, defaultTtlMs: 2 * 60_000, feature: 'discover' });
export const storyViewersCache = new TtlCache<unknown[]>({ maxEntries: 100, defaultTtlMs: 25_000, feature: 'stories' });
export const adminPlatformCollectionsCache = new TtlCache<unknown>({ maxEntries: 8, defaultTtlMs: 90_000, feature: 'admin_panel' });
export const adminLiveStatsCache = new TtlCache<unknown>({ maxEntries: 4, defaultTtlMs: 60_000, feature: 'admin_panel' });

export function invalidateBlockPairCache(uidA: string, uidB: string): void {
  blockPairCache.delete(`${uidA}:${uidB}`);
  blockPairCache.delete(`${uidB}:${uidA}`);
}

export function clearAllFirestoreCaches(): void {
  adminAccessCache.clear();
  verifiedBadgeCache.clear();
  publicProfileCache.clear();
  blockPairCache.clear();
  likedPostIdsCache.clear();
  storyViewersCache.clear();
  adminPlatformCollectionsCache.clear();
  adminLiveStatsCache.clear();
}
