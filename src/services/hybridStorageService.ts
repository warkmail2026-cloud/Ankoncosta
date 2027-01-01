import { auth } from '../firebase';
import { apiFetch } from './apiClient';

export interface HybridStorageStatus {
  ok: boolean;
  r2Configured: boolean;
  r2SecretPresent: boolean;
  supabaseConfigured: boolean;
  preferredStorageMode: 'hybrid_r2' | 'firebase_only';
  maxUploadBytes: number;
  r2UsagePct: number;
  supabaseUsagePct: number;
  r2NearQuota: boolean;
  supabaseNearQuota: boolean;
}

export interface AdminHybridStorageOverview {
  ok: boolean;
  policy: {
    warningThresholdPct: number;
    autoBackupAvatars: boolean;
    autoBackupDocuments: boolean;
    preferredStorageMode: 'hybrid_r2' | 'firebase_only';
    updatedAtMs: number;
    updatedByEmail?: string;
  };
  r2: {
    configured: boolean;
    bucketName: string;
    publicUrlConfigured: boolean;
    usedBytes: number;
    limitBytes: number;
    usagePct: number;
    objectCount: number;
    warningTriggered: boolean;
  };
  supabase: {
    configured: boolean;
    bucketName: string;
    usedBytes: number;
    limitBytes: number;
    usagePct: number;
    warningTriggered: boolean;
    pendingRetryCount: number;
  };
  byType: Record<string, { count: number; bytes: number }>;
  recentErrors: Array<{
    id: string;
    stage: string;
    objectKey: string;
    message: string;
    createdAtMs: number;
  }>;
  retryQueue: Array<{
    id: string;
    objectKey: string;
    mediaType: string;
    attempts: number;
    lastError: string;
  }>;
}

let cachedStatus: { value: HybridStorageStatus; expiresAtMs: number } | null = null;

export async function getHybridStorageStatus(forceRefresh = false): Promise<HybridStorageStatus | null> {
  if (!auth.currentUser) return null;
  const now = Date.now();
  if (!forceRefresh && cachedStatus && now < cachedStatus.expiresAtMs) {
    return cachedStatus.value;
  }
  try {
    const res = await apiFetch('/api/storage/status', {
      method: 'GET',
      withAuth: true,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as HybridStorageStatus;
    if (!data.ok) return null;
    cachedStatus = { value: data, expiresAtMs: now + 60_000 };
    return data;
  } catch {
    return null;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read file buffer.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
    };
    reader.readAsDataURL(blob);
  });
}

export async function uploadDirectToR2(params: {
  mediaType: 'chat' | 'stories' | 'avatars' | 'voice' | 'documents';
  file: Blob | File;
  fileName: string;
  mimeType: string;
  onProgress?: (pct: number) => void;
}): Promise<{
  url: string;
  objectId: string;
  objectKey: string;
  provider: 'r2';
  sha256: string;
  backupStatus: string;
} | null> {
  if (!auth.currentUser) return null;
  params.onProgress?.(10);

  try {
    const presignRes = await apiFetch('/api/storage/presigned-upload', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        mediaType: params.mediaType,
        fileName: params.fileName,
        mimeType: params.mimeType,
        fileSize: params.file.size,
      }),
    });

    if (!presignRes.ok) {
      return null;
    }

    const { uploadUrl, publicUrl, objectKey, objectId } = await presignRes.json();
    if (!uploadUrl || !objectKey) return null;

    params.onProgress?.(35);

    const uploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': params.mimeType || 'application/octet-stream',
      },
      body: params.file,
    });

    if (!uploadRes.ok && uploadRes.status !== 200 && uploadRes.status !== 204) {
      return null;
    }

    params.onProgress?.(100);

    return {
      url: publicUrl,
      objectId: objectId || objectKey,
      objectKey,
      provider: 'r2',
      sha256: '',
      backupStatus: 'backed_up',
    };
  } catch {
    return null;
  }
}

async function tryHybridR2UploadRelay(params: {
  mediaType: 'chat' | 'stories' | 'avatars' | 'voice' | 'documents';
  file: Blob | File;
  fileName: string;
  mimeType: string;
  expiresAtMs?: number;
  backupCritical?: boolean;
  onProgress?: (pct: number) => void;
}): Promise<{
  url: string;
  objectId: string;
  objectKey: string;
  provider: 'r2';
  sha256: string;
  backupStatus: string;
} | null> {
  if (!auth.currentUser) return null;
  if ((params.mimeType || '').toLowerCase().startsWith('video/')) return null;
  if (params.file.size > 14 * 1024 * 1024) return null;

  try {
    params.onProgress?.(20);
    const base64Data = await blobToBase64(params.file);
    params.onProgress?.(60);

    const res = await apiFetch('/api/storage/upload', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        mediaType: params.mediaType,
        fileName: params.fileName,
        mimeType: params.mimeType || 'application/octet-stream',
        base64Data,
        expiresAtMs: params.expiresAtMs,
        backupCritical: params.backupCritical,
      }),
    });

    if (!res.ok) return null;
    const payload = (await res.json()) as {
      ok?: boolean;
      url?: string;
      objectId?: string;
      objectKey?: string;
      provider?: 'r2';
      sha256?: string;
      backupStatus?: string;
    };
    if (!payload.ok || !payload.url || !payload.objectId || !payload.objectKey) {
      return null;
    }
    params.onProgress?.(100);
    return {
      url: payload.url,
      objectId: payload.objectId,
      objectKey: payload.objectKey,
      provider: 'r2',
      sha256: payload.sha256 || '',
      backupStatus: payload.backupStatus || 'none',
    };
  } catch {
    return null;
  }
}

export async function tryHybridR2Upload(params: {
  mediaType: 'chat' | 'stories' | 'avatars' | 'voice' | 'documents';
  file: Blob | File;
  fileName: string;
  mimeType: string;
  expiresAtMs?: number;
  backupCritical?: boolean;
  onProgress?: (pct: number) => void;
}): Promise<{
  url: string;
  objectId: string;
  objectKey: string;
  provider: 'r2';
  sha256: string;
  backupStatus: string;
} | null> {
  // Direct presigned upload supports all file types (including videos, audio, images, documents) with zero size limitations
  const direct = await uploadDirectToR2(params).catch(() => null);
  if (direct) return direct;
  return tryHybridR2UploadRelay(params);
}

export interface AdminR2CredentialsOverview {
  ok: boolean;
  configured: boolean;
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKeyMasked: string;
  publicUrl: string;
  endpointHost: string;
  enabled: boolean;
  priority: 'firebase_primary_r2_failover' | 'r2_primary_firebase_failover' | 'firebase_only' | 'r2_only';
  firebaseConfigured: boolean;
  firebaseBucket: string;
}

export async function fetchAdminR2CredentialsOverview(): Promise<AdminR2CredentialsOverview> {
  const res = await apiFetch('/api/admin/storage/r2-credentials', {
    method: 'GET',
    withAuth: true,
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to load R2 credentials.');
  }
  return data;
}

export async function saveAdminR2Credentials(creds: {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey?: string;
  publicUrl?: string;
  enabled?: boolean;
  priority?: 'firebase_primary_r2_failover' | 'r2_primary_firebase_failover' | 'firebase_only' | 'r2_only';
}): Promise<{ ok: boolean; message: string }> {
  const res = await apiFetch('/api/admin/storage/r2-credentials', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(creds),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to save R2 credentials.');
  }
  return data;
}

export async function testAdminR2Connection(creds?: {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}): Promise<{ ok: boolean; latencyMs: number; detail: string; error?: string }> {
  const res = await apiFetch('/api/admin/storage/test-r2', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(creds || {}),
  });
  const data = await res.json();
  return data;
}

export async function fetchAdminHybridStorageOverview(): Promise<AdminHybridStorageOverview> {
  const res = await apiFetch('/api/admin/storage/overview', {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as AdminHybridStorageOverview & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to load hybrid cloud storage telemetry.');
  }
  return data;
}

export async function updateAdminHybridStorageConfig(
  patch: Partial<AdminHybridStorageOverview['policy']>
): Promise<AdminHybridStorageOverview['policy']> {
  const res = await apiFetch('/api/admin/storage/config', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    policy?: AdminHybridStorageOverview['policy'];
    error?: string;
  };
  if (!res.ok || !data.ok || !data.policy) {
    throw new Error(data.error || 'Unable to update hybrid storage configuration.');
  }
  cachedStatus = null;
  return data.policy;
}

export async function retryAdminStorageBackups(): Promise<{
  succeeded: number;
  failed: number;
  remaining: number;
}> {
  const res = await apiFetch('/api/admin/storage/retry-backups', {
    method: 'POST',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    succeeded?: number;
    failed?: number;
    remaining?: number;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to run backup retry queue.');
  }
  return {
    succeeded: Number(data.succeeded || 0),
    failed: Number(data.failed || 0),
    remaining: Number(data.remaining || 0),
  };
}

export async function cleanupExpiredStoryMedia(): Promise<number> {
  const res = await apiFetch('/api/admin/storage/cleanup-stories', {
    method: 'POST',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    deletedCount?: number;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Story cleanup failed.');
  }
  return Number(data.deletedCount || 0);
}
