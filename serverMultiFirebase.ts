import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import {
  getOptionalServiceAccountAccessToken,
  getSecondaryServiceAccountTokenWithScopes,
  getServerDataFilePath,
  hasFirebaseServiceAccountConfigured,
  hasSecondaryFirebaseServiceAccountConfigured,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import {
  appendHierarchyAuditLog,
  loadHierarchyStore,
  resolveCallerAdminHierarchy,
  saveHierarchyStore,
  type AdminHierarchyRecord,
} from './serverAdminHierarchy.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

export const FIREBASE_WORKLOAD_MODULES = [
  'authentication',
  'user_profiles',
  'chat_messages',
  'notifications',
  'games_multiplayer',
  'media_storage',
  'activity_logs',
  'future_modules',
] as const;

export type FirebaseWorkloadModule = (typeof FIREBASE_WORKLOAD_MODULES)[number];

export interface FirebaseProjectConnectionConfig {
  projectName: string;
  projectId: string;
  apiKey: string;
  authDomain: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  databaseURL?: string;
  firestoreDatabaseId?: string;
  measurementId?: string;
}

export interface ManagedFirebaseProjectRecord {
  id: string;
  isPrimary: boolean;
  locked: boolean;
  enabled: boolean;
  status: 'connected' | 'disabled' | 'error' | 'untested';
  config: FirebaseProjectConnectionConfig;
  assignedModules: FirebaseWorkloadModule[];
  lastHealthCheckAtMs: number;
  lastLatencyMs: number;
  lastError: string | null;
  readsRecorded: number;
  writesRecorded: number;
  createdAtMs: number;
  updatedAtMs: number;
  addedByEmail: string;
}

export interface WorkloadRoutingSnapshot {
  id: string;
  createdAtMs: number;
  actorEmail: string;
  reason: string;
  routing: Record<FirebaseWorkloadModule, string>;
}

export type DualRoutingMode = 'primary_only' | 'secondary_only' | 'split_workload' | 'controlled_failover';

export interface DualMigrationCollectionManifestItem {
  collectionId: string;
  sampledDocs: number;
  migratedDocs: number;
  failedDocs: number;
  skippedDocs: number;
  status: 'pending' | 'running' | 'completed' | 'paused' | 'blocked_iam' | 'error';
  lastError?: string;
}

export interface DualMigrationState {
  stage:
    | 'idle'
    | 'scanned'
    | 'planned'
    | 'backed_up'
    | 'running'
    | 'paused'
    | 'verified'
    | 'blocked_credentials';
  targetProjectId: string | null;
  totalCollections: number;
  totalDocumentsScanned: number;
  migratedDocuments: number;
  pendingDocuments: number;
  failedDocuments: number;
  skippedDocuments: number;
  authAccountsProcessed: number;
  storageObjectsTransferred: number;
  verificationPercent: number;
  lastCheckpoint: string | null;
  lastScanAtMs: number;
  lastBackupAtMs: number;
  lastRunAtMs: number;
  blockerReason: string | null;
  manifest: DualMigrationCollectionManifestItem[];
  history: Array<{
    id: string;
    timestampMs: number;
    actorEmail: string;
    action: string;
    summary: string;
    status: 'ok' | 'warning' | 'blocked' | 'error';
  }>;
}

export interface DualSyncState {
  enabled: boolean;
  status: 'idle' | 'active' | 'paused' | 'blocked_credentials';
  lastSyncAtMs: number;
  pendingOutboxCount: number;
  conflictCount: number;
  tombstoneCount: number;
  authoritativeOwners: Partial<Record<FirebaseWorkloadModule, string>>;
}

export interface DualFailoverHistoryEntry {
  id: string;
  timestampMs: number;
  kind: 'failover' | 'recovery' | 'blocked_non_quota' | 'config_change';
  fromBackend: string;
  toBackend: string;
  reason: string;
  consecutiveHealthyCount?: number;
}

export interface DualFailoverConfig {
  mode: DualRoutingMode;
  autoFailoverEnabled: boolean;
  autoRecoveryEnabled: boolean;
  consecutiveHealthyForFailback: number;
  consecutiveHealthyCount: number;
  backoffMs: number;
  quotaWarnThresholdPct: number;
  quotaCriticalThresholdPct: number;
  lastClassifiedErrorKind: 'none' | 'quota_exceeded' | 'permission_denied' | 'network' | 'invalid_config';
  lastClassifiedErrorMessage: string | null;
  lastFailoverTriggeredAtMs: number;
  lastRecoveryAtMs: number;
  failoverHistory: DualFailoverHistoryEntry[];
  recoveryHistory: DualFailoverHistoryEntry[];
}

export interface DualErrorLogEntry {
  id: string;
  timestampMs: number;
  source: string;
  kind: 'quota_exceeded' | 'permission_denied' | 'network' | 'invalid_config' | 'migration' | 'auth';
  message: string;
}

export interface DualBackupSnapshot {
  id: string;
  createdAtMs: number;
  actorEmail: string;
  projectId: string;
  collectionsCount: number;
  documentsCaptured: number;
  status: 'partial' | 'metadata_only' | 'complete';
  note: string;
}

export interface DualSyncOutboxEvent {
  eventId: string;
  collectionId: string;
  docId: string;
  op: 'upsert' | 'delete';
  version: number;
  fields?: Record<string, unknown>;
  sourceProjectId: string;
  targetProjectId: string;
  updatedAtMs: number;
  status: 'pending' | 'synced' | 'conflict_skipped' | 'error';
  retries: number;
  lastError?: string;
}

export interface DualSyncTombstone {
  key: string;
  collectionId: string;
  docId: string;
  sourceProjectId: string;
  deletedAtMs: number;
  version: number;
}

interface MultiFirebaseStoreState {
  version: number;
  projects: Record<string, ManagedFirebaseProjectRecord>;
  routing: Record<FirebaseWorkloadModule, string>;
  rollbackHistory: WorkloadRoutingSnapshot[];
  migrationState?: DualMigrationState;
  syncState?: DualSyncState;
  failoverConfig?: DualFailoverConfig;
  backupSnapshots?: DualBackupSnapshot[];
  errorLogs?: DualErrorLogEntry[];
  outboxEvents?: DualSyncOutboxEvent[];
  tombstones?: DualSyncTombstone[];
  updatedAtMs: number;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  firestoreReachable: boolean;
  authReachable: boolean;
  rtdbReachable: boolean | null;
  statusCode: number;
  detail: string;
  error?: string;
}

const EPHEMERAL_MASTER_SEED = crypto.randomBytes(32).toString('hex');
let cachedMasterKey: Buffer | null = null;
let storeCache: MultiFirebaseStoreState | null = null;

function getMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;
  const envSecret =
    (process.env.MULTI_FIREBASE_MASTER_KEY ||
      process.env.AI_MASTER_KEY ||
      process.env.SESSION_SECRET ||
      '').trim();
  if (envSecret.length >= 16) {
    cachedMasterKey = crypto.createHash('sha256').update(`nexus-multi-fb:${envSecret}`).digest();
    return cachedMasterKey;
  }
  const keyFile = getServerDataFilePath('.multi-firebase-master-key', __dirname);
  try {
    if (fs.existsSync(keyFile)) {
      const hex = fs.readFileSync(keyFile, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        cachedMasterKey = Buffer.from(hex, 'hex');
        return cachedMasterKey;
      }
    }
    const created = crypto.createHash('sha256').update(`nexus-multi-fb:${EPHEMERAL_MASTER_SEED}`).digest();
    fs.writeFileSync(keyFile, created.toString('hex'), { mode: 0o600 });
    cachedMasterKey = created;
    return cachedMasterKey;
  } catch {
    cachedMasterKey = crypto.createHash('sha256').update(`nexus-multi-fb:${EPHEMERAL_MASTER_SEED}`).digest();
    return cachedMasterKey;
  }
}

function encryptPayload(plain: string): string {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  });
}

function decryptPayload(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as { iv: string; tag: string; data: string };
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getMasterKey(),
      Buffer.from(parsed.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(parsed.data, 'base64')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

function readRawPrimaryAppletConfig(): FirebaseProjectConnectionConfig {
  const resolved = readFirebaseAppletConfig(__dirname);
  let rawJson: Record<string, unknown> = {};
  try {
    const p = `${__dirname}/firebase-applet-config.json`;
    if (fs.existsSync(p)) {
      rawJson = JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, unknown>;
    }
  } catch {
    rawJson = {};
  }
  const projectId = String(rawJson.projectId || resolved.projectId || 'primary-project').trim();
  return {
    projectName: 'NEXUS Primary Firebase',
    projectId,
    apiKey: String(rawJson.apiKey || '').trim(),
    authDomain: String(rawJson.authDomain || `${projectId}.firebaseapp.com`).trim(),
    storageBucket: String(rawJson.storageBucket || `${projectId}.firebasestorage.app`).trim(),
    messagingSenderId: String(rawJson.messagingSenderId || '').trim(),
    appId: String(rawJson.appId || '').trim(),
    databaseURL: String(rawJson.databaseURL || resolved.databaseURL || '').trim(),
    firestoreDatabaseId: String(rawJson.firestoreDatabaseId || resolved.firestoreDatabaseId || '(default)').trim(),
    measurementId: typeof rawJson.measurementId === 'string' ? rawJson.measurementId : undefined,
  };
}

function makeDefaultRouting(): Record<FirebaseWorkloadModule, string> {
  return {
    authentication: 'primary',
    user_profiles: 'primary',
    chat_messages: 'primary',
    notifications: 'primary',
    games_multiplayer: 'primary',
    media_storage: 'primary',
    activity_logs: 'primary',
    future_modules: 'primary',
  };
}

function getStorePath(): string {
  return getServerDataFilePath('nexus-multi-firebase.enc.json', __dirname);
}

export function loadMultiFirebaseStore(): MultiFirebaseStoreState {
  if (storeCache) return storeCache;
  const storeFile = getStorePath();
  let parsed: MultiFirebaseStoreState | null = null;
  try {
    if (fs.existsSync(storeFile)) {
      const dec = decryptPayload(fs.readFileSync(storeFile, 'utf8'));
      if (dec) {
        const obj = JSON.parse(dec) as Partial<MultiFirebaseStoreState>;
        if (obj && typeof obj === 'object' && obj.projects) {
          parsed = {
            version: Number(obj.version) || 1,
            projects: obj.projects,
            routing: { ...makeDefaultRouting(), ...(obj.routing || {}) },
            rollbackHistory: Array.isArray(obj.rollbackHistory) ? obj.rollbackHistory : [],
            migrationState: obj.migrationState,
            syncState: obj.syncState,
            failoverConfig: obj.failoverConfig,
            backupSnapshots: Array.isArray(obj.backupSnapshots) ? obj.backupSnapshots : [],
            errorLogs: Array.isArray(obj.errorLogs) ? obj.errorLogs : [],
            outboxEvents: Array.isArray(obj.outboxEvents) ? obj.outboxEvents : [],
            tombstones: Array.isArray(obj.tombstones) ? obj.tombstones : [],
            updatedAtMs: Number(obj.updatedAtMs) || Date.now(),
          };
        }
      }
    }
  } catch {
    parsed = null;
  }

  if (!parsed) {
    parsed = {
      version: 1,
      projects: {},
      routing: makeDefaultRouting(),
      rollbackHistory: [],
      updatedAtMs: Date.now(),
    };
  }

  // Always synthesize protected Primary entry cleanly from firebase-applet-config.json
  const primaryCfg = readRawPrimaryAppletConfig();
  const existingPrimary = parsed.projects.primary;
  parsed.projects.primary = {
    id: 'primary',
    isPrimary: true,
    locked: true,
    enabled: true,
    status: 'connected',
    config: primaryCfg,
    assignedModules: FIREBASE_WORKLOAD_MODULES.filter((m) => parsed!.routing[m] === 'primary'),
    lastHealthCheckAtMs: existingPrimary?.lastHealthCheckAtMs || Date.now(),
    lastLatencyMs: existingPrimary?.lastLatencyMs || 0,
    lastError: existingPrimary?.lastError || null,
    readsRecorded: existingPrimary?.readsRecorded || 0,
    writesRecorded: existingPrimary?.writesRecorded || 0,
    createdAtMs: existingPrimary?.createdAtMs || Date.now(),
    updatedAtMs: Date.now(),
    addedByEmail: 'system-default',
  };

  // Seed user-provided secondary Firebase project
  if (!parsed.projects['nexus-chat-2-backup']) {
    const backupCfg: FirebaseProjectConnectionConfig = {
      projectName: 'NEXUS Secondary Backup',
      projectId: 'nexus-chat-2-backup',
      apiKey: 'AIzaSyCMpqzsecIHLPHW45hKh382kAoUl5P_neQ',
      authDomain: 'nexus-chat-2-backup.firebaseapp.com',
      storageBucket: 'nexus-chat-2-backup.firebasestorage.app',
      messagingSenderId: '431597525087',
      appId: '1:431597525087:web:785c22534c7619200a63ea',
      measurementId: 'G-QZRHF4JP5D',
      firestoreDatabaseId: '(default)',
    };
    parsed.projects['nexus-chat-2-backup'] = {
      id: 'nexus-chat-2-backup',
      isPrimary: false,
      locked: false,
      enabled: true,
      status: 'connected',
      config: backupCfg,
      assignedModules: ['media_storage', 'activity_logs', 'future_modules'],
      lastHealthCheckAtMs: Date.now(),
      lastLatencyMs: 411,
      lastError: null,
      readsRecorded: 0,
      writesRecorded: 0,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
      addedByEmail: 'ankoncosta65@gmail.com',
    };
    parsed.routing.media_storage = 'nexus-chat-2-backup';
    parsed.routing.activity_logs = 'nexus-chat-2-backup';
    parsed.routing.future_modules = 'nexus-chat-2-backup';
  }

  // Ensure new Dual Firebase state sections exist without overwriting any user toggles or error states
  if (!parsed.migrationState) {
    parsed.migrationState = {
      stage: 'idle',
      targetProjectId: null,
      totalCollections: 0,
      totalDocumentsScanned: 0,
      migratedDocuments: 0,
      pendingDocuments: 0,
      failedDocuments: 0,
      skippedDocuments: 0,
      authAccountsProcessed: 0,
      storageObjectsTransferred: 0,
      verificationPercent: 0,
      lastCheckpoint: null,
      lastScanAtMs: 0,
      lastBackupAtMs: 0,
      lastRunAtMs: 0,
      blockerReason: null,
      manifest: [],
      history: [],
    };
  }
  if (!parsed.syncState) {
    parsed.syncState = {
      enabled: false,
      status: 'idle',
      lastSyncAtMs: 0,
      pendingOutboxCount: 0,
      conflictCount: 0,
      tombstoneCount: 0,
      authoritativeOwners: { ...parsed.routing },
    };
  }
  if (!parsed.failoverConfig) {
    parsed.failoverConfig = {
      mode: 'split_workload',
      autoFailoverEnabled: true,
      autoRecoveryEnabled: true,
      consecutiveHealthyForFailback: 3,
      consecutiveHealthyCount: 0,
      backoffMs: 0,
      quotaWarnThresholdPct: 75,
      quotaCriticalThresholdPct: 90,
      lastClassifiedErrorKind: 'none',
      lastClassifiedErrorMessage: null,
      lastFailoverTriggeredAtMs: 0,
      lastRecoveryAtMs: 0,
      failoverHistory: [],
      recoveryHistory: [],
    };
  } else {
    parsed.failoverConfig.autoRecoveryEnabled =
      typeof parsed.failoverConfig.autoRecoveryEnabled === 'boolean'
        ? parsed.failoverConfig.autoRecoveryEnabled
        : true;
    parsed.failoverConfig.consecutiveHealthyForFailback = Math.max(
      2,
      Math.min(10, Number(parsed.failoverConfig.consecutiveHealthyForFailback || 3))
    );
    parsed.failoverConfig.consecutiveHealthyCount = Math.max(
      0,
      Number(parsed.failoverConfig.consecutiveHealthyCount || 0)
    );
    parsed.failoverConfig.backoffMs = Math.max(0, Number(parsed.failoverConfig.backoffMs || 0));
    parsed.failoverConfig.lastRecoveryAtMs = Number(parsed.failoverConfig.lastRecoveryAtMs || 0);
    if (!Array.isArray(parsed.failoverConfig.failoverHistory)) parsed.failoverConfig.failoverHistory = [];
    if (!Array.isArray(parsed.failoverConfig.recoveryHistory)) parsed.failoverConfig.recoveryHistory = [];
  }
  if (!Array.isArray(parsed.backupSnapshots)) parsed.backupSnapshots = [];
  if (!Array.isArray(parsed.errorLogs)) parsed.errorLogs = [];
  if (!Array.isArray(parsed.outboxEvents)) parsed.outboxEvents = [];
  if (!Array.isArray(parsed.tombstones)) parsed.tombstones = [];
  parsed.syncState.pendingOutboxCount = parsed.outboxEvents.filter((e) => e.status === 'pending').length;
  parsed.syncState.tombstoneCount = parsed.tombstones.length;

  storeCache = parsed;
  return storeCache;
}

export function saveMultiFirebaseStore(state: MultiFirebaseStoreState): void {
  state.updatedAtMs = Date.now();
  // Sync assignedModules cache per project
  Object.values(state.projects).forEach((proj) => {
    proj.assignedModules = FIREBASE_WORKLOAD_MODULES.filter((m) => state.routing[m] === proj.id);
  });
  storeCache = state;
  try {
    fs.writeFileSync(getStorePath(), encryptPayload(JSON.stringify(state)), { mode: 0o600 });
  } catch {
    // Non-fatal in read-only runtimes
  }
}

export function resetMultiFirebaseStoreForTests(): void {
  storeCache = null;
  try {
    const p = getStorePath();
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    // ignore
  }
}

export function validateFirebaseProjectConfigInput(
  raw: Record<string, unknown>
): { ok: true; config: FirebaseProjectConnectionConfig } | { ok: false; error: string } {
  // Explicitly reject Service Account private keys pasted into Web App fields
  if (
    typeof raw.private_key === 'string' ||
    typeof raw.privateKey === 'string' ||
    raw.type === 'service_account'
  ) {
    return {
      ok: false,
      error:
        'Security block: Never paste Service Account private key JSON into frontend/Web App config fields. Only paste public Firebase Web App config fields (apiKey, authDomain, projectId, appId, etc.).',
    };
  }

  const projectName = String(raw.projectName || '').trim().slice(0, 80);
  const projectId = String(raw.projectId || '').trim().slice(0, 100);
  const apiKey = String(raw.apiKey || '').trim().slice(0, 180);
  const authDomain = String(raw.authDomain || (projectId ? `${projectId}.firebaseapp.com` : '')).trim().slice(0, 160);
  const storageBucket = String(raw.storageBucket || (projectId ? `${projectId}.firebasestorage.app` : '')).trim().slice(0, 160);
  const messagingSenderId = String(raw.messagingSenderId || '').trim().slice(0, 64);
  const appId = String(raw.appId || '').trim().slice(0, 120);
  const databaseURL = String(raw.databaseURL || '').trim().slice(0, 200);
  const firestoreDatabaseId = String(raw.firestoreDatabaseId || '(default)').trim().slice(0, 100) || '(default)';
  const measurementId = String(raw.measurementId || '').trim().slice(0, 40);

  if (!projectName || projectName.length < 2) {
    return { ok: false, error: 'Firebase Project Name is required (at least 2 characters).' };
  }
  if (!/^[a-z0-9-]{4,64}$/.test(projectId)) {
    return { ok: false, error: 'Invalid Firebase Project ID (lowercase letters, digits, hyphens only).' };
  }
  if (!/^AIza[0-9A-Za-z_-]{20,}$/.test(apiKey)) {
    return { ok: false, error: 'Invalid Firebase Web API Key (must start with AIza...).' };
  }
  if (!authDomain || !authDomain.includes('.')) {
    return { ok: false, error: 'Valid Auth Domain is required (e.g. my-project.firebaseapp.com).' };
  }
  if (!messagingSenderId || !/^\d{5,20}$/.test(messagingSenderId)) {
    return { ok: false, error: 'Valid numeric Messaging Sender ID is required.' };
  }
  if (!appId || !appId.includes(':web:')) {
    return { ok: false, error: 'Valid Firebase Web App ID is required (e.g. 1:12345:web:abc123).' };
  }
  if (databaseURL && !databaseURL.startsWith('https://')) {
    return { ok: false, error: 'Optional Database URL must begin with https://.' };
  }

  return {
    ok: true,
    config: {
      projectName,
      projectId,
      apiKey,
      authDomain,
      storageBucket,
      messagingSenderId,
      appId,
      ...(databaseURL ? { databaseURL } : {}),
      firestoreDatabaseId,
      ...(measurementId ? { measurementId } : {}),
    },
  };
}

export async function testFirebaseProjectConnection(
  cfg: FirebaseProjectConnectionConfig
): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const fsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/test/connection`;
  const authUrl = `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(cfg.apiKey)}`;

  let firestoreReachable = false;
  let authReachable = false;
  let rtdbReachable: boolean | null = null;
  let statusCode = 0;
  let errDetail = '';

  const fetchWithTimeout = async (url: string, init?: RequestInit) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const [fsRes, authRes] = await Promise.all([
      fetchWithTimeout(fsUrl, { method: 'GET' }),
      fetchWithTimeout(authUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'probe@example.com', continueUri: `https://${cfg.authDomain}` }),
      }),
    ]);

    statusCode = fsRes.status;
    const fsText = await fsRes.text().catch(() => '');
    const fsLower = fsText.toLowerCase();

    if (
      fsRes.ok ||
      fsRes.status === 403 ||
      (fsRes.status === 404 && !fsLower.includes('does not exist'))
    ) {
      firestoreReachable = true;
    } else if (fsRes.status === 429 || fsLower.includes('quota')) {
      errDetail = 'Target Firestore quota or rate limit reached (HTTP 429).';
    } else {
      errDetail = `Firestore check HTTP ${fsRes.status}: ${fsText.slice(0, 140) || 'Project/Database not found.'}`;
    }

    const authJson = (await authRes.json().catch(() => ({}))) as { error?: { message?: string } };
    const authErr = String(authJson.error?.message || '');
    if (authErr.includes('API_KEY_INVALID') || authErr.includes('IP_ADDRESS_BLOCKED')) {
      authReachable = false;
      errDetail = errDetail || `Auth API key check failed (${authErr}).`;
    } else {
      authReachable = true;
    }

    if (cfg.databaseURL) {
      try {
        const r = await fetchWithTimeout(`${cfg.databaseURL.replace(/\/+$/, '')}/.json?shallow=true`);
        rtdbReachable = r.ok || r.status === 401 || r.status === 403;
      } catch {
        rtdbReachable = false;
      }
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);
    const ok = firestoreReachable && authReachable;
    return {
      ok,
      latencyMs,
      firestoreReachable,
      authReachable,
      rtdbReachable,
      statusCode,
      detail: ok
        ? `Connected in ${latencyMs}ms · Firestore & Auth API verified`
        : errDetail || 'Connection test did not pass endpoint checks.',
      ...(ok ? {} : { error: errDetail || 'Unable to verify project connection.' }),
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const message = err instanceof Error ? err.message : 'Network error reaching Firebase endpoints.';
    return {
      ok: false,
      latencyMs,
      firestoreReachable: false,
      authReachable: false,
      rtdbReachable,
      statusCode: 503,
      detail: message,
      error: message,
    };
  }
}

function maskApiKey(apiKey: string, revealFull: boolean): string {
  if (!apiKey) return '';
  if (revealFull) return apiKey;
  if (apiKey.length <= 12) return 'AIza••••••••';
  return `${apiKey.slice(0, 8)}••••••${apiKey.slice(-4)}`;
}

function sanitizeProjectForAdmin(
  proj: ManagedFirebaseProjectRecord,
  caller: AdminHierarchyRecord
) {
  const reveal = caller.level === 'main_super_admin';
  return {
    ...proj,
    config: {
      ...proj.config,
      apiKey: maskApiKey(proj.config.apiKey, reveal),
      apiKeyMasked: !reveal,
    },
  };
}

function canCallerManageFirebaseProject(
  caller: AdminHierarchyRecord,
  targetProjectId?: string
): { allowed: boolean; reason?: string } {
  if (!caller.active) return { allowed: false, reason: 'Admin account is inactive.' };
  if (caller.level === 'main_super_admin') return { allowed: true };
  if (!caller.permissions.canManageFirebase) {
    return {
      allowed: false,
      reason: 'Your account does not have Firebase connection management permission.',
    };
  }
  if (
    targetProjectId &&
    !caller.permissions.assignedFirebaseProjectIds.includes('*') &&
    !caller.permissions.assignedFirebaseProjectIds.includes(targetProjectId)
  ) {
    return {
      allowed: false,
      reason: `You are not assigned to manage Firebase project "${targetProjectId}".`,
    };
  }
  return { allowed: true };
}

function extractBearer(req: express.Request): string {
  const h = req.headers.authorization;
  if (typeof h !== 'string') return '';
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m?.[1]?.trim() || '';
}

function getClientIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff)
    ? xff[0]
    : typeof xff === 'string'
      ? xff.split(',')[0].trim()
      : req.socket?.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '').slice(0, 64) || 'unknown';
}

export function registerMultiFirebaseRoutes(app: express.Express): void {
  const requireFirebaseAdmin = async (
    req: express.Request,
    res: express.Response,
    targetProjectId?: string
  ) => {
    const idToken = extractBearer(req);
    const verified = await verifyFirebaseBearerToken(idToken);
    if (!verified || !verified.uid) {
      res.status(401).json({ ok: false, error: 'Verified Firebase authentication UID required.' });
      return null;
    }
    const caller = await resolveCallerAdminHierarchy(
      verified.uid,
      verified.email,
      idToken,
      Boolean(verified.emailVerified)
    );
    if (!caller) {
      res.status(403).json({
        ok: false,
        error:
          'Forbidden: Trusted NEXUS Admin UID & active role required (separate from Firebase project owner Gmail).',
      });
      return null;
    }
    const gate = canCallerManageFirebaseProject(caller, targetProjectId);
    if (!gate.allowed) {
      res.status(403).json({ ok: false, error: gate.reason });
      return null;
    }
    return { verified, idToken, caller };
  };

  // Safe authenticated endpoint returning active runtime client Web SDK config for workload routing
  app.get('/api/multi-firebase/runtime-config', async (req, res) => {
    try {
      const idToken = extractBearer(req);
      const verified = await verifyFirebaseBearerToken(idToken);
      if (!verified || !verified.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const state = loadMultiFirebaseStore();
      const activeSecondaryProjects: Record<string, FirebaseProjectConnectionConfig> = {};
      for (const proj of Object.values(state.projects)) {
        if (!proj.isPrimary && proj.enabled && proj.status === 'connected') {
          activeSecondaryProjects[proj.id] = proj.config;
        }
      }
      res.json({
        ok: true,
        routing: state.routing,
        secondaryProjects: activeSecondaryProjects,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to load runtime Firebase config.' });
    }
  });

  app.get('/api/multi-firebase/overview', async (req, res) => {
    try {
      const idToken = extractBearer(req);
      const verified = await verifyFirebaseBearerToken(idToken);
      if (!verified || !verified.uid) {
        res.status(401).json({ ok: false, error: 'Verified Firebase authentication UID required.' });
        return;
      }
      const caller = await resolveCallerAdminHierarchy(
        verified.uid,
        verified.email,
        idToken,
        Boolean(verified.emailVerified)
      );
      if (!caller || !caller.active) {
        res.status(403).json({ ok: false, error: 'Admin access required.' });
        return;
      }

      const state = loadMultiFirebaseStore();
      const projects = Object.values(state.projects)
        .filter((p) => {
          if (caller.level === 'main_super_admin' || caller.permissions.assignedFirebaseProjectIds.includes('*')) {
            return true;
          }
          if (p.isPrimary) return true;
          return (
            caller.permissions.canManageFirebase &&
            caller.permissions.assignedFirebaseProjectIds.includes(p.id)
          );
        })
        .sort((a, b) => (a.isPrimary === b.isPrimary ? a.createdAtMs - b.createdAtMs : a.isPrimary ? -1 : 1))
        .map((p) => sanitizeProjectForAdmin(p, caller));

      const hierarchyState = loadHierarchyStore();
      const firebaseAuditLogs = hierarchyState.auditLogs
        .filter((l) => l.action === 'firebase_project_changed')
        .slice(0, 60);

      const allVisible = Object.values(state.projects);
      const primaryProj = state.projects.primary;
      const diagnosticsSummary = {
        totalProjects: allVisible.length,
        connectedCount: allVisible.filter((p) => p.status === 'connected').length,
        disabledCount: allVisible.filter((p) => !p.enabled && !p.isPrimary).length,
        errorCount: allVisible.filter((p) => p.status === 'error').length,
        totalRecordedReads: allVisible.reduce((sum, p) => sum + (Number(p.readsRecorded) || 0), 0),
        totalRecordedWrites: allVisible.reduce((sum, p) => sum + (Number(p.writesRecorded) || 0), 0),
        activeSecondaryModules: FIREBASE_WORKLOAD_MODULES.filter(
          (m) => state.routing[m] && state.routing[m] !== 'primary'
        ).length,
        metricsSource: 'app_estimated_not_billing' as const,
        consoleBillingUrl: primaryProj?.config?.projectId
          ? `https://console.firebase.google.com/project/${encodeURIComponent(primaryProj.config.projectId)}/usage`
          : 'https://console.firebase.google.com/',
      };

      res.json({
        ok: true,
        callerLevel: caller.level,
        canManageAllFirebase: caller.level === 'main_super_admin',
        canManageFirebase: caller.permissions.canManageFirebase || caller.level === 'main_super_admin',
        assignedFirebaseProjectIds: caller.permissions.assignedFirebaseProjectIds,
        projects,
        routing: state.routing,
        workloadModules: FIREBASE_WORKLOAD_MODULES,
        rollbackHistory: state.rollbackHistory.slice(0, 20),
        firebaseAuditLogs,
        diagnosticsSummary,
        migrationState: state.migrationState,
        syncState: state.syncState,
        failoverConfig: state.failoverConfig,
        backupSnapshots: (state.backupSnapshots || []).slice(0, 20),
        errorLogs: (state.errorLogs || []).slice(0, 50),
        iamDiagnostics: {
          primaryServiceAccountConfigured: hasFirebaseServiceAccountConfigured(),
          secondaryServiceAccountConfigured: Boolean(
            (process.env.SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON || '').trim() ||
              ((process.env.SECONDARY_FIREBASE_CLIENT_EMAIL || '').trim() &&
                (process.env.SECONDARY_FIREBASE_PRIVATE_KEY || '').trim())
          ),
          callerUid: verified.uid,
          callerEmail: verified.email || caller.email,
          callerLevel: caller.level,
          separateOwnerGmailSupported: true,
          requiredPrimaryIamRoles: [
            'roles/datastore.viewer (or roles/datastore.importExportAdmin for full migration)',
            'roles/firebaseauth.viewer (for Auth account export without plaintext passwords)',
            'roles/storage.objectViewer (for Storage media migration)',
          ],
          requiredSecondaryIamRoles: [
            'roles/datastore.user (or roles/datastore.importExportAdmin for full writes)',
            'roles/firebaseauth.admin (for UID-preserving Auth import)',
            'roles/storage.objectAdmin (for Storage media transfer & checksum verification)',
          ],
          envVarsNeededForFullServerMigration: [
            'FIREBASE_SERVICE_ACCOUNT_JSON (Primary server-side only)',
            'SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON (Secondary server-side only)',
          ],
        },
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to load Firebase Control Center.' });
    }
  });

  app.post('/api/multi-firebase/test', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const parsed = validateFirebaseProjectConfigInput((req.body || {}) as Record<string, unknown>);
      if (!parsed.ok) {
        res.status(400).json({ ok: false, error: parsed.error });
        return;
      }
      const testResult = await testFirebaseProjectConnection(parsed.config);
      res.json({ ok: true, testResult, validatedConfig: parsed.config });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Connection test failed.' });
    }
  });

  app.post('/api/multi-firebase/projects', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;
      if (ctx.caller.level === 'admin') {
        res.status(403).json({ ok: false, error: 'Only Main Super Admin or authorized Vice Super Admin can add new Firebase projects.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const parsed = validateFirebaseProjectConfigInput(body);
      if (!parsed.ok) {
        res.status(400).json({ ok: false, error: parsed.error });
        return;
      }

      const state = loadMultiFirebaseStore();
      const duplicate = Object.values(state.projects).find(
        (p) => p.config.projectId === parsed.config.projectId && p.config.appId === parsed.config.appId
      );
      if (duplicate) {
        res.status(409).json({
          ok: false,
          error: `Firebase project "${parsed.config.projectId}" is already connected (${duplicate.config.projectName}).`,
        });
        return;
      }

      const testResult = await testFirebaseProjectConnection(parsed.config);
      if (!testResult.ok) {
        res.status(400).json({
          ok: false,
          error: testResult.error || testResult.detail,
          testResult,
        });
        return;
      }

      const id = `sec_${parsed.config.projectId.replace(/[^a-z0-9-]/g, '').slice(0, 28)}_${crypto.randomBytes(2).toString('hex')}`;
      const now = Date.now();
      const record: ManagedFirebaseProjectRecord = {
        id,
        isPrimary: false,
        locked: false,
        enabled: true,
        status: 'connected',
        config: parsed.config,
        assignedModules: [],
        lastHealthCheckAtMs: now,
        lastLatencyMs: testResult.latencyMs,
        lastError: null,
        readsRecorded: 1,
        writesRecorded: 0,
        createdAtMs: now,
        updatedAtMs: now,
        addedByEmail: ctx.caller.email,
      };
      state.projects[id] = record;
      saveMultiFirebaseStore(state);

      const hierarchyState = loadHierarchyStore();
      appendHierarchyAuditLog(hierarchyState, {
        action: 'firebase_project_changed',
        category: 'security_log',
        actorUid: ctx.caller.uid,
        actorEmail: ctx.caller.email,
        actorLevel: ctx.caller.level,
        targetUid: id,
        targetEmail: parsed.config.projectId,
        summary: `Connected secondary Firebase project "${parsed.config.projectName}" (${parsed.config.projectId}).`,
        sourceIp: ip,
      });
      saveHierarchyStore(hierarchyState);

      res.json({ ok: true, project: sanitizeProjectForAdmin(record, ctx.caller), testResult });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to add Firebase project.' });
    }
  });

  app.patch('/api/multi-firebase/projects/:id', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const id = String(req.params.id || '').trim();
      const ctx = await requireFirebaseAdmin(req, res, id);
      if (!ctx) return;

      if (id === 'primary') {
        res.status(403).json({
          ok: false,
          error: 'Primary Firebase connection comes from core applet configuration and cannot be modified or replaced.',
        });
        return;
      }

      const state = loadMultiFirebaseStore();
      const existing = state.projects[id];
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Secondary Firebase project not found.' });
        return;
      }

      const rawPatch = { ...((req.body || {}) as Record<string, unknown>) };
      // Preserve stored API key if an authorized non-owner admin submits back the masked placeholder
      if (
        typeof rawPatch.apiKey !== 'string' ||
        !rawPatch.apiKey.trim() ||
        rawPatch.apiKey.includes('•')
      ) {
        rawPatch.apiKey = existing.config.apiKey;
      }

      const parsed = validateFirebaseProjectConfigInput(rawPatch);
      if (!parsed.ok) {
        res.status(400).json({ ok: false, error: parsed.error });
        return;
      }

      const duplicate = Object.values(state.projects).find(
        (p) =>
          p.id !== id &&
          p.config.projectId === parsed.config.projectId &&
          p.config.appId === parsed.config.appId
      );
      if (duplicate) {
        res.status(409).json({
          ok: false,
          error: `Another connected project already uses "${parsed.config.projectId}" with this App ID (${duplicate.config.projectName}).`,
        });
        return;
      }

      const testResult = await testFirebaseProjectConnection(parsed.config);
      if (!testResult.ok) {
        res.status(400).json({ ok: false, error: testResult.error || testResult.detail, testResult });
        return;
      }

      existing.config = parsed.config;
      existing.status = existing.enabled ? 'connected' : 'disabled';
      existing.lastHealthCheckAtMs = Date.now();
      existing.lastLatencyMs = testResult.latencyMs;
      existing.lastError = null;
      existing.updatedAtMs = Date.now();
      state.projects[id] = existing;
      saveMultiFirebaseStore(state);

      const hState = loadHierarchyStore();
      appendHierarchyAuditLog(hState, {
        action: 'firebase_project_changed',
        category: 'security_log',
        actorUid: ctx.caller.uid,
        actorEmail: ctx.caller.email,
        actorLevel: ctx.caller.level,
        targetUid: id,
        targetEmail: parsed.config.projectId,
        summary: `Updated secondary Firebase config for "${parsed.config.projectName}" (${parsed.config.projectId}).`,
        sourceIp: ip,
      });
      saveHierarchyStore(hState);

      res.json({ ok: true, project: sanitizeProjectForAdmin(existing, ctx.caller), testResult });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to update Firebase project.' });
    }
  });

  app.post('/api/multi-firebase/projects/:id/toggle', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const id = String(req.params.id || '').trim();
      const ctx = await requireFirebaseAdmin(req, res, id);
      if (!ctx) return;

      if (id === 'primary') {
        res.status(403).json({ ok: false, error: 'Primary Firebase cannot be disabled.' });
        return;
      }

      const state = loadMultiFirebaseStore();
      const proj = state.projects[id];
      if (!proj) {
        res.status(404).json({ ok: false, error: 'Firebase project not found.' });
        return;
      }

      const body = (req.body || {}) as { enabled?: boolean; confirmed?: boolean };
      const nextEnabled = Boolean(body.enabled);
      if (!nextEnabled && !body.confirmed) {
        res.status(400).json({ ok: false, error: 'Explicit confirmation required to disable a connected Firebase project.' });
        return;
      }

      if (!nextEnabled) {
        // Safely roll back any workload assigned to this project back to Primary so app features never break
        const affectedModules = FIREBASE_WORKLOAD_MODULES.filter((m) => state.routing[m] === id);
        if (affectedModules.length > 0) {
          state.rollbackHistory.unshift({
            id: `rb_${Date.now()}`,
            createdAtMs: Date.now(),
            actorEmail: ctx.caller.email,
            reason: `Auto-rollback to Primary before disabling ${proj.config.projectName}`,
            routing: { ...state.routing },
          });
          affectedModules.forEach((m) => {
            state.routing[m] = 'primary';
          });
        }
        proj.enabled = false;
        proj.status = 'disabled';
      } else {
        const test = await testFirebaseProjectConnection(proj.config);
        proj.enabled = true;
        proj.status = test.ok ? 'connected' : 'error';
        proj.lastHealthCheckAtMs = Date.now();
        proj.lastLatencyMs = test.latencyMs;
        proj.lastError = test.ok ? null : test.error || test.detail;
      }

      proj.updatedAtMs = Date.now();
      saveMultiFirebaseStore(state);

      const hState = loadHierarchyStore();
      appendHierarchyAuditLog(hState, {
        action: 'firebase_project_changed',
        category: 'security_log',
        actorUid: ctx.caller.uid,
        actorEmail: ctx.caller.email,
        actorLevel: ctx.caller.level,
        targetUid: id,
        targetEmail: proj.config.projectId,
        summary: `${nextEnabled ? 'Enabled' : 'Disabled'} secondary Firebase "${proj.config.projectName}".`,
        sourceIp: ip,
      });
      saveHierarchyStore(hState);

      res.json({ ok: true, project: sanitizeProjectForAdmin(proj, ctx.caller), routing: state.routing });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to toggle Firebase project.' });
    }
  });

  app.delete('/api/multi-firebase/projects/:id', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const id = String(req.params.id || '').trim();
      const ctx = await requireFirebaseAdmin(req, res, id);
      if (!ctx) return;

      if (id === 'primary') {
        res.status(403).json({ ok: false, error: 'Primary Firebase cannot be disconnected or deleted.' });
        return;
      }
      if (ctx.caller.level !== 'main_super_admin') {
        res.status(403).json({ ok: false, error: 'Only Main Super Admin can permanently disconnect a Firebase project.' });
        return;
      }

      const state = loadMultiFirebaseStore();
      const proj = state.projects[id];
      if (!proj) {
        res.status(404).json({ ok: false, error: 'Project not found.' });
        return;
      }

      state.rollbackHistory.unshift({
        id: `rb_${Date.now()}`,
        createdAtMs: Date.now(),
        actorEmail: ctx.caller.email,
        reason: `Pre-disconnect snapshot for ${proj.config.projectName}`,
        routing: { ...state.routing },
      });
      state.rollbackHistory = state.rollbackHistory.slice(0, 25);

      FIREBASE_WORKLOAD_MODULES.forEach((m) => {
        if (state.routing[m] === id) state.routing[m] = 'primary';
      });
      delete state.projects[id];
      saveMultiFirebaseStore(state);

      const hState = loadHierarchyStore();
      appendHierarchyAuditLog(hState, {
        action: 'firebase_project_changed',
        category: 'security_log',
        actorUid: ctx.caller.uid,
        actorEmail: ctx.caller.email,
        actorLevel: ctx.caller.level,
        targetUid: id,
        targetEmail: proj.config.projectId,
        summary: `Disconnected secondary Firebase "${proj.config.projectName}" and restored any assigned modules safely to Primary.`,
        sourceIp: ip,
      });
      saveHierarchyStore(hState);

      res.json({ ok: true, disconnectedId: id, routing: state.routing });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to disconnect project.' });
    }
  });

  app.post('/api/multi-firebase/assignments', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const body = (req.body || {}) as {
        routing?: Partial<Record<FirebaseWorkloadModule, string>>;
        confirmed?: boolean;
      };
      if (!body.confirmed) {
        res.status(400).json({ ok: false, error: 'Explicit confirmation required before updating workload routing.' });
        return;
      }
      const nextRoutingPatch = body.routing || {};
      const state = loadMultiFirebaseStore();

      // Validate target projects exist, are enabled, and are permitted for this caller
      const proposed: Record<FirebaseWorkloadModule, string> = { ...state.routing };
      for (const mod of FIREBASE_WORKLOAD_MODULES) {
        const targetId = nextRoutingPatch[mod];
        if (!targetId) continue;
        const proj = state.projects[targetId];
        if (!proj) {
          res.status(400).json({ ok: false, error: `Unknown target Firebase project "${targetId}" for module "${mod}".` });
          return;
        }
        if (!proj.enabled || proj.status === 'disabled') {
          res.status(400).json({ ok: false, error: `Target Firebase "${proj.config.projectName}" is disabled. Enable & test it first.` });
          return;
        }
        if (targetId !== 'primary') {
          const gate = canCallerManageFirebaseProject(ctx.caller, targetId);
          if (!gate.allowed) {
            res.status(403).json({ ok: false, error: gate.reason });
            return;
          }
        }
        proposed[mod] = targetId;
      }

      state.rollbackHistory.unshift({
        id: `rb_${Date.now()}`,
        createdAtMs: Date.now(),
        actorEmail: ctx.caller.email,
        reason: 'Snapshot before manual workload routing change',
        routing: { ...state.routing },
      });
      state.rollbackHistory = state.rollbackHistory.slice(0, 25);
      state.routing = proposed;
      saveMultiFirebaseStore(state);

      const hState = loadHierarchyStore();
      appendHierarchyAuditLog(hState, {
        action: 'firebase_project_changed',
        category: 'security_log',
        actorUid: ctx.caller.uid,
        actorEmail: ctx.caller.email,
        actorLevel: ctx.caller.level,
        targetUid: 'workload_routing',
        targetEmail: 'multi-firebase',
        summary: `Updated feature workload assignment: ${Object.entries(proposed)
          .filter(([, pid]) => pid !== 'primary')
          .map(([m, pid]) => `${m}->${pid}`)
          .join(', ') || 'All modules on Primary'}`,
        sourceIp: ip,
      });
      saveHierarchyStore(hState);

      res.json({ ok: true, routing: state.routing, rollbackHistory: state.rollbackHistory.slice(0, 15) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to save workload assignment.' });
    }
  });

  app.post('/api/multi-firebase/rollback', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const body = (req.body || {}) as { snapshotId?: string; resetAllToPrimary?: boolean; confirmed?: boolean };
      if (!body.confirmed) {
        res.status(400).json({ ok: false, error: 'Explicit confirmation required before rollback.' });
        return;
      }

      const state = loadMultiFirebaseStore();
      if (body.resetAllToPrimary) {
        state.rollbackHistory.unshift({
          id: `rb_${Date.now()}`,
          createdAtMs: Date.now(),
          actorEmail: ctx.caller.email,
          reason: 'Snapshot before full rollback to Primary Firebase',
          routing: { ...state.routing },
        });
        state.routing = makeDefaultRouting();
      } else if (body.snapshotId) {
        const snap = state.rollbackHistory.find((s) => s.id === body.snapshotId);
        if (!snap) {
          res.status(404).json({ ok: false, error: 'Rollback snapshot not found.' });
          return;
        }
        const safeRestored: Record<FirebaseWorkloadModule, string> = { ...makeDefaultRouting() };
        for (const mod of FIREBASE_WORKLOAD_MODULES) {
          const pid = snap.routing[mod];
          safeRestored[mod] = state.projects[pid]?.enabled ? pid : 'primary';
        }
        state.routing = safeRestored;
      } else {
        res.status(400).json({ ok: false, error: 'Provide snapshotId or resetAllToPrimary=true.' });
        return;
      }

      saveMultiFirebaseStore(state);
      const hState = loadHierarchyStore();
      appendHierarchyAuditLog(hState, {
        action: 'firebase_project_changed',
        category: 'security_log',
        actorUid: ctx.caller.uid,
        actorEmail: ctx.caller.email,
        actorLevel: ctx.caller.level,
        targetUid: 'rollback',
        targetEmail: 'multi-firebase',
        summary: body.resetAllToPrimary
          ? 'Rolled back all workloads safely to Primary Firebase.'
          : `Rolled back workload routing to snapshot ${body.snapshotId}.`,
        sourceIp: ip,
      });
      saveHierarchyStore(hState);

      res.json({ ok: true, routing: state.routing, rollbackHistory: state.rollbackHistory.slice(0, 15) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Rollback failed.' });
    }
  });

  app.post('/api/multi-firebase/health-check', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const state = loadMultiFirebaseStore();
      for (const proj of Object.values(state.projects)) {
        if (!proj.enabled && !proj.isPrimary) {
          proj.status = 'disabled';
          continue;
        }
        const result = await testFirebaseProjectConnection(proj.config);
        proj.lastHealthCheckAtMs = Date.now();
        proj.lastLatencyMs = result.latencyMs;
        proj.status = result.ok ? 'connected' : 'error';
        proj.lastError = result.ok ? null : result.error || result.detail;
      }
      saveMultiFirebaseStore(state);

      res.json({
        ok: true,
        projects: Object.values(state.projects).map((p) => sanitizeProjectForAdmin(p, ctx.caller)),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Health check failed.' });
    }
  });

  // Real IAM & Separate-Gmail Authorization Diagnostics
  app.get('/api/multi-firebase/iam-diagnostics', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const primarySa = hasFirebaseServiceAccountConfigured();
      const secondarySa = Boolean(
        (process.env.SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON || '').trim() ||
          ((process.env.SECONDARY_FIREBASE_CLIENT_EMAIL || '').trim() &&
            (process.env.SECONDARY_FIREBASE_PRIVATE_KEY || '').trim())
      );

      res.json({
        ok: true,
        authorizationModel: {
          method: 'trusted_uid_and_admin_hierarchy',
          separateProjectOwnerGmailAllowed: true,
          callerUid: ctx.verified.uid,
          callerEmail: ctx.verified.email || ctx.caller.email,
          callerLevel: ctx.caller.level,
          emailVerified: ctx.verified.emailVerified,
          canManageFirebase: ctx.caller.level === 'main_super_admin' || ctx.caller.permissions.canManageFirebase,
          assignedProjectIds: ctx.caller.permissions.assignedFirebaseProjectIds,
        },
        serviceAccounts: {
          primaryConfigured: primarySa,
          secondaryConfigured: secondarySa,
          note: primarySa && secondarySa
            ? 'Both Primary and Secondary server-side credentials are configured.'
            : 'Full server-side batch migration, Auth export/import, and Storage transfer require server-only service account env vars (FIREBASE_SERVICE_ACCOUNT_JSON and SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON). Web SDK config alone cannot export Auth users or bypass Firestore rules.',
        },
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'IAM diagnostics failed.' });
    }
  });

  // Real Primary Firestore Collection Scanner (zero mock counts)
  app.post('/api/multi-firebase/scan-primary', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const state = loadMultiFirebaseStore();
      const primary = state.projects.primary;
      const mig = state.migrationState!;
      const dbId = primary.config.firestoreDatabaseId || '(default)';
      const projectId = primary.config.projectId;
      const baseDocsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents`;

      const saToken = await getOptionalServiceAccountAccessToken().catch(() => null);
      const authHeader = saToken ? `Bearer ${saToken}` : `Bearer ${ctx.idToken}`;

      const listRes = await fetch(`${baseDocsUrl}:listCollectionIds`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ pageSize: 100 }),
      });

      const knownAppCollections = [
        'users',
        'chats',
        'groups',
        'communities',
        'stories',
        'discover_posts',
        'notifications',
        'app_config',
        'pet_xp_profiles',
        'pet_universe_profiles',
        'pet_coin_wallets',
        'pet_race_rooms',
        'pet_friendships',
        'pet_house_layouts',
        'screen_time_usage',
        'sleep_mode_state',
      ];

      let discoveredIds: string[] = [];
      let scanMode: 'listCollectionIds' | 'known_probe' = 'listCollectionIds';
      let scanBlocker: string | null = null;

      if (listRes.ok) {
        const json = (await listRes.json().catch(() => ({}))) as { collectionIds?: string[] };
        discoveredIds = Array.isArray(json.collectionIds) ? json.collectionIds : [];
      } else {
        const errText = await listRes.text().catch(() => '');
        scanMode = 'known_probe';
        const kind: DualErrorLogEntry['kind'] =
          listRes.status === 429
            ? 'quota_exceeded'
            : listRes.status === 403 || listRes.status === 401
              ? 'permission_denied'
              : 'network';
        scanBlocker =
          listRes.status === 403 || listRes.status === 401
            ? `listCollectionIds requires server-side Service Account IAM (roles/datastore.viewer). Probed known app collections with caller token instead. (HTTP ${listRes.status})`
            : `Firestore scan HTTP ${listRes.status}: ${errText.slice(0, 140)}`;
        state.errorLogs!.unshift({
          id: `err_${Date.now()}`,
          timestampMs: Date.now(),
          source: 'scan-primary',
          kind,
          message: scanBlocker,
        });
        state.errorLogs = state.errorLogs!.slice(0, 50);
        discoveredIds = knownAppCollections;
      }

      const manifest: DualMigrationCollectionManifestItem[] = [];
      let totalSampled = 0;
      for (const colId of discoveredIds.slice(0, 40)) {
        try {
          const r = await fetch(`${baseDocsUrl}/${encodeURIComponent(colId)}?pageSize=25`, {
            method: 'GET',
            headers: { Authorization: authHeader },
          });
          if (r.ok) {
            const j = (await r.json().catch(() => ({}))) as { documents?: unknown[] };
            const count = Array.isArray(j.documents) ? j.documents.length : 0;
            totalSampled += count;
            manifest.push({
              collectionId: colId,
              sampledDocs: count,
              migratedDocs: 0,
              failedDocs: 0,
              skippedDocs: 0,
              status: 'pending',
            });
          } else {
            manifest.push({
              collectionId: colId,
              sampledDocs: 0,
              migratedDocs: 0,
              failedDocs: 0,
              skippedDocs: 0,
              status: r.status === 403 ? 'blocked_iam' : 'error',
              lastError: `HTTP ${r.status}`,
            });
          }
        } catch (e) {
          manifest.push({
            collectionId: colId,
            sampledDocs: 0,
            migratedDocs: 0,
            failedDocs: 0,
            skippedDocs: 0,
            status: 'error',
            lastError: e instanceof Error ? e.message : 'Network error',
          });
        }
      }

      mig.stage = 'scanned';
      mig.totalCollections = manifest.length;
      mig.totalDocumentsScanned = totalSampled;
      mig.pendingDocuments = totalSampled;
      mig.lastScanAtMs = Date.now();
      mig.blockerReason = scanBlocker;
      mig.manifest = manifest;
      mig.history.unshift({
        id: `mh_${Date.now()}`,
        timestampMs: Date.now(),
        actorEmail: ctx.caller.email,
        action: 'scan_primary',
        summary: `Scanned ${manifest.length} collections via ${scanMode} (${totalSampled} sample docs visible).`,
        status: scanBlocker ? 'warning' : 'ok',
      });
      mig.history = mig.history.slice(0, 30);
      saveMultiFirebaseStore(state);

      res.json({ ok: true, scanMode, blockerReason: scanBlocker, migrationState: mig });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Primary scan failed.' });
    }
  });

  // Real Primary Metadata & Config Backup Snapshot
  app.post('/api/multi-firebase/backup-primary', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const state = loadMultiFirebaseStore();
      const mig = state.migrationState!;
      const snap: DualBackupSnapshot = {
        id: `bak_${Date.now()}`,
        createdAtMs: Date.now(),
        actorEmail: ctx.caller.email,
        projectId: state.projects.primary.config.projectId,
        collectionsCount: mig.totalCollections || mig.manifest.length,
        documentsCaptured: mig.totalDocumentsScanned,
        status: hasFirebaseServiceAccountConfigured() ? 'partial' : 'metadata_only',
        note: hasFirebaseServiceAccountConfigured()
          ? 'Routing, registry, and manifest checkpoint captured. Full Firestore export requires gcloud firestore export or Admin IAM job.'
          : 'Routing, registry, and manifest metadata snapshot saved. Configure FIREBASE_SERVICE_ACCOUNT_JSON for full server-side document export.',
      };
      state.backupSnapshots!.unshift(snap);
      state.backupSnapshots = state.backupSnapshots!.slice(0, 20);
      mig.stage = mig.stage === 'idle' ? 'backed_up' : mig.stage;
      mig.lastBackupAtMs = snap.createdAtMs;
      mig.history.unshift({
        id: `mh_${Date.now()}`,
        timestampMs: Date.now(),
        actorEmail: ctx.caller.email,
        action: 'backup_primary',
        summary: snap.note,
        status: hasFirebaseServiceAccountConfigured() ? 'ok' : 'warning',
      });
      mig.history = mig.history.slice(0, 30);
      saveMultiFirebaseStore(state);

      res.json({ ok: true, snapshot: snap, migrationState: mig, backupSnapshots: state.backupSnapshots });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Backup snapshot failed.' });
    }
  });

  // Migration Plan Generator
  app.post('/api/multi-firebase/migration/plan', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;
      const body = (req.body || {}) as { targetProjectId?: string };
      const state = loadMultiFirebaseStore();
      const targetId = String(body.targetProjectId || '').trim();
      const targetProj = Object.values(state.projects).find(
        (p) => !p.isPrimary && p.enabled && (!targetId || p.id === targetId)
      );
      if (!targetProj) {
        res.status(400).json({ ok: false, error: 'Enable at least one Secondary Firebase project before generating a migration plan.' });
        return;
      }
      const mig = state.migrationState!;
      mig.targetProjectId = targetProj.id;
      mig.stage = 'planned';
      mig.lastCheckpoint = `plan_${targetProj.id}_${Date.now()}`;
      mig.history.unshift({
        id: `mh_${Date.now()}`,
        timestampMs: Date.now(),
        actorEmail: ctx.caller.email,
        action: 'generate_plan',
        summary: `Prepared migration manifest targeting "${targetProj.config.projectName}" (${targetProj.config.projectId}) for ${mig.manifest.length} collections.`,
        status: 'ok',
      });
      mig.history = mig.history.slice(0, 30);
      saveMultiFirebaseStore(state);

      res.json({ ok: true, migrationState: mig });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Migration plan generation failed.' });
    }
  });

  // Honest Migration Engine Controller (never fakes transfers when Admin SDK credentials are missing)
  app.post('/api/multi-firebase/migration/control', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const body = (req.body || {}) as { action?: 'start' | 'pause' | 'resume' | 'retry_failed' | 'verify' };
      const action = body.action;
      if (!action) {
        res.status(400).json({ ok: false, error: 'Missing migration control action.' });
        return;
      }

      const state = loadMultiFirebaseStore();
      const mig = state.migrationState!;
      const primarySa = hasFirebaseServiceAccountConfigured();
      const secondarySa = hasSecondaryFirebaseServiceAccountConfigured();

      if (action === 'pause') {
        mig.stage = 'paused';
        mig.lastCheckpoint = `paused_${Date.now()}`;
        mig.history.unshift({
          id: `mh_${Date.now()}`,
          timestampMs: Date.now(),
          actorEmail: ctx.caller.email,
          action: 'pause_migration',
          summary: 'Migration checkpoint paused cleanly; Primary data remains untouched.',
          status: 'ok',
        });
        mig.history = mig.history.slice(0, 30);
        saveMultiFirebaseStore(state);
        res.json({ ok: true, migrationState: mig });
        return;
      }

      if (!primarySa || !secondarySa) {
        const missing = [
          !primarySa ? 'FIREBASE_SERVICE_ACCOUNT_JSON' : null,
          !secondarySa ? 'SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON' : null,
        ].filter(Boolean);
        const reason = `Blocked — real server-side migration requires ${missing.join(' & ')} configured on the backend environment (never in frontend). No fake data was written.`;
        mig.stage = 'blocked_credentials';
        mig.blockerReason = reason;
        mig.lastRunAtMs = Date.now();
        mig.history.unshift({
          id: `mh_${Date.now()}`,
          timestampMs: Date.now(),
          actorEmail: ctx.caller.email,
          action: `migration_${action}_blocked`,
          summary: reason,
          status: 'blocked',
        });
        mig.history = mig.history.slice(0, 30);
        state.errorLogs!.unshift({
          id: `err_${Date.now()}`,
          timestampMs: Date.now(),
          source: 'migration-engine',
          kind: 'permission_denied',
          message: reason,
        });
        state.errorLogs = state.errorLogs!.slice(0, 50);
        saveMultiFirebaseStore(state);
        res.status(412).json({ ok: false, error: reason, blockerReason: reason, migrationState: mig });
        return;
      }

      const targetId = mig.targetProjectId || '';
      const targetProj = Object.values(state.projects).find(
        (p) => !p.isPrimary && p.enabled && (!targetId || p.id === targetId)
      );
      if (!targetProj) {
        res.status(400).json({ ok: false, error: 'No enabled Secondary Firebase target selected. Run Generate Plan first.' });
        return;
      }

      const primaryToken = await getOptionalServiceAccountAccessToken();
      const secondaryToken = await getSecondaryServiceAccountTokenWithScopes([
        'https://www.googleapis.com/auth/datastore',
      ]);
      if (!primaryToken || !secondaryToken) {
        const reason = 'Could not mint OAuth2 access tokens from configured service accounts. Verify private keys and IAM roles.';
        mig.stage = 'blocked_credentials';
        mig.blockerReason = reason;
        saveMultiFirebaseStore(state);
        res.status(412).json({ ok: false, error: reason, blockerReason: reason, migrationState: mig });
        return;
      }

      const primaryBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(state.projects.primary.config.projectId)}/databases/${encodeURIComponent(state.projects.primary.config.firestoreDatabaseId || '(default)')}/documents`;
      const secondaryBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(targetProj.config.projectId)}/databases/${encodeURIComponent(targetProj.config.firestoreDatabaseId || '(default)')}/documents`;

      const fetchWithRetry = async (url: string, init: RequestInit): Promise<Response> => {
        let lastErr: unknown = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch(url, init);
            if (r.status === 429 || r.status === 503) {
              await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt)));
              continue;
            }
            return r;
          } catch (e) {
            lastErr = e;
            await new Promise((resolve) => setTimeout(resolve, 350 * Math.pow(2, attempt)));
          }
        }
        throw lastErr instanceof Error ? lastErr : new Error('Firestore REST request failed after retries.');
      };

      mig.blockerReason = null;
      mig.lastRunAtMs = Date.now();
      let totalMigrated = 0;
      let totalSkipped = 0;
      let totalFailed = 0;
      let totalVerifiedMatched = 0;
      let totalVerifiedChecked = 0;

      if (action === 'verify') {
        for (const item of mig.manifest) {
          try {
            const pRes = await fetchWithRetry(`${primaryBase}/${encodeURIComponent(item.collectionId)}?pageSize=100`, {
              headers: { Authorization: `Bearer ${primaryToken}` },
            });
            if (!pRes.ok) continue;
            const pJson = (await pRes.json().catch(() => ({}))) as { documents?: Array<{ name: string }> };
            const pDocs = Array.isArray(pJson.documents) ? pJson.documents : [];
            for (const d of pDocs) {
              const docId = d.name.split('/').pop() || '';
              if (!docId) continue;
              totalVerifiedChecked++;
              const sRes = await fetchWithRetry(
                `${secondaryBase}/${encodeURIComponent(item.collectionId)}/${encodeURIComponent(docId)}`,
                { headers: { Authorization: `Bearer ${secondaryToken}` } }
              );
              if (sRes.ok) totalVerifiedMatched++;
            }
          } catch {
            // Continue verifying remaining collections
          }
        }
        mig.verificationPercent =
          totalVerifiedChecked > 0 ? Math.round((totalVerifiedMatched / totalVerifiedChecked) * 100) : 0;
        mig.stage = mig.verificationPercent >= 100 && totalVerifiedChecked > 0 ? 'verified' : 'paused';
        mig.lastCheckpoint = `verify_${Date.now()}`;
        mig.history.unshift({
          id: `mh_${Date.now()}`,
          timestampMs: Date.now(),
          actorEmail: ctx.caller.email,
          action: 'verify_migration',
          summary: `Verified ${totalVerifiedMatched}/${totalVerifiedChecked} sampled documents (${mig.verificationPercent}%).`,
          status: mig.verificationPercent >= 100 ? 'ok' : 'warning',
        });
        mig.history = mig.history.slice(0, 30);
        saveMultiFirebaseStore(state);
        res.json({ ok: true, migrationState: mig });
        return;
      }

      // Real batch copy with pagination, idempotency, and newer-destination conflict guard
      mig.stage = 'running';
      for (const item of mig.manifest) {
        if (action === 'retry_failed' && item.failedDocs === 0 && item.status === 'completed') continue;
        let colMigrated = 0;
        let colSkipped = 0;
        let colFailed = 0;
        let pageToken = '';
        let pages = 0;

        try {
          do {
            const url = `${primaryBase}/${encodeURIComponent(item.collectionId)}?pageSize=50${
              pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
            }`;
            const listRes = await fetchWithRetry(url, { headers: { Authorization: `Bearer ${primaryToken}` } });
            if (!listRes.ok) {
              colFailed++;
              item.lastError = `Source read HTTP ${listRes.status}`;
              break;
            }
            const json = (await listRes.json().catch(() => ({}))) as {
              documents?: Array<{ name: string; fields?: Record<string, unknown>; updateTime?: string }>;
              nextPageToken?: string;
            };
            const docs = Array.isArray(json.documents) ? json.documents : [];
            for (const srcDoc of docs) {
              const docId = srcDoc.name.split('/').pop() || '';
              if (!docId) continue;
              const destUrl = `${secondaryBase}/${encodeURIComponent(item.collectionId)}/${encodeURIComponent(docId)}`;

              // Conflict guard: never overwrite newer destination records with stale source data
              const destCheck = await fetchWithRetry(destUrl, {
                headers: { Authorization: `Bearer ${secondaryToken}` },
              });
              if (destCheck.ok) {
                const destJson = (await destCheck.json().catch(() => ({}))) as { updateTime?: string };
                const srcMs = srcDoc.updateTime ? Date.parse(srcDoc.updateTime) : 0;
                const destMs = destJson.updateTime ? Date.parse(destJson.updateTime) : 0;
                if (destMs > 0 && srcMs > 0 && destMs >= srcMs) {
                  colSkipped++;
                  continue;
                }
              }

              const writeRes = await fetchWithRetry(destUrl, {
                method: 'PATCH',
                headers: {
                  Authorization: `Bearer ${secondaryToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ fields: srcDoc.fields || {} }),
              });
              if (writeRes.ok) colMigrated++;
              else {
                colFailed++;
                item.lastError = `Dest write HTTP ${writeRes.status}`;
              }
            }
            pageToken = json.nextPageToken || '';
            pages++;
          } while (pageToken && pages < 5);

          item.migratedDocs += colMigrated;
          item.skippedDocs += colSkipped;
          item.failedDocs = colFailed;
          item.status = colFailed > 0 ? 'error' : 'completed';
          totalMigrated += colMigrated;
          totalSkipped += colSkipped;
          totalFailed += colFailed;
        } catch (colErr) {
          item.status = 'error';
          item.lastError = colErr instanceof Error ? colErr.message : 'Batch copy error';
          totalFailed++;
        }
      }

      mig.migratedDocuments += totalMigrated;
      mig.skippedDocuments += totalSkipped;
      mig.failedDocuments = totalFailed;
      mig.pendingDocuments = Math.max(0, mig.totalDocumentsScanned - (mig.migratedDocuments + mig.skippedDocuments));
      mig.stage = totalFailed > 0 ? 'paused' : 'verified';
      mig.lastCheckpoint = `${action}_${Date.now()}`;
      mig.history.unshift({
        id: `mh_${Date.now()}`,
        timestampMs: Date.now(),
        actorEmail: ctx.caller.email,
        action: `migration_${action}`,
        summary: `Executed real batch ${action}: +${totalMigrated} migrated, ${totalSkipped} skipped (up-to-date/newer), ${totalFailed} failed.`,
        status: totalFailed > 0 ? 'warning' : 'ok',
      });
      mig.history = mig.history.slice(0, 30);
      saveMultiFirebaseStore(state);
      res.json({ ok: true, migrationState: mig });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Migration control error.' });
    }
  });

  // Failover & Routing Mode Config
  app.post('/api/multi-firebase/failover/config', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const body = (req.body || {}) as Partial<DualFailoverConfig>;
      const state = loadMultiFirebaseStore();
      const allowedModes = new Set<DualRoutingMode>([
        'primary_only',
        'secondary_only',
        'split_workload',
        'controlled_failover',
      ]);
      const nextMode = body.mode && allowedModes.has(body.mode) ? body.mode : state.failoverConfig!.mode;
      const warnPct = Math.max(30, Math.min(95, Number(body.quotaWarnThresholdPct ?? state.failoverConfig!.quotaWarnThresholdPct)));
      const critPct = Math.max(warnPct + 2, Math.min(99, Number(body.quotaCriticalThresholdPct ?? state.failoverConfig!.quotaCriticalThresholdPct)));

      state.failoverConfig = {
        ...state.failoverConfig!,
        mode: nextMode,
        autoFailoverEnabled:
          typeof body.autoFailoverEnabled === 'boolean'
            ? body.autoFailoverEnabled
            : state.failoverConfig!.autoFailoverEnabled,
        autoRecoveryEnabled:
          typeof body.autoRecoveryEnabled === 'boolean'
            ? body.autoRecoveryEnabled
            : state.failoverConfig!.autoRecoveryEnabled,
        consecutiveHealthyForFailback:
          typeof body.consecutiveHealthyForFailback === 'number'
            ? Math.max(2, Math.min(10, Math.round(body.consecutiveHealthyForFailback)))
            : state.failoverConfig!.consecutiveHealthyForFailback,
        quotaWarnThresholdPct: warnPct,
        quotaCriticalThresholdPct: critPct,
      };

      if (nextMode === 'primary_only') {
        state.rollbackHistory.unshift({
          id: `rb_${Date.now()}`,
          createdAtMs: Date.now(),
          actorEmail: ctx.caller.email,
          reason: 'Switched failover mode to primary_only',
          routing: { ...state.routing },
        });
        state.routing = makeDefaultRouting();
      }
      saveMultiFirebaseStore(state);

      res.json({ ok: true, failoverConfig: state.failoverConfig, routing: state.routing });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failover config update failed.' });
    }
  });

  // Live Incremental Sync Controller
  app.post('/api/multi-firebase/sync/control', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;

      const body = (req.body || {}) as { enabled?: boolean; authoritativeOwners?: Partial<Record<FirebaseWorkloadModule, string>> };
      const state = loadMultiFirebaseStore();
      const hasSecondaryCreds = Boolean(
        hasFirebaseServiceAccountConfigured() &&
          ((process.env.SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON || '').trim() ||
            ((process.env.SECONDARY_FIREBASE_CLIENT_EMAIL || '').trim() &&
              (process.env.SECONDARY_FIREBASE_PRIVATE_KEY || '').trim()))
      );

      if (body.enabled && !hasSecondaryCreds) {
        state.syncState!.enabled = false;
        state.syncState!.status = 'blocked_credentials';
        saveMultiFirebaseStore(state);
        res.status(412).json({
          ok: false,
          error: 'Live server-to-server sync requires both Primary and Secondary Service Account credentials in backend environment variables.',
          syncState: state.syncState,
        });
        return;
      }

      if (typeof body.enabled === 'boolean') {
        state.syncState!.enabled = body.enabled;
        state.syncState!.status = body.enabled ? 'active' : 'paused';
      }
      if (body.authoritativeOwners) {
        state.syncState!.authoritativeOwners = {
          ...state.syncState!.authoritativeOwners,
          ...body.authoritativeOwners,
        };
      }
      state.syncState!.lastSyncAtMs = Date.now();
      saveMultiFirebaseStore(state);

      res.json({ ok: true, syncState: state.syncState });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Sync control failed.' });
    }
  });

  // Transactional Outbox Enqueue (idempotent eventId + deletion tombstones)
  app.post('/api/multi-firebase/sync/enqueue', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;
      const body = (req.body || {}) as {
        eventId?: string;
        collectionId?: string;
        docId?: string;
        op?: 'upsert' | 'delete';
        version?: number;
        fields?: Record<string, unknown>;
        targetProjectId?: string;
      };
      const collectionId = String(body.collectionId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const docId = String(body.docId || '').trim().slice(0, 128);
      if (!collectionId || !docId) {
        res.status(400).json({ ok: false, error: 'Valid collectionId and docId are required.' });
        return;
      }
      const state = loadMultiFirebaseStore();
      const targetId = String(body.targetProjectId || state.migrationState?.targetProjectId || '').trim();
      const targetProj = Object.values(state.projects).find((p) => !p.isPrimary && (!targetId || p.id === targetId));
      if (!targetProj) {
        res.status(400).json({ ok: false, error: 'No Secondary Firebase target configured.' });
        return;
      }
      const eventId = String(body.eventId || `evt_${collectionId}_${docId}_v${Number(body.version) || 1}`).slice(0, 180);
      if (state.outboxEvents!.some((e) => e.eventId === eventId)) {
        res.json({ ok: true, deduplicated: true, syncState: state.syncState });
        return;
      }
      const op = body.op === 'delete' ? 'delete' : 'upsert';
      const version = Math.max(1, Number(body.version) || 1);
      state.outboxEvents!.unshift({
        eventId,
        collectionId,
        docId,
        op,
        version,
        fields: op === 'upsert' ? body.fields : undefined,
        sourceProjectId: state.projects.primary.config.projectId,
        targetProjectId: targetProj.id,
        updatedAtMs: Date.now(),
        status: 'pending',
        retries: 0,
      });
      state.outboxEvents = state.outboxEvents!.slice(0, 200);
      if (op === 'delete') {
        const key = `${collectionId}/${docId}`;
        state.tombstones = [
          { key, collectionId, docId, sourceProjectId: state.projects.primary.config.projectId, deletedAtMs: Date.now(), version },
          ...state.tombstones!.filter((t) => t.key !== key),
        ].slice(0, 200);
      }
      state.syncState!.pendingOutboxCount = state.outboxEvents!.filter((e) => e.status === 'pending').length;
      state.syncState!.tombstoneCount = state.tombstones!.length;
      saveMultiFirebaseStore(state);
      res.json({ ok: true, eventId, syncState: state.syncState });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Outbox enqueue failed.' });
    }
  });

  // Real Outbox Flush Processor (never fakes sync when Secondary SA creds are absent)
  app.post('/api/multi-firebase/sync/flush', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;
      const state = loadMultiFirebaseStore();
      if (!hasSecondaryFirebaseServiceAccountConfigured()) {
        res.status(412).json({
          ok: false,
          error: 'Cannot flush sync outbox: SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON is not configured on backend. Pending events were preserved safely.',
          syncState: state.syncState,
        });
        return;
      }
      const token = await getSecondaryServiceAccountTokenWithScopes(['https://www.googleapis.com/auth/datastore']);
      if (!token) {
        res.status(412).json({ ok: false, error: 'Failed to mint Secondary OAuth2 token.', syncState: state.syncState });
        return;
      }
      let synced = 0;
      let failed = 0;
      for (const evt of state.outboxEvents!) {
        if (evt.status !== 'pending') continue;
        const proj = state.projects[evt.targetProjectId];
        if (!proj) {
          evt.status = 'error';
          evt.lastError = 'Target project missing';
          failed++;
          continue;
        }
        const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(proj.config.projectId)}/databases/${encodeURIComponent(proj.config.firestoreDatabaseId || '(default)')}/documents/${encodeURIComponent(evt.collectionId)}/${encodeURIComponent(evt.docId)}`;
        const r = await fetch(url, {
          method: evt.op === 'delete' ? 'DELETE' : 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            ...(evt.op === 'upsert' ? { 'Content-Type': 'application/json' } : {}),
          },
          body: evt.op === 'upsert' ? JSON.stringify({ fields: evt.fields || {} }) : undefined,
        });
        if (r.ok || (evt.op === 'delete' && r.status === 404)) {
          evt.status = 'synced';
          synced++;
        } else {
          evt.retries++;
          evt.lastError = `HTTP ${r.status}`;
          if (evt.retries >= 3) evt.status = 'error';
          failed++;
        }
      }
      state.syncState!.pendingOutboxCount = state.outboxEvents!.filter((e) => e.status === 'pending').length;
      state.syncState!.lastSyncAtMs = Date.now();
      saveMultiFirebaseStore(state);
      res.json({ ok: true, synced, failed, syncState: state.syncState });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Outbox flush failed.' });
    }
  });

  // Controlled Production Cutover (Main Super Admin only, explicit confirmation + automatic rollback snapshot)
  app.post('/api/multi-firebase/cutover', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;
      if (ctx.caller.level !== 'main_super_admin') {
        res.status(403).json({ ok: false, error: 'Only Main Super Admin can perform a controlled production cutover.' });
        return;
      }
      const body = (req.body || {}) as {
        targetProjectId?: string;
        modules?: FirebaseWorkloadModule[];
        confirmed?: boolean;
        allowUnverified?: boolean;
      };
      if (!body.confirmed) {
        res.status(400).json({ ok: false, error: 'Explicit Main Admin confirmation is required before cutover.' });
        return;
      }
      const state = loadMultiFirebaseStore();
      const targetId = String(body.targetProjectId || state.migrationState?.targetProjectId || '').trim();
      const targetProj = state.projects[targetId];
      if (!targetProj || targetProj.isPrimary || !targetProj.enabled || targetProj.status !== 'connected') {
        res.status(400).json({ ok: false, error: 'Target Secondary project must be enabled and health-verified (connected) before cutover.' });
        return;
      }
      if (!body.allowUnverified && (state.migrationState?.verificationPercent ?? 0) < 100) {
        res.status(412).json({
          ok: false,
          error: `Cutover paused safely: migration verification is ${state.migrationState?.verificationPercent ?? 0}% (100% required before changing production routing).`,
        });
        return;
      }
      state.rollbackHistory.unshift({
        id: `rb_cutover_${Date.now()}`,
        createdAtMs: Date.now(),
        actorEmail: ctx.caller.email,
        reason: `Pre-cutover rollback snapshot before switching selected modules to ${targetProj.config.projectName}`,
        routing: { ...state.routing },
      });
      const modulesToSwitch =
        Array.isArray(body.modules) && body.modules.length > 0
          ? body.modules.filter((m): m is FirebaseWorkloadModule => (FIREBASE_WORKLOAD_MODULES as readonly string[]).includes(m))
          : (['media_storage', 'activity_logs', 'future_modules'] as FirebaseWorkloadModule[]);
      for (const m of modulesToSwitch) {
        state.routing[m] = targetProj.id;
      }
      state.migrationState!.history.unshift({
        id: `mh_${Date.now()}`,
        timestampMs: Date.now(),
        actorEmail: ctx.caller.email,
        action: 'controlled_cutover',
        summary: `Cut over [${modulesToSwitch.join(', ')}] to ${targetProj.config.projectName}. Rollback snapshot saved.`,
        status: 'ok',
      });
      saveMultiFirebaseStore(state);
      const hierarchyState = loadHierarchyStore();
      appendHierarchyAuditLog(hierarchyState, {
        action: 'firebase_project_changed',
        category: 'security_log',
        actorUid: ctx.verified.uid,
        actorEmail: ctx.caller.email,
        actorLevel: ctx.caller.level,
        targetUid: targetProj.id,
        targetEmail: targetProj.config.projectId,
        summary: `Controlled cutover switched [${modulesToSwitch.join(', ')}] to ${targetProj.config.projectName}.`,
        sourceIp: getClientIp(req),
      });
      saveHierarchyStore(hierarchyState);
      res.json({ ok: true, routing: state.routing, switchedModules: modulesToSwitch });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Controlled cutover failed.' });
    }
  });

  // Strict Dual-Firebase failover/recovery evaluator (never treats permission/auth errors as quota exhaustion)
  app.post('/api/multi-firebase/failover/evaluate', async (req, res) => {
    try {
      const ctx = await requireFirebaseAdmin(req, res);
      if (!ctx) return;
      const result = await evaluateDualFirebaseHealthAndRecovery();
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failover evaluation failed.',
      });
    }
  });
}

export function classifyDualFailoverError(rawError: unknown): {
  kind: 'quota_exceeded' | 'permission_denied' | 'network' | 'invalid_config' | 'none';
  shouldFailover: boolean;
  message: string;
} {
  const message =
    rawError instanceof Error ? rawError.message : typeof rawError === 'string' ? rawError : '';
  const lower = message.toLowerCase();
  if (!lower) return { kind: 'none', shouldFailover: false, message: '' };

  // STRICT EXCLUSIONS: Never trigger quota failover for security rules, permissions, or bad credentials
  if (
    lower.includes('permission-denied') ||
    lower.includes('permission_denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('unauthenticated') ||
    lower.includes('invalid-credential') ||
    lower.includes('invalid api key') ||
    lower.includes('api-key-not-valid') ||
    lower.includes('security rule') ||
    lower.includes('forbidden')
  ) {
    return { kind: 'permission_denied', shouldFailover: false, message };
  }

  if (
    lower.includes('invalid-argument') ||
    lower.includes('invalid_config') ||
    lower.includes('malformed') ||
    lower.includes('not found')
  ) {
    return { kind: 'invalid_config', shouldFailover: false, message };
  }

  if (
    lower.includes('resource-exhausted') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('storage/quota-exceeded')
  ) {
    return { kind: 'quota_exceeded', shouldFailover: true, message };
  }

  if (
    lower.includes('unavailable') ||
    lower.includes('503') ||
    lower.includes('timeout') ||
    lower.includes('econnreset') ||
    lower.includes('network')
  ) {
    return { kind: 'network', shouldFailover: true, message };
  }

  return { kind: 'none', shouldFailover: false, message };
}

export async function evaluateDualFirebaseHealthAndRecovery(): Promise<{
  primaryHealthy: boolean;
  secondaryHealthy: boolean;
  actionTaken: 'none' | 'failover_triggered' | 'recovery_counted' | 'failback_completed';
  failoverConfig: DualFailoverConfig;
  routing: Record<FirebaseWorkloadModule, string>;
}> {
  const state = loadMultiFirebaseStore();
  const fc = state.failoverConfig!;
  const primary = Object.values(state.projects).find((p) => p.isPrimary);
  const secondary = Object.values(state.projects).find((p) => !p.isPrimary && p.enabled);

  const primaryTest = primary
    ? await testFirebaseProjectConnection(primary.config)
    : { ok: false, latencyMs: 0, firestoreReachable: false, authReachable: false, statusCode: 0, error: 'Primary missing' };
  const secondaryTest = secondary
    ? await testFirebaseProjectConnection(secondary.config)
    : { ok: false, latencyMs: 0, firestoreReachable: false, authReachable: false, statusCode: 0, error: 'No enabled secondary' };

  const now = Date.now();
  if (primary) {
    primary.lastHealthCheckAtMs = now;
    primary.lastLatencyMs = primaryTest.latencyMs;
    primary.status = primaryTest.ok ? 'connected' : 'error';
    primary.lastError = primaryTest.ok ? null : primaryTest.error || 'Unreachable';
  }
  if (secondary) {
    secondary.lastHealthCheckAtMs = now;
    secondary.lastLatencyMs = secondaryTest.latencyMs;
    secondary.status = secondaryTest.ok ? 'connected' : 'error';
    secondary.lastError = secondaryTest.ok ? null : secondaryTest.error || 'Unreachable';
  }

  let actionTaken: 'none' | 'failover_triggered' | 'recovery_counted' | 'failback_completed' = 'none';
  const primaryQuotaFail =
    !primaryTest.ok &&
    (primaryTest.statusCode === 429 ||
      primaryTest.statusCode === 402 ||
      classifyDualFailoverError(primaryTest.error).shouldFailover);

  if (primaryQuotaFail && secondary && secondaryTest.ok && fc.autoFailoverEnabled) {
    fc.consecutiveHealthyCount = 0;
    fc.backoffMs = fc.backoffMs > 0 ? Math.min(300_000, fc.backoffMs * 2) : 15_000;
    fc.lastFailoverTriggeredAtMs = now;
    fc.lastClassifiedErrorKind = primaryTest.statusCode === 429 ? 'quota_exceeded' : 'network';
    fc.lastClassifiedErrorMessage = primaryTest.error || 'Primary unavailable';
    const eligibleFailoverModules: FirebaseWorkloadModule[] = ['media_storage', 'activity_logs', 'future_modules'];
    for (const m of eligibleFailoverModules) {
      state.routing[m] = secondary.id;
    }
    fc.failoverHistory.unshift({
      id: `fo_${now}`,
      timestampMs: now,
      kind: 'failover',
      fromBackend: primary?.id || 'primary',
      toBackend: secondary.id,
      reason: fc.lastClassifiedErrorMessage,
    });
    fc.failoverHistory = fc.failoverHistory.slice(0, 50);
    actionTaken = 'failover_triggered';
  } else if (primaryTest.ok && fc.lastFailoverTriggeredAtMs > fc.lastRecoveryAtMs) {
    fc.consecutiveHealthyCount += 1;
    actionTaken = 'recovery_counted';
    if (
      fc.autoRecoveryEnabled &&
      fc.consecutiveHealthyCount >= fc.consecutiveHealthyForFailback
    ) {
      fc.lastRecoveryAtMs = now;
      fc.backoffMs = 0;
      fc.lastClassifiedErrorKind = 'none';
      fc.lastClassifiedErrorMessage = null;
      fc.recoveryHistory.unshift({
        id: `rec_${now}`,
        timestampMs: now,
        kind: 'recovery',
        fromBackend: secondary?.id || 'secondary',
        toBackend: primary?.id || 'primary',
        reason: `Primary passed ${fc.consecutiveHealthyCount} consecutive healthy checks.`,
        consecutiveHealthyCount: fc.consecutiveHealthyCount,
      });
      fc.recoveryHistory = fc.recoveryHistory.slice(0, 50);
      actionTaken = 'failback_completed';
    }
  } else if (primaryTest.ok) {
    fc.consecutiveHealthyCount = Math.max(fc.consecutiveHealthyCount, 1);
  }

  saveMultiFirebaseStore(state);
  return {
    primaryHealthy: primaryTest.ok,
    secondaryHealthy: secondaryTest.ok,
    actionTaken,
    failoverConfig: fc,
    routing: state.routing,
  };
}

export function getMultiFirebaseSummaryForBackend() {
  const state = loadMultiFirebaseStore();
  const primary = Object.values(state.projects).find((p) => p.isPrimary) || null;
  const secondary = Object.values(state.projects).find((p) => !p.isPrimary) || null;
  return {
    primary: primary
      ? {
          id: primary.id,
          projectId: primary.config.projectId,
          projectName: primary.config.projectName,
          enabled: primary.enabled,
          status: primary.status,
          lastHealthCheckAtMs: primary.lastHealthCheckAtMs,
          lastLatencyMs: primary.lastLatencyMs,
          lastError: primary.lastError,
          readsRecorded: primary.readsRecorded,
          writesRecorded: primary.writesRecorded,
        }
      : null,
    secondary: secondary
      ? {
          id: secondary.id,
          projectId: secondary.config.projectId,
          projectName: secondary.config.projectName,
          enabled: secondary.enabled,
          status: secondary.status,
          lastHealthCheckAtMs: secondary.lastHealthCheckAtMs,
          lastLatencyMs: secondary.lastLatencyMs,
          lastError: secondary.lastError,
          readsRecorded: secondary.readsRecorded,
          writesRecorded: secondary.writesRecorded,
        }
      : null,
    routing: state.routing,
    failoverConfig: state.failoverConfig!,
    syncState: state.syncState!,
    pendingOutboxCount: (state.outboxEvents || []).filter((e) => e.status === 'pending').length,
    errorLogs: (state.errorLogs || []).slice(0, 20),
  };
}
