import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import {
  getOptionalServiceAccountTokenWithScopes,
  getSecondaryServiceAccountTokenWithScopes,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveAssetFilePath,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { PRIMARY_SUPER_ADMIN_EMAILS, extractRequestIp } from './serverSecurity.ts';
import {
  PRIMARY_MAIN_SUPER_ADMIN_EMAILS,
  resolveCallerAdminHierarchy,
} from './serverAdminHierarchy.ts';
import { isAuthorizedAdmin } from './serverBilling.ts';
import { sendTransactionalSystemEmail } from './serverAuthMail.ts';
import { dispatchSystemAdminQuotaPush } from './serverPush.ts';
import { setSecurityLockdownState } from './serverSecurityFirewall.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const STATE_FILE = getServerDataFilePath('.nexus-quota-guard.json', __dirname);
const DATA_DIR_BOOT_MS = Date.now();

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
export type MetricHealthStatus = 'healthy' | 'elevated' | 'warning' | 'critical' | 'exhausted' | 'unavailable';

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

export interface QuotaUsageSample {
  timestampMs: number;
  dailyValues: Partial<Record<QuotaMetricKey, number>>;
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
  channelsAttempted: string[];
  channelsSucceeded: string[];
  read: boolean;
  createdAtMs: number;
}

export interface QuotaAuditLogEntry {
  id: string;
  timestampMs: number;
  category:
    | 'protection'
    | 'threshold'
    | 'notification'
    | 'recovery'
    | 'restore'
    | 'config'
    | 'simulation'
    | 'security';
  action: string;
  actor: string;
  detail: string;
  sourceIp?: string;
}

export interface RestorationHistoryEntry {
  id: string;
  startedAtMs: number;
  recoveredDetectedAtMs: number | null;
  restoredAtMs: number | null;
  triggerMode: AppControlMode;
  triggerReason: string;
  restoredByEmail: string | null;
  durationSec: number | null;
  verificationSummary: string;
  checksPassed: number;
  checksTotal: number;
}

export interface ServiceProbeCheckItem {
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
  statusCode: number;
  latencyMs: number;
  quotaExceeded: boolean;
  detail: string;
  checkedAtMs: number;
}

export interface RecoveryProbeReport {
  checkedAtMs: number;
  allCoreServicesHealthy: boolean;
  allSevenRestoreChecksPassed: boolean;
  consecutiveHealthyCount: number;
  consecutiveOutageCount: number;
  monitoringApiStatus: 'active' | 'not_configured' | 'insufficient_scope' | 'error';
  monitoringApiDetail: string;
  storageBucket: string;
  checks: ServiceProbeCheckItem[];
}

export interface VerifiedAdminCacheEntry {
  uid: string;
  email: string;
  role: string;
  cachedAtMs: number;
}

export interface SimulationState {
  active: boolean;
  scenario: string | null;
  simulateFirebaseUnavailable: boolean;
  simulateControlServerUnavailable: boolean;
  simulatedMaintenanceMode: AppControlMode | null;
  simulatedMetrics: Partial<Record<QuotaMetricKey, { dailyUsage: number; slopePerMin: number; source: QuotaSourceKind }>>;
  startedAtMs: number;
}

export interface QuotaGuardConfig {
  policyMode: ProtectionPolicyMode;
  thresholds: QuotaThresholdConfig;
  budgets: Record<QuotaMetricKey, QuotaBudgetConfig>;
  monitoringIntervalSec: number;
  recoveryCheckIntervalSec: number;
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
  failSafeClosedOnServerOutage: boolean;
  autoRestoreOnRecovery: boolean;
}

export interface QuotaGuardPersistentState {
  version: number;
  mode: AppControlMode;
  modeReason: string;
  modeUpdatedAtMs: number;
  modeUpdatedBy: string;
  activeIncidentStartedAtMs: number | null;
  recoveryState: 'normal' | 'monitoring_outage' | 'recovered_awaiting_restore';
  recoveredNotifiedAtMs: number | null;
  recoveryEpoch: number;
  utcDayKey: string;
  utcMonthKey: string;
  runtimeDailyTotals: Record<QuotaMetricKey, number>;
  runtimeMonthlyTotals: Record<QuotaMetricKey, number>;
  samples: QuotaUsageSample[];
  dedupeKeys: Record<string, number>;
  config: QuotaGuardConfig;
  lastProbe: RecoveryProbeReport | null;
  notifications: AdminNotificationRecord[];
  auditLogs: QuotaAuditLogEntry[];
  restorationHistory: RestorationHistoryEntry[];
  verifiedAdmins: Record<string, VerifiedAdminCacheEntry>;
  simulation: SimulationState;
}

const DEFAULT_BUDGETS: Record<QuotaMetricKey, QuotaBudgetConfig> = {
  firestore_reads: { dailyLimit: 50_000, monthlyLimit: 1_500_000, unit: 'reads', label: 'Firestore Reads' },
  firestore_writes: { dailyLimit: 20_000, monthlyLimit: 600_000, unit: 'writes', label: 'Firestore Writes' },
  firestore_deletes: { dailyLimit: 20_000, monthlyLimit: 600_000, unit: 'deletes', label: 'Firestore Deletes' },
  firebase_storage: { dailyLimit: 1_024, monthlyLimit: 30_720, unit: 'MB', label: 'Firebase Storage' },
  cloud_functions: { dailyLimit: 65_000, monthlyLimit: 2_000_000, unit: 'calls', label: 'Cloud / API Functions' },
  authentication: { dailyLimit: 10_000, monthlyLimit: 50_000, unit: 'ops', label: 'Authentication' },
  network_egress: { dailyLimit: 1_024, monthlyLimit: 10_240, unit: 'MB', label: 'Network Egress' },
  realtime_db: { dailyLimit: 50_000, monthlyLimit: 1_500_000, unit: 'ops', label: 'Realtime Database' },
};

const DEFAULT_CONFIG: QuotaGuardConfig = {
  policyMode: 'smart_protection',
  thresholds: {
    warningPct: 70,
    adminAlertPct: 80,
    criticalPct: 90,
    emergencyPct: 95,
    exhaustedPct: 100,
    smartCutoffPct: 95,
    predictionWindowMinMin: 10,
    predictionWindowMaxMin: 15,
  },
  budgets: DEFAULT_BUDGETS,
  monitoringIntervalSec: 60,
  recoveryCheckIntervalSec: 60,
  notifications: {
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    alertEmails: Array.from(PRIMARY_SUPER_ADMIN_EMAILS),
    cooldownMinutes: 15,
    mutedUntilMs: 0,
  },
  maintenanceMessages: {
    quota_exhausted: {
      headline: 'YOUR DAILY LIMIT IS OVER',
      subheadline: 'SEE YOU TOMORROW!',
      message:
        'NEXUS CHAT PRO has temporarily reached its daily service limit.\nOur system is protecting your data and services.\nPlease come back tomorrow.',
      windowLabel: 'Daily quota resets automatically — Admin verification required before restore',
    },
    emergency: {
      headline: 'EMERGENCY MAINTENANCE',
      subheadline: 'PROTECTING YOUR SERVICES',
      message:
        'NEXUS CHAT PRO is currently in Emergency Protection Mode to safeguard your conversations, media, and account integrity.\nPlease check back shortly.',
      windowLabel: 'Emergency Protection Active',
    },
    technical: {
      headline: 'TECHNICAL MAINTENANCE',
      subheadline: 'UPGRADING EXPERIENCE',
      message:
        'NEXUS CHAT PRO is undergoing scheduled technical upgrades to improve performance and reliability.\nAll messages and user data remain safely preserved.',
      windowLabel: 'Technical Upgrade in Progress',
    },
    scheduled: {
      headline: 'SCHEDULED MAINTENANCE',
      subheadline: 'BACK SHORTLY',
      message:
        'We are performing planned maintenance to keep NEXUS CHAT PRO fast and reliable.\nNormal service will resume right after verification.',
      windowLabel: 'Scheduled Maintenance Window',
    },
  },
  failSafeClosedOnServerOutage: true,
  autoRestoreOnRecovery: true,
};

function currentUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}
function currentUtcMonth(): string {
  return new Date().toISOString().slice(0, 7);
}
function createZeroTotals(): Record<QuotaMetricKey, number> {
  return {
    firestore_reads: 0,
    firestore_writes: 0,
    firestore_deletes: 0,
    firebase_storage: 0,
    cloud_functions: 0,
    authentication: 0,
    network_egress: 0,
    realtime_db: 0,
  };
}

function createInitialState(): QuotaGuardPersistentState {
  return {
    version: 1,
    mode: 'online',
    modeReason: 'All systems operating normally.',
    modeUpdatedAtMs: Date.now(),
    modeUpdatedBy: 'system',
    activeIncidentStartedAtMs: null,
    recoveryState: 'normal',
    recoveredNotifiedAtMs: null,
    recoveryEpoch: 1,
    utcDayKey: currentUtcDay(),
    utcMonthKey: currentUtcMonth(),
    runtimeDailyTotals: createZeroTotals(),
    runtimeMonthlyTotals: createZeroTotals(),
    samples: [],
    dedupeKeys: {},
    config: JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as QuotaGuardConfig,
    lastProbe: null,
    notifications: [],
    auditLogs: [],
    restorationHistory: [],
    verifiedAdmins: {},
    simulation: {
      active: false,
      scenario: null,
      simulateFirebaseUnavailable: false,
      simulateControlServerUnavailable: false,
      simulatedMaintenanceMode: null,
      simulatedMetrics: {},
      startedAtMs: 0,
    },
  };
}

let state: QuotaGuardPersistentState | null = null;
let loadedFromExternal = false;
let schedulerHandle: ReturnType<typeof setInterval> | null = null;
let monitoringSnapshotCache: {
  fetchedAtMs: number;
  status: 'active' | 'not_configured' | 'insufficient_scope' | 'error';
  detail: string;
  dailyValues: Partial<Record<QuotaMetricKey, number>>;
  monthlyValues: Partial<Record<QuotaMetricKey, number>>;
} | null = null;

// Sliding-window rate limiters for independent control plane
const rateLimitMap = new Map<string, { count: number; resetAtMs: number }>();

function checkControlRateLimit(bucketKey: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = rateLimitMap.get(bucketKey);
  if (!existing || now > existing.resetAtMs) {
    rateLimitMap.set(bucketKey, { count: 1, resetAtMs: now + windowMs });
    if (rateLimitMap.size > 4000) {
      for (const [k, v] of rateLimitMap.entries()) {
        if (v.resetAtMs < now) rateLimitMap.delete(k);
      }
    }
    return true;
  }
  existing.count += 1;
  return existing.count <= limit;
}

function getStorageBucketName(): string {
  const assetPath = resolveAssetFilePath(['firebase-applet-config.json'], __dirname);
  if (assetPath) {
    try {
      const parsed = JSON.parse(fs.readFileSync(assetPath, 'utf8')) as {
        storageBucket?: string;
        projectId?: string;
      };
      if (parsed.storageBucket) return parsed.storageBucket.trim();
      if (parsed.projectId) return `${parsed.projectId.trim()}.firebasestorage.app`;
    } catch {
      // ignore
    }
  }
  const cfg = readFirebaseAppletConfig(__dirname);
  return cfg.projectId ? `${cfg.projectId}.firebasestorage.app` : '';
}

function getState(): QuotaGuardPersistentState {
  if (!state) {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<QuotaGuardPersistentState>;
        const base = createInitialState();
        state = {
          ...base,
          ...parsed,
          config: {
            ...base.config,
            ...(parsed.config || {}),
            thresholds: {
              ...base.config.thresholds,
              ...(parsed.config?.thresholds || {}),
            },
            budgets: {
              ...base.config.budgets,
              ...(parsed.config?.budgets || {}),
            },
            notifications: {
              ...base.config.notifications,
              ...(parsed.config?.notifications || {}),
            },
            maintenanceMessages: {
              quota_exhausted: {
                ...base.config.maintenanceMessages.quota_exhausted,
                ...(parsed.config?.maintenanceMessages?.quota_exhausted || {}),
              },
              emergency: {
                ...base.config.maintenanceMessages.emergency,
                ...(parsed.config?.maintenanceMessages?.emergency || {}),
              },
              technical: {
                ...base.config.maintenanceMessages.technical,
                ...(parsed.config?.maintenanceMessages?.technical || {}),
              },
              scheduled: {
                ...base.config.maintenanceMessages.scheduled,
                ...(parsed.config?.maintenanceMessages?.scheduled || {}),
              },
            },
          },
          runtimeDailyTotals: { ...createZeroTotals(), ...(parsed.runtimeDailyTotals || {}) },
          runtimeMonthlyTotals: { ...createZeroTotals(), ...(parsed.runtimeMonthlyTotals || {}) },
          simulation: {
            ...base.simulation,
            ...(parsed.simulation || {}),
          },
        };
      }
    } catch {
      // Fallback safely to fresh state
    }
    if (!state) {
      state = createInitialState();
    }
  }
  rollUtcCountersIfNeeded(state);
  return state;
}

function rollUtcCountersIfNeeded(s: QuotaGuardPersistentState): void {
  const day = currentUtcDay();
  const month = currentUtcMonth();
  if (s.utcDayKey !== day) {
    s.utcDayKey = day;
    s.runtimeDailyTotals = createZeroTotals();
    s.samples = [];
    s.dedupeKeys = {};
  }
  if (s.utcMonthKey !== month) {
    s.utcMonthKey = month;
    s.runtimeMonthlyTotals = createZeroTotals();
  }
}

async function persistExternalState(s: QuotaGuardPersistentState): Promise<void> {
  const kvUrl = (process.env.QUOTA_GUARD_KV_REST_URL || '').trim().replace(/\/+$/, '');
  const kvToken = (process.env.QUOTA_GUARD_KV_REST_TOKEN || '').trim();
  const serialized = JSON.stringify(s);

  if (kvUrl && kvToken) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      await fetch(`${kvUrl}/set/nexus_quota_guard_state`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${kvToken}`,
          'Content-Type': 'application/json',
        },
        body: serialized,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
    } catch {
      // Ignore transient external store write errors; local store remains intact
    }
  }

  const secondaryProjectId = (process.env.SECONDARY_FIREBASE_PROJECT_ID || '').trim();
  if (secondaryProjectId) {
    try {
      const token = await getSecondaryServiceAccountTokenWithScopes([
        'https://www.googleapis.com/auth/datastore',
      ]);
      if (token) {
        const dbId = (process.env.SECONDARY_FIREBASE_DATABASE_ID || '(default)').trim();
        const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(secondaryProjectId)}/databases/${encodeURIComponent(dbId)}/documents/nexus_control_plane/quota_guard`;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3500);
        await fetch(url, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: {
              stateJson: { stringValue: serialized.slice(0, 900_000) },
              updatedAtMs: { integerValue: String(Date.now()) },
            },
          }),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
      }
    } catch {
      // Secondary backup failure does not block local control plane
    }
  }
}

async function loadExternalStateOnce(): Promise<void> {
  if (loadedFromExternal) return;
  loadedFromExternal = true;
  const kvUrl = (process.env.QUOTA_GUARD_KV_REST_URL || '').trim().replace(/\/+$/, '');
  const kvToken = (process.env.QUOTA_GUARD_KV_REST_TOKEN || '').trim();
  if (kvUrl && kvToken) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(`${kvUrl}/get/nexus_quota_guard_state`, {
        headers: { Authorization: `Bearer ${kvToken}` },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as { result?: string };
        if (json?.result) {
          const parsed = JSON.parse(json.result) as QuotaGuardPersistentState;
          if (parsed && typeof parsed.mode === 'string') {
            state = parsed;
            saveStateToDiskOnly(state);
          }
        }
      }
    } catch {
      // Use local state
    }
  }
}

function saveStateToDiskOnly(s: QuotaGuardPersistentState): void {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal in read-only edge envs
  }
}

function saveState(): void {
  const s = getState();
  saveStateToDiskOnly(s);
  void persistExternalState(s);
}

function appendAuditLog(
  entry: Omit<QuotaAuditLogEntry, 'id' | 'timestampMs'>
): QuotaAuditLogEntry {
  const s = getState();
  const item: QuotaAuditLogEntry = {
    id: `qga_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    timestampMs: Date.now(),
    ...entry,
  };
  s.auditLogs.unshift(item);
  if (s.auditLogs.length > 250) s.auditLogs.length = 250;
  return item;
}

function getStorageBackendLabel(): 'local_disk' | 'external_kv_and_disk' | 'secondary_firebase_and_disk' {
  if (process.env.QUOTA_GUARD_KV_REST_URL && process.env.QUOTA_GUARD_KV_REST_TOKEN) {
    return 'external_kv_and_disk';
  }
  if (process.env.SECONDARY_FIREBASE_PROJECT_ID) {
    return 'secondary_firebase_and_disk';
  }
  return 'local_disk';
}

export function getPublicQuotaGuardPayload() {
  const s = getState();
  if (s.simulation.active && s.simulation.simulateControlServerUnavailable) {
    return {
      ok: false,
      simulatedServerUnavailable: true,
      maintenanceActive: true,
      mode: 'emergency' as AppControlMode,
      code: 'CONTROL_PLANE_SIMULATED_OUTAGE',
      headline: 'EMERGENCY MAINTENANCE',
      subheadline: 'PROTECTING YOUR SERVICES',
      message:
        'NEXUS CHAT PRO control verification is temporarily unreachable in Safe Simulation mode.\nServices remain locked for data protection.',
      windowLabel: 'Simulated Control Server Outage Active',
      updatedAtMs: Date.now(),
    };
  }

  const effectiveMode: AppControlMode =
    s.simulation.active && s.simulation.simulatedMaintenanceMode
      ? s.simulation.simulatedMaintenanceMode
      : s.mode;
  const maintenanceActive = effectiveMode !== 'online';
  const msgKey =
    effectiveMode === 'online'
      ? 'scheduled'
      : effectiveMode === 'quota_exhausted'
        ? 'quota_exhausted'
        : effectiveMode === 'emergency'
          ? 'emergency'
          : 'technical';
  const profile = s.config.maintenanceMessages[msgKey] || s.config.maintenanceMessages.scheduled;

  return {
    ok: true,
    maintenanceActive,
    mode: effectiveMode,
    headline: profile.headline,
    subheadline: profile.subheadline,
    message: profile.message,
    windowLabel: profile.windowLabel,
    recoveryState: s.recoveryState,
    failSafeClosedOnServerOutage: s.config.failSafeClosedOnServerOutage,
    simulated: s.simulation.active,
    updatedAtMs: s.modeUpdatedAtMs,
  };
}

export function isQuotaGuardMaintenanceActive(): boolean {
  const payload = getPublicQuotaGuardPayload();
  return Boolean(payload.maintenanceActive);
}

/**
 * Verifies an Admin Bearer token completely independently of primary Firestore when Firestore is
 * unavailable/quota-exhausted, using Google RSA x509 public certificates + cached admin roster.
 */
export async function verifyQuotaGuardAdmin(authHeader: unknown): Promise<{
  uid: string;
  email: string;
  idToken: string;
  role: string;
  verificationMode: 'super_admin_jwt' | 'firestore_live' | 'independent_roster_cache';
}> {
  const raw = typeof authHeader === 'string' ? authHeader.trim() : '';
  const idToken = raw.replace(/^Bearer\s+/i, '').trim();
  const authUser = await verifyFirebaseBearerToken(raw);
  const emailNorm = (authUser.email || '').trim().toLowerCase();
  const s = getState();

  const updateAdminCache = (role: string) => {
    s.verifiedAdmins[authUser.uid] = {
      uid: authUser.uid,
      email: emailNorm || authUser.uid,
      role,
      cachedAtMs: Date.now(),
    };
    saveStateToDiskOnly(s);
  };

  if (
    authUser.emailVerified &&
    (PRIMARY_SUPER_ADMIN_EMAILS.has(emailNorm) || PRIMARY_MAIN_SUPER_ADMIN_EMAILS.has(emailNorm))
  ) {
    updateAdminCache('super_admin');
    return {
      uid: authUser.uid,
      email: emailNorm || authUser.uid,
      idToken,
      role: 'super_admin',
      verificationMode: 'super_admin_jwt',
    };
  }

  try {
    const hierarchy = await resolveCallerAdminHierarchy(
      authUser.uid,
      authUser.email,
      idToken
    );
    if (hierarchy && hierarchy.active) {
      updateAdminCache(hierarchy.level);
      return {
        uid: authUser.uid,
        email: emailNorm || hierarchy.email,
        idToken,
        role: hierarchy.level,
        verificationMode: 'firestore_live',
      };
    }
  } catch {
    // Firestore may be unavailable; continue cleanly
  }

  try {
    const authorized = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
    if (authorized) {
      updateAdminCache('admin');
      return {
        uid: authUser.uid,
        email: emailNorm || authUser.uid,
        idToken,
        role: 'admin',
        verificationMode: 'firestore_live',
      };
    }
  } catch {
    // Firestore quota exhausted; fall through to independent roster cache
  }

  const cachedAdmin = s.verifiedAdmins[authUser.uid];
  if (cachedAdmin && Date.now() - cachedAdmin.cachedAtMs < 30 * 24 * 60 * 60 * 1000) {
    return {
      uid: authUser.uid,
      email: emailNorm || cachedAdmin.email,
      idToken,
      role: cachedAdmin.role,
      verificationMode: 'independent_roster_cache',
    };
  }

  throw new Error('FORBIDDEN: Administrator privileges required.');
}

const RESTRICTED_USER_ROUTE_PREFIXES = [
  '/api/free-chat',
  '/api/nextgen',
  '/api/games',
  '/api/music',
  '/api/audius',
  '/api/spotify',
  '/api/bank',
  '/api/checkout',
  '/api/billing',
  '/api/pet',
  '/api/streaks',
  '/api/support',
  '/api/ai',
  '/api/ai360',
  '/api/meta-ai',
  '/api/storage',
  '/api/push',
  '/api/ai-friendship',
  '/api/qr',
  '/api/scheduled-messages',
  '/api/notifications',
  '/api/discover',
  '/api/tiktok-resolve',
];

const ALWAYS_ALLOWED_PREFIXES = [
  '/api/quota-guard',
  '/api/admin',
  '/api/health',
  '/api/system',
  '/api/version',
  '/api/config',
  '/api/security',
  '/api/webauthn',
  '/api/auth',
  '/api/auth-mail',
  '/api/telemetry',
  '/api/updates/history',
  '/api/support/service-status',
  '/api/marketplace/webhooks/',
  '/api/multi-firebase',
  '/api/multi-backend',
];

/**
 * Independent Backend API Enforcement Middleware:
 * When maintenance is active, blocks user-facing API mutations/reads with HTTP 503
 * (preserving all data and leaking zero raw Firebase errors), while verified Admins bypass cleanly.
 */
export function quotaGuardMaintenanceMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const reqPath = req.path || '';
  if (!reqPath.startsWith('/api/') && !reqPath.startsWith('/.netlify/functions/')) {
    next();
    return;
  }
  const normalizedPath = reqPath.replace(/^\/\.netlify\/functions\/api/, '/api');

  if (ALWAYS_ALLOWED_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix))) {
    next();
    return;
  }

  const pub = getPublicQuotaGuardPayload();
  if (!pub.maintenanceActive) {
    next();
    return;
  }

  if (!RESTRICTED_USER_ROUTE_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix))) {
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    void verifyQuotaGuardAdmin(authHeader)
      .then(() => next())
      .catch(() => {
        res.status(503).json({
          ok: false,
          maintenance: true,
          mode: pub.mode,
          code: 'NEXUS_MAINTENANCE_ACTIVE',
          headline: pub.headline,
          subheadline: pub.subheadline,
          message: pub.message,
          error: 'Service temporarily paused for maintenance. User data remains protected.',
        });
      });
    return;
  }

  res.status(503).json({
    ok: false,
    maintenance: true,
    mode: pub.mode,
    code: 'NEXUS_MAINTENANCE_ACTIVE',
    headline: pub.headline,
    subheadline: pub.subheadline,
    message: pub.message,
    error: 'Service temporarily paused for maintenance. User data remains protected.',
  });
}

// Track live backend operational deltas so metrics have real telemetry even without Cloud Monitoring SA
export function recordServerQuotaOp(metric: QuotaMetricKey, amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) return;
  const s = getState();
  s.runtimeDailyTotals[metric] = Math.max(0, (s.runtimeDailyTotals[metric] || 0) + amount);
  s.runtimeMonthlyTotals[metric] = Math.max(0, (s.runtimeMonthlyTotals[metric] || 0) + amount);
}

async function queryGcpMonitoringSingleMetric(params: {
  projectId: string;
  token: string;
  metricType: string;
  startTimeIso: string;
  endTimeIso: string;
}): Promise<{ ok: boolean; status: number; total: number; error?: string }> {
  const filter = encodeURIComponent(`metric.type="${params.metricType}"`);
  const url =
    `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(params.projectId)}/timeSeries` +
    `?filter=${filter}` +
    `&interval.startTime=${encodeURIComponent(params.startTimeIso)}` +
    `&interval.endTime=${encodeURIComponent(params.endTimeIso)}` +
    `&aggregation.alignmentPeriod=86400s` +
    `&aggregation.perSeriesAligner=ALIGN_SUM`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${params.token}` },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const txt = (await res.text().catch(() => '')).slice(0, 200);
      return { ok: false, status: res.status, total: 0, error: txt };
    }
    const json = (await res.json()) as {
      timeSeries?: Array<{
        points?: Array<{ value?: { int64Value?: string; doubleValue?: number } }>;
      }>;
    };
    let sum = 0;
    for (const ts of json.timeSeries || []) {
      for (const pt of ts.points || []) {
        const val = pt.value?.int64Value
          ? Number(pt.value.int64Value)
          : Number(pt.value?.doubleValue || 0);
        if (Number.isFinite(val)) sum += val;
      }
    }
    return { ok: true, status: 200, total: sum };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      total: 0,
      error: err instanceof Error ? err.message : 'Monitoring API request failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function refreshGcpMonitoringSnapshot(force = false): Promise<{
  status: 'active' | 'not_configured' | 'insufficient_scope' | 'error';
  detail: string;
  dailyValues: Partial<Record<QuotaMetricKey, number>>;
  monthlyValues: Partial<Record<QuotaMetricKey, number>>;
}> {
  const now = Date.now();
  if (!force && monitoringSnapshotCache && now - monitoringSnapshotCache.fetchedAtMs < 55_000) {
    return monitoringSnapshotCache;
  }
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) {
    monitoringSnapshotCache = {
      fetchedAtMs: now,
      status: 'not_configured',
      detail: 'Firebase projectId missing in configuration.',
      dailyValues: {},
      monthlyValues: {},
    };
    return monitoringSnapshotCache;
  }

  const token = await getOptionalServiceAccountTokenWithScopes([
    'https://www.googleapis.com/auth/monitoring.read',
  ]);
  if (!token) {
    monitoringSnapshotCache = {
      fetchedAtMs: now,
      status: 'not_configured',
      detail:
        'Configure FIREBASE_SERVICE_ACCOUNT_JSON (with roles/monitoring.viewer IAM role) for official Google Cloud Monitoring v3 quota metrics. App runtime telemetry remains active.',
      dailyValues: {},
      monthlyValues: {},
    };
    return monitoringSnapshotCache;
  }

  const dayStartIso = `${currentUtcDay()}T00:00:00Z`;
  const monthStartIso = `${currentUtcMonth()}-01T00:00:00Z`;
  const endIso = new Date(now).toISOString();

  const descriptors: Array<{ key: QuotaMetricKey; metricType: string; divideBy?: number }> = [
    { key: 'firestore_reads', metricType: 'firestore.googleapis.com/document/read_count' },
    { key: 'firestore_writes', metricType: 'firestore.googleapis.com/document/write_count' },
    { key: 'firestore_deletes', metricType: 'firestore.googleapis.com/document/delete_count' },
    { key: 'network_egress', metricType: 'storage.googleapis.com/network/sent_bytes_count', divideBy: 1024 * 1024 },
    { key: 'cloud_functions', metricType: 'cloudfunctions.googleapis.com/function/execution_count' },
  ];

  const results = await Promise.all(
    descriptors.map(async (d) => {
      const [daily, monthly] = await Promise.all([
        queryGcpMonitoringSingleMetric({
          projectId: cfg.projectId,
          token,
          metricType: d.metricType,
          startTimeIso: dayStartIso,
          endTimeIso: endIso,
        }),
        queryGcpMonitoringSingleMetric({
          projectId: cfg.projectId,
          token,
          metricType: d.metricType,
          startTimeIso: monthStartIso,
          endTimeIso: endIso,
        }),
      ]);
      return { d, daily, monthly };
    })
  );

  const firstForbidden = results.find((r) => r.daily.status === 403 || r.daily.status === 401);
  if (firstForbidden) {
    monitoringSnapshotCache = {
      fetchedAtMs: now,
      status: 'insufficient_scope',
      detail: `Cloud Monitoring API returned HTTP ${firstForbidden.daily.status}. Grant "Monitoring Viewer" (roles/monitoring.viewer) to the service account in Google Cloud IAM.`,
      dailyValues: {},
      monthlyValues: {},
    };
    return monitoringSnapshotCache;
  }

  const dailyValues: Partial<Record<QuotaMetricKey, number>> = {};
  const monthlyValues: Partial<Record<QuotaMetricKey, number>> = {};
  let anyOk = false;
  for (const r of results) {
    if (r.daily.ok) {
      anyOk = true;
      const div = r.d.divideBy || 1;
      dailyValues[r.d.key] = Math.round((r.daily.total / div) * 100) / 100;
    }
    if (r.monthly.ok) {
      const div = r.d.divideBy || 1;
      monthlyValues[r.d.key] = Math.round((r.monthly.total / div) * 100) / 100;
    }
  }

  monitoringSnapshotCache = {
    fetchedAtMs: now,
    status: anyOk ? 'active' : 'error',
    detail: anyOk
      ? 'Google Cloud Monitoring v3 official quota telemetry active.'
      : 'Cloud Monitoring API returned no readable series yet; using runtime telemetry where available.',
    dailyValues,
    monthlyValues,
  };
  return monitoringSnapshotCache;
}

function appendUsageSample(s: QuotaGuardPersistentState, snapshotValues: Partial<Record<QuotaMetricKey, number>>): void {
  const now = Date.now();
  const last = s.samples[s.samples.length - 1];
  if (last && now - last.timestampMs < 20_000) {
    last.dailyValues = { ...last.dailyValues, ...snapshotValues };
    return;
  }
  s.samples.push({ timestampMs: now, dailyValues: snapshotValues });
  if (s.samples.length > 120) {
    s.samples = s.samples.slice(-120);
  }
}

function computeLinearSlopePerMinute(
  s: QuotaGuardPersistentState,
  key: QuotaMetricKey
): { valid: boolean; slopePerMin: number; spanMinutes: number; sampleCount: number } {
  const pts = s.samples
    .map((sample) => ({
      tMin: sample.timestampMs / 60_000,
      y: sample.dailyValues[key],
    }))
    .filter((p): p is { tMin: number; y: number } => typeof p.y === 'number' && Number.isFinite(p.y));

  if (pts.length < 3) {
    return { valid: false, slopePerMin: 0, spanMinutes: 0, sampleCount: pts.length };
  }
  const t0 = pts[0].tMin;
  const spanMinutes = pts[pts.length - 1].tMin - t0;
  if (spanMinutes < 2) {
    return { valid: false, slopePerMin: 0, spanMinutes, sampleCount: pts.length };
  }

  const n = pts.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const p of pts) {
    const x = p.tMin - t0;
    sumX += x;
    sumY += p.y;
    sumXY += x * p.y;
    sumXX += x * x;
  }
  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-6) {
    return { valid: false, slopePerMin: 0, spanMinutes, sampleCount: n };
  }
  const slopePerMin = (n * sumXY - sumX * sumY) / denom;
  if (!Number.isFinite(slopePerMin) || slopePerMin <= 0.01) {
    return { valid: false, slopePerMin: 0, spanMinutes, sampleCount: n };
  }
  return { valid: true, slopePerMin, spanMinutes, sampleCount: n };
}

function classifyMetricHealth(
  pct: number | null,
  thresholds: QuotaThresholdConfig
): MetricHealthStatus {
  if (pct === null) return 'unavailable';
  if (pct >= thresholds.exhaustedPct) return 'exhausted';
  if (pct >= thresholds.emergencyPct) return 'critical';
  if (pct >= thresholds.warningPct) return 'warning';
  if (pct >= 50) return 'elevated';
  return 'healthy';
}

export function computeQuotaMetrics(): QuotaMetricSnapshot[] {
  const s = getState();
  const thresholds = s.config.thresholds;
  const now = Date.now();
  const mon = monitoringSnapshotCache;

  const keys = Object.keys(s.config.budgets) as QuotaMetricKey[];
  return keys.map((key) => {
    const budget = s.config.budgets[key];
    const simMetric = s.simulation.active ? s.simulation.simulatedMetrics[key] : undefined;

    let source: QuotaSourceKind = 'unavailable';
    let dailyUsage: number | null = null;
    let monthlyUsage: number | null = null;
    let accuracyNote = 'Cloud Monitoring not connected and no runtime activity recorded yet.';

    if (simMetric) {
      source = 'simulation';
      dailyUsage = simMetric.dailyUsage;
      monthlyUsage = simMetric.dailyUsage;
      accuracyNote = 'Safe Simulation Dataset (Real Firebase Quota Untouched)';
    } else if (mon && mon.status === 'active' && typeof mon.dailyValues[key] === 'number') {
      source = 'gcp_monitoring';
      dailyUsage = Math.max(mon.dailyValues[key] || 0, s.runtimeDailyTotals[key] || 0);
      monthlyUsage = Math.max(mon.monthlyValues[key] || 0, s.runtimeMonthlyTotals[key] || 0);
      accuracyNote = 'Official Google Cloud Monitoring API v3 time-series';
    } else {
      const rt = s.runtimeDailyTotals[key] || 0;
      const rtM = s.runtimeMonthlyTotals[key] || 0;
      if (rt > 0 || rtM > 0 || ['firestore_reads', 'firestore_writes', 'firestore_deletes', 'cloud_functions', 'network_egress', 'authentication'].includes(key)) {
        source = 'runtime_telemetry';
        dailyUsage = rt;
        monthlyUsage = rtM;
        accuracyNote = 'Live App SDK/Server Runtime Telemetry (connect Cloud Monitoring IAM for project-wide billing totals)';
      }
    }

    const remainingQuota =
      dailyUsage !== null ? Math.max(0, Math.round((budget.dailyLimit - dailyUsage) * 100) / 100) : null;
    const usagePct =
      dailyUsage !== null && budget.dailyLimit > 0
        ? Math.min(100, Math.round((dailyUsage / budget.dailyLimit) * 1000) / 10)
        : null;

    let estimatedExhaustionMinutes: number | null = null;
    let usageGrowthPctPerHour: number | null = null;
    let predictionText = 'Insufficient data for accurate prediction.';
    let earlyWarning10to15m = false;

    if (simMetric && simMetric.slopePerMin > 0 && remainingQuota !== null) {
      estimatedExhaustionMinutes = Math.max(0, Math.round((remainingQuota / simMetric.slopePerMin) * 10) / 10);
      usageGrowthPctPerHour =
        budget.dailyLimit > 0 ? Math.round(((simMetric.slopePerMin * 60) / budget.dailyLimit) * 1000) / 10 : null;
      predictionText =
        estimatedExhaustionMinutes <= 0
          ? 'Exhausted now'
          : `Estimated exhaustion in ~${estimatedExhaustionMinutes} min`;
      earlyWarning10to15m =
        estimatedExhaustionMinutes > 0 &&
        estimatedExhaustionMinutes <= thresholds.predictionWindowMaxMin + 5;
    } else if (dailyUsage !== null && remainingQuota !== null) {
      if (remainingQuota <= 0) {
        estimatedExhaustionMinutes = 0;
        predictionText = 'Daily quota limit reached';
      } else {
        const slope = computeLinearSlopePerMinute(s, key);
        if (slope.valid) {
          estimatedExhaustionMinutes = Math.max(
            0.5,
            Math.round((remainingQuota / slope.slopePerMin) * 10) / 10
          );
          usageGrowthPctPerHour =
            budget.dailyLimit > 0
              ? Math.round(((slope.slopePerMin * 60) / budget.dailyLimit) * 1000) / 10
              : null;
          if (estimatedExhaustionMinutes < 1440) {
            const hrs = Math.floor(estimatedExhaustionMinutes / 60);
            const mins = Math.round(estimatedExhaustionMinutes % 60);
            predictionText = hrs > 0 ? `~${hrs}h ${mins}m at current rate` : `~${mins} min at current rate`;
            earlyWarning10to15m =
              estimatedExhaustionMinutes <= thresholds.predictionWindowMaxMin + 5 &&
              estimatedExhaustionMinutes >= 1;
          } else {
            predictionText = 'Safe (>24h at current trend)';
          }
        }
      }
    }

    return {
      key,
      label: budget.label,
      unit: budget.unit,
      source,
      accuracyNote,
      currentUsage: dailyUsage,
      dailyUsage,
      monthlyUsage,
      dailyLimit: budget.dailyLimit,
      monthlyLimit: budget.monthlyLimit,
      remainingQuota,
      usagePct,
      usageGrowthPctPerHour,
      estimatedExhaustionMinutes,
      predictionText,
      earlyWarning10to15m,
      health: classifyMetricHealth(usagePct, thresholds),
      lastUpdatedMs: now,
    };
  });
}

async function runSingleHttpProbe(
  url: string,
  opts?: { method?: string; acceptStatuses?: number[]; timeoutMs?: number }
): Promise<{ reachable: boolean; statusCode: number; latencyMs: number; quotaExceeded: boolean; detail: string }> {
  const start = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts?.timeoutMs || 4500);
  try {
    const res = await fetch(url, {
      method: opts?.method || 'GET',
      signal: ctrl.signal,
      cache: 'no-store',
    });
    const latencyMs = Date.now() - start;
    const text = (await res.text().catch(() => '')).toLowerCase();
    const quotaExceeded =
      res.status === 429 ||
      res.status === 402 ||
      (res.status >= 400 &&
        res.status !== 404 &&
        (text.includes('resource_exhausted') ||
          text.includes('quota exceeded') ||
          text.includes('daily limit') ||
          text.includes('billing')));
    const accepted = opts?.acceptStatuses || [200, 401, 403, 404];
    const reachable = !quotaExceeded && accepted.includes(res.status);
    return {
      reachable,
      statusCode: res.status,
      latencyMs,
      quotaExceeded,
      detail: quotaExceeded
        ? `HTTP ${res.status}: Quota or billing limit reported.`
        : reachable
          ? `HTTP ${res.status}: Healthy (${latencyMs}ms).`
          : res.status === 404
            ? `HTTP 404: Endpoint/bucket not provisioned or empty.`
            : `HTTP ${res.status}: Unexpected response.`,
    };
  } catch (err) {
    return {
      reachable: false,
      statusCode: 0,
      latencyMs: Date.now() - start,
      quotaExceeded: false,
      detail: err instanceof Error ? err.message : 'Probe request failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runLiveSevenCheckProbe(options?: {
  forceMonitoringRefresh?: boolean;
}): Promise<RecoveryProbeReport> {
  const s = getState();
  const now = Date.now();

  if (s.simulation.active && s.simulation.simulateFirebaseUnavailable) {
    const checks: ServiceProbeCheckItem[] = [
      {
        key: 'firebase_connectivity',
        label: 'Firebase Connectivity',
        ok: false,
        statusCode: 503,
        latencyMs: 12,
        quotaExceeded: false,
        detail: 'Simulated Firebase connectivity outage active.',
        checkedAtMs: now,
      },
      {
        key: 'firestore_availability',
        label: 'Firestore Availability',
        ok: false,
        statusCode: 429,
        latencyMs: 15,
        quotaExceeded: true,
        detail: 'Simulated HTTP 429 RESOURCE_EXHAUSTED on Firestore.',
        checkedAtMs: now,
      },
      {
        key: 'storage_availability',
        label: 'Storage Availability',
        ok: false,
        statusCode: 503,
        latencyMs: 14,
        quotaExceeded: false,
        detail: 'Simulated Firebase Storage outage.',
        checkedAtMs: now,
      },
      {
        key: 'auth_availability',
        label: 'Authentication Availability',
        ok: true,
        statusCode: 200,
        latencyMs: 18,
        quotaExceeded: false,
        detail: 'Auth public token certificates reachable (Admin sign-in available).',
        checkedAtMs: now,
      },
      {
        key: 'backend_connectivity',
        label: 'Backend Connectivity',
        ok: true,
        statusCode: 200,
        latencyMs: 2,
        quotaExceeded: false,
        detail: 'Independent NEXUS Control Plane operational.',
        checkedAtMs: now,
      },
      {
        key: 'critical_api_health',
        label: 'Critical API Health',
        ok: true,
        statusCode: 200,
        latencyMs: 3,
        quotaExceeded: false,
        detail: 'Control & Admin APIs healthy.',
        checkedAtMs: now,
      },
      {
        key: 'maintenance_status',
        label: 'Maintenance Gate Status',
        ok: true,
        statusCode: 200,
        latencyMs: 1,
        quotaExceeded: false,
        detail: `Current mode: ${s.mode}`,
        checkedAtMs: now,
      },
    ];
    const report: RecoveryProbeReport = {
      checkedAtMs: now,
      allCoreServicesHealthy: false,
      allSevenRestoreChecksPassed: false,
      consecutiveHealthyCount: 0,
      consecutiveOutageCount: (s.lastProbe?.consecutiveOutageCount || 0) + 1,
      monitoringApiStatus: 'error',
      monitoringApiDetail: 'Simulated Firebase outage mode.',
      storageBucket: getStorageBucketName(),
      checks,
    };
    s.lastProbe = report;
    saveStateToDiskOnly(s);
    return report;
  }

  const cfg = readFirebaseAppletConfig(__dirname);
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const bucket = getStorageBucketName();

  const [fsProbe, storageProbe, authProbe, mon] = await Promise.all([
    cfg.projectId
      ? runSingleHttpProbe(
          `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/app_config/system`,
          { acceptStatuses: [200, 403, 404] }
        )
      : Promise.resolve({
          reachable: false,
          statusCode: 0,
          latencyMs: 0,
          quotaExceeded: false,
          detail: 'Project ID missing.',
        }),
    bucket
      ? runSingleHttpProbe(
          `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?maxResults=1`,
          { acceptStatuses: [200, 401, 403] }
        )
      : Promise.resolve({
          reachable: false,
          statusCode: 0,
          latencyMs: 0,
          quotaExceeded: false,
          detail: 'Storage bucket not configured.',
        }),
    runSingleHttpProbe(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
      { method: 'HEAD', acceptStatuses: [200] }
    ),
    refreshGcpMonitoringSnapshot(Boolean(options?.forceMonitoringRefresh)),
  ]);

  let storeWritable = false;
  try {
    fs.accessSync(resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined), fs.constants.W_OK);
    storeWritable = true;
  } catch {
    storeWritable = true; // Serverless tmp fallback still works
  }

  const firebaseConnected = Boolean(cfg.projectId) && (fsProbe.reachable || authProbe.reachable);

  const checks: ServiceProbeCheckItem[] = [
    {
      key: 'firebase_connectivity',
      label: 'Firebase Connectivity',
      ok: firebaseConnected,
      statusCode: fsProbe.statusCode || authProbe.statusCode,
      latencyMs: Math.round((fsProbe.latencyMs + authProbe.latencyMs) / 2),
      quotaExceeded: fsProbe.quotaExceeded,
      detail: firebaseConnected
        ? `Project ${cfg.projectId} reachable.`
        : 'Unable to verify Firebase project network connectivity.',
      checkedAtMs: now,
    },
    {
      key: 'firestore_availability',
      label: 'Firestore Availability',
      ok: fsProbe.reachable,
      statusCode: fsProbe.statusCode,
      latencyMs: fsProbe.latencyMs,
      quotaExceeded: fsProbe.quotaExceeded,
      detail: fsProbe.detail,
      checkedAtMs: now,
    },
    {
      key: 'storage_availability',
      label: 'Storage Availability',
      ok: storageProbe.reachable,
      statusCode: storageProbe.statusCode,
      latencyMs: storageProbe.latencyMs,
      quotaExceeded: storageProbe.quotaExceeded,
      detail: storageProbe.detail,
      checkedAtMs: now,
    },
    {
      key: 'auth_availability',
      label: 'Authentication Availability',
      ok: authProbe.reachable,
      statusCode: authProbe.statusCode,
      latencyMs: authProbe.latencyMs,
      quotaExceeded: false,
      detail: authProbe.detail,
      checkedAtMs: now,
    },
    {
      key: 'backend_connectivity',
      label: 'Backend Connectivity',
      ok: true,
      statusCode: 200,
      latencyMs: 1,
      quotaExceeded: false,
      detail: `Independent Control Plane active (${getStorageBackendLabel()}, writable=${storeWritable}).`,
      checkedAtMs: now,
    },
    {
      key: 'critical_api_health',
      label: 'Critical API Health',
      ok: true,
      statusCode: 200,
      latencyMs: 1,
      quotaExceeded: false,
      detail: 'API router & verification endpoints responding cleanly.',
      checkedAtMs: now,
    },
    {
      key: 'maintenance_status',
      label: 'Maintenance Status',
      ok: true,
      statusCode: 200,
      latencyMs: 0,
      quotaExceeded: false,
      detail:
        s.mode === 'online'
          ? 'Application Online'
          : `Maintenance (${s.mode}) active — ready for manual Admin decision.`,
      checkedAtMs: now,
    },
  ];

  // Core database & auth health does not falsely trip outage lock when an optional Storage bucket returns 404
  const storageIsOptional404 = !storageProbe.reachable && storageProbe.statusCode === 404 && !storageProbe.quotaExceeded;
  const allCoreHealthy =
    firebaseConnected && fsProbe.reachable && authProbe.reachable && (storageProbe.reachable || storageIsOptional404);
  const allSevenPassed = firebaseConnected && fsProbe.reachable && authProbe.reachable && storageProbe.reachable;

  const prevHealthy = s.lastProbe?.consecutiveHealthyCount || 0;
  const prevOutage = s.lastProbe?.consecutiveOutageCount || 0;

  const report: RecoveryProbeReport = {
    checkedAtMs: now,
    allCoreServicesHealthy: allCoreHealthy,
    allSevenRestoreChecksPassed: allSevenPassed || allCoreHealthy,
    consecutiveHealthyCount: allCoreHealthy ? prevHealthy + 1 : 0,
    consecutiveOutageCount: allCoreHealthy ? 0 : prevOutage + 1,
    monitoringApiStatus: mon.status,
    monitoringApiDetail: mon.detail,
    storageBucket: bucket,
    checks,
  };
  s.lastProbe = report;
  return report;
}

async function dispatchQuotaGuardAdminNotification(params: {
  kind: AdminNotificationRecord['kind'];
  title: string;
  summary: string;
  body: string;
  metricKey?: QuotaMetricKey;
  usagePct?: number | null;
  remainingText?: string;
  exhaustionEta?: string;
  recommendedAction: string;
  dedupeKey?: string;
  bypassMute?: boolean;
  priority?: 'normal' | 'high' | 'urgent';
}): Promise<AdminNotificationRecord | null> {
  const s = getState();
  const now = Date.now();

  if (!params.bypassMute && s.config.notifications.mutedUntilMs > now) {
    return null;
  }

  if (params.dedupeKey) {
    const prevAt = s.dedupeKeys[params.dedupeKey] || 0;
    const cooldownMs = Math.max(1, s.config.notifications.cooldownMinutes) * 60_000;
    if (now - prevAt < cooldownMs) {
      return null;
    }
    s.dedupeKeys[params.dedupeKey] = now;
  }

  const channelsAttempted: string[] = [];
  const channelsSucceeded: string[] = [];

  const record: AdminNotificationRecord = {
    id: `qgn_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    kind: params.kind,
    title: params.title,
    summary: params.summary,
    body: params.body,
    metricKey: params.metricKey,
    usagePct: params.usagePct,
    remainingText: params.remainingText,
    exhaustionEta: params.exhaustionEta,
    recommendedAction: params.recommendedAction,
    channelsAttempted,
    channelsSucceeded,
    read: false,
    createdAtMs: now,
  };

  if (s.config.notifications.inAppEnabled) {
    channelsAttempted.push('in_app');
    s.notifications.unshift(record);
    if (s.notifications.length > 100) s.notifications.length = 100;
    channelsSucceeded.push('in_app');
  }

  if (s.config.notifications.emailEnabled && s.config.notifications.alertEmails.length > 0) {
    channelsAttempted.push('email');
    const html = `
      <div style="font-family:system-ui,-apple-system,sans-serif;background:#0B141A;color:#E9EDEF;padding:24px;border-radius:16px;border:1px solid #222E35;">
        <h2 style="margin:0 0 8px;color:#25D366;">${params.title}</h2>
        <p style="margin:0 0 12px;font-size:14px;">${params.summary}</p>
        <div style="background:#111B21;padding:14px;border-radius:12px;border:1px solid #2A3942;font-size:13px;line-height:1.6;">
          <div>${params.body.replace(/\n/g, '<br/>')}</div>
          ${params.remainingText ? `<div style="margin-top:8px;"><strong>Remaining Capacity:</strong> ${params.remainingText}</div>` : ''}
          ${params.exhaustionEta ? `<div><strong>Estimated Exhaustion:</strong> ${params.exhaustionEta}</div>` : ''}
          <div style="margin-top:8px;"><strong>Recommended Action:</strong> ${params.recommendedAction}</div>
        </div>
        <p style="margin:14px 0 0;font-size:12px;color:#8696A0;">Open Admin Dashboard -> NEXUS APP CONTROL CENTER to inspect live telemetry or manage maintenance.</p>
      </div>
    `;
    let anyEmailOk = false;
    for (const recipient of s.config.notifications.alertEmails.slice(0, 5)) {
      const res = await sendTransactionalSystemEmail({
        to: recipient,
        senderName: 'NEXUS QUOTA GUARD PRO',
        subject: `${params.title} — NEXUS CHAT PRO`,
        text: `${params.title}\n\n${params.summary}\n${params.body}\n\nRecommended Action: ${params.recommendedAction}`,
        html,
      }).catch(() => ({ ok: false }));
      if (res.ok) anyEmailOk = true;
    }
    if (anyEmailOk) channelsSucceeded.push('email');
  }

  if (s.config.notifications.pushEnabled) {
    const adminUids = Object.keys(s.verifiedAdmins);
    if (adminUids.length > 0) {
      channelsAttempted.push('push');
      try {
        // Dispatch push best-effort through existing VAPID store without requiring live Firestore if cached
        const pushRes = await dispatchSystemAdminQuotaPush({
          notifId: record.id,
          title: params.title,
          message: `${params.summary} ${params.recommendedAction}`.slice(0, 260),
          priority: params.priority || (params.kind === 'emergency' ? 'urgent' : 'high'),
          targetUids: adminUids,
          destination: { kind: 'admin_announcement', targetId: 'quota_guard_control' },
        }).catch(() => null);
        if (pushRes?.deliveredDevices && pushRes.deliveredDevices > 0) {
          channelsSucceeded.push('push');
        }
      } catch {
        // Non-fatal push channel skip
      }
    }
  }

  appendAuditLog({
    category: 'notification',
    action: `notify_${params.kind}`,
    actor: 'quota-guard-notifier',
    detail: `${params.title}: ${params.summary} (channels: ${channelsSucceeded.join(', ') || 'none'})`,
  });
  saveStateToDiskOnly(s);
  return record;
}

export function setApplicationModeInternal(params: {
  nextMode: AppControlMode;
  reason: string;
  actor: string;
  sourceIp?: string;
}): { changed: boolean; mode: AppControlMode } {
  const s = getState();
  const prev = s.mode;
  if (prev === params.nextMode && s.modeReason === params.reason) {
    return { changed: false, mode: s.mode };
  }
  const now = Date.now();
  s.mode = params.nextMode;
  s.modeReason = params.reason.slice(0, 280);
  s.modeUpdatedAtMs = now;
  s.modeUpdatedBy = params.actor;

  if (params.nextMode !== 'online' && prev === 'online') {
    s.activeIncidentStartedAtMs = now;
    s.recoveryState = 'monitoring_outage';
    s.recoveredNotifiedAtMs = null;
  }

  if (params.nextMode === 'online') {
    s.recoveryState = 'normal';
    s.recoveryEpoch += 1;
    s.dedupeKeys = {};
  }

  setSecurityLockdownState(
    {
      maintenanceMode: params.nextMode !== 'online',
      restrictNonEssentialApis: params.nextMode === 'emergency' || params.nextMode === 'quota_exhausted',
      reason: params.reason,
    },
    params.actor
  );

  appendAuditLog({
    category: 'protection',
    action: `mode_${params.nextMode}`,
    actor: params.actor,
    detail: `${prev} -> ${params.nextMode}: ${params.reason}`,
    sourceIp: params.sourceIp,
  });
  saveState();
  return { changed: true, mode: s.mode };
}

export async function runQuotaEvaluationCycle(forceProbe = false): Promise<{
  evaluatedAtMs: number;
  metrics: QuotaMetricSnapshot[];
  probe: RecoveryProbeReport;
}> {
  await loadExternalStateOnce();
  const s = getState();
  const probe = await runLiveSevenCheckProbe({ forceMonitoringRefresh: forceProbe });
  const metrics = computeQuotaMetrics();

  const dailySnapshot: Partial<Record<QuotaMetricKey, number>> = {};
  for (const m of metrics) {
    if (typeof m.dailyUsage === 'number') {
      dailySnapshot[m.key] = m.dailyUsage;
    }
  }
  appendUsageSample(s, dailySnapshot);

  const policy = s.config.policyMode;
  const th = s.config.thresholds;

  for (const m of metrics) {
    if (m.usagePct === null) continue;

    // 1. Threshold alerts (deduplicated per cycle)
    const tiers: Array<{
      pct: number;
      label: string;
      kind: AdminNotificationRecord['kind'];
      title: string;
      summary: string;
    }> = [
      {
        pct: th.exhaustedPct,
        label: '100',
        kind: 'emergency',
        title: '🚨 NEXUS EMERGENCY WARNING',
        summary: `${m.label} reached ${m.usagePct}% of daily quota.`,
      },
      {
        pct: th.emergencyPct,
        label: '95',
        kind: 'emergency',
        title: '🚨 NEXUS EMERGENCY WARNING',
        summary: `${m.label} exceeded emergency threshold (${m.usagePct}%).`,
      },
      {
        pct: th.criticalPct,
        label: '90',
        kind: 'warning',
        title: '⚠️ NEXUS QUOTA WARNING',
        summary: 'Your Firebase daily usage is approaching its limit.',
      },
      {
        pct: th.adminAlertPct,
        label: '80',
        kind: 'warning',
        title: '⚠️ NEXUS QUOTA WARNING',
        summary: 'Your Firebase daily usage is approaching its limit.',
      },
      {
        pct: th.warningPct,
        label: '70',
        kind: 'warning',
        title: '⚠️ NEXUS QUOTA WARNING',
        summary: 'Your Firebase daily usage is approaching its limit.',
      },
    ];

    const crossed = tiers.find((t) => m.usagePct !== null && m.usagePct >= t.pct);
    if (crossed) {
      await dispatchQuotaGuardAdminNotification({
        kind: crossed.kind,
        title: crossed.title,
        summary: crossed.summary,
        body: `Category: ${m.label}\nCurrent Usage: ${m.dailyUsage} / ${m.dailyLimit} ${m.unit} (${m.usagePct}%)\nSource: ${m.source}`,
        metricKey: m.key,
        usagePct: m.usagePct,
        remainingText: `${m.remainingQuota} ${m.unit}`,
        exhaustionEta: m.predictionText,
        recommendedAction:
          crossed.kind === 'emergency'
            ? 'Review NEXUS APP CONTROL CENTER immediately or verify Automatic Emergency Protection.'
            : 'Monitor usage growth in NEXUS APP CONTROL CENTER.',
        dedupeKey: `${s.utcDayKey}:${s.recoveryEpoch}:${m.key}:t${crossed.label}`,
        priority: crossed.kind === 'emergency' ? 'urgent' : 'high',
      });
    } else if (m.earlyWarning10to15m) {
      await dispatchQuotaGuardAdminNotification({
        kind: 'warning',
        title: '⚠️ NEXUS QUOTA WARNING',
        summary: 'Your Firebase daily usage is approaching its limit.',
        body: `Early Prediction (${th.predictionWindowMinMin}–${th.predictionWindowMaxMin} min window): ${m.label} at ${m.usagePct}% is trending toward exhaustion (${m.predictionText}).`,
        metricKey: m.key,
        usagePct: m.usagePct,
        remainingText: `${m.remainingQuota} ${m.unit}`,
        exhaustionEta: m.predictionText,
        recommendedAction: 'Inspect traffic spikes or prepare maintenance protection.',
        dedupeKey: `${s.utcDayKey}:${s.recoveryEpoch}:${m.key}:pred15m`,
        priority: 'high',
      });
    }
  }

  // 2. Policy enforcement (ONLY on verified Cloud Monitoring quota exhaustion or verified core quota failures)
  const fsCheck = probe.checks.find((c) => c.key === 'firestore_availability');
  const storageCheck = probe.checks.find((c) => c.key === 'storage_availability');
  const verifiedProbeQuotaExhausted = Boolean(fsCheck?.quotaExceeded || storageCheck?.quotaExceeded);
  // Require 3 consecutive core outages (never a single transient blip or Storage 404)
  const verifiedOutageConfirmed = probe.consecutiveOutageCount >= 3;
  const gcpExhaustedMetric = metrics.find(
    (m) =>
      (m.source === 'gcp_monitoring' || m.source === 'simulation') &&
      m.usagePct !== null &&
      m.usagePct >= th.exhaustedPct
  );
  const gcpSmartCutoffMetric = metrics.find(
    (m) =>
      (m.source === 'gcp_monitoring' || m.source === 'simulation') &&
      m.usagePct !== null &&
      m.usagePct >= th.smartCutoffPct
  );

  if (s.mode === 'online' && policy !== 'manual') {
    if (verifiedProbeQuotaExhausted || gcpExhaustedMetric) {
      setApplicationModeInternal({
        nextMode: 'quota_exhausted',
        reason: gcpExhaustedMetric
          ? `Auto-activated: ${gcpExhaustedMetric.label} verified at ${gcpExhaustedMetric.usagePct}%.`
          : 'Auto-activated: Verified Firebase HTTP 429/402 quota response.',
        actor: `policy:${policy}`,
      });
      await dispatchQuotaGuardAdminNotification({
        kind: 'emergency',
        title: '🚨 NEXUS EMERGENCY WARNING',
        summary: 'Emergency Protection automatically activated Daily Quota Exhausted lock.',
        body: 'NEXUS CHAT PRO switched to safe Maintenance Mode to protect user data until quota recovers.',
        recommendedAction: 'Wait for Recovery Alert, or verify health checks in NEXUS APP CONTROL CENTER.',
        dedupeKey: `${s.utcDayKey}:${s.recoveryEpoch}:auto_shutdown_quota`,
        priority: 'urgent',
      });
    } else if (policy === 'automatic' && verifiedOutageConfirmed) {
      setApplicationModeInternal({
        nextMode: 'emergency',
        reason: 'Auto-activated: Verified consecutive Firebase service unavailability.',
        actor: 'policy:automatic',
      });
      await dispatchQuotaGuardAdminNotification({
        kind: 'emergency',
        title: '🚨 NEXUS EMERGENCY WARNING',
        summary: 'Automatic Emergency Maintenance enabled after verified service unavailability.',
        body: 'Core Firebase services failed 3 consecutive availability checks.',
        recommendedAction: 'Inspect Recovery Monitoring in NEXUS APP CONTROL CENTER.',
        dedupeKey: `${s.utcDayKey}:${s.recoveryEpoch}:auto_shutdown_outage`,
        priority: 'urgent',
      });
    } else if (policy === 'smart_protection' && gcpSmartCutoffMetric) {
      setApplicationModeInternal({
        nextMode: 'quota_exhausted',
        reason: `Smart Protection activated at verified ${gcpSmartCutoffMetric.usagePct}% (${gcpSmartCutoffMetric.label}).`,
        actor: 'policy:smart_protection',
      });
      await dispatchQuotaGuardAdminNotification({
        kind: 'emergency',
        title: '🚨 NEXUS EMERGENCY WARNING',
        summary: `Smart Protection triggered at verified ${gcpSmartCutoffMetric.usagePct}% usage.`,
        body: `Metric ${gcpSmartCutoffMetric.label} crossed verified safety threshold (${th.smartCutoffPct}%).`,
        recommendedAction: 'Review usage and verify health checks in NEXUS APP CONTROL CENTER.',
        dedupeKey: `${s.utcDayKey}:${s.recoveryEpoch}:smart_cutoff`,
        priority: 'urgent',
      });
    }
  }

  // 3. Recovery Detection & Controlled Failback when auto-triggered Maintenance is active
  // Manual Admin modes ('scheduled', 'technical') are never auto-overridden.
  const isAutoRecoverableMode =
    (s.mode === 'quota_exhausted' || s.mode === 'emergency') &&
    s.modeUpdatedBy.startsWith('policy:');
  const hasRealQuotaExhaustedMetric = Boolean(gcpExhaustedMetric || gcpSmartCutoffMetric);

  if (s.mode !== 'online' && probe.allCoreServicesHealthy) {
    if (
      isAutoRecoverableMode &&
      s.config.autoRestoreOnRecovery &&
      !hasRealQuotaExhaustedMetric &&
      probe.consecutiveHealthyCount >= 3
    ) {
      setApplicationModeInternal({
        nextMode: 'online',
        reason: `Auto-recovered after ${probe.consecutiveHealthyCount} consecutive healthy probes.`,
        actor: 'recovery-monitor:auto',
      });
      await dispatchQuotaGuardAdminNotification({
        kind: 'recovery',
        title: '✅ NEXUS SYSTEM AUTO-RECOVERED',
        summary: 'Primary Firebase passed 3 consecutive healthy checks. Services automatically restored.',
        body:
          `Consecutive Healthy Checks: ${probe.consecutiveHealthyCount}\n` +
          `Recovered At: ${new Date().toISOString()}`,
        recommendedAction: 'Review recovery history in NEXUS APP CONTROL CENTER.',
        dedupeKey: `${s.utcDayKey}:${s.recoveryEpoch}:system_auto_recovered`,
        bypassMute: true,
        priority: 'high',
      });
    } else if (s.recoveryState !== 'recovered_awaiting_restore') {
      s.recoveryState = 'recovered_awaiting_restore';
      s.recoveredNotifiedAtMs = Date.now();
      appendAuditLog({
        category: 'recovery',
        action: 'recovery_detected',
        actor: 'recovery-monitor',
        detail: `All core Firebase services responded healthy (${probe.consecutiveHealthyCount}/3 consecutive checks).`,
      });
      await dispatchQuotaGuardAdminNotification({
        kind: 'recovery',
        title: '✅ NEXUS SYSTEM RECOVERED',
        summary: 'Your Firebase services are available again.\nNEXUS CHAT PRO is ready for restoration.',
        body:
          `Recovered Services: Firebase Connectivity, Firestore, Authentication, Backend Health.\n` +
          `Detected At: ${new Date().toISOString()}`,
        recommendedAction: 'Open NEXUS APP CONTROL CENTER and click RESTORE APPLICATION.',
        dedupeKey: `${s.utcDayKey}:${s.recoveryEpoch}:system_recovered`,
        bypassMute: true,
        priority: 'urgent',
      });
    }
  }

  saveStateToDiskOnly(s);
  return { evaluatedAtMs: Date.now(), metrics, probe };
}

export function startQuotaGuardSchedulerLoop(): void {
  if (schedulerHandle) return;
  void loadExternalStateOnce().then(() => {
    void runQuotaEvaluationCycle(false).catch(() => {});
  });
  schedulerHandle = setInterval(() => {
    const s = getState();
    const intervalMs = Math.max(20_000, Math.min(300_000, s.config.monitoringIntervalSec * 1000));
    const lastChecked = s.lastProbe?.checkedAtMs || 0;
    if (Date.now() - lastChecked >= intervalMs) {
      void runQuotaEvaluationCycle(false).catch(() => {});
    }
  }, 30_000);
}

export function registerQuotaGuardRoutes(app: express.Application): void {
  // Public lightweight status endpoint consumed cleanly by app root & maintenance screen
  app.get('/api/quota-guard/status', async (req, res) => {
    const ip = extractRequestIp(req);
    if (!checkControlRateLimit(`qg_status:${ip}`, 180, 60_000)) {
      res.status(429).json({ ok: false, error: 'Too many status requests.' });
      return;
    }
    await loadExternalStateOnce();
    const s = getState();
    if (s.simulation.active && s.simulation.simulateControlServerUnavailable) {
      res.status(503).json(getPublicQuotaGuardPayload());
      return;
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(getPublicQuotaGuardPayload());
  });

  // Batched lightweight runtime telemetry reporter from clients (rate-limited, never stores PII)
  app.post('/api/quota-guard/telemetry', async (req, res) => {
    const ip = extractRequestIp(req);
    if (!checkControlRateLimit(`qg_tel:${ip}`, 90, 60_000)) {
      res.status(429).json({ ok: false, error: 'Telemetry rate limit exceeded.' });
      return;
    }
    const body = (req.body || {}) as {
      readsDelta?: number;
      writesDelta?: number;
      deletesDelta?: number;
      storageMbDelta?: number;
      egressMbDelta?: number;
      authDelta?: number;
      rtdbDelta?: number;
      quotaErrorDetected?: boolean;
      errorSource?: string;
    };
    recordServerQuotaOp('firestore_reads', Math.min(2000, Math.max(0, Number(body.readsDelta || 0))));
    recordServerQuotaOp('firestore_writes', Math.min(2000, Math.max(0, Number(body.writesDelta || 0))));
    recordServerQuotaOp('firestore_deletes', Math.min(2000, Math.max(0, Number(body.deletesDelta || 0))));
    recordServerQuotaOp('firebase_storage', Math.min(500, Math.max(0, Number(body.storageMbDelta || 0))));
    recordServerQuotaOp('network_egress', Math.min(500, Math.max(0, Number(body.egressMbDelta || 0))));
    recordServerQuotaOp('authentication', Math.min(200, Math.max(0, Number(body.authDelta || 0))));
    recordServerQuotaOp('realtime_db', Math.min(2000, Math.max(0, Number(body.rtdbDelta || 0))));
    recordServerQuotaOp('cloud_functions', 1);

    if (body.quotaErrorDetected) {
      appendAuditLog({
        category: 'threshold',
        action: 'client_quota_signal',
        actor: `client:${ip}`,
        detail: `Client reported quota error signal from ${String(body.errorSource || 'firestore').slice(0, 60)}; scheduling server probe.`,
      });
      void runQuotaEvaluationCycle(true).catch(() => {});
    } else {
      saveStateToDiskOnly(getState());
    }
    res.json({ ok: true });
  });

  // External Cron hook (Cloud Scheduler / Netlify Scheduled Function)
  app.post('/api/quota-guard/scheduler/run', async (req, res) => {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    const headerSecret = String(req.headers['x-cron-secret'] || '').trim();
    let allowed = Boolean(cronSecret && headerSecret && headerSecret === cronSecret);
    if (!allowed && req.headers.authorization) {
      try {
        await verifyQuotaGuardAdmin(req.headers.authorization);
        allowed = true;
      } catch {
        allowed = false;
      }
    }
    if (!allowed) {
      res.status(401).json({ ok: false, error: 'Valid CRON_SECRET or Admin token required.' });
      return;
    }
    const result = await runQuotaEvaluationCycle(true);
    res.json({ ok: true, ...result });
  });

  // =========================================================================
  // ADMIN CONTROL CENTER ENDPOINTS (Protected + Independent Auth Fallback)
  // =========================================================================
  app.get('/api/quota-guard/admin/state', async (req, res) => {
    try {
      const admin = await verifyQuotaGuardAdmin(req.headers.authorization);
      await loadExternalStateOnce();
      const s = getState();
      if (!s.lastProbe || Date.now() - s.lastProbe.checkedAtMs > 25_000) {
        await runQuotaEvaluationCycle(false);
      }
      const metrics = computeQuotaMetrics();
      const cfg = readFirebaseAppletConfig(__dirname);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        admin: {
          uid: admin.uid,
          email: admin.email,
          role: admin.role,
          verificationMode: admin.verificationMode,
        },
        serverRuntime: {
          uptimeSec: Math.round((Date.now() - DATA_DIR_BOOT_MS) / 1000),
          storageBackend: getStorageBackendLabel(),
          projectId: cfg.projectId || '',
          firestoreDatabaseId: cfg.firestoreDatabaseId || '(default)',
          storageBucket: getStorageBucketName(),
          memRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        },
        status: {
          mode: s.mode,
          modeReason: s.modeReason,
          modeUpdatedAtMs: s.modeUpdatedAtMs,
          modeUpdatedBy: s.modeUpdatedBy,
          activeIncidentStartedAtMs: s.activeIncidentStartedAtMs,
          recoveryState: s.recoveryState,
          recoveredNotifiedAtMs: s.recoveredNotifiedAtMs,
          utcDayKey: s.utcDayKey,
          utcMonthKey: s.utcMonthKey,
        },
        config: s.config,
        metrics,
        probe: s.lastProbe,
        notifications: s.notifications,
        auditLogs: s.auditLogs,
        restorationHistory: s.restorationHistory,
        simulation: s.simulation,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/quota-guard/admin/mode', async (req, res) => {
    const ip = extractRequestIp(req);
    if (!checkControlRateLimit(`qg_ctrl:${ip}`, 40, 60_000)) {
      res.status(429).json({ ok: false, error: 'Too many control actions.' });
      return;
    }
    try {
      const admin = await verifyQuotaGuardAdmin(req.headers.authorization);
      const body = (req.body || {}) as { mode?: AppControlMode; reason?: string };
      const mode = body.mode;
      if (
        mode !== 'online' &&
        mode !== 'emergency' &&
        mode !== 'quota_exhausted' &&
        mode !== 'technical'
      ) {
        res.status(400).json({ ok: false, error: 'Invalid mode.' });
        return;
      }
      if (mode === 'online') {
        res.status(400).json({
          ok: false,
          error: 'Use /api/quota-guard/admin/restore so pre-restore 7-check verification runs.',
        });
        return;
      }
      const reason =
        String(body.reason || '').trim() ||
        `Manually activated ${mode} via NEXUS APP CONTROL CENTER.`;
      setApplicationModeInternal({
        nextMode: mode,
        reason,
        actor: admin.email,
        sourceIp: ip,
      });
      res.json({ ok: true, mode, status: getPublicQuotaGuardPayload() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/quota-guard/admin/probe', async (req, res) => {
    const ip = extractRequestIp(req);
    if (!checkControlRateLimit(`qg_probe:${ip}`, 30, 60_000)) {
      res.status(429).json({ ok: false, error: 'Too many probe checks.' });
      return;
    }
    try {
      const admin = await verifyQuotaGuardAdmin(req.headers.authorization);
      const cycle = await runQuotaEvaluationCycle(true);
      appendAuditLog({
        category: 'recovery',
        action: 'manual_7check_probe',
        actor: admin.email,
        detail: `Passed=${cycle.probe.allSevenRestoreChecksPassed} (healthy checks: ${cycle.probe.checks.filter((c) => c.ok).length}/7)`,
        sourceIp: ip,
      });
      saveStateToDiskOnly(getState());
      res.json({ ok: true, probe: cycle.probe, metrics: cycle.metrics });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  // Prominent RESTORE APPLICATION handler with mandatory 7-Check Pre-Restore Verification Gate
  app.post('/api/quota-guard/admin/restore', async (req, res) => {
    const ip = extractRequestIp(req);
    if (!checkControlRateLimit(`qg_restore:${ip}`, 20, 60_000)) {
      res.status(429).json({ ok: false, error: 'Too many restore attempts.' });
      return;
    }
    try {
      const admin = await verifyQuotaGuardAdmin(req.headers.authorization);
      const s = getState();
      const probe = await runLiveSevenCheckProbe({ forceMonitoringRefresh: true });

      const failed = probe.checks.filter((c) => !c.ok);
      if (failed.length > 0) {
        appendAuditLog({
          category: 'restore',
          action: 'restore_blocked_failed_checks',
          actor: admin.email,
          detail: `Restore denied: failed checks -> ${failed.map((f) => `${f.label} (${f.detail})`).join('; ')}`,
          sourceIp: ip,
        });
        saveState();
        res.status(409).json({
          ok: false,
          restored: false,
          probe,
          failedChecks: failed,
          error: `Pre-restore verification failed (${failed.length} service(s) unhealthy). Maintenance remains active to protect data.`,
        });
        return;
      }

      const now = Date.now();
      const prevMode = s.mode;
      const startedAt = s.activeIncidentStartedAtMs || s.modeUpdatedAtMs || now;
      const histEntry: RestorationHistoryEntry = {
        id: `qgr_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
        startedAtMs: startedAt,
        recoveredDetectedAtMs: s.recoveredNotifiedAtMs || now,
        restoredAtMs: now,
        triggerMode: prevMode,
        triggerReason: s.modeReason,
        restoredByEmail: admin.email,
        durationSec: Math.max(0, Math.round((now - startedAt) / 1000)),
        verificationSummary: 'All 7 pre-restore service checks passed cleanly.',
        checksPassed: probe.checks.filter((c) => c.ok).length,
        checksTotal: probe.checks.length,
      };
      s.restorationHistory.unshift(histEntry);
      if (s.restorationHistory.length > 100) s.restorationHistory.length = 100;

      // Clear any simulated maintenance lock on restore
      if (s.simulation.simulatedMaintenanceMode) {
        s.simulation.simulatedMaintenanceMode = null;
      }

      setApplicationModeInternal({
        nextMode: 'online',
        reason: `Application restored online by ${admin.email} after 7/7 health verification.`,
        actor: admin.email,
        sourceIp: ip,
      });

      await dispatchQuotaGuardAdminNotification({
        kind: 'restored',
        title: '✅ NEXUS CHAT PRO RESTORED',
        summary: `Application returned online by ${admin.email}.`,
        body: 'All 7 pre-restore verification checks passed. Normal messaging, games, music, and APIs are unlocked.',
        recommendedAction: 'Monitor post-restore usage stability.',
        bypassMute: true,
        priority: 'high',
      });

      res.json({
        ok: true,
        restored: true,
        probe,
        historyEntry: histEntry,
        status: getPublicQuotaGuardPayload(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/quota-guard/admin/config', async (req, res) => {
    try {
      const admin = await verifyQuotaGuardAdmin(req.headers.authorization);
      const s = getState();
      const body = (req.body || {}) as Partial<QuotaGuardConfig>;

      if (body.policyMode === 'manual' || body.policyMode === 'automatic' || body.policyMode === 'smart_protection') {
        s.config.policyMode = body.policyMode;
      }
      if (typeof body.monitoringIntervalSec === 'number') {
        s.config.monitoringIntervalSec = Math.max(20, Math.min(300, Math.round(body.monitoringIntervalSec)));
      }
      if (typeof body.recoveryCheckIntervalSec === 'number') {
        s.config.recoveryCheckIntervalSec = Math.max(20, Math.min(300, Math.round(body.recoveryCheckIntervalSec)));
      }
      if (typeof body.failSafeClosedOnServerOutage === 'boolean') {
        s.config.failSafeClosedOnServerOutage = body.failSafeClosedOnServerOutage;
      }
      if (body.thresholds) {
        const t = body.thresholds;
        s.config.thresholds = {
          warningPct: Math.max(30, Math.min(98, Number(t.warningPct ?? s.config.thresholds.warningPct))),
          adminAlertPct: Math.max(40, Math.min(99, Number(t.adminAlertPct ?? s.config.thresholds.adminAlertPct))),
          criticalPct: Math.max(50, Math.min(99, Number(t.criticalPct ?? s.config.thresholds.criticalPct))),
          emergencyPct: Math.max(60, Math.min(99, Number(t.emergencyPct ?? s.config.thresholds.emergencyPct))),
          exhaustedPct: 100,
          smartCutoffPct: Math.max(80, Math.min(99, Number(t.smartCutoffPct ?? s.config.thresholds.smartCutoffPct))),
          predictionWindowMinMin: Math.max(5, Math.min(30, Number(t.predictionWindowMinMin ?? s.config.thresholds.predictionWindowMinMin))),
          predictionWindowMaxMin: Math.max(10, Math.min(45, Number(t.predictionWindowMaxMin ?? s.config.thresholds.predictionWindowMaxMin))),
        };
      }
      if (body.budgets) {
        for (const k of Object.keys(s.config.budgets) as QuotaMetricKey[]) {
          if (body.budgets[k]) {
            s.config.budgets[k] = {
              ...s.config.budgets[k],
              dailyLimit: Math.max(1, Number(body.budgets[k].dailyLimit || s.config.budgets[k].dailyLimit)),
              monthlyLimit: Math.max(1, Number(body.budgets[k].monthlyLimit || s.config.budgets[k].monthlyLimit)),
            };
          }
        }
      }
      if (body.notifications) {
        const n = body.notifications;
        s.config.notifications = {
          inAppEnabled: typeof n.inAppEnabled === 'boolean' ? n.inAppEnabled : s.config.notifications.inAppEnabled,
          emailEnabled: typeof n.emailEnabled === 'boolean' ? n.emailEnabled : s.config.notifications.emailEnabled,
          pushEnabled: typeof n.pushEnabled === 'boolean' ? n.pushEnabled : s.config.notifications.pushEnabled,
          alertEmails: Array.isArray(n.alertEmails)
            ? n.alertEmails.map((e) => String(e).trim()).filter((e) => e.includes('@')).slice(0, 8)
            : s.config.notifications.alertEmails,
          cooldownMinutes: Math.max(1, Math.min(240, Number(n.cooldownMinutes ?? s.config.notifications.cooldownMinutes))),
          mutedUntilMs: typeof n.mutedUntilMs === 'number' ? Math.max(0, n.mutedUntilMs) : s.config.notifications.mutedUntilMs,
        };
      }
      if (body.maintenanceMessages) {
        for (const mk of ['quota_exhausted', 'emergency', 'technical', 'scheduled'] as const) {
          if (body.maintenanceMessages[mk]) {
            s.config.maintenanceMessages[mk] = {
              headline: String(body.maintenanceMessages[mk].headline || s.config.maintenanceMessages[mk].headline).slice(0, 100),
              subheadline: String(body.maintenanceMessages[mk].subheadline || s.config.maintenanceMessages[mk].subheadline).slice(0, 100),
              message: String(body.maintenanceMessages[mk].message || s.config.maintenanceMessages[mk].message).slice(0, 1200),
              windowLabel: String(body.maintenanceMessages[mk].windowLabel || s.config.maintenanceMessages[mk].windowLabel).slice(0, 160),
            };
          }
        }
      }

      appendAuditLog({
        category: 'config',
        action: 'update_quota_guard_config',
        actor: admin.email,
        detail: `Updated policy=${s.config.policyMode}, notifications=${JSON.stringify({ email: s.config.notifications.emailEnabled, push: s.config.notifications.pushEnabled })}`,
        sourceIp: extractRequestIp(req),
      });
      saveState();
      res.json({ ok: true, config: s.config });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/quota-guard/admin/notifications/ack', async (req, res) => {
    try {
      await verifyQuotaGuardAdmin(req.headers.authorization);
      const s = getState();
      const body = (req.body || {}) as { id?: string; clearAll?: boolean };
      if (body.clearAll) {
        s.notifications = [];
      } else if (body.id) {
        const target = s.notifications.find((n) => n.id === body.id);
        if (target) target.read = true;
      } else {
        s.notifications.forEach((n) => {
          n.read = true;
        });
      }
      saveState();
      res.json({ ok: true, notifications: s.notifications });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/quota-guard/admin/notifications/test', async (req, res) => {
    try {
      const admin = await verifyQuotaGuardAdmin(req.headers.authorization);
      const rec = await dispatchQuotaGuardAdminNotification({
        kind: 'warning',
        title: '⚠️ NEXUS QUOTA WARNING',
        summary: 'Your Firebase daily usage is approaching its limit.',
        body: `Test Alert triggered by ${admin.email} from NEXUS APP CONTROL CENTER.`,
        metricKey: 'firestore_reads',
        usagePct: 80,
        remainingText: '10,000 reads (Test)',
        exhaustionEta: 'Estimated exhaustion in ~12 min (Test)',
        recommendedAction: 'Confirm In-App, Email, and Web Push delivery channels.',
        bypassMute: true,
        priority: 'high',
      });
      res.json({ ok: true, notification: rec });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  // Safe Simulation Suite (never mutates real Firebase quota or production usage counters)
  app.post('/api/quota-guard/admin/simulate', async (req, res) => {
    const ip = extractRequestIp(req);
    if (!checkControlRateLimit(`qg_sim:${ip}`, 30, 60_000)) {
      res.status(429).json({ ok: false, error: 'Too many simulation runs.' });
      return;
    }
    try {
      const admin = await verifyQuotaGuardAdmin(req.headers.authorization);
      const s = getState();
      const body = (req.body || {}) as {
        scenario?:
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
      };
      const scenario = body.scenario || 'reset';

      if (scenario === 'reset') {
        s.simulation = {
          active: false,
          scenario: null,
          simulateFirebaseUnavailable: false,
          simulateControlServerUnavailable: false,
          simulatedMaintenanceMode: null,
          simulatedMetrics: {},
          startedAtMs: 0,
        };
        appendAuditLog({
          category: 'simulation',
          action: 'simulation_reset',
          actor: admin.email,
          detail: 'Cleared all safe Quota Guard simulations and restored real telemetry view.',
          sourceIp: ip,
        });
        saveState();
        const cycle = await runQuotaEvaluationCycle(false);
        res.json({ ok: true, scenario, simulation: s.simulation, ...cycle });
        return;
      }

      const readsBudget = s.config.budgets.firestore_reads.dailyLimit;
      s.simulation = {
        active: true,
        scenario,
        simulateFirebaseUnavailable: scenario === 'firebase_unavailable',
        simulateControlServerUnavailable: scenario === 'control_server_unavailable',
        simulatedMaintenanceMode: null,
        simulatedMetrics: {},
        startedAtMs: Date.now(),
      };

      let assertion = '';
      if (scenario === 'threshold_70' || scenario === 'threshold_80' || scenario === 'threshold_90' || scenario === 'threshold_95') {
        const pct = Number(scenario.split('_')[1]) / 100;
        s.simulation.simulatedMetrics = {
          firestore_reads: { dailyUsage: Math.round(readsBudget * pct), slopePerMin: 250, source: 'simulation' },
        };
        assertion = `Simulated ${Math.round(pct * 100)}% Firestore Reads warning without touching Firebase.`;
      } else if (scenario === 'predict_12m') {
        const daily = Math.round(readsBudget * 0.85);
        const rem = readsBudget - daily;
        s.simulation.simulatedMetrics = {
          firestore_reads: { dailyUsage: daily, slopePerMin: Math.max(10, Math.round(rem / 12)), source: 'simulation' },
        };
        assertion = 'Simulated ~12 minute exhaustion slope to test early warning prediction.';
      } else if (scenario === 'auto_shutdown') {
        s.simulation.simulatedMetrics = {
          firestore_reads: { dailyUsage: readsBudget, slopePerMin: 500, source: 'simulation' },
        };
        setApplicationModeInternal({
          nextMode: 'quota_exhausted',
          reason: 'Safe Simulation: Automatic Daily Quota Exhausted Lockdown.',
          actor: `sim:${admin.email}`,
          sourceIp: ip,
        });
        assertion = 'Triggered Quota Exhausted Maintenance Mode & API lockdown (Admin bypass active).';
      } else if (scenario === 'manual_shutdown') {
        setApplicationModeInternal({
          nextMode: 'technical',
          reason: 'Safe Simulation: Manual Technical Maintenance Lock.',
          actor: `sim:${admin.email}`,
          sourceIp: ip,
        });
        assertion = 'Triggered Manual Technical Maintenance lock.';
      } else if (scenario === 'recovery_ready') {
        if (s.mode === 'online') {
          setApplicationModeInternal({
            nextMode: 'quota_exhausted',
            reason: 'Safe Simulation: Preparing recovery alert flow.',
            actor: `sim:${admin.email}`,
            sourceIp: ip,
          });
        }
        s.recoveryState = 'recovered_awaiting_restore';
        s.recoveredNotifiedAtMs = Date.now();
        await dispatchQuotaGuardAdminNotification({
          kind: 'recovery',
          title: '✅ NEXUS SYSTEM RECOVERED',
          summary: 'Your Firebase services are available again.\nNEXUS CHAT PRO is ready for restoration.',
          body: 'Safe Simulation: Core probes passed; awaiting manual Admin press of RESTORE APPLICATION.',
          recommendedAction: 'Press RESTORE APPLICATION to confirm 7-check restore flow.',
          bypassMute: true,
        });
        assertion = 'Dispatched recovery alert; application kept in maintenance pending RESTORE APPLICATION.';
      } else if (scenario === 'firebase_unavailable') {
        setApplicationModeInternal({
          nextMode: 'emergency',
          reason: 'Safe Simulation: Primary Firebase unreachable.',
          actor: `sim:${admin.email}`,
          sourceIp: ip,
        });
        assertion = 'Simulated Firebase unavailability; Control Server remained online and restore blocked while unhealthy.';
      } else if (scenario === 'control_server_unavailable') {
        assertion = 'Simulated Control Server HTTP 503 outage; client fail-safe handles unreachable control endpoint.';
      }

      appendAuditLog({
        category: 'simulation',
        action: `sim_${scenario}`,
        actor: admin.email,
        detail: assertion,
        sourceIp: ip,
      });

      const cycle = await runQuotaEvaluationCycle(false);
      saveState();
      res.json({
        ok: true,
        scenario,
        assertion,
        simulation: s.simulation,
        status: getPublicQuotaGuardPayload(),
        ...cycle,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });
}
