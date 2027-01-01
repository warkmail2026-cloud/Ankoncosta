export type FirebaseServiceName = 'firestore' | 'auth' | 'rtdb' | 'storage';

export type FirestoreFeatureBucket =
  | 'chats'
  | 'messages'
  | 'presence'
  | 'notifications'
  | 'stories'
  | 'discover'
  | 'games'
  | 'admin_panel'
  | 'users'
  | 'config_sync'
  | 'other';

export type ServiceCircuitState =
  | 'healthy'
  | 'degraded'
  | 'circuit_open'
  | 'quota_limited';

export type QuotaAlertSeverity =
  | 'normal'
  | 'warning_70'
  | 'high_85'
  | 'critical_95'
  | 'exhausted';

export type FirebaseErrorCategory =
  | 'quota_exhausted'
  | 'billing_restricted'
  | 'network_offline'
  | 'service_unavailable'
  | 'auth_error'
  | 'permission_denied'
  | 'unknown';

export interface ServiceCircuitStatus {
  service: FirebaseServiceName;
  state: ServiceCircuitState;
  consecutiveFailures: number;
  lastErrorAtMs: number;
  cooldownUntilMs: number;
  lastSuccessAtMs: number;
  lastCategory: FirebaseErrorCategory | null;
  lastMessage: string;
}

export interface FeatureUsageMetrics {
  feature: FirestoreFeatureBucket;
  reads: number;
  writes: number;
  deletes: number;
  listenerEvents: number;
  cacheHits: number;
  dedupedReads: number;
  estimatedBytes: number;
  lastOpAtMs: number;
}

export interface ActiveListenerInfo {
  key: string;
  feature: FirestoreFeatureBucket;
  path: string;
  mountCount: number;
  startedAtMs: number;
  lastEventAtMs: number;
  docsDelivered: number;
}

export interface DuplicateListenerWarning {
  key: string;
  feature: FirestoreFeatureBucket;
  path: string;
  duplicateCount: number;
  detectedAtMs: number;
  message: string;
}

export interface SpikeWarningRecord {
  id: string;
  feature: FirestoreFeatureBucket;
  opsPerMin: number;
  thresholdPerMin: number;
  detectedAtMs: number;
  message: string;
}

export interface DailyFirebaseUsageMetrics {
  dateUtc: string;
  reads: number;
  writes: number;
  deletes: number;
  listenerEvents: number;
  cacheHits: number;
  dedupedReads: number;
  estimatedBytes: number;
  errors: number;
  quotaTrips: number;
}

export interface ResilienceEventRecord {
  id: string;
  timestampMs: number;
  service: FirebaseServiceName;
  category: FirebaseErrorCategory;
  severity: 'info' | 'warning' | 'critical';
  contextPath?: string;
  message: string;
}

export interface ResilienceSnapshot {
  overallStatus: 'healthy' | 'degraded' | 'outage' | 'quota_alert';
  quotaSeverity: QuotaAlertSeverity;
  readBudgetDaily: number;
  writeBudgetDaily: number;
  deleteBudgetDaily: number;
  readUsagePct: number;
  writeUsagePct: number;
  deleteUsagePct: number;
  cacheEfficiencyPct: number;
  estimatedDailyCostRisk: 'low' | 'moderate' | 'high' | 'critical';
  autoThrottlingActive: boolean;
  usage: DailyFirebaseUsageMetrics;
  featureBreakdown: FeatureUsageMetrics[];
  activeListeners: ActiveListenerInfo[];
  activeListenerCount: number;
  duplicateListenerWarnings: DuplicateListenerWarning[];
  spikeWarnings: SpikeWarningRecord[];
  circuits: Record<FirebaseServiceName, ServiceCircuitStatus>;
  adminAlertTitle: string | null;
  adminAlertDetail: string | null;
  userNotice: string | null;
  recentEvents: ResilienceEventRecord[];
  lastRecoveryAtMs: number;
}

export const SPARK_READ_BUDGET_DAILY = 45_000;
export const SPARK_WRITE_BUDGET_DAILY = 18_000;
export const SPARK_DELETE_BUDGET_DAILY = 18_000;

const DAILY_STORAGE_KEY = 'nexus_fb_resilience_daily_v2';
const FEATURE_STORAGE_KEY = 'nexus_fb_resilience_features_v1';
const EVENTS_STORAGE_KEY = 'nexus_fb_resilience_events_v1';
const MAX_EVENTS = 30;
const SPIKE_WINDOW_MS = 60_000;
const FEATURE_SPIKE_THRESHOLD_PER_MIN = 110;
const GLOBAL_SPIKE_THRESHOLD_PER_MIN = 220;

const ALL_FEATURES: FirestoreFeatureBucket[] = [
  'chats',
  'messages',
  'presence',
  'notifications',
  'stories',
  'discover',
  'games',
  'admin_panel',
  'users',
  'config_sync',
  'other',
];

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function sanitizeMessage(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : String(raw || 'Temporary Firebase interruption');
  return msg
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-key]')
    .slice(0, 220);
}

export function classifyFirebaseError(
  err: unknown,
  serviceHint: FirebaseServiceName = 'firestore'
): {
  category: FirebaseErrorCategory;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  cooldownMs: number;
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = sanitizeMessage(err);
  const lower = `${code} ${msg}`.toLowerCase();

  if (
    lower.includes('resource-exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('too-many-requests') ||
    lower.includes('429')
  ) {
    return {
      category: 'quota_exhausted',
      severity: 'critical',
      message: 'Firestore daily free quota threshold reached. Background reads throttled and cached mode active.',
      cooldownMs: 120_000,
    };
  }

  if (
    lower.includes('billing') ||
    lower.includes('project has been suspended') ||
    lower.includes('payment required') ||
    lower.includes('402')
  ) {
    return {
      category: 'billing_restricted',
      severity: 'critical',
      message: 'Firebase billing or plan restriction detected. Running on resilient local cache mode.',
      cooldownMs: 180_000,
    };
  }

  if (
    lower.includes('network-request-failed') ||
    lower.includes('the client is offline') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('err_internet_disconnected')
  ) {
    return {
      category: 'network_offline',
      severity: 'warning',
      message: 'Network unreachable. Changes stay cached safely on device until reconnection.',
      cooldownMs: 15_000,
    };
  }

  if (
    lower.includes('unavailable') ||
    lower.includes('deadline-exceeded') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('internal')
  ) {
    return {
      category: 'service_unavailable',
      severity: 'warning',
      message: `Temporary ${serviceHint} service interruption. Automatic recovery probe scheduled.`,
      cooldownMs: 25_000,
    };
  }

  if (lower.includes('auth/') || serviceHint === 'auth') {
    return {
      category: 'auth_error',
      severity: 'warning',
      message: 'Authentication service temporary error. Existing persisted sessions remain protected.',
      cooldownMs: 20_000,
    };
  }

  if (lower.includes('permission-denied') || lower.includes('permission_denied')) {
    return {
      category: 'permission_denied',
      severity: 'warning',
      message: 'Access rule restriction encountered while syncing optional resource.',
      cooldownMs: 10_000,
    };
  }

  return {
    category: 'unknown',
    severity: 'warning',
    message: msg || `Unexpected ${serviceHint} error`,
    cooldownMs: 15_000,
  };
}

function makeEmptyDailyUsage(): DailyFirebaseUsageMetrics {
  return {
    dateUtc: getUtcDateKey(),
    reads: 0,
    writes: 0,
    deletes: 0,
    listenerEvents: 0,
    cacheHits: 0,
    dedupedReads: 0,
    estimatedBytes: 0,
    errors: 0,
    quotaTrips: 0,
  };
}

function loadDailyUsage(): DailyFirebaseUsageMetrics {
  const empty = makeEmptyDailyUsage();
  if (typeof window === 'undefined') return empty;
  try {
    const raw = localStorage.getItem(DAILY_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<DailyFirebaseUsageMetrics>;
    if (parsed.dateUtc !== empty.dateUtc) return empty;
    return {
      dateUtc: empty.dateUtc,
      reads: Math.max(0, Number(parsed.reads) || 0),
      writes: Math.max(0, Number(parsed.writes) || 0),
      deletes: Math.max(0, Number(parsed.deletes) || 0),
      listenerEvents: Math.max(0, Number(parsed.listenerEvents) || 0),
      cacheHits: Math.max(0, Number(parsed.cacheHits) || 0),
      dedupedReads: Math.max(0, Number(parsed.dedupedReads) || 0),
      estimatedBytes: Math.max(0, Number(parsed.estimatedBytes) || 0),
      errors: Math.max(0, Number(parsed.errors) || 0),
      quotaTrips: Math.max(0, Number(parsed.quotaTrips) || 0),
    };
  } catch {
    return empty;
  }
}

function makeEmptyFeatureMap(): Record<FirestoreFeatureBucket, FeatureUsageMetrics> {
  const map = {} as Record<FirestoreFeatureBucket, FeatureUsageMetrics>;
  for (const feature of ALL_FEATURES) {
    map[feature] = {
      feature,
      reads: 0,
      writes: 0,
      deletes: 0,
      listenerEvents: 0,
      cacheHits: 0,
      dedupedReads: 0,
      estimatedBytes: 0,
      lastOpAtMs: 0,
    };
  }
  return map;
}

function loadFeatureBreakdown(): Record<FirestoreFeatureBucket, FeatureUsageMetrics> {
  const base = makeEmptyFeatureMap();
  if (typeof window === 'undefined') return base;
  try {
    const raw = localStorage.getItem(FEATURE_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as {
      dateUtc?: string;
      features?: Partial<Record<FirestoreFeatureBucket, Partial<FeatureUsageMetrics>>>;
    };
    if (parsed.dateUtc !== getUtcDateKey() || !parsed.features) return base;
    for (const f of ALL_FEATURES) {
      const entry = parsed.features[f];
      if (!entry) continue;
      base[f] = {
        feature: f,
        reads: Math.max(0, Number(entry.reads) || 0),
        writes: Math.max(0, Number(entry.writes) || 0),
        deletes: Math.max(0, Number(entry.deletes) || 0),
        listenerEvents: Math.max(0, Number(entry.listenerEvents) || 0),
        cacheHits: Math.max(0, Number(entry.cacheHits) || 0),
        dedupedReads: Math.max(0, Number(entry.dedupedReads) || 0),
        estimatedBytes: Math.max(0, Number(entry.estimatedBytes) || 0),
        lastOpAtMs: Math.max(0, Number(entry.lastOpAtMs) || 0),
      };
    }
    return base;
  } catch {
    return base;
  }
}

function loadRecentEvents(): ResilienceEventRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(EVENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ResilienceEventRecord[]).slice(0, MAX_EVENTS) : [];
  } catch {
    return [];
  }
}

function makeDefaultCircuit(service: FirebaseServiceName): ServiceCircuitStatus {
  return {
    service,
    state: 'healthy',
    consecutiveFailures: 0,
    lastErrorAtMs: 0,
    cooldownUntilMs: 0,
    lastSuccessAtMs: 0,
    lastCategory: null,
    lastMessage: '',
  };
}

let usageMetrics: DailyFirebaseUsageMetrics = loadDailyUsage();
let featureStats: Record<FirestoreFeatureBucket, FeatureUsageMetrics> = loadFeatureBreakdown();
let recentEvents: ResilienceEventRecord[] = loadRecentEvents();
let lastRecoveryAtMs = 0;

// In-memory active listener registry & spike window (never serialized with noise)
const activeListenersMap = new Map<string, ActiveListenerInfo>();
const duplicateWarningsMap = new Map<string, DuplicateListenerWarning>();
const recentSpikeOps = new Map<FirestoreFeatureBucket, Array<{ ts: number; count: number }>>();
let spikeWarnings: SpikeWarningRecord[] = [];
const lastSpikeWarnAtMap = new Map<string, number>();

const circuits: Record<FirebaseServiceName, ServiceCircuitStatus> = {
  firestore: makeDefaultCircuit('firestore'),
  auth: makeDefaultCircuit('auth'),
  rtdb: makeDefaultCircuit('rtdb'),
  storage: makeDefaultCircuit('storage'),
};

const snapshotListeners = new Set<(snap: ResilienceSnapshot) => void>();
const recoveryListeners = new Set<() => void>();
let customRecoveryProbe: (() => Promise<boolean>) | null = null;
let probeInFlight: Promise<boolean> | null = null;
let persistTimer: number | null = null;
let quotaGuardTelemetrySink:
  | ((ev: {
      readsDelta?: number;
      writesDelta?: number;
      deletesDelta?: number;
      quotaErrorDetected?: boolean;
      errorSource?: string;
    }) => void)
  | null = null;

export function setQuotaGuardTelemetrySink(
  sink:
    | ((ev: {
        readsDelta?: number;
        writesDelta?: number;
        deletesDelta?: number;
        quotaErrorDetected?: boolean;
        errorSource?: string;
      }) => void)
    | null
): void {
  quotaGuardTelemetrySink = sink;
}

function schedulePersistUsage(): void {
  if (typeof window === 'undefined' || persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(usageMetrics));
      localStorage.setItem(
        FEATURE_STORAGE_KEY,
        JSON.stringify({ dateUtc: usageMetrics.dateUtc, features: featureStats })
      );
      localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(recentEvents.slice(0, MAX_EVENTS)));
    } catch {
      // Ignore quota exceeded in localStorage itself
    }
  }, 600);
}

function rollDateIfNeeded(): void {
  const today = getUtcDateKey();
  if (usageMetrics.dateUtc !== today) {
    usageMetrics = makeEmptyDailyUsage();
    featureStats = makeEmptyFeatureMap();
  }
}

function checkSpikeWindow(feature: FirestoreFeatureBucket, count: number): void {
  const now = Date.now();
  const bucketList = recentSpikeOps.get(feature) || [];
  bucketList.push({ ts: now, count });
  const pruned = bucketList.filter((item) => now - item.ts <= SPIKE_WINDOW_MS);
  recentSpikeOps.set(feature, pruned);

  const featureOpsPerMin = pruned.reduce((sum, item) => sum + item.count, 0);
  if (featureOpsPerMin >= FEATURE_SPIKE_THRESHOLD_PER_MIN) {
    const lastWarn = lastSpikeWarnAtMap.get(feature) || 0;
    if (now - lastWarn > 45_000) {
      lastSpikeWarnAtMap.set(feature, now);
      spikeWarnings = [
        {
          id: `spk_${now}_${feature}`,
          feature,
          opsPerMin: featureOpsPerMin,
          thresholdPerMin: FEATURE_SPIKE_THRESHOLD_PER_MIN,
          detectedAtMs: now,
          message: `High Firestore activity spike in "${feature}" (${featureOpsPerMin} ops/min). Auto-throttling non-critical polls.`,
        },
        ...spikeWarnings,
      ].slice(0, 12);
    }
  }

  let globalOpsPerMin = 0;
  recentSpikeOps.forEach((list, k) => {
    const valid = list.filter((i) => now - i.ts <= SPIKE_WINDOW_MS);
    if (valid.length !== list.length) recentSpikeOps.set(k, valid);
    globalOpsPerMin += valid.reduce((s, i) => s + i.count, 0);
  });
  if (globalOpsPerMin >= GLOBAL_SPIKE_THRESHOLD_PER_MIN) {
    const lastGlobalWarn = lastSpikeWarnAtMap.get('__global__') || 0;
    if (now - lastGlobalWarn > 60_000) {
      lastSpikeWarnAtMap.set('__global__', now);
      spikeWarnings = [
        {
          id: `spk_${now}_global`,
          feature: 'other' as FirestoreFeatureBucket,
          opsPerMin: globalOpsPerMin,
          thresholdPerMin: GLOBAL_SPIKE_THRESHOLD_PER_MIN,
          detectedAtMs: now,
          message: `Global Firestore spike detected (${globalOpsPerMin} ops/min). Cache-first throttling protecting Spark quota.`,
        },
        ...spikeWarnings,
      ].slice(0, 12);
    }
  }
}

export function getResilienceSnapshot(): ResilienceSnapshot {
  rollDateIfNeeded();
  const readUsagePct = Math.round((usageMetrics.reads / SPARK_READ_BUDGET_DAILY) * 100);
  const writeUsagePct = Math.round((usageMetrics.writes / SPARK_WRITE_BUDGET_DAILY) * 100);
  const deleteUsagePct = Math.round((usageMetrics.deletes / SPARK_DELETE_BUDGET_DAILY) * 100);
  const maxPct = Math.max(readUsagePct, writeUsagePct, deleteUsagePct);

  const anyQuotaCircuit = Object.values(circuits).some((c) => c.state === 'quota_limited');
  const anyOpenCircuit = Object.values(circuits).some((c) => c.state === 'circuit_open');
  const anyDegraded = Object.values(circuits).some((c) => c.state === 'degraded');

  let quotaSeverity: QuotaAlertSeverity = 'normal';
  if (anyQuotaCircuit || maxPct >= 100) {
    quotaSeverity = 'exhausted';
  } else if (maxPct >= 95) {
    quotaSeverity = 'critical_95';
  } else if (maxPct >= 85) {
    quotaSeverity = 'high_85';
  } else if (maxPct >= 70) {
    quotaSeverity = 'warning_70';
  }

  let overallStatus: ResilienceSnapshot['overallStatus'] = 'healthy';
  if (quotaSeverity === 'exhausted' || anyQuotaCircuit) {
    overallStatus = 'quota_alert';
  } else if (anyOpenCircuit) {
    overallStatus = 'outage';
  } else if (anyDegraded || quotaSeverity !== 'normal' || duplicateWarningsMap.size > 0) {
    overallStatus = 'degraded';
  }

  let adminAlertTitle: string | null = null;
  let adminAlertDetail: string | null = null;
  if (anyQuotaCircuit) {
    adminAlertTitle = 'Firestore Quota Limit Active — Auto-Protected';
    adminAlertDetail =
      'Cloud Firestore reported daily free quota reached or billing restriction. App switched to cached reads and queued/throttled non-critical updates automatically.';
  } else if (quotaSeverity === 'critical_95') {
    adminAlertTitle = `Critical Quota Threshold (${maxPct}% of daily Spark budget)`;
    adminAlertDetail = `Reads: ${usageMetrics.reads.toLocaleString()}/${SPARK_READ_BUDGET_DAILY.toLocaleString()} · Writes: ${usageMetrics.writes.toLocaleString()}/${SPARK_WRITE_BUDGET_DAILY.toLocaleString()} · Deletes: ${usageMetrics.deletes.toLocaleString()}. Non-critical reads throttled.`;
  } else if (quotaSeverity === 'high_85') {
    adminAlertTitle = `High Firebase Usage Alert (${maxPct}% of daily budget)`;
    adminAlertDetail = `Reads: ${readUsagePct}% · Writes: ${writeUsagePct}% · Deletes: ${deleteUsagePct}%.`;
  } else if (quotaSeverity === 'warning_70') {
    adminAlertTitle = `Pre-Limit Usage Advisory (${maxPct}% of daily budget)`;
    adminAlertDetail = `Cache savings currently ${usageMetrics.cacheHits.toLocaleString()} hits (${usageMetrics.dedupedReads.toLocaleString()} deduped).`;
  } else if (duplicateWarningsMap.size > 0) {
    adminAlertTitle = `Duplicate Listener Warning (${duplicateWarningsMap.size} active)`;
    adminAlertDetail =
      'One or more Firestore realtime listeners mounted multiple times for the same query key. Review Firestore Usage Diagnostics.';
  } else if (anyOpenCircuit) {
    const failedServices = Object.values(circuits)
      .filter((c) => c.state === 'circuit_open')
      .map((c) => c.service.toUpperCase())
      .join(', ');
    adminAlertTitle = `Resilient Failover Active (${failedServices})`;
    adminAlertDetail =
      'Transient Firebase outage detected. Independent modules continue running via cached data and queued writes.';
  }

  const totalReadRequests = usageMetrics.reads + usageMetrics.cacheHits + usageMetrics.dedupedReads;
  const cacheEfficiencyPct =
    totalReadRequests > 0
      ? Math.round(((usageMetrics.cacheHits + usageMetrics.dedupedReads) / totalReadRequests) * 100)
      : 100;

  let userNotice: string | null = null;
  if (circuits.firestore.state === 'quota_limited') {
    userNotice =
      'Firestore daily free quota reached. Live sync will resume automatically when quota resets at midnight Pacific. Existing cached data remains available.';
  }

  const featureBreakdown = Object.values(featureStats)
    .filter(
      (f) =>
        f.reads > 0 ||
        f.writes > 0 ||
        f.deletes > 0 ||
        f.listenerEvents > 0 ||
        f.cacheHits > 0
    )
    .sort(
      (a, b) =>
        b.reads + b.writes + b.deletes - (a.reads + a.writes + a.deletes)
    );

  const activeListeners = Array.from(activeListenersMap.values()).sort(
    (a, b) => b.docsDelivered - a.docsDelivered
  );
  const activeListenerCount = activeListeners.reduce((sum, item) => sum + item.mountCount, 0);

  const estimatedDailyCostRisk: ResilienceSnapshot['estimatedDailyCostRisk'] =
    quotaSeverity === 'exhausted' || quotaSeverity === 'critical_95'
      ? 'critical'
      : quotaSeverity === 'high_85'
        ? 'high'
        : quotaSeverity === 'warning_70' || spikeWarnings.length > 0
          ? 'moderate'
          : 'low';

  return {
    overallStatus,
    quotaSeverity,
    readBudgetDaily: SPARK_READ_BUDGET_DAILY,
    writeBudgetDaily: SPARK_WRITE_BUDGET_DAILY,
    deleteBudgetDaily: SPARK_DELETE_BUDGET_DAILY,
    readUsagePct,
    writeUsagePct,
    deleteUsagePct,
    cacheEfficiencyPct,
    estimatedDailyCostRisk,
    autoThrottlingActive: shouldThrottleNonCriticalReads('firestore'),
    usage: { ...usageMetrics },
    featureBreakdown,
    activeListeners,
    activeListenerCount,
    duplicateListenerWarnings: Array.from(duplicateWarningsMap.values()),
    spikeWarnings: [...spikeWarnings],
    circuits: {
      firestore: { ...circuits.firestore },
      auth: { ...circuits.auth },
      rtdb: { ...circuits.rtdb },
      storage: { ...circuits.storage },
    },
    adminAlertTitle,
    adminAlertDetail,
    userNotice,
    recentEvents: [...recentEvents],
    lastRecoveryAtMs,
  };
}

let notifyScheduled = false;
function emitSnapshot(): void {
  if (typeof window === 'undefined') return;
  if (notifyScheduled) return;
  notifyScheduled = true;
  window.setTimeout(() => {
    notifyScheduled = false;
    const snap = getResilienceSnapshot();
    snapshotListeners.forEach((cb) => {
      try {
        cb(snap);
      } catch {
        // Ignore subscriber UI errors
      }
    });
  }, 80);
}

export function subscribeFirebaseResilience(
  listener: (snap: ResilienceSnapshot) => void
): () => void {
  snapshotListeners.add(listener);
  listener(getResilienceSnapshot());
  return () => {
    snapshotListeners.delete(listener);
  };
}

export function subscribeResilienceRecovery(listener: () => void): () => void {
  recoveryListeners.add(listener);
  return () => {
    recoveryListeners.delete(listener);
  };
}

export function registerFirebaseRecoveryProbe(probe: () => Promise<boolean>): void {
  customRecoveryProbe = probe;
}

export function recordFirebaseUsage(
  kind: 'read' | 'write' | 'delete' | 'listener' | 'cacheHit' | 'dedupedRead',
  count = 1,
  feature: FirestoreFeatureBucket = 'other',
  estimatedBytesPerDoc = 1400
): void {
  rollDateIfNeeded();
  const safeCount = Math.max(1, Math.floor(count));
  const now = Date.now();
  const feat = featureStats[feature] || featureStats.other;
  feat.lastOpAtMs = now;

  if (kind === 'read') {
    usageMetrics.reads += safeCount;
    feat.reads += safeCount;
    const bytes = safeCount * estimatedBytesPerDoc;
    usageMetrics.estimatedBytes += bytes;
    feat.estimatedBytes += bytes;
    checkSpikeWindow(feature, safeCount);
  } else if (kind === 'write') {
    usageMetrics.writes += safeCount;
    feat.writes += safeCount;
    const bytes = safeCount * estimatedBytesPerDoc;
    usageMetrics.estimatedBytes += bytes;
    feat.estimatedBytes += bytes;
    checkSpikeWindow(feature, safeCount);
  } else if (kind === 'delete') {
    usageMetrics.deletes += safeCount;
    feat.deletes += safeCount;
    checkSpikeWindow(feature, safeCount);
  } else if (kind === 'listener') {
    usageMetrics.listenerEvents += safeCount;
    feat.listenerEvents += safeCount;
  } else if (kind === 'cacheHit') {
    usageMetrics.cacheHits += safeCount;
    feat.cacheHits += safeCount;
  } else if (kind === 'dedupedRead') {
    usageMetrics.dedupedReads += safeCount;
    feat.dedupedReads += safeCount;
  }
  schedulePersistUsage();
  if (quotaGuardTelemetrySink) {
    if (kind === 'read') quotaGuardTelemetrySink({ readsDelta: safeCount });
    else if (kind === 'write') quotaGuardTelemetrySink({ writesDelta: safeCount });
    else if (kind === 'delete') quotaGuardTelemetrySink({ deletesDelta: safeCount });
  }

  const maxPct = Math.max(
    (usageMetrics.reads / SPARK_READ_BUDGET_DAILY) * 100,
    (usageMetrics.writes / SPARK_WRITE_BUDGET_DAILY) * 100,
    (usageMetrics.deletes / SPARK_DELETE_BUDGET_DAILY) * 100
  );
  if (maxPct >= 70 && safeCount > 0) {
    emitSnapshot();
  }
}

export function registerTrackedListener(
  key: string,
  feature: FirestoreFeatureBucket,
  path: string
): {
  onDelivery: (docCount: number) => void;
  dispose: () => void;
  isDuplicate: boolean;
} {
  const now = Date.now();
  const existing = activeListenersMap.get(key);
  let isDuplicate = false;
  if (existing) {
    existing.mountCount += 1;
    existing.lastEventAtMs = now;
    isDuplicate = existing.mountCount > 1;
    if (isDuplicate) {
      duplicateWarningsMap.set(key, {
        key,
        feature,
        path,
        duplicateCount: existing.mountCount,
        detectedAtMs: now,
        message: `Duplicate listener detected (${existing.mountCount}x) for ${path} [${feature}]`,
      });
    }
  } else {
    activeListenersMap.set(key, {
      key,
      feature,
      path,
      mountCount: 1,
      startedAtMs: now,
      lastEventAtMs: now,
      docsDelivered: 0,
    });
  }
  emitSnapshot();

  let disposed = false;
  return {
    isDuplicate,
    onDelivery: (docCount: number) => {
      if (disposed) return;
      const entry = activeListenersMap.get(key);
      if (entry) {
        entry.lastEventAtMs = Date.now();
        entry.docsDelivered += Math.max(1, docCount);
      }
      recordFirebaseUsage('listener', 1, feature);
      recordFirebaseUsage('read', Math.max(1, docCount), feature);
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      const entry = activeListenersMap.get(key);
      if (!entry) return;
      if (entry.mountCount <= 1) {
        activeListenersMap.delete(key);
        duplicateWarningsMap.delete(key);
      } else {
        entry.mountCount -= 1;
        if (entry.mountCount <= 1) {
          duplicateWarningsMap.delete(key);
        }
      }
      emitSnapshot();
    },
  };
}

export function reportFirebaseSuccess(service: FirebaseServiceName = 'firestore'): void {
  const c = circuits[service];
  const wasImpaired = c.state !== 'healthy';
  c.state = 'healthy';
  c.consecutiveFailures = 0;
  c.cooldownUntilMs = 0;
  c.lastSuccessAtMs = Date.now();
  c.lastMessage = '';
  if (wasImpaired) {
    lastRecoveryAtMs = Date.now();
    const recoveryEvent: ResilienceEventRecord = {
      id: `rec_${lastRecoveryAtMs}_${Math.random().toString(36).slice(2, 6)}`,
      timestampMs: lastRecoveryAtMs,
      service,
      category: 'unknown',
      severity: 'info',
      message: `${service.toUpperCase()} connection recovered automatically.`,
    };
    recentEvents = [recoveryEvent, ...recentEvents].slice(0, MAX_EVENTS);
    schedulePersistUsage();
    emitSnapshot();
    recoveryListeners.forEach((cb) => {
      try {
        cb();
      } catch {
        // ignore listener failure
      }
    });
  }
}

export function reportFirebaseFailure(
  service: FirebaseServiceName,
  error: unknown,
  contextPath?: string
): ReturnType<typeof classifyFirebaseError> {
  rollDateIfNeeded();
  const classified = classifyFirebaseError(error, service);
  const now = Date.now();
  const c = circuits[service];
  c.consecutiveFailures += 1;
  c.lastErrorAtMs = now;
  c.lastCategory = classified.category;
  c.lastMessage = classified.message;
  usageMetrics.errors += 1;

  if (classified.category === 'quota_exhausted' || classified.category === 'billing_restricted') {
    c.state = 'quota_limited';
    usageMetrics.quotaTrips += 1;
    const multiplier = Math.min(4, Math.max(1, c.consecutiveFailures));
    c.cooldownUntilMs = now + classified.cooldownMs * multiplier;
    quotaGuardTelemetrySink?.({ quotaErrorDetected: true, errorSource: service });
  } else if (classified.category === 'network_offline' || classified.category === 'service_unavailable') {
    c.state = c.consecutiveFailures >= 2 ? 'circuit_open' : 'degraded';
    const multiplier = Math.min(5, Math.max(1, c.consecutiveFailures));
    c.cooldownUntilMs = now + classified.cooldownMs * multiplier;
  } else if (classified.category === 'auth_error') {
    c.state = c.consecutiveFailures >= 3 ? 'circuit_open' : 'degraded';
    c.cooldownUntilMs = now + classified.cooldownMs;
  } else {
    c.state = c.consecutiveFailures >= 4 ? 'degraded' : c.state;
  }

  recentEvents = [
    {
      id: `err_${now}_${Math.random().toString(36).slice(2, 6)}`,
      timestampMs: now,
      service,
      category: classified.category,
      severity: classified.severity,
      ...(contextPath ? { contextPath: contextPath.slice(0, 120) } : {}),
      message: classified.message,
    },
    ...recentEvents,
  ].slice(0, MAX_EVENTS);

  schedulePersistUsage();
  emitSnapshot();
  return classified;
}

export function isFirebaseServicePaused(service: FirebaseServiceName = 'firestore'): {
  paused: boolean;
  state: ServiceCircuitState;
  retryAfterMs: number;
  reason: string;
} {
  const c = circuits[service];
  const now = Date.now();
  if ((c.state === 'circuit_open' || c.state === 'quota_limited') && c.cooldownUntilMs > now) {
    return {
      paused: true,
      state: c.state,
      retryAfterMs: c.cooldownUntilMs - now,
      reason: c.lastMessage || 'Service temporarily paused for resilience cooldown.',
    };
  }
  return {
    paused: false,
    state: c.state,
    retryAfterMs: 0,
    reason: '',
  };
}

export function shouldThrottleNonCriticalReads(service: FirebaseServiceName = 'firestore'): boolean {
  const check = isFirebaseServicePaused(service);
  if (check.paused) return true;
  rollDateIfNeeded();
  return (
    usageMetrics.reads >= SPARK_READ_BUDGET_DAILY * 0.92 ||
    usageMetrics.writes >= SPARK_WRITE_BUDGET_DAILY * 0.92
  );
}

export function shouldThrottleNonCriticalWrites(service: FirebaseServiceName = 'firestore'): boolean {
  const check = isFirebaseServicePaused(service);
  if (check.paused) return true;
  rollDateIfNeeded();
  return usageMetrics.writes >= SPARK_WRITE_BUDGET_DAILY * 0.92;
}

export async function runResilientFirebaseTask<T>(
  service: FirebaseServiceName,
  task: () => Promise<T>,
  fallbackValue: T,
  options?: {
    contextPath?: string;
    timeoutMs?: number;
    bypassCircuit?: boolean;
  }
): Promise<T> {
  if (!options?.bypassCircuit) {
    const check = isFirebaseServicePaused(service);
    if (check.paused) {
      return fallbackValue;
    }
  }
  const timeoutMs = Math.max(1500, options?.timeoutMs ?? 9000);
  try {
    const result = await Promise.race([
      task(),
      new Promise<never>((_, reject) => {
        if (typeof window !== 'undefined') {
          window.setTimeout(() => reject(new Error('deadline-exceeded: operation timed out')), timeoutMs);
        }
      }),
    ]);
    reportFirebaseSuccess(service);
    return result;
  } catch (err) {
    reportFirebaseFailure(service, err, options?.contextPath);
    return fallbackValue;
  }
}

export async function triggerFirebaseRecoveryProbe(): Promise<{
  recovered: boolean;
  snapshot: ResilienceSnapshot;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { recovered: false, snapshot: getResilienceSnapshot() };
  }
  if (probeInFlight) {
    const ok = await probeInFlight;
    return { recovered: ok, snapshot: getResilienceSnapshot() };
  }
  probeInFlight = (async () => {
    try {
      let ok = true;
      if (customRecoveryProbe) {
        ok = await customRecoveryProbe().catch(() => false);
      }
      if (ok) {
        (['firestore', 'auth', 'rtdb', 'storage'] as FirebaseServiceName[]).forEach((svc) => {
          if (circuits[svc].state !== 'healthy') {
            reportFirebaseSuccess(svc);
          }
        });
      }
      return ok;
    } finally {
      probeInFlight = null;
    }
  })();

  const recovered = await probeInFlight;
  return { recovered, snapshot: getResilienceSnapshot() };
}

export function resetFirebaseResilienceDiagnostics(): void {
  recentEvents = [];
  usageMetrics = makeEmptyDailyUsage();
  featureStats = makeEmptyFeatureMap();
  spikeWarnings = [];
  duplicateWarningsMap.clear();
  recentSpikeOps.clear();
  (['firestore', 'auth', 'rtdb', 'storage'] as FirebaseServiceName[]).forEach((svc) => {
    circuits[svc] = makeDefaultCircuit(svc);
  });
  schedulePersistUsage();
  emitSnapshot();
}

// Automatic background recovery hooks when network or tab visibility returns
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    window.setTimeout(() => {
      void triggerFirebaseRecoveryProbe();
    }, 900);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const anyImpaired = Object.values(circuits).some(
        (c) => c.state !== 'healthy' && Date.now() >= c.cooldownUntilMs
      );
      if (anyImpaired) {
        void triggerFirebaseRecoveryProbe();
      }
    }
  });
  window.setInterval(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const anyCooldownExpired = Object.values(circuits).some(
      (c) => (c.state === 'circuit_open' || c.state === 'quota_limited') && Date.now() >= c.cooldownUntilMs
    );
    if (anyCooldownExpired) {
      void triggerFirebaseRecoveryProbe();
    }
  }, 30_000);
}
