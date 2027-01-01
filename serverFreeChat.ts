import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import {
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

const USAGE_STORE_FILE = getServerDataFilePath('.free-chat-usage.json', __dirname);
const ERROR_LOG_FILE = getServerDataFilePath('.free-chat-errors.json', __dirname);
const NEARBY_TELEMETRY_FILE = getServerDataFilePath('.free-chat-nearby-telemetry.json', __dirname);
const PRIMARY_SUPER_ADMIN_EMAILS = new Set(['ankoncosta65@gmail.com']);
export const FREE_CHAT_EXPIRED_MESSAGE = 'Your limited free chat has been used up.';

type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

interface FsDocument {
  name?: string;
  fields?: Record<string, FsValue>;
}

interface FsWrite {
  update?: {
    name: string;
    fields: Record<string, FsValue>;
  };
  updateMask?: { fieldPaths: string[] };
  updateTransforms?: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }>;
  currentDocument?: { exists: boolean };
}

export interface ServerFreeChatConfig {
  freeChatEnabled: boolean;
  dataSaverAllowed: boolean;
  forceDataSaverDefault: boolean;
  offlineNearbyEnabled: boolean;
  zeroRatedPartnerEnabled: boolean;
  zeroRatedPartnerName: string;
  zeroRatedEndpointUrl: string;
  activeAgreementVerified: boolean;
  maxFreeMessageChars: number;
  enforceLimits: boolean;
  allowanceDurationMinutes: number;
  maxMessagesPerUser: number;
  accessMode: 'all' | 'verified_only' | 'approved_users';
  approvedUids: string[];
}

export interface ServerUserUsageRecord {
  uid: string;
  email: string;
  displayName: string;
  usedMessages: number;
  usedBytes: number;
  firstUsedAtMs: number;
  suspended: boolean;
  approved: boolean;
  lastActiveAtMs: number;
  lastPlatform: string;
  lastError?: string;
  seenClientMsgIds: string[];
}

export interface ServerSystemErrorRecord {
  id: string;
  tsMs: number;
  source:
    | 'free_chat_send'
    | 'allowance'
    | 'nearby_bridge'
    | 'webrtc'
    | 'bluetooth'
    | 'wifi_direct'
    | 'crypto'
    | 'sync';
  code: string;
  message: string;
  uid?: string;
  platform?: string;
}

export interface ServerNearbyDeviceTelemetry {
  deviceId: string;
  uid: string;
  displayName: string;
  platform: 'android_apk' | 'android_web' | 'web';
  bluetoothEnabled: boolean;
  wifiDirectEnabled: boolean;
  webrtcAvailable: boolean;
  discoveryActive: boolean;
  connectedPeersCount: number;
  activeTransports: string[];
  offlinePacketsSent: number;
  offlinePacketsReceived: number;
  pendingSyncCount: number;
  syncedCount: number;
  lastSyncAtMs: number;
  updatedAtMs: number;
}

const DEFAULT_CFG: ServerFreeChatConfig = {
  freeChatEnabled: true,
  dataSaverAllowed: true,
  forceDataSaverDefault: false,
  offlineNearbyEnabled: true,
  zeroRatedPartnerEnabled: false,
  zeroRatedPartnerName: '',
  zeroRatedEndpointUrl: '',
  activeAgreementVerified: false,
  maxFreeMessageChars: 500,
  enforceLimits: false,
  allowanceDurationMinutes: 4320,
  maxMessagesPerUser: 0,
  accessMode: 'all',
  approvedUids: [],
};

function getFirebaseConfig() {
  return readFirebaseAppletConfig(__dirname);
}

function getFsDocsBaseUrl(): string {
  const cfg = getFirebaseConfig();
  if (!cfg.projectId) {
    throw new Error('Firebase project configuration is missing on server.');
  }
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;
}

function getFsDbRoot(): string {
  const cfg = getFirebaseConfig();
  return `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents`;
}

function fromFsValue(val?: FsValue): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((v) => fromFsValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFsValue(v);
    }
    return out;
  }
  return undefined;
}

function docToPlain(doc: FsDocument | null): Record<string, unknown> | null {
  if (!doc || !doc.fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toFsValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function fetchFsPlain(relPath: string, idToken: string): Promise<Record<string, unknown> | null> {
  const base = getFsDocsBaseUrl();
  const encoded = relPath
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${base}/${encoded}`, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const json = (await res.json()) as FsDocument;
    return docToPlain(json);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function commitFsWrites(writes: FsWrite[], idToken: string): Promise<void> {
  const base = getFsDocsBaseUrl();
  const res = await fetch(`${base}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    if (res.status === 409 || txt.includes('ALREADY_EXISTS')) {
      const err = new Error('ALREADY_EXISTS');
      (err as Error & { code?: string }).code = 'ALREADY_EXISTS';
      throw err;
    }
    let readable = '';
    try {
      const parsed = JSON.parse(txt) as { error?: { message?: string } };
      readable = parsed?.error?.message?.trim() || '';
    } catch {
      // Ignore parse error
    }
    throw new Error(`Firestore write failed (${res.status}): ${readable || 'Permission denied or request rejected.'}`);
  }
}

// ============================================================
// PERSISTENT USAGE & ERROR STORES
// ============================================================
const usageMap = new Map<string, ServerUserUsageRecord>();
const nearbyTelemetryMap = new Map<string, ServerNearbyDeviceTelemetry>();
let errorList: ServerSystemErrorRecord[] = [];
let storesInitialized = false;

function loadStores(): void {
  if (storesInitialized) return;
  storesInitialized = true;
  try {
    if (fs.existsSync(USAGE_STORE_FILE)) {
      const raw = fs.readFileSync(USAGE_STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, ServerUserUsageRecord>;
      if (parsed && typeof parsed === 'object') {
        for (const [uid, rec] of Object.entries(parsed)) {
          if (rec && typeof rec.uid === 'string') {
            usageMap.set(uid, {
              ...rec,
              seenClientMsgIds: Array.isArray(rec.seenClientMsgIds)
                ? rec.seenClientMsgIds.slice(-100)
                : [],
            });
          }
        }
      }
    }
  } catch {
    // Ignore malformed file
  }

  try {
    if (fs.existsSync(ERROR_LOG_FILE)) {
      const raw = fs.readFileSync(ERROR_LOG_FILE, 'utf8');
      const parsed = JSON.parse(raw) as ServerSystemErrorRecord[];
      if (Array.isArray(parsed)) {
        errorList = parsed.slice(0, 150);
      }
    }
  } catch {
    // Ignore malformed file
  }

  try {
    if (fs.existsSync(NEARBY_TELEMETRY_FILE)) {
      const raw = fs.readFileSync(NEARBY_TELEMETRY_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, ServerNearbyDeviceTelemetry>;
      if (parsed && typeof parsed === 'object') {
        for (const [key, dev] of Object.entries(parsed)) {
          if (dev && typeof dev.deviceId === 'string') {
            nearbyTelemetryMap.set(key, dev);
          }
        }
      }
    }
  } catch {
    // Ignore malformed telemetry file
  }
}

function persistUsageStore(): void {
  try {
    const obj: Record<string, ServerUserUsageRecord> = {};
    for (const [k, v] of usageMap.entries()) {
      obj[k] = {
        ...v,
        seenClientMsgIds: v.seenClientMsgIds.slice(-100),
      };
    }
    fs.writeFileSync(USAGE_STORE_FILE, JSON.stringify(obj, null, 2), { mode: 0o600 });
  } catch {
    // Ignore disk write error
  }
}

function persistErrorStore(): void {
  try {
    fs.writeFileSync(ERROR_LOG_FILE, JSON.stringify(errorList.slice(0, 150), null, 2), {
      mode: 0o600,
    });
  } catch {
    // Ignore disk write error
  }
}

function persistNearbyTelemetryStore(): void {
  try {
    const entries = Array.from(nearbyTelemetryMap.entries())
      .sort((a, b) => b[1].updatedAtMs - a[1].updatedAtMs)
      .slice(0, 100);
    const obj: Record<string, ServerNearbyDeviceTelemetry> = Object.fromEntries(entries);
    fs.writeFileSync(NEARBY_TELEMETRY_FILE, JSON.stringify(obj, null, 2), { mode: 0o600 });
  } catch {
    // Ignore disk write error
  }
}

export function appendFreeChatSystemError(entry: Omit<ServerSystemErrorRecord, 'id' | 'tsMs'>): void {
  loadStores();
  const next: ServerSystemErrorRecord = {
    id: `err_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    tsMs: Date.now(),
    source: entry.source,
    code: String(entry.code || 'ERR').slice(0, 48),
    message: String(entry.message || 'Unknown system error').slice(0, 260),
    uid: entry.uid ? String(entry.uid).slice(0, 128) : undefined,
    platform: entry.platform ? String(entry.platform).slice(0, 60) : undefined,
  };
  errorList = [next, ...errorList].slice(0, 150);
  persistErrorStore();
}

function ensureUsageRecord(params: {
  uid: string;
  email?: string;
  displayName?: string;
  platform?: string;
}): ServerUserUsageRecord {
  loadStores();
  const existing = usageMap.get(params.uid);
  if (existing) {
    let changed = false;
    if (params.email && params.email !== existing.email) {
      existing.email = params.email.slice(0, 120);
      changed = true;
    }
    if (params.displayName && params.displayName !== existing.displayName) {
      existing.displayName = params.displayName.slice(0, 80);
      changed = true;
    }
    const cleanPlatform = (params.platform || '').slice(0, 40);
    if (cleanPlatform && cleanPlatform !== existing.lastPlatform) {
      existing.lastPlatform = cleanPlatform;
      changed = true;
    }
    if (changed) persistUsageStore();
    return existing;
  }
  const created: ServerUserUsageRecord = {
    uid: params.uid,
    email: (params.email || '').slice(0, 120),
    displayName: (params.displayName || '').slice(0, 80),
    usedMessages: 0,
    usedBytes: 0,
    firstUsedAtMs: 0,
    suspended: false,
    approved: false,
    lastActiveAtMs: Date.now(),
    lastPlatform: (params.platform || 'web').slice(0, 40),
    seenClientMsgIds: [],
  };
  usageMap.set(params.uid, created);
  persistUsageStore();
  return created;
}

function mapFsUsageDoc(uid: string, raw: Record<string, unknown>): ServerUserUsageRecord {
  return {
    uid,
    email: String(raw.email || '').slice(0, 120),
    displayName: String(raw.displayName || '').slice(0, 80),
    usedMessages: Math.max(0, Number(raw.usedMessages) || 0),
    usedBytes: Math.max(0, Number(raw.usedBytes) || 0),
    firstUsedAtMs: Math.max(0, Number(raw.firstUsedAtMs) || 0),
    suspended: Boolean(raw.suspended),
    approved: Boolean(raw.approved),
    lastActiveAtMs: Math.max(0, Number(raw.lastActiveAtMs) || Date.now()),
    lastPlatform: String(raw.lastPlatform || 'web').slice(0, 40),
    ...(typeof raw.lastError === 'string' && raw.lastError ? { lastError: raw.lastError.slice(0, 300) } : {}),
    seenClientMsgIds: Array.isArray(raw.seenClientMsgIds)
      ? raw.seenClientMsgIds.map(String).slice(-100)
      : [],
  };
}

async function hydrateUsageRecordFromFirestore(params: {
  uid: string;
  email?: string;
  displayName?: string;
  platform?: string;
  idToken: string;
}): Promise<ServerUserUsageRecord> {
  loadStores();
  const remote = await fetchFsPlain(`free_chat_usage/${params.uid}`, params.idToken);
  const local = usageMap.get(params.uid);
  if (remote) {
    const mapped = mapFsUsageDoc(params.uid, remote);
    // Merge higher monotonic counters + remote moderation flags
    if (local && local.usedMessages > mapped.usedMessages && !mapped.suspended && mapped.firstUsedAtMs > 0) {
      mapped.usedMessages = local.usedMessages;
      mapped.usedBytes = Math.max(mapped.usedBytes, local.usedBytes);
      mapped.seenClientMsgIds = Array.from(
        new Set([...mapped.seenClientMsgIds, ...local.seenClientMsgIds])
      ).slice(-100);
    }
    if (params.email && !mapped.email) mapped.email = params.email.slice(0, 120);
    if (params.displayName && !mapped.displayName) mapped.displayName = params.displayName.slice(0, 80);
    if (params.platform) mapped.lastPlatform = params.platform.slice(0, 40);
    usageMap.set(params.uid, mapped);
    persistUsageStore();
    return mapped;
  }
  return ensureUsageRecord(params);
}

async function persistUsageRecordToFirestore(
  rec: ServerUserUsageRecord,
  idToken: string
): Promise<void> {
  if (!idToken) return;
  try {
    const root = getFsDbRoot();
    const fields: Record<string, FsValue> = {
      uid: toFsValue(rec.uid),
      email: toFsValue((rec.email || '').slice(0, 120)),
      displayName: toFsValue((rec.displayName || '').slice(0, 80)),
      usedMessages: toFsValue(Math.max(0, Math.round(rec.usedMessages || 0))),
      usedBytes: toFsValue(Math.max(0, Math.round(rec.usedBytes || 0))),
      firstUsedAtMs: toFsValue(Math.max(0, Math.round(rec.firstUsedAtMs || 0))),
      suspended: toFsValue(Boolean(rec.suspended)),
      approved: toFsValue(Boolean(rec.approved)),
      lastActiveAtMs: toFsValue(Math.max(0, Math.round(rec.lastActiveAtMs || Date.now()))),
      lastPlatform: toFsValue((rec.lastPlatform || 'web').slice(0, 40)),
      seenClientMsgIds: toFsValue((rec.seenClientMsgIds || []).slice(-100)),
    };
    if (rec.lastError) {
      fields.lastError = toFsValue(rec.lastError.slice(0, 300));
    }
    await commitFsWrites(
      [
        {
          update: {
            name: `${root}/free_chat_usage/${rec.uid}`,
            fields,
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
      idToken
    );
  } catch {
    // Non-fatal Firestore sync fallback; local disk cache remains updated
  }
}

async function listAllFreeChatUsageFromFirestore(idToken: string): Promise<void> {
  try {
    const base = getFsDocsBaseUrl();
    const res = await fetch(`${base}/free_chat_usage?pageSize=200`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return;
    const parsed = (await res.json()) as { documents?: FsDocument[] };
    const docs = Array.isArray(parsed.documents) ? parsed.documents : [];
    let updated = false;
    for (const d of docs) {
      const plain = docToPlain(d);
      if (!plain || typeof plain.uid !== 'string') continue;
      const mapped = mapFsUsageDoc(plain.uid, plain);
      usageMap.set(mapped.uid, mapped);
      updated = true;
    }
    if (updated) persistUsageStore();
  } catch {
    // Keep in-memory + disk records
  }
}

async function isAuthorizedAdmin(
  authUser: { uid: string; email?: string; emailVerified?: boolean },
  idToken: string
): Promise<boolean> {
  if (!authUser.emailVerified) return false;
  if (PRIMARY_SUPER_ADMIN_EMAILS.has((authUser.email || '').trim().toLowerCase())) {
    return true;
  }
  const adminDoc = await fetchFsPlain(`admins/${authUser.uid}`, idToken);
  if (!adminDoc || adminDoc.active !== true) return false;
  const role = String(adminDoc.role || '');
  if (!['moderator', 'support', 'analyst'].includes(role)) return false;
  if (typeof adminDoc.grantId === 'string' && adminDoc.grantId) {
    const grantDoc = await fetchFsPlain(`admin_email_grants/${adminDoc.grantId}`, idToken);
    if (!grantDoc || grantDoc.active !== true) return false;
  }
  return true;
}

export async function loadServerFreeChatConfig(idToken?: string): Promise<ServerFreeChatConfig> {
  if (!idToken) return { ...DEFAULT_CFG };
  const raw = await fetchFsPlain('app_config/free_chat_config', idToken);
  if (!raw) return { ...DEFAULT_CFG };
  const accessModeRaw = String(raw.accessMode || 'all');
  const accessMode: ServerFreeChatConfig['accessMode'] =
    accessModeRaw === 'verified_only' || accessModeRaw === 'approved_users'
      ? accessModeRaw
      : 'all';
  const durationMinRaw = Number(raw.allowanceDurationMinutes ?? DEFAULT_CFG.allowanceDurationMinutes);
  const maxMsgsRaw = Number(raw.maxMessagesPerUser ?? DEFAULT_CFG.maxMessagesPerUser);
  const maxCharsRaw = Number(raw.maxFreeMessageChars ?? DEFAULT_CFG.maxFreeMessageChars);
  return {
    freeChatEnabled: raw.freeChatEnabled !== false,
    dataSaverAllowed: raw.dataSaverAllowed !== false,
    forceDataSaverDefault: Boolean(raw.forceDataSaverDefault),
    offlineNearbyEnabled: raw.offlineNearbyEnabled !== false,
    zeroRatedPartnerEnabled: Boolean(raw.zeroRatedPartnerEnabled),
    zeroRatedPartnerName: String(raw.zeroRatedPartnerName || '').slice(0, 80),
    zeroRatedEndpointUrl: String(raw.zeroRatedEndpointUrl || '').slice(0, 240),
    activeAgreementVerified: Boolean(raw.activeAgreementVerified),
    maxFreeMessageChars: Math.min(1000, Math.max(120, Math.round(maxCharsRaw || 500))),
    enforceLimits:
      typeof raw.enforceLimits === 'boolean' ? raw.enforceLimits : DEFAULT_CFG.enforceLimits,
    allowanceDurationMinutes: Math.min(43_200, Math.max(1, Math.round(durationMinRaw || 4320))),
    maxMessagesPerUser: Math.min(
      50_000,
      Math.max(0, Math.round(Number.isFinite(maxMsgsRaw) ? maxMsgsRaw : 0))
    ),
    accessMode,
    approvedUids: Array.isArray(raw.approvedUids)
      ? raw.approvedUids.map(String).slice(0, 500)
      : [],
  };
}

function evaluateAllowance(params: {
  uid: string;
  emailVerified: boolean;
  isModVerified: boolean;
  isModSuspended: boolean;
  cfg: ServerFreeChatConfig;
  rec: ServerUserUsageRecord;
  nowMs?: number;
}) {
  const { uid, emailVerified, isModVerified, isModSuspended, cfg, rec } = params;
  const nowMs = params.nowMs || Date.now();
  const suspended = Boolean(rec.suspended || isModSuspended);
  const approved = Boolean(rec.approved || cfg.approvedUids.includes(uid));

  const durationMs =
    cfg.allowanceDurationMinutes > 0 ? cfg.allowanceDurationMinutes * 60_000 : 0;
  const expiresAtMs =
    rec.firstUsedAtMs > 0 && durationMs > 0 ? rec.firstUsedAtMs + durationMs : 0;

  const timeExpired = Boolean(
    cfg.enforceLimits && expiresAtMs > 0 && nowMs >= expiresAtMs
  );
  const countExpired = Boolean(
    cfg.enforceLimits &&
      cfg.maxMessagesPerUser > 0 &&
      rec.usedMessages >= cfg.maxMessagesPerUser
  );
  const expired = timeExpired || countExpired;

  let accessDenied = false;
  if (cfg.accessMode === 'verified_only' && !(emailVerified || isModVerified)) {
    accessDenied = true;
  } else if (cfg.accessMode === 'approved_users' && !approved) {
    accessDenied = true;
  }

  const allowed =
    cfg.freeChatEnabled && !suspended && !accessDenied && !expired;

  let message: string | undefined;
  if (expired) {
    message = FREE_CHAT_EXPIRED_MESSAGE;
  } else if (suspended) {
    message = 'Your Free Chat access has been suspended by Admin.';
  } else if (!cfg.freeChatEnabled) {
    message = 'Internet Free Chat is currently disabled by Admin.';
  } else if (accessDenied) {
    message =
      cfg.accessMode === 'verified_only'
        ? 'Free Chat requires a verified account.'
        : 'Free Chat requires Admin approval.';
  }

  return {
    allowed,
    expired,
    suspended,
    accessDenied,
    freeChatEnabled: cfg.freeChatEnabled,
    offlineNearbyEnabled: cfg.offlineNearbyEnabled,
    expiresAtMs,
    remainingMs: expiresAtMs > 0 ? Math.max(0, expiresAtMs - nowMs) : 0,
    message,
  };
}

function safeId(v?: string): boolean {
  return Boolean(v && /^[a-zA-Z0-9_\-]{1,128}$/.test(v));
}

function getBearer(authHeader: string | undefined): string {
  if (!authHeader) return '';
  const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return m?.[1]?.trim() || '';
}

export function registerFreeChatRoutes(app: express.Application): void {
  // 1) Public-safe per-user Free Chat allowance check (NO countdown/remaining time leaked!)
  app.get('/api/free-chat/allowance', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearer(req.headers.authorization);
      const platform = String(req.headers['x-nexus-platform'] || 'web').slice(0, 40);

      const [cfg, modDoc, pubDoc] = await Promise.all([
        loadServerFreeChatConfig(idToken),
        fetchFsPlain(`user_moderation/${authUser.uid}`, idToken),
        fetchFsPlain(`users/${authUser.uid}`, idToken),
      ]);

      const rec = await hydrateUsageRecordFromFirestore({
        uid: authUser.uid,
        email: authUser.email,
        displayName: String(pubDoc?.fullName || ''),
        platform,
        idToken,
      });

      const modStatus = String(modDoc?.status || 'Active');
      const isModSuspended = modStatus === 'Suspended' || modStatus === 'Banned';
      const isModVerified = Boolean(modDoc?.verified || pubDoc?.verified);

      const status = evaluateAllowance({
        uid: authUser.uid,
        emailVerified: Boolean(authUser.emailVerified),
        isModVerified,
        isModSuspended,
        cfg,
        rec,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        allowed: status.allowed,
        expired: status.expired,
        suspended: status.suspended,
        accessDenied: status.accessDenied,
        freeChatEnabled: status.freeChatEnabled,
        offlineNearbyEnabled: status.offlineNearbyEnabled,
        ...(status.message ? { message: status.message } : {}),
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unauthorized allowance check.',
      });
    }
  });

  // 2) Server-enforced Internet Free Chat send (deduplicated + atomic usage tracking)
  app.post('/api/free-chat/send', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearer(req.headers.authorization);
      const platform = String(req.headers['x-nexus-platform'] || 'web').slice(0, 60);

      const body = (req.body || {}) as {
        peerUid?: string;
        peerName?: string;
        peerColor?: string;
        selfName?: string;
        selfColor?: string;
        text?: string;
        clientMsgId?: string;
        transport?: string;
      };

      const peerUid = String(body.peerUid || '').trim();
      const text = String(body.text || '').trim();
      const clientMsgId = String(body.clientMsgId || '').trim();
      const peerName = String(body.peerName || 'Contact').slice(0, 60) || 'Contact';
      const peerColor = String(body.peerColor || '#00A884').slice(0, 20) || '#00A884';
      const selfName = String(body.selfName || 'Nexus User').slice(0, 80) || 'Nexus User';
      const selfColor = String(body.selfColor || '#25D366').slice(0, 20) || '#25D366';
      const rawTransport = String(body.transport || 'cloud');
      const transport =
        rawTransport === 'nearby_ble' ||
        rawTransport === 'nearby_wifi' ||
        rawTransport === 'nearby_webrtc' ||
        rawTransport === 'zero_rated_gateway'
          ? rawTransport
          : 'cloud';

      if (!safeId(peerUid) || peerUid === authUser.uid) {
        res.status(400).json({ error: 'Invalid recipient user.' });
        return;
      }
      if (!text) {
        res.status(400).json({ error: 'Cannot send an empty Free Chat message.' });
        return;
      }
      if (!/^[a-zA-Z0-9_\-]{4,96}$/.test(clientMsgId)) {
        res.status(400).json({ error: 'Invalid client message ID.' });
        return;
      }

      const [cfg, modDoc, pubDoc] = await Promise.all([
        loadServerFreeChatConfig(idToken),
        fetchFsPlain(`user_moderation/${authUser.uid}`, idToken),
        fetchFsPlain(`users/${authUser.uid}`, idToken),
      ]);

      const rec = await hydrateUsageRecordFromFirestore({
        uid: authUser.uid,
        email: authUser.email,
        displayName: selfName || String(pubDoc?.fullName || ''),
        platform: platform.slice(0, 40),
        idToken,
      });

      const modStatus = String(modDoc?.status || 'Active');
      const isModSuspended = modStatus === 'Suspended' || modStatus === 'Banned';
      const isModVerified = Boolean(modDoc?.verified || pubDoc?.verified);

      const byteSize = Math.min(4096, Math.max(1, Buffer.byteLength(text, 'utf8')));

      // Idempotency check before charging usage
      if (rec.seenClientMsgIds.includes(clientMsgId)) {
        const sortedIds = [authUser.uid, peerUid].sort();
        const threadId = `fchat_${sortedIds[0]}_${sortedIds[1]}`;
        const msgId = clientMsgId.startsWith('fmsg_') ? clientMsgId : `fmsg_${clientMsgId}`;
        res.json({
          ok: true,
          threadId,
          messageId: msgId,
          byteSize,
          deduplicated: true,
        });
        return;
      }

      const status = evaluateAllowance({
        uid: authUser.uid,
        emailVerified: Boolean(authUser.emailVerified),
        isModVerified,
        isModSuspended,
        cfg,
        rec,
      });

      if (!status.allowed) {
        const code = status.expired
          ? 'FREE_CHAT_EXPIRED'
          : status.suspended
            ? 'USER_SUSPENDED'
            : !cfg.freeChatEnabled
              ? 'FREE_CHAT_DISABLED'
              : 'ACCESS_DENIED';
        if (status.suspended || status.accessDenied) {
          appendFreeChatSystemError({
            source: 'allowance',
            code,
            message: status.message || FREE_CHAT_EXPIRED_MESSAGE,
            uid: authUser.uid,
            platform,
          });
        }
        res.status(403).json({
          code,
          error: status.message || FREE_CHAT_EXPIRED_MESSAGE,
          expired: status.expired,
          suspended: status.suspended,
          accessDenied: status.accessDenied,
        });
        return;
      }

      if (text.length > cfg.maxFreeMessageChars) {
        res.status(400).json({
          error: `Free Chat messages are capped at ${cfg.maxFreeMessageChars} characters.`,
        });
        return;
      }

      const sortedIds = [authUser.uid, peerUid].sort();
      const threadId = `fchat_${sortedIds[0]}_${sortedIds[1]}`;
      const msgId = clientMsgId.startsWith('fmsg_') ? clientMsgId : `fmsg_${clientMsgId}`;

      const existingMsg = await fetchFsPlain(
        `free_chat_threads/${threadId}/messages/${msgId}`,
        idToken
      );
      if (existingMsg) {
        rec.seenClientMsgIds.push(clientMsgId);
        if (rec.seenClientMsgIds.length > 100) {
          rec.seenClientMsgIds = rec.seenClientMsgIds.slice(-100);
        }
        persistUsageStore();
        void persistUsageRecordToFirestore(rec, idToken);
        res.json({
          ok: true,
          threadId,
          messageId: msgId,
          byteSize,
          deduplicated: true,
        });
        return;
      }

      const existingThread = await fetchFsPlain(`free_chat_threads/${threadId}`, idToken);
      const nowMs = Date.now();
      const root = getFsDbRoot();
      const writes: FsWrite[] = [];

      if (!existingThread) {
        writes.push({
          update: {
            name: `${root}/free_chat_threads/${threadId}`,
            fields: {
              id: toFsValue(threadId),
              participantIds: toFsValue(sortedIds),
              participantNames: toFsValue({
                [authUser.uid]: selfName.slice(0, 60),
                [peerUid]: peerName.slice(0, 60),
              }),
              participantColors: toFsValue({
                [authUser.uid]: selfColor,
                [peerUid]: peerColor,
              }),
              lastMessageText: toFsValue(text.slice(0, 480)),
              lastSenderUid: toFsValue(authUser.uid),
              lastStatus: toFsValue('sent'),
              lastTransport: toFsValue(transport),
              lastMessageAtMs: toFsValue(nowMs),
              createdAtMs: toFsValue(nowMs),
              updatedAtMs: toFsValue(nowMs),
            },
          },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: false },
        });
      } else {
        writes.push({
          update: {
            name: `${root}/free_chat_threads/${threadId}`,
            fields: {
              participantNames: toFsValue({
                [authUser.uid]: selfName.slice(0, 60),
                [peerUid]: peerName.slice(0, 60),
              }),
              participantColors: toFsValue({
                [authUser.uid]: selfColor,
                [peerUid]: peerColor,
              }),
              lastMessageText: toFsValue(text.slice(0, 480)),
              lastSenderUid: toFsValue(authUser.uid),
              lastStatus: toFsValue('sent'),
              lastTransport: toFsValue(transport),
              lastMessageAtMs: toFsValue(nowMs),
              updatedAtMs: toFsValue(nowMs),
            },
          },
          updateMask: {
            fieldPaths: [
              'participantNames',
              'participantColors',
              'lastMessageText',
              'lastSenderUid',
              'lastStatus',
              'lastTransport',
              'lastMessageAtMs',
              'updatedAtMs',
            ],
          },
          updateTransforms: [
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: true },
        });
      }

      writes.push({
        update: {
          name: `${root}/free_chat_threads/${threadId}/messages/${msgId}`,
          fields: {
            id: toFsValue(msgId),
            threadId: toFsValue(threadId),
            clientMsgId: toFsValue(clientMsgId),
            senderUid: toFsValue(authUser.uid),
            recipientUid: toFsValue(peerUid),
            senderName: toFsValue(selfName),
            participantIds: toFsValue(sortedIds),
            text: toFsValue(text),
            transport: toFsValue(transport),
            byteSize: toFsValue(byteSize),
            status: toFsValue('sent'),
            createdAtMs: toFsValue(nowMs),
          },
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: { exists: false },
      });

      await commitFsWrites(writes, idToken);

      if (rec.firstUsedAtMs === 0) {
        rec.firstUsedAtMs = nowMs;
      }
      rec.usedMessages += 1;
      rec.usedBytes += byteSize;
      rec.lastActiveAtMs = nowMs;
      rec.lastPlatform = platform.slice(0, 40);
      rec.seenClientMsgIds.push(clientMsgId);
      if (rec.seenClientMsgIds.length > 100) {
        rec.seenClientMsgIds = rec.seenClientMsgIds.slice(-100);
      }
      persistUsageStore();
      await persistUsageRecordToFirestore(rec, idToken);

      res.json({
        ok: true,
        threadId,
        messageId: msgId,
        byteSize,
        deduplicated: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Free Chat send failed.';
      appendFreeChatSystemError({
        source: 'free_chat_send',
        code: 'SEND_FAILED',
        message: msg,
      });
      const isAuthErr =
        msg.includes('Missing Firebase') ||
        msg.includes('Malformed authentication') ||
        msg.includes('Authentication');
      res.status(isAuthErr ? 401 : 500).json({ error: msg });
    }
  });

  // 3) Real runtime error telemetry endpoint (called when Bluetooth/WebRTC/Nearby/Sync fails)
  app.post('/api/free-chat/telemetry/error', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        source?: string;
        code?: string;
        message?: string;
        platform?: string;
      };
      const allowedSources = new Set([
        'free_chat_send',
        'allowance',
        'nearby_bridge',
        'webrtc',
        'bluetooth',
        'wifi_direct',
        'crypto',
        'sync',
      ]);
      const source = allowedSources.has(String(body.source || ''))
        ? (String(body.source) as ServerSystemErrorRecord['source'])
        : 'nearby_bridge';
      const msg = String(body.message || '').trim();
      if (!msg) {
        res.status(400).json({ error: 'Missing error message.' });
        return;
      }
      const rec = await hydrateUsageRecordFromFirestore({
        uid: authUser.uid,
        email: authUser.email,
        platform: String(body.platform || 'web').slice(0, 40),
        idToken: getBearer(req.headers.authorization),
      });
      rec.lastError = msg.slice(0, 300);
      rec.lastActiveAtMs = Date.now();
      persistUsageStore();
      void persistUsageRecordToFirestore(rec, getBearer(req.headers.authorization));

      appendFreeChatSystemError({
        source,
        code: String(body.code || 'RUNTIME_ERROR').slice(0, 48),
        message: msg.slice(0, 260),
        uid: authUser.uid,
        platform: String(body.platform || 'web').slice(0, 60),
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unauthorized telemetry report.',
      });
    }
  });

  // 3b) Live Nearby Device Connection & Sync Telemetry endpoint
  app.post('/api/free-chat/telemetry/nearby-status', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      loadStores();
      const body = (req.body || {}) as Partial<ServerNearbyDeviceTelemetry>;
      const rawDeviceId = String(body.deviceId || `${authUser.uid}_default`).replace(/[^a-zA-Z0-9_-]/g, '');
      const deviceId = (rawDeviceId || authUser.uid).slice(0, 80);
      const key = `${authUser.uid}:${deviceId}`;
      const plat =
        body.platform === 'android_apk' || body.platform === 'android_web' ? body.platform : 'web';

      const nextRecord: ServerNearbyDeviceTelemetry = {
        deviceId,
        uid: authUser.uid,
        displayName: String(body.displayName || authUser.email || 'Nexus User').slice(0, 64),
        platform: plat,
        bluetoothEnabled: Boolean(body.bluetoothEnabled),
        wifiDirectEnabled: Boolean(body.wifiDirectEnabled),
        webrtcAvailable: Boolean(body.webrtcAvailable),
        discoveryActive: Boolean(body.discoveryActive),
        connectedPeersCount: Math.max(0, Math.min(50, Math.round(Number(body.connectedPeersCount || 0)))),
        activeTransports: Array.isArray(body.activeTransports)
          ? body.activeTransports.map((t) => String(t).slice(0, 32)).slice(0, 8)
          : [],
        offlinePacketsSent: Math.max(0, Math.round(Number(body.offlinePacketsSent || 0))),
        offlinePacketsReceived: Math.max(0, Math.round(Number(body.offlinePacketsReceived || 0))),
        pendingSyncCount: Math.max(0, Math.round(Number(body.pendingSyncCount || 0))),
        syncedCount: Math.max(0, Math.round(Number(body.syncedCount || 0))),
        lastSyncAtMs: Math.max(0, Math.round(Number(body.lastSyncAtMs || 0))),
        updatedAtMs: Date.now(),
      };

      nearbyTelemetryMap.set(key, nextRecord);
      persistNearbyTelemetryStore();
      res.json({ ok: true });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unauthorized nearby telemetry report.',
      });
    }
  });

  // 4) Admin Overview: live usage stats, per-user allowance states & actual system errors
  app.get('/api/free-chat/admin/overview', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearer(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser, idToken);
      if (!isAdmin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }

      loadStores();
      await listAllFreeChatUsageFromFirestore(idToken);
      const cfg = await loadServerFreeChatConfig(idToken);
      const nowMs = Date.now();
      const durationMs =
        cfg.allowanceDurationMinutes > 0 ? cfg.allowanceDurationMinutes * 60_000 : 0;

      const users: Array<{
        uid: string;
        email: string;
        displayName: string;
        usedMessages: number;
        usedBytes: number;
        firstUsedAtMs: number;
        expiresAtMs: number;
        remainingMs: number;
        suspended: boolean;
        approved: boolean;
        expired: boolean;
        status: 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' | 'NOT_STARTED';
        lastActiveAtMs: number;
        lastPlatform: string;
        lastError?: string;
      }> = [];

      let totalMessagesSent = 0;
      let totalBytesTransferred = 0;
      let activeUsers = 0;
      let expiredUsers = 0;
      let suspendedUsers = 0;

      for (const rec of usageMap.values()) {
        totalMessagesSent += rec.usedMessages;
        totalBytesTransferred += rec.usedBytes;
        const expiresAtMs =
          rec.firstUsedAtMs > 0 && durationMs > 0 ? rec.firstUsedAtMs + durationMs : 0;
        const timeExpired = Boolean(cfg.enforceLimits && expiresAtMs > 0 && nowMs >= expiresAtMs);
        const countExpired = Boolean(
          cfg.enforceLimits && cfg.maxMessagesPerUser > 0 && rec.usedMessages >= cfg.maxMessagesPerUser
        );
        const expired = timeExpired || countExpired;
        const approved = Boolean(rec.approved || cfg.approvedUids.includes(rec.uid));
        const status = rec.suspended
          ? 'SUSPENDED'
          : expired
            ? 'EXPIRED'
            : rec.firstUsedAtMs > 0
              ? 'ACTIVE'
              : 'NOT_STARTED';

        if (status === 'SUSPENDED') suspendedUsers += 1;
        else if (status === 'EXPIRED') expiredUsers += 1;
        else if (status === 'ACTIVE') activeUsers += 1;

        users.push({
          uid: rec.uid,
          email: rec.email,
          displayName: rec.displayName,
          usedMessages: rec.usedMessages,
          usedBytes: rec.usedBytes,
          firstUsedAtMs: rec.firstUsedAtMs,
          expiresAtMs,
          remainingMs: expiresAtMs > 0 ? Math.max(0, expiresAtMs - nowMs) : 0,
          suspended: rec.suspended,
          approved,
          expired,
          status,
          lastActiveAtMs: rec.lastActiveAtMs,
          lastPlatform: rec.lastPlatform,
          lastError: rec.lastError,
        });
      }

      users.sort((a, b) => b.lastActiveAtMs - a.lastActiveAtMs);

      const devices = Array.from(nearbyTelemetryMap.values()).sort(
        (a, b) => b.updatedAtMs - a.updatedAtMs
      );
      let offlineMessagesSent = 0;
      let offlineMessagesReceived = 0;
      let pendingSyncCount = 0;
      let syncedMessagesCount = 0;
      let lastSyncAtMs = 0;
      let activeNearbyDevices = 0;
      let connectedNearbyLinks = 0;
      const staleCutoff = nowMs - 15 * 60_000;

      for (const dev of devices) {
        offlineMessagesSent += dev.offlinePacketsSent;
        offlineMessagesReceived += dev.offlinePacketsReceived;
        pendingSyncCount += dev.pendingSyncCount;
        syncedMessagesCount += dev.syncedCount;
        if (dev.lastSyncAtMs > lastSyncAtMs) lastSyncAtMs = dev.lastSyncAtMs;
        if (dev.updatedAtMs >= staleCutoff || dev.discoveryActive || dev.connectedPeersCount > 0) {
          activeNearbyDevices += 1;
        }
        connectedNearbyLinks += dev.connectedPeersCount;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        serverTimeMs: nowMs,
        stats: {
          trackedUsers: users.length,
          activeUsers,
          expiredUsers,
          suspendedUsers,
          totalMessagesSent,
          totalBytesTransferred,
          errorCount: errorList.length,
        },
        hybridStats: {
          onlineMessagesSent: totalMessagesSent,
          offlineMessagesSent,
          offlineMessagesReceived,
          pendingSyncCount,
          syncedMessagesCount,
          lastSyncAtMs,
          activeNearbyDevices,
          connectedNearbyLinks,
          devices: devices.slice(0, 50),
        },
        users,
        errors: errorList.slice(0, 80),
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unauthorized Admin overview request.',
      });
    }
  });

  // 5) Admin User Actions: suspend, restore, reset_allowance, approve, revoke_approval
  app.post('/api/free-chat/admin/user-action', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearer(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser, idToken);
      if (!isAdmin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }

      const body = (req.body || {}) as {
        targetUid?: string;
        email?: string;
        displayName?: string;
        action?: 'suspend' | 'restore' | 'reset_allowance' | 'approve' | 'revoke_approval';
      };

      const targetUid = String(body.targetUid || '').trim();
      const action = body.action;
      if (!safeId(targetUid) || !action) {
        res.status(400).json({ error: 'Invalid user action payload.' });
        return;
      }

      const rec = await hydrateUsageRecordFromFirestore({
        uid: targetUid,
        email: body.email,
        displayName: body.displayName,
        idToken,
      });

      if (action === 'suspend') {
        rec.suspended = true;
      } else if (action === 'restore') {
        rec.suspended = false;
      } else if (action === 'reset_allowance') {
        rec.suspended = false;
        rec.usedMessages = 0;
        rec.usedBytes = 0;
        rec.firstUsedAtMs = 0;
        rec.lastError = undefined;
      } else if (action === 'approve') {
        rec.approved = true;
      } else if (action === 'revoke_approval') {
        rec.approved = false;
      } else {
        res.status(400).json({ error: 'Unsupported action.' });
        return;
      }

      rec.lastActiveAtMs = Date.now();
      persistUsageStore();
      await persistUsageRecordToFirestore(rec, idToken);
      res.json({ ok: true, uid: targetUid, action, suspended: rec.suspended, approved: rec.approved });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unauthorized Admin action.',
      });
    }
  });

  // 6) Admin Clear Errors
  app.post('/api/free-chat/admin/clear-errors', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearer(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser, idToken);
      if (!isAdmin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      loadStores();
      errorList = [];
      persistErrorStore();
      res.json({ ok: true });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unauthorized error clear request.',
      });
    }
  });
}
