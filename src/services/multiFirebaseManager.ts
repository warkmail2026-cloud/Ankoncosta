import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import { auth, db, storage } from '../firebase';

export type FirebaseWorkloadModule =
  | 'authentication'
  | 'user_profiles'
  | 'chat_messages'
  | 'notifications'
  | 'games_multiplayer'
  | 'media_storage'
  | 'activity_logs'
  | 'future_modules';

export interface FirebaseProjectConfig {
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

export interface MultiFirebaseOverview {
  callerLevel: string;
  canManageAllFirebase: boolean;
  canManageFirebase: boolean;
  assignedFirebaseProjectIds: string[];
  projects: Array<{
    id: string;
    isPrimary: boolean;
    locked: boolean;
    enabled: boolean;
    status: 'connected' | 'disabled' | 'error' | 'untested';
    config: FirebaseProjectConfig;
    assignedModules: FirebaseWorkloadModule[];
    lastHealthCheckAtMs: number;
    lastLatencyMs: number;
    lastError: string | null;
    readsRecorded: number;
    writesRecorded: number;
    addedByEmail: string;
  }>;
  routing: Record<FirebaseWorkloadModule, string>;
  rollbackHistory: Array<{
    id: string;
    createdAtMs: number;
    actorEmail: string;
    reason: string;
    routing: Record<FirebaseWorkloadModule, string>;
  }>;
  firebaseAuditLogs?: Array<{
    id: string;
    timestampMs: number;
    actorEmail: string;
    actorLevel: string;
    targetUid: string;
    targetEmail: string;
    summary: string;
    entryHash: string;
  }>;
  diagnosticsSummary?: {
    totalProjects: number;
    connectedCount: number;
    disabledCount: number;
    errorCount: number;
    totalRecordedReads: number;
    totalRecordedWrites: number;
    activeSecondaryModules: number;
    metricsSource: 'app_estimated_not_billing';
    consoleBillingUrl: string;
  };
  migrationState?: {
    stage: string;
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
    manifest: Array<{
      collectionId: string;
      sampledDocs: number;
      migratedDocs: number;
      failedDocs: number;
      skippedDocs: number;
      status: string;
      lastError?: string;
    }>;
    history: Array<{
      id: string;
      timestampMs: number;
      actorEmail: string;
      action: string;
      summary: string;
      status: string;
    }>;
  };
  syncState?: {
    enabled: boolean;
    status: string;
    lastSyncAtMs: number;
    pendingOutboxCount: number;
    conflictCount: number;
    tombstoneCount: number;
    authoritativeOwners: Partial<Record<FirebaseWorkloadModule, string>>;
  };
  failoverConfig?: {
    mode: 'primary_only' | 'secondary_only' | 'split_workload' | 'controlled_failover';
    autoFailoverEnabled: boolean;
    quotaWarnThresholdPct: number;
    quotaCriticalThresholdPct: number;
    lastClassifiedErrorKind: string;
    lastClassifiedErrorMessage: string | null;
    lastFailoverTriggeredAtMs: number;
  };
  backupSnapshots?: Array<{
    id: string;
    createdAtMs: number;
    actorEmail: string;
    projectId: string;
    collectionsCount: number;
    documentsCaptured: number;
    status: string;
    note: string;
  }>;
  errorLogs?: Array<{
    id: string;
    timestampMs: number;
    source: string;
    kind: string;
    message: string;
  }>;
  iamDiagnostics?: {
    primaryServiceAccountConfigured: boolean;
    secondaryServiceAccountConfigured: boolean;
    callerUid: string;
    callerEmail: string;
    callerLevel: string;
    separateOwnerGmailSupported: boolean;
    requiredPrimaryIamRoles: string[];
    requiredSecondaryIamRoles: string[];
    envVarsNeededForFullServerMigration: string[];
  };
}

export interface RuntimeMultiFirebaseConfig {
  routing: Record<FirebaseWorkloadModule, string>;
  secondaryProjects: Record<string, FirebaseProjectConfig>;
}

const secondaryAppInstances = new Map<string, FirebaseApp>();
const secondaryFirestoreInstances = new Map<string, Firestore>();
const secondaryStorageInstances = new Map<string, FirebaseStorage>();

async function getAuthToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) return '';
  try {
    return await currentUser.getIdToken();
  } catch {
    return '';
  }
}

export async function fetchMultiFirebaseOverview(): Promise<MultiFirebaseOverview | null> {
  const token = await getAuthToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/multi-firebase/overview', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; overview?: MultiFirebaseOverview } & MultiFirebaseOverview;
    return json.ok ? (json.overview || json) : null;
  } catch {
    return null;
  }
}

export async function testSecondaryFirebaseConnection(
  config: FirebaseProjectConfig
): Promise<{ ok: boolean; testResult?: { ok: boolean; latencyMs: number; detail: string; error?: string }; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/test', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(config),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string; testResult?: any };
    return {
      ok: Boolean(json.ok),
      testResult: json.testResult,
      error: json.error,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network request failed.' };
  }
}

export async function addSecondaryFirebaseProject(
  config: FirebaseProjectConfig
): Promise<{ ok: boolean; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/projects', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(config),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network request failed.' };
  }
}

export async function updateSecondaryFirebaseProject(
  id: string,
  config: FirebaseProjectConfig
): Promise<{ ok: boolean; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch(`/api/multi-firebase/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(config),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network request failed.' };
  }
}

export const DEFAULT_SECONDARY_FIREBASE_CONFIG: FirebaseProjectConfig = {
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

let cachedRuntimeConfig: RuntimeMultiFirebaseConfig = {
  routing: {
    authentication: 'primary',
    user_profiles: 'primary',
    chat_messages: 'primary',
    notifications: 'primary',
    games_multiplayer: 'primary',
    media_storage: 'nexus-chat-2-backup',
    activity_logs: 'nexus-chat-2-backup',
    future_modules: 'nexus-chat-2-backup',
  },
  secondaryProjects: {
    'nexus-chat-2-backup': DEFAULT_SECONDARY_FIREBASE_CONFIG,
  },
};

export async function fetchRuntimeMultiFirebaseConfig(): Promise<RuntimeMultiFirebaseConfig | null> {
  const token = await getAuthToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/multi-firebase/runtime-config', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok?: boolean;
      routing?: Record<FirebaseWorkloadModule, string>;
      secondaryProjects?: Record<string, FirebaseProjectConfig>;
    };
    if (!json.ok || !json.routing) return null;
    cachedRuntimeConfig = {
      routing: json.routing,
      secondaryProjects: json.secondaryProjects || {},
    };
    // Pre-initialize active secondary Firebase App instances dynamically
    Object.entries(cachedRuntimeConfig.secondaryProjects).forEach(([id, cfg]) => {
      try {
        getOrInitSecondaryApp(id, cfg);
      } catch {
        // Non-fatal; Primary remains active fallback
      }
    });
    return cachedRuntimeConfig;
  } catch {
    return null;
  }
}

function getOrInitSecondaryApp(id: string, cfg: FirebaseProjectConfig): FirebaseApp {
  const existingMem = secondaryAppInstances.get(id);
  if (existingMem) return existingMem;
  const appName = `nexus-sec-${id}`;
  const found = getApps().find((a) => a.name === appName);
  const instance =
    found ||
    initializeApp(
      {
        apiKey: cfg.apiKey,
        authDomain: cfg.authDomain,
        projectId: cfg.projectId,
        storageBucket: cfg.storageBucket,
        messagingSenderId: cfg.messagingSenderId,
        appId: cfg.appId,
        ...(cfg.databaseURL ? { databaseURL: cfg.databaseURL } : {}),
      },
      appName
    );
  secondaryAppInstances.set(id, instance);
  return instance;
}

export function getFirebaseAppForModule(moduleName: FirebaseWorkloadModule): FirebaseApp | null {
  const targetId = cachedRuntimeConfig?.routing?.[moduleName];
  if (!targetId || targetId === 'primary') return null;
  const cfg = cachedRuntimeConfig?.secondaryProjects?.[targetId];
  if (!cfg) return null;
  try {
    return getOrInitSecondaryApp(targetId, cfg);
  } catch {
    return null;
  }
}

export function getFirestoreForModule(moduleName: FirebaseWorkloadModule): Firestore {
  const targetId = cachedRuntimeConfig?.routing?.[moduleName];
  if (!targetId || targetId === 'primary') return db;
  const existingFs = secondaryFirestoreInstances.get(targetId);
  if (existingFs) return existingFs;
  const cfg = cachedRuntimeConfig?.secondaryProjects?.[targetId];
  if (!cfg) return db;
  try {
    const appInstance = getOrInitSecondaryApp(targetId, cfg);
    const dbId = cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)'
      ? cfg.firestoreDatabaseId
      : undefined;
    const fsInstance = dbId ? getFirestore(appInstance, dbId) : getFirestore(appInstance);
    secondaryFirestoreInstances.set(targetId, fsInstance);
    return fsInstance;
  } catch {
    return db;
  }
}

export function getStorageForModule(moduleName: FirebaseWorkloadModule = 'media_storage'): FirebaseStorage {
  const targetId = cachedRuntimeConfig?.routing?.[moduleName];
  if (!targetId || targetId === 'primary') return storage;
  const existingStorage = secondaryStorageInstances.get(targetId);
  if (existingStorage) return existingStorage;
  const cfg = cachedRuntimeConfig?.secondaryProjects?.[targetId];
  if (!cfg) return storage;
  try {
    const appInstance = getOrInitSecondaryApp(targetId, cfg);
    const bucket = cfg.storageBucket
      ? cfg.storageBucket.startsWith('gs://')
        ? cfg.storageBucket
        : `gs://${cfg.storageBucket.replace(/^https?:\/\/[^/]+\//, '')}`
      : undefined;
    const storageInstance = bucket ? getStorage(appInstance, bucket) : getStorage(appInstance);
    secondaryStorageInstances.set(targetId, storageInstance);
    return storageInstance;
  } catch {
    return storage;
  }
}

export async function toggleSecondaryFirebaseProject(
  id: string,
  enabled: boolean,
  confirmed = false
): Promise<{ ok: boolean; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch(`/api/multi-firebase/projects/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ enabled, confirmed }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network request failed.' };
  }
}

export async function disconnectSecondaryFirebaseProject(id: string): Promise<{ ok: boolean; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch(`/api/multi-firebase/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network request failed.' };
  }
}

export async function saveWorkloadRoutingAssignments(
  routing: Record<FirebaseWorkloadModule, string>,
  confirmed = true
): Promise<{ ok: boolean; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/assignments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ routing, confirmed }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network request failed.' };
  }
}

export async function rollbackWorkloadRouting(
  snapshotId?: string,
  resetAllToPrimary = false,
  confirmed = true
): Promise<{ ok: boolean; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/rollback', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ snapshotId, resetAllToPrimary, confirmed }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network request failed.' };
  }
}

export async function runMultiFirebaseHealthCheck(): Promise<boolean> {
  const token = await getAuthToken();
  if (!token) return false;
  try {
    const res = await fetch('/api/multi-firebase/health-check', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json()) as { ok?: boolean };
    return Boolean(json.ok);
  } catch {
    return false;
  }
}

export function parseFirebaseConfigSnippet(text: string): FirebaseProjectConfig | null {
  if (!text || typeof text !== 'string') return null;
  const clean = text.trim();
  if (clean.startsWith('{') && clean.endsWith('}')) {
    try {
      const parsed = JSON.parse(clean) as Record<string, unknown>;
      const projectId = String(parsed.projectId || parsed.project_id || '').trim();
      const apiKey = String(parsed.apiKey || parsed.api_key || '').trim();
      if (projectId && apiKey) {
        return {
          projectName: String(parsed.projectName || parsed.name || projectId).trim(),
          projectId,
          apiKey,
          authDomain: String(parsed.authDomain || `${projectId}.firebaseapp.com`).trim(),
          storageBucket: String(parsed.storageBucket || `${projectId}.firebasestorage.app`).trim(),
          messagingSenderId: String(parsed.messagingSenderId || parsed.messaging_sender_id || '').trim(),
          appId: String(parsed.appId || parsed.app_id || '').trim(),
          databaseURL: String(parsed.databaseURL || parsed.database_url || '').trim(),
          firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)').trim(),
        };
      }
    } catch {
      // ignore
    }
  }

  // Regex extractors for JS snippet: const firebaseConfig = { apiKey: "...", ... }
  const getProp = (key: string): string => {
    const re = new RegExp(`${key}\\s*[:=]\\s*['"]([^'"]+)['"]`, 'i');
    const m = re.exec(clean);
    return m ? m[1].trim() : '';
  };

  const projectId = getProp('projectId') || getProp('project_id');
  const apiKey = getProp('apiKey') || getProp('api_key');
  if (!projectId || !apiKey) return null;

  return {
    projectName: getProp('projectName') || projectId,
    projectId,
    apiKey,
    authDomain: getProp('authDomain') || `${projectId}.firebaseapp.com`,
    storageBucket: getProp('storageBucket') || `${projectId}.firebasestorage.app`,
    messagingSenderId: getProp('messagingSenderId') || getProp('messaging_sender_id'),
    appId: getProp('appId') || getProp('app_id'),
    databaseURL: getProp('databaseURL') || getProp('database_url'),
    firestoreDatabaseId: getProp('firestoreDatabaseId') || '(default)',
  };
}

export async function runPrimaryFirebaseScan(): Promise<{
  ok: boolean;
  scanMode?: string;
  blockerReason?: string | null;
  error?: string;
}> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/scan-primary', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json()) as {
      ok?: boolean;
      scanMode?: string;
      blockerReason?: string | null;
      error?: string;
    };
    return { ok: Boolean(json.ok), scanMode: json.scanMode, blockerReason: json.blockerReason, error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Primary scan failed.' };
  }
}

export async function createPrimaryBackupSnapshot(): Promise<{ ok: boolean; error?: string; note?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/backup-primary', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json()) as { ok?: boolean; error?: string; snapshot?: { note?: string } };
    return { ok: Boolean(json.ok), error: json.error, note: json.snapshot?.note };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Backup snapshot failed.' };
  }
}

export async function generateDualMigrationPlan(targetProjectId?: string): Promise<{ ok: boolean; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/migration/plan', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ targetProjectId }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Migration plan generation failed.' };
  }
}

export async function controlDualMigration(
  action: 'start' | 'pause' | 'resume' | 'retry_failed' | 'verify'
): Promise<{ ok: boolean; error?: string; blockerReason?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/migration/control', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string; blockerReason?: string };
    return { ok: Boolean(json.ok), error: json.error, blockerReason: json.blockerReason };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Migration control failed.' };
  }
}

export async function saveDualFailoverConfig(payload: {
  mode?: 'primary_only' | 'secondary_only' | 'split_workload' | 'controlled_failover';
  autoFailoverEnabled?: boolean;
  quotaWarnThresholdPct?: number;
  quotaCriticalThresholdPct?: number;
}): Promise<{ ok: boolean; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/failover/config', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failover config update failed.' };
  }
}

export async function controlDualLiveSync(payload: {
  enabled?: boolean;
  authoritativeOwners?: Partial<Record<FirebaseWorkloadModule, string>>;
}): Promise<{ ok: boolean; error?: string }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/sync/control', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(json.ok), error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Sync control failed.' };
  }
}

export async function flushDualSyncOutbox(): Promise<{
  ok: boolean;
  synced?: number;
  failed?: number;
  error?: string;
}> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/sync/flush', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json()) as { ok?: boolean; synced?: number; failed?: number; error?: string };
    return { ok: Boolean(json.ok), synced: json.synced, failed: json.failed, error: json.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Outbox flush failed.' };
  }
}

export async function performControlledCutover(payload: {
  targetProjectId?: string;
  modules?: FirebaseWorkloadModule[];
  confirmed: boolean;
  allowUnverified?: boolean;
}): Promise<{ ok: boolean; error?: string; switchedModules?: FirebaseWorkloadModule[] }> {
  const token = await getAuthToken();
  if (!token) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/multi-firebase/cutover', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      switchedModules?: FirebaseWorkloadModule[];
    };
    return { ok: Boolean(json.ok), error: json.error, switchedModules: json.switchedModules };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Controlled cutover failed.' };
  }
}

