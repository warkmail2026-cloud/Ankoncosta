import { apiFetch, ApiClientError, parseApiJson, resolveApiUrl } from './apiClient';
import { setQuotaGuardTelemetrySink } from './firebaseResilienceService';

export type AppControlMode = 'online' | 'emergency' | 'quota_exhausted' | 'technical';
export type ProtectionPolicyMode = 'manual' | 'automatic' | 'smart_protection';

export type QuotaMetricKey =
  | 'firestore_reads'
  | 'firestore_writes'
  | 'firestore_deletes'
  | 'firebase_storage'
  | 'cloud_functions'
  | 'authentication'
  | 'network_egress'
  | 'realtime_db';

export type QuotaSourceKind = 'gcp_monitoring' | 'runtime_telemetry' | 'unavailable' | 'simulation';
export type MetricHealthStatus =
  | 'healthy'
  | 'elevated'
  | 'warning'
  | 'critical'
  | 'exhausted'
  | 'unavailable';

export interface MaintenanceMessageProfile {
  headline: string;
  subheadline: string;
  message: string;
  windowLabel: string;
}

export interface QuotaThresholdConfig {
  warningPct: number;
  adminAlertPct: number;
  criticalPct: number;
  emergencyPct: number;
  exhaustedPct: number;
  smartCutoffPct: number;
  predictionWindowMinMin: number;
  predictionWindowMaxMin: number;
}

export interface QuotaBudgetConfig {
  dailyLimit: number;
  monthlyLimit: number;
  unit: string;
  label: string;
}

export interface QuotaMetricSnapshot {
  key: QuotaMetricKey;
  label: string;
  unit: string;
  source: QuotaSourceKind;
  accuracyNote: string;
  currentUsage: number | null;
  dailyUsage: number | null;
  monthlyUsage: number | null;
  dailyLimit: number;
  monthlyLimit: number;
  remainingQuota: number | null;
  usagePct: number | null;
  usageGrowthPctPerHour: number | null;
  estimatedExhaustionMinutes: number | null;
  predictionText: string;
  earlyWarning10to15m: boolean;
  health: MetricHealthStatus;
  lastUpdatedMs: number;
}

export interface AdminNotificationRecord {
  id: string;
  kind: 'warning' | 'emergency' | 'recovery' | 'restored' | 'simulation';
  title: string;
  summary: string;
  body: string;
  metricKey?: QuotaMetricKey;
  usagePct?: number | null;
  remainingText?: string;
  exhaustionEta?: string;
  recommendedAction: string;
  timestampMs: number;
  read: boolean;
  channelsAttempted: Array<'in_app' | 'email' | 'push'>;
  channelsSucceeded: Array<'in_app' | 'email' | 'push'>;
}

export interface AuditLogEntry {
  id: string;
  timestampMs: number;
  category: 'protection' | 'threshold' | 'recovery' | 'restore' | 'config' | 'simulation' | 'notification';
  action: string;
  actor: string;
  detail: string;
  sourceIp?: string;
}

export interface RestorationHistoryEntry {
  id: string;
  startedAtMs: number;
  recoveredDetectedAtMs: number | null;
  restoredAtMs: number;
  triggerMode: AppControlMode;
  triggerReason: string;
  restoredByEmail: string;
  durationSec: number;
  verificationSummary: string;
  checksPassed: number;
  checksTotal: number;
}

export interface ServiceProbeItem {
  key:
    | 'firebase_connectivity'
    | 'firestore_availability'
    | 'storage_availability'
    | 'auth_availability'
    | 'backend_connectivity'
    | 'critical_api_health'
    | 'maintenance_status';
  label: string;
  ok: boolean;
  statusText: string;
  latencyMs: number;
  checkedAtMs: number;
  detail: string;
  quotaExceeded?: boolean;
}

export interface RecoveryProbeReport {
  checkedAtMs: number;
  allCoreServicesHealthy: boolean;
  allSevenRestoreChecksPassed: boolean;
  consecutiveOutageCount: number;
  monitoringApiStatus: 'active' | 'not_configured' | 'insufficient_scope' | 'error';
  monitoringApiDetail: string;
  checks: ServiceProbeItem[];
}

export interface QuotaGuardConfig {
  policyMode: ProtectionPolicyMode;
  monitoringIntervalSec: number;
  recoveryCheckIntervalSec: number;
  failSafeClosedOnServerOutage: boolean;
  thresholds: QuotaThresholdConfig;
  budgets: Record<QuotaMetricKey, QuotaBudgetConfig>;
  notifications: {
    inAppEnabled: boolean;
    emailEnabled: boolean;
    pushEnabled: boolean;
    alertEmails: string[];
    cooldownMinutes: number;
    mutedUntilMs: number;
  };
  maintenanceMessages: {
    quota_exhausted: MaintenanceMessageProfile;
    emergency: MaintenanceMessageProfile;
    technical: MaintenanceMessageProfile;
    scheduled: MaintenanceMessageProfile;
  };
}

export interface PublicQuotaGuardPayload {
  ok: boolean;
  controlServerOnline: boolean;
  mode: AppControlMode;
  maintenanceActive: boolean;
  headline: string;
  subheadline: string;
  message: string;
  windowLabel: string;
  failSafeClosedOnServerOutage: boolean;
  recoveryState: 'normal' | 'monitoring_outage' | 'recovered_awaiting_restore';
  simulatedControlServerUnavailable: boolean;
  updatedAtMs: number;
  storageBackend: string;
}

export interface QuotaGuardSimulationState {
  active: boolean;
  scenario: string | null;
  simulateFirebaseUnavailable: boolean;
  simulateControlServerUnavailable: boolean;
  simulatedMaintenanceMode: AppControlMode | null;
  startedAtMs: number;
}

export interface QuotaGuardAdminStatePayload {
  ok: boolean;
  admin: {
    uid: string;
    email: string;
    role: string;
    verificationMode: 'live_firebase' | 'independent_roster_cache';
  };
  serverRuntime: {
    uptimeSec: number;
    storageBackend: string;
    projectId: string;
    firestoreDatabaseId: string;
    storageBucket: string;
    memRssMb: number;
  };
  status: {
    mode: AppControlMode;
    modeReason: string;
    modeUpdatedAtMs: number;
    modeUpdatedBy: string;
    activeIncidentStartedAtMs: number | null;
    recoveryState: 'normal' | 'monitoring_outage' | 'recovered_awaiting_restore';
    recoveredNotifiedAtMs: number | null;
    utcDayKey: string;
    utcMonthKey: string;
  };
  config: QuotaGuardConfig;
  metrics: QuotaMetricSnapshot[];
  probe: RecoveryProbeReport | null;
  notifications: AdminNotificationRecord[];
  auditLogs: AuditLogEntry[];
  restorationHistory: RestorationHistoryEntry[];
  simulation: QuotaGuardSimulationState;
}

export type QuotaSimulationScenario =
  | 'reset'
  | 'threshold_70'
  | 'threshold_80'
  | 'threshold_90'
  | 'threshold_95'
  | 'predict_12m'
  | 'auto_shutdown'
  | 'manual_shutdown'
  | 'recovery_ready'
  | 'firebase_unavailable'
  | 'control_server_unavailable';

const CACHE_KEY = 'nexus_quota_guard_public_cache_v1';

const DEFAULT_PUBLIC_STATUS: PublicQuotaGuardPayload = {
  ok: true,
  controlServerOnline: true,
  mode: 'online',
  maintenanceActive: false,
  headline: 'NEXUS SYSTEM STATUS',
  subheadline: 'ONLINE',
  message: 'All services are running normally.',
  windowLabel: 'Live Status',
  failSafeClosedOnServerOutage: true,
  recoveryState: 'normal',
  simulatedControlServerUnavailable: false,
  updatedAtMs: 0,
  storageBackend: 'local-file',
};

function loadCachedStatus(): PublicQuotaGuardPayload {
  if (typeof window === 'undefined') return DEFAULT_PUBLIC_STATUS;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return DEFAULT_PUBLIC_STATUS;
    const parsed = JSON.parse(raw) as Partial<PublicQuotaGuardPayload>;
    if (parsed.simulatedControlServerUnavailable) {
      return DEFAULT_PUBLIC_STATUS;
    }
    return { ...DEFAULT_PUBLIC_STATUS, ...parsed };
  } catch {
    return DEFAULT_PUBLIC_STATUS;
  }
}

let currentPublicStatus: PublicQuotaGuardPayload = loadCachedStatus();
let hasEverVerifiedControlServer = false;
let consecutiveServerOutages = 0;
let pollInFlight: Promise<PublicQuotaGuardPayload> | null = null;
const statusListeners = new Set<(status: PublicQuotaGuardPayload) => void>();

function emitStatus(next: PublicQuotaGuardPayload): void {
  currentPublicStatus = next;
  if (typeof window !== 'undefined' && next.controlServerOnline && !next.simulatedControlServerUnavailable) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage write limit
    }
  }
  statusListeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // ignore listener errors
    }
  });
}

export function getLatestQuotaGuardStatus(): PublicQuotaGuardPayload {
  return currentPublicStatus;
}

export async function refreshQuotaGuardStatus(): Promise<PublicQuotaGuardPayload> {
  if (pollInFlight) return pollInFlight;
  pollInFlight = (async () => {
    try {
      const targetUrl = resolveApiUrl('/api/quota-guard/status');
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 8000);
      let res: Response;
      try {
        res = await fetch(targetUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: ctrl.signal,
        });
      } finally {
        window.clearTimeout(timer);
      }

      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        return currentPublicStatus;
      }

      const data = (await res.json().catch(() => null)) as PublicQuotaGuardPayload | null;
      if (data && typeof data.mode === 'string') {
        hasEverVerifiedControlServer = true;
        if (data.simulatedControlServerUnavailable || res.status === 503) {
          consecutiveServerOutages += 1;
          const failSafeStatus: PublicQuotaGuardPayload = {
            ...DEFAULT_PUBLIC_STATUS,
            controlServerOnline: false,
            mode: 'emergency',
            maintenanceActive: true,
            headline: 'SERVICE TEMPORARILY PAUSED',
            subheadline: 'CONTROL SERVER RECONNECTING',
            message:
              'NEXUS CHAT PRO control plane is verifying system integrity. Your account and messages remain safely preserved.',
            windowLabel: 'Fail-Safe Protection Active',
            failSafeClosedOnServerOutage: true,
            simulatedControlServerUnavailable: Boolean(data.simulatedControlServerUnavailable),
            updatedAtMs: Date.now(),
          };
          emitStatus(failSafeStatus);
          return failSafeStatus;
        }
        consecutiveServerOutages = 0;
        const normalized: PublicQuotaGuardPayload = {
          ...DEFAULT_PUBLIC_STATUS,
          ...data,
          controlServerOnline: true,
          simulatedControlServerUnavailable: false,
        };
        emitStatus(normalized);
        return normalized;
      }

      if (res.status >= 500) {
        consecutiveServerOutages += 1;
        if (
          hasEverVerifiedControlServer &&
          currentPublicStatus.failSafeClosedOnServerOutage &&
          consecutiveServerOutages >= 2 &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          const failSafe: PublicQuotaGuardPayload = {
            ...DEFAULT_PUBLIC_STATUS,
            controlServerOnline: false,
            mode: 'emergency',
            maintenanceActive: true,
            headline: 'SERVICE TEMPORARILY PAUSED',
            subheadline: 'SYSTEM PROTECTION ACTIVE',
            message:
              'NEXUS CHAT PRO control services are temporarily unavailable. Data protection mode is active until services stabilize.',
            windowLabel: 'Fail-Safe Protection',
            updatedAtMs: Date.now(),
          };
          emitStatus(failSafe);
          return failSafe;
        }
      }
      return currentPublicStatus;
    } catch {
      if (
        hasEverVerifiedControlServer &&
        currentPublicStatus.failSafeClosedOnServerOutage &&
        typeof navigator !== 'undefined' &&
        navigator.onLine !== false
      ) {
        consecutiveServerOutages += 1;
        if (consecutiveServerOutages >= 3) {
          const failSafe: PublicQuotaGuardPayload = {
            ...DEFAULT_PUBLIC_STATUS,
            controlServerOnline: false,
            mode: 'emergency',
            maintenanceActive: true,
            headline: 'SERVICE TEMPORARILY PAUSED',
            subheadline: 'SYSTEM PROTECTION ACTIVE',
            message:
              'Unable to reach NEXUS control verification while online. Temporary fail-safe protection is active.',
            windowLabel: 'Fail-Safe Protection',
            updatedAtMs: Date.now(),
          };
          emitStatus(failSafe);
          return failSafe;
        }
      }
      return currentPublicStatus;
    } finally {
      pollInFlight = null;
    }
  })();

  return pollInFlight;
}

export function subscribeQuotaGuardStatus(
  listener: (status: PublicQuotaGuardPayload) => void
): () => void {
  statusListeners.add(listener);
  listener(currentPublicStatus);

  if (typeof window !== 'undefined') {
    if (statusListeners.size === 1) {
      void refreshQuotaGuardStatus();
    }
  }
  return () => {
    statusListeners.delete(listener);
  };
}

// Batched runtime telemetry sink from firebaseResilienceService
const pendingTelemetry = {
  readsDelta: 0,
  writesDelta: 0,
  deletesDelta: 0,
  quotaErrorDetected: false,
  errorSource: '',
};
let flushTimer: number | null = null;

async function flushTelemetryBatch(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const payload = {
    readsDelta: pendingTelemetry.readsDelta,
    writesDelta: pendingTelemetry.writesDelta,
    deletesDelta: pendingTelemetry.deletesDelta,
    quotaErrorDetected: pendingTelemetry.quotaErrorDetected,
    errorSource: pendingTelemetry.errorSource,
  };
  if (
    payload.readsDelta === 0 &&
    payload.writesDelta === 0 &&
    payload.deletesDelta === 0 &&
    !payload.quotaErrorDetected
  ) {
    return;
  }
  pendingTelemetry.readsDelta = 0;
  pendingTelemetry.writesDelta = 0;
  pendingTelemetry.deletesDelta = 0;
  pendingTelemetry.quotaErrorDetected = false;
  pendingTelemetry.errorSource = '';

  try {
    await fetch(resolveApiUrl('/api/quota-guard/telemetry'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // Non-fatal best-effort runtime counter flush
  }
}

setQuotaGuardTelemetrySink((ev) => {
  if (ev.readsDelta) pendingTelemetry.readsDelta += ev.readsDelta;
  if (ev.writesDelta) pendingTelemetry.writesDelta += ev.writesDelta;
  if (ev.deletesDelta) pendingTelemetry.deletesDelta += ev.deletesDelta;
  if (ev.quotaErrorDetected) {
    pendingTelemetry.quotaErrorDetected = true;
    pendingTelemetry.errorSource = ev.errorSource || 'firestore';
    void flushTelemetryBatch();
    void refreshQuotaGuardStatus();
    return;
  }
  if (typeof window !== 'undefined' && flushTimer === null) {
    flushTimer = window.setTimeout(() => {
      flushTimer = null;
      void flushTelemetryBatch();
    }, 25_000);
  }
});

if (typeof window !== 'undefined') {
  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void refreshQuotaGuardStatus();
    }
  }, 45_000);
  window.addEventListener('nexus:quota-guard-recheck', () => {
    void refreshQuotaGuardStatus();
  });
  window.addEventListener('online', () => {
    window.setTimeout(() => void refreshQuotaGuardStatus(), 500);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void refreshQuotaGuardStatus();
    }
  });
}

// ============================================================================
// ADMIN API CLIENT METHODS
// ============================================================================

export async function fetchQuotaGuardAdminState(): Promise<QuotaGuardAdminStatePayload> {
  const res = await apiFetch('/api/quota-guard/admin/state', { withAuth: true });
  return parseApiJson<QuotaGuardAdminStatePayload>(res, 'Unable to load NEXUS App Control Center.');
}

export async function setQuotaGuardMode(
  mode: Exclude<AppControlMode, 'online'>,
  reason: string
): Promise<{ ok: boolean; mode: AppControlMode; status: PublicQuotaGuardPayload }> {
  const res = await apiFetch('/api/quota-guard/admin/mode', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ mode, reason }),
  });
  const out = await parseApiJson<{ ok: boolean; mode: AppControlMode; status: PublicQuotaGuardPayload }>(
    res,
    'Unable to update application control mode.'
  );
  if (out.status) emitStatus(out.status);
  return out;
}

export async function runQuotaGuardProbe(): Promise<{
  ok: boolean;
  probe: RecoveryProbeReport;
  metrics: QuotaMetricSnapshot[];
}> {
  const res = await apiFetch('/api/quota-guard/admin/probe', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({}),
  });
  return parseApiJson(res, 'Failed to run 7-check service verification.');
}

export async function restoreQuotaGuardApplication(): Promise<{
  ok: boolean;
  restored: boolean;
  probe: RecoveryProbeReport;
  historyEntry?: RestorationHistoryEntry;
  status?: PublicQuotaGuardPayload;
  error?: string;
}> {
  const res = await apiFetch('/api/quota-guard/admin/restore', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({}),
  });
  if (res.status === 409) {
    const blocked = (await res.json().catch(() => null)) as {
      probe: RecoveryProbeReport;
      error?: string;
    } | null;
    if (blocked?.probe) {
      throw new QuotaGuardRestoreBlockedError(
        blocked.error || 'Pre-restore verification failed. Some required services are still unhealthy.',
        blocked.probe
      );
    }
  }
  const out = await parseApiJson<{
    ok: boolean;
    restored: boolean;
    probe: RecoveryProbeReport;
    historyEntry?: RestorationHistoryEntry;
    status?: PublicQuotaGuardPayload;
  }>(res, 'Unable to restore application.');
  if (out.status) emitStatus(out.status);
  return out;
}

export class QuotaGuardRestoreBlockedError extends ApiClientError {
  probe: RecoveryProbeReport;
  constructor(message: string, probe: RecoveryProbeReport) {
    super(message, { status: 409 });
    this.name = 'QuotaGuardRestoreBlockedError';
    this.probe = probe;
  }
}

export async function saveQuotaGuardConfig(
  patch: Partial<QuotaGuardConfig>
): Promise<{ ok: boolean; config: QuotaGuardConfig }> {
  const res = await apiFetch('/api/quota-guard/admin/config', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(patch),
  });
  const out = await parseApiJson<{ ok: boolean; config: QuotaGuardConfig }>(
    res,
    'Unable to save Quota Guard settings.'
  );
  void refreshQuotaGuardStatus();
  return out;
}

export async function ackQuotaGuardNotifications(opts?: {
  id?: string;
  clearAll?: boolean;
}): Promise<{ ok: boolean; notifications: AdminNotificationRecord[] }> {
  const res = await apiFetch('/api/quota-guard/admin/notifications/ack', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(opts || {}),
  });
  return parseApiJson(res, 'Failed to update alerts.');
}

export async function sendTestQuotaGuardAlert(): Promise<{
  ok: boolean;
  notification: AdminNotificationRecord;
}> {
  const res = await apiFetch('/api/quota-guard/admin/notifications/test', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({}),
  });
  return parseApiJson(res, 'Failed to dispatch test alert.');
}

export async function runQuotaGuardSimulation(scenario: QuotaSimulationScenario): Promise<{
  ok: boolean;
  scenario: QuotaSimulationScenario;
  assertion?: string;
  simulation: QuotaGuardSimulationState;
  status?: PublicQuotaGuardPayload;
  metrics: QuotaMetricSnapshot[];
  probe: RecoveryProbeReport;
}> {
  const res = await apiFetch('/api/quota-guard/admin/simulate', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ scenario }),
  });
  const out = await parseApiJson<{
    ok: boolean;
    scenario: QuotaSimulationScenario;
    assertion?: string;
    simulation: QuotaGuardSimulationState;
    status?: PublicQuotaGuardPayload;
    metrics: QuotaMetricSnapshot[];
    probe: RecoveryProbeReport;
  }>(res, 'Simulation step failed.');
  if (out.status) emitStatus(out.status);
  return out;
}
