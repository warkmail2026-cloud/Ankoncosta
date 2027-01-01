import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import * as webpushMod from 'web-push';
import type webpushTypes from 'web-push';
import { runServerAiAudioTranscription, runServerAiTextCompletion } from './serverAi.ts';
import { isAi360EmergencyShutdown, isAi360ModuleEnabled } from './serverAi360.ts';
import {
  getServerDataFilePath,
  isServerlessRuntime,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { enforceAndRecordAiQuota } from './serverBilling.ts';
import { dispatchScheduledDuePushNotification } from './serverPush.ts';

const webpush = ((webpushMod as unknown as { default?: typeof webpushTypes }).default ||
  webpushMod) as typeof webpushTypes;
void webpush;

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

const QR_TOKENS_FILE = getServerDataFilePath('.qr-user-tokens.json', __dirname);
const SCHEDULED_FILE = getServerDataFilePath('.scheduled-messages.json', __dirname);
const NEXTGEN_CONFIG_FILE = getServerDataFilePath('.nextgen-config.json', __dirname);
const NEXTGEN_USAGE_FILE = getServerDataFilePath('.nextgen-usage.json', __dirname);
const NEXTGEN_ERRORS_FILE = getServerDataFilePath('.nextgen-errors.json', __dirname);
const PRIMARY_SUPER_ADMIN_EMAILS = new Set(['ankoncosta65@gmail.com']);

// ============================================================
// TYPES
// ============================================================
export interface UserQrTokenState {
  uid: string;
  version: number;
  revokedAll: boolean;
  suspendedByAdmin: boolean;
  updatedAtMs: number;
}

export interface ServerScheduledMessage {
  id: string;
  uid: string;
  chatId: string;
  chatName: string;
  isGroup: boolean;
  recipientUid?: string;
  participantIds: string[];
  senderName: string;
  senderAvatarUrl?: string;
  text: string;
  scheduledAtMs: number;
  status: 'scheduled' | 'due' | 'delivering' | 'sent' | 'cancelled' | 'failed';
  deliveredMessageId?: string;
  error?: string;
  pushNotifiedDue?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface NextGenFeatureLimits {
  aiCompanionDailyLimit: number;
  translatorDailyLimit: number;
  voiceToTextDailyLimit: number;
  scheduledMessagesDailyLimit: number;
  voiceToTextMaxMb: number;
  aiCompanionEnabled: boolean;
  translatorEnabled: boolean;
  voiceToTextEnabled: boolean;
  scheduledMessagesEnabled: boolean;
}

export interface NextGenUserControl {
  uid: string;
  email?: string;
  displayName?: string;
  aiSuspended?: boolean;
  nextGenSuspended?: boolean;
  reason?: string;
  updatedAtMs: number;
}

interface NextGenConfigDisk {
  limits: NextGenFeatureLimits;
  userControls: Record<string, NextGenUserControl>;
}

interface NextGenUsageDisk {
  dateKey: string;
  totals: Record<string, number>;
  perUser: Record<string, Record<string, number>>;
}

export interface NextGenErrorLog {
  id: string;
  tsMs: number;
  feature: string;
  code: string;
  message: string;
  uid?: string;
}

const DEFAULT_NEXTGEN_LIMITS: NextGenFeatureLimits = {
  aiCompanionDailyLimit: 60,
  translatorDailyLimit: 120,
  voiceToTextDailyLimit: 40,
  scheduledMessagesDailyLimit: 50,
  voiceToTextMaxMb: 8,
  aiCompanionEnabled: true,
  translatorEnabled: true,
  voiceToTextEnabled: true,
  scheduledMessagesEnabled: true,
};

// ============================================================
// FIRESTORE REST HELPERS (MATCHING SERVER CONVENTIONS)
// ============================================================
function getFsCfg() {
  return readFirebaseAppletConfig(__dirname);
}

function getFsDocsBaseUrl(): string {
  const cfg = getFsCfg();
  if (!cfg.projectId) return '';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;
}

function getFsDbRoot(): string {
  const cfg = getFsCfg();
  return `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents`;
}

type FsVal =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values?: FsVal[] } }
  | { mapValue: { fields?: Record<string, FsVal> } };

function toFsVal(val: unknown): FsVal {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map((v) => toFsVal(v)) } };
  if (typeof val === 'object') {
    const fields: Record<string, FsVal> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFsVal(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function parseFsDocFields(fields?: Record<string, Record<string, unknown>>): Record<string, unknown> | null {
  if (!fields) return null;
  const parseVal = (v: Record<string, unknown>): unknown => {
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('nullValue' in v) return null;
    if ('arrayValue' in v) {
      const vals = (v.arrayValue as { values?: Array<Record<string, unknown>> })?.values || [];
      return vals.map(parseVal);
    }
    if ('mapValue' in v) {
      const m = (v.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
      const out: Record<string, unknown> = {};
      for (const [k, fv] of Object.entries(m)) out[k] = parseVal(fv);
      return out;
    }
    return undefined;
  };
  const out: Record<string, unknown> = {};
  for (const [k, fv] of Object.entries(fields)) out[k] = parseVal(fv);
  return out;
}

function getBearerToken(authHeader: unknown): string {
  if (typeof authHeader !== 'string') return '';
  const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return m?.[1]?.trim() || '';
}

async function fetchFsDocPlain(relPath: string, idToken: string): Promise<Record<string, unknown> | null> {
  const base = getFsDocsBaseUrl();
  if (!base || !idToken) return null;
  const encoded = relPath.split('/').map((s) => encodeURIComponent(s)).join('/');
  const res = await fetch(`${base}/${encoded}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const data = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
  return parseFsDocFields(data.fields);
}

async function commitFsDoc(
  relPath: string,
  fields: Record<string, FsVal>,
  idToken: string
): Promise<boolean> {
  const base = getFsDocsBaseUrl();
  const root = getFsDbRoot();
  if (!base || !idToken) return false;
  const res = await fetch(`${base}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: `${root}/${relPath}`,
            fields,
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    }),
  }).catch(() => null);
  return Boolean(res && res.ok);
}

async function deleteFsDoc(relPath: string, idToken: string): Promise<void> {
  const base = getFsDocsBaseUrl();
  if (!base || !idToken) return;
  const encoded = relPath.split('/').map((s) => encodeURIComponent(s)).join('/');
  await fetch(`${base}/${encoded}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  }).catch(() => {});
}

async function listFsCollectionPlain(
  collectionId: string,
  idToken: string
): Promise<Array<Record<string, unknown>>> {
  const base = getFsDocsBaseUrl();
  if (!base || !idToken) return [];
  const res = await fetch(`${base}/${encodeURIComponent(collectionId)}?pageSize=200`, {
    headers: { Authorization: `Bearer ${idToken}` },
  }).catch(() => null);
  if (!res || !res.ok) return [];
  const json = (await res.json()) as {
    documents?: Array<{ fields?: Record<string, Record<string, unknown>> }>;
  };
  if (!Array.isArray(json.documents)) return [];
  const out: Array<Record<string, unknown>> = [];
  for (const doc of json.documents) {
    const parsed = parseFsDocFields(doc.fields);
    if (parsed) out.push(parsed);
  }
  return out;
}

async function queryUserScheduledFromFs(
  uid: string,
  idToken: string
): Promise<Array<Record<string, unknown>>> {
  const base = getFsDocsBaseUrl();
  if (!base || !idToken) return [];
  const res = await fetch(`${base}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'scheduled_messages' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'uid' },
            op: 'EQUAL',
            value: { stringValue: uid },
          },
        },
        limit: 200,
      },
    }),
  }).catch(() => null);
  if (!res || !res.ok) return [];
  const text = await res.text().catch(() => '');
  if (!text.trim()) return [];
  let rows: Array<{ document?: { fields?: Record<string, Record<string, unknown>> } }> = [];
  try {
    rows = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const out: Array<Record<string, unknown>> = [];
  for (const r of rows) {
    const parsed = parseFsDocFields(r.document?.fields);
    if (parsed) out.push(parsed);
  }
  return out;
}

async function isAuthorizedAdmin(
  authUser: { uid: string; email?: string; emailVerified?: boolean },
  idToken: string
): Promise<boolean> {
  if (!authUser.emailVerified) return false;
  if (PRIMARY_SUPER_ADMIN_EMAILS.has((authUser.email || '').trim().toLowerCase())) return true;
  const adminDoc = await fetchFsDocPlain(`admins/${authUser.uid}`, idToken);
  if (!adminDoc || adminDoc.active !== true) return false;
  const role = String(adminDoc.role || '');
  if (!['moderator', 'support', 'analyst'].includes(role)) return false;
  if (typeof adminDoc.grantId === 'string' && adminDoc.grantId) {
    const grantDoc = await fetchFsDocPlain(`admin_email_grants/${adminDoc.grantId}`, idToken);
    if (!grantDoc || grantDoc.active !== true) return false;
  }
  return true;
}

// ============================================================
// IN-MEMORY STORES BACKED BY 0600 JSON FILES
// ============================================================
const qrTokensMap = new Map<string, UserQrTokenState>();
const scheduledMap = new Map<string, ServerScheduledMessage>();
// RAM-only encrypted short-lived token cache for unattended delivery within Firebase token lifetime
const ephemeralDeliveryTokens = new Map<string, { ivHex: string; tagHex: string; encHex: string; expiresAtMs: number }>();
const ramKey = crypto.randomBytes(32);

let nextGenConfig: NextGenConfigDisk = {
  limits: { ...DEFAULT_NEXTGEN_LIMITS },
  userControls: {},
};
let nextGenUsage: NextGenUsageDisk = {
  dateKey: new Date().toISOString().slice(0, 10),
  totals: {},
  perUser: {},
};
let nextGenErrors: NextGenErrorLog[] = [];
let loaded = false;

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
    }
  } catch {
    // Ignore parse error
  }
  return fallback;
}

function writeJsonSafe(filePath: string, value: unknown): void {
  try {
    fs.writeFileSync(filePath, JSON.stringify(value, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal persistence error
  }
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;

  const qrRaw = readJsonSafe<Record<string, UserQrTokenState>>(QR_TOKENS_FILE, {});
  if (qrRaw && typeof qrRaw === 'object') {
    for (const [uid, rec] of Object.entries(qrRaw)) {
      if (rec && typeof rec.uid === 'string') {
        qrTokensMap.set(uid, {
          uid: rec.uid,
          version: Math.max(1, Number(rec.version) || 1),
          revokedAll: Boolean(rec.revokedAll),
          suspendedByAdmin: Boolean(rec.suspendedByAdmin),
          updatedAtMs: Number(rec.updatedAtMs) || Date.now(),
        });
      }
    }
  }

  const schedRaw = readJsonSafe<ServerScheduledMessage[]>(SCHEDULED_FILE, []);
  if (Array.isArray(schedRaw)) {
    for (const item of schedRaw) {
      if (item && typeof item.id === 'string' && typeof item.uid === 'string') {
        // Recover stuck 'delivering' items cleanly to 'due' on restart
        const status = item.status === 'delivering' ? 'due' : item.status;
        scheduledMap.set(item.id, { ...item, status });
      }
    }
  }

  const cfgRaw = readJsonSafe<Partial<NextGenConfigDisk>>(NEXTGEN_CONFIG_FILE, {});
  nextGenConfig = {
    limits: { ...DEFAULT_NEXTGEN_LIMITS, ...(cfgRaw.limits || {}) },
    userControls: cfgRaw.userControls && typeof cfgRaw.userControls === 'object' ? cfgRaw.userControls : {},
  };

  const today = new Date().toISOString().slice(0, 10);
  const usageRaw = readJsonSafe<Partial<NextGenUsageDisk>>(NEXTGEN_USAGE_FILE, {});
  if (usageRaw.dateKey === today) {
    nextGenUsage = {
      dateKey: today,
      totals: usageRaw.totals || {},
      perUser: usageRaw.perUser || {},
    };
  } else {
    nextGenUsage = { dateKey: today, totals: {}, perUser: {} };
  }

  const errRaw = readJsonSafe<NextGenErrorLog[]>(NEXTGEN_ERRORS_FILE, []);
  if (Array.isArray(errRaw)) nextGenErrors = errRaw.slice(0, 120);
}

function persistQrTokens(): void {
  const out: Record<string, UserQrTokenState> = {};
  for (const [k, v] of qrTokensMap.entries()) out[k] = v;
  writeJsonSafe(QR_TOKENS_FILE, out);
}

function persistScheduled(): void {
  writeJsonSafe(SCHEDULED_FILE, Array.from(scheduledMap.values()));
}

function persistNextGenConfig(): void {
  writeJsonSafe(NEXTGEN_CONFIG_FILE, nextGenConfig);
}

function persistNextGenUsage(): void {
  writeJsonSafe(NEXTGEN_USAGE_FILE, nextGenUsage);
}

function recordNextGenError(feature: string, code: string, message: string, uid?: string): void {
  ensureLoaded();
  nextGenErrors = [
    {
      id: `nge_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tsMs: Date.now(),
      feature: feature.slice(0, 48),
      code: code.slice(0, 48),
      message: message.slice(0, 300),
      uid,
    },
    ...nextGenErrors,
  ].slice(0, 120);
  writeJsonSafe(NEXTGEN_ERRORS_FILE, nextGenErrors);
}

function rollDailyUsageIfNeeded(): void {
  const today = new Date().toISOString().slice(0, 10);
  if (nextGenUsage.dateKey !== today) {
    nextGenUsage = { dateKey: today, totals: {}, perUser: {} };
    persistNextGenUsage();
  }
}

function checkAndIncrementUsage(params: {
  uid: string;
  email?: string;
  displayName?: string;
  featureKey: 'aiCompanion' | 'translator' | 'voiceToText' | 'scheduledMessages';
}): { ok: boolean; error?: string; status?: number } {
  ensureLoaded();
  rollDailyUsageIfNeeded();

  const control = nextGenConfig.userControls[params.uid];
  if (control?.nextGenSuspended) {
    return { ok: false, status: 403, error: control.reason || 'Next-Gen features are suspended for your account.' };
  }
  if (
    control?.aiSuspended &&
    (params.featureKey === 'aiCompanion' ||
      params.featureKey === 'translator' ||
      params.featureKey === 'voiceToText')
  ) {
    return { ok: false, status: 403, error: control.reason || 'AI features are suspended for your account.' };
  }

  const limits = nextGenConfig.limits;
  const enabledMap = {
    aiCompanion: limits.aiCompanionEnabled,
    translator: limits.translatorEnabled,
    voiceToText: limits.voiceToTextEnabled,
    scheduledMessages: limits.scheduledMessagesEnabled,
  };
  if (!enabledMap[params.featureKey]) {
    return { ok: false, status: 503, error: 'This feature is temporarily paused by the administrator.' };
  }

  const capMap = {
    aiCompanion: limits.aiCompanionDailyLimit,
    translator: limits.translatorDailyLimit,
    voiceToText: limits.voiceToTextDailyLimit,
    scheduledMessages: limits.scheduledMessagesDailyLimit,
  };
  const cap = capMap[params.featureKey];
  const userBucket = nextGenUsage.perUser[params.uid] || {};
  const used = userBucket[params.featureKey] || 0;
  if (cap > 0 && used >= cap) {
    return {
      ok: false,
      status: 429,
      error: `Daily usage limit (${cap}) reached for this feature. Try again tomorrow.`,
    };
  }

  userBucket[params.featureKey] = used + 1;
  nextGenUsage.perUser[params.uid] = userBucket;
  nextGenUsage.totals[params.featureKey] = (nextGenUsage.totals[params.featureKey] || 0) + 1;
  persistNextGenUsage();

  if (!nextGenConfig.userControls[params.uid]) {
    nextGenConfig.userControls[params.uid] = {
      uid: params.uid,
      email: params.email,
      displayName: params.displayName,
      updatedAtMs: Date.now(),
    };
    persistNextGenConfig();
  }
  return { ok: true };
}

let lastNextGenCfgHydrateAt = 0;

async function hydrateNextGenConfigFromFirestore(idToken: string, force = false): Promise<void> {
  ensureLoaded();
  if (!idToken) return;
  if (!force && Date.now() - lastNextGenCfgHydrateAt < 30_000) return;
  const remote = await fetchFsDocPlain('app_config/nextgen_config', idToken);
  lastNextGenCfgHydrateAt = Date.now();
  if (!remote) return;
  const rawLimits =
    remote.limits && typeof remote.limits === 'object'
      ? (remote.limits as Partial<NextGenFeatureLimits>)
      : {};
  const rawCtrls =
    remote.userControls && typeof remote.userControls === 'object'
      ? (remote.userControls as Record<string, NextGenUserControl>)
      : {};
  nextGenConfig = {
    limits: { ...DEFAULT_NEXTGEN_LIMITS, ...rawLimits },
    userControls: { ...nextGenConfig.userControls, ...rawCtrls },
  };
  persistNextGenConfig();
}

async function persistNextGenConfigToFirestore(idToken: string): Promise<void> {
  if (!idToken) return;
  const now = Date.now();
  await commitFsDoc(
    'app_config/nextgen_config',
    {
      limits: toFsVal(nextGenConfig.limits),
      userControls: toFsVal(nextGenConfig.userControls),
      updatedAtMs: toFsVal(now),
    },
    idToken
  );
}

async function hydrateUserNextGenUsageFromFirestore(uid: string, idToken: string): Promise<void> {
  ensureLoaded();
  rollDailyUsageIfNeeded();
  if (!uid || !idToken) return;
  const remote = await fetchFsDocPlain(`nextgen_usage/${uid}`, idToken);
  if (!remote) return;
  const today = new Date().toISOString().slice(0, 10);
  if (String(remote.dateKey || '') === today && remote.counts && typeof remote.counts === 'object') {
    const countsObj = remote.counts as Record<string, unknown>;
    const normalized: Record<string, number> = { ...(nextGenUsage.perUser[uid] || {}) };
    for (const [k, v] of Object.entries(countsObj)) {
      const n = Number(v) || 0;
      normalized[k] = Math.max(normalized[k] || 0, n);
    }
    nextGenUsage.perUser[uid] = normalized;
    persistNextGenUsage();
  }
}

async function persistUserNextGenUsageToFirestore(uid: string, idToken: string): Promise<void> {
  if (!uid || !idToken) return;
  const today = nextGenUsage.dateKey;
  const counts = nextGenUsage.perUser[uid] || {};
  await commitFsDoc(
    `nextgen_usage/${uid}`,
    {
      uid: toFsVal(uid),
      dateKey: toFsVal(today),
      counts: toFsVal(counts),
      updatedAtMs: toFsVal(Date.now()),
    },
    idToken
  );
}

async function checkAndIncrementUsageAsync(params: {
  uid: string;
  email?: string;
  displayName?: string;
  idToken?: string;
  featureKey: 'aiCompanion' | 'translator' | 'voiceToText' | 'scheduledMessages';
}): Promise<{ ok: boolean; error?: string; status?: number }> {
  if (params.idToken) {
    await Promise.race([
      Promise.all([
        hydrateNextGenConfigFromFirestore(params.idToken).catch(() => {}),
        hydrateUserNextGenUsageFromFirestore(params.uid, params.idToken).catch(() => {}),
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 2_200)),
    ]);
  }
  const result = checkAndIncrementUsage(params);
  if (result.ok && params.idToken) {
    void persistUserNextGenUsageToFirestore(params.uid, params.idToken).catch(() => {});
  }
  return result;
}

// ============================================================
// QR USER TOKEN REVOCATION & VALIDATION EXPORTS
// ============================================================
export function getOrCreateUserQrTokenState(uid: string): UserQrTokenState {
  ensureLoaded();
  const existing = qrTokensMap.get(uid);
  if (existing) return existing;
  const created: UserQrTokenState = {
    uid,
    version: 1,
    revokedAll: false,
    suspendedByAdmin: false,
    updatedAtMs: Date.now(),
  };
  qrTokensMap.set(uid, created);
  persistQrTokens();
  return created;
}

async function hydrateUserQrTokenState(uid: string, idToken?: string): Promise<UserQrTokenState> {
  ensureLoaded();
  if (idToken) {
    const remote = await fetchFsDocPlain(`qr_token_states/${uid}`, idToken);
    if (remote) {
      const merged: UserQrTokenState = {
        uid,
        version: Math.max(1, Number(remote.version) || 1),
        revokedAll: Boolean(remote.revokedAll),
        suspendedByAdmin: Boolean(remote.suspendedByAdmin),
        updatedAtMs: Number(remote.updatedAtMs) || Date.now(),
      };
      qrTokensMap.set(uid, merged);
      persistQrTokens();
      return merged;
    }
  }
  return getOrCreateUserQrTokenState(uid);
}

async function persistQrTokenStateToFirestore(st: UserQrTokenState, idToken: string): Promise<void> {
  if (!idToken) return;
  await commitFsDoc(
    `qr_token_states/${st.uid}`,
    {
      uid: toFsVal(st.uid),
      version: toFsVal(Math.max(1, Math.round(st.version || 1))),
      revokedAll: toFsVal(Boolean(st.revokedAll)),
      suspendedByAdmin: toFsVal(Boolean(st.suspendedByAdmin)),
      updatedAtMs: toFsVal(Math.max(0, Math.round(st.updatedAtMs || Date.now()))),
    },
    idToken
  );
}

function mapScheduledDoc(raw: Record<string, unknown>): ServerScheduledMessage | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const uid = typeof raw.uid === 'string' ? raw.uid : '';
  const chatId = typeof raw.chatId === 'string' ? raw.chatId : '';
  if (!id || !uid || !chatId) return null;
  const statusRaw = String(raw.status || 'scheduled');
  const allowedStatuses = new Set(['scheduled', 'due', 'delivering', 'sent', 'cancelled', 'failed']);
  const status = (allowedStatuses.has(statusRaw) ? statusRaw : 'scheduled') as ServerScheduledMessage['status'];
  return {
    id,
    uid,
    chatId,
    chatName: String(raw.chatName || 'Chat').slice(0, 120),
    isGroup: Boolean(raw.isGroup),
    recipientUid: typeof raw.recipientUid === 'string' ? raw.recipientUid : undefined,
    participantIds: Array.isArray(raw.participantIds) ? raw.participantIds.map(String).slice(0, 100) : [uid],
    senderName: String(raw.senderName || 'User').slice(0, 80),
    senderAvatarUrl: typeof raw.senderAvatarUrl === 'string' ? raw.senderAvatarUrl : undefined,
    text: String(raw.text || '').slice(0, 4000),
    scheduledAtMs: Number(raw.scheduledAtMs) || 0,
    status: status === 'delivering' ? 'due' : status,
    deliveredMessageId: typeof raw.deliveredMessageId === 'string' ? raw.deliveredMessageId : undefined,
    error: typeof raw.error === 'string' ? raw.error : undefined,
    pushNotifiedDue: typeof raw.pushNotifiedDue === 'boolean' ? raw.pushNotifiedDue : undefined,
    createdAtMs: Number(raw.createdAtMs) || Date.now(),
    updatedAtMs: Number(raw.updatedAtMs) || Date.now(),
  };
}

async function persistScheduledJobToFirestore(job: ServerScheduledMessage, idToken: string): Promise<void> {
  if (!idToken || !job.text.trim()) return;
  const fields: Record<string, FsVal> = {
    id: toFsVal(job.id),
    uid: toFsVal(job.uid),
    chatId: toFsVal(job.chatId),
    chatName: toFsVal((job.chatName || 'Chat').slice(0, 120)),
    isGroup: toFsVal(Boolean(job.isGroup)),
    participantIds: toFsVal((job.participantIds || [job.uid]).slice(0, 100)),
    senderName: toFsVal((job.senderName || 'User').slice(0, 80)),
    text: toFsVal(job.text.slice(0, 4000)),
    scheduledAtMs: toFsVal(Math.round(job.scheduledAtMs)),
    status: toFsVal(job.status),
    createdAtMs: toFsVal(Math.round(job.createdAtMs)),
    updatedAtMs: toFsVal(Math.round(job.updatedAtMs)),
  };
  if (job.recipientUid) fields.recipientUid = toFsVal(job.recipientUid.slice(0, 128));
  if (job.senderAvatarUrl) fields.senderAvatarUrl = toFsVal(job.senderAvatarUrl.slice(0, 65536));
  if (job.deliveredMessageId) fields.deliveredMessageId = toFsVal(job.deliveredMessageId.slice(0, 128));
  if (job.error) fields.error = toFsVal(job.error.slice(0, 400));
  if (typeof job.pushNotifiedDue === 'boolean') fields.pushNotifiedDue = toFsVal(job.pushNotifiedDue);
  await commitFsDoc(`scheduled_messages/${job.id}`, fields, idToken);
}

export function validateScannedUserQrToken(
  uid: string,
  scannedVersion?: number
): { valid: boolean; error?: string } {
  const st = getOrCreateUserQrTokenState(uid);
  if (st.suspendedByAdmin) {
    return { valid: false, error: 'This user QR code has been suspended by an administrator.' };
  }
  if (st.revokedAll) {
    return { valid: false, error: 'This QR code has been revoked by its owner.' };
  }
  const effectiveScannedVersion = scannedVersion ?? 1;
  if (effectiveScannedVersion !== st.version) {
    return {
      valid: false,
      error: 'This QR code was regenerated and is no longer valid. Ask for their new QR code.',
    };
  }
  return { valid: true };
}

export async function validateScannedUserQrTokenAsync(
  uid: string,
  scannedVersion?: number,
  idToken?: string
): Promise<{ valid: boolean; error?: string }> {
  const st = await hydrateUserQrTokenState(uid, idToken);
  if (st.suspendedByAdmin) {
    return { valid: false, error: 'This user QR code has been suspended by an administrator.' };
  }
  if (st.revokedAll) {
    return { valid: false, error: 'This QR code has been revoked by its owner.' };
  }
  const effectiveScannedVersion = scannedVersion ?? 1;
  if (effectiveScannedVersion !== st.version) {
    return {
      valid: false,
      error: 'This QR code was regenerated and is no longer valid. Ask for their new QR code.',
    };
  }
  return { valid: true };
}

// ============================================================
// RAM-ONLY EPHEMERAL TOKEN HELPERS FOR SCHEDULED DELIVERY
// ============================================================
function storeEphemeralToken(uid: string, idToken: string): void {
  if (!uid || !idToken) return;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ramKey, iv);
  const enc = Buffer.concat([cipher.update(idToken, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  ephemeralDeliveryTokens.set(uid, {
    ivHex: iv.toString('hex'),
    tagHex: tag.toString('hex'),
    encHex: enc.toString('hex'),
    expiresAtMs: Date.now() + 50 * 60_000,
  });
}

function getEphemeralToken(uid: string): string | null {
  const rec = ephemeralDeliveryTokens.get(uid);
  if (!rec) return null;
  if (Date.now() >= rec.expiresAtMs) {
    ephemeralDeliveryTokens.delete(uid);
    return null;
  }
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', ramKey, Buffer.from(rec.ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(rec.tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(rec.encHex, 'hex')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

async function tryDeliverScheduledDirectlyToFirestore(
  job: ServerScheduledMessage,
  idToken: string
): Promise<string | null> {
  const base = getFsDocsBaseUrl();
  const root = getFsDbRoot();
  if (!base || !idToken) return null;

  const messageId = `sched_${job.id}`.slice(0, 64);
  const preview = job.text.trim().slice(0, 500);
  const sortedParticipants = job.isGroup
    ? job.participantIds
    : Array.from(new Set([job.uid, ...(job.participantIds || [])])).sort();

  const recipientUid = !job.isGroup
    ? (job.recipientUid || sortedParticipants.find((p) => p !== job.uid) || '').trim()
    : '';
  if (!job.isGroup && (!recipientUid || recipientUid === job.uid)) {
    return null;
  }

  const msgDocName = job.isGroup
    ? `${root}/groupChats/${job.chatId}/groupMessages/${messageId}`
    : `${root}/chats/${job.chatId}/messages/${messageId}`;
  const chatDocName = job.isGroup ? `${root}/groupChats/${job.chatId}` : `${root}/chats/${job.chatId}`;

  const msgFields: Record<string, unknown> = {
    id: { stringValue: messageId },
    senderId: { stringValue: job.uid },
    senderName: { stringValue: job.senderName.slice(0, 80) || 'User' },
    text: { stringValue: job.text.slice(0, 4000) },
    type: { stringValue: 'text' },
    mediaUrl: { stringValue: '' },
    fileName: { stringValue: '' },
    fileSize: { integerValue: '0' },
    mimeType: { stringValue: '' },
    duration: { stringValue: '' },
    forwarded: { booleanValue: false },
    sharedVideoTitle: { stringValue: '' },
    sharedVideoCreator: { stringValue: '' },
    reactions: { mapValue: { fields: {} } },
    edited: { booleanValue: false },
    deletedForAll: { booleanValue: false },
    deletedFor: { arrayValue: { values: [] } },
    starredBy: { arrayValue: { values: [] } },
  };
  if (job.isGroup) {
    msgFields.groupId = { stringValue: job.chatId };
  } else {
    msgFields.chatId = { stringValue: job.chatId };
    msgFields.recipientId = { stringValue: recipientUid };
    msgFields.status = { stringValue: 'sent' };
    msgFields.participantIds = {
      arrayValue: { values: sortedParticipants.map((p) => ({ stringValue: p })) },
    };
  }

  const chatFields: Record<string, unknown> = job.isGroup
    ? {
        lastMessageText: { stringValue: preview },
        lastMessageType: { stringValue: 'text' },
        lastMessageSenderId: { stringValue: job.uid },
        lastMessageSenderName: { stringValue: job.senderName.slice(0, 80) || 'Member' },
      }
    : {
        lastMessageText: { stringValue: preview },
        lastMessageType: { stringValue: 'text' },
        lastMessageSenderId: { stringValue: job.uid },
        lastMessageStatus: { stringValue: 'sent' },
      };

  const writes = [
    {
      update: { name: msgDocName, fields: msgFields },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: false },
    },
    {
      update: { name: chatDocName, fields: chatFields },
      updateMask: { fieldPaths: Object.keys(chatFields) },
      updateTransforms: [
        { fieldPath: 'lastMessageAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: true },
    },
  ];

  const res = await fetch(`${base}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  }).catch(() => null);

  if (!res) return null;
  if (res.ok) return messageId;
  const txt = await res.text().catch(() => '');
  if (res.status === 409 || txt.includes('ALREADY_EXISTS')) {
    return messageId;
  }
  return null;
}

async function notifyUserScheduledDueViaPush(job: ServerScheduledMessage, idToken: string | null): Promise<void> {
  if (!idToken || job.pushNotifiedDue) return;
  try {
    const sent = await dispatchScheduledDuePushNotification({
      uid: job.uid,
      idToken,
      chatId: job.chatId,
      chatName: job.chatName,
      previewText: job.text,
      tag: `sched_due_${job.id}`,
    });
    if (sent) {
      job.pushNotifiedDue = true;
    }
  } catch {
    // Non-fatal push trigger
  }
}

let schedulerIntervalStarted = false;
function startScheduledMessagesEngine(): void {
  if (schedulerIntervalStarted) return;
  schedulerIntervalStarted = true;

  setInterval(() => {
    void (async () => {
      ensureLoaded();
      const now = Date.now();
      let dirty = false;
      for (const job of scheduledMap.values()) {
        if (job.status === 'scheduled' && job.scheduledAtMs <= now) {
          job.status = 'due';
          job.updatedAtMs = now;
          dirty = true;
        }
        if (job.status === 'due') {
          const token = getEphemeralToken(job.uid);
          if (token) {
            job.status = 'delivering';
            job.updatedAtMs = Date.now();
            persistScheduled();
            const deliveredId = await tryDeliverScheduledDirectlyToFirestore(job, token);
            if (deliveredId) {
              job.status = 'sent';
              job.deliveredMessageId = deliveredId;
              job.updatedAtMs = Date.now();
              dirty = true;
              continue;
            }
            // Revert to due so active client can claim & commit
            job.status = 'due';
            await notifyUserScheduledDueViaPush(job, token);
            dirty = true;
          }
        }
      }
      if (dirty) persistScheduled();
    })();
  }, 5000);
}

// ============================================================
// SSRF-SAFE AUDIO FETCH FOR VOICE-TO-TEXT
// ============================================================
function isAllowedAudioHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'firebasestorage.googleapis.com' ||
    h.endsWith('.firebasestorage.app') ||
    h === 'storage.googleapis.com'
  );
}

async function resolveAudioInlinePayload(params: {
  audioUrl?: string;
  audioDataUrl?: string;
  mimeType?: string;
  maxMb: number;
}): Promise<{ mimeType: string; base64Data: string }> {
  const maxBytes = Math.max(1, params.maxMb) * 1024 * 1024;
  if (typeof params.audioDataUrl === 'string' && params.audioDataUrl.trim()) {
    const match = params.audioDataUrl
      .trim()
      .match(/^data:(audio\/[a-zA-Z0-9.+-]+|video\/webm)(?:\s*;[a-zA-Z0-9.=+\s-]+)*;base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      throw new Error('Invalid audio data URI format.');
    }
    const rawBuf = Buffer.from(match[2], 'base64');
    if (rawBuf.length === 0 || rawBuf.length > maxBytes) {
      throw new Error(`Audio clip must be under ${params.maxMb} MB for Voice-to-Text.`);
    }
    if (isServerlessRuntime() && rawBuf.length > 4.2 * 1024 * 1024) {
      throw new Error(
        'Inline audio clip exceeds serverless 4.2 MB request limit. Upload the voice note to Firebase Storage and pass audioUrl instead.'
      );
    }
    return { mimeType: match[1].toLowerCase(), base64Data: match[2] };
  }

  if (typeof params.audioUrl === 'string' && params.audioUrl.trim()) {
    let parsed: URL;
    try {
      parsed = new URL(params.audioUrl.trim());
    } catch {
      throw new Error('Invalid voice message URL.');
    }
    if (parsed.protocol !== 'https:' || !isAllowedAudioHostname(parsed.hostname)) {
      throw new Error('Voice URL host is not in the trusted Firebase Storage allowlist.');
    }
    const res = await fetch(parsed.toString());
    if (!res.ok) {
      throw new Error(`Unable to fetch voice audio (${res.status}).`);
    }
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > maxBytes) {
      throw new Error(`Audio clip exceeds ${params.maxMb} MB transcription limit.`);
    }
    const ab = await res.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > maxBytes) {
      throw new Error(`Audio clip exceeds ${params.maxMb} MB transcription limit.`);
    }
    const contentType = res.headers.get('content-type') || params.mimeType || 'audio/webm';
    return {
      mimeType: contentType.split(';')[0].trim(),
      base64Data: Buffer.from(ab).toString('base64'),
    };
  }

  throw new Error('Audio URL or audio data is required.');
}

// ============================================================
// EXPRESS ROUTE REGISTRATION
// ============================================================
export function registerNextGenRoutes(app: express.Application): void {
  ensureLoaded();
  if (!isServerlessRuntime()) {
    startScheduledMessagesEngine();
  }

  // ---- QR TOKEN MANAGEMENT & REVOCATION ----
  app.get('/api/qr/my-token', async (req, res) => {
    try {
      const user = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const st = await hydrateUserQrTokenState(user.uid, idToken);
      res.json({
        ok: true,
        uid: user.uid,
        version: st.version,
        revokedAll: st.revokedAll,
        suspendedByAdmin: st.suspendedByAdmin,
        token: `u:${user.uid}:v${st.version}`,
        updatedAtMs: st.updatedAtMs,
      });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/qr/regenerate', async (req, res) => {
    try {
      const user = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const st = await hydrateUserQrTokenState(user.uid, idToken);
      if (st.suspendedByAdmin) {
        res.status(403).json({ error: 'Your QR code is suspended by an administrator.' });
        return;
      }
      st.version += 1;
      st.revokedAll = false;
      st.updatedAtMs = Date.now();
      qrTokensMap.set(user.uid, st);
      persistQrTokens();
      void persistQrTokenStateToFirestore(st, idToken);
      res.json({
        ok: true,
        uid: user.uid,
        version: st.version,
        revokedAll: st.revokedAll,
        suspendedByAdmin: st.suspendedByAdmin,
        token: `u:${user.uid}:v${st.version}`,
        updatedAtMs: st.updatedAtMs,
      });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/qr/revoke', async (req, res) => {
    try {
      const user = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const st = await hydrateUserQrTokenState(user.uid, idToken);
      st.version += 1;
      st.revokedAll = true;
      st.updatedAtMs = Date.now();
      qrTokensMap.set(user.uid, st);
      persistQrTokens();
      void persistQrTokenStateToFirestore(st, idToken);
      res.json({
        ok: true,
        uid: user.uid,
        version: st.version,
        revokedAll: true,
        suspendedByAdmin: st.suspendedByAdmin,
        token: `u:${user.uid}:v${st.version}`,
        updatedAtMs: st.updatedAtMs,
      });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/qr/admin/user-action', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser, idToken))) {
        res.status(403).json({ error: 'Admin authorization required.' });
        return;
      }
      const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid.trim() : '';
      const action = String(req.body?.action || '');
      if (!targetUid) {
        res.status(400).json({ error: 'targetUid is required.' });
        return;
      }
      const st = await hydrateUserQrTokenState(targetUid, idToken);
      if (action === 'revoke') {
        st.version += 1;
        st.revokedAll = true;
      } else if (action === 'regenerate') {
        st.version += 1;
        st.revokedAll = false;
      } else if (action === 'suspend') {
        st.suspendedByAdmin = true;
        st.version += 1;
      } else if (action === 'unsuspend') {
        st.suspendedByAdmin = false;
      } else {
        res.status(400).json({ error: 'Unsupported admin QR action.' });
        return;
      }
      st.updatedAtMs = Date.now();
      qrTokensMap.set(targetUid, st);
      persistQrTokens();
      await persistQrTokenStateToFirestore(st, idToken);
      res.json({ ok: true, state: st });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // ---- 01. NEXUS AI COMPANION ----
  app.post('/api/ai/companion', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const [usageCheck, planQuota] = await Promise.all([
        checkAndIncrementUsageAsync({
          uid: authUser.uid,
          email: authUser.email,
          displayName: authUser.email?.split('@')[0],
          idToken,
          featureKey: 'aiCompanion',
        }),
        enforceAndRecordAiQuota({
          uid: authUser.uid,
          email: authUser.email,
          idToken,
          kind: 'text',
        }),
      ]);
      if (!usageCheck.ok) {
        res.status(usageCheck.status || 403).json({ error: usageCheck.error });
        return;
      }
      if (!planQuota.allowed) {
        res.status(planQuota.status || 429).json({ error: planQuota.error || 'AI quota exceeded.' });
        return;
      }

      const mode = String(req.body?.mode || 'write_assist');
      if (isAi360EmergencyShutdown()) {
        res.status(503).json({ error: 'AI 360 services are temporarily paused by an administrator.' });
        return;
      }
      if (mode === 'reply_suggestions' && !isAi360ModuleEnabled('smartReply')) {
        res.status(503).json({ error: 'AI Smart Reply is currently disabled by an administrator.' });
        return;
      }
      if (mode === 'summarize' && !isAi360ModuleEnabled('chatSummary')) {
        res.status(503).json({ error: 'AI Chat Summary is currently disabled by an administrator.' });
        return;
      }
      if (mode !== 'reply_suggestions' && mode !== 'summarize' && !isAi360ModuleEnabled('smartAssistant')) {
        res.status(503).json({ error: 'AI Smart Assistant is currently disabled by an administrator.' });
        return;
      }
      const draftText = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 4000) : '';
      const tone = typeof req.body?.tone === 'string' ? req.body.tone.trim().slice(0, 32) : 'natural';
      const language = typeof req.body?.language === 'string' ? req.body.language.trim().slice(0, 32) : 'Auto';
      const privacyAuthorized = Boolean(req.body?.privacyAuthorized);
      const rawCtx = Array.isArray(req.body?.conversationContext)
        ? (req.body.conversationContext as Array<{ sender?: string; text?: string }>).slice(-24)
        : [];

      const lastReceivedRaw =
        req.body?.lastReceivedMessage && typeof req.body.lastReceivedMessage === 'object'
          ? (req.body.lastReceivedMessage as { sender?: string; text?: string; type?: string })
          : null;
      const lastReceivedText =
        lastReceivedRaw && typeof lastReceivedRaw.text === 'string'
          ? lastReceivedRaw.text.trim().slice(0, 600)
          : '';
      const lastReceivedSender =
        lastReceivedRaw && typeof lastReceivedRaw.sender === 'string'
          ? lastReceivedRaw.sender.trim().slice(0, 48)
          : 'Sender';
      const lastReceivedType =
        lastReceivedRaw && typeof lastReceivedRaw.type === 'string'
          ? lastReceivedRaw.type.trim().slice(0, 24)
          : 'text';
      const conversationType = req.body?.conversationType === 'group' ? 'group' : 'direct';
      const conversationName =
        typeof req.body?.conversationName === 'string' ? req.body.conversationName.trim().slice(0, 64) : '';

      if (
        (mode === 'reply_suggestions' || mode === 'summarize') &&
        (rawCtx.length > 0 || lastReceivedText.length > 0) &&
        !privacyAuthorized
      ) {
        res.status(403).json({
          error: 'Privacy permission is required before Nexus AI Companion can read this conversation.',
          privacyRequired: true,
        });
        return;
      }

      const formattedCtx = rawCtx
        .filter((m) => typeof m?.text === 'string' && m.text.trim())
        .map((m) => `${String(m.sender || 'User').slice(0, 40)}: ${String(m.text || '').slice(0, 400)}`)
        .join('\n');

      let systemInstruction =
        'You are Nexus AI Companion inside a private messaging app. Respect privacy strictly, keep text concise, accurate, and natural.';
      let promptText = '';

      if (mode === 'reply_suggestions') {
        if (!formattedCtx && !lastReceivedText) {
          res.status(400).json({ error: 'Authorized conversation messages are required for reply suggestions.' });
          return;
        }
        systemInstruction +=
          ' Generate exactly 3 short, natural, ready-to-send quick reply options (2 to 9 words each) specifically responding to the last received message in the chat. Offer distinct, helpful intents (such as confirming/answering, asking a short follow-up, or polite acknowledgement). Match the exact language and script (Bangla, English, or Banglish) of the last received message. Return ONLY a valid JSON object: {"suggestions":["reply1","reply2","reply3"]}.';
        const anchorLine = lastReceivedText
          ? `Last received message (${lastReceivedType}) from ${lastReceivedSender}${conversationName ? ` in ${conversationType} chat "${conversationName}"` : ''}:\n"${lastReceivedText}"`
          : '';
        promptText = [
          anchorLine,
          formattedCtx ? `Recent preceding messages for context:\n${formattedCtx}` : '',
          `Preferred tone: ${tone}.${language !== 'Auto' ? ` Fallback language hint: ${language}.` : ''}`,
        ]
          .filter(Boolean)
          .join('\n\n');
      } else if (mode === 'summarize') {
        if (!formattedCtx) {
          res.status(400).json({ error: 'Authorized conversation messages are required for a summary.' });
          return;
        }
        systemInstruction +=
          ' Summarize the conversation in crisp bullet points highlighting key topics, decisions, and action items. Match the main language (Bangla or English) unless requested otherwise.';
        promptText = `Summarize this authorized chat snippet (language preference: ${language}):\n\n${formattedCtx}`;
      } else if (mode === 'rewrite') {
        if (!draftText) {
          res.status(400).json({ error: 'Enter a draft message to rewrite.' });
          return;
        }
        systemInstruction +=
          ' Rewrite the user message cleanly in the requested tone without changing factual meaning. Return ONLY the rewritten message text.';
        promptText = `Tone: ${tone}. Target language: ${language === 'Auto' ? 'same as draft' : language}.\n\nDraft:\n${draftText}`;
      } else {
        if (!draftText) {
          res.status(400).json({ error: 'Describe what you want to write.' });
          return;
        }
        systemInstruction +=
          ' Draft a ready-to-send chat message based on the user request. Return ONLY the message text with no quotes or preamble.';
        promptText = `Write a ${tone} message (language: ${language === 'Auto' ? 'match prompt' : language}) for: ${draftText}`;
      }

      const completion = await runServerAiTextCompletion({
        idToken,
        systemInstruction,
        promptText,
        preferLowLatency: true,
        maxTokens: mode === 'reply_suggestions' ? 320 : mode === 'summarize' ? 640 : 480,
      });

      if (mode === 'reply_suggestions') {
        const cleaned = completion.reply
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```$/i, '')
          .trim();
        let suggestions: string[] = [];
        try {
          const parsed = JSON.parse(cleaned) as { suggestions?: unknown[] };
          if (Array.isArray(parsed.suggestions)) {
            suggestions = parsed.suggestions
              .map((s) => String(s || '').trim())
              .filter(Boolean)
              .slice(0, 4);
          }
        } catch {
          suggestions = cleaned
            .split('\n')
            .map((line) => line.replace(/^[-*\d.)\s]+/, '').trim())
            .filter(Boolean)
            .slice(0, 3);
        }
        res.json({ ok: true, mode, suggestions, model: completion.model });
        return;
      }

      res.json({
        ok: true,
        mode,
        text: completion.reply.trim(),
        model: completion.model,
        provider: completion.provider,
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'AI Companion request failed.';
      const msg = rawMsg.trim() || 'AI Companion request failed.';
      const lower = msg.toLowerCase();
      const status =
        lower.includes('disabled') || lower.includes('missing') || lower.includes('gemini_api_key')
          ? 503
          : lower.includes('rate limit') || lower.includes('quota') || lower.includes('429')
            ? 429
            : lower.includes('rejected') || lower.includes('permission') || lower.includes('401') || lower.includes('403')
              ? 403
              : 502;
      console.error(
        '[AI ERROR]',
        JSON.stringify({
          route: '/api/ai/companion',
          uid: authUser.uid,
          mode: String(req.body?.mode || 'write_assist'),
          status,
          message: msg,
        })
      );
      recordNextGenError('aiCompanion', `COMPANION_${status}`, msg, authUser.uid);
      res.status(status).json({ error: msg, code: `COMPANION_${status}` });
    }
  });

  // ---- 03. INSTANT MESSAGE TRANSLATOR ----
  app.post('/api/ai/translate', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }
    try {
      const idToken = getBearerToken(req.headers.authorization);
      if (!isAi360ModuleEnabled('translation')) {
        res.status(503).json({ error: 'AI Live Translation is currently disabled by an administrator.' });
        return;
      }
      const usageCheck = await checkAndIncrementUsageAsync({
        uid: authUser.uid,
        email: authUser.email,
        displayName: authUser.email?.split('@')[0],
        idToken,
        featureKey: 'translator',
      });
      if (!usageCheck.ok) {
        res.status(usageCheck.status || 403).json({ error: usageCheck.error });
        return;
      }

      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const targetLang = typeof req.body?.targetLang === 'string' ? req.body.targetLang.trim() : 'English';
      const sourceLang = typeof req.body?.sourceLang === 'string' ? req.body.sourceLang.trim() : 'auto';
      if (!text || text.length > 4000) {
        res.status(400).json({ error: 'Valid message text (1-4000 chars) is required for translation.' });
        return;
      }

      const completion = await runServerAiTextCompletion({
        idToken,
        systemInstruction:
          'You are a high-precision chat translator supporting Bangla, English, Arabic, Hindi, Spanish, French, Urdu, Japanese, and all world languages. Preserve tone, emojis, and formatting. Return ONLY JSON: {"translatedText":"...","detectedSourceLang":"..."}.',
        promptText: `Translate from "${sourceLang}" to "${targetLang}":\n${text}`,
        preferLowLatency: true,
        maxTokens: 512,
      });

      const stripped = completion.reply
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      let translatedText = completion.reply.trim();
      let detectedSourceLang = sourceLang;
      try {
        const parsed = JSON.parse(stripped) as {
          translatedText?: string;
          detectedSourceLang?: string;
        };
        if (typeof parsed.translatedText === 'string' && parsed.translatedText.trim()) {
          translatedText = parsed.translatedText.trim();
        }
        if (typeof parsed.detectedSourceLang === 'string' && parsed.detectedSourceLang.trim()) {
          detectedSourceLang = parsed.detectedSourceLang.trim();
        }
      } catch {
        // Fallback to plain reply if JSON wrapping omitted
      }

      res.json({
        ok: true,
        translatedText,
        detectedSourceLang,
        targetLang,
        model: completion.model,
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Translation failed.';
      const msg = rawMsg.trim() || 'Translation failed.';
      const lower = msg.toLowerCase();
      const status =
        lower.includes('disabled') || lower.includes('missing') || lower.includes('gemini_api_key')
          ? 503
          : lower.includes('rate limit') || lower.includes('quota') || lower.includes('429')
            ? 429
            : 502;
      console.error(
        '[AI ERROR]',
        JSON.stringify({ route: '/api/ai/translate', uid: authUser.uid, status, message: msg })
      );
      recordNextGenError('translator', `TRANSLATE_${status}`, msg, authUser.uid);
      res.status(status).json({ error: msg, code: `TRANSLATE_${status}` });
    }
  });

  // ---- 04. VOICE TO TEXT ----
  app.post('/api/ai/transcribe', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }
    try {
      const idToken = getBearerToken(req.headers.authorization);
      if (!isAi360ModuleEnabled('voiceTranscription')) {
        res.status(503).json({ error: 'AI Voice Transcription is currently disabled by an administrator.' });
        return;
      }
      const usageCheck = await checkAndIncrementUsageAsync({
        uid: authUser.uid,
        email: authUser.email,
        displayName: authUser.email?.split('@')[0],
        idToken,
        featureKey: 'voiceToText',
      });
      if (!usageCheck.ok) {
        res.status(usageCheck.status || 403).json({ error: usageCheck.error });
        return;
      }

      const { mimeType, base64Data } = await resolveAudioInlinePayload({
        audioUrl: typeof req.body?.audioUrl === 'string' ? req.body.audioUrl : undefined,
        audioDataUrl: typeof req.body?.audioDataUrl === 'string' ? req.body.audioDataUrl : undefined,
        mimeType: typeof req.body?.mimeType === 'string' ? req.body.mimeType : undefined,
        maxMb: nextGenConfig.limits.voiceToTextMaxMb || 8,
      });

      const result = await runServerAiAudioTranscription({
        idToken,
        mimeType,
        base64Data,
      });

      res.json({
        ok: true,
        text: result.text,
        detectedLanguage: result.detectedLanguage,
        model: result.model,
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Voice transcription failed.';
      const msg = rawMsg.trim() || 'Voice transcription failed.';
      const lower = msg.toLowerCase();
      const status =
        lower.includes('disabled') || lower.includes('required') || lower.includes('gemini_api_key')
          ? 503
          : lower.includes('exceeds') || lower.includes('under') || lower.includes('invalid')
            ? 400
            : lower.includes('rate limit') || lower.includes('quota') || lower.includes('429')
              ? 429
              : 502;
      console.error(
        '[AI ERROR]',
        JSON.stringify({ route: '/api/ai/transcribe', uid: authUser.uid, status, message: msg })
      );
      recordNextGenError('voiceToText', `TRANSCRIBE_${status}`, msg, authUser.uid);
      res.status(status).json({ error: msg, code: `TRANSCRIBE_${status}` });
    }
  });

  // ---- 05. SCHEDULED MESSAGES ENGINE ----
  app.get('/api/scheduled-messages', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization).catch(() => null);
      if (!authUser) {
        res.json({ ok: true, items: [] });
        return;
      }
      const idToken = getBearerToken(req.headers.authorization);
      storeEphemeralToken(authUser.uid, idToken);
      try {
        ensureLoaded();
      } catch {}

      const fsRows = await queryUserScheduledFromFs(authUser.uid, idToken).catch(() => []);
      for (const row of fsRows) {
        const mapped = mapScheduledDoc(row);
        if (mapped) {
          const cur = scheduledMap.get(mapped.id);
          if (!cur || mapped.updatedAtMs >= cur.updatedAtMs) {
            scheduledMap.set(mapped.id, mapped);
          }
        }
      }

      const chatIdFilter = typeof req.query.chatId === 'string' ? req.query.chatId.trim() : '';
      const now = Date.now();
      const items: ServerScheduledMessage[] = [];
      for (const job of scheduledMap.values()) {
        if (job.uid !== authUser.uid) continue;
        if (chatIdFilter && job.chatId !== chatIdFilter) continue;
        if (job.status === 'scheduled' && job.scheduledAtMs <= now) {
          job.status = 'due';
          job.updatedAtMs = now;
        }
        items.push(job);
      }
      items.sort((a, b) => a.scheduledAtMs - b.scheduledAtMs);
      res.json({ ok: true, items });
    } catch (err) {
      console.warn('[ScheduledMessages GET warning]:', err);
      res.json({ ok: true, items: [] });
    }
  });

  app.post('/api/scheduled-messages', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      storeEphemeralToken(authUser.uid, idToken);

      const usageCheck = await checkAndIncrementUsageAsync({
        uid: authUser.uid,
        email: authUser.email,
        displayName: authUser.email?.split('@')[0],
        idToken,
        featureKey: 'scheduledMessages',
      });
      if (!usageCheck.ok) {
        res.status(usageCheck.status || 403).json({ error: usageCheck.error });
        return;
      }

      const chatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim().slice(0, 128) : '';
      const chatName = typeof req.body?.chatName === 'string' ? req.body.chatName.trim().slice(0, 80) : 'Chat';
      const isGroup = Boolean(req.body?.isGroup);
      const recipientUid =
        typeof req.body?.recipientUid === 'string' ? req.body.recipientUid.trim().slice(0, 128) : '';
      const participantIds = Array.isArray(req.body?.participantIds)
        ? req.body.participantIds.map(String).slice(0, 100)
        : [authUser.uid];
      const senderName =
        typeof req.body?.senderName === 'string' && req.body.senderName.trim()
          ? req.body.senderName.trim().slice(0, 80)
          : authUser.email?.split('@')[0] || 'User';
      const senderAvatarUrl =
        typeof req.body?.senderAvatarUrl === 'string' ? req.body.senderAvatarUrl.trim().slice(0, 500) : '';
      const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 4000) : '';
      const scheduledAtMs = Number(req.body?.scheduledAtMs) || 0;

      if (!chatId || !text) {
        res.status(400).json({ error: 'Chat ID and message text are required.' });
        return;
      }
      if (scheduledAtMs < Date.now() - 5000 || scheduledAtMs > Date.now() + 90 * 24 * 60 * 60_000) {
        res.status(400).json({ error: 'Schedule time must be within the next 90 days.' });
        return;
      }

      const now = Date.now();
      const job: ServerScheduledMessage = {
        id: `${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        uid: authUser.uid,
        chatId,
        chatName,
        isGroup,
        recipientUid,
        participantIds,
        senderName,
        senderAvatarUrl,
        text,
        scheduledAtMs,
        status: scheduledAtMs <= now ? 'due' : 'scheduled',
        createdAtMs: now,
        updatedAtMs: now,
      };
      scheduledMap.set(job.id, job);
      persistScheduled();
      await persistScheduledJobToFirestore(job, idToken);
      res.json({ ok: true, item: job });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.patch('/api/scheduled-messages/:id', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      storeEphemeralToken(authUser.uid, idToken);
      ensureLoaded();

      const targetId = String(req.params.id || '');
      let job = scheduledMap.get(targetId);
      if (!job) {
        const fsJob = await fetchFsDocPlain(`scheduled_messages/${targetId}`, idToken);
        const mapped = fsJob ? mapScheduledDoc(fsJob) : null;
        if (mapped) {
          job = mapped;
          scheduledMap.set(mapped.id, mapped);
        }
      }
      if (!job || job.uid !== authUser.uid) {
        res.status(404).json({ error: 'Scheduled message not found.' });
        return;
      }
      if (job.status === 'sent' || job.status === 'delivering' || job.status === 'cancelled') {
        res.status(409).json({ error: `Cannot modify a message with status "${job.status}".` });
        return;
      }

      if (typeof req.body?.text === 'string' && req.body.text.trim()) {
        job.text = req.body.text.trim().slice(0, 4000);
      }
      if (req.body?.scheduledAtMs !== undefined) {
        const nextMs = Number(req.body.scheduledAtMs) || 0;
        if (nextMs < Date.now() - 5000 || nextMs > Date.now() + 90 * 24 * 60 * 60_000) {
          res.status(400).json({ error: 'Schedule time must be within the next 90 days.' });
          return;
        }
        job.scheduledAtMs = nextMs;
        job.status = nextMs <= Date.now() ? 'due' : 'scheduled';
      }
      job.updatedAtMs = Date.now();
      scheduledMap.set(job.id, job);
      persistScheduled();
      await persistScheduledJobToFirestore(job, idToken);
      res.json({ ok: true, item: job });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.delete('/api/scheduled-messages/:id', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      ensureLoaded();
      const id = String(req.params.id || '');
      let job = scheduledMap.get(id);
      if (!job) {
        const fsJob = await fetchFsDocPlain(`scheduled_messages/${id}`, idToken);
        const mapped = fsJob ? mapScheduledDoc(fsJob) : null;
        if (mapped) job = mapped;
      }
      if (!job || job.uid !== authUser.uid) {
        res.status(404).json({ error: 'Scheduled message not found.' });
        return;
      }
      if (job.status === 'sent' || job.status === 'cancelled' || job.status === 'failed') {
        scheduledMap.delete(id);
        void deleteFsDoc(`scheduled_messages/${id}`, idToken);
      } else {
        job.status = 'cancelled';
        job.updatedAtMs = Date.now();
        scheduledMap.set(id, job);
        void persistScheduledJobToFirestore(job, idToken);
      }
      persistScheduled();
      res.json({ ok: true });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/scheduled-messages/:id/claim', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      storeEphemeralToken(authUser.uid, idToken);
      ensureLoaded();

      const targetId = String(req.params.id || '');
      let job = scheduledMap.get(targetId);
      if (!job) {
        const fsJob = await fetchFsDocPlain(`scheduled_messages/${targetId}`, idToken);
        const mapped = fsJob ? mapScheduledDoc(fsJob) : null;
        if (mapped) {
          job = mapped;
          scheduledMap.set(mapped.id, mapped);
        }
      }
      if (!job || job.uid !== authUser.uid) {
        res.status(404).json({ error: 'Scheduled message not found.' });
        return;
      }
      if (job.status === 'sent' || job.status === 'cancelled' || job.status === 'delivering') {
        res.json({ ok: true, claimed: false, item: job });
        return;
      }
      if (job.scheduledAtMs > Date.now()) {
        res.json({ ok: true, claimed: false, item: job });
        return;
      }

      job.status = 'delivering';
      job.updatedAtMs = Date.now();
      scheduledMap.set(job.id, job);
      persistScheduled();
      void persistScheduledJobToFirestore(job, idToken);
      res.json({
        ok: true,
        claimed: true,
        deterministicMessageId: `sched_${job.id}`.slice(0, 64),
        item: job,
      });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/scheduled-messages/:id/confirm', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      ensureLoaded();
      const targetId = String(req.params.id || '');
      let job = scheduledMap.get(targetId);
      if (!job) {
        const fsJob = await fetchFsDocPlain(`scheduled_messages/${targetId}`, idToken);
        const mapped = fsJob ? mapScheduledDoc(fsJob) : null;
        if (mapped) {
          job = mapped;
          scheduledMap.set(mapped.id, mapped);
        }
      }
      if (!job || job.uid !== authUser.uid) {
        res.status(404).json({ error: 'Scheduled message not found.' });
        return;
      }
      const success = Boolean(req.body?.success);
      if (success) {
        job.status = 'sent';
        job.deliveredMessageId =
          typeof req.body?.deliveredMessageId === 'string'
            ? req.body.deliveredMessageId.slice(0, 64)
            : `sched_${job.id}`.slice(0, 64);
        job.error = undefined;
      } else {
        job.status = 'due';
        job.error = typeof req.body?.error === 'string' ? req.body.error.slice(0, 240) : 'Retry pending';
      }
      job.updatedAtMs = Date.now();
      scheduledMap.set(job.id, job);
      persistScheduled();
      void persistScheduledJobToFirestore(job, idToken);
      res.json({ ok: true, item: job });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // ---- ADMIN NEXT-GEN GOVERNANCE & TELEMETRY ----
  app.get('/api/admin/nextgen/overview', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser, idToken))) {
        res.status(403).json({ error: 'Admin authorization required.' });
        return;
      }
      ensureLoaded();
      await hydrateNextGenConfigFromFirestore(idToken, true);
      rollDailyUsageIfNeeded();

      const [fsQrDocs, fsSchedDocs, fsUsageDocs] = await Promise.all([
        listFsCollectionPlain('qr_token_states', idToken),
        listFsCollectionPlain('scheduled_messages', idToken),
        listFsCollectionPlain('nextgen_usage', idToken),
      ]);
      for (const row of fsQrDocs) {
        if (typeof row.uid === 'string') {
          qrTokensMap.set(row.uid, {
            uid: row.uid,
            version: Math.max(1, Number(row.version) || 1),
            revokedAll: Boolean(row.revokedAll),
            suspendedByAdmin: Boolean(row.suspendedByAdmin),
            updatedAtMs: Number(row.updatedAtMs) || Date.now(),
          });
        }
      }
      for (const row of fsSchedDocs) {
        const mapped = mapScheduledDoc(row);
        if (mapped) scheduledMap.set(mapped.id, mapped);
      }
      const today = nextGenUsage.dateKey;
      for (const row of fsUsageDocs) {
        if (typeof row.uid === 'string' && String(row.dateKey || '') === today && row.counts && typeof row.counts === 'object') {
          const prev = nextGenUsage.perUser[row.uid] || {};
          const mergedCounts: Record<string, number> = { ...prev };
          for (const [k, v] of Object.entries(row.counts as Record<string, unknown>)) {
            mergedCounts[k] = Math.max(mergedCounts[k] || 0, Number(v) || 0);
          }
          nextGenUsage.perUser[row.uid] = mergedCounts;
        }
      }
      const recomputedTotals: Record<string, number> = {};
      for (const bucket of Object.values(nextGenUsage.perUser)) {
        for (const [k, v] of Object.entries(bucket)) {
          recomputedTotals[k] = (recomputedTotals[k] || 0) + (Number(v) || 0);
        }
      }
      nextGenUsage.totals = recomputedTotals;

      res.json({
        ok: true,
        limits: nextGenConfig.limits,
        usage: nextGenUsage,
        userControls: Object.values(nextGenConfig.userControls),
        qrTokenCount: qrTokensMap.size,
        revokedQrCount: Array.from(qrTokensMap.values()).filter((q) => q.revokedAll || q.version > 1).length,
        scheduledPendingCount: Array.from(scheduledMap.values()).filter(
          (s) => s.status === 'scheduled' || s.status === 'due'
        ).length,
        scheduledSentCount: Array.from(scheduledMap.values()).filter((s) => s.status === 'sent').length,
        errors: nextGenErrors,
      });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/admin/nextgen/config', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser, idToken))) {
        res.status(403).json({ error: 'Admin authorization required.' });
        return;
      }
      ensureLoaded();
      await hydrateNextGenConfigFromFirestore(idToken, true);
      const rawLimits = (req.body?.limits || {}) as Partial<NextGenFeatureLimits>;
      nextGenConfig.limits = {
        ...nextGenConfig.limits,
        aiCompanionDailyLimit: Math.max(
          0,
          Math.min(5000, Number(rawLimits.aiCompanionDailyLimit ?? nextGenConfig.limits.aiCompanionDailyLimit))
        ),
        translatorDailyLimit: Math.max(
          0,
          Math.min(5000, Number(rawLimits.translatorDailyLimit ?? nextGenConfig.limits.translatorDailyLimit))
        ),
        voiceToTextDailyLimit: Math.max(
          0,
          Math.min(5000, Number(rawLimits.voiceToTextDailyLimit ?? nextGenConfig.limits.voiceToTextDailyLimit))
        ),
        scheduledMessagesDailyLimit: Math.max(
          0,
          Math.min(
            5000,
            Number(rawLimits.scheduledMessagesDailyLimit ?? nextGenConfig.limits.scheduledMessagesDailyLimit)
          )
        ),
        voiceToTextMaxMb: Math.max(
          1,
          Math.min(20, Number(rawLimits.voiceToTextMaxMb ?? nextGenConfig.limits.voiceToTextMaxMb))
        ),
        aiCompanionEnabled:
          rawLimits.aiCompanionEnabled !== undefined
            ? Boolean(rawLimits.aiCompanionEnabled)
            : nextGenConfig.limits.aiCompanionEnabled,
        translatorEnabled:
          rawLimits.translatorEnabled !== undefined
            ? Boolean(rawLimits.translatorEnabled)
            : nextGenConfig.limits.translatorEnabled,
        voiceToTextEnabled:
          rawLimits.voiceToTextEnabled !== undefined
            ? Boolean(rawLimits.voiceToTextEnabled)
            : nextGenConfig.limits.voiceToTextEnabled,
        scheduledMessagesEnabled:
          rawLimits.scheduledMessagesEnabled !== undefined
            ? Boolean(rawLimits.scheduledMessagesEnabled)
            : nextGenConfig.limits.scheduledMessagesEnabled,
      };
      persistNextGenConfig();
      await persistNextGenConfigToFirestore(idToken);
      res.json({ ok: true, limits: nextGenConfig.limits });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/admin/nextgen/user-action', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser, idToken))) {
        res.status(403).json({ error: 'Admin authorization required.' });
        return;
      }
      ensureLoaded();
      await hydrateNextGenConfigFromFirestore(idToken, true);
      const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid.trim() : '';
      const action = String(req.body?.action || '');
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
      if (!targetUid) {
        res.status(400).json({ error: 'targetUid is required.' });
        return;
      }
      const existing: NextGenUserControl = nextGenConfig.userControls[targetUid] || {
        uid: targetUid,
        updatedAtMs: Date.now(),
      };
      if (action === 'suspend_ai') existing.aiSuspended = true;
      else if (action === 'unsuspend_ai') existing.aiSuspended = false;
      else if (action === 'suspend_all') existing.nextGenSuspended = true;
      else if (action === 'unsuspend_all') existing.nextGenSuspended = false;
      else {
        res.status(400).json({ error: 'Invalid user action.' });
        return;
      }
      if (reason) existing.reason = reason;
      existing.updatedAtMs = Date.now();
      nextGenConfig.userControls[targetUid] = existing;
      persistNextGenConfig();
      await persistNextGenConfigToFirestore(idToken);
      res.json({ ok: true, userControl: existing });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/admin/nextgen/clear-errors', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      if (!(await isAuthorizedAdmin(authUser, idToken))) {
        res.status(403).json({ error: 'Admin authorization required.' });
        return;
      }
      nextGenErrors = [];
      writeJsonSafe(NEXTGEN_ERRORS_FILE, []);
      res.json({ ok: true });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });
}
