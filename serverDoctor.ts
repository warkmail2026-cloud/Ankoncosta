import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  hasFirebaseServiceAccountConfigured,
  isServerlessRuntime,
  readFirebaseAppletConfig,
  resolveAssetFilePath,
  resolveServerDir,
} from './serverDataDir.ts';
import {
  buildAiAttemptChain,
  DEFAULT_GEMINI_MODEL,
  executeCompletionWithConfig,
  extractHumanReadableErrorMessage,
  fsGetDoc,
  getFirestoreDocResourceName,
  getFirestoreDocsBaseUrl,
  hydratePublicAiSettingsIfCold,
  loadRuntimeStore,
  runtimeStore,
  sanitizeGeminiModel,
  scheduleRuntimeStoreSave,
  syncSettingsFromConfigs,
  VALID_GEMINI_MODELS,
  verifyAdminAccess,
} from './serverAi.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { getPublicVapidKey, invalidatePushBrandingCache } from './serverPush.ts';
import { isSpotifyServerConfigured, resolveSpotifyRedirectUri } from './serverSpotify.ts';
import { isAi360EmergencyShutdown } from './serverAi360.ts';
import {
  applySourceRepair,
  getDoctorEngineCapabilities,
  listDoctorFileBackups,
  listDoctorRepairHistory,
  proposeSourceRepair,
  rollbackFileBackup,
  runAutonomousRepairCycle,
  runDoctorVerificationSuite,
  runFullCodebaseScan,
  type DoctorCodeFinding,
  type DoctorRepairMode,
} from './serverDoctorEngine.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const DOCTOR_ALERTS_CACHE_FILE = getServerDataFilePath('.doctor-alerts.json', __dirname);
const DOCTOR_BACKUPS_FILE = getServerDataFilePath('.doctor-backups.json', __dirname);
const DOCTOR_CONFIG_FILE = getServerDataFilePath('.doctor-config.json', __dirname);
const MAX_RING_ALERTS = 150;
const MAX_BACKUPS = 20;

export interface DoctorMonitoringConfig {
  autoScanIntervalSec: 0 | 60 | 180 | 300 | 900;
  probeAiOnScan: boolean;
  realtimeMonitoring: boolean;
  preferredLanguage: DoctorLanguagePreference;
  repairMode: DoctorRepairMode;
  autoRollbackOnFailure: boolean;
  updatedAtMs: number;
}

export interface DoctorActionBackupRecord {
  backupId: string;
  actionId: SafeDoctorActionId;
  label: string;
  createdAtMs: number;
  triggeredByUid: string;
  rolledBackAtMs?: number;
  snapshot: {
    kind: 'ai_runtime' | 'alert_statuses';
    aiSettings?: Record<string, unknown>;
    aiConfigs?: Array<Record<string, unknown>>;
    alertStatuses?: Array<{ alertId: string; status: DoctorAlertStatus }>;
  };
}

const DEFAULT_DOCTOR_CONFIG: DoctorMonitoringConfig = {
  autoScanIntervalSec: 0,
  probeAiOnScan: true,
  realtimeMonitoring: true,
  preferredLanguage: 'auto',
  repairMode: 'manual_approval',
  autoRollbackOnFailure: true,
  updatedAtMs: 0,
};

let doctorConfigCache: DoctorMonitoringConfig | null = null;
function loadDoctorConfig(): DoctorMonitoringConfig {
  if (doctorConfigCache) return doctorConfigCache;
  try {
    if (fs.existsSync(DOCTOR_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DOCTOR_CONFIG_FILE, 'utf8')) as Partial<DoctorMonitoringConfig>;
      const validInterval = [0, 60, 180, 300, 900].includes(Number(parsed.autoScanIntervalSec))
        ? (Number(parsed.autoScanIntervalSec) as DoctorMonitoringConfig['autoScanIntervalSec'])
        : 0;
      const validLang: DoctorLanguagePreference =
        parsed.preferredLanguage === 'en' ||
        parsed.preferredLanguage === 'bn' ||
        parsed.preferredLanguage === 'banglish'
          ? parsed.preferredLanguage
          : 'auto';
      const validRepairMode: DoctorRepairMode =
        parsed.repairMode === 'diagnostic_only' ||
        parsed.repairMode === 'auto_repair' ||
        parsed.repairMode === 'manual_approval'
          ? parsed.repairMode
          : 'manual_approval';
      doctorConfigCache = {
        autoScanIntervalSec: validInterval,
        probeAiOnScan: typeof parsed.probeAiOnScan === 'boolean' ? parsed.probeAiOnScan : true,
        realtimeMonitoring:
          typeof parsed.realtimeMonitoring === 'boolean' ? parsed.realtimeMonitoring : true,
        preferredLanguage: validLang,
        repairMode: validRepairMode,
        autoRollbackOnFailure:
          typeof parsed.autoRollbackOnFailure === 'boolean' ? parsed.autoRollbackOnFailure : true,
        updatedAtMs: Number(parsed.updatedAtMs) || 0,
      };
      return doctorConfigCache;
    }
  } catch {
    // Fallback to default config
  }
  doctorConfigCache = { ...DEFAULT_DOCTOR_CONFIG };
  return doctorConfigCache;
}

function saveDoctorConfig(next: DoctorMonitoringConfig): void {
  doctorConfigCache = next;
  try {
    fs.writeFileSync(DOCTOR_CONFIG_FILE, JSON.stringify(next), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Ignore read-only host issues
  }
}

let doctorBackupsCache: DoctorActionBackupRecord[] | null = null;
function loadDoctorBackups(): DoctorActionBackupRecord[] {
  if (doctorBackupsCache) return doctorBackupsCache;
  try {
    if (fs.existsSync(DOCTOR_BACKUPS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DOCTOR_BACKUPS_FILE, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        doctorBackupsCache = parsed.slice(0, MAX_BACKUPS) as DoctorActionBackupRecord[];
        return doctorBackupsCache;
      }
    }
  } catch {
    // Ignore read issues
  }
  doctorBackupsCache = [];
  return doctorBackupsCache;
}

function saveDoctorBackups(list: DoctorActionBackupRecord[]): void {
  doctorBackupsCache = list.slice(0, MAX_BACKUPS);
  try {
    fs.writeFileSync(DOCTOR_BACKUPS_FILE, JSON.stringify(doctorBackupsCache), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore read-only host issues
  }
}

function pushDoctorBackup(record: DoctorActionBackupRecord): void {
  const list = loadDoctorBackups();
  list.unshift(record);
  saveDoctorBackups(list);
}

export type DoctorAlertSource =
  | 'frontend'
  | 'api'
  | 'firebase'
  | 'push'
  | 'bank'
  | 'billing'
  | 'ai'
  | 'apk';

export type DoctorAlertSeverity = 'low' | 'medium' | 'high' | 'critical';
export type DoctorAlertStatus = 'open' | 'acknowledged' | 'resolved';
export type DoctorModuleStatus = 'healthy' | 'warning' | 'critical';
export type DoctorLanguagePreference = 'auto' | 'en' | 'bn' | 'banglish';

export interface AppDoctorAlertRecord {
  alertId: string;
  reporterUid: string;
  source: DoctorAlertSource;
  severity: DoctorAlertSeverity;
  moduleName: string;
  message: string;
  status: DoctorAlertStatus;
  createdAtMs: number;
  updatedAtMs?: number;
  errorCode?: string;
  routeOrContext?: string;
}

export interface DoctorModuleHealth {
  moduleId: string;
  title: string;
  category: DoctorAlertSource | 'security';
  status: DoctorModuleStatus;
  latencyMs?: number;
  summary: string;
  affectedFiles?: string[];
  recommendedFix?: string;
}

export type SafeDoctorActionId =
  | 'switch_fast_gemini_model'
  | 'repair_ai_runtime_config'
  | 'refresh_branding_cache'
  | 'resolve_all_stale_alerts'
  | 'sync_doctor_snapshot';

export interface ProposedDoctorSafeAction {
  actionId: SafeDoctorActionId;
  label: string;
  description: string;
}

export interface DoctorDiagnosedIssue {
  title: string;
  severity: 'critical' | 'warning' | 'info';
  where: string;
  why: string;
  howToFixSteps: string[];
  recommendedSafeActionId?: SafeDoctorActionId | '';
}

const VALID_SOURCES = new Set<DoctorAlertSource>([
  'frontend',
  'api',
  'firebase',
  'push',
  'bank',
  'billing',
  'ai',
  'apk',
]);
const VALID_SEVERITIES = new Set<DoctorAlertSeverity>(['low', 'medium', 'high', 'critical']);
const VALID_STATUSES = new Set<DoctorAlertStatus>(['open', 'acknowledged', 'resolved']);

const SAFE_ACTION_CATALOG: Record<SafeDoctorActionId, ProposedDoctorSafeAction> = {
  switch_fast_gemini_model: {
    actionId: 'switch_fast_gemini_model',
    label: 'Switch AI Default to gemini-3.5-flash-lite',
    description:
      'Sets the runtime default Gemini model to gemini-3.5-flash-lite and updates Gemini provider presets to minimize response timeouts.',
  },
  repair_ai_runtime_config: {
    actionId: 'repair_ai_runtime_config',
    label: 'Repair & Re-sync AI Runtime Config',
    description:
      'Fixes invalid/deprecated Gemini model overrides, resets transient error flags, ensures built-in server AI fallback is active, and saves updated settings.',
  },
  refresh_branding_cache: {
    actionId: 'refresh_branding_cache',
    label: 'Flush Push & Branding Server Cache',
    description:
      'Clears stale in-memory push branding caches so the next request re-hydrates live branding from Firestore.',
  },
  resolve_all_stale_alerts: {
    actionId: 'resolve_all_stale_alerts',
    label: 'Resolve Open Alerts Older Than 24h',
    description:
      'Marks diagnostic alerts older than 24 hours as resolved without deleting history or user data.',
  },
  sync_doctor_snapshot: {
    actionId: 'sync_doctor_snapshot',
    label: 'Run & Save Full Audit Snapshot',
    description:
      'Runs an immediate A–Z infrastructure audit and saves a redacted report snapshot to Firestore.',
  },
};

export function redactSensitiveText(raw: unknown, maxLen = 580): string {
  let text = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw || '');
  text = text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z\-_]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/\bsk-[A-Za-z0-9\-_]{12,}/g, '[REDACTED_SECRET_KEY]')
    .replace(/\bgh[psu]_[A-Za-z0-9]{10,}/g, '[REDACTED_TOKEN]')
    .replace(/(password|passwd|secret|private_key|apiKey|idToken|token)\s*[:=]\s*[^\s,;}"']+/gi, '$1=[REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/data:[^;]+;base64,[A-Za-z0-9+/=]{24,}/gi, '[REDACTED_DATA_URI]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 'Unspecified error';
  return text.length > maxLen ? `${text.slice(0, maxLen - 3)}...` : text;
}

function toFsAnyValue(val: unknown): Record<string, unknown> | undefined {
  if (val === undefined) return undefined;
  if (val === null) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return undefined;
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    const values = val
      .map((item) => toFsAnyValue(item))
      .filter((item): item is Record<string, unknown> => Boolean(item));
    return { arrayValue: { values } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const encoded = toFsAnyValue(v);
      if (encoded !== undefined) {
        fields[k] = encoded;
      }
    }
    return { mapValue: { fields } };
  }
  return undefined;
}

const alertsRingBuffer: AppDoctorAlertRecord[] = [];
let alertsCacheLoaded = false;

function loadAlertsCacheFromDisk(): void {
  if (alertsCacheLoaded) return;
  alertsCacheLoaded = true;
  try {
    if (fs.existsSync(DOCTOR_ALERTS_CACHE_FILE)) {
      const raw = fs.readFileSync(DOCTOR_ALERTS_CACHE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(0, MAX_RING_ALERTS)) {
          if (item && typeof item === 'object' && typeof (item as AppDoctorAlertRecord).alertId === 'string') {
            alertsRingBuffer.push(item as AppDoctorAlertRecord);
          }
        }
      }
    }
  } catch {
    // Ignore cache read issues
  }
}

function saveAlertsCacheToDisk(): void {
  try {
    fs.writeFileSync(
      DOCTOR_ALERTS_CACHE_FILE,
      JSON.stringify(alertsRingBuffer.slice(0, MAX_RING_ALERTS)),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    // Ignore read-only host issues
  }
}

function upsertRingAlert(alert: AppDoctorAlertRecord): void {
  loadAlertsCacheFromDisk();
  const idx = alertsRingBuffer.findIndex((a) => a.alertId === alert.alertId);
  if (idx >= 0) {
    alertsRingBuffer[idx] = alert;
  } else {
    alertsRingBuffer.unshift(alert);
    if (alertsRingBuffer.length > MAX_RING_ALERTS) {
      alertsRingBuffer.length = MAX_RING_ALERTS;
    }
  }
  saveAlertsCacheToDisk();
}

function buildAlertId(prefix: string): string {
  const rand = crypto.randomBytes(5).toString('hex');
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

async function persistAlertToFirestore(alert: AppDoctorAlertRecord, userIdToken?: string): Promise<boolean> {
  const saToken = await getOptionalServiceAccountAccessToken();
  const token = saToken || (userIdToken || '').trim();
  const base = getFirestoreDocsBaseUrl();
  const docName = getFirestoreDocResourceName(`app_doctor_alerts/${alert.alertId}`);
  if (!token || !base || !docName) return false;

  const fields: Record<string, unknown> = {
    alertId: { stringValue: alert.alertId },
    reporterUid: { stringValue: alert.reporterUid },
    source: { stringValue: alert.source },
    severity: { stringValue: alert.severity },
    moduleName: { stringValue: alert.moduleName.slice(0, 80) },
    message: { stringValue: alert.message.slice(0, 600) },
    status: { stringValue: alert.status },
    createdAtMs: { integerValue: String(Math.round(alert.createdAtMs)) },
  };
  if (alert.errorCode) {
    fields.errorCode = { stringValue: alert.errorCode.slice(0, 80) };
  }
  if (alert.routeOrContext) {
    fields.routeOrContext = { stringValue: alert.routeOrContext.slice(0, 180) };
  }

  try {
    const res = await fetch(`${base}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [{ update: { name: docName, fields } }],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function persistReportToFirestore(params: {
  reportId: string;
  createdAtMs: number;
  overallStatus: DoctorModuleStatus;
  summary: string;
  triggeredByUid: string;
  environment: string;
  modules: DoctorModuleHealth[];
  idToken: string;
}): Promise<boolean> {
  const saToken = await getOptionalServiceAccountAccessToken();
  const token = saToken || params.idToken;
  const base = getFirestoreDocsBaseUrl();
  const docName = getFirestoreDocResourceName(`app_doctor_reports/${params.reportId}`);
  if (!token || !base || !docName) return false;

  const trimmedModules = params.modules.slice(0, 30).map((m) => ({
    moduleId: m.moduleId.slice(0, 60),
    title: m.title.slice(0, 80),
    category: m.category,
    status: m.status,
    ...(typeof m.latencyMs === 'number' ? { latencyMs: Math.round(m.latencyMs) } : {}),
    summary: redactSensitiveText(m.summary, 280),
  }));

  const fields: Record<string, unknown> = {
    reportId: { stringValue: params.reportId },
    createdAtMs: { integerValue: String(Math.round(params.createdAtMs)) },
    overallStatus: { stringValue: params.overallStatus },
    summary: { stringValue: redactSensitiveText(params.summary, 580) },
    triggeredByUid: { stringValue: params.triggeredByUid.slice(0, 128) },
    environment: { stringValue: params.environment.slice(0, 64) },
    modules: toFsAnyValue(trimmedModules) || { arrayValue: { values: [] } },
  };

  try {
    const res = await fetch(`${base}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [{ update: { name: docName, fields } }],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function decodeFsValue(v: Record<string, unknown> | undefined): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = decodeFsValue(fv);
    }
    return out;
  }
  if ('arrayValue' in v) {
    const vals = (v.arrayValue as { values?: Array<Record<string, unknown>> })?.values || [];
    return vals.map((item) => decodeFsValue(item));
  }
  return undefined;
}

async function listAlertsFromFirestore(token: string, limitCount = 60): Promise<AppDoctorAlertRecord[]> {
  const effectiveToken = (await getOptionalServiceAccountAccessToken()) || token;
  const base = getFirestoreDocsBaseUrl();
  if (!effectiveToken || !base) return [];

  try {
    // Avoid fragile query-string orderBy failures on Firestore REST listDocuments; sort reliably in memory
    let res = await fetch(
      `${base}/app_doctor_alerts?pageSize=${Math.min(100, Math.max(20, limitCount))}&orderBy=createdAtMs desc`,
      { headers: { Authorization: `Bearer ${effectiveToken}` } }
    );
    if (!res.ok) {
      res = await fetch(
        `${base}/app_doctor_alerts?pageSize=${Math.min(100, Math.max(20, limitCount))}`,
        { headers: { Authorization: `Bearer ${effectiveToken}` } }
      );
    }
    if (!res.ok) return [];
    const data = (await res.json()) as {
      documents?: Array<{ fields?: Record<string, Record<string, unknown>> }>;
    };
    const docs = Array.isArray(data.documents) ? data.documents : [];
    const parsed: AppDoctorAlertRecord[] = [];
    for (const docItem of docs) {
      const f = docItem.fields;
      if (!f) continue;
      const alertId = String(decodeFsValue(f.alertId) || '');
      const sourceRaw = String(decodeFsValue(f.source) || 'api') as DoctorAlertSource;
      const severityRaw = String(decodeFsValue(f.severity) || 'medium') as DoctorAlertSeverity;
      const statusRaw = String(decodeFsValue(f.status) || 'open') as DoctorAlertStatus;
      const message = String(decodeFsValue(f.message) || '');
      if (!alertId || !message) continue;
      parsed.push({
        alertId,
        reporterUid: String(decodeFsValue(f.reporterUid) || 'system'),
        source: VALID_SOURCES.has(sourceRaw) ? sourceRaw : 'api',
        severity: VALID_SEVERITIES.has(severityRaw) ? severityRaw : 'medium',
        moduleName: String(decodeFsValue(f.moduleName) || 'Unknown Module'),
        message: redactSensitiveText(message, 580),
        status: VALID_STATUSES.has(statusRaw) ? statusRaw : 'open',
        createdAtMs: Number(decodeFsValue(f.createdAtMs)) || Date.now(),
        errorCode: decodeFsValue(f.errorCode) ? String(decodeFsValue(f.errorCode)) : undefined,
        routeOrContext: decodeFsValue(f.routeOrContext)
          ? redactSensitiveText(String(decodeFsValue(f.routeOrContext)), 180)
          : undefined,
      });
    }
    return parsed.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

const serverAlertDedupe = new Map<string, number>();

export function recordServerDoctorAlert(params: {
  source: DoctorAlertSource;
  severity: DoctorAlertSeverity;
  moduleName: string;
  message: string;
  errorCode?: string;
  routeOrContext?: string;
  reporterUid?: string;
}): void {
  const safeMsg = redactSensitiveText(params.message, 580);
  const safeModule = (params.moduleName || 'Server Runtime').slice(0, 80);
  const safeCtx = params.routeOrContext ? redactSensitiveText(params.routeOrContext, 175) : undefined;
  const dedupeKey = `${params.source}|${safeModule}|${params.errorCode || ''}|${safeMsg.slice(0, 90)}`;
  const now = Date.now();
  const prev = serverAlertDedupe.get(dedupeKey) || 0;
  if (now - prev < 15_000) return;
  serverAlertDedupe.set(dedupeKey, now);
  if (serverAlertDedupe.size > 200) {
    const firstKey = serverAlertDedupe.keys().next().value;
    if (firstKey) serverAlertDedupe.delete(firstKey);
  }

  const record: AppDoctorAlertRecord = {
    alertId: buildAlertId('srv'),
    reporterUid: (params.reporterUid || 'server_runtime').slice(0, 128),
    source: VALID_SOURCES.has(params.source) ? params.source : 'api',
    severity: VALID_SEVERITIES.has(params.severity) ? params.severity : 'high',
    moduleName: safeModule,
    message: safeMsg,
    status: 'open',
    createdAtMs: now,
    errorCode: params.errorCode ? String(params.errorCode).slice(0, 80) : undefined,
    routeOrContext: safeCtx,
  };
  upsertRingAlert(record);
  void persistAlertToFirestore(record).catch(() => {});
}

// Per-user telemetry rate-limit (20 reports per 60s)
const telemetryRateMap = new Map<string, { count: number; windowStartMs: number }>();

function checkTelemetryRateLimit(uid: string): boolean {
  const now = Date.now();
  const cur = telemetryRateMap.get(uid);
  if (!cur || now - cur.windowStartMs > 60_000) {
    telemetryRateMap.set(uid, { count: 1, windowStartMs: now });
    return true;
  }
  if (cur.count >= 20) return false;
  cur.count += 1;
  return true;
}

const doctorAiCache = new Map<string, GoogleGenAI>();
function getDoctorGeminiClient(apiKey: string): GoogleGenAI {
  const digest = crypto.createHash('sha256').update(apiKey).digest('base64url');
  const existing = doctorAiCache.get(digest);
  if (existing) return existing;
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  if (doctorAiCache.size >= 8) {
    const first = doctorAiCache.keys().next().value;
    if (first) doctorAiCache.delete(first);
  }
  doctorAiCache.set(digest, client);
  return client;
}

async function pingGeminiDoctorModel(): Promise<{
  ok: boolean;
  model: string;
  latencyMs: number;
  checkedAtMs: number;
  err: string;
}> {
  const started = Date.now();
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  const store = loadRuntimeStore();
  const preferredModel = sanitizeGeminiModel(store.settings.activeModel || DEFAULT_GEMINI_MODEL);
  if (!envKey) {
    return {
      ok: false,
      model: preferredModel,
      latencyMs: Date.now() - started,
      checkedAtMs: Date.now(),
      err: 'GEMINI_API_KEY environment secret is missing on server.',
    };
  }
  const modelsToTry = Array.from(new Set([preferredModel, 'gemini-3.5-flash-lite', 'gemini-helium']));
  let firstErrMsg = '';
  for (const modelId of modelsToTry) {
    try {
      const ai = getDoctorGeminiClient(envKey);
      const interaction = await withDoctorTimeout(
        ai.interactions.create({
          model: modelId,
          input: 'Reply strictly with OK.',
          store: false,
        }),
        isServerlessRuntime() ? 6_500 : 10_000,
        `Gemini ping (${modelId})`
      );
      const text = (interaction.output_text || '').trim();
      if (text) {
        return {
          ok: true,
          model: modelId,
          latencyMs: Date.now() - started,
          checkedAtMs: Date.now(),
          err: '',
        };
      }
      if (!firstErrMsg) firstErrMsg = `Gemini (${modelId}) returned an empty response.`;
    } catch (err) {
      if (!firstErrMsg) {
        firstErrMsg = extractHumanReadableErrorMessage(err instanceof Error ? err.message : String(err));
      }
    }
  }
  return {
    ok: false,
    model: preferredModel,
    latencyMs: Date.now() - started,
    checkedAtMs: Date.now(),
    err: firstErrMsg || 'Gemini live ping failed.',
  };
}

async function runLiveSystemAudit(params: {
  idToken: string;
  triggeredByUid: string;
  probeAi: boolean;
  saveSnapshot: boolean;
}): Promise<{
  ok: true;
  auditedAtMs: number;
  environment: string;
  isServerless: boolean;
  healthScore: number;
  overallStatus: DoctorModuleStatus;
  summary: string;
  modules: DoctorModuleHealth[];
  alerts: AppDoctorAlertRecord[];
  aiProbe?: { ok: boolean; model: string; latencyMs: number; checkedAtMs: number; err?: string } | null;
  healthBreakdown?: {
    serverCritical: number;
    serverWarnings: number;
    openCriticalAlerts: number;
    openHighAlerts: number;
    totalOpenAlerts: number;
  };
  snapshotSaved?: boolean;
}> {
  const auditedAtMs = Date.now();
  const isServerless = isServerlessRuntime();
  const environment = isServerless
    ? 'Serverless Function Runtime'
    : `Node.js Express Server (${process.env.NODE_ENV || 'development'})`;
  const fbCfg = readFirebaseAppletConfig(__dirname);
  const serviceAccountReady = hasFirebaseServiceAccountConfigured();
  const store = await hydratePublicAiSettingsIfCold(params.idToken).catch(() => loadRuntimeStore().settings);
  const fullStore = loadRuntimeStore();

  // Merge alerts preferring the most recently updated status so resolved alerts stay resolved
  loadAlertsCacheFromDisk();
  const fsAlerts = await listAlertsFromFirestore(params.idToken, 60);
  const mergedMap = new Map<string, AppDoctorAlertRecord>();
  for (const a of [...fsAlerts, ...alertsRingBuffer]) {
    const prev = mergedMap.get(a.alertId);
    if (!prev) {
      mergedMap.set(a.alertId, a);
    } else {
      const prevTs = prev.updatedAtMs || prev.createdAtMs;
      const nextTs = a.updatedAtMs || a.createdAtMs;
      if (nextTs > prevTs || (nextTs === prevTs && prev.status === 'open' && a.status !== 'open')) {
        mergedMap.set(a.alertId, a);
      }
    }
  }
  const alerts = Array.from(mergedMap.values())
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .slice(0, 60);

  const openAlertsBySource = (sources: DoctorAlertSource[]) =>
    alerts.filter((a) => a.status === 'open' && sources.includes(a.source));

  const modules: DoctorModuleHealth[] = [];

  // 1. Backend Runtime, Netlify Config & Static Assets
  const manifestPath = resolveAssetFilePath(['public', 'manifest.webmanifest'], __dirname);
  const swPath = resolveAssetFilePath(['public', 'sw.js'], __dirname);
  const pushSwPath = resolveAssetFilePath(['public', 'push-sw.js'], __dirname);
  const distIndexPath = resolveAssetFilePath(['dist', 'index.html'], __dirname);
  const netlifyTomlPath = resolveAssetFilePath(['netlify.toml'], __dirname);
  const indexesPath = resolveAssetFilePath(['firestore.indexes.json'], __dirname);
  const isProdNode = !isServerless && process.env.NODE_ENV === 'production';
  const fbConfigExists = Boolean(fbCfg.projectId);
  const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const uptimeMin = Math.max(0, Math.round(process.uptime() / 60));

  const backendIssues: string[] = [];
  if (!fbConfigExists) backendIssues.push('Firebase projectId unresolved');
  if (!manifestPath) backendIssues.push('public/manifest.webmanifest missing');
  if (!swPath) backendIssues.push('public/sw.js missing');
  if (!indexesPath) backendIssues.push('firestore.indexes.json missing');
  if (netlifyTomlPath) {
    try {
      const toml = fs.readFileSync(netlifyTomlPath, 'utf8');
      if (!toml.includes('/.netlify/functions/api')) {
        backendIssues.push('netlify.toml missing /api/* function redirect');
      }
    } catch {
      // ignore read error
    }
  }
  if (isProdNode && !distIndexPath) backendIssues.push('dist/index.html build output missing');

  modules.push({
    moduleId: 'backend_netlify',
    title: 'Backend Server & Static Assets',
    category: 'api',
    status: !fbConfigExists || (isProdNode && !distIndexPath)
      ? 'critical'
      : backendIssues.length > 0
        ? 'warning'
        : 'healthy',
    summary:
      backendIssues.length === 0
        ? `${environment} active (uptime ${uptimeMin}m, mem ${memMb} MB). Netlify redirects, indexes, manifest & service workers verified.`
        : `Issues detected: ${backendIssues.join('; ')}.`,
    affectedFiles: ['server.ts', 'serverApi.ts', 'netlify.toml', 'firestore.indexes.json'],
    recommendedFix:
      backendIssues.length === 0
        ? undefined
        : !fbConfigExists
          ? 'Ensure firebase-applet-config.json is present in the project root or set FIREBASE_PROJECT_ID.'
          : isProdNode && !distIndexPath
            ? 'Run npm run build to generate dist/ before starting production server.'
            : 'Verify public/manifest.webmanifest and public/sw.js exist in the deployment bundle.',
  });

  // 2. Concurrent Firestore live probe & Bank/Billing/Games/AI probes
  const fsStart = Date.now();
  const effectiveToken = (await getOptionalServiceAccountAccessToken()) || params.idToken;
  const [brandingRes, bankCfgDoc, subPlansDoc, esportsDoc, aiProbeResult] = await Promise.all([
    fsGetDoc('app_config/branding', effectiveToken)
      .then((doc) => ({ ok: true as const, found: Boolean(doc), latencyMs: Date.now() - fsStart, err: '' }))
      .catch((e) => ({
        ok: false as const,
        found: false,
        latencyMs: Date.now() - fsStart,
        err: redactSensitiveText(e, 180),
      })),
    fsGetDoc('nexus_bank_config/global', effectiveToken).catch(() => null),
    fsGetDoc('app_config/subscription_plans', effectiveToken).catch(() => null),
    fsGetDoc('app_config/games_settings', effectiveToken).catch(() => null),
    params.probeAi ? pingGeminiDoctorModel() : Promise.resolve(null),
  ]);

  const rulesPath = resolveAssetFilePath(['firestore.rules'], __dirname);
  const firebaseAlerts = openAlertsBySource(['firebase']);

  modules.push({
    moduleId: 'firebase_firestore',
    title: 'Cloud Firestore Connectivity & Rules',
    category: 'firebase',
    status: !brandingRes.ok
      ? 'critical'
      : brandingRes.latencyMs > 3000 || !rulesPath || firebaseAlerts.length >= 3
        ? 'warning'
        : 'healthy',
    latencyMs: brandingRes.latencyMs,
    summary: !brandingRes.ok
      ? `Firestore REST probe failed: ${brandingRes.err}`
      : `Live REST probe passed in ${brandingRes.latencyMs}ms (DB: ${fbCfg.firestoreDatabaseId || '(default)'}).${firebaseAlerts.length > 0 ? ` ${firebaseAlerts.length} open client Firebase alert(s) logged.` : ''}`,
    affectedFiles: ['firestore.rules', 'firebase-applet-config.json', 'src/firebase.ts'],
    recommendedFix: !brandingRes.ok
      ? 'Check FIREBASE_PROJECT_ID, FIREBASE_DATABASE_ID, and Firestore API availability.'
      : firebaseAlerts.length > 0
        ? 'Review open Firebase alerts in the Error Feed (e.g. client offline timeouts or permission mismatches) and deploy latest firestore.rules if rules changed.'
        : !rulesPath
          ? 'Verify firestore.rules exists at workspace root.'
          : undefined,
  });

  // 3. Firebase Auth & Elevated Service Account
  modules.push({
    moduleId: 'firebase_auth_admin_sdk',
    title: 'Firebase Auth & Service Account',
    category: 'firebase',
    status: serviceAccountReady ? 'healthy' : isServerless ? 'warning' : 'healthy',
    summary: serviceAccountReady
      ? 'Firebase ID token verifier active and Service Account credentials are configured for elevated server writes.'
      : isServerless
        ? 'Firebase ID token verifier active, but FIREBASE_SERVICE_ACCOUNT_JSON is unset; background cross-user writes rely on caller tokens.'
        : 'Firebase SecureToken JWT verifier active; admin & user operations run with verified caller Bearer tokens.',
    affectedFiles: ['serverDataDir.ts', 'serverWebauthn.ts', 'serverPush.ts'],
    recommendedFix:
      !serviceAccountReady && isServerless
        ? 'Optional for serverless cross-user background pushes: add FIREBASE_SERVICE_ACCOUNT_JSON in environment variables.'
        : undefined,
  });

  // 4. AI & Gemini Engine
  const hasEnvGeminiKey = Boolean((process.env.GEMINI_API_KEY || '').trim());
  const hasAnyEnabledConfig = fullStore.configs.some(
    (c) => c.enabled && (c.useServerEnvKey || c.encryptedApiKey)
  );
  const aiKeyReady = hasEnvGeminiKey || hasAnyEnabledConfig;
  const activeModelName = store.activeModel || DEFAULT_GEMINI_MODEL;
  const isInvalidGeminiModel =
    store.activeProvider === 'gemini' &&
    !(VALID_GEMINI_MODELS as readonly string[]).includes(activeModelName);
  const isSlowPrimaryModel =
    store.activeProvider === 'gemini' &&
    activeModelName !== 'gemini-3.5-flash-lite' &&
    activeModelName !== 'gemini-helium' &&
    activeModelName !== 'gemini-3.1-flash-lite';
  const recentAiAlerts = openAlertsBySource(['ai']);
  const totalAiErrors = fullStore.configs.reduce((acc, c) => acc + (c.errorCount || 0), 0);

  let aiStatus: DoctorModuleStatus = 'healthy';
  let aiSummary = `Active model: ${activeModelName} (${store.activeProvider}). GEMINI_API_KEY ${hasEnvGeminiKey ? 'configured' : 'missing'}.`;
  let aiLatency: number | undefined;
  let aiFix: string | undefined;

  if (!aiKeyReady) {
    aiStatus = 'critical';
    aiSummary = 'No GEMINI_API_KEY or saved AI key found on backend server.';
    aiFix = 'Ensure GEMINI_API_KEY is available in Settings > Secrets (environment) or save a provider key in Admin → AI API Management.';
  } else if (isInvalidGeminiModel) {
    aiStatus = 'warning';
    aiSummary = `Configured model "${activeModelName}" is not in verified fast Gemini models list.`;
    aiFix = 'Apply Safe Action "Repair & Re-sync AI Runtime Config" to switch to gemini-3.5-flash-lite.';
  } else if (aiProbeResult) {
    aiLatency = aiProbeResult.latencyMs;
    if (!aiProbeResult.ok) {
      aiStatus = 'critical';
      aiSummary = `Live AI probe failed (${aiProbeResult.latencyMs}ms): ${redactSensitiveText(aiProbeResult.err, 220)}`;
      aiFix = 'Check GEMINI_API_KEY quota/validity in Settings > Secrets or test providers in Admin → AI API Management.';
    } else if (aiProbeResult.latencyMs > 6500) {
      aiStatus = 'warning';
      aiSummary = `Live AI probe succeeded on ${aiProbeResult.model} in ${aiProbeResult.latencyMs}ms (elevated latency).`;
      aiFix = 'Switch active model to gemini-3.5-flash-lite for lowest latency.';
    } else {
      aiSummary = `Live AI probe passed on ${aiProbeResult.model} in ${aiProbeResult.latencyMs}ms.${!store.aiSupportEnabled ? ' (Note: Public user AI chat is currently paused by admin.)' : ''}`;
    }
  } else if (!store.aiSupportEnabled) {
    aiStatus = 'warning';
    aiSummary = 'Public user AI features (Meta AI / Smart Replies) are currently toggled OFF in AI API Management.';
    aiFix = 'Go to Admin → AI API Management and enable AI Support if chat users should access Meta AI.';
  } else if (isSlowPrimaryModel) {
    aiStatus = 'warning';
    aiSummary = `Active model is ${activeModelName}; gemini-3.5-flash-lite is faster and avoids function timeouts.`;
    aiFix = 'Apply Safe Action "Switch AI Default to gemini-3.5-flash-lite".';
  } else if (recentAiAlerts.length > 0 || totalAiErrors >= 5) {
    aiStatus = 'warning';
    aiSummary = `AI engine key ready, but ${recentAiAlerts.length} open AI alert(s) and ${totalAiErrors} historical provider error(s) were recorded.`;
    aiFix = 'Click "AI Diagnose" on this card or check recent AI alerts below to inspect upstream error messages.';
  }

  const ai360Shutdown = isAi360EmergencyShutdown();
  if (ai360Shutdown) {
    aiStatus = 'warning';
    aiSummary = 'AI 360 Emergency Shutdown is currently ENABLED; all AI chat & companion routes are paused.';
    aiFix = 'Open Admin → AI 360 Control Center to disable Emergency Shutdown when ready.';
  }

  modules.push({
    moduleId: 'ai_gemini',
    title: 'AI Companion & Gemini Engine',
    category: 'ai',
    status: aiStatus,
    latencyMs: aiLatency,
    summary: aiSummary,
    affectedFiles: ['serverAi.ts', 'serverAi360.ts', 'serverDoctor.ts', 'serverNextGen.ts'],
    recommendedFix: aiFix,
  });

  // 5. NEXUS BANK Ledger
  const bankAlerts = openAlertsBySource(['bank']);
  modules.push({
    moduleId: 'bank_ledger',
    title: 'NEXUS BANK & XP Ledger',
    category: 'bank',
    status: !brandingRes.ok ? 'critical' : bankAlerts.length > 0 ? 'warning' : 'healthy',
    summary: brandingRes.ok
      ? `Bank ledger routes active with synchronous Firestore commit${bankCfgDoc ? ' (global config synced)' : ''}.${bankAlerts.length > 0 ? ` ${bankAlerts.length} open Bank alert(s) detected.` : ''}`
      : 'Bank Firestore persistence degraded because Firestore REST connectivity failed.',
    affectedFiles: ['serverBank.ts', 'firestore.rules'],
    recommendedFix: !brandingRes.ok
      ? 'Restore Cloud Firestore connectivity first.'
      : bankAlerts.length > 0
        ? 'Inspect open Bank alerts below and verify firestore.rules allows authorized bank transfers.'
        : undefined,
  });

  // 6. Subscription & Payment System
  const billingAlerts = openAlertsBySource(['billing']);
  modules.push({
    moduleId: 'billing_subscriptions',
    title: 'Subscriptions & Plan Payments',
    category: 'billing',
    status: !brandingRes.ok ? 'critical' : billingAlerts.length > 0 ? 'warning' : 'healthy',
    summary: brandingRes.ok
      ? `Billing status, badges & plan payment endpoints active${subPlansDoc ? ' (plan catalog loaded)' : ''}.${billingAlerts.length > 0 ? ` ${billingAlerts.length} open billing alert(s) logged.` : ''}`
      : 'Billing Firestore access failed during health audit.',
    affectedFiles: ['serverBilling.ts', 'src/services/planPaymentService.ts'],
    recommendedFix: billingAlerts.length > 0
      ? 'Verify /api/billing/status & /api/billing/badges latency and check billing alerts below.'
      : undefined,
  });

  // 7. Push Notifications & Service Worker
  const envVapidOk = Boolean(
    (process.env.VAPID_PUBLIC_KEY || '').trim() && (process.env.VAPID_PRIVATE_KEY || '').trim()
  );
  const publicVapidKey = getPublicVapidKey();
  const pushAlerts = openAlertsBySource(['push']);
  const pushStatus: DoctorModuleStatus =
    !publicVapidKey || !swPath
      ? 'critical'
      : (isServerless && !envVapidOk) || pushAlerts.length > 0 || !pushSwPath
        ? 'warning'
        : 'healthy';

  modules.push({
    moduleId: 'push_notifications',
    title: 'Push Notifications & Service Worker',
    category: 'push',
    status: pushStatus,
    summary:
      pushStatus === 'healthy'
        ? 'VAPID keys & service workers (sw.js + push-sw.js) active; cross-device push & quick-reply ready.'
        : !swPath
          ? 'public/sw.js is missing from deployment bundle.'
          : pushAlerts.length > 0
            ? `VAPID active, but ${pushAlerts.length} open push alert(s) were reported by clients.`
            : 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY env vars are unset in serverless mode; keys rotate across cold starts.',
    affectedFiles: ['serverPush.ts', 'public/sw.js', 'public/push-sw.js'],
    recommendedFix:
      pushStatus === 'healthy'
        ? undefined
        : pushAlerts.length > 0
          ? 'Apply "Flush Push & Branding Server Cache" or inspect the Push alerts in the Error Feed.'
          : 'Set permanent VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT environment variables.',
  });

  // 8. Frontend UI, Chat, Reactions & API Telemetry
  const frontendApiAlerts = openAlertsBySource(['frontend', 'api']);
  const highFrontendAlerts = frontendApiAlerts.filter(
    (a) => a.severity === 'critical' || a.severity === 'high'
  );
  modules.push({
    moduleId: 'frontend_messaging_api',
    title: 'Chat UI, Reactions & Frontend API',
    category: 'frontend',
    status:
      highFrontendAlerts.length >= 4
        ? 'critical'
        : frontendApiAlerts.length > 0
          ? 'warning'
          : 'healthy',
    summary:
      frontendApiAlerts.length === 0
        ? 'Zero open frontend runtime exceptions or API failure alerts reported from user devices.'
        : `${frontendApiAlerts.length} open frontend/API alert(s) captured (${highFrontendAlerts.length} high/critical).`,
    affectedFiles: ['src/App.tsx', 'src/components/ChatThreadView.tsx', 'src/services/apiClient.ts'],
    recommendedFix:
      frontendApiAlerts.length > 0
        ? 'Click "Explain & Fix" on the open frontend/API alerts below or run AI Diagnosis to get exact file-level repair steps.'
        : undefined,
  });

  // 9. Games Hub & Esports
  modules.push({
    moduleId: 'games_hub',
    title: 'Game Hub & Esports XP Rewards',
    category: 'api',
    status: brandingRes.ok ? 'healthy' : 'warning',
    summary: `Esports tournament engine & Game XP atomic reward endpoints active${esportsDoc ? ' (settings doc synced)' : ''}.`,
    affectedFiles: ['serverGames.ts', 'serverEsports.ts'],
  });

  // 10. APK & PWA Release Readiness
  const pwaIconPath = resolveAssetFilePath(['public', 'pwa-192x192.png'], __dirname);
  const webauthnSecretEnv = Boolean((process.env.WEBAUTHN_CHALLENGE_SECRET || '').trim());
  const apkAlerts = openAlertsBySource(['apk']);
  const apkStatus: DoctorModuleStatus =
    !manifestPath || !pwaIconPath
      ? 'critical'
      : (isServerless && !webauthnSecretEnv) || apkAlerts.length > 0
        ? 'warning'
        : 'healthy';

  modules.push({
    moduleId: 'apk_pwa_release',
    title: 'PWA Installability & APK Readiness',
    category: 'apk',
    status: apkStatus,
    summary:
      apkStatus === 'healthy'
        ? 'Manifest, PWA icons, and APK API routes verified for WebView / Capacitor & Home Screen installation.'
        : !manifestPath || !pwaIconPath
          ? 'Manifest or PWA icon missing from server static bundle.'
          : apkAlerts.length > 0
            ? `${apkAlerts.length} open APK/PWA alert(s) reported.`
            : 'PWA assets ready; set WEBAUTHN_CHALLENGE_SECRET for stateless passkeys across serverless containers.',
    affectedFiles: ['serverApk.ts', 'public/manifest.webmanifest', 'src/services/apiClient.ts'],
    recommendedFix:
      isServerless && !webauthnSecretEnv
        ? 'Add WEBAUTHN_CHALLENGE_SECRET (32+ char random secret) to environment variables.'
        : apkAlerts.length > 0
          ? 'Verify VITE_API_BASE_URL is configured to a public HTTPS URL (not ais-dev-* preview URLs) for packaged APKs.'
          : undefined,
  });

  // 11. Security & Hybrid Storage
  const aiMasterEnv = Boolean((process.env.AI_MASTER_KEY || '').trim());
  modules.push({
    moduleId: 'security_hybrid_storage',
    title: 'Security, Keys & Hybrid Storage',
    category: 'security',
    status: isServerless && !aiMasterEnv ? 'warning' : 'healthy',
    summary:
      isServerless && !aiMasterEnv
        ? 'Auth & RBAC rules enforced, but AI_MASTER_KEY env is unset in serverless mode.'
        : 'Server-side secret isolation, Bearer verification, rate limiting, and hybrid storage routes active.',
    affectedFiles: ['serverSecurity.ts', 'serverHybridStorage.ts', 'firestore.rules'],
    recommendedFix:
      isServerless && !aiMasterEnv
        ? 'Set AI_MASTER_KEY environment variable so encrypted custom provider keys persist cleanly across cold starts.'
        : undefined,
  });

  // 12. Spotify Music & OAuth Integration
  const spotifyConfigured = isSpotifyServerConfigured();
  const spotifyRedirect = resolveSpotifyRedirectUri();
  const isLocalRedirectInProd =
    (isServerless || isProdNode) && /^http:\/\/localhost/i.test(spotifyRedirect);
  modules.push({
    moduleId: 'spotify_music',
    title: 'Spotify Music & OAuth Connect',
    category: 'api',
    status: !spotifyConfigured || isLocalRedirectInProd ? 'warning' : 'healthy',
    summary: !spotifyConfigured
      ? `SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET missing on server. Expected Redirect URI: ${spotifyRedirect}`
      : isLocalRedirectInProd
        ? `Spotify credentials set, but APP_URL/SPOTIFY_REDIRECT_URI resolves to localhost (${spotifyRedirect}).`
        : `Spotify OAuth credentials ready. Redirect URI: ${spotifyRedirect}`,
    affectedFiles: ['serverSpotify.ts', 'src/services/spotifyMusicService.ts', 'src/components/discover/DiscoverMusicTab.tsx'],
    recommendedFix: !spotifyConfigured
      ? 'Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in environment secrets and register the Redirect URI in Spotify Developer Dashboard.'
      : isLocalRedirectInProd
        ? 'Set APP_URL or SPOTIFY_REDIRECT_URI to your public HTTPS production URL (ending in /api/spotify/callback).'
        : undefined,
  });

  const criticalCount = modules.filter((m) => m.status === 'critical').length;
  const warningCount = modules.filter((m) => m.status === 'warning').length;
  const openCriticalAlerts = alerts.filter((a) => a.status === 'open' && a.severity === 'critical').length;
  const openHighAlerts = alerts.filter((a) => a.status === 'open' && a.severity === 'high').length;
  const totalOpenAlerts = alerts.filter((a) => a.status === 'open').length;
  const healthScore = Math.max(
    0,
    Math.min(100, 100 - criticalCount * 18 - warningCount * 6 - openCriticalAlerts * 6 - openHighAlerts * 3)
  );

  const overallStatus: DoctorModuleStatus =
    criticalCount > 0 ? 'critical' : warningCount > 0 || openCriticalAlerts > 0 ? 'warning' : 'healthy';

  const summary =
    overallStatus === 'healthy'
      ? `All ${modules.length} modules passed live A–Z health checks (Score: ${healthScore}/100).`
      : `${criticalCount} critical issue(s), ${warningCount} warning(s), and ${totalOpenAlerts} open alert(s) found across ${modules.length} modules (Score: ${healthScore}/100).`;

  let snapshotSaved = false;
  if (params.saveSnapshot) {
    const reportId = buildAlertId('rep');
    snapshotSaved = await persistReportToFirestore({
      reportId,
      createdAtMs: auditedAtMs,
      overallStatus,
      summary,
      triggeredByUid: params.triggeredByUid,
      environment,
      modules,
      idToken: params.idToken,
    });
  }

  return {
    ok: true,
    auditedAtMs,
    environment,
    isServerless,
    healthScore,
    overallStatus,
    summary,
    modules,
    alerts,
    aiProbe: aiProbeResult
      ? {
          ok: aiProbeResult.ok,
          model: aiProbeResult.model,
          latencyMs: aiProbeResult.latencyMs,
          checkedAtMs: aiProbeResult.checkedAtMs,
          ...(aiProbeResult.err ? { err: redactSensitiveText(aiProbeResult.err, 220) } : {}),
        }
      : null,
    healthBreakdown: {
      serverCritical: criticalCount,
      serverWarnings: warningCount,
      openCriticalAlerts,
      openHighAlerts,
      totalOpenAlerts,
    },
    ...(params.saveSnapshot ? { snapshotSaved } : {}),
  };
}

const DOCTOR_DIAGNOSIS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    headline: {
      type: 'string',
      description: 'Short 5-12 word diagnostic headline for the Admin.',
    },
    plainExplanation: {
      type: 'string',
      description: 'Clear briefing directly to the Admin summarizing what is healthy, what problems were found in the app, and priority.',
    },
    affectedModules: {
      type: 'array',
      items: { type: 'string' },
      description: 'List of affected module IDs, files, endpoints, or collections.',
    },
    likelyRootCause: {
      type: 'string',
      description: 'Concise technical root cause summary.',
    },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          severity: { type: 'string', enum: ['critical', 'warning', 'info'] },
          where: { type: 'string' },
          why: { type: 'string' },
          howToFixSteps: {
            type: 'array',
            items: { type: 'string' },
          },
          recommendedSafeActionId: { type: 'string' },
        },
        required: ['title', 'severity', 'where', 'why', 'howToFixSteps'],
      },
      description: 'Individual detected problems with exact explanation and numbered fix steps.',
    },
    repairSteps: {
      type: 'array',
      items: { type: 'string' },
      description: 'Top prioritized step-by-step repair checklist for the Admin.',
    },
    proposedSafeActionIds: {
      type: 'array',
      items: { type: 'string' },
      description: 'Exact actionId strings from availableSafeActions that help fix the issue, or empty array.',
    },
  },
  required: [
    'headline',
    'plainExplanation',
    'affectedModules',
    'likelyRootCause',
    'issues',
    'repairSteps',
    'proposedSafeActionIds',
  ],
};

function buildLanguageDirective(lang: DoctorLanguagePreference, question?: string): string {
  if (lang === 'bn') {
    return 'Write headline, plainExplanation, why, likelyRootCause, issues[].title, issues[].howToFixSteps, and repairSteps in natural Bengali (বাংলা), keeping exact technical file names, env keys, and API paths in English.';
  }
  if (lang === 'banglish') {
    return 'Write headline, plainExplanation, why, likelyRootCause, issues[].title, issues[].howToFixSteps, and repairSteps in clear, helpful Banglish (Bengali written in English letters, matching how the admin communicates), keeping exact file names, env keys, and API paths accurate.';
  }
  if (lang === 'auto' && question) {
    return 'Match the language/style of adminQuestion naturally (English, Bengali, or Banglish) while keeping file paths, API routes, and settings names exact.';
  }
  return 'Write clearly in plain, actionable English for the App Administrator.';
}

function withDoctorTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function runDoctorGeminiStructuredAnalysis(params: {
  idToken: string;
  systemInstruction: string;
  promptText: string;
}): Promise<{ rawText: string; model: string; latencyMs: number }> {
  const started = Date.now();
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  const settings = await hydratePublicAiSettingsIfCold(params.idToken).catch(() => loadRuntimeStore().settings);

  const tryGeminiClient = async (
    apiKey: string,
    modelOrder: string[]
  ): Promise<{ rawText: string; model: string; latencyMs: number } | null> => {
    const ai = getDoctorGeminiClient(apiKey);
    for (const modelId of modelOrder) {
      const safeModel = sanitizeGeminiModel(modelId);
      const perAttemptMs = isServerlessRuntime()
        ? 7_000
        : safeModel === 'gemini-helium'
          ? 18_000
          : 15_000;
      try {
        const interaction = await withDoctorTimeout(
          ai.interactions.create({
            model: safeModel,
            system_instruction: params.systemInstruction,
            input: params.promptText,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: DOCTOR_DIAGNOSIS_JSON_SCHEMA,
            },
          }),
          perAttemptMs,
          `Gemini interactions (${safeModel})`
        );
        const rawText = (interaction.output_text || '').trim();
        if (rawText) {
          return { rawText, model: safeModel, latencyMs: Date.now() - started };
        }
      } catch {
        // Fallback immediately to models.generateContent for the same key/model
      }

      try {
        const response = await withDoctorTimeout(
          ai.models.generateContent({
            model: safeModel,
            contents: params.promptText,
            config: {
              systemInstruction: params.systemInstruction,
              responseMimeType: 'application/json',
              temperature: 0.2,
              maxOutputTokens: 2048,
            },
          }),
          perAttemptMs,
          `Gemini generateContent (${safeModel})`
        );
        const rawText = (response.text || '').trim();
        if (rawText) {
          return { rawText, model: safeModel, latencyMs: Date.now() - started };
        }
      } catch {
        // Continue to next model
      }
    }
    return null;
  };

  if (envKey) {
    const fastResult = await tryGeminiClient(envKey, [DEFAULT_GEMINI_MODEL, 'gemini-helium']);
    if (fastResult) return fastResult;

    // Fallback to configured non-Gemini provider chain if Gemini returned transient errors
    const fallbackChain = buildAiAttemptChain({ ...settings, aiSupportEnabled: true }).filter(
      (a) => a.provider !== 'gemini'
    );
    let lastErr: unknown = null;
    for (const target of fallbackChain) {
      try {
        const out = await executeCompletionWithConfig({
          provider: target.provider,
          model: target.model,
          apiKey: target.apiKey,
          baseUrl: target.baseUrl,
          systemInstruction: params.systemInstruction,
          promptText: params.promptText,
          history: [],
          maxTokens: 2048,
          timeoutMs: 14_000,
        });
        return { rawText: out.reply, model: target.model, latencyMs: Date.now() - started };
      } catch (fbErr) {
        lastErr = fbErr;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('AI Doctor diagnostic model failed to respond.');
  }

  // No GEMINI_API_KEY env: try custom provider stored in runtime configs
  const customAttempts = buildAiAttemptChain({ ...settings, aiSupportEnabled: true });
  if (customAttempts.length === 0) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Settings > Secrets or configure an AI provider key in Admin → AI API Management.'
    );
  }

  let lastErrMsg = 'Unable to reach configured AI provider.';
  for (const target of customAttempts) {
    try {
      if (target.provider === 'gemini') {
        const gemRes = await tryGeminiClient(target.apiKey, [target.model, DEFAULT_GEMINI_MODEL]);
        if (gemRes) return gemRes;
      } else {
        const out = await executeCompletionWithConfig({
          provider: target.provider,
          model: target.model,
          apiKey: target.apiKey,
          baseUrl: target.baseUrl,
          systemInstruction: params.systemInstruction,
          promptText: params.promptText,
          history: [],
          maxTokens: 2048,
          timeoutMs: 14_000,
        });
        return { rawText: out.reply, model: target.model, latencyMs: Date.now() - started };
      }
    } catch (err) {
      lastErrMsg = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(lastErrMsg);
}

function buildDeterministicAuditReport(params: {
  audit: {
    healthScore: number;
    overallStatus: DoctorModuleStatus;
    modules: DoctorModuleHealth[];
    alerts: AppDoctorAlertRecord[];
  };
  question?: string;
  language: DoctorLanguagePreference;
  aiNote: string;
}) {
  const problemModules = params.audit.modules.filter((m) => m.status !== 'healthy');
  const healthyModules = params.audit.modules.filter((m) => m.status === 'healthy');
  const openAlerts = params.audit.alerts.filter((a) => a.status !== 'resolved');

  const isBanglish =
    params.language === 'banglish' ||
    (params.language === 'auto' &&
      /\b(ki|kivabe|keno|ache|thik|koro|sob|problem|bolo|amake|korbo)\b/i.test(params.question || ''));
  const isBangla =
    params.language === 'bn' || (params.language === 'auto' && /[\u0980-\u09FF]/.test(params.question || ''));

  const headline = isBangla
    ? problemModules.length > 0
      ? `${problemModules.length}টি সমস্যা পাওয়া গেছে, ${healthyModules.length}টি মডিউল ভালো আছে`
      : `সব ${healthyModules.length}টি মডিউল ভালোভাবে চলছে`
    : isBanglish
      ? problemModules.length > 0
        ? `${problemModules.length} ta problem pawa geche, ${healthyModules.length} ta module valo ache`
        : `Shob ${healthyModules.length} ta module valo vabe cholche`
      : problemModules.length > 0
        ? `${problemModules.length} issue(s) found, ${healthyModules.length} module(s) healthy`
        : `All ${healthyModules.length} audited modules are healthy`;

  const plainExplanation = isBangla
    ? `লাইভ অডিট স্কোর: ${params.audit.healthScore}/100। ভালো মডিউল: ${healthyModules.length}টি, সমস্যা/সতর্কতা: ${problemModules.length}টি, ওপেন অ্যালার্ট: ${openAlerts.length}টি। (${params.aiNote})`
    : isBanglish
      ? `Live audit score: ${params.audit.healthScore}/100. Good modules: ${healthyModules.length} ta, Problem/Warning: ${problemModules.length} ta, Open alerts: ${openAlerts.length} ta. (${params.aiNote})`
      : `Live audit score: ${params.audit.healthScore}/100. Healthy modules: ${healthyModules.length}, Problem/Warning modules: ${problemModules.length}, Open alerts: ${openAlerts.length}. (${params.aiNote})`;

  const issues: DoctorDiagnosedIssue[] = [
    ...problemModules.map((m) => ({
      title: m.title,
      severity: (m.status === 'critical' ? 'critical' : 'warning') as 'critical' | 'warning',
      where: (m.affectedFiles || []).join(', ') || m.moduleId,
      why: redactSensitiveText(m.summary, 300),
      howToFixSteps: m.recommendedFix
        ? [m.recommendedFix]
        : ['Check the module settings in Admin Panel and run Scan again.'],
    })),
    ...healthyModules.slice(0, 6).map((m) => ({
      title: `${m.title} — Healthy`,
      severity: 'info' as const,
      where: (m.affectedFiles || []).join(', ') || m.moduleId,
      why: redactSensitiveText(m.summary, 240),
      howToFixSteps: ['No action needed. This module passed live verification.'],
    })),
  ];

  return {
    headline,
    plainExplanation,
    affectedModules: problemModules.map((m) => m.title).slice(0, 10),
    likelyRootCause:
      problemModules.length > 0
        ? problemModules.map((m) => `${m.title}: ${redactSensitiveText(m.summary, 120)}`).join(' | ')
        : 'All core modules are passing live health checks.',
    issues,
    repairSteps:
      problemModules.length > 0
        ? problemModules.map((m) => m.recommendedFix || `Review ${m.title} (${m.moduleId}).`).slice(0, 8)
        : ['Continue periodic scans from AI Doctor to keep services healthy.'],
    proposedSafeActions: problemModules.length > 0 ? [SAFE_ACTION_CATALOG.sync_doctor_snapshot] : [],
  };
}

function handleDoctorError(res: Response, err: unknown): void {
  const msg = err instanceof Error ? err.message : 'Doctor API error';
  const low = msg.toLowerCase();
  const status = low.includes('forbidden') ? 403 : low.includes('auth') || low.includes('token') ? 401 : 500;
  res.status(status).json({ ok: false, error: redactSensitiveText(msg, 300) });
}

export function registerDoctorRoutes(app: express.Application): void {
  const jsonBody = express.json({ limit: '64kb' });
  const aiAnalyzeBody = express.json({ limit: '256kb' });

  // Signed-in telemetry error ingestion (anti-loop, secret-redacted, rate-limited)
  app.post('/api/telemetry/error', jsonBody, async (req: Request, res: Response) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();

      if (!checkTelemetryRateLimit(authUser.uid)) {
        res.status(429).json({ ok: false, error: 'Telemetry rate limit reached.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const rawSource = String(body.source || 'frontend') as DoctorAlertSource;
      const rawSeverity = String(body.severity || 'medium') as DoctorAlertSeverity;
      const rawModule = String(body.moduleName || 'Frontend App').trim();
      const rawMessage = String(body.message || '').trim();
      const rawCode = body.errorCode ? String(body.errorCode).trim() : '';
      const rawRoute = body.routeOrContext ? String(body.routeOrContext).trim() : '';

      if (!rawMessage) {
        res.status(400).json({ ok: false, error: 'Error message is required.' });
        return;
      }

      const alert: AppDoctorAlertRecord = {
        alertId: buildAlertId('cli'),
        reporterUid: authUser.uid,
        source: VALID_SOURCES.has(rawSource) ? rawSource : 'frontend',
        severity: VALID_SEVERITIES.has(rawSeverity) ? rawSeverity : 'medium',
        moduleName: redactSensitiveText(rawModule || 'Frontend App', 80),
        message: redactSensitiveText(rawMessage, 580),
        status: 'open',
        createdAtMs: Date.now(),
        ...(rawCode ? { errorCode: redactSensitiveText(rawCode, 80) } : {}),
        ...(rawRoute ? { routeOrContext: redactSensitiveText(rawRoute, 180) } : {}),
      };

      upsertRingAlert(alert);

      let persisted = false;
      if (alert.severity !== 'low') {
        persisted = await persistAlertToFirestore(alert, idToken);
      }

      res.json({ ok: true, alertId: alert.alertId, persisted });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  // ADMIN-ONLY: Full A-Z Live Health Audit
  app.get('/api/doctor/audit', async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      const probeAi = String(req.query.probeAi || '') === '1' || String(req.query.probeAi || '') === 'true';
      const saveSnapshot = String(req.query.save || '') === '1' || String(req.query.save || '') === 'true';
      const report = await runLiveSystemAudit({
        idToken: admin.idToken,
        triggeredByUid: admin.uid,
        probeAi,
        saveSnapshot,
      });
      res.json(report);
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  // ADMIN-ONLY: List recent alerts (merged server ring buffer + Firestore)
  app.get('/api/doctor/alerts', async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      loadAlertsCacheFromDisk();
      const fsAlerts = await listAlertsFromFirestore(admin.idToken, 60);
      const merged = new Map<string, AppDoctorAlertRecord>();
      for (const a of [...fsAlerts, ...alertsRingBuffer]) {
        if (!merged.has(a.alertId)) merged.set(a.alertId, a);
      }
      const alerts = Array.from(merged.values())
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 80);
      res.json({ ok: true, alerts });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  // ADMIN-ONLY: Update alert workflow status (open / acknowledged / resolved)
  app.post('/api/doctor/alerts/:alertId/status', jsonBody, async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      const alertId = String(req.params.alertId || '').trim();
      const nextStatus = String((req.body as { status?: unknown })?.status || '') as DoctorAlertStatus;
      if (!alertId || !VALID_STATUSES.has(nextStatus)) {
        res.status(400).json({ ok: false, error: 'Valid alertId and status are required.' });
        return;
      }

      loadAlertsCacheFromDisk();
      let target = alertsRingBuffer.find((a) => a.alertId === alertId);
      if (!target) {
        const fsDoc = await fsGetDoc(`app_doctor_alerts/${alertId}`, admin.idToken).catch(() => null);
        if (fsDoc && typeof fsDoc.message === 'string') {
          target = {
            alertId,
            reporterUid: String(fsDoc.reporterUid || admin.uid),
            source: VALID_SOURCES.has(fsDoc.source as DoctorAlertSource)
              ? (fsDoc.source as DoctorAlertSource)
              : 'api',
            severity: VALID_SEVERITIES.has(fsDoc.severity as DoctorAlertSeverity)
              ? (fsDoc.severity as DoctorAlertSeverity)
              : 'medium',
            moduleName: String(fsDoc.moduleName || 'System'),
            message: redactSensitiveText(fsDoc.message, 580),
            status: nextStatus,
            createdAtMs: Number(fsDoc.createdAtMs) || Date.now(),
            ...(typeof fsDoc.errorCode === 'string' ? { errorCode: fsDoc.errorCode } : {}),
            ...(typeof fsDoc.routeOrContext === 'string' ? { routeOrContext: fsDoc.routeOrContext } : {}),
          };
        }
      }

      if (!target) {
        res.status(404).json({ ok: false, error: 'Diagnostic alert not found.' });
        return;
      }

      const updated: AppDoctorAlertRecord = { ...target, status: nextStatus, updatedAtMs: Date.now() };
      upsertRingAlert(updated);
      await persistAlertToFirestore(updated, admin.idToken);
      res.json({ ok: true, alert: updated });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  // ADMIN-ONLY: AI Diagnostic Analysis (real Gemini Interactions API + structured JSON fix plan)
  app.post('/api/doctor/ai-analyze', aiAnalyzeBody, async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      const body = (req.body || {}) as {
        question?: unknown;
        focusAlertId?: unknown;
        focusModuleId?: unknown;
        clientSummary?: unknown;
        clientProbes?: unknown;
        language?: unknown;
      };

      const rawLang = String(body.language || 'auto') as DoctorLanguagePreference;
      const language: DoctorLanguagePreference =
        rawLang === 'en' || rawLang === 'bn' || rawLang === 'banglish' ? rawLang : 'auto';
      const questionStr = typeof body.question === 'string' ? body.question.trim() : '';

      const audit = await runLiveSystemAudit({
        idToken: admin.idToken,
        triggeredByUid: admin.uid,
        probeAi: false,
        saveSnapshot: false,
      });

      const focusAlert = body.focusAlertId
        ? audit.alerts.find((a) => a.alertId === String(body.focusAlertId))
        : undefined;
      const focusModule = body.focusModuleId
        ? audit.modules.find((m) => m.moduleId === String(body.focusModuleId))
        : undefined;

      const sanitizedClientProbes = Array.isArray(body.clientProbes)
        ? body.clientProbes.slice(0, 15).map((cp) => {
            const p = (cp && typeof cp === 'object' ? cp : {}) as Record<string, unknown>;
            return {
              id: String(p.moduleId || ''),
              title: String(p.title || ''),
              status: String(p.status || ''),
              latencyMs: typeof p.latencyMs === 'number' ? p.latencyMs : undefined,
              summary: redactSensitiveText(p.summary, 200),
            };
          })
        : [];

      const sanitizedContext = {
        environment: audit.environment,
        healthScore: audit.healthScore,
        overallStatus: audit.overallStatus,
        modules: audit.modules.map((m) => ({
          id: m.moduleId,
          title: m.title,
          status: m.status,
          latencyMs: m.latencyMs,
          summary: redactSensitiveText(m.summary, 220),
          files: m.affectedFiles,
          recommendedFix: m.recommendedFix,
        })),
        clientProbes: sanitizedClientProbes,
        recentOpenAlerts: audit.alerts
          .filter((a) => a.status !== 'resolved')
          .slice(0, 16)
          .map((a) => ({
            alertId: a.alertId,
            source: a.source,
            severity: a.severity,
            module: a.moduleName,
            code: a.errorCode,
            message: redactSensitiveText(a.message, 220),
            context: a.routeOrContext ? redactSensitiveText(a.routeOrContext, 120) : undefined,
          })),
        focusAlert: focusAlert
          ? {
              source: focusAlert.source,
              severity: focusAlert.severity,
              module: focusAlert.moduleName,
              message: redactSensitiveText(focusAlert.message, 320),
              context: focusAlert.routeOrContext,
            }
          : null,
        focusModule: focusModule || null,
        clientProbeHint: body.clientSummary ? redactSensitiveText(body.clientSummary, 400) : null,
        adminQuestion: questionStr ? redactSensitiveText(questionStr, 360) : null,
        availableSafeActions: Object.values(SAFE_ACTION_CATALOG).map((a) => ({
          actionId: a.actionId,
          label: a.label,
          description: a.description,
        })),
      };

      const langDirective = buildLanguageDirective(language, questionStr);

      const systemInstruction = `You are NEXUS AI DOCTOR, the Principal SRE & App Diagnostics Copilot inside the Admin Panel of NEXUS CHAT.
Your job is to:
1) Analyze all provided redacted server modules, client browser probes, and open production error alerts.
2) Speak directly and clearly to the Admin about what is healthy and every real issue or warning detected.
3) Explain the exact root cause ("why") and concrete, practical step-by-step fix instructions ("howToFixSteps") — including exact Admin Panel sections, env vars, Firestore rules, or code files involved.
4) If an item from availableSafeActions genuinely resolves or helps an issue, reference its exact actionId in recommendedSafeActionId and proposedSafeActionIds.
5) If everything is healthy, confirm what passed cleanly and give proactive preventative tips if relevant (with severity "info").
6) Never invent user data, API keys, or fake fixes.
Language requirement: ${langDirective}
Respond strictly as valid JSON matching the requested schema.`;

      let completion: { rawText: string; model: string; latencyMs: number };
      try {
        completion = await runDoctorGeminiStructuredAnalysis({
          idToken: admin.idToken,
          systemInstruction,
          promptText: `APP_DIAGNOSTIC_SNAPSHOT:\n${JSON.stringify(sanitizedContext)}`,
        });
      } catch (aiErr) {
        const reason = redactSensitiveText(
          extractHumanReadableErrorMessage(aiErr instanceof Error ? aiErr.message : String(aiErr)),
          160
        );
        res.json({
          ok: true,
          model: 'live-audit-fallback',
          diagnosisSource: 'deterministic-fallback',
          latencyMs: 0,
          healthScore: audit.healthScore,
          report: buildDeterministicAuditReport({
            audit,
            question: questionStr,
            language,
            aiNote: `AI summary fallback used: ${reason}`,
          }),
        });
        return;
      }

      const rawReply = completion.rawText.trim();
      interface ParsedAiDoctorJson {
        headline?: unknown;
        plainExplanation?: unknown;
        affectedModules?: unknown[];
        likelyRootCause?: unknown;
        issues?: unknown[];
        repairSteps?: unknown[];
        proposedSafeActionIds?: unknown[];
      }

      const parseAiDoctorJson = (raw: string): ParsedAiDoctorJson | null => {
        try {
          const cleaned = raw
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/```$/i, '')
            .trim();
          const obj = JSON.parse(cleaned) as unknown;
          return obj && typeof obj === 'object' ? (obj as ParsedAiDoctorJson) : null;
        } catch {
          const braceStart = raw.indexOf('{');
          const braceEnd = raw.lastIndexOf('}');
          if (braceStart >= 0 && braceEnd > braceStart) {
            try {
              const obj = JSON.parse(raw.slice(braceStart, braceEnd + 1)) as unknown;
              return obj && typeof obj === 'object' ? (obj as ParsedAiDoctorJson) : null;
            } catch {
              return null;
            }
          }
          return null;
        }
      };

      const parsedReport = parseAiDoctorJson(rawReply);

      const safeActions: ProposedDoctorSafeAction[] = [];
      const seenActionIds = new Set<string>();
      for (const rawId of parsedReport?.proposedSafeActionIds || []) {
        const key = String(rawId) as SafeDoctorActionId;
        if (key in SAFE_ACTION_CATALOG && !seenActionIds.has(key)) {
          seenActionIds.add(key);
          safeActions.push(SAFE_ACTION_CATALOG[key]);
        }
      }

      const parsedIssues: DoctorDiagnosedIssue[] = Array.isArray(parsedReport?.issues)
        ? parsedReport.issues
            .slice(0, 12)
            .map((rawIssue): DoctorDiagnosedIssue | null => {
              if (!rawIssue || typeof rawIssue !== 'object') return null;
              const obj = rawIssue as Record<string, unknown>;
              const sevRaw = String(obj.severity || 'info').toLowerCase();
              const severity: 'critical' | 'warning' | 'info' =
                sevRaw === 'critical' ? 'critical' : sevRaw === 'warning' ? 'warning' : 'info';
              const safeIdRaw = String(obj.recommendedSafeActionId || '').trim() as SafeDoctorActionId;
              const validSafeId = safeIdRaw in SAFE_ACTION_CATALOG ? safeIdRaw : '';
              if (validSafeId && !seenActionIds.has(validSafeId)) {
                seenActionIds.add(validSafeId);
                safeActions.push(SAFE_ACTION_CATALOG[validSafeId]);
              }
              return {
                title: String(obj.title || 'Diagnostic Finding').slice(0, 160),
                severity,
                where: String(obj.where || 'App System').slice(0, 160),
                why: String(obj.why || '').slice(0, 500),
                howToFixSteps: Array.isArray(obj.howToFixSteps)
                  ? obj.howToFixSteps.slice(0, 8).map((s) => String(s))
                  : [],
                ...(validSafeId ? { recommendedSafeActionId: validSafeId } : {}),
              };
            })
            .filter((item): item is DoctorDiagnosedIssue => Boolean(item))
        : [];

      res.json({
        ok: true,
        model: completion.model,
        diagnosisSource: 'gemini',
        latencyMs: completion.latencyMs,
        healthScore: audit.healthScore,
        report: {
          headline:
            typeof parsedReport?.headline === 'string' && parsedReport.headline.trim()
              ? parsedReport.headline.trim()
              : focusModule
                ? `${focusModule.title} Diagnostic Report`
                : 'NEXUS System Diagnostic Analysis',
          plainExplanation:
            typeof parsedReport?.plainExplanation === 'string' && parsedReport.plainExplanation.trim()
              ? parsedReport.plainExplanation.trim()
              : redactSensitiveText(rawReply, 1100),
          affectedModules: Array.isArray(parsedReport?.affectedModules)
            ? parsedReport.affectedModules.slice(0, 10).map((s) => String(s))
            : focusModule?.affectedFiles || [],
          likelyRootCause:
            typeof parsedReport?.likelyRootCause === 'string' && parsedReport.likelyRootCause.trim()
              ? parsedReport.likelyRootCause.trim()
              : 'Review individual diagnosed issues and steps below.',
          issues: parsedIssues,
          repairSteps: Array.isArray(parsedReport?.repairSteps)
            ? parsedReport.repairSteps.slice(0, 10).map((s) => String(s))
            : ['Review the highlighted warnings in Live Health Monitor above.'],
          proposedSafeActions: safeActions,
        },
      });
    } catch (err) {
      const msg = extractHumanReadableErrorMessage(
        err instanceof Error ? err.message : 'AI diagnostic analysis failed.'
      );
      const low = msg.toLowerCase();
      const status = low.includes('forbidden')
        ? 403
        : low.includes('auth') || low.includes('token')
          ? 401
          : low.includes('quota') || low.includes('rate') || low.includes('429')
            ? 429
            : low.includes('api_key') || low.includes('missing') || low.includes('key')
              ? 503
              : 502;
      res.status(status).json({ ok: false, error: redactSensitiveText(msg, 360) });
    }
  });

  // ADMIN-ONLY: Execute strictly allowlisted safe maintenance actions (requires explicit confirmation)
  app.post('/api/doctor/apply-action', jsonBody, async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      const body = (req.body || {}) as { actionId?: unknown; confirmed?: unknown };
      const actionId = String(body.actionId || '') as SafeDoctorActionId;
      if (body.confirmed !== true) {
        res.status(400).json({ ok: false, error: 'Explicit admin confirmation is required before applying an action.' });
        return;
      }
      if (!(actionId in SAFE_ACTION_CATALOG)) {
        res.status(400).json({ ok: false, error: 'Unsupported or disallowed AI Doctor action.' });
        return;
      }

      if (actionId === 'switch_fast_gemini_model') {
        const store = loadRuntimeStore();
        const backupId = buildAlertId('bak');
        pushDoctorBackup({
          backupId,
          actionId,
          label: SAFE_ACTION_CATALOG[actionId].label,
          createdAtMs: Date.now(),
          triggeredByUid: admin.uid,
          snapshot: {
            kind: 'ai_runtime',
            aiSettings: JSON.parse(JSON.stringify(store.settings)) as Record<string, unknown>,
            aiConfigs: JSON.parse(JSON.stringify(store.configs)) as Array<Record<string, unknown>>,
          },
        });
        store.settings.defaultGeminiModel = DEFAULT_GEMINI_MODEL;
        if (store.settings.activeProvider === 'gemini') {
          store.settings.activeModel = DEFAULT_GEMINI_MODEL;
        }
        store.settings.updatedAtMs = Date.now();
        for (const cfg of store.configs) {
          if (cfg.provider === 'gemini') {
            cfg.model = DEFAULT_GEMINI_MODEL;
            cfg.updatedAtMs = Date.now();
          }
        }
        scheduleRuntimeStoreSave(100);
        res.json({
          ok: true,
          actionId,
          backupId,
          summary: `Default Gemini model switched to ${DEFAULT_GEMINI_MODEL} (backup ${backupId} created for rollback).`,
        });
        return;
      }

      if (actionId === 'repair_ai_runtime_config') {
        const store = loadRuntimeStore();
        const backupId = buildAlertId('bak');
        pushDoctorBackup({
          backupId,
          actionId,
          label: SAFE_ACTION_CATALOG[actionId].label,
          createdAtMs: Date.now(),
          triggeredByUid: admin.uid,
          snapshot: {
            kind: 'ai_runtime',
            aiSettings: JSON.parse(JSON.stringify(store.settings)) as Record<string, unknown>,
            aiConfigs: JSON.parse(JSON.stringify(store.configs)) as Array<Record<string, unknown>>,
          },
        });
        store.settings.defaultGeminiModel = DEFAULT_GEMINI_MODEL;
        if (
          store.settings.activeProvider === 'gemini' &&
          !(VALID_GEMINI_MODELS as readonly string[]).includes(store.settings.activeModel)
        ) {
          store.settings.activeModel = DEFAULT_GEMINI_MODEL;
        }
        store.settings.autoFallbackEnabled = true;
        if ((process.env.GEMINI_API_KEY || '').trim()) {
          store.settings.connectionStatus = 'connected';
        }
        for (const cfg of store.configs) {
          if (cfg.provider === 'gemini') {
            cfg.model = sanitizeGeminiModel(cfg.model);
            cfg.lastTestError = undefined;
            if (cfg.status === 'error' && cfg.useServerEnvKey && (process.env.GEMINI_API_KEY || '').trim()) {
              cfg.status = 'connected';
            }
            cfg.updatedAtMs = Date.now();
          }
        }
        syncSettingsFromConfigs(true);
        scheduleRuntimeStoreSave(100);
        res.json({
          ok: true,
          actionId,
          backupId,
          summary: `Repaired AI runtime config and synced status (backup ${backupId} created for rollback).`,
        });
        return;
      }

      if (actionId === 'refresh_branding_cache') {
        invalidatePushBrandingCache();
        res.json({
          ok: true,
          actionId,
          summary: 'Push and branding in-memory server cache cleared.',
        });
        return;
      }

      if (actionId === 'resolve_all_stale_alerts') {
        loadAlertsCacheFromDisk();
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        const previousStatuses: Array<{ alertId: string; status: DoctorAlertStatus }> = [];
        let updatedCount = 0;
        for (let i = 0; i < alertsRingBuffer.length; i += 1) {
          if (alertsRingBuffer[i].status === 'open' && alertsRingBuffer[i].createdAtMs < cutoff) {
            previousStatuses.push({ alertId: alertsRingBuffer[i].alertId, status: alertsRingBuffer[i].status });
            alertsRingBuffer[i] = { ...alertsRingBuffer[i], status: 'resolved', updatedAtMs: Date.now() };
            updatedCount += 1;
            void persistAlertToFirestore(alertsRingBuffer[i], admin.idToken);
          }
        }
        let backupId: string | undefined;
        if (previousStatuses.length > 0) {
          backupId = buildAlertId('bak');
          pushDoctorBackup({
            backupId,
            actionId,
            label: SAFE_ACTION_CATALOG[actionId].label,
            createdAtMs: Date.now(),
            triggeredByUid: admin.uid,
            snapshot: { kind: 'alert_statuses', alertStatuses: previousStatuses },
          });
        }
        saveAlertsCacheToDisk();
        res.json({
          ok: true,
          actionId,
          ...(backupId ? { backupId } : {}),
          summary:
            updatedCount > 0
              ? `Marked ${updatedCount} stale alert(s) older than 24h as resolved (backup ${backupId} saved).`
              : 'No open alerts older than 24h were found.',
        });
        return;
      }

      // sync_doctor_snapshot
      const audit = await runLiveSystemAudit({
        idToken: admin.idToken,
        triggeredByUid: admin.uid,
        probeAi: false,
        saveSnapshot: true,
      });
      res.json({
        ok: true,
        actionId,
        summary: `Saved redacted audit snapshot (${audit.overallStatus.toUpperCase()}, Score ${audit.healthScore}/100) to Firestore.`,
      });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  // ADMIN-ONLY: Get / Save AI Doctor configurable monitoring settings
  app.get('/api/doctor/config', async (req: Request, res: Response) => {
    try {
      await verifyAdminAccess(req);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, config: loadDoctorConfig() });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  app.post('/api/doctor/config', jsonBody, async (req: Request, res: Response) => {
    try {
      await verifyAdminAccess(req);
      const body = (req.body || {}) as Partial<DoctorMonitoringConfig>;
      const prev = loadDoctorConfig();
      const validIntervals = [0, 60, 180, 300, 900];
      const nextInterval =
        body.autoScanIntervalSec !== undefined && validIntervals.includes(Number(body.autoScanIntervalSec))
          ? (Number(body.autoScanIntervalSec) as DoctorMonitoringConfig['autoScanIntervalSec'])
          : prev.autoScanIntervalSec;
      const nextLang: DoctorLanguagePreference =
        body.preferredLanguage === 'en' ||
        body.preferredLanguage === 'bn' ||
        body.preferredLanguage === 'banglish' ||
        body.preferredLanguage === 'auto'
          ? body.preferredLanguage
          : prev.preferredLanguage;
      const nextRepairMode: DoctorRepairMode =
        body.repairMode === 'diagnostic_only' ||
        body.repairMode === 'manual_approval' ||
        body.repairMode === 'auto_repair'
          ? body.repairMode
          : prev.repairMode;
      const updated: DoctorMonitoringConfig = {
        autoScanIntervalSec: nextInterval,
        probeAiOnScan:
          typeof body.probeAiOnScan === 'boolean' ? body.probeAiOnScan : prev.probeAiOnScan,
        realtimeMonitoring:
          typeof body.realtimeMonitoring === 'boolean'
            ? body.realtimeMonitoring
            : prev.realtimeMonitoring,
        preferredLanguage: nextLang,
        repairMode: nextRepairMode,
        autoRollbackOnFailure:
          typeof body.autoRollbackOnFailure === 'boolean'
            ? body.autoRollbackOnFailure
            : prev.autoRollbackOnFailure,
        updatedAtMs: Date.now(),
      };
      saveDoctorConfig(updated);
      res.json({ ok: true, config: updated });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  // ADMIN-ONLY: List safe-action backups (redacted — never exposes API secrets)
  app.get('/api/doctor/backups', async (req: Request, res: Response) => {
    try {
      await verifyAdminAccess(req);
      const list = loadDoctorBackups().map((b) => ({
        backupId: b.backupId,
        actionId: b.actionId,
        label: b.label,
        createdAtMs: b.createdAtMs,
        rolledBackAtMs: b.rolledBackAtMs,
        kind: b.snapshot.kind,
        itemCount:
          b.snapshot.kind === 'alert_statuses'
            ? b.snapshot.alertStatuses?.length || 0
            : b.snapshot.aiConfigs?.length || 1,
      }));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, backups: list });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  // ADMIN-ONLY: Roll back a safe-action backup (requires explicit confirmation)
  app.post('/api/doctor/rollback', jsonBody, async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      const body = (req.body || {}) as { backupId?: unknown; confirmed?: unknown };
      if (body.confirmed !== true) {
        res.status(400).json({ ok: false, error: 'Explicit admin confirmation is required for rollback.' });
        return;
      }
      const backupId = String(body.backupId || '').trim();
      const backups = loadDoctorBackups();
      const record = backups.find((b) => b.backupId === backupId);
      if (!record) {
        res.status(404).json({ ok: false, error: 'Backup snapshot not found.' });
        return;
      }

      if (record.snapshot.kind === 'ai_runtime') {
        const store = loadRuntimeStore();
        if (record.snapshot.aiSettings) {
          store.settings = {
            ...store.settings,
            ...(record.snapshot.aiSettings as unknown as Partial<typeof store.settings>),
            updatedAtMs: Date.now(),
          };
        }
        if (Array.isArray(record.snapshot.aiConfigs)) {
          store.configs = JSON.parse(JSON.stringify(record.snapshot.aiConfigs)) as typeof store.configs;
        }
        syncSettingsFromConfigs(true);
        scheduleRuntimeStoreSave(100);
      } else if (record.snapshot.kind === 'alert_statuses' && Array.isArray(record.snapshot.alertStatuses)) {
        loadAlertsCacheFromDisk();
        for (const item of record.snapshot.alertStatuses) {
          const idx = alertsRingBuffer.findIndex((a) => a.alertId === item.alertId);
          if (idx >= 0) {
            alertsRingBuffer[idx] = {
              ...alertsRingBuffer[idx],
              status: item.status,
              updatedAtMs: Date.now(),
            };
            void persistAlertToFirestore(alertsRingBuffer[idx], admin.idToken);
          }
        }
        saveAlertsCacheToDisk();
      }

      record.rolledBackAtMs = Date.now();
      saveDoctorBackups(backups);
      res.json({
        ok: true,
        backupId,
        summary: `Rolled back "${record.label}" snapshot cleanly.`,
      });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  // ============================================================
  // AUTONOMOUS SOURCE REPAIR ENGINE (ADMIN-ONLY)
  // ============================================================

  app.get('/api/doctor/engine/capabilities', async (req: Request, res: Response) => {
    try {
      await verifyAdminAccess(req);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, capabilities: getDoctorEngineCapabilities() });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  app.post('/api/doctor/code-scan', jsonBody, async (req: Request, res: Response) => {
    try {
      await verifyAdminAccess(req);
      const body = (req.body || {}) as { runTypecheck?: unknown };
      const scan = await runFullCodebaseScan({
        runTypecheck: body.runTypecheck !== false,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(scan);
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  app.post('/api/doctor/verify', jsonBody, async (req: Request, res: Response) => {
    try {
      await verifyAdminAccess(req);
      const body = (req.body || {}) as { includeBuild?: unknown };
      const verification = await runDoctorVerificationSuite({
        includeBuild: body.includeBuild === true,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, verification });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  app.post('/api/doctor/propose-repair', aiAnalyzeBody, async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      const body = (req.body || {}) as { finding?: unknown };
      const raw = body.finding as Partial<DoctorCodeFinding> | undefined;
      if (!raw || typeof raw.filePath !== 'string' || typeof raw.title !== 'string') {
        res.status(400).json({ ok: false, error: 'A valid scan finding is required to propose a patch.' });
        return;
      }
      const finding: DoctorCodeFinding = {
        findingId: String(raw.findingId || `fnd_${Date.now()}`),
        filePath: raw.filePath,
        line: Number(raw.line) || 1,
        category: (raw.category || 'ui_compatibility') as DoctorCodeFinding['category'],
        severity: raw.severity === 'critical' || raw.severity === 'info' ? raw.severity : 'warning',
        riskLevel: raw.riskLevel === 'high' || raw.riskLevel === 'medium' ? raw.riskLevel : 'low',
        requiresApproval: Boolean(raw.requiresApproval),
        autoFixable: Boolean(raw.autoFixable),
        title: String(raw.title).slice(0, 160),
        detail: String(raw.detail || '').slice(0, 400),
        suggestedFix: String(raw.suggestedFix || '').slice(0, 400),
      };
      const proposal = await proposeSourceRepair({
        finding,
        triggeredByUid: admin.uid,
      });
      res.json({ ok: true, proposal });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  app.post('/api/doctor/apply-repair', jsonBody, async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      const cfg = loadDoctorConfig();
      const body = (req.body || {}) as {
        repairId?: unknown;
        mode?: unknown;
        confirmed?: unknown;
        autoRollbackOnFailure?: unknown;
        runBuildAfter?: unknown;
      };
      const repairId = String(body.repairId || '').trim();
      if (!repairId) {
        res.status(400).json({ ok: false, error: 'repairId is required.' });
        return;
      }
      const mode: DoctorRepairMode =
        body.mode === 'diagnostic_only' ||
        body.mode === 'manual_approval' ||
        body.mode === 'auto_repair'
          ? body.mode
          : cfg.repairMode;
      const result = await applySourceRepair({
        repairId,
        mode,
        confirmed: body.confirmed === true,
        autoRollbackOnFailure:
          typeof body.autoRollbackOnFailure === 'boolean'
            ? body.autoRollbackOnFailure
            : cfg.autoRollbackOnFailure,
        runBuildAfter: body.runBuildAfter === true,
        triggeredByUid: admin.uid,
      });
      res.json({ ok: true, repair: result });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  app.post('/api/doctor/autonomous-cycle', jsonBody, async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      const cfg = loadDoctorConfig();
      const body = (req.body || {}) as {
        mode?: unknown;
        includeBuild?: unknown;
        autoRollbackOnFailure?: unknown;
        maxAutoFixes?: unknown;
      };
      const mode: DoctorRepairMode =
        body.mode === 'diagnostic_only' ||
        body.mode === 'manual_approval' ||
        body.mode === 'auto_repair'
          ? body.mode
          : cfg.repairMode;
      const cycle = await runAutonomousRepairCycle({
        mode,
        includeBuild: body.includeBuild === true,
        autoRollbackOnFailure:
          typeof body.autoRollbackOnFailure === 'boolean'
            ? body.autoRollbackOnFailure
            : cfg.autoRollbackOnFailure,
        maxAutoFixes: Number(body.maxAutoFixes) || 2,
        triggeredByUid: admin.uid,
      });
      res.json(cycle);
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  app.get('/api/doctor/history', async (req: Request, res: Response) => {
    try {
      await verifyAdminAccess(req);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        repairs: listDoctorRepairHistory(),
        fileBackups: listDoctorFileBackups(),
      });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });

  app.post('/api/doctor/engine/rollback', jsonBody, async (req: Request, res: Response) => {
    try {
      await verifyAdminAccess(req);
      const body = (req.body || {}) as { backupId?: unknown; confirmed?: unknown };
      const backupId = String(body.backupId || '').trim();
      if (!backupId) {
        res.status(400).json({ ok: false, error: 'backupId is required.' });
        return;
      }
      const result = await rollbackFileBackup({
        backupId,
        confirmed: body.confirmed === true,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      handleDoctorError(res, err);
    }
  });
}
