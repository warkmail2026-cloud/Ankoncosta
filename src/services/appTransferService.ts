import { ACTIVE_FIREBASE_OVERRIDE_KEY, type ActiveFirebaseWebConfig } from '../firebase';
import { apiFetch } from './apiClient';

export type AppTransferStatus = 'default' | 'pending_transfer' | 'transferred';

export interface AppTransferHistoryEntry {
  id: string;
  action: 'initiated' | 'cancelled' | 'activated' | 'reverted';
  actorEmail: string;
  targetEmail?: string;
  projectId?: string;
  freshDataReset?: boolean;
  resetFilesCount?: number;
  backupFolder?: string;
  note?: string;
  atMs: number;
}

export interface AdminAppTransferState {
  version: number;
  status: AppTransferStatus;
  originalOwnerEmail: string | null;
  initiatedByEmail: string | null;
  initiatedAtMs: number | null;
  pendingOwnerEmail: string | null;
  pendingOwnerName: string | null;
  transferNote: string | null;
  transferExpiresAtMs: number | null;
  hasPendingClaimToken: boolean;
  activeOwnerEmail: string | null;
  activeOwnerName: string | null;
  activeOwnerFirebaseConfig: ActiveFirebaseWebConfig | null;
  transferredAtMs: number | null;
  lastBackupFolder: string | null;
  lastResetFilesCount: number;
  history: AppTransferHistoryEntry[];
}

export interface PublicAppTransferStatus {
  ok: boolean;
  status: AppTransferStatus;
  isPendingTransfer: boolean;
  isTransferred: boolean;
  pendingOwnerEmailMasked: string | null;
  pendingOwnerName: string | null;
  transferNote: string | null;
  transferExpiresAtMs: number | null;
  activeFirebaseOverride: ActiveFirebaseWebConfig | null;
  transferredAtMs: number | null;
}

export interface TransferClaimPreview {
  ok: boolean;
  valid: boolean;
  matchedBy?: 'token' | 'email';
  recipientEmail?: string;
  recipientName?: string | null;
  initiatedByEmail?: string | null;
  note?: string | null;
  expiresAtMs?: number | null;
  error?: string;
}

export async function fetchPublicTransferStatus(): Promise<PublicAppTransferStatus | null> {
  try {
    const res = await apiFetch('/api/app-transfer/public-status', {
      method: 'GET',
      withAuth: false,
    });
    const data = (await res.json().catch(() => null)) as PublicAppTransferStatus | null;
    if (!res.ok || !data?.ok) return null;
    return data;
  } catch {
    return null;
  }
}

export async function fetchAdminTransferStatus(): Promise<{
  ok: boolean;
  state?: AdminAppTransferState;
  error?: string;
}> {
  const res = await apiFetch('/api/app-transfer/admin/status', { method: 'GET', withAuth: true });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    state?: AdminAppTransferState;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Could not load app transfer status.' };
  }
  return { ok: true, state: data.state };
}

export async function initiateAppTransfer(payload: {
  recipientEmail: string;
  recipientName?: string;
  note?: string;
}): Promise<{
  ok: boolean;
  claimToken?: string;
  transferUrl?: string;
  state?: AdminAppTransferState;
  error?: string;
}> {
  const res = await apiFetch('/api/app-transfer/admin/initiate', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    claimToken?: string;
    transferUrl?: string;
    state?: AdminAppTransferState;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Failed to initiate transfer.' };
  }
  return {
    ok: true,
    claimToken: data.claimToken,
    transferUrl: data.transferUrl,
    state: data.state,
  };
}

export async function cancelAppTransfer(): Promise<{
  ok: boolean;
  state?: AdminAppTransferState;
  error?: string;
}> {
  const res = await apiFetch('/api/app-transfer/admin/cancel', { method: 'POST', withAuth: true });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    state?: AdminAppTransferState;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Failed to cancel transfer.' };
  }
  return { ok: true, state: data.state };
}

export async function revertToDefaultFirebase(): Promise<{
  ok: boolean;
  state?: AdminAppTransferState;
  error?: string;
}> {
  const res = await apiFetch('/api/app-transfer/admin/reset-to-default', { method: 'POST', withAuth: true });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    state?: AdminAppTransferState;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Failed to revert to default Firebase.' };
  }
  return { ok: true, state: data.state };
}

export async function previewTransferClaim(token?: string): Promise<TransferClaimPreview> {
  try {
    const res = await apiFetch('/api/app-transfer/claim-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token || '' }),
      withAuth: !(token && token.trim().length > 0),
    });
    const data = (await res.json().catch(() => ({}))) as TransferClaimPreview;
    return {
      ok: Boolean(res.ok && data.ok),
      valid: Boolean(data.valid),
      matchedBy: data.matchedBy,
      recipientEmail: data.recipientEmail,
      recipientName: data.recipientName,
      initiatedByEmail: data.initiatedByEmail,
      note: data.note,
      expiresAtMs: data.expiresAtMs,
      error: data.error,
    };
  } catch (err) {
    return {
      ok: false,
      valid: false,
      error: err instanceof Error ? err.message : 'Unable to check transfer claim.',
    };
  }
}

export async function activateTransferredFirebase(payload: {
  token?: string;
  firebaseConfig: ActiveFirebaseWebConfig;
  freshDataReset: boolean;
  skipConnectivityCheck?: boolean;
}): Promise<{
  ok: boolean;
  connectivity?: string;
  backupFolder?: string | null;
  resetFilesCount?: number;
  activeFirebaseConfig?: ActiveFirebaseWebConfig;
  error?: string;
}> {
  const res = await apiFetch('/api/app-transfer/activate-firebase', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    withAuth: !(payload.token && payload.token.trim().length > 0),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    connectivity?: string;
    backupFolder?: string | null;
    resetFilesCount?: number;
    activeFirebaseConfig?: ActiveFirebaseWebConfig;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Could not activate new Firebase project.' };
  }
  return {
    ok: true,
    connectivity: data.connectivity,
    backupFolder: data.backupFolder,
    resetFilesCount: data.resetFilesCount,
    activeFirebaseConfig: data.activeFirebaseConfig,
  };
}

/**
 * Safely parses either JSON or JS snippet copied straight from the Firebase Console:
 *   const firebaseConfig = { apiKey: "...", authDomain: "...", ... };
 */
export function parseFirebaseConfigSnippet(raw: string): {
  ok: boolean;
  config?: Partial<ActiveFirebaseWebConfig>;
  error?: string;
} {
  const text = raw.trim();
  if (!text) return { ok: false, error: 'Paste your Firebase Web App config first.' };

  if (/private_key|service_account|client_email/i.test(text)) {
    return {
      ok: false,
      error:
        'Please paste the public Firebase Web App config (apiKey, authDomain, projectId, appId), NOT a private Service Account JSON.',
    };
  }

  // Try strict JSON first
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      return extractConfigFields(parsed);
    }
  } catch {
    // Fall through to safe regex extraction for JS object literals
  }

  const keys = [
    'apiKey',
    'authDomain',
    'projectId',
    'storageBucket',
    'messagingSenderId',
    'appId',
    'databaseURL',
    'measurementId',
    'firestoreDatabaseId',
  ] as const;

  const extracted: Record<string, string> = {};
  for (const key of keys) {
    const re = new RegExp(`["']?${key}["']?\\s*:\\s*["']([^"']+)["']`, 'i');
    const match = text.match(re);
    if (match?.[1]) {
      extracted[key] = match[1].trim();
    }
  }

  if (Object.keys(extracted).length === 0) {
    return {
      ok: false,
      error: 'Could not find Firebase config fields. Check that you copied apiKey, authDomain, projectId, and appId.',
    };
  }
  return extractConfigFields(extracted);
}

function extractConfigFields(obj: Record<string, unknown>): {
  ok: boolean;
  config?: Partial<ActiveFirebaseWebConfig>;
  error?: string;
} {
  const s = (k: string) => (typeof obj[k] === 'string' ? (obj[k] as string).trim() : '');
  const projectId = s('projectId');
  const config: Partial<ActiveFirebaseWebConfig> = {
    apiKey: s('apiKey'),
    authDomain: s('authDomain') || (projectId ? `${projectId}.firebaseapp.com` : ''),
    projectId,
    storageBucket: s('storageBucket') || (projectId ? `${projectId}.firebasestorage.app` : ''),
    messagingSenderId: s('messagingSenderId'),
    appId: s('appId'),
    firestoreDatabaseId: s('firestoreDatabaseId') || '(default)',
    databaseURL: s('databaseURL') || undefined,
    measurementId: s('measurementId') || undefined,
  };
  return { ok: true, config };
}

export async function testOwnerFirebaseConnectivity(
  cfg: ActiveFirebaseWebConfig
): Promise<{ ok: boolean; detail: string }> {
  const projectId = cfg.projectId.trim();
  const databaseId = (cfg.firestoreDatabaseId || '(default)').trim() || '(default)';
  if (!projectId) {
    return { ok: false, detail: 'Enter a valid Project ID first.' };
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/test/connection`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    if (res.ok || res.status === 403) {
      return {
        ok: true,
        detail:
          res.status === 403
            ? 'Connected! Firestore responded (security rules active).'
            : 'Connected! Firestore database is reachable.',
      };
    }
    const text = (await res.text().catch(() => '')).toLowerCase();
    if (res.status === 404 && text.includes('document') && text.includes('not found') && !text.includes('does not exist')) {
      return { ok: true, detail: 'Connected! Firestore database exists and is ready.' };
    }
    if (res.status === 400 || text.includes('does not exist')) {
      return {
        ok: false,
        detail: `Firestore database "${databaseId}" was not found in project "${projectId}". Enable Cloud Firestore in Firebase Console first.`,
      };
    }
    return { ok: true, detail: `Reached Firestore endpoint (HTTP ${res.status}).` };
  } catch {
    return {
      ok: false,
      detail: 'Network error while reaching Firestore. Check your connection and Project ID.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export function clearLocalCachesAndApplyFirebase(
  cfg: ActiveFirebaseWebConfig,
  clearOldBrowserData: boolean
): void {
  if (typeof window === 'undefined') return;
  try {
    if (clearOldBrowserData) {
      const preserveKeys = new Set<string>([ACTIVE_FIREBASE_OVERRIDE_KEY]);
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && !preserveKeys.has(key)) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));
      window.sessionStorage.clear();
    }
    window.localStorage.setItem(ACTIVE_FIREBASE_OVERRIDE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage errors
  }

  // Strip ?transferClaim=... from the URL and reload fresh against the new Firebase project
  try {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('transferClaim');
    window.location.replace(cleanUrl.toString());
  } catch {
    window.location.reload();
  }
}

export function clearClientFirebaseOverrideAndReload(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACTIVE_FIREBASE_OVERRIDE_KEY);
    window.sessionStorage.removeItem('nexus_fb_sync_reloaded');
  } catch {
    // Ignore
  }
  window.location.reload();
}
