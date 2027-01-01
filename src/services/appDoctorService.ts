import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  apiFetch,
  isPackagedAppOrigin,
  parseApiJson,
  resolveApiBaseUrl,
  resolveApiUrl,
} from './apiClient';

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

export interface AppDoctorAlertRecord {
  alertId: string;
  reporterUid: string;
  source: DoctorAlertSource;
  severity: DoctorAlertSeverity;
  moduleName: string;
  message: string;
  status: DoctorAlertStatus;
  createdAtMs: number;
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

export type DoctorLanguagePreference = 'auto' | 'en' | 'bn' | 'banglish';

export interface DoctorAuditReport {
  ok: boolean;
  auditedAtMs: number;
  environment: string;
  isServerless: boolean;
  healthScore?: number;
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
}

export type DoctorRepairMode = 'diagnostic_only' | 'manual_approval' | 'auto_repair';
export type DoctorFindingRisk = 'low' | 'medium' | 'high';
export type DoctorFindingSeverity = 'critical' | 'warning' | 'info';
export type DoctorRepairStatus =
  | 'proposed'
  | 'awaiting_approval'
  | 'verified_fixed'
  | 'failed'
  | 'rolled_back'
  | 'skipped';

export interface DoctorMonitoringConfig {
  autoScanIntervalSec: 0 | 60 | 180 | 300 | 900;
  probeAiOnScan: boolean;
  realtimeMonitoring: boolean;
  preferredLanguage: DoctorLanguagePreference;
  repairMode: DoctorRepairMode;
  autoRollbackOnFailure: boolean;
  updatedAtMs: number;
}

export interface DoctorEngineCapabilities {
  isServerless: boolean;
  canReadSource: boolean;
  canModifySource: boolean;
  canRunBuildTools: boolean;
  projectRootLabel: string;
  hasTsc: boolean;
  hasVite: boolean;
  hasEsbuild: boolean;
  geminiConfigured: boolean;
  repairModes: DoctorRepairMode[];
  limitations: string[];
}

export interface DoctorCodeFinding {
  findingId: string;
  filePath: string;
  line: number;
  category:
    | 'typecheck'
    | 'security'
    | 'firebase_rules'
    | 'api'
    | 'ui_compatibility'
    | 'ai_config'
    | 'env'
    | 'pwa'
    | 'performance';
  severity: DoctorFindingSeverity;
  riskLevel: DoctorFindingRisk;
  requiresApproval: boolean;
  autoFixable: boolean;
  title: string;
  detail: string;
  suggestedFix: string;
  codeExcerpt?: string;
}

export interface DoctorCodeScanResult {
  ok: boolean;
  scannedAtMs: number;
  isServerless: boolean;
  filesScanned: number;
  linesScanned: number;
  durationMs: number;
  typecheckRan: boolean;
  typecheckPassed: boolean | null;
  typecheckErrorCount: number;
  findings: DoctorCodeFinding[];
  envChecks: Array<{ name: string; present: boolean; requiredFor: string }>;
  configChecks: Array<{ file: string; exists: boolean; valid: boolean; note: string }>;
  summary: string;
}

export interface DoctorCommandResult {
  ran: boolean;
  passed: boolean | null;
  durationMs: number;
  errorCount: number;
  summary: string;
  details: string[];
}

export interface DoctorVerificationResult {
  passed: boolean;
  checkedAtMs: number;
  runtime: 'node' | 'serverless';
  typecheck: DoctorCommandResult;
  build: DoctorCommandResult;
  endpoints: Array<{
    path: string;
    status: number | null;
    ok: boolean;
    latencyMs: number;
    note: string;
  }>;
  firestore: {
    reachable: boolean;
    status: number | null;
    latencyMs: number;
    note: string;
  };
  summary: string;
}

export interface DoctorRepairProposal {
  repairId: string;
  findingId?: string;
  createdAtMs: number;
  updatedAtMs: number;
  status: DoctorRepairStatus;
  modeUsed?: DoctorRepairMode;
  triggeredByUid?: string;
  filePath: string;
  line: number;
  title: string;
  rootCause: string;
  repairPlan: string[];
  explanation: string;
  verificationHint: string;
  find: string;
  replace: string;
  riskLevel: DoctorFindingRisk;
  requiresApproval: boolean;
  modelUsed: string;
  backupId?: string;
  beforeVerification?: DoctorVerificationResult;
  afterVerification?: DoctorVerificationResult;
  resultNote?: string;
}

export interface DoctorFileBackupSummary {
  backupId: string;
  repairId: string;
  filePath: string;
  title: string;
  createdAtMs: number;
  rolledBackAtMs?: number;
  originalSha256: string;
  patchedSha256: string;
  sizeBytes: number;
}

export interface DoctorCycleStage {
  stage: 'SCAN' | 'DIAGNOSE' | 'BACKUP' | 'FIX' | 'BUILD' | 'TEST' | 'VERIFY';
  status: 'completed' | 'skipped' | 'warning' | 'failed';
  detail: string;
}

export interface DoctorAutonomousCycleResult {
  ok: boolean;
  mode: DoctorRepairMode;
  ranAtMs: number;
  durationMs: number;
  capabilities: DoctorEngineCapabilities;
  stages: DoctorCycleStage[];
  scan: DoctorCodeScanResult;
  beforeVerification: DoctorVerificationResult | null;
  afterVerification: DoctorVerificationResult | null;
  repairsAttempted: DoctorRepairProposal[];
  modifiedFiles: string[];
  verifiedFixedCount: number;
  awaitingApprovalCount: number;
  rolledBackCount: number;
  summary: string;
}

export interface DoctorBackupSummary {
  backupId: string;
  actionId: string;
  label: string;
  createdAtMs: number;
  rolledBackAtMs?: number;
  kind: 'ai_runtime' | 'alert_statuses';
  itemCount: number;
}

export interface ClientProbeCheck {
  moduleId: string;
  title: string;
  status: DoctorModuleStatus;
  latencyMs?: number;
  summary: string;
}

export interface SafeDoctorAction {
  actionId: string;
  label: string;
  description: string;
}

export interface DoctorDiagnosedIssue {
  title: string;
  severity: 'critical' | 'warning' | 'info';
  where: string;
  why: string;
  howToFixSteps: string[];
  recommendedSafeActionId?: string;
}

export interface AiDoctorDiagnosis {
  model: string;
  diagnosisSource?: 'gemini' | 'deterministic-fallback';
  latencyMs: number;
  healthScore?: number;
  report: {
    headline: string;
    plainExplanation: string;
    affectedModules: string[];
    likelyRootCause: string;
    issues?: DoctorDiagnosedIssue[];
    repairSteps: string[];
    proposedSafeActions: SafeDoctorAction[];
  };
}

export interface StoredDoctorReportSnapshot {
  reportId: string;
  createdAtMs: number;
  overallStatus: DoctorModuleStatus;
  summary: string;
  environment?: string;
  modules?: Array<{ moduleId: string; title: string; status: DoctorModuleStatus; summary: string }>;
}

export function redactTelemetryString(raw: unknown, maxLen = 520): string {
  let text = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw || '');
  text = text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z\-_]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/\bsk-[A-Za-z0-9\-_]{12,}/g, '[REDACTED_SECRET_KEY]')
    .replace(/(password|passwd|secret|private_key|apiKey|idToken|token)\s*[:=]\s*[^\s,;}"']+/gi, '$1=[REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/data:[^;]+;base64,[A-Za-z0-9+/=]{24,}/gi, '[REDACTED_DATA_URI]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 'Unspecified error';
  return text.length > maxLen ? `${text.slice(0, maxLen - 3)}...` : text;
}

const recentReportCache = new Map<string, number>();

export function reportClientErrorToDoctor(params: {
  source: DoctorAlertSource;
  severity?: DoctorAlertSeverity;
  moduleName: string;
  message: string;
  errorCode?: string;
  routeOrContext?: string;
}): void {
  if (typeof window === 'undefined') return;
  const user = auth.currentUser;
  if (!user) return; // Never trigger auth prompts or failed calls while signed out

  const ctx = String(params.routeOrContext || window.location?.hash || window.location?.pathname || '');
  // Strict anti-loop guard
  if (
    ctx.includes('/api/telemetry/error') ||
    ctx.includes('/api/doctor/') ||
    params.moduleName.includes('Telemetry')
  ) {
    return;
  }

  const safeMessage = redactTelemetryString(params.message, 520);
  const lowSafeMsg = safeMessage.toLowerCase();
  if (
    safeMessage.includes('Unexpected state (ID: da08)') ||
    safeMessage.includes('ResizeObserver loop') ||
    lowSafeMsg.includes('rate exceeded') ||
    lowSafeMsg.includes('429 rate limited') ||
    params.errorCode === 'HTTP_429'
  ) {
    return;
  }

  const dedupeKey = `${params.source}|${params.moduleName}|${params.errorCode || ''}|${safeMessage.slice(0, 80)}`;
  const now = Date.now();
  const lastAt = recentReportCache.get(dedupeKey) || 0;
  if (now - lastAt < 15_000) return;
  recentReportCache.set(dedupeKey, now);
  if (recentReportCache.size > 100) {
    const first = recentReportCache.keys().next().value;
    if (first) recentReportCache.delete(first);
  }

  void (async () => {
    try {
      const token = await user.getIdToken();
      if (!token) return;
      await fetch(resolveApiUrl('/api/telemetry/error'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source: params.source,
          severity: params.severity || 'medium',
          moduleName: params.moduleName.slice(0, 75),
          message: safeMessage,
          errorCode: params.errorCode ? String(params.errorCode).slice(0, 75) : undefined,
          routeOrContext: redactTelemetryString(ctx, 175),
        }),
      });
    } catch {
      // Never cascade telemetry errors
    }
  })();
}

let telemetryInitialized = false;

export function initAppDoctorTelemetry(): void {
  if (telemetryInitialized || typeof window === 'undefined') return;
  telemetryInitialized = true;

  window.addEventListener('error', (event) => {
    const rawMsg = event.error instanceof Error ? event.error.message : String(event.message || '');
    if (!rawMsg) return;
    const isFirebase = rawMsg.toLowerCase().includes('firestore') || rawMsg.toLowerCase().includes('firebase');
    reportClientErrorToDoctor({
      source: isFirebase ? 'firebase' : 'frontend',
      severity: 'high',
      moduleName: isFirebase ? 'Firebase Client SDK' : 'Browser Runtime Error',
      message: rawMsg,
      errorCode: event.lineno ? `LINE_${event.lineno}` : 'WINDOW_ERROR',
      routeOrContext: window.location?.hash || window.location?.pathname,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const rawMsg =
      event.reason instanceof Error
        ? event.reason.message
        : typeof event.reason === 'string'
          ? event.reason
          : JSON.stringify(event.reason || '');
    if (!rawMsg || rawMsg === '{}' || rawMsg.includes('AbortError')) return;
    const lower = rawMsg.toLowerCase();
    const source: DoctorAlertSource = lower.includes('firestore') || lower.includes('firebase')
      ? 'firebase'
      : lower.includes('/api/') || lower.includes('timed out')
        ? 'api'
        : 'frontend';
    reportClientErrorToDoctor({
      source,
      severity: source === 'api' ? 'medium' : 'high',
      moduleName: source === 'firebase' ? 'Firebase Async Promise' : 'Unhandled Promise Rejection',
      message: rawMsg,
      errorCode: 'UNHANDLED_REJECTION',
      routeOrContext: window.location?.hash || window.location?.pathname,
    });
  });
}

export async function runClientDoctorProbes(): Promise<ClientProbeCheck[]> {
  const checks: ClientProbeCheck[] = [];

  // 1. Browser / API Base Routing
  const resolved = resolveApiBaseUrl();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const packaged = isPackagedAppOrigin();
  checks.push({
    moduleId: 'client_routing',
    title: 'Client Network & API Routing',
    status: !isOnline || resolved.source === 'unconfigured_apk' ? 'critical' : 'healthy',
    summary: !isOnline
      ? 'Browser reports offline network state.'
      : resolved.source === 'unconfigured_apk'
        ? 'Packaged APK origin has no VITE_API_BASE_URL configured.'
        : `Online via ${resolved.source}${resolved.baseUrl ? ` (${resolved.baseUrl})` : ' (same-origin)'}${packaged ? ' [APK WebView]' : ''}.`,
  });

  // 2. Run independent live probes concurrently
  const probeApiHealth = async (): Promise<ClientProbeCheck> => {
    const t0 = performance.now();
    try {
      const res = await apiFetch('/api/health', { withAuth: false, timeoutMs: 6000, silent: true });
      const data = await parseApiJson<{ ok?: boolean; geminiConfigured?: boolean; runtime?: string }>(res);
      const ms = Math.round(performance.now() - t0);
      return {
        moduleId: 'client_api_health',
        title: 'Backend API /api/health',
        status: data?.ok ? (data.geminiConfigured ? (ms > 3000 ? 'warning' : 'healthy') : 'warning') : 'critical',
        latencyMs: ms,
        summary: data?.ok
          ? `Server responded in ${ms}ms (${data.runtime || 'node'}; Gemini key ${data.geminiConfigured ? 'ready' : 'missing'}).`
          : 'Backend health check returned non-ok status.',
      };
    } catch (err) {
      return {
        moduleId: 'client_api_health',
        title: 'Backend API /api/health',
        status: 'critical',
        latencyMs: Math.round(performance.now() - t0),
        summary: `Backend unreachable: ${redactTelemetryString(err, 180)}`,
      };
    }
  };

  const probeAuth = async (): Promise<ClientProbeCheck> => {
    const t0 = performance.now();
    try {
      const user = auth.currentUser;
      if (user) {
        await user.getIdToken(false);
      }
      const ms = Math.round(performance.now() - t0);
      return {
        moduleId: 'client_firebase_auth',
        title: 'Client Firebase Auth Session',
        status: user ? (ms > 2500 ? 'warning' : 'healthy') : 'warning',
        latencyMs: ms,
        summary: user
          ? `Signed-in session active; ID token ready in ${ms}ms.`
          : 'No signed-in Firebase user detected in client session.',
      };
    } catch (err) {
      return {
        moduleId: 'client_firebase_auth',
        title: 'Client Firebase Auth Session',
        status: 'critical',
        latencyMs: Math.round(performance.now() - t0),
        summary: `Client token check failed: ${redactTelemetryString(err, 180)}`,
      };
    }
  };

  const probeFirestore = async (): Promise<ClientProbeCheck> => {
    const t0 = performance.now();
    try {
      await getDoc(doc(db, 'app_config', 'branding'));
      const ms = Math.round(performance.now() - t0);
      return {
        moduleId: 'client_firestore_sdk',
        title: 'Client Firestore Real-Time SDK',
        status: ms > 3500 ? 'warning' : 'healthy',
        latencyMs: ms,
        summary: `Firestore Web SDK read completed in ${ms}ms.`,
      };
    } catch (err) {
      return {
        moduleId: 'client_firestore_sdk',
        title: 'Client Firestore Real-Time SDK',
        status: 'critical',
        latencyMs: Math.round(performance.now() - t0),
        summary: `Firestore Web SDK read failed: ${redactTelemetryString(err, 180)}`,
      };
    }
  };

  const probeBilling = async (): Promise<ClientProbeCheck> => {
    const t0 = performance.now();
    try {
      const hasUser = Boolean(auth.currentUser);
      const res = await apiFetch(hasUser ? '/api/billing/status' : '/api/billing/badges', {
        withAuth: hasUser,
        timeoutMs: 7000,
        silent: true,
      });
      await parseApiJson<Record<string, unknown>>(res);
      const ms = Math.round(performance.now() - t0);
      return {
        moduleId: 'client_billing_api',
        title: 'Billing & Badges API',
        status: ms > 3500 ? 'warning' : 'healthy',
        latencyMs: ms,
        summary: `Billing endpoints responded in ${ms}ms with no timeout.`,
      };
    } catch (err) {
      return {
        moduleId: 'client_billing_api',
        title: 'Billing & Badges API',
        status: 'critical',
        latencyMs: Math.round(performance.now() - t0),
        summary: `Billing endpoint probe failed: ${redactTelemetryString(err, 180)}`,
      };
    }
  };

  const probeAiConfig = async (): Promise<ClientProbeCheck> => {
    const t0 = performance.now();
    try {
      if (!auth.currentUser) {
        return {
          moduleId: 'client_ai_config',
          title: 'Public AI Status Endpoint',
          status: 'warning',
          latencyMs: 0,
          summary: 'Skipped AI status check because no signed-in Firebase session is active.',
        };
      }
      const res = await apiFetch('/api/ai/status', { withAuth: true, timeoutMs: 6000, silent: true });
      const data = await parseApiJson<{
        enabled?: boolean;
        aiSupportEnabled?: boolean;
        activeModel?: string;
      }>(res);
      const ms = Math.round(performance.now() - t0);
      const isEnabled = data?.enabled ?? data?.aiSupportEnabled;
      return {
        moduleId: 'client_ai_config',
        title: 'Public AI Status Endpoint',
        status: isEnabled === false ? 'warning' : 'healthy',
        latencyMs: ms,
        summary: `AI status ready in ${ms}ms (model: ${data?.activeModel || 'default'}, user chat: ${isEnabled === false ? 'paused' : 'enabled'}).`,
      };
    } catch (err) {
      return {
        moduleId: 'client_ai_config',
        title: 'Public AI Status Endpoint',
        status: 'warning',
        latencyMs: Math.round(performance.now() - t0),
        summary: `Public AI status check failed: ${redactTelemetryString(err, 180)}`,
      };
    }
  };

  const probePushSw = async (): Promise<ClientProbeCheck> => {
    const hasSwSupport = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
    const swReg = hasSwSupport ? await navigator.serviceWorker.getRegistration().catch(() => null) : null;
    const notifPerm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    return {
      moduleId: 'client_push_sw',
      title: 'Browser Service Worker & Notifications',
      status: !hasSwSupport
        ? 'warning'
        : !swReg?.active
          ? 'warning'
          : notifPerm === 'denied'
            ? 'warning'
            : 'healthy',
      summary: !hasSwSupport
        ? 'Service Worker API not supported in this browser/WebView.'
        : `SW: ${swReg?.active ? 'active' : 'not registered'} | Notification permission: ${notifPerm}.`,
    };
  };

  const probeVapid = async (): Promise<ClientProbeCheck> => {
    const t0 = performance.now();
    try {
      const res = await apiFetch('/api/push/vapid-public-key', {
        withAuth: false,
        timeoutMs: 6000,
        silent: true,
      });
      const vapidData = await parseApiJson<{ publicKey?: string }>(res);
      const ms = Math.round(performance.now() - t0);
      return {
        moduleId: 'client_vapid_endpoint',
        title: 'Public Push Endpoint Reachability',
        status: vapidData?.publicKey ? 'healthy' : 'warning',
        latencyMs: ms,
        summary: vapidData?.publicKey
          ? `VAPID public endpoint reachable in ${ms}ms.`
          : 'VAPID public endpoint responded without public key.',
      };
    } catch (err) {
      return {
        moduleId: 'client_vapid_endpoint',
        title: 'Public Push Endpoint Reachability',
        status: 'critical',
        latencyMs: Math.round(performance.now() - t0),
        summary: `Public push endpoint failed: ${redactTelemetryString(err, 180)}`,
      };
    }
  };

  const probeLocalStorage = async (): Promise<ClientProbeCheck> => {
    try {
      const testKey = '__nexus_doctor_probe__';
      localStorage.setItem(testKey, '1');
      localStorage.removeItem(testKey);
      let quotaText = 'LocalStorage writable';
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === 'number' && typeof est.quota === 'number' && est.quota > 0) {
          const pct = Math.round((est.usage / est.quota) * 100);
          quotaText = `LocalStorage & IndexedDB healthy (${pct}% browser quota used)`;
        }
      }
      return {
        moduleId: 'client_storage_quota',
        title: 'Browser Storage & Offline Cache',
        status: 'healthy',
        summary: quotaText,
      };
    } catch (err) {
      return {
        moduleId: 'client_storage_quota',
        title: 'Browser Storage & Offline Cache',
        status: 'warning',
        summary: `Browser storage restricted: ${redactTelemetryString(err, 160)}`,
      };
    }
  };

  const probeSpotify = async (): Promise<ClientProbeCheck> => {
    const t0 = performance.now();
    try {
      const res = await apiFetch('/api/spotify/status', {
        withAuth: true,
        timeoutMs: 6000,
        silent: true,
      });
      const data = await parseApiJson<{ configured?: boolean; connected?: boolean; callbackUrl?: string }>(res);
      const ms = Math.round(performance.now() - t0);
      return {
        moduleId: 'client_spotify_status',
        title: 'Spotify API & OAuth Status',
        status: data?.configured ? 'healthy' : 'warning',
        latencyMs: ms,
        summary: data?.configured
          ? `Configured (${data.connected ? 'user linked' : 'ready to link'}) in ${ms}ms.`
          : `Missing SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET on server (${ms}ms).`,
      };
    } catch (err) {
      return {
        moduleId: 'client_spotify_status',
        title: 'Spotify API & OAuth Status',
        status: 'warning',
        latencyMs: Math.round(performance.now() - t0),
        summary: `Spotify status probe failed: ${redactTelemetryString(err, 160)}`,
      };
    }
  };

  const probeAi360 = async (): Promise<ClientProbeCheck> => {
    const t0 = performance.now();
    try {
      const res = await apiFetch('/api/ai360/public-config', {
        withAuth: false,
        timeoutMs: 6000,
        silent: true,
      });
      const data = await parseApiJson<{ emergencyAiShutdown?: boolean; modules?: Record<string, boolean> }>(res);
      const ms = Math.round(performance.now() - t0);
      const enabledCount = data?.modules
        ? Object.values(data.modules).filter(Boolean).length
        : 0;
      const totalCount = data?.modules ? Object.keys(data.modules).length : 0;
      return {
        moduleId: 'client_ai360_config',
        title: 'AI 360 Control Center',
        status: data?.emergencyAiShutdown ? 'warning' : 'healthy',
        latencyMs: ms,
        summary: data?.emergencyAiShutdown
          ? `AI 360 Emergency Shutdown is ACTIVE (${ms}ms).`
          : `Active in ${ms}ms (${enabledCount}/${totalCount || 13} AI modules enabled).`,
      };
    } catch (err) {
      return {
        moduleId: 'client_ai360_config',
        title: 'AI 360 Control Center',
        status: 'warning',
        latencyMs: Math.round(performance.now() - t0),
        summary: `AI 360 probe failed: ${redactTelemetryString(err, 160)}`,
      };
    }
  };

  const parallelResults = await Promise.all([
    probeApiHealth(),
    probeAuth(),
    probeFirestore(),
    probeBilling(),
    probeAiConfig(),
    probeAi360(),
    probeSpotify(),
    probePushSw(),
    probeVapid(),
    probeLocalStorage(),
  ]);

  checks.push(...parallelResults);
  return checks;
}

export async function fetchDoctorAuditReport(opts?: {
  probeAi?: boolean;
  saveSnapshot?: boolean;
}): Promise<DoctorAuditReport> {
  const qs = new URLSearchParams();
  if (opts?.probeAi) qs.set('probeAi', '1');
  if (opts?.saveSnapshot) qs.set('save', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiFetch(`/api/doctor/audit${suffix}`, {
    method: 'GET',
    withAuth: true,
    timeoutMs: opts?.probeAi ? 25_000 : 16_000,
  });
  return parseApiJson<DoctorAuditReport>(res, 'Unable to run AI Doctor system audit.');
}

export async function fetchDoctorAlerts(): Promise<AppDoctorAlertRecord[]> {
  const res = await apiFetch('/api/doctor/alerts', {
    method: 'GET',
    withAuth: true,
    timeoutMs: 12_000,
  });
  const data = await parseApiJson<{ ok: boolean; alerts?: AppDoctorAlertRecord[] }>(
    res,
    'Unable to load diagnostic alerts.'
  );
  return Array.isArray(data.alerts) ? data.alerts : [];
}

export async function updateDoctorAlertStatus(
  alertId: string,
  status: DoctorAlertStatus
): Promise<AppDoctorAlertRecord> {
  const res = await apiFetch(`/api/doctor/alerts/${encodeURIComponent(alertId)}/status`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ status }),
    timeoutMs: 10_000,
  });
  const data = await parseApiJson<{ ok: boolean; alert: AppDoctorAlertRecord }>(
    res,
    'Unable to update diagnostic alert status.'
  );
  return data.alert;
}

export async function requestAiDoctorAnalysis(params: {
  question?: string;
  focusAlertId?: string;
  focusModuleId?: string;
  clientSummary?: string;
  clientProbes?: ClientProbeCheck[];
  language?: DoctorLanguagePreference;
}): Promise<AiDoctorDiagnosis> {
  const res = await apiFetch('/api/doctor/ai-analyze', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
    timeoutMs: 45_000,
  });
  return parseApiJson<AiDoctorDiagnosis>(res, 'AI Doctor analysis failed.');
}

export async function applySafeDoctorAction(actionId: string): Promise<{
  ok: boolean;
  actionId: string;
  backupId?: string;
  summary: string;
}> {
  const res = await apiFetch('/api/doctor/apply-action', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ actionId, confirmed: true }),
    timeoutMs: 15_000,
  });
  return parseApiJson<{ ok: boolean; actionId: string; backupId?: string; summary: string }>(
    res,
    'Failed to execute safe diagnostic action.'
  );
}

export async function fetchDoctorConfig(): Promise<DoctorMonitoringConfig> {
  const res = await apiFetch('/api/doctor/config', {
    method: 'GET',
    withAuth: true,
    timeoutMs: 10_000,
  });
  const data = await parseApiJson<{ ok: boolean; config: DoctorMonitoringConfig }>(
    res,
    'Unable to load AI Doctor monitoring settings.'
  );
  return data.config;
}

export async function saveDoctorConfig(
  patch: Partial<Omit<DoctorMonitoringConfig, 'updatedAtMs'>>
): Promise<DoctorMonitoringConfig> {
  const res = await apiFetch('/api/doctor/config', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(patch),
    timeoutMs: 10_000,
  });
  const data = await parseApiJson<{ ok: boolean; config: DoctorMonitoringConfig }>(
    res,
    'Unable to save AI Doctor monitoring settings.'
  );
  return data.config;
}

export async function fetchDoctorBackups(): Promise<DoctorBackupSummary[]> {
  const res = await apiFetch('/api/doctor/backups', {
    method: 'GET',
    withAuth: true,
    timeoutMs: 10_000,
  });
  const data = await parseApiJson<{ ok: boolean; backups?: DoctorBackupSummary[] }>(
    res,
    'Unable to load diagnostic backups.'
  );
  return Array.isArray(data.backups) ? data.backups : [];
}

export async function rollbackDoctorBackup(backupId: string): Promise<{
  ok: boolean;
  backupId: string;
  summary: string;
}> {
  const res = await apiFetch('/api/doctor/rollback', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ backupId, confirmed: true }),
    timeoutMs: 15_000,
  });
  return parseApiJson<{ ok: boolean; backupId: string; summary: string }>(
    res,
    'Failed to roll back backup snapshot.'
  );
}

export async function fetchRecentDoctorSnapshots(): Promise<StoredDoctorReportSnapshot[]> {
  try {
    const q = query(
      collection(db, 'app_doctor_reports'),
      orderBy('createdAtMs', 'desc'),
      limit(8)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StoredDoctorReportSnapshot);
  } catch {
    return [];
  }
}

export async function fetchDoctorEngineCapabilities(): Promise<DoctorEngineCapabilities> {
  const res = await apiFetch('/api/doctor/engine/capabilities', {
    method: 'GET',
    withAuth: true,
    timeoutMs: 10_000,
  });
  const data = await parseApiJson<{ ok: boolean; capabilities: DoctorEngineCapabilities }>(
    res,
    'Unable to inspect repair engine capabilities.'
  );
  return data.capabilities;
}

export async function runDoctorCodeScan(opts?: {
  runTypecheck?: boolean;
}): Promise<DoctorCodeScanResult> {
  const res = await apiFetch('/api/doctor/code-scan', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ runTypecheck: opts?.runTypecheck !== false }),
    timeoutMs: 90_000,
  });
  return parseApiJson<DoctorCodeScanResult>(res, 'Full codebase scan failed.');
}

export async function runDoctorVerification(opts?: {
  includeBuild?: boolean;
}): Promise<DoctorVerificationResult> {
  const res = await apiFetch('/api/doctor/verify', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ includeBuild: opts?.includeBuild === true }),
    timeoutMs: opts?.includeBuild ? 120_000 : 75_000,
  });
  const data = await parseApiJson<{ ok: boolean; verification: DoctorVerificationResult }>(
    res,
    'Verification suite failed.'
  );
  return data.verification;
}

export async function proposeDoctorSourceRepair(
  finding: DoctorCodeFinding
): Promise<DoctorRepairProposal> {
  const res = await apiFetch('/api/doctor/propose-repair', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ finding }),
    timeoutMs: 60_000,
  });
  const data = await parseApiJson<{ ok: boolean; proposal: DoctorRepairProposal }>(
    res,
    'Unable to generate AI source repair patch.'
  );
  return data.proposal;
}

export async function applyDoctorSourceRepair(params: {
  repairId: string;
  mode: DoctorRepairMode;
  confirmed: boolean;
  autoRollbackOnFailure: boolean;
  runBuildAfter?: boolean;
}): Promise<DoctorRepairProposal> {
  const res = await apiFetch('/api/doctor/apply-repair', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
    timeoutMs: params.runBuildAfter ? 150_000 : 90_000,
  });
  const data = await parseApiJson<{ ok: boolean; repair: DoctorRepairProposal }>(
    res,
    'Failed to apply source repair patch.'
  );
  return data.repair;
}

export async function runDoctorAutonomousCycle(params: {
  mode: DoctorRepairMode;
  includeBuild?: boolean;
  autoRollbackOnFailure: boolean;
  maxAutoFixes?: number;
}): Promise<DoctorAutonomousCycleResult> {
  const res = await apiFetch('/api/doctor/autonomous-cycle', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
    timeoutMs: 180_000,
  });
  return parseApiJson<DoctorAutonomousCycleResult>(res, 'Autonomous repair cycle failed.');
}

export async function fetchDoctorRepairHistory(): Promise<{
  repairs: DoctorRepairProposal[];
  fileBackups: DoctorFileBackupSummary[];
}> {
  const res = await apiFetch('/api/doctor/history', {
    method: 'GET',
    withAuth: true,
    timeoutMs: 12_000,
  });
  const data = await parseApiJson<{
    ok: boolean;
    repairs?: DoctorRepairProposal[];
    fileBackups?: DoctorFileBackupSummary[];
  }>(res, 'Unable to load repair history.');
  return {
    repairs: Array.isArray(data.repairs) ? data.repairs : [],
    fileBackups: Array.isArray(data.fileBackups) ? data.fileBackups : [],
  };
}

export async function rollbackDoctorFileBackup(backupId: string): Promise<{
  ok: boolean;
  backupId: string;
  filePath: string;
  verification: DoctorVerificationResult;
  summary: string;
}> {
  const res = await apiFetch('/api/doctor/engine/rollback', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ backupId, confirmed: true }),
    timeoutMs: 90_000,
  });
  return parseApiJson<{
    ok: boolean;
    backupId: string;
    filePath: string;
    verification: DoctorVerificationResult;
    summary: string;
  }>(res, 'Failed to roll back file backup.');
}
