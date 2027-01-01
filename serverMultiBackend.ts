import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAuthorizedAdmin } from './serverBilling.ts';
import {
  evaluateDualFirebaseHealthAndRecovery,
  getMultiFirebaseSummaryForBackend,
} from './serverMultiFirebase.ts';
import { testR2Connection } from './serverHybridStorage.ts';

export type ManagedServiceKey =
  | 'firebase_primary'
  | 'firebase_secondary'
  | 'supabase'
  | 'cloudflare'
  | 'cloudinary'
  | 'upstash_redis'
  | 'onesignal';

export type ServiceHealthStatus = 'healthy' | 'degraded' | 'not_configured' | 'error' | 'disabled';

interface ServiceRuntimeConfig {
  enabled: boolean;
  warnThresholdPct: number;
  criticalThresholdPct: number;
}

interface MultiBackendEventLog {
  id: string;
  timestampMs: number;
  service: ManagedServiceKey | 'system';
  kind: 'health' | 'failover' | 'recovery' | 'config' | 'sync' | 'error';
  message: string;
}

interface StoredMultiBackendState {
  version: 1;
  autoFailoverEnabled: boolean;
  autoRecoveryEnabled: boolean;
  services: Record<ManagedServiceKey, ServiceRuntimeConfig>;
  cacheStats: {
    hits: number;
    misses: number;
    writes: number;
    deletes: number;
    rateLimitBlocks: number;
    dedupeSkips: number;
  };
  notificationStats: {
    sent: number;
    deduped: number;
    failed: number;
    lastSentAtMs: number;
  };
  mediaStats: {
    signedUploadsIssued: number;
    lastSignedAtMs: number;
  };
  lastHealthCheckAtMs: number;
  logs: MultiBackendEventLog[];
}

export interface ManagedServiceSnapshot {
  key: ManagedServiceKey;
  label: string;
  role: string;
  authoritativeFor: string;
  enabled: boolean;
  configured: boolean;
  status: ServiceHealthStatus;
  latencyMs: number | null;
  quotaLabel: string;
  quotaUsedPct: number | null;
  missingEnvVars: string[];
  requiredEnvVars: string[];
  detail: string;
  warnThresholdPct: number;
  criticalThresholdPct: number;
  lastCheckedAtMs: number | null;
}

const SERVICE_KEYS: ManagedServiceKey[] = [
  'firebase_primary',
  'firebase_secondary',
  'supabase',
  'cloudflare',
  'cloudinary',
  'upstash_redis',
  'onesignal',
];

function getStateFilePath(): string {
  return getServerDataFilePath(
    'nexus_multi_backend_state.json',
    resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined)
  );
}

function createInitialState(): StoredMultiBackendState {
  const mk = (enabled = true): ServiceRuntimeConfig => ({
    enabled,
    warnThresholdPct: 75,
    criticalThresholdPct: 90,
  });
  return {
    version: 1,
    autoFailoverEnabled: true,
    autoRecoveryEnabled: true,
    services: {
      firebase_primary: mk(true),
      firebase_secondary: mk(true),
      supabase: mk(true),
      cloudflare: mk(true),
      cloudinary: mk(true),
      upstash_redis: mk(true),
      onesignal: mk(true),
    },
    cacheStats: {
      hits: 0,
      misses: 0,
      writes: 0,
      deletes: 0,
      rateLimitBlocks: 0,
      dedupeSkips: 0,
    },
    notificationStats: {
      sent: 0,
      deduped: 0,
      failed: 0,
      lastSentAtMs: 0,
    },
    mediaStats: {
      signedUploadsIssued: 0,
      lastSignedAtMs: 0,
    },
    lastHealthCheckAtMs: 0,
    logs: [],
  };
}

let cachedState: StoredMultiBackendState | null = null;
const sentDedupeKeys = new Map<string, number>();

function loadState(): StoredMultiBackendState {
  if (cachedState) return cachedState;
  try {
    const file = getStateFilePath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<StoredMultiBackendState>;
      const base = createInitialState();
      cachedState = {
        ...base,
        ...parsed,
        services: { ...base.services, ...(parsed.services || {}) },
        cacheStats: { ...base.cacheStats, ...(parsed.cacheStats || {}) },
        notificationStats: { ...base.notificationStats, ...(parsed.notificationStats || {}) },
        mediaStats: { ...base.mediaStats, ...(parsed.mediaStats || {}) },
        logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, 80) : [],
      };
      return cachedState;
    }
  } catch {
    // Fallback cleanly
  }
  cachedState = createInitialState();
  return cachedState;
}

function saveState(state: StoredMultiBackendState): void {
  cachedState = state;
  try {
    fs.writeFileSync(getStateFilePath(), JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Keep in-memory state if read-only
  }
}

function pushLog(
  state: StoredMultiBackendState,
  service: MultiBackendEventLog['service'],
  kind: MultiBackendEventLog['kind'],
  message: string
): void {
  state.logs.unshift({
    id: `mbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestampMs: Date.now(),
    service,
    kind,
    message: message.slice(0, 300),
  });
  state.logs = state.logs.slice(0, 80);
}

async function requireBackendAdmin(req: express.Request, res: express.Response) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  const verified = await verifyFirebaseBearerToken(authHeader).catch(() => null);
  if (!verified?.uid) {
    res.status(401).json({ ok: false, error: 'Invalid or expired session token.' });
    return null;
  }
  const allowed = await isAuthorizedAdmin(verified.uid, verified.email || '', idToken).catch(() => false);
  if (!allowed) {
    res.status(403).json({ ok: false, error: 'Administrator access required.' });
    return null;
  }
  return { uid: verified.uid, email: verified.email || '', idToken };
}

function getUpstashCredentials(): { url: string; token: string } {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.QUOTA_GUARD_KV_REST_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.QUOTA_GUARD_KV_REST_TOKEN ||
    ''
  ).trim();
  return { url, token };
}

function isAllowedUpstashUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname.endsWith('.upstash.io') || parsed.hostname.endsWith('.kv.vercel-storage.com'))
    );
  } catch {
    return false;
  }
}

export async function upstashCommand(
  args: Array<string | number>
): Promise<{ ok: boolean; result?: unknown; latencyMs: number; error?: string }> {
  const { url, token } = getUpstashCredentials();
  if (!url || !token) {
    return { ok: false, latencyMs: 0, error: 'Upstash Redis REST credentials not configured.' };
  }
  if (!isAllowedUpstashUrl(url)) {
    return { ok: false, latencyMs: 0, error: 'Upstash Redis URL must be HTTPS on an approved host.' };
  }
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      signal: ctrl.signal,
    });
    const latencyMs = Date.now() - started;
    const json = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null;
    if (!res.ok || json?.error) {
      return { ok: false, latencyMs, error: json?.error || `HTTP ${res.status}` };
    }
    return { ok: true, result: json?.result, latencyMs };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Upstash request failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function redisCacheGet(key: string): Promise<string | null> {
  const state = loadState();
  if (!state.services.upstash_redis.enabled) return null;
  const resp = await upstashCommand(['GET', `nexus:cache:${key}`]);
  if (!resp.ok || resp.result === null || resp.result === undefined) {
    state.cacheStats.misses += 1;
    return null;
  }
  state.cacheStats.hits += 1;
  return String(resp.result);
}

export async function redisCacheSet(key: string, value: string, ttlSec = 120): Promise<boolean> {
  const state = loadState();
  if (!state.services.upstash_redis.enabled) return false;
  const resp = await upstashCommand(['SET', `nexus:cache:${key}`, value, 'EX', Math.max(5, ttlSec)]);
  if (resp.ok) state.cacheStats.writes += 1;
  return resp.ok;
}

export async function redisCacheDel(key: string): Promise<boolean> {
  const state = loadState();
  if (!state.services.upstash_redis.enabled) return false;
  const resp = await upstashCommand(['DEL', `nexus:cache:${key}`]);
  if (resp.ok) state.cacheStats.deletes += 1;
  return resp.ok;
}

export async function redisCheckDedupeKey(idempotencyKey: string, ttlSec = 3600): Promise<boolean> {
  const state = loadState();
  const clean = idempotencyKey.trim();
  if (!clean) return false;
  const { url, token } = getUpstashCredentials();
  if (state.services.upstash_redis.enabled && url && token) {
    const resp = await upstashCommand(['SET', `nexus:dedupe:${clean}`, '1', 'NX', 'EX', ttlSec]);
    if (resp.ok && resp.result === null) {
      state.cacheStats.dedupeSkips += 1;
      return true;
    }
    return false;
  }
  const now = Date.now();
  const prev = sentDedupeKeys.get(clean);
  if (prev && prev > now) {
    state.cacheStats.dedupeSkips += 1;
    return true;
  }
  sentDedupeKeys.set(clean, now + ttlSec * 1000);
  if (sentDedupeKeys.size > 5000) {
    for (const [k, exp] of sentDedupeKeys.entries()) {
      if (exp <= now) sentDedupeKeys.delete(k);
    }
  }
  return false;
}

function getCloudinaryCredentials() {
  return {
    cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
  };
}

export function buildCloudinarySignedUploadParams(folder = 'nexus-uploads') {
  const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials();
  if (!cloudName || !apiKey || !apiSecret) {
    return { ok: false as const, error: 'Cloudinary env vars not configured.' };
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const safeFolder = folder.replace(/[^a-zA-Z0-9/_-]/g, '').slice(0, 80) || 'nexus-uploads';
  const toSign = `folder=${safeFolder}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash('sha1').update(toSign, 'utf8').digest('hex');
  const state = loadState();
  state.mediaStats.signedUploadsIssued += 1;
  state.mediaStats.lastSignedAtMs = Date.now();
  saveState(state);
  return {
    ok: true as const,
    cloudName,
    apiKey,
    timestamp,
    folder: safeFolder,
    signature,
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`,
  };
}

export function buildCloudinaryOptimizedUrl(publicId: string, resourceType: 'image' | 'video' = 'image'): string | null {
  const { cloudName } = getCloudinaryCredentials();
  if (!cloudName || !publicId.trim()) return null;
  const safeId = publicId.trim().replace(/^\/+/, '');
  return `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/${resourceType}/upload/f_auto,q_auto/${safeId}`;
}

export async function sendOneSignalNotification(params: {
  title: string;
  message: string;
  externalUserIds?: string[];
  idempotencyKey?: string;
}): Promise<{ ok: boolean; status: ServiceHealthStatus; id?: string; error?: string; deduped?: boolean }> {
  const appId = (process.env.ONESIGNAL_APP_ID || '').trim();
  const apiKey = (process.env.ONESIGNAL_REST_API_KEY || '').trim();
  const state = loadState();
  if (!state.services.onesignal.enabled) {
    return { ok: false, status: 'disabled', error: 'OneSignal disabled by Admin.' };
  }
  if (!appId || !apiKey) {
    return { ok: false, status: 'not_configured', error: 'ONESIGNAL_APP_ID or ONESIGNAL_REST_API_KEY missing.' };
  }
  if (params.idempotencyKey && (await redisCheckDedupeKey(`os:${params.idempotencyKey}`, 600))) {
    state.notificationStats.deduped += 1;
    saveState(state);
    return { ok: true, status: 'healthy', deduped: true };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const payload: Record<string, unknown> = {
      app_id: appId,
      headings: { en: params.title.slice(0, 120) },
      contents: { en: params.message.slice(0, 280) },
    };
    if (params.externalUserIds && params.externalUserIds.length > 0) {
      payload.include_aliases = { external_id: params.externalUserIds.slice(0, 200) };
      payload.target_channel = 'push';
    } else {
      payload.included_segments = ['Subscribed Users'];
    }
    const res = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: {
        Authorization: `Key ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    const data = (await res.json().catch(() => null)) as { id?: string; errors?: unknown } | null;
    if (!res.ok) {
      state.notificationStats.failed += 1;
      saveState(state);
      return { ok: false, status: 'error', error: `OneSignal HTTP ${res.status}` };
    }
    state.notificationStats.sent += 1;
    state.notificationStats.lastSentAtMs = Date.now();
    saveState(state);
    return { ok: true, status: 'healthy', id: data?.id };
  } catch (err) {
    state.notificationStats.failed += 1;
    saveState(state);
    return { ok: false, status: 'error', error: err instanceof Error ? err.message : 'OneSignal error' };
  } finally {
    clearTimeout(timer);
  }
}

async function probeSupabaseHealth(): Promise<{
  configured: boolean;
  status: ServiceHealthStatus;
  latencyMs: number | null;
  detail: string;
  missingEnvVars: string[];
}> {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  const key = serviceKey || anonKey;
  const missing: string[] = [];
  if (!url) missing.push('SUPABASE_URL');
  if (!serviceKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) {
    return {
      configured: false,
      status: 'not_configured',
      latencyMs: null,
      detail: 'Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on server for PostgreSQL backup & storage.',
      missingEnvVars: missing,
    };
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.supabase.co')) {
      return {
        configured: true,
        status: 'error',
        latencyMs: 0,
        detail: 'SUPABASE_URL must be a valid HTTPS *.supabase.co endpoint.',
        missingEnvVars: [],
      };
    }
    const started = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${url}/rest/v1/`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    const latencyMs = Date.now() - started;
    if (res.ok || res.status === 401 || res.status === 404) {
      return {
        configured: true,
        status: res.ok ? 'healthy' : 'degraded',
        latencyMs,
        detail: res.ok
          ? `Supabase REST/PostgreSQL reachable (${latencyMs}ms).`
          : `Supabase responded HTTP ${res.status} — verify service role key.`,
        missingEnvVars: serviceKey ? [] : ['SUPABASE_SERVICE_ROLE_KEY'],
      };
    }
    return {
      configured: true,
      status: 'error',
      latencyMs,
      detail: `Supabase returned HTTP ${res.status}.`,
      missingEnvVars: [],
    };
  } catch (err) {
    return {
      configured: true,
      status: 'error',
      latencyMs: null,
      detail: err instanceof Error ? err.message : 'Supabase probe failed.',
      missingEnvVars: [],
    };
  }
}

async function probeCloudinaryHealth(): Promise<{
  configured: boolean;
  status: ServiceHealthStatus;
  latencyMs: number | null;
  detail: string;
  missingEnvVars: string[];
}> {
  const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials();
  const missing: string[] = [];
  if (!cloudName) missing.push('CLOUDINARY_CLOUD_NAME');
  if (!apiKey) missing.push('CLOUDINARY_API_KEY');
  if (!apiSecret) missing.push('CLOUDINARY_API_SECRET');
  if (missing.length > 0) {
    return {
      configured: false,
      status: 'not_configured',
      latencyMs: null,
      detail: `Missing ${missing.join(', ')} on server for signed media uploads & optimization.`,
      missingEnvVars: missing,
    };
  }
  const started = Date.now();
  const auth = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/ping`, {
      headers: { Authorization: `Basic ${auth}` },
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    const latencyMs = Date.now() - started;
    return {
      configured: true,
      status: res.ok ? 'healthy' : 'error',
      latencyMs,
      detail: res.ok
        ? `Cloudinary (${cloudName}) reachable (${latencyMs}ms).`
        : `Cloudinary ping failed (HTTP ${res.status}).`,
      missingEnvVars: [],
    };
  } catch (err) {
    return {
      configured: true,
      status: 'error',
      latencyMs: null,
      detail: err instanceof Error ? err.message : 'Cloudinary ping error.',
      missingEnvVars: [],
    };
  }
}

async function probeOneSignalHealth(): Promise<{
  configured: boolean;
  status: ServiceHealthStatus;
  latencyMs: number | null;
  detail: string;
  missingEnvVars: string[];
}> {
  const appId = (process.env.ONESIGNAL_APP_ID || '').trim();
  const apiKey = (process.env.ONESIGNAL_REST_API_KEY || '').trim();
  const missing: string[] = [];
  if (!appId) missing.push('ONESIGNAL_APP_ID');
  if (!apiKey) missing.push('ONESIGNAL_REST_API_KEY');
  if (missing.length > 0) {
    return {
      configured: false,
      status: 'not_configured',
      latencyMs: null,
      detail: `Missing ${missing.join(', ')} on server for OneSignal push notifications.`,
      missingEnvVars: missing,
    };
  }
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(`https://api.onesignal.com/apps/${encodeURIComponent(appId)}`, {
      headers: { Authorization: `Key ${apiKey}` },
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    const latencyMs = Date.now() - started;
    return {
      configured: true,
      status: res.ok ? 'healthy' : 'error',
      latencyMs,
      detail: res.ok ? `OneSignal app reachable (${latencyMs}ms).` : `OneSignal returned HTTP ${res.status}.`,
      missingEnvVars: [],
    };
  } catch (err) {
    return {
      configured: true,
      status: 'error',
      latencyMs: null,
      detail: err instanceof Error ? err.message : 'OneSignal probe failed.',
      missingEnvVars: [],
    };
  }
}

export async function buildMultiBackendOverview(runLiveProbes = false) {
  const state = loadState();
  const mf = getMultiFirebaseSummaryForBackend();
  const upstashCreds = getUpstashCredentials();

  let supabaseProbe = await (runLiveProbes ? probeSupabaseHealth() : Promise.resolve(null));
  let cloudinaryProbe = await (runLiveProbes ? probeCloudinaryHealth() : Promise.resolve(null));
  let onesignalProbe = await (runLiveProbes ? probeOneSignalHealth() : Promise.resolve(null));
  let upstashPing = runLiveProbes && upstashCreds.url && upstashCreds.token ? await upstashCommand(['PING']) : null;
  let r2Probe = runLiveProbes ? await testR2Connection().catch(() => null) : null;

  const hasR2Env = Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim() &&
      process.env.R2_BUCKET_NAME?.trim()
  );
  const hasCfToken = Boolean(process.env.CLOUDFLARE_API_TOKEN?.trim());

  const supabaseMissing: string[] = [];
  if (!process.env.SUPABASE_URL?.trim()) supabaseMissing.push('SUPABASE_URL');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) supabaseMissing.push('SUPABASE_SERVICE_ROLE_KEY');

  const cloudflareMissing: string[] = [];
  if (!process.env.R2_ACCOUNT_ID?.trim()) cloudflareMissing.push('R2_ACCOUNT_ID');
  if (!process.env.R2_ACCESS_KEY_ID?.trim()) cloudflareMissing.push('R2_ACCESS_KEY_ID');
  if (!process.env.R2_SECRET_ACCESS_KEY?.trim()) cloudflareMissing.push('R2_SECRET_ACCESS_KEY');
  if (!process.env.R2_BUCKET_NAME?.trim()) cloudflareMissing.push('R2_BUCKET_NAME');

  const cloudinaryMissing: string[] = [];
  if (!process.env.CLOUDINARY_CLOUD_NAME?.trim()) cloudinaryMissing.push('CLOUDINARY_CLOUD_NAME');
  if (!process.env.CLOUDINARY_API_KEY?.trim()) cloudinaryMissing.push('CLOUDINARY_API_KEY');
  if (!process.env.CLOUDINARY_API_SECRET?.trim()) cloudinaryMissing.push('CLOUDINARY_API_SECRET');

  const redisMissing: string[] = [];
  if (!upstashCreds.url) redisMissing.push('UPSTASH_REDIS_REST_URL');
  if (!upstashCreds.token) redisMissing.push('UPSTASH_REDIS_REST_TOKEN');

  const onesignalMissing: string[] = [];
  if (!process.env.ONESIGNAL_APP_ID?.trim()) onesignalMissing.push('ONESIGNAL_APP_ID');
  if (!process.env.ONESIGNAL_REST_API_KEY?.trim()) onesignalMissing.push('ONESIGNAL_REST_API_KEY');

  const now = Date.now();
  if (runLiveProbes) {
    state.lastHealthCheckAtMs = now;
    pushLog(state, 'system', 'health', 'Completed live health check across 7 backend services.');
    saveState(state);
  }

  const services: ManagedServiceSnapshot[] = [
    {
      key: 'firebase_primary',
      label: 'Primary Firebase',
      role: 'Authoritative Auth, Firestore, Rules & Financial Ledger',
      authoritativeFor: 'Auth, Chats, Profiles, Orders, Bank Ledger, Rules',
      enabled: state.services.firebase_primary.enabled,
      configured: Boolean(mf.primary),
      status: !state.services.firebase_primary.enabled
        ? 'disabled'
        : mf.primary?.status === 'connected'
          ? 'healthy'
          : mf.primary?.status === 'error'
            ? 'error'
            : 'degraded',
      latencyMs: mf.primary?.lastLatencyMs ?? null,
      quotaLabel: `${mf.primary?.readsRecorded ?? 0} reads / ${mf.primary?.writesRecorded ?? 0} writes tracked`,
      quotaUsedPct: null,
      missingEnvVars: process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
        ? []
        : ['FIREBASE_SERVICE_ACCOUNT_JSON'],
      requiredEnvVars: ['FIREBASE_SERVICE_ACCOUNT_JSON'],
      detail: mf.primary
        ? `Project ${mf.primary.projectId} · ${mf.primary.status}`
        : 'Primary Firebase config unavailable.',
      warnThresholdPct: state.services.firebase_primary.warnThresholdPct,
      criticalThresholdPct: state.services.firebase_primary.criticalThresholdPct,
      lastCheckedAtMs: mf.primary?.lastHealthCheckAtMs || null,
    },
    {
      key: 'firebase_secondary',
      label: 'Secondary Firebase',
      role: 'Supported Database & Storage Failover',
      authoritativeFor: 'Assigned Non-Auth Modules & Failover Queue',
      enabled: state.services.firebase_secondary.enabled && Boolean(mf.secondary?.enabled),
      configured: Boolean(mf.secondary),
      status: !mf.secondary
        ? 'not_configured'
        : !mf.secondary.enabled || !state.services.firebase_secondary.enabled
          ? 'disabled'
          : mf.secondary.status === 'connected'
            ? 'healthy'
            : 'error',
      latencyMs: mf.secondary?.lastLatencyMs ?? null,
      quotaLabel: `${mf.pendingOutboxCount} pending sync items`,
      quotaUsedPct: null,
      missingEnvVars: process.env.SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
        ? []
        : ['SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON'],
      requiredEnvVars: ['SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON'],
      detail: mf.secondary
        ? `Project ${mf.secondary.projectId} · ${mf.secondary.status}`
        : 'No secondary Firebase configured.',
      warnThresholdPct: state.services.firebase_secondary.warnThresholdPct,
      criticalThresholdPct: state.services.firebase_secondary.criticalThresholdPct,
      lastCheckedAtMs: mf.secondary?.lastHealthCheckAtMs || null,
    },
    {
      key: 'supabase',
      label: 'Supabase (PostgreSQL)',
      role: 'Secondary SQL Backup & Non-Critical Data',
      authoritativeFor: 'Backup Snapshots & Secondary Storage',
      enabled: state.services.supabase.enabled,
      configured: supabaseMissing.length === 0,
      status: !state.services.supabase.enabled
        ? 'disabled'
        : supabaseProbe
          ? supabaseProbe.status
          : supabaseMissing.length === 0
            ? 'healthy'
            : 'not_configured',
      latencyMs: supabaseProbe?.latencyMs ?? null,
      quotaLabel: supabaseMissing.length === 0 ? 'PostgreSQL backup ready' : 'Not Connected',
      quotaUsedPct: null,
      missingEnvVars: supabaseMissing,
      requiredEnvVars: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY'],
      detail:
        supabaseProbe?.detail ||
        (supabaseMissing.length === 0
          ? 'Supabase credentials detected. Run Health Check to verify live latency.'
          : `Missing ${supabaseMissing.join(', ')} on server.`),
      warnThresholdPct: state.services.supabase.warnThresholdPct,
      criticalThresholdPct: state.services.supabase.criticalThresholdPct,
      lastCheckedAtMs: runLiveProbes ? now : state.lastHealthCheckAtMs || null,
    },
    {
      key: 'cloudflare',
      label: 'Cloudflare (R2 / CDN)',
      role: 'Static Asset Delivery, Edge Caching & Object Storage',
      authoritativeFor: 'Public Static Assets & R2 Offload (Never Private Chats)',
      enabled: state.services.cloudflare.enabled,
      configured: hasR2Env || hasCfToken,
      status: !state.services.cloudflare.enabled
        ? 'disabled'
        : r2Probe
          ? r2Probe.ok
            ? 'healthy'
            : 'error'
          : hasR2Env || hasCfToken
            ? 'healthy'
            : 'not_configured',
      latencyMs: null,
      quotaLabel: hasR2Env ? 'R2 object storage configured' : hasCfToken ? 'CDN token detected' : 'Not Connected',
      quotaUsedPct: null,
      missingEnvVars: hasR2Env ? [] : cloudflareMissing,
      requiredEnvVars: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'],
      detail: r2Probe
        ? r2Probe.ok
          ? 'Cloudflare R2 live check passed.'
          : r2Probe.error || 'Cloudflare R2 check failed.'
        : hasR2Env
          ? 'Cloudflare R2 credentials detected. Private chat/user APIs stay non-cached.'
          : `Missing ${cloudflareMissing.join(', ')} on server.`,
      warnThresholdPct: state.services.cloudflare.warnThresholdPct,
      criticalThresholdPct: state.services.cloudflare.criticalThresholdPct,
      lastCheckedAtMs: runLiveProbes ? now : state.lastHealthCheckAtMs || null,
    },
    {
      key: 'cloudinary',
      label: 'Cloudinary Media',
      role: 'Signed Image & Video Optimization & Offload',
      authoritativeFor: 'Optimized Media Transformations',
      enabled: state.services.cloudinary.enabled,
      configured: cloudinaryMissing.length === 0,
      status: !state.services.cloudinary.enabled
        ? 'disabled'
        : cloudinaryProbe
          ? cloudinaryProbe.status
          : cloudinaryMissing.length === 0
            ? 'healthy'
            : 'not_configured',
      latencyMs: cloudinaryProbe?.latencyMs ?? null,
      quotaLabel: `${state.mediaStats.signedUploadsIssued} signed uploads issued`,
      quotaUsedPct: null,
      missingEnvVars: cloudinaryMissing,
      requiredEnvVars: ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'],
      detail:
        cloudinaryProbe?.detail ||
        (cloudinaryMissing.length === 0
          ? 'Cloudinary ready for SHA-1 signed uploads & f_auto/q_auto delivery.'
          : `Missing ${cloudinaryMissing.join(', ')} on server.`),
      warnThresholdPct: state.services.cloudinary.warnThresholdPct,
      criticalThresholdPct: state.services.cloudinary.criticalThresholdPct,
      lastCheckedAtMs: runLiveProbes ? now : state.lastHealthCheckAtMs || null,
    },
    {
      key: 'upstash_redis',
      label: 'Upstash Redis',
      role: 'Fast Cache, Rate Limiting & Idempotency Dedupe',
      authoritativeFor: 'Transient Cache Only (Never Permanent Chats/Ledger)',
      enabled: state.services.upstash_redis.enabled,
      configured: redisMissing.length === 0,
      status: !state.services.upstash_redis.enabled
        ? 'disabled'
        : upstashPing
          ? upstashPing.ok
            ? 'healthy'
            : 'error'
          : redisMissing.length === 0
            ? 'healthy'
            : 'not_configured',
      latencyMs: upstashPing?.latencyMs ?? null,
      quotaLabel: `${state.cacheStats.hits} hits / ${state.cacheStats.misses} misses / ${state.cacheStats.dedupeSkips} deduped`,
      quotaUsedPct: null,
      missingEnvVars: redisMissing,
      requiredEnvVars: ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
      detail: upstashPing
        ? upstashPing.ok
          ? `Upstash Redis PING OK (${upstashPing.latencyMs}ms).`
          : upstashPing.error || 'Upstash Redis PING failed.'
        : redisMissing.length === 0
          ? 'Upstash Redis credentials detected. Run Health Check to PING.'
          : `Missing ${redisMissing.join(', ')} on server.`,
      warnThresholdPct: state.services.upstash_redis.warnThresholdPct,
      criticalThresholdPct: state.services.upstash_redis.criticalThresholdPct,
      lastCheckedAtMs: runLiveProbes ? now : state.lastHealthCheckAtMs || null,
    },
    {
      key: 'onesignal',
      label: 'OneSignal Push',
      role: 'Push Notification Delivery & Deduplication',
      authoritativeFor: 'Device Push Notifications (No Sensitive Bodies)',
      enabled: state.services.onesignal.enabled,
      configured: onesignalMissing.length === 0,
      status: !state.services.onesignal.enabled
        ? 'disabled'
        : onesignalProbe
          ? onesignalProbe.status
          : onesignalMissing.length === 0
            ? 'healthy'
            : 'not_configured',
      latencyMs: onesignalProbe?.latencyMs ?? null,
      quotaLabel: `${state.notificationStats.sent} sent / ${state.notificationStats.deduped} deduped / ${state.notificationStats.failed} failed`,
      quotaUsedPct: null,
      missingEnvVars: onesignalMissing,
      requiredEnvVars: ['ONESIGNAL_APP_ID', 'ONESIGNAL_REST_API_KEY'],
      detail:
        onesignalProbe?.detail ||
        (onesignalMissing.length === 0
          ? 'OneSignal credentials detected. Run Health Check to verify app.'
          : `Missing ${onesignalMissing.join(', ')} on server.`),
      warnThresholdPct: state.services.onesignal.warnThresholdPct,
      criticalThresholdPct: state.services.onesignal.criticalThresholdPct,
      lastCheckedAtMs: runLiveProbes ? now : state.lastHealthCheckAtMs || null,
    },
  ];

  const setupChecklist = services
    .filter((s) => s.missingEnvVars.length > 0)
    .map((s) => ({
      service: s.key,
      label: s.label,
      missingEnvVars: s.missingEnvVars,
    }));

  return {
    ok: true,
    generatedAtMs: now,
    autoFailoverEnabled: mf.failoverConfig.autoFailoverEnabled,
    autoRecoveryEnabled: mf.failoverConfig.autoRecoveryEnabled,
    consecutiveHealthyCount: mf.failoverConfig.consecutiveHealthyCount,
    consecutiveHealthyForFailback: mf.failoverConfig.consecutiveHealthyForFailback,
    activeRouting: mf.routing,
    services,
    setupChecklist,
    cacheStats: state.cacheStats,
    notificationStats: state.notificationStats,
    mediaStats: state.mediaStats,
    pendingSyncCount: mf.pendingOutboxCount,
    failoverHistory: mf.failoverConfig.failoverHistory,
    recoveryHistory: mf.failoverConfig.recoveryHistory,
    logs: state.logs.slice(0, 30),
    errorLogs: mf.errorLogs,
  };
}

export function registerMultiBackendRoutes(app: express.Application): void {
  app.get('/api/multi-backend/overview', async (req, res) => {
    const admin = await requireBackendAdmin(req, res);
    if (!admin) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json(await buildMultiBackendOverview(false));
  });

  app.post('/api/multi-backend/health-check', async (req, res) => {
    const admin = await requireBackendAdmin(req, res);
    if (!admin) return;
    await evaluateDualFirebaseHealthAndRecovery().catch(() => null);
    res.json(await buildMultiBackendOverview(true));
  });

  app.get('/api/multi-backend/setup-checklist', async (req, res) => {
    const admin = await requireBackendAdmin(req, res);
    if (!admin) return;
    const overview = await buildMultiBackendOverview(false);
    res.json({
      ok: true,
      setupChecklist: overview.setupChecklist,
      configuredCount: overview.services.filter((s) => s.configured).length,
      totalServices: overview.services.length,
    });
  });

  app.put('/api/multi-backend/config', async (req, res) => {
    const admin = await requireBackendAdmin(req, res);
    if (!admin) return;
    const body = (req.body || {}) as {
      serviceKey?: ManagedServiceKey;
      enabled?: boolean;
      warnThresholdPct?: number;
      criticalThresholdPct?: number;
    };
    const state = loadState();
    if (body.serviceKey && SERVICE_KEYS.includes(body.serviceKey)) {
      const target = state.services[body.serviceKey];
      if (typeof body.enabled === 'boolean') target.enabled = body.enabled;
      if (typeof body.warnThresholdPct === 'number') {
        target.warnThresholdPct = Math.max(30, Math.min(95, Math.round(body.warnThresholdPct)));
      }
      if (typeof body.criticalThresholdPct === 'number') {
        target.criticalThresholdPct = Math.max(
          target.warnThresholdPct + 1,
          Math.min(99, Math.round(body.criticalThresholdPct))
        );
      }
      pushLog(state, body.serviceKey, 'config', `${admin.email} updated ${body.serviceKey} (enabled=${target.enabled}).`);
      saveState(state);
    }
    res.json(await buildMultiBackendOverview(false));
  });

  // Cloudinary signed upload signature endpoint (server-only secret)
  app.post('/api/multi-backend/cloudinary/sign', async (req, res) => {
    const authHeader = req.headers.authorization;
    const verified = authHeader ? await verifyFirebaseBearerToken(authHeader).catch(() => null) : null;
    if (!verified?.uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const folder = typeof req.body?.folder === 'string' ? req.body.folder : 'nexus-uploads';
    const signed = buildCloudinarySignedUploadParams(folder);
    if (!signed.ok) {
      res.status(503).json({ ok: false, status: 'not_configured', error: signed.error });
      return;
    }
    res.json(signed);
  });

  // Admin: Upstash Redis PING test
  app.post('/api/multi-backend/redis/test', async (req, res) => {
    const admin = await requireBackendAdmin(req, res);
    if (!admin) return;
    const ping = await upstashCommand(['PING']);
    res.json({
      ok: ping.ok,
      status: !getUpstashCredentials().url ? 'not_configured' : ping.ok ? 'healthy' : 'error',
      latencyMs: ping.latencyMs,
      result: ping.result ?? null,
      error: ping.error ?? null,
    });
  });

  // Admin: OneSignal connectivity test (never sends to all users on health test)
  app.post('/api/multi-backend/onesignal/test', async (req, res) => {
    const admin = await requireBackendAdmin(req, res);
    if (!admin) return;
    const probe = await probeOneSignalHealth();
    res.json({
      ok: probe.status === 'healthy',
      ...probe,
    });
  });
}
