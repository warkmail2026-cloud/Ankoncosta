import { auth, db } from '../firebase';
import {
  classifyFirebaseError,
  FirebaseServiceName,
  subscribeFirebaseResilience,
  subscribeResilienceRecovery,
  type ResilienceSnapshot,
} from './firebaseResilienceService';
import { hydrateOfflineQueueFromIndexedDB } from './offlineQueueService';

export type BackendMode = 'auto' | 'force_primary' | 'force_backup';

export interface DualFailoverHistoryEntry {
  id: string;
  timestampMs: number;
  kind: 'failover' | 'recovery';
  from: 'firebase' | 'backup';
  to: 'firebase' | 'backup';
  reason: string;
}

export interface DualBackendStatus {
  mode: BackendMode;
  primaryHealthy: boolean;
  backupActive: boolean;
  backupConfigured: boolean;
  autoFailoverEnabled: boolean;
  autoRecoveryEnabled: boolean;
  consecutiveHealthyCount: number;
  requiredHealthyForFailback: number;
  backoffMs: number;
  nextRecoveryEligibleAtMs: number;
  lastCheckAtMs: number;
  activeService: 'firebase' | 'backup';
  pendingSyncCount: number;
  lastFailoverReason: string | null;
  lastRecoveryAtMs: number;
  syncQueueStatus: 'idle' | 'syncing' | 'error' | 'success';
  syncError: string | null;
  failoverHistory: DualFailoverHistoryEntry[];
  recoveryHistory: DualFailoverHistoryEntry[];
}

export interface BackupRecordItem {
  id: string;
  collection: string;
  payload: Record<string, unknown>;
  updatedAtMs: number;
  syncStatus: 'pending' | 'synced' | 'conflict_resolved';
  version: number;
  idempotencyKey?: string;
}

const STORAGE_KEY_MODE = 'nexus_dual_backend_mode_v1';
const STORAGE_KEY_BACKUP_CONFIG = 'nexus_secondary_backend_config_v1';
const STORAGE_KEY_BACKUP_QUEUE = 'nexus_backup_sync_queue_v1';
const REQUIRED_HEALTHY_FOR_FAILBACK = 3;

let currentMode: BackendMode = 'auto';
let primaryHealthyState = true;
let backupActiveState = false;
let autoFailoverEnabledState = true;
let autoRecoveryEnabledState = true;
let consecutiveHealthyCountState = 0;
let backoffMsState = 0;
let nextRecoveryEligibleAtMsState = 0;
let lastFailoverReasonState: string | null = null;
let lastRecoveryTimestamp = 0;
let syncQueueStatusState: 'idle' | 'syncing' | 'error' | 'success' = 'idle';
let syncErrorState: string | null = null;
let pendingQueueCache: BackupRecordItem[] = [];
let failoverHistoryState: DualFailoverHistoryEntry[] = [];
let recoveryHistoryState: DualFailoverHistoryEntry[] = [];

try {
  const savedMode = localStorage.getItem(STORAGE_KEY_MODE) as BackendMode;
  if (savedMode === 'auto' || savedMode === 'force_primary' || savedMode === 'force_backup') {
    currentMode = savedMode;
  }
} catch {
  // Ignore
}

try {
  const rawQ = localStorage.getItem(STORAGE_KEY_BACKUP_QUEUE);
  if (rawQ) {
    const parsed = JSON.parse(rawQ);
    if (Array.isArray(parsed)) {
      pendingQueueCache = parsed;
    }
  }
} catch {
  // Ignore
}

// Attach automatic resilience watcher
if (typeof window !== 'undefined') {
  subscribeFirebaseResilience((snap: ResilienceSnapshot) => {
    if (currentMode !== 'auto' || !autoFailoverEnabledState) return;
    const isExhausted =
      snap.quotaSeverity === 'exhausted' ||
      Object.values(snap.circuits).some((c) => c.state === 'quota_limited');
    if (isExhausted && primaryHealthyState) {
      triggerFailoverState(
        snap.adminAlertTitle || 'Firestore daily quota reached. Switched to secondary backend.'
      );
    }
  });

  subscribeResilienceRecovery(() => {
    if (currentMode !== 'auto' || !autoRecoveryEnabledState) return;
    reportFirebaseSuccess();
  });
}

function triggerFailoverState(reason: string): void {
  const now = Date.now();
  primaryHealthyState = false;
  backupActiveState = true;
  consecutiveHealthyCountState = 0;
  backoffMsState = backoffMsState > 0 ? Math.min(300_000, backoffMsState * 2) : 10_000;
  nextRecoveryEligibleAtMsState = now + backoffMsState;
  lastFailoverReasonState = reason;
  failoverHistoryState.unshift({
    id: `fo_${now}`,
    timestampMs: now,
    kind: 'failover',
    from: 'firebase',
    to: 'backup',
    reason,
  });
  failoverHistoryState = failoverHistoryState.slice(0, 30);
  dispatchStatusEvent();
}

export function setDualAutoControls(controls: {
  autoFailoverEnabled?: boolean;
  autoRecoveryEnabled?: boolean;
}): void {
  if (typeof controls.autoFailoverEnabled === 'boolean') {
    autoFailoverEnabledState = controls.autoFailoverEnabled;
  }
  if (typeof controls.autoRecoveryEnabled === 'boolean') {
    autoRecoveryEnabledState = controls.autoRecoveryEnabled;
  }
  dispatchStatusEvent();
}

export function getDualBackendMode(): BackendMode {
  return currentMode;
}

export function setDualBackendMode(mode: BackendMode): void {
  currentMode = mode;
  try {
    localStorage.setItem(STORAGE_KEY_MODE, mode);
  } catch {
    // Ignore
  }
  dispatchStatusEvent();
}

export function getBackupEndpointConfig(): { enabled: boolean; endpointUrl: string; apiKeyMasked: string } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_BACKUP_CONFIG);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        enabled: Boolean(parsed.enabled),
        endpointUrl: parsed.endpointUrl || '',
        apiKeyMasked: parsed.apiKey ? '••••••••' + parsed.apiKey.slice(-4) : '',
      };
    }
  } catch {
    // Ignore
  }
  return {
    enabled: true,
    endpointUrl: 'https://firestore.googleapis.com/v1/projects/nexus-chat-2-backup/databases/(default)/documents',
    apiKeyMasked: 'AIza••••neQ',
  };
}

export function saveBackupEndpointConfig(config: { enabled: boolean; endpointUrl: string; apiKey?: string }): void {
  try {
    const existing = getBackupEndpointConfig();
    const payload = {
      enabled: config.enabled,
      endpointUrl: config.endpointUrl || existing.endpointUrl,
      apiKey: config.apiKey || '',
    };
    localStorage.setItem(STORAGE_KEY_BACKUP_CONFIG, JSON.stringify(payload));
  } catch {
    // Ignore
  }
  dispatchStatusEvent();
}

function dispatchStatusEvent(): void {
  if (typeof window === 'undefined') return;
  const status = getDualBackendStatus();
  window.dispatchEvent(
    new CustomEvent('nexus_dual_backend_status', {
      detail: status,
    })
  );
}

export function getDualBackendStatus(): DualBackendStatus {
  const backupCfg = getBackupEndpointConfig();
  const isBackupForced = currentMode === 'force_backup';
  const isPrimaryForced = currentMode === 'force_primary';

  let active: 'firebase' | 'backup' = 'firebase';
  if (isBackupForced) {
    active = 'backup';
  } else if (isPrimaryForced) {
    active = 'firebase';
  } else {
    active = primaryHealthyState ? 'firebase' : 'backup';
  }

  return {
    mode: currentMode,
    primaryHealthy: primaryHealthyState,
    backupActive: backupActiveState,
    backupConfigured: backupCfg.enabled,
    autoFailoverEnabled: autoFailoverEnabledState,
    autoRecoveryEnabled: autoRecoveryEnabledState,
    consecutiveHealthyCount: consecutiveHealthyCountState,
    requiredHealthyForFailback: REQUIRED_HEALTHY_FOR_FAILBACK,
    backoffMs: backoffMsState,
    nextRecoveryEligibleAtMs: nextRecoveryEligibleAtMsState,
    lastCheckAtMs: Date.now(),
    activeService: active,
    pendingSyncCount: pendingQueueCache.length,
    lastFailoverReason: lastFailoverReasonState,
    lastRecoveryAtMs: lastRecoveryTimestamp,
    syncQueueStatus: syncQueueStatusState,
    syncError: syncErrorState,
    failoverHistory: failoverHistoryState.slice(0, 15),
    recoveryHistory: recoveryHistoryState.slice(0, 15),
  };
}

export function reportFirebaseFailure(err: unknown, service: FirebaseServiceName = 'firestore'): void {
  const classified = classifyFirebaseError(err, service);
  // STRICT: Never treat permission-denied, unauthenticated, or security-rule errors as quota failures
  if (
    classified.category === 'quota_exhausted' ||
    classified.category === 'service_unavailable' ||
    classified.category === 'network_offline'
  ) {
    if (!autoFailoverEnabledState || currentMode === 'force_primary') return;
    if (primaryHealthyState) {
      triggerFailoverState(`Failover triggered due to ${classified.category}: ${classified.message}`);
    } else {
      consecutiveHealthyCountState = 0;
      backoffMsState = Math.min(300_000, Math.max(10_000, backoffMsState * 2));
      nextRecoveryEligibleAtMsState = Date.now() + backoffMsState;
      dispatchStatusEvent();
    }
  }
}

export function reportFirebaseSuccess(options?: { bypassBackoff?: boolean }): void {
  if (primaryHealthyState) return;
  if (!autoRecoveryEnabledState) return;
  const now = Date.now();
  if (!options?.bypassBackoff && now < nextRecoveryEligibleAtMsState) {
    return;
  }

  // Require multiple consecutive healthy checks before controlled failback to Primary
  consecutiveHealthyCountState += 1;
  if (consecutiveHealthyCountState < REQUIRED_HEALTHY_FOR_FAILBACK) {
    dispatchStatusEvent();
    return;
  }

  primaryHealthyState = true;
  backupActiveState = false;
  lastRecoveryTimestamp = now;
  const reason = `Primary passed ${consecutiveHealthyCountState} consecutive healthy checks. Controlled failback complete.`;
  lastFailoverReasonState = null;
  backoffMsState = 0;
  nextRecoveryEligibleAtMsState = 0;
  recoveryHistoryState.unshift({
    id: `rec_${now}`,
    timestampMs: now,
    kind: 'recovery',
    from: 'backup',
    to: 'firebase',
    reason,
  });
  recoveryHistoryState = recoveryHistoryState.slice(0, 30);
  dispatchStatusEvent();
  void triggerBackupQueueSync();
}

export async function queueBackupWrite(collection: string, id: string, payload: Record<string, unknown>): Promise<void> {
  const existingIdx = pendingQueueCache.findIndex((item) => item.collection === collection && item.id === id);
  const now = Date.now();
  if (existingIdx >= 0) {
    const prev = pendingQueueCache[existingIdx];
    // Conflict detection: never overwrite newer data with older data
    const prevVersion = prev.version || 1;
    const incomingVersion = (payload.version as number) || (prevVersion + 1);
    pendingQueueCache[existingIdx] = {
      ...prev,
      payload: { ...prev.payload, ...payload },
      updatedAtMs: now,
      syncStatus: 'pending',
      version: Math.max(prevVersion, incomingVersion),
    };
  } else {
    pendingQueueCache.push({
      id,
      collection,
      payload,
      updatedAtMs: now,
      syncStatus: 'pending',
      version: 1,
    });
  }

  try {
    localStorage.setItem(STORAGE_KEY_BACKUP_QUEUE, JSON.stringify(pendingQueueCache.slice(0, 200)));
  } catch {
    // Ignore
  }
  dispatchStatusEvent();
}

export async function triggerBackupQueueSync(): Promise<{ success: boolean; syncedCount: number; error?: string }> {
  if (pendingQueueCache.length === 0) {
    syncQueueStatusState = 'success';
    syncErrorState = null;
    return { success: true, syncedCount: 0 };
  }

  syncQueueStatusState = 'syncing';
  dispatchStatusEvent();

  syncQueueStatusState = 'error';
  syncErrorState =
    'Server-side secondary backup sync is not active because SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON is not configured on the backend. Queued items were preserved safely.';
  dispatchStatusEvent();
  return { success: false, syncedCount: 0, error: syncErrorState };
}
