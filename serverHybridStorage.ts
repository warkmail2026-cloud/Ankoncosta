import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import {
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { verifySuperAdminRequest } from './serverSecurity.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

export const R2_FREE_TIER_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB
export const SUPABASE_FREE_TIER_BYTES = 1 * 1024 * 1024 * 1024; // 1 GB
const MAX_UPLOAD_BYTES = 16 * 1024 * 1024; // 16 MB binary cap (fits 24 MB JSON base64 limit)
const ALLOWED_MEDIA_PREFIXES = new Set(['chat', 'stories', 'avatars', 'voice', 'documents']);

const ALLOWED_MIME_PATTERNS = [
  /^image\/(jpeg|jpg|png|webp|gif|avif|heic|heif)$/i,
  /^video\/(mp4|webm|quicktime|3gpp)$/i,
  /^audio\/(webm|ogg|mpeg|mp3|mp4|aac|wav|x-m4a)$/i,
  /^application\/pdf$/i,
  /^text\/plain$/i,
  /^application\/(zip|x-zip-compressed|msword|vnd\.openxmlformats-officedocument\.[a-zA-Z0-9._-]+)$/i,
];

export interface HybridStoragePolicyConfig {
  warningThresholdPct: number;
  autoBackupAvatars: boolean;
  autoBackupDocuments: boolean;
  preferredStorageMode: 'hybrid_r2' | 'firebase_only';
  updatedAtMs: number;
  updatedByEmail?: string;
}

interface RetryBackupJob {
  id: string;
  uid: string;
  objectKey: string;
  mediaType: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  attempts: number;
  lastError: string;
  createdAtMs: number;
  nextRetryAtMs: number;
}

interface MediaObjectSummary {
  id: string;
  uid: string;
  mediaType: string;
  objectKey: string;
  publicUrl: string;
  sizeBytes: number;
  mimeType: string;
  sha256: string;
  provider: 'r2';
  supabaseBackupPath?: string;
  backupStatus: 'none' | 'backed_up' | 'pending_retry' | 'failed';
  createdAtMs: number;
  expiresAtMs?: number;
}

const DEFAULT_STORAGE_POLICY: HybridStoragePolicyConfig = {
  warningThresholdPct: 80,
  autoBackupAvatars: true,
  autoBackupDocuments: true,
  preferredStorageMode: 'hybrid_r2',
  updatedAtMs: 0,
};

let storagePolicyCache: { value: HybridStoragePolicyConfig; fetchedAtMs: number } | null = null;
const memoryMediaRegistry = new Map<string, MediaObjectSummary>();
const backupRetryQueue = new Map<string, RetryBackupJob>();
const recentStorageErrors: Array<{
  id: string;
  stage: string;
  objectKey: string;
  message: string;
  createdAtMs: number;
}> = [];

function recordStorageError(stage: string, objectKey: string, message: string) {
  recentStorageErrors.unshift({
    id: `sterr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    stage,
    objectKey,
    message: message.slice(0, 240),
    createdAtMs: Date.now(),
  });
  if (recentStorageErrors.length > 50) recentStorageErrors.length = 50;
}

function getFirestoreDocsBaseUrl(): string | null {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents`;
}

export interface StoredR2Credentials {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicUrl: string;
  enabled: boolean;
  priority: 'firebase_primary_r2_failover' | 'r2_primary_firebase_failover' | 'firebase_only' | 'r2_only';
  updatedAtMs: number;
  updatedByEmail: string;
}

function getR2MasterKey(): Buffer {
  const envSecret =
    (process.env.MULTI_FIREBASE_MASTER_KEY ||
      process.env.AI_MASTER_KEY ||
      process.env.SESSION_SECRET ||
      'nexus-r2-secure-vault-key-default').trim();
  return crypto.createHash('sha256').update(`nexus-r2:${envSecret}`).digest();
}

function encryptR2Payload(plain: string): string {
  const key = getR2MasterKey();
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

function decryptR2Payload(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as { iv: string; tag: string; data: string };
    const decipher = crypto.createDecipheriv('aes-256-gcm', getR2MasterKey(), Buffer.from(parsed.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(parsed.data, 'base64')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

export function loadStoredR2Credentials(): Partial<StoredR2Credentials> | null {
  const filePath = getServerDataFilePath('.r2-credentials.enc.json', __dirname);
  try {
    if (fs.existsSync(filePath)) {
      const dec = decryptR2Payload(fs.readFileSync(filePath, 'utf8'));
      if (dec) return JSON.parse(dec);
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveStoredR2Credentials(creds: StoredR2Credentials): void {
  const filePath = getServerDataFilePath('.r2-credentials.enc.json', __dirname);
  try {
    fs.writeFileSync(filePath, encryptR2Payload(JSON.stringify(creds)), { mode: 0o600 });
  } catch {
    // ignore
  }
}

function getR2EnvConfig() {
  const saved = loadStoredR2Credentials();
  const accountId = (saved?.accountId || process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (saved?.accessKeyId || process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (saved?.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (saved?.bucketName || process.env.R2_BUCKET_NAME || '').trim();
  const publicUrl = (saved?.publicUrl || process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const enabled = saved?.enabled ?? true;
  const priority = saved?.priority || 'firebase_primary_r2_failover';
  const configured = Boolean(accountId && accessKeyId && secretAccessKey && bucketName);

  return {
    configured,
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicUrl,
    endpointHost: accountId ? `${accountId}.r2.cloudflarestorage.com` : '',
    enabled,
    priority,
  };
}

export async function testR2Connection(creds?: {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}): Promise<{ ok: boolean; latencyMs: number; detail: string; error?: string }> {
  const r2 = getR2EnvConfig();
  const accountId = (creds?.accountId || r2.accountId).trim();
  const accessKeyId = (creds?.accessKeyId || r2.accessKeyId).trim();
  const secretAccessKey = (creds?.secretAccessKey || r2.secretAccessKey).trim();
  const bucketName = (creds?.bucketName || r2.bucketName).trim();

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
    return {
      ok: false,
      latencyMs: 0,
      detail: 'Incomplete credentials',
      error: 'R2 Account ID, Access Key ID, Secret Access Key, and Bucket Name are required.',
    };
  }

  const start = Date.now();
  const endpointHost = `${accountId}.r2.cloudflarestorage.com`;
  const { amzDate, dateStamp } = formatAmzDates();
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const canonicalUri = `/${encodeRfc3986Path(bucketName)}/`;
  const queryParams = 'max-keys=1';
  const canonicalQuery = 'max-keys=1';
  const payloadHashHex = crypto.createHash('sha256').update('', 'utf8').digest('hex');

  const canonicalHeaders = `host:${endpointHost}\nx-amz-content-sha256:${payloadHashHex}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHashHex,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    crypto.createHash('sha256').update(canonicalRequest, 'utf8').digest('hex'),
  ].join('\n');

  const signingKey = getAwsSigningKey(secretAccessKey, dateStamp);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');
  const authHeader = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const res = await fetch(`https://${endpointHost}${canonicalUri}?${queryParams}`, {
      method: 'GET',
      headers: {
        Host: endpointHost,
        'x-amz-date': amzDate,
        'x-amz-content-sha256': payloadHashHex,
        Authorization: authHeader,
      },
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Date.now() - start;
    if (res.ok || res.status === 200 || res.status === 204) {
      return {
        ok: true,
        latencyMs,
        detail: `Cloudflare R2 bucket "${bucketName}" authenticated and reachable (${latencyMs}ms).`,
      };
    }
    const errText = await res.text().catch(() => '');
    return {
      ok: false,
      latencyMs,
      detail: `R2 returned HTTP ${res.status}`,
      error: errText.slice(0, 200) || `HTTP error ${res.status}`,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    return {
      ok: false,
      latencyMs,
      detail: 'Connection timed out or network error',
      error: err instanceof Error ? err.message : 'Network failure.',
    };
  }
}

function getSupabaseEnvConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'nexus-backups').trim() || 'nexus-backups';
  const configured = Boolean(url && serviceRoleKey && bucket);
  return {
    configured,
    url,
    serviceRoleKey,
    bucket,
  };
}

function isAllowedMimeType(mime: string): boolean {
  const clean = mime.split(';')[0].trim().toLowerCase();
  return ALLOWED_MIME_PATTERNS.some((rx) => rx.test(clean));
}

function sanitizeKeySegment(raw: string): string {
  return raw
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 120);
}

function encodeRfc3986Path(pathStr: string): string {
  return pathStr
    .split('/')
    .map((seg) =>
      encodeURIComponent(seg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    )
    .join('/');
}

function hmacSha256(key: crypto.BinaryLike, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function getAwsSigningKey(secretKey: string, dateStamp: string, region = 'auto', service = 's3'): Buffer {
  const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function formatAmzDates(now = new Date()): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function signR2Request(params: {
  method: 'PUT' | 'GET' | 'DELETE' | 'HEAD';
  objectKey: string;
  queryParams?: Record<string, string>;
  payloadHashHex: string;
  contentType?: string;
}): { url: string; headers: Record<string, string> } {
  const r2 = getR2EnvConfig();
  if (!r2.configured) throw new Error('Cloudflare R2 credentials are not configured.');
  const { amzDate, dateStamp } = formatAmzDates();
  const canonicalUri = `/${encodeRfc3986Path(r2.bucketName)}${
    params.objectKey ? `/${encodeRfc3986Path(params.objectKey)}` : ''
  }`;

  const qEntries = Object.entries(params.queryParams || {}).sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = qEntries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const hdrsToSign: Array<[string, string]> = [
    ['host', r2.endpointHost],
    ['x-amz-content-sha256', params.payloadHashHex],
    ['x-amz-date', amzDate],
  ];
  if (params.contentType) {
    hdrsToSign.push(['content-type', params.contentType]);
  }
  hdrsToSign.sort(([a], [b]) => a.localeCompare(b));

  const canonicalHeaders = hdrsToSign.map(([k, v]) => `${k}:${v}\n`).join('');
  const signedHeaders = hdrsToSign.map(([k]) => k).join(';');
  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    params.payloadHashHex,
  ].join('\n');

  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    crypto.createHash('sha256').update(canonicalRequest, 'utf8').digest('hex'),
  ].join('\n');

  const signingKey = getAwsSigningKey(r2.secretAccessKey, dateStamp);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${r2.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const outHeaders: Record<string, string> = {
    Authorization: authorization,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': params.payloadHashHex,
  };
  if (params.contentType) {
    outHeaders['Content-Type'] = params.contentType;
  }

  return {
    url: `https://${r2.endpointHost}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`,
    headers: outHeaders,
  };
}

function createR2PresignedUrl(params: {
  method: 'PUT' | 'GET';
  objectKey: string;
  expiresInSec?: number;
  contentType?: string;
}): string {
  const r2 = getR2EnvConfig();
  if (!r2.configured) throw new Error('Cloudflare R2 credentials are not configured.');
  const expiresInSec = Math.max(60, Math.min(3600, params.expiresInSec || 300));
  const { amzDate, dateStamp } = formatAmzDates();
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const canonicalUri = `/${encodeRfc3986Path(r2.bucketName)}/${encodeRfc3986Path(params.objectKey)}`;

  const queryMap: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${r2.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresInSec),
    'X-Amz-SignedHeaders': params.contentType ? 'content-type;host' : 'host',
  };

  const canonicalQuery = Object.entries(queryMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeRfc3986Path(k)}=${encodeRfc3986Path(v)}`)
    .join('&');

  const canonicalHeaders = params.contentType
    ? `content-type:${params.contentType}\nhost:${r2.endpointHost}\n`
    : `host:${r2.endpointHost}\n`;
  const signedHeaders = params.contentType ? 'content-type;host' : 'host';

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    crypto.createHash('sha256').update(canonicalRequest, 'utf8').digest('hex'),
  ].join('\n');

  const signingKey = getAwsSigningKey(r2.secretAccessKey, dateStamp);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  return `https://${r2.endpointHost}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

async function putObjectToR2(params: {
  objectKey: string;
  buffer: Buffer;
  contentType: string;
}): Promise<{ sha256: string; publicUrl: string }> {
  const r2 = getR2EnvConfig();
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const signed = signR2Request({
    method: 'PUT',
    objectKey: params.objectKey,
    payloadHashHex: sha256,
    contentType: params.contentType,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(signed.url, {
      method: 'PUT',
      headers: {
        ...signed.headers,
        'Content-Length': String(params.buffer.byteLength),
      },
      body: new Uint8Array(params.buffer),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`R2 upload failed (HTTP ${res.status}): ${errBody.slice(0, 120)}`);
    }
  } finally {
    clearTimeout(timer);
  }

  const publicUrl = r2.publicUrl
    ? `${r2.publicUrl}/${encodeRfc3986Path(params.objectKey)}`
    : createR2PresignedUrl({ method: 'GET', objectKey: params.objectKey, expiresInSec: 3600 });

  return { sha256, publicUrl };
}

async function getObjectFromR2(objectKey: string): Promise<Buffer> {
  const emptyHash = crypto.createHash('sha256').update('').digest('hex');
  const signed = signR2Request({
    method: 'GET',
    objectKey,
    payloadHashHex: emptyHash,
  });
  const res = await fetch(signed.url, { method: 'GET', headers: signed.headers });
  if (!res.ok) {
    throw new Error(`R2 download failed (HTTP ${res.status}).`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function deleteObjectFromR2(objectKey: string): Promise<boolean> {
  const r2 = getR2EnvConfig();
  if (!r2.configured) return false;
  const emptyHash = crypto.createHash('sha256').update('').digest('hex');
  const signed = signR2Request({
    method: 'DELETE',
    objectKey,
    payloadHashHex: emptyHash,
  });
  const res = await fetch(signed.url, { method: 'DELETE', headers: signed.headers });
  return res.ok || res.status === 204 || res.status === 404;
}

async function listR2BucketUsage(maxKeys = 1000): Promise<{ totalBytes: number; objectCount: number } | null> {
  const r2 = getR2EnvConfig();
  if (!r2.configured) return null;
  const emptyHash = crypto.createHash('sha256').update('').digest('hex');
  const signed = signR2Request({
    method: 'GET',
    objectKey: '',
    queryParams: { 'list-type': '2', 'max-keys': String(maxKeys) },
    payloadHashHex: emptyHash,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(signed.url, { method: 'GET', headers: signed.headers, signal: controller.signal });
    if (!res.ok) return null;
    const xml = await res.text();
    let totalBytes = 0;
    let objectCount = 0;
    const sizeMatches = xml.matchAll(/<Size>(\d+)<\/Size>/g);
    for (const m of sizeMatches) {
      totalBytes += Number(m[1] || 0);
      objectCount += 1;
    }
    return { totalBytes, objectCount };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function uploadBackupToSupabase(params: {
  objectKey: string;
  buffer: Buffer;
  contentType: string;
  sha256: string;
}): Promise<{ backupPath: string; deduped: boolean }> {
  const sb = getSupabaseEnvConfig();
  if (!sb.configured) {
    throw new Error('Supabase Storage credentials are not configured.');
  }
  // Check dedupe against existing registry
  for (const item of memoryMediaRegistry.values()) {
    if (item.sha256 === params.sha256 && item.backupStatus === 'backed_up' && item.supabaseBackupPath) {
      return { backupPath: item.supabaseBackupPath, deduped: true };
    }
  }

  const backupPath = `backups/${params.sha256.slice(0, 16)}_${path.posix.basename(params.objectKey)}`;
  const targetUrl = `${sb.url}/storage/v1/object/${encodeURIComponent(sb.bucket)}/${encodeRfc3986Path(backupPath)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        apikey: sb.serviceRoleKey,
        Authorization: `Bearer ${sb.serviceRoleKey}`,
        'Content-Type': params.contentType,
        'x-upsert': 'true',
      },
      body: new Uint8Array(params.buffer),
      signal: controller.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Supabase backup HTTP ${res.status}: ${txt.slice(0, 120)}`);
    }
    return { backupPath, deduped: false };
  } finally {
    clearTimeout(timer);
  }
}

async function createSupabaseSignedUrl(backupPath: string, expiresInSec = 300): Promise<string> {
  const sb = getSupabaseEnvConfig();
  if (!sb.configured) throw new Error('Supabase Storage credentials not configured.');
  const endpoint = `${sb.url}/storage/v1/object/sign/${encodeURIComponent(sb.bucket)}/${encodeRfc3986Path(backupPath)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      apikey: sb.serviceRoleKey,
      Authorization: `Bearer ${sb.serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn: expiresInSec }),
  });
  if (!res.ok) {
    throw new Error(`Supabase signed URL failed (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as { signedURL?: string; signedUrl?: string };
  const rel = data.signedURL || data.signedUrl || '';
  if (!rel) throw new Error('Empty Supabase signed URL response.');
  return rel.startsWith('http') ? rel : `${sb.url}/storage/v1${rel.startsWith('/') ? rel : `/${rel}`}`;
}

async function deleteObjectFromSupabase(backupPath: string): Promise<void> {
  const sb = getSupabaseEnvConfig();
  if (!sb.configured || !backupPath) return;
  await fetch(`${sb.url}/storage/v1/object/${encodeURIComponent(sb.bucket)}`, {
    method: 'DELETE',
    headers: {
      apikey: sb.serviceRoleKey,
      Authorization: `Bearer ${sb.serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prefixes: [backupPath] }),
  }).catch(() => {});
}

async function writeMediaMetadataToFirestore(record: MediaObjectSummary, idToken: string): Promise<void> {
  const baseUrl = getFirestoreDocsBaseUrl();
  if (!baseUrl || !idToken) return;
  await fetch(`${baseUrl}/media_objects/${encodeURIComponent(record.id)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        id: { stringValue: record.id },
        uid: { stringValue: record.uid },
        mediaType: { stringValue: record.mediaType },
        objectKey: { stringValue: record.objectKey },
        publicUrl: { stringValue: record.publicUrl.slice(0, 900) },
        sizeBytes: { integerValue: String(record.sizeBytes) },
        mimeType: { stringValue: record.mimeType },
        sha256: { stringValue: record.sha256 },
        provider: { stringValue: record.provider },
        supabaseBackupPath: { stringValue: record.supabaseBackupPath || '' },
        backupStatus: { stringValue: record.backupStatus },
        createdAtMs: { integerValue: String(record.createdAtMs) },
        expiresAtMs: { integerValue: String(record.expiresAtMs || 0) },
      },
    }),
  }).catch(() => {});
}

async function getStoragePolicy(bearerToken?: string): Promise<HybridStoragePolicyConfig> {
  const now = Date.now();
  if (storagePolicyCache && now - storagePolicyCache.fetchedAtMs < 30_000) {
    return storagePolicyCache.value;
  }
  const baseUrl = getFirestoreDocsBaseUrl();
  if (baseUrl && bearerToken) {
    try {
      const res = await fetch(`${baseUrl}/app_config/hybrid_storage`, {
        headers: { Authorization: `Bearer ${bearerToken}` },
      });
      if (res.ok) {
        const parsed = (await res.json()) as {
          fields?: Record<
            string,
            { integerValue?: string; booleanValue?: boolean; stringValue?: string }
          >;
        };
        const f = parsed.fields || {};
        const next: HybridStoragePolicyConfig = {
          warningThresholdPct: Math.max(
            50,
            Math.min(95, Number(f.warningThresholdPct?.integerValue || 80))
          ),
          autoBackupAvatars: f.autoBackupAvatars?.booleanValue ?? true,
          autoBackupDocuments: f.autoBackupDocuments?.booleanValue ?? true,
          preferredStorageMode:
            f.preferredStorageMode?.stringValue === 'firebase_only' ? 'firebase_only' : 'hybrid_r2',
          updatedAtMs: Number(f.updatedAtMs?.integerValue || 0),
          updatedByEmail: f.updatedByEmail?.stringValue || undefined,
        };
        storagePolicyCache = { value: next, fetchedAtMs: now };
        return next;
      }
    } catch {
      // ignore read failure
    }
  }
  return storagePolicyCache?.value || DEFAULT_STORAGE_POLICY;
}

function computeLocalUsageMetrics() {
  let r2UsedBytes = 0;
  let supabaseUsedBytes = 0;
  const byType: Record<string, { count: number; bytes: number }> = {};

  for (const obj of memoryMediaRegistry.values()) {
    r2UsedBytes += obj.sizeBytes;
    if (obj.backupStatus === 'backed_up' && obj.supabaseBackupPath) {
      supabaseUsedBytes += obj.sizeBytes;
    }
    const cur = byType[obj.mediaType] || { count: 0, bytes: 0 };
    cur.count += 1;
    cur.bytes += obj.sizeBytes;
    byType[obj.mediaType] = cur;
  }

  return {
    r2UsedBytes,
    supabaseUsedBytes,
    mediaCount: memoryMediaRegistry.size,
    byType,
  };
}

export function registerHybridStorageRoutes(app: express.Application): void {
  app.get('/api/storage/status', async (req, res) => {
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const policy = await getStoragePolicy(idToken);
      const r2 = getR2EnvConfig();
      const sb = getSupabaseEnvConfig();
      const metrics = computeLocalUsageMetrics();
      const r2UsagePct = Math.min(100, Math.round((metrics.r2UsedBytes / R2_FREE_TIER_BYTES) * 100));
      const supabaseUsagePct = Math.min(
        100,
        Math.round((metrics.supabaseUsedBytes / SUPABASE_FREE_TIER_BYTES) * 100)
      );

      res.json({
        ok: true,
        r2Configured: r2.configured && policy.preferredStorageMode === 'hybrid_r2',
        r2SecretPresent: r2.configured,
        supabaseConfigured: sb.configured,
        preferredStorageMode: policy.preferredStorageMode,
        maxUploadBytes: MAX_UPLOAD_BYTES,
        r2UsagePct,
        supabaseUsagePct,
        r2NearQuota: r2UsagePct >= policy.warningThresholdPct,
        supabaseNearQuota: supabaseUsagePct >= policy.warningThresholdPct,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized storage status request.',
      });
    }
  });

  app.post('/api/storage/upload', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const r2 = getR2EnvConfig();
      if (!r2.configured) {
        res.status(503).json({
          ok: false,
          fallbackToFirebase: true,
          error: 'Cloudflare R2 credentials are not configured on this server yet.',
        });
        return;
      }

      const body = (req.body || {}) as {
        mediaType?: string;
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        expiresAtMs?: number;
        backupCritical?: boolean;
      };

      const mediaType = String(body.mediaType || 'chat').trim().toLowerCase();
      if (!ALLOWED_MEDIA_PREFIXES.has(mediaType)) {
        res.status(400).json({ ok: false, error: 'Unsupported media category.' });
        return;
      }
      const mimeType = String(body.mimeType || 'application/octet-stream').trim().toLowerCase();
      if (mimeType.startsWith('video/')) {
        res.status(413).json({
          ok: false,
          directStorageRequired: true,
          error: 'Large video uploads must go directly from the client to Firebase Storage using uploadBytesResumable().',
        });
        return;
      }
      if (!isAllowedMimeType(mimeType)) {
        res.status(400).json({ ok: false, error: 'Unsupported or unsafe file MIME type.' });
        return;
      }
      const b64 = String(body.base64Data || '').trim();
      if (!b64) {
        res.status(400).json({ ok: false, error: 'Missing file payload.' });
        return;
      }
      const buffer = Buffer.from(b64, 'base64');
      if (buffer.byteLength === 0) {
        res.status(400).json({ ok: false, error: 'Uploaded file is empty.' });
        return;
      }
      if (buffer.byteLength > MAX_UPLOAD_BYTES) {
        res.status(413).json({
          ok: false,
          directStorageRequired: true,
          error: 'File exceeds the 16 MB Express JSON relay cap. Upload directly to Firebase Storage using uploadBytesResumable().',
        });
        return;
      }

      const metrics = computeLocalUsageMetrics();
      if (metrics.r2UsedBytes + buffer.byteLength > R2_FREE_TIER_BYTES) {
        res.status(507).json({
          ok: false,
          error: 'Cloudflare R2 free-tier storage quota reached. Clean old media or expand quota.',
        });
        return;
      }

      const safeName = sanitizeKeySegment(String(body.fileName || 'media.bin')) || 'media.bin';
      const objectId = `med_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const objectKey = `${mediaType}/${authUser.uid}/${Date.now()}_${safeName}`;

      const uploaded = await putObjectToR2({
        objectKey,
        buffer,
        contentType: mimeType,
      });

      const policy = await getStoragePolicy(idToken);
      const sb = getSupabaseEnvConfig();
      const shouldBackup =
        sb.configured &&
        (Boolean(body.backupCritical) ||
          (mediaType === 'avatars' && policy.autoBackupAvatars) ||
          (mediaType === 'documents' && policy.autoBackupDocuments));

      let backupStatus: MediaObjectSummary['backupStatus'] = 'none';
      let supabaseBackupPath = '';

      if (shouldBackup) {
        const sbQuotaBlocked = metrics.supabaseUsedBytes + buffer.byteLength > SUPABASE_FREE_TIER_BYTES;
        if (sbQuotaBlocked) {
          backupStatus = 'failed';
          recordStorageError('supabase_quota', objectKey, 'Supabase 1 GB backup limit reached; original kept in R2.');
        } else {
          try {
            const bk = await uploadBackupToSupabase({
              objectKey,
              buffer,
              contentType: mimeType,
              sha256: uploaded.sha256,
            });
            supabaseBackupPath = bk.backupPath;
            backupStatus = 'backed_up';
          } catch (bkErr) {
            const msg = bkErr instanceof Error ? bkErr.message : 'Supabase backup failed.';
            backupStatus = 'pending_retry';
            recordStorageError('supabase_backup', objectKey, msg);
            backupRetryQueue.set(objectId, {
              id: objectId,
              uid: authUser.uid,
              objectKey,
              mediaType,
              mimeType,
              sizeBytes: buffer.byteLength,
              sha256: uploaded.sha256,
              attempts: 1,
              lastError: msg,
              createdAtMs: Date.now(),
              nextRetryAtMs: Date.now() + 60_000,
            });
          }
        }
      }

      const record: MediaObjectSummary = {
        id: objectId,
        uid: authUser.uid,
        mediaType,
        objectKey,
        publicUrl: uploaded.publicUrl,
        sizeBytes: buffer.byteLength,
        mimeType,
        sha256: uploaded.sha256,
        provider: 'r2',
        supabaseBackupPath: supabaseBackupPath || undefined,
        backupStatus,
        createdAtMs: Date.now(),
        expiresAtMs:
          typeof body.expiresAtMs === 'number' && body.expiresAtMs > 0
            ? body.expiresAtMs
            : mediaType === 'stories'
              ? Date.now() + 24 * 60 * 60 * 1000
              : undefined,
      };
      memoryMediaRegistry.set(objectId, record);
      await writeMediaMetadataToFirestore(record, idToken);

      res.json({
        ok: true,
        objectId,
        objectKey,
        url: uploaded.publicUrl,
        provider: 'r2',
        sha256: uploaded.sha256,
        sizeBytes: buffer.byteLength,
        backupStatus,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Hybrid media upload failed.';
      res.status(msg.toLowerCase().includes('token') ? 401 : 500).json({ ok: false, error: msg });
    }
  });

  app.post('/api/storage/signed-url', async (req, res) => {
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { objectKey?: string; objectId?: string };
      const item =
        (body.objectId ? memoryMediaRegistry.get(String(body.objectId).trim()) : undefined) ||
        undefined;
      const objectKey = String(item?.objectKey || body.objectKey || '').trim();
      if (
        !objectKey ||
        objectKey.includes('..') ||
        !/^(chat|stories|avatars|voice|documents)\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(objectKey)
      ) {
        res.status(400).json({ ok: false, error: 'Invalid or missing objectKey.' });
        return;
      }
      const r2 = getR2EnvConfig();
      if (r2.configured) {
        const url = r2.publicUrl
          ? `${r2.publicUrl}/${encodeRfc3986Path(objectKey)}`
          : createR2PresignedUrl({ method: 'GET', objectKey, expiresInSec: 3600 });
        res.json({ ok: true, url, provider: 'r2', temporary: !r2.publicUrl });
        return;
      }
      if (item?.supabaseBackupPath) {
        const url = await createSupabaseSignedUrl(item.supabaseBackupPath, 3600);
        res.json({ ok: true, url, provider: 'supabase', temporary: true });
        return;
      }
      res.status(503).json({ ok: false, error: 'Cloud storage signing is not configured on this server.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized signed-url request.';
      res.status(401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/storage/restore', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { objectId?: string; objectKey?: string };
      const item =
        (body.objectId ? memoryMediaRegistry.get(body.objectId) : undefined) ||
        Array.from(memoryMediaRegistry.values()).find((x) => x.objectKey === body.objectKey);
      if (!item) {
        res.status(404).json({ ok: false, error: 'Media record not found.' });
        return;
      }
      if (item.uid !== authUser.uid) {
        await verifySuperAdminRequest(req);
      }
      if (!item.supabaseBackupPath) {
        res.status(404).json({ ok: false, error: 'No Supabase backup exists for this file.' });
        return;
      }
      const signedUrl = await createSupabaseSignedUrl(item.supabaseBackupPath, 300);
      res.json({ ok: true, restoreUrl: signedUrl, sha256: item.sha256 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Restore failed.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.delete('/api/storage/object', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { objectId?: string; objectKey?: string };
      const targetKey = String(body.objectKey || '').trim();
      const targetId = String(body.objectId || '').trim();
      const item =
        (targetId ? memoryMediaRegistry.get(targetId) : undefined) ||
        Array.from(memoryMediaRegistry.values()).find((x) => x.objectKey === targetKey);

      const resolvedKey = item?.objectKey || targetKey;
      if (!resolvedKey) {
        res.status(400).json({ ok: false, error: 'Missing objectKey or objectId.' });
        return;
      }
      // Enforce ownership unless Super Admin
      const expectedSegment = `/${authUser.uid}/`;
      if (!resolvedKey.includes(expectedSegment)) {
        await verifySuperAdminRequest(req);
      }

      await deleteObjectFromR2(resolvedKey);
      if (item?.supabaseBackupPath) {
        await deleteObjectFromSupabase(item.supabaseBackupPath);
      }
      if (item) {
        memoryMediaRegistry.delete(item.id);
        backupRetryQueue.delete(item.id);
      }
      res.json({ ok: true, deletedKey: resolvedKey });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.get('/api/admin/storage/overview', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      const r2 = getR2EnvConfig();
      const sb = getSupabaseEnvConfig();
      const policy = await getStoragePolicy(admin.idToken);
      const local = computeLocalUsageMetrics();
      const liveR2Scan = r2.configured ? await listR2BucketUsage(1000) : null;

      const r2UsedBytes = Math.max(local.r2UsedBytes, liveR2Scan?.totalBytes || 0);
      const r2UsagePct = Math.min(100, Math.round((r2UsedBytes / R2_FREE_TIER_BYTES) * 100));
      const supabaseUsagePct = Math.min(
        100,
        Math.round((local.supabaseUsedBytes / SUPABASE_FREE_TIER_BYTES) * 100)
      );

      res.json({
        ok: true,
        policy,
        r2: {
          configured: r2.configured,
          bucketName: r2.bucketName || 'Not set',
          publicUrlConfigured: Boolean(r2.publicUrl),
          usedBytes: r2UsedBytes,
          limitBytes: R2_FREE_TIER_BYTES,
          usagePct: r2UsagePct,
          objectCount: Math.max(local.mediaCount, liveR2Scan?.objectCount || 0),
          warningTriggered: r2UsagePct >= policy.warningThresholdPct,
        },
        supabase: {
          configured: sb.configured,
          bucketName: sb.bucket,
          usedBytes: local.supabaseUsedBytes,
          limitBytes: SUPABASE_FREE_TIER_BYTES,
          usagePct: supabaseUsagePct,
          warningTriggered: supabaseUsagePct >= policy.warningThresholdPct,
          pendingRetryCount: backupRetryQueue.size,
        },
        byType: local.byType,
        recentErrors: recentStorageErrors.slice(0, 20),
        retryQueue: Array.from(backupRetryQueue.values()).slice(0, 20),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/admin/storage/config', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      const body = (req.body || {}) as Partial<HybridStoragePolicyConfig>;
      const prev = await getStoragePolicy(admin.idToken);
      const next: HybridStoragePolicyConfig = {
        warningThresholdPct: Math.max(
          50,
          Math.min(95, Math.round(Number(body.warningThresholdPct ?? prev.warningThresholdPct)))
        ),
        autoBackupAvatars:
          typeof body.autoBackupAvatars === 'boolean' ? body.autoBackupAvatars : prev.autoBackupAvatars,
        autoBackupDocuments:
          typeof body.autoBackupDocuments === 'boolean'
            ? body.autoBackupDocuments
            : prev.autoBackupDocuments,
        preferredStorageMode:
          body.preferredStorageMode === 'firebase_only' ? 'firebase_only' : 'hybrid_r2',
        updatedAtMs: Date.now(),
        updatedByEmail: admin.email,
      };
      storagePolicyCache = { value: next, fetchedAtMs: Date.now() };
      const baseUrl = getFirestoreDocsBaseUrl();
      if (baseUrl) {
        await fetch(`${baseUrl}/app_config/hybrid_storage`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${admin.idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: {
              warningThresholdPct: { integerValue: String(next.warningThresholdPct) },
              autoBackupAvatars: { booleanValue: next.autoBackupAvatars },
              autoBackupDocuments: { booleanValue: next.autoBackupDocuments },
              preferredStorageMode: { stringValue: next.preferredStorageMode },
              updatedAtMs: { integerValue: String(next.updatedAtMs) },
              updatedByEmail: { stringValue: admin.email },
            },
          }),
        }).catch(() => {});
      }
      res.json({ ok: true, policy: next });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/admin/storage/retry-backups', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      const sb = getSupabaseEnvConfig();
      if (!sb.configured) {
        res.status(400).json({ ok: false, error: 'Supabase Storage credentials are not configured.' });
        return;
      }
      let succeeded = 0;
      let failed = 0;
      for (const job of Array.from(backupRetryQueue.values())) {
        try {
          const buf = await getObjectFromR2(job.objectKey);
          const bk = await uploadBackupToSupabase({
            objectKey: job.objectKey,
            buffer: buf,
            contentType: job.mimeType,
            sha256: job.sha256,
          });
          const existing = memoryMediaRegistry.get(job.id);
          if (existing) {
            existing.backupStatus = 'backed_up';
            existing.supabaseBackupPath = bk.backupPath;
            await writeMediaMetadataToFirestore(existing, admin.idToken);
          }
          backupRetryQueue.delete(job.id);
          succeeded += 1;
        } catch (err) {
          job.attempts += 1;
          job.lastError = err instanceof Error ? err.message : 'Retry failed';
          job.nextRetryAtMs = Date.now() + Math.min(3600_000, job.attempts * 120_000);
          failed += 1;
        }
      }
      res.json({ ok: true, succeeded, failed, remaining: backupRetryQueue.size });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/admin/storage/cleanup-stories', async (req, res) => {
    try {
      await verifySuperAdminRequest(req);
      const now = Date.now();
      let deletedCount = 0;
      for (const item of Array.from(memoryMediaRegistry.values())) {
        if (item.mediaType === 'stories' && item.expiresAtMs && item.expiresAtMs <= now) {
          await deleteObjectFromR2(item.objectKey);
          if (item.supabaseBackupPath) {
            await deleteObjectFromSupabase(item.supabaseBackupPath);
          }
          memoryMediaRegistry.delete(item.id);
          deletedCount += 1;
        }
      }
      res.json({ ok: true, deletedCount });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  // Presigned upload for direct client-to-R2 upload with zero size limits
  app.post('/api/storage/presigned-upload', async (req, res) => {
    try {
      const user = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!user || !user.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const r2 = getR2EnvConfig();
      if (!r2.configured || !r2.enabled) {
        res.status(503).json({ ok: false, error: 'Cloudflare R2 is not configured or disabled.' });
        return;
      }
      const body = (req.body || {}) as {
        mediaType?: string;
        fileName?: string;
        mimeType?: string;
        fileSize?: number;
      };
      const mediaType = sanitizeKeySegment(body.mediaType || 'chat');
      const safeName = sanitizeKeySegment(body.fileName || 'file');
      const ext = path.extname(safeName) || '';
      const uniqueId = `med_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const objectKey = `${mediaType}/${user.uid}/${uniqueId}${ext}`;
      const mimeType = body.mimeType || 'application/octet-stream';
      const uploadUrl = createR2PresignedUrl({
        method: 'PUT',
        objectKey,
        contentType: mimeType,
        expiresInSec: 900,
      });
      const publicUrl = r2.publicUrl
        ? `${r2.publicUrl}/${encodeRfc3986Path(objectKey)}`
        : createR2PresignedUrl({ method: 'GET', objectKey, expiresInSec: 86400 * 7 });

      res.json({
        ok: true,
        uploadUrl,
        publicUrl,
        objectKey,
        objectId: uniqueId,
        provider: 'r2',
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to generate upload URL.' });
    }
  });

  // GET R2 configuration & masked credentials for Admin Panel
  app.get('/api/admin/storage/r2-credentials', async (req, res) => {
    try {
      await verifySuperAdminRequest(req);
      const r2 = getR2EnvConfig();
      let storageBucket = '';
      try {
        const p = path.join(__dirname, 'firebase-applet-config.json');
        if (fs.existsSync(p)) {
          const cfgJson = JSON.parse(fs.readFileSync(p, 'utf8'));
          storageBucket = String(cfgJson.storageBucket || '').trim();
        }
      } catch {
        // ignore
      }
      res.json({
        ok: true,
        configured: r2.configured,
        accountId: r2.accountId,
        bucketName: r2.bucketName,
        accessKeyId: r2.accessKeyId,
        secretAccessKeyMasked: r2.secretAccessKey ? `••••••••${r2.secretAccessKey.slice(-4)}` : '',
        publicUrl: r2.publicUrl,
        endpointHost: r2.endpointHost,
        enabled: r2.enabled,
        priority: r2.priority,
        firebaseConfigured: Boolean(storageBucket),
        firebaseBucket: storageBucket,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  // POST save R2 credentials securely encrypted on server
  app.post('/api/admin/storage/r2-credentials', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      const body = (req.body || {}) as {
        accountId?: string;
        bucketName?: string;
        accessKeyId?: string;
        secretAccessKey?: string;
        publicUrl?: string;
        enabled?: boolean;
        priority?: 'firebase_primary_r2_failover' | 'r2_primary_firebase_failover' | 'firebase_only' | 'r2_only';
      };

      const existing = loadStoredR2Credentials() || {};
      const accountId = String(body.accountId ?? existing.accountId ?? '').trim();
      const bucketName = String(body.bucketName ?? existing.bucketName ?? '').trim();
      const accessKeyId = String(body.accessKeyId ?? existing.accessKeyId ?? '').trim();
      let secretAccessKey = String(body.secretAccessKey ?? '').trim();
      if (!secretAccessKey && existing.secretAccessKey) {
        secretAccessKey = existing.secretAccessKey;
      }
      const publicUrl = String(body.publicUrl ?? existing.publicUrl ?? '').trim().replace(/\/+$/, '');
      const enabled = typeof body.enabled === 'boolean' ? body.enabled : existing.enabled ?? true;
      const priority = body.priority || existing.priority || 'firebase_primary_r2_failover';

      if (!accountId || !bucketName || !accessKeyId || !secretAccessKey) {
        res.status(400).json({
          ok: false,
          error: 'Account ID, Bucket Name, Access Key ID, and Secret Access Key are required.',
        });
        return;
      }

      saveStoredR2Credentials({
        accountId,
        bucketName,
        accessKeyId,
        secretAccessKey,
        publicUrl,
        enabled,
        priority,
        updatedAtMs: Date.now(),
        updatedByEmail: admin.email || 'admin',
      });

      res.json({ ok: true, message: 'Cloudflare R2 configuration saved successfully.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  // POST test R2 connection with real S3 V4 probe
  app.post('/api/admin/storage/test-r2', async (req, res) => {
    try {
      await verifySuperAdminRequest(req);
      const body = (req.body || {}) as {
        accountId?: string;
        accessKeyId?: string;
        secretAccessKey?: string;
        bucketName?: string;
      };
      const result = await testR2Connection(body.accountId ? {
        accountId: String(body.accountId).trim(),
        accessKeyId: String(body.accessKeyId).trim(),
        secretAccessKey: String(body.secretAccessKey).trim(),
        bucketName: String(body.bucketName).trim(),
      } : undefined);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });
}
