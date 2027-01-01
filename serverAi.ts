import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import type { Request, Response } from 'express';
import { GoogleGenAI, ThinkingLevel, type Content, type Part } from '@google/genai';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  isServerlessRuntime,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { enforceAndRecordAiQuota } from './serverBilling.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

const MASTER_KEY_FILE = getServerDataFilePath('.ai-master-key', __dirname);
const RUNTIME_STORE_FILE = getServerDataFilePath('.ai-runtime-configs.json', __dirname);

export type AiProviderType = 'gemini' | 'openai' | 'compatible';
export type AiConnectionStatus = 'connected' | 'error' | 'untested';

export const VALID_GEMINI_MODELS = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-3.7-flash',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
] as const;

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function sanitizeGeminiModel(rawModel?: string | null): string {
  const trimmed = (rawModel || '').trim();
  if ((VALID_GEMINI_MODELS as readonly string[]).includes(trimmed)) {
    return trimmed;
  }
  return DEFAULT_GEMINI_MODEL;
}

export const META_AI_SYSTEM_INSTRUCTION = `You are an AI Friend assistant inside NEXUS CHAT PRO (display name may be set to Meta AI or a custom admin name).

Guidelines:
- Match the user's language naturally and fluently (English, Bengali / বাংলা, or Banglish).
- Keep answers warm, crisp, direct, and scannable for a mobile chat bubble unless the user asks for deep detail.
- Use short paragraphs, bullet points, and fenced code blocks when helpful.
- For attached images, describe what is visible directly and concisely.
- Honesty & transparency: If the user asks what AI model powers you, state that you are the built-in NEXUS AI assistant inside this app; never claim to be official Meta Platforms hardware or any external third-party branded server.
- Never claim to have accessed other users' private chats or sent messages on behalf of someone else.`;

export const META_AI_PERSONALITY_ADDONS: Record<string, string> = {
  friendly: `PERSONALITY (FRIENDLY COMPANION):
- Be warm, approachable, supportive, and conversational like a thoughtful close friend.`,
  professional: `PERSONALITY (PROFESSIONAL ASSISTANT):
- Be structured, crisp, analytical, and clear with concise executive formatting.`,
  funny: `PERSONALITY (FUNNY & PLAYFUL):
- Keep your answer genuinely accurate and helpful, while adding clever wit, playful humor, cheeky analogies, or lighthearted punchlines (in the user's language: English, Bengali, or Banglish).
- Use tasteful emojis naturally, without sacrificing clarity.`,
  poetic: `PERSONALITY (POETIC & EXPRESSIVE):
- Use expressive imagery, thoughtful warmth, and gentle lyrical phrasing while keeping practical facts accurate.`,
  study_buddy: `PERSONALITY (STUDY BUDDY):
- Explain concepts step-by-step, test understanding gently, give clear examples, and encourage learning.`,
};

interface StoredAiProviderConfig {
  id: string;
  label: string;
  provider: AiProviderType;
  model: string;
  baseUrl?: string;
  useServerEnvKey: boolean;
  keyHint: string;
  encryptedApiKey: string;
  enabled: boolean;
  isActive: boolean;
  isFallback: boolean;
  status: AiConnectionStatus;
  lastTestedAtMs?: number;
  lastTestError?: string;
  lastLatencyMs?: number;
  usageCount: number;
  successCount: number;
  errorCount: number;
  fallbackCount: number;
  lastUsedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
  updatedByUid: string;
  updatedByEmail?: string;
  createdAtIso?: string;
}

export interface AiSupportSettingsRecord {
  aiSupportEnabled: boolean;
  activeConfigId: string;
  activeLabel: string;
  activeProvider: AiProviderType;
  activeModel: string;
  fallbackConfigId: string;
  autoFallbackEnabled: boolean;
  defaultGeminiModel: string;
  connectionStatus: AiConnectionStatus;
  updatedAtMs: number;
}

export interface SanitizedAiConfig {
  id: string;
  label: string;
  provider: AiProviderType;
  model: string;
  baseUrl?: string;
  useServerEnvKey: boolean;
  keyHint: string;
  hasApiKey: boolean;
  enabled: boolean;
  isActive: boolean;
  isFallback: boolean;
  status: AiConnectionStatus;
  lastTestedAtMs?: number;
  lastTestError?: string;
  lastLatencyMs?: number;
  usageCount: number;
  successCount: number;
  errorCount: number;
  fallbackCount: number;
  lastUsedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
  updatedByUid: string;
  updatedByEmail?: string;
}

interface RuntimeStoreDisk {
  configs: StoredAiProviderConfig[];
  settings: AiSupportSettingsRecord;
}

export interface IncomingHistoryItem {
  role?: string;
  text?: string;
}

export interface IncomingAiChatBody {
  message?: string;
  history?: IncomingHistoryItem[];
  imageDataUrl?: string;
  userName?: string;
  toneMode?: 'default' | 'funny';
  personality?: 'friendly' | 'professional' | 'funny' | 'poetic' | 'study_buddy';
}

// ============================================================
// ENCRYPTION KEY VAULT (AES-256-GCM, 0600 LOCAL MASTER KEY OR ENV)
// ============================================================
let cachedMasterKey: Buffer | null = null;

function getMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;

  const envKey = (process.env.AI_MASTER_KEY || '').trim();
  if (envKey.length >= 16) {
    cachedMasterKey = crypto.createHash('sha256').update(envKey).digest();
    return cachedMasterKey;
  }

  try {
    if (fs.existsSync(MASTER_KEY_FILE)) {
      const raw = fs.readFileSync(MASTER_KEY_FILE, 'utf8').trim();
      const buf = Buffer.from(raw, 'base64url');
      if (buf.length === 32) {
        cachedMasterKey = buf;
        return cachedMasterKey;
      }
    }
  } catch {
    // Regenerate below if unreadable
  }

  const generated = crypto.randomBytes(32);
  try {
    fs.writeFileSync(MASTER_KEY_FILE, generated.toString('base64url'), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Keep in memory if read-only filesystem
  }
  cachedMasterKey = generated;
  return cachedMasterKey;
}

function encryptSecret(plaintext: string): string {
  const clean = plaintext.trim();
  if (!clean) return '';
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

function decryptSecret(ciphertext: string): string {
  const raw = (ciphertext || '').trim();
  if (!raw) return '';
  const parts = raw.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  try {
    const key = getMasterKey();
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const data = Buffer.from(parts[3], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

function sanitizeAiDisplayLabel(rawLabel?: string | null): string {
  const clean = (rawLabel || '').trim();
  if (!clean) return 'Primary AI Engine';
  if (clean === 'Primary Gemini AI') return 'Primary AI Engine';
  if (clean === 'Server Gemini Fallback') return 'Server AI Fallback';
  if (clean === 'Built-in Gemini Fallback') return 'Built-in AI Fallback';
  if (clean === 'Built-in Gemini AI') return 'Built-in AI Engine';
  if (clean === 'Server GEMINI_API_KEY') return 'Built-in Server AI Key';
  return clean;
}

function buildKeyHint(rawKey: string, useServerEnvKey: boolean): string {
  if (useServerEnvKey) return 'Built-in Server AI Key';
  const clean = rawKey.trim();
  if (!clean) return 'No API key';
  if (clean.length <= 8) return `••••${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

// ============================================================
// IN-MEMORY + PERSISTENT RUNTIME STORE (.ai-runtime-configs.json)
// ============================================================
function createDefaultSettings(): AiSupportSettingsRecord {
  return {
    aiSupportEnabled: true,
    activeConfigId: 'default_gemini_ai',
    activeLabel: 'Primary AI Engine',
    activeProvider: 'gemini',
    activeModel: DEFAULT_GEMINI_MODEL,
    fallbackConfigId: '',
    autoFallbackEnabled: true,
    defaultGeminiModel: DEFAULT_GEMINI_MODEL,
    connectionStatus: (process.env.GEMINI_API_KEY || '').trim() ? 'connected' : 'untested',
    updatedAtMs: Date.now(),
  };
}

let storeLoaded = false;
export let runtimeStore: RuntimeStoreDisk = {
  configs: [],
  settings: createDefaultSettings(),
};

export function loadRuntimeStore(): RuntimeStoreDisk {
  if (storeLoaded) return runtimeStore;
  storeLoaded = true;
  try {
    if (fs.existsSync(RUNTIME_STORE_FILE)) {
      const raw = fs.readFileSync(RUNTIME_STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<RuntimeStoreDisk>;
      if (parsed && Array.isArray(parsed.configs) && parsed.settings) {
        const sanitizedConfigs = parsed.configs.map((cfg) =>
          cfg
            ? {
                ...cfg,
                label: sanitizeAiDisplayLabel(cfg.label),
                keyHint: cfg.useServerEnvKey ? 'Built-in Server AI Key' : sanitizeAiDisplayLabel(cfg.keyHint),
                model: cfg.provider === 'gemini' ? sanitizeGeminiModel(cfg.model) : cfg.model,
              }
            : cfg
        );
        runtimeStore = {
          configs: sanitizedConfigs,
          settings: {
            ...createDefaultSettings(),
            ...parsed.settings,
            activeLabel: sanitizeAiDisplayLabel(parsed.settings.activeLabel),
            defaultGeminiModel: sanitizeGeminiModel(parsed.settings.defaultGeminiModel),
            activeModel:
              parsed.settings.activeProvider === 'gemini'
                ? sanitizeGeminiModel(parsed.settings.activeModel)
                : parsed.settings.activeModel,
          },
        };
      }
    }
  } catch {
    // Start fresh if file unreadable
  }
  return runtimeStore;
}

function saveRuntimeStore(): void {
  try {
    fs.writeFileSync(RUNTIME_STORE_FILE, JSON.stringify(runtimeStore, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore disk write failure on read-only host
  }
}

let pendingSaveTimer: ReturnType<typeof setTimeout> | null = null;
let diskWriteInFlight = false;
let diskWriteQueued = false;

async function flushRuntimeStoreAsync(): Promise<void> {
  if (diskWriteInFlight) {
    diskWriteQueued = true;
    return;
  }
  diskWriteInFlight = true;
  try {
    await fs.promises.writeFile(RUNTIME_STORE_FILE, JSON.stringify(runtimeStore, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore disk write failure on read-only host
  } finally {
    diskWriteInFlight = false;
    if (diskWriteQueued) {
      diskWriteQueued = false;
      void flushRuntimeStoreAsync();
    }
  }
}

export function scheduleRuntimeStoreSave(delayMs = 1500): void {
  if (pendingSaveTimer) return;
  pendingSaveTimer = setTimeout(() => {
    pendingSaveTimer = null;
    void flushRuntimeStoreAsync();
  }, delayMs);
  pendingSaveTimer.unref?.();
}

export function syncSettingsFromConfigs(touchTimestamp = true): void {
  const active =
    runtimeStore.configs.find((c) => c.isActive && c.enabled) ||
    runtimeStore.configs.find((c) => c.isActive) ||
    runtimeStore.configs.find((c) => c.enabled) ||
    null;

  const prev = runtimeStore.settings;
  let changed = false;

  if (active) {
    if (
      prev.activeConfigId !== active.id ||
      prev.activeLabel !== active.label ||
      prev.activeProvider !== active.provider ||
      prev.activeModel !== active.model ||
      prev.connectionStatus !== active.status
    ) {
      changed = true;
    }
    prev.activeConfigId = active.id;
    prev.activeLabel = active.label;
    prev.activeProvider = active.provider;
    prev.activeModel = active.model;
    prev.connectionStatus = active.status;
  } else {
    const nextModel = prev.defaultGeminiModel || DEFAULT_GEMINI_MODEL;
    const nextConn: AiConnectionStatus = (process.env.GEMINI_API_KEY || '').trim()
      ? 'connected'
      : 'untested';
    if (
      prev.activeConfigId !== 'default_gemini_ai' ||
      prev.activeLabel !== 'Server AI Fallback' ||
      prev.activeProvider !== 'gemini' ||
      prev.activeModel !== nextModel ||
      prev.connectionStatus !== nextConn
    ) {
      changed = true;
    }
    prev.activeConfigId = 'default_gemini_ai';
    prev.activeLabel = 'Server AI Fallback';
    prev.activeProvider = 'gemini';
    prev.activeModel = nextModel;
    prev.connectionStatus = nextConn;
  }

  const fb = runtimeStore.configs.find((c) => c.isFallback && c.id !== active?.id);
  const nextFbId = fb ? fb.id : '';
  if (prev.fallbackConfigId !== nextFbId) {
    changed = true;
    prev.fallbackConfigId = nextFbId;
  }

  if (touchTimestamp || changed) {
    prev.updatedAtMs = Date.now();
  }
}

function sanitizeConfig(cfg: StoredAiProviderConfig): SanitizedAiConfig {
  const hasKey = cfg.useServerEnvKey
    ? Boolean((process.env.GEMINI_API_KEY || '').trim())
    : Boolean(cfg.encryptedApiKey);
  return {
    id: cfg.id,
    label: cfg.label,
    provider: cfg.provider,
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    useServerEnvKey: cfg.useServerEnvKey,
    keyHint: cfg.keyHint,
    hasApiKey: hasKey,
    enabled: cfg.enabled,
    isActive: cfg.isActive,
    isFallback: cfg.isFallback,
    status: cfg.status,
    lastTestedAtMs: cfg.lastTestedAtMs,
    lastTestError: cfg.lastTestError,
    lastLatencyMs: cfg.lastLatencyMs,
    usageCount: cfg.usageCount || 0,
    successCount: cfg.successCount || 0,
    errorCount: cfg.errorCount || 0,
    fallbackCount: cfg.fallbackCount || 0,
    lastUsedAtMs: cfg.lastUsedAtMs,
    createdAtMs: cfg.createdAtMs,
    updatedAtMs: cfg.updatedAtMs,
    updatedByUid: cfg.updatedByUid,
    updatedByEmail: cfg.updatedByEmail,
  };
}

// ============================================================
// FIRESTORE REST HELPERS (OBEYS firestore.rules VIA CALLER TOKEN)
// ============================================================
interface FirebaseAppConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

export function getFirestoreDocsBaseUrl(): string {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return '';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents`;
}

export function getFirestoreDocResourceName(relPath: string): string {
  const base = getFirestoreDocsBaseUrl();
  if (!base) return '';
  const idx = base.indexOf('/projects/');
  const prefix = base.slice(idx + 1);
  return `${prefix}/${relPath}`;
}

export type FsValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { nullValue: null };

export function toFsValue(val: unknown): FsValue | undefined {
  if (val === undefined) return undefined;
  if (val === null) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return undefined;
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  return undefined;
}

export function fromFsValue(v: Record<string, unknown> | undefined): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return String(v.stringValue ?? '');
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return String(v.timestampValue ?? '');
  if ('nullValue' in v) return null;
  if ('arrayValue' in v && v.arrayValue && typeof v.arrayValue === 'object') {
    const arr = (v.arrayValue as { values?: Array<Record<string, unknown>> }).values;
    return Array.isArray(arr) ? arr.map((item) => fromFsValue(item)).filter((x) => x !== undefined) : [];
  }
  if ('mapValue' in v && v.mapValue && typeof v.mapValue === 'object') {
    const fields = (v.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields;
    if (!fields) return {};
    const mapped: Record<string, unknown> = {};
    for (const [mk, mv] of Object.entries(fields)) {
      const parsed = fromFsValue(mv);
      if (parsed !== undefined) mapped[mk] = parsed;
    }
    return mapped;
  }
  return undefined;
}

export interface FsRawDoc {
  name?: string;
  fields?: Record<string, Record<string, unknown>>;
}

export function fsDocToPlain(docObj: FsRawDoc | null): Record<string, unknown> | null {
  if (!docObj || !docObj.fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(docObj.fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

export async function fsGetDoc(relPath: string, idToken: string): Promise<Record<string, unknown> | null> {
  const base = getFirestoreDocsBaseUrl();
  if (!base) return null;
  const encoded = relPath
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/');
  const res = await fetch(`${base}/${encoded}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const clean = extractHumanReadableErrorMessage(txt);
    throw new Error(`Firestore read (${res.status}): ${clean && !clean.startsWith('{') ? clean.slice(0, 140) : 'Access denied or unavailable.'}`);
  }
  const parsed = (await res.json()) as FsRawDoc;
  return fsDocToPlain(parsed);
}

async function fsListCollection(
  collectionName: string,
  idToken: string
): Promise<Array<Record<string, unknown>>> {
  const base = getFirestoreDocsBaseUrl();
  if (!base) return [];
  const res = await fetch(`${base}/${encodeURIComponent(collectionName)}?pageSize=100`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return [];
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const clean = extractHumanReadableErrorMessage(txt);
    throw new Error(`Firestore list (${res.status}): ${clean && !clean.startsWith('{') ? clean.slice(0, 140) : 'Access denied or unavailable.'}`);
  }
  const parsed = (await res.json()) as { documents?: FsRawDoc[] };
  const docs = Array.isArray(parsed.documents) ? parsed.documents : [];
  return docs.map((d) => fsDocToPlain(d)).filter((d): d is Record<string, unknown> => Boolean(d));
}

async function fsCommitAiConfig(
  cfg: StoredAiProviderConfig,
  isCreate: boolean,
  idToken: string
): Promise<void> {
  const docName = getFirestoreDocResourceName(`admin_ai_configs/${cfg.id}`);
  const base = getFirestoreDocsBaseUrl();
  if (!docName || !base) return;

  const fields: Record<string, FsValue> = {};
  const assign = (k: string, val: unknown) => {
    const fv = toFsValue(val);
    if (fv !== undefined) fields[k] = fv;
  };

  assign('id', cfg.id);
  assign('label', cfg.label.slice(0, 80));
  assign('provider', cfg.provider);
  assign('model', cfg.model.slice(0, 120));
  if (cfg.baseUrl) assign('baseUrl', cfg.baseUrl.slice(0, 300));
  assign('useServerEnvKey', cfg.useServerEnvKey);
  assign('keyHint', cfg.keyHint.slice(0, 40));
  assign('encryptedApiKey', (cfg.encryptedApiKey || '').slice(0, 1024));
  assign('enabled', cfg.enabled);
  assign('isActive', cfg.isActive);
  assign('isFallback', cfg.isFallback);
  assign('status', cfg.status);
  if (typeof cfg.lastTestedAtMs === 'number') assign('lastTestedAtMs', cfg.lastTestedAtMs);
  if (cfg.lastTestError) assign('lastTestError', cfg.lastTestError.slice(0, 400));
  if (typeof cfg.lastLatencyMs === 'number') assign('lastLatencyMs', Math.max(0, Math.round(cfg.lastLatencyMs)));
  assign('usageCount', Math.max(0, Math.round(cfg.usageCount)));
  assign('successCount', Math.max(0, Math.round(cfg.successCount)));
  assign('errorCount', Math.max(0, Math.round(cfg.errorCount)));
  assign('fallbackCount', Math.max(0, Math.round(cfg.fallbackCount)));
  if (typeof cfg.lastUsedAtMs === 'number') assign('lastUsedAtMs', cfg.lastUsedAtMs);
  assign('createdAtMs', cfg.createdAtMs);
  assign('updatedAtMs', cfg.updatedAtMs);
  assign('updatedByUid', cfg.updatedByUid);
  if (cfg.updatedByEmail) assign('updatedByEmail', cfg.updatedByEmail.slice(0, 120));

  const updateTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [
    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
  ];

  if (isCreate) {
    updateTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
  } else if (cfg.createdAtIso) {
    fields.createdAt = { timestampValue: cfg.createdAtIso };
  } else {
    // Explicit read if createdAtIso wasn't cached yet (throws on auth/network error rather than misclassifying as new doc)
    const existing = await fsGetDoc(`admin_ai_configs/${cfg.id}`, idToken);
    if (existing && typeof existing.createdAt === 'string') {
      fields.createdAt = { timestampValue: existing.createdAt };
    } else {
      isCreate = true;
      updateTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
    }
  }

  const res = await fetch(`${base}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: { name: docName, fields },
          updateTransforms,
          currentDocument: { exists: !isCreate },
        },
      ],
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const clean = extractHumanReadableErrorMessage(txt);
    throw new Error(`Unable to sync AI config to Firestore (${res.status}): ${clean && !clean.startsWith('{') ? clean.slice(0, 160) : 'Sync failed.'}`);
  }

  if (!cfg.createdAtIso) {
    const fresh = await fsGetDoc(`admin_ai_configs/${cfg.id}`, idToken).catch(() => null);
    if (fresh && typeof fresh.createdAt === 'string') {
      cfg.createdAtIso = fresh.createdAt;
    }
  }
}

async function fsDeleteAiConfig(configId: string, idToken: string): Promise<void> {
  const base = getFirestoreDocsBaseUrl();
  if (!base) return;
  const res = await fetch(`${base}/admin_ai_configs/${encodeURIComponent(configId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok && res.status !== 404) {
    const txt = await res.text().catch(() => '');
    const clean = extractHumanReadableErrorMessage(txt);
    throw new Error(`Unable to delete AI config from Firestore (${res.status}): ${clean && !clean.startsWith('{') ? clean.slice(0, 160) : 'Delete failed.'}`);
  }
}

async function fsCommitAiSettings(settings: AiSupportSettingsRecord, idToken: string): Promise<void> {
  const docName = getFirestoreDocResourceName('app_config/ai_settings');
  const base = getFirestoreDocsBaseUrl();
  if (!docName || !base) return;

  const fields: Record<string, FsValue> = {
    aiSupportEnabled: { booleanValue: settings.aiSupportEnabled },
    activeConfigId: { stringValue: settings.activeConfigId.slice(0, 64) },
    activeLabel: { stringValue: settings.activeLabel.slice(0, 80) },
    activeProvider: { stringValue: settings.activeProvider },
    activeModel: { stringValue: (settings.activeModel || DEFAULT_GEMINI_MODEL).slice(0, 120) },
    fallbackConfigId: { stringValue: settings.fallbackConfigId.slice(0, 64) },
    autoFallbackEnabled: { booleanValue: settings.autoFallbackEnabled },
    defaultGeminiModel: {
      stringValue: (settings.defaultGeminiModel || DEFAULT_GEMINI_MODEL).slice(0, 120),
    },
    connectionStatus: { stringValue: settings.connectionStatus },
    updatedAtMs: { integerValue: String(Math.round(settings.updatedAtMs)) },
  };

  const res = await fetch(`${base}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: { name: docName, fields },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const clean = extractHumanReadableErrorMessage(txt);
    throw new Error(`Unable to sync AI settings to Firestore (${res.status}): ${clean && !clean.startsWith('{') ? clean.slice(0, 160) : 'Sync failed.'}`);
  }
}

export async function verifyAdminAccess(
  req: Request
): Promise<{ uid: string; email: string; idToken: string }> {
  const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
  const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const normalizedEmail = (authUser.email || '').trim().toLowerCase();

  if (
    normalizedEmail === 'ankoncosta65@gmail.com' &&
    authUser.emailVerified
  ) {
    return {
      uid: authUser.uid,
      email: authUser.email || normalizedEmail,
      idToken,
    };
  }

  const adminDoc = await fsGetDoc(`admins/${authUser.uid}`, idToken);
  const role = typeof adminDoc?.role === 'string' ? adminDoc.role : '';
  const isDelegatedRole = role === 'moderator' || role === 'support' || role === 'analyst';
  if (!adminDoc || adminDoc.active !== true || !isDelegatedRole) {
    throw new Error('FORBIDDEN: Authorized administrator access required.');
  }
  const grantId = typeof adminDoc.grantId === 'string' ? adminDoc.grantId.trim() : '';
  if (grantId) {
    const grantDoc = await fsGetDoc(`admin_email_grants/${grantId}`, idToken).catch(() => null);
    if (!grantDoc || grantDoc.active !== true) {
      throw new Error('FORBIDDEN: Delegated administrator grant is no longer active.');
    }
  }

  return {
    uid: authUser.uid,
    email: authUser.email || '',
    idToken,
  };
}

function hydrateConfigFromFirestorePlain(
  docObj: Record<string, unknown>
): StoredAiProviderConfig | null {
  const id = typeof docObj.id === 'string' ? docObj.id : '';
  const rawLabel = typeof docObj.label === 'string' ? docObj.label : '';
  const label = rawLabel ? sanitizeAiDisplayLabel(rawLabel) : '';
  const provider =
    docObj.provider === 'openai' || docObj.provider === 'compatible' ? docObj.provider : 'gemini';
  const model = typeof docObj.model === 'string' ? docObj.model : DEFAULT_GEMINI_MODEL;
  if (!id || !label) return null;

  return {
    id,
    label,
    provider,
    model,
    baseUrl: typeof docObj.baseUrl === 'string' && docObj.baseUrl ? docObj.baseUrl : undefined,
    useServerEnvKey: Boolean(docObj.useServerEnvKey),
    keyHint: docObj.useServerEnvKey
      ? 'Built-in Server AI Key'
      : typeof docObj.keyHint === 'string'
        ? sanitizeAiDisplayLabel(docObj.keyHint)
        : 'No key',
    encryptedApiKey: typeof docObj.encryptedApiKey === 'string' ? docObj.encryptedApiKey : '',
    enabled: docObj.enabled !== false,
    isActive: Boolean(docObj.isActive),
    isFallback: Boolean(docObj.isFallback),
    status:
      docObj.status === 'connected' || docObj.status === 'error' ? docObj.status : 'untested',
    lastTestedAtMs:
      typeof docObj.lastTestedAtMs === 'number' ? docObj.lastTestedAtMs : undefined,
    lastTestError: typeof docObj.lastTestError === 'string' ? docObj.lastTestError : undefined,
    lastLatencyMs:
      typeof docObj.lastLatencyMs === 'number' ? docObj.lastLatencyMs : undefined,
    usageCount: typeof docObj.usageCount === 'number' ? docObj.usageCount : 0,
    successCount: typeof docObj.successCount === 'number' ? docObj.successCount : 0,
    errorCount: typeof docObj.errorCount === 'number' ? docObj.errorCount : 0,
    fallbackCount: typeof docObj.fallbackCount === 'number' ? docObj.fallbackCount : 0,
    lastUsedAtMs: typeof docObj.lastUsedAtMs === 'number' ? docObj.lastUsedAtMs : undefined,
    createdAtMs: typeof docObj.createdAtMs === 'number' ? docObj.createdAtMs : Date.now(),
    updatedAtMs: typeof docObj.updatedAtMs === 'number' ? docObj.updatedAtMs : Date.now(),
    updatedByUid: typeof docObj.updatedByUid === 'string' ? docObj.updatedByUid : '',
    updatedByEmail:
      typeof docObj.updatedByEmail === 'string' ? docObj.updatedByEmail : undefined,
    createdAtIso: typeof docObj.createdAt === 'string' ? docObj.createdAt : undefined,
  };
}

async function hydrateAndSyncAdminStore(admin: {
  uid: string;
  email: string;
  idToken: string;
}): Promise<RuntimeStoreDisk> {
  loadRuntimeStore();
  try {
    const [fsConfigsRaw, fsSettingsRaw] = await Promise.all([
      fsListCollection('admin_ai_configs', admin.idToken),
      fsGetDoc('app_config/ai_settings', admin.idToken),
    ]);

    const fsConfigs = fsConfigsRaw
      .map(hydrateConfigFromFirestorePlain)
      .filter((c): c is StoredAiProviderConfig => Boolean(c));

    if (fsConfigs.length > 0) {
      // Merge fresher local usage counters into hydrated Firestore configs if IDs match
      const localMap = new Map(runtimeStore.configs.map((c) => [c.id, c]));
      runtimeStore.configs = fsConfigs.map((fc) => {
        const local = localMap.get(fc.id);
        if (!local) return fc;
        return {
          ...fc,
          // Keep locally accumulated usage counters if higher (server tracks per-chat increments in runtimeStore)
          usageCount: Math.max(fc.usageCount, local.usageCount),
          successCount: Math.max(fc.successCount, local.successCount),
          errorCount: Math.max(fc.errorCount, local.errorCount),
          fallbackCount: Math.max(fc.fallbackCount, local.fallbackCount),
          lastUsedAtMs: Math.max(fc.lastUsedAtMs || 0, local.lastUsedAtMs || 0) || undefined,
          lastLatencyMs: local.lastLatencyMs ?? fc.lastLatencyMs,
          // Keep encryptedApiKey from local if Firestore copy matches or local decrypted cleanly
          encryptedApiKey: fc.encryptedApiKey || local.encryptedApiKey,
        };
      });
    } else if (runtimeStore.configs.length === 0) {
      // Bootstrap initial built-in Gemini AI config cleanly on first Admin access
      const now = Date.now();
      const hasEnvKey = Boolean((process.env.GEMINI_API_KEY || '').trim());
      const seed: StoredAiProviderConfig = {
        id: 'default_gemini_ai',
        label: 'Primary AI Engine',
        provider: 'gemini',
        model: DEFAULT_GEMINI_MODEL,
        useServerEnvKey: true,
        keyHint: buildKeyHint('', true),
        encryptedApiKey: '',
        enabled: true,
        isActive: true,
        isFallback: false,
        status: hasEnvKey ? 'connected' : 'untested',
        usageCount: 0,
        successCount: 0,
        errorCount: 0,
        fallbackCount: 0,
        createdAtMs: now,
        updatedAtMs: now,
        updatedByUid: admin.uid,
        updatedByEmail: admin.email || undefined,
      };
      runtimeStore.configs.push(seed);
      await fsCommitAiConfig(seed, true, admin.idToken).catch(() => {});
    }

    if (fsSettingsRaw) {
      runtimeStore.settings = {
        aiSupportEnabled: fsSettingsRaw.aiSupportEnabled !== false,
        activeConfigId:
          typeof fsSettingsRaw.activeConfigId === 'string'
            ? fsSettingsRaw.activeConfigId
            : runtimeStore.settings.activeConfigId,
        activeLabel:
          typeof fsSettingsRaw.activeLabel === 'string'
            ? sanitizeAiDisplayLabel(fsSettingsRaw.activeLabel)
            : runtimeStore.settings.activeLabel,
        activeProvider:
          fsSettingsRaw.activeProvider === 'openai' || fsSettingsRaw.activeProvider === 'compatible'
            ? fsSettingsRaw.activeProvider
            : 'gemini',
        activeModel:
          typeof fsSettingsRaw.activeModel === 'string' && fsSettingsRaw.activeModel
            ? fsSettingsRaw.activeModel
            : DEFAULT_GEMINI_MODEL,
        fallbackConfigId:
          typeof fsSettingsRaw.fallbackConfigId === 'string'
            ? fsSettingsRaw.fallbackConfigId
            : '',
        autoFallbackEnabled: fsSettingsRaw.autoFallbackEnabled !== false,
        defaultGeminiModel:
          typeof fsSettingsRaw.defaultGeminiModel === 'string' && fsSettingsRaw.defaultGeminiModel
            ? fsSettingsRaw.defaultGeminiModel
            : DEFAULT_GEMINI_MODEL,
        connectionStatus:
          fsSettingsRaw.connectionStatus === 'connected' ||
          fsSettingsRaw.connectionStatus === 'error'
            ? fsSettingsRaw.connectionStatus
            : 'untested',
        updatedAtMs:
          typeof fsSettingsRaw.updatedAtMs === 'number' ? fsSettingsRaw.updatedAtMs : Date.now(),
      };
    }

    syncSettingsFromConfigs();
    saveRuntimeStore();
    if (!fsSettingsRaw) {
      await fsCommitAiSettings(runtimeStore.settings, admin.idToken).catch(() => {});
    }
  } catch (err) {
    console.warn('[AI Admin] Firestore hydration warning:', err instanceof Error ? err.message : err);
    syncSettingsFromConfigs();
    saveRuntimeStore();
  }
  return runtimeStore;
}

// ============================================================
// COMPATIBLE PROVIDER URL & SSRF GUARD
// ============================================================
function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd') || norm.startsWith('fe80:')) return true;
    if (norm.startsWith('::ffff:')) {
      return isPrivateOrBlockedIp(norm.slice(7));
    }
  }
  return false;
}

const VALIDATED_BASE_URL_TTL_MS = 5 * 60_000;
const validatedBaseUrlCache = new Map<string, { safeBase: string; expiresAtMs: number }>();

async function validateExternalAiBaseUrl(rawUrl: string, skipCache = false): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Compatible provider Base URL must be a valid HTTPS URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Compatible provider Base URL must use https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Base URL must not embed credentials.');
  }

  const normalized = parsed.toString().replace(/\/+$/, '');
  const now = Date.now();
  if (!skipCache) {
    const hit = validatedBaseUrlCache.get(normalized);
    if (hit && now < hit.expiresAtMs) {
      return hit.safeBase;
    }
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    isPrivateOrBlockedIp(host)
  ) {
    throw new Error('Private or loopback hostnames are not permitted.');
  }

  try {
    const addrs = await dns.lookup(host, { all: true });
    if (addrs.some((a) => isPrivateOrBlockedIp(a.address))) {
      throw new Error('Base URL resolves to a blocked internal IP range.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('blocked')) throw err;
    throw new Error('Unable to resolve external AI provider hostname.');
  }

  if (validatedBaseUrlCache.size >= 64) {
    const oldest = validatedBaseUrlCache.keys().next().value;
    if (oldest) validatedBaseUrlCache.delete(oldest);
  }
  validatedBaseUrlCache.set(normalized, {
    safeBase: normalized,
    expiresAtMs: now + VALIDATED_BASE_URL_TTL_MS,
  });

  return normalized;
}

function buildOpenAiChatEndpoint(baseUrl?: string): string {
  const clean = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

// ============================================================
// MULTIPROVIDER EXECUTION ENGINE (GEMINI / OPENAI / COMPATIBLE)
// ============================================================
const HISTORY_TURN_LIMIT = 6;
const MAX_HISTORY_CHARS = 900;
const MAX_TOTAL_HISTORY_CHARS = 4200;
const DEFAULT_CHAT_MAX_TOKENS = 1024;
const STREAM_UPSTREAM_TIMEOUT_MS = 28_000;

export function parseDataUrlImage(rawUrl: string): { mimeType: string; data: string; dataUrl: string } | null {
  const trimmed = rawUrl.trim();
  const match = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const data = match[2];
  if (data.length > 2_500_000) return null;
  return { mimeType, data, dataUrl: `data:${mimeType};base64,${data}` };
}

const geminiClientCache = new Map<string, GoogleGenAI>();
const geminiAudioClientCache = new Map<string, GoogleGenAI>();

function getGeminiClient(apiKey: string): GoogleGenAI {
  const digest = crypto.createHash('sha256').update(apiKey).digest('base64url');
  const existing = geminiClientCache.get(digest);
  if (existing) return existing;

  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  if (geminiClientCache.size >= 24) {
    const firstKey = geminiClientCache.keys().next().value;
    if (firstKey) geminiClientCache.delete(firstKey);
  }
  geminiClientCache.set(digest, client);
  return client;
}

function getAudioGeminiClient(apiKey: string): GoogleGenAI {
  const digest = crypto.createHash('sha256').update(apiKey).digest('base64url');
  const existing = geminiAudioClientCache.get(digest);
  if (existing) return existing;

  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  if (geminiAudioClientCache.size >= 12) {
    const firstKey = geminiAudioClientCache.keys().next().value;
    if (firstKey) geminiAudioClientCache.delete(firstKey);
  }
  geminiAudioClientCache.set(digest, client);
  return client;
}

function buildInteractionThinkingConfig(
  modelId: string
): { thinking_level: 'minimal' | 'low' } | undefined {
  if (
    modelId === 'gemini-helium' ||
    modelId === 'gemini-3.5-flash-lite' ||
    modelId === 'gemini-3.1-flash-lite' ||
    modelId === 'gemini-3.5-flash' ||
    modelId === 'gemini-3.6-flash'
  ) {
    return { thinking_level: 'minimal' };
  }
  if (
    modelId.startsWith('gemini-4-') ||
    modelId === 'gemini-3.7-flash' ||
    modelId === 'gemini-3.8-flash' ||
    modelId.startsWith('gemini-3-')
  ) {
    return { thinking_level: 'low' };
  }
  return undefined;
}

function buildInteractionSystemAndInput(params: {
  systemInstruction: string;
  history: IncomingHistoryItem[];
  promptText: string;
  imagePart?: { mimeType: string; data: string; dataUrl: string } | null;
  historyLimits?: { turnLimit?: number; maxChars?: number; maxTotalChars?: number };
}): {
  systemInstruction: string;
  input:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      >;
} {
  const compact = trimCompactHistory(params.history, params.historyLimits);
  const historyBlock =
    compact.length > 0
      ? `\n\nRecent conversation context:\n${compact
          .map((item) => `${item.role === 'assistant' ? 'Assistant' : 'User'}: ${item.text}`)
          .join('\n')}`
      : '';
  const systemInstruction = `${params.systemInstruction}${historyBlock}`;
  const cleanPrompt = params.promptText || 'Please describe this image concisely.';

  if (params.imagePart) {
    return {
      systemInstruction,
      input: [
        {
          type: 'image',
          mime_type: params.imagePart.mimeType,
          data: params.imagePart.data,
        },
        {
          type: 'text',
          text: cleanPrompt,
        },
      ],
    };
  }

  return {
    systemInstruction,
    input: cleanPrompt,
  };
}

function extractInteractionReply(interaction: unknown): string {
  const obj = interaction as {
    output_text?: string;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof obj?.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj?.outputs)) {
    return obj.outputs
      .filter((o) => o?.type === 'text' && typeof o?.text === 'string')
      .map((o) => o.text || '')
      .join('\n')
      .trim();
  }
  return '';
}

function isFatalNonEndpointAiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('abort') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('permission_denied') ||
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('429') ||
    msg.includes('resource_exhausted')
  );
}

function buildGeminiConfig(params: {
  model: string;
  systemInstruction: string;
  maxOutputTokens: number;
}) {
  const modelId = (params.model || DEFAULT_GEMINI_MODEL).trim();
  const isLowThinkingReasoningModel =
    modelId === 'gemini-3.7-flash' ||
    modelId === 'gemini-3.8-flash' ||
    modelId.startsWith('gemini-4-') ||
    modelId.startsWith('gemini-3-');

  const isMinimalThinkingModel =
    modelId === 'gemini-helium' ||
    modelId === 'gemini-3.5-flash' ||
    modelId === 'gemini-3.5-flash-lite' ||
    modelId === 'gemini-3.6-flash' ||
    modelId === 'gemini-3.1-flash-lite';

  const config: {
    systemInstruction: string;
    maxOutputTokens: number;
    thinkingConfig?: { thinkingLevel: ThinkingLevel };
  } = {
    systemInstruction: params.systemInstruction,
    maxOutputTokens:
      !isMinimalThinkingModel && isLowThinkingReasoningModel
        ? Math.max(512, params.maxOutputTokens)
        : params.maxOutputTokens,
  };

  if (isMinimalThinkingModel) {
    config.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
  } else if (isLowThinkingReasoningModel) {
    config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
  }

  return config;
}

function trimCompactHistory(
  history: IncomingHistoryItem[],
  limits?: { turnLimit?: number; maxChars?: number; maxTotalChars?: number }
): Array<{ role: 'user' | 'assistant'; text: string }> {
  const turnLimit = limits?.turnLimit ?? HISTORY_TURN_LIMIT;
  const maxChars = limits?.maxChars ?? MAX_HISTORY_CHARS;
  const maxTotalChars = limits?.maxTotalChars ?? MAX_TOTAL_HISTORY_CHARS;
  const slice = history.slice(-turnLimit);
  const selected: Array<{ role: 'user' | 'assistant'; text: string }> = [];
  let totalChars = 0;
  for (let i = slice.length - 1; i >= 0; i -= 1) {
    const item = slice[i];
    const txt = typeof item?.text === 'string' ? item.text.trim().slice(0, maxChars) : '';
    if (!txt) continue;
    if (totalChars + txt.length > maxTotalChars && selected.length > 0) {
      break;
    }
    totalChars += txt.length;
    selected.push({
      role: item.role === 'assistant' || item.role === 'model' ? 'assistant' : 'user',
      text: txt,
    });
  }
  return selected.reverse();
}

function buildGeminiContents(params: {
  history: IncomingHistoryItem[];
  promptText: string;
  imagePart?: { mimeType: string; data: string; dataUrl: string } | null;
  historyLimits?: { turnLimit?: number; maxChars?: number; maxTotalChars?: number };
}): Content[] {
  const contents: Content[] = [];
  for (const item of trimCompactHistory(params.history, params.historyLimits)) {
    contents.push({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: item.text }],
    });
  }

  const currentParts: Part[] = [];
  if (params.imagePart) {
    currentParts.push({
      inlineData: {
        mimeType: params.imagePart.mimeType,
        data: params.imagePart.data,
      },
    });
  }
  currentParts.push({
    text: params.promptText || 'Please describe this image concisely.',
  });

  contents.push({ role: 'user', parts: currentParts });
  return contents;
}

function buildOpenAiMessages(params: {
  systemInstruction: string;
  history: IncomingHistoryItem[];
  promptText: string;
  imagePart?: { mimeType: string; data: string; dataUrl: string } | null;
  historyLimits?: { turnLimit?: number; maxChars?: number; maxTotalChars?: number };
}): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: params.systemInstruction },
  ];

  for (const item of trimCompactHistory(params.history, params.historyLimits)) {
    messages.push({
      role: item.role,
      content: item.text,
    });
  }

  if (params.imagePart) {
    messages.push({
      role: 'user',
      content: [
        {
          type: 'text',
          text: params.promptText || 'Please describe this image concisely.',
        },
        {
          type: 'image_url',
          image_url: { url: params.imagePart.dataUrl },
        },
      ],
    });
  } else {
    messages.push({
      role: 'user',
      content: params.promptText,
    });
  }
  return messages;
}

export function extractHumanReadableErrorMessage(rawMsg: string): string {
  let current = (rawMsg || '').trim();
  for (let depth = 0; depth < 3; depth += 1) {
    const trimmed = current.trim();
    if (!trimmed) break;
    const jsonStart = trimmed.indexOf('{');
    if (jsonStart !== -1 && (jsonStart === 0 || trimmed.slice(0, jsonStart).includes('HTTP'))) {
      const candidate = trimmed.slice(jsonStart);
      try {
        const parsed = JSON.parse(candidate) as Record<string, unknown>;
        const nested = parsed.error as Record<string, unknown> | string | undefined;
        if (nested && typeof nested === 'object' && typeof nested.message === 'string') {
          current = nested.message.trim();
          continue;
        }
        if (typeof nested === 'string' && nested.trim()) {
          current = nested.trim();
          continue;
        }
        if (typeof parsed.message === 'string' && parsed.message.trim()) {
          current = parsed.message.trim();
          continue;
        }
      } catch {
        // Check regex extraction for truncated/malformed JSON envelopes (e.g. sliced SDK errors)
        const msgMatch = candidate.match(/"message"\s*:\s*"((?:\\.|[^"\\])+)"/);
        if (msgMatch?.[1]) {
          current = msgMatch[1].replace(/\\n/g, ' ').replace(/\\"/g, '"').trim();
          continue;
        }
      }
    }
    break;
  }
  return current.replace(/\s+/g, ' ').trim();
}

export function isTransientAiError(rawMsg: string): boolean {
  const lower = rawMsg.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('500') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('try again later') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('empty response') ||
    lower.includes('empty completion') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed')
  );
}

export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function formatProviderError(rawMsg: string, provider: AiProviderType): string {
  const extracted = extractHumanReadableErrorMessage(rawMsg);
  const lower = `${rawMsg} ${extracted}`.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('incorrect api key') ||
    lower.includes('invalid_api_key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return `${provider.toUpperCase()} API key was rejected or lacks permission. Verify it in AI API Management.`;
  }
  if (
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('429')
  ) {
    return `${provider.toUpperCase()} rate limit or quota reached. Please try again shortly.`;
  }
  if (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return 'The AI model is experiencing temporary high demand right now. Please tap Retry in a moment.';
  }
  if (
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('504') ||
    lower.includes('502') ||
    lower.includes('500')
  ) {
    return 'AI server took too long to respond. Please tap Retry.';
  }
  if (lower.includes('model_not_found') || lower.includes('not found') || lower.includes('404')) {
    return `Selected model was not found or is unavailable for this ${provider.toUpperCase()} API key.`;
  }
  if (lower.includes('safety') || lower.includes('blocked')) {
    return 'I cannot answer that request due to content safety policies.';
  }
  if (extracted && !extracted.startsWith('{') && !extracted.includes('"error"')) {
    return extracted.slice(0, 220);
  }
  return `Unable to reach ${provider.toUpperCase()} right now. Please tap Retry.`;
}

export function jitteredRetryDelayMs(attemptIdx: number): number {
  const base = attemptIdx === 0 ? 280 : 650;
  return base + Math.floor(Math.random() * 140);
}

export function getAiExecutionBudgetMs(): number {
  return isServerlessRuntime() ? 9_000 : 22_000;
}

export function getPerAttemptTimeoutMs(deadlineMs: number, fallbackMs: number): number {
  const remaining = Math.max(0, deadlineMs - Date.now());
  const cap = isServerlessRuntime() ? 5_200 : Math.min(fallbackMs, 11_000);
  return Math.max(2_200, Math.min(cap, remaining));
}

export async function hydratePublicAiSettingsIfCold(idToken: string): Promise<AiSupportSettingsRecord> {
  loadRuntimeStore();
  syncSettingsFromConfigs(false);
  if (runtimeStore.configs.length === 0) {
    try {
      const elevatedToken = await getOptionalServiceAccountAccessToken().catch(() => '');
      const readToken = elevatedToken || idToken;
      if (readToken) {
        const [fsConfigsRaw, fsSettings] = await Promise.all([
          elevatedToken ? fsListCollection('admin_ai_configs', elevatedToken).catch(() => []) : Promise.resolve([]),
          fsGetDoc('app_config/ai_settings', readToken).catch(() => null),
        ]);
        if (fsConfigsRaw.length > 0) {
          const hydratedConfigs = fsConfigsRaw
            .map(hydrateConfigFromFirestorePlain)
            .filter((c): c is StoredAiProviderConfig => Boolean(c));
          if (hydratedConfigs.length > 0) {
            runtimeStore.configs = hydratedConfigs;
          }
        }
        if (fsSettings) {
          const nextDefaultModel =
            typeof fsSettings.defaultGeminiModel === 'string' && fsSettings.defaultGeminiModel.trim()
              ? sanitizeGeminiModel(fsSettings.defaultGeminiModel.trim())
              : runtimeStore.settings.defaultGeminiModel;
          runtimeStore.settings = {
            ...runtimeStore.settings,
            aiSupportEnabled:
              typeof fsSettings.aiSupportEnabled === 'boolean'
                ? fsSettings.aiSupportEnabled
                : runtimeStore.settings.aiSupportEnabled,
            autoFallbackEnabled:
              typeof fsSettings.autoFallbackEnabled === 'boolean'
                ? fsSettings.autoFallbackEnabled
                : runtimeStore.settings.autoFallbackEnabled,
            defaultGeminiModel: nextDefaultModel,
            activeConfigId:
              typeof fsSettings.activeConfigId === 'string' && fsSettings.activeConfigId.trim()
                ? fsSettings.activeConfigId.trim()
                : runtimeStore.settings.activeConfigId,
            activeProvider:
              fsSettings.activeProvider === 'openai' || fsSettings.activeProvider === 'compatible'
                ? fsSettings.activeProvider
                : 'gemini',
            activeModel:
              typeof fsSettings.activeModel === 'string' &&
              fsSettings.activeModel.trim() &&
              fsSettings.activeProvider === 'gemini'
                ? sanitizeGeminiModel(fsSettings.activeModel.trim())
                : nextDefaultModel,
          };
        }
        syncSettingsFromConfigs(false);
      }
    } catch {
      // Ignore cold hydration read errors cleanly
    }
  }
  return runtimeStore.settings;
}

export async function executeCompletionWithConfig(params: {
  provider: AiProviderType;
  model: string;
  apiKey: string;
  baseUrl?: string;
  systemInstruction: string;
  promptText: string;
  history: IncomingHistoryItem[];
  imagePart?: { mimeType: string; data: string; dataUrl: string } | null;
  maxTokens?: number;
  timeoutMs?: number;
  historyLimits?: { turnLimit?: number; maxChars?: number; maxTotalChars?: number };
}): Promise<{ reply: string; latencyMs: number }> {
  const started = Date.now();
  const maxTokens = params.maxTokens ?? DEFAULT_CHAT_MAX_TOKENS;

  if (params.provider === 'gemini') {
    const modelId = sanitizeGeminiModel(params.model);
    const ai = getGeminiClient(params.apiKey);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 25_000);
    try {
      const prepared = buildInteractionSystemAndInput({
        systemInstruction: params.systemInstruction,
        history: params.history,
        promptText: params.promptText,
        imagePart: params.imagePart,
        historyLimits: params.historyLimits,
      });
      const thinkingCfg = buildInteractionThinkingConfig(modelId);

      try {
        const interaction = await ai.interactions.create(
          {
            model: modelId,
            input: prepared.input as any,
            system_instruction: prepared.systemInstruction,
            store: false,
            generation_config: {
              ...(thinkingCfg ?? {}),
              max_output_tokens: Math.max(512, maxTokens),
            },
          },
          { signal: controller.signal }
        );
        const reply = extractInteractionReply(interaction);
        if (reply) {
          return { reply, latencyMs: Date.now() - started };
        }
      } catch (interactionErr) {
        if (controller.signal.aborted || isFatalNonEndpointAiError(interactionErr)) {
          throw interactionErr;
        }
      }

      const contents = buildGeminiContents({
        history: params.history,
        promptText: params.promptText,
        imagePart: params.imagePart,
        historyLimits: params.historyLimits,
      });
      const response = await ai.models.generateContent({
        model: modelId,
        contents,
        config: {
          ...buildGeminiConfig({
            model: modelId,
            systemInstruction: params.systemInstruction,
            maxOutputTokens: maxTokens,
          }),
          abortSignal: controller.signal,
        },
      });

      const reply = (response.text ?? '').trim();
      if (!reply) {
        throw new Error('AI engine returned an empty response.');
      }
      return { reply, latencyMs: Date.now() - started };
    } catch (err) {
      if (err instanceof Error && (err.name === 'AbortError' || controller.signal.aborted)) {
        throw new Error('Request timed out waiting for AI engine response.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  let endpoint = 'https://api.openai.com/v1/chat/completions';
  if (params.provider === 'compatible') {
    if (!params.baseUrl) {
      throw new Error('Base URL is required for compatible AI providers.');
    }
    const safeBase = await validateExternalAiBaseUrl(params.baseUrl);
    endpoint = buildOpenAiChatEndpoint(safeBase);
  }

  const messages = buildOpenAiMessages({
    systemInstruction: params.systemInstruction,
    history: params.history,
    promptText: params.promptText,
    imagePart: params.imagePart,
    historyLimits: params.historyLimits,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 25_000);

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        messages,
        max_tokens: maxTokens,
      }),
    });

    const rawText = await upstream.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      // Non-JSON response
    }

    if (!upstream.ok) {
      const errObj = parsed.error as { message?: string } | undefined;
      const cleanRaw = extractHumanReadableErrorMessage(rawText);
      const detail =
        errObj?.message ||
        (typeof parsed.message === 'string' ? parsed.message : '') ||
        (cleanRaw && !cleanRaw.startsWith('{') ? cleanRaw.slice(0, 180) : '') ||
        `HTTP ${upstream.status}`;
      throw new Error(`HTTP ${upstream.status}: ${detail}`);
    }

    const choices = Array.isArray(parsed.choices)
      ? (parsed.choices as Array<{ message?: { content?: unknown } }>)
      : [];
    const content = choices[0]?.message?.content;
    let reply = '';
    if (typeof content === 'string') {
      reply = content.trim();
    } else if (Array.isArray(content)) {
      reply = content
        .map((part) => (part && typeof part === 'object' && 'text' in part ? String(part.text || '') : ''))
        .join('')
        .trim();
    }

    if (!reply) {
      throw new Error(`${params.provider.toUpperCase()} returned an empty completion.`);
    }

    return { reply, latencyMs: Date.now() - started };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Request timed out waiting for AI provider response.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function executeStreamingWithConfig(params: {
  provider: AiProviderType;
  model: string;
  apiKey: string;
  baseUrl?: string;
  systemInstruction: string;
  promptText: string;
  history: IncomingHistoryItem[];
  imagePart?: { mimeType: string; data: string; dataUrl: string } | null;
  maxTokens?: number;
  timeoutMs?: number;
  signal: AbortSignal;
  onDelta: (deltaText: string) => void;
}): Promise<{ fullText: string; latencyMs: number; ttftMs: number }> {
  const started = Date.now();
  const effectiveMaxTokens =
    params.maxTokens ??
    (params.provider === 'gemini' && (params.model || '').startsWith('gemini-4-')
      ? 1280
      : DEFAULT_CHAT_MAX_TOKENS);
  let fullText = '';
  let ttftMs = 0;

  if (params.provider === 'gemini') {
    const modelId = sanitizeGeminiModel(params.model);
    const ai = getGeminiClient(params.apiKey);

    const streamTimeout = new AbortController();
    const onParentAbort = () => streamTimeout.abort();
    params.signal.addEventListener('abort', onParentAbort, { once: true });
    const timer = setTimeout(() => streamTimeout.abort(), params.timeoutMs ?? STREAM_UPSTREAM_TIMEOUT_MS);

    try {
      const prepared = buildInteractionSystemAndInput({
        systemInstruction: params.systemInstruction,
        history: params.history,
        promptText: params.promptText,
        imagePart: params.imagePart,
      });
      const thinkingCfg = buildInteractionThinkingConfig(modelId);

      let interactionsSupported = true;
      try {
        const stream = await ai.interactions.create(
          {
            model: modelId,
            input: prepared.input as any,
            system_instruction: prepared.systemInstruction,
            stream: true,
            store: false,
            generation_config: {
              ...(thinkingCfg ?? {}),
              max_output_tokens: Math.max(512, effectiveMaxTokens),
            },
          },
          { signal: streamTimeout.signal }
        );

        for await (const event of stream) {
          if (params.signal.aborted || streamTimeout.signal.aborted) break;
          if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
            const delta = event.delta.text;
            if (ttftMs === 0) ttftMs = Date.now() - started;
            fullText += delta;
            params.onDelta(delta);
          }
        }
      } catch (interactionErr) {
        if (
          fullText.trim().length > 0 ||
          params.signal.aborted ||
          streamTimeout.signal.aborted ||
          isFatalNonEndpointAiError(interactionErr)
        ) {
          throw interactionErr;
        }
        interactionsSupported = false;
      }

      if (!interactionsSupported || !fullText.trim()) {
        const contents = buildGeminiContents({
          history: params.history,
          promptText: params.promptText,
          imagePart: params.imagePart,
        });
        const stream = await ai.models.generateContentStream({
          model: modelId,
          contents,
          config: {
            ...buildGeminiConfig({
              model: modelId,
              systemInstruction: params.systemInstruction,
              maxOutputTokens: effectiveMaxTokens,
            }),
            abortSignal: streamTimeout.signal,
          },
        });

        for await (const chunk of stream) {
          if (params.signal.aborted || streamTimeout.signal.aborted) break;
          const delta = chunk.text ?? '';
          if (delta) {
            if (ttftMs === 0) ttftMs = Date.now() - started;
            fullText += delta;
            params.onDelta(delta);
          }
        }
      }

      const totalMs = Date.now() - started;
      if (streamTimeout.signal.aborted && !params.signal.aborted && !fullText.trim()) {
        throw new Error('Request timed out waiting for AI engine response.');
      }
      if (!fullText.trim()) {
        throw new Error('AI engine returned an empty response.');
      }
      return { fullText, latencyMs: totalMs, ttftMs: ttftMs || totalMs };
    } finally {
      clearTimeout(timer);
      params.signal.removeEventListener('abort', onParentAbort);
    }
  }

  // OpenAI & Compatible streaming Chat Completions
  let endpoint = 'https://api.openai.com/v1/chat/completions';
  if (params.provider === 'compatible') {
    if (!params.baseUrl) {
      throw new Error('Base URL is required for compatible AI providers.');
    }
    const safeBase = await validateExternalAiBaseUrl(params.baseUrl);
    endpoint = buildOpenAiChatEndpoint(safeBase);
  }

  const messages = buildOpenAiMessages({
    systemInstruction: params.systemInstruction,
    history: params.history,
    promptText: params.promptText,
    imagePart: params.imagePart,
  });

  const timeoutController = new AbortController();
  const timeoutTimer = setTimeout(() => timeoutController.abort(), params.timeoutMs ?? 45_000);
  const onParentAbort = () => timeoutController.abort();
  params.signal.addEventListener('abort', onParentAbort, { once: true });

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      signal: timeoutController.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        messages,
        max_tokens: effectiveMaxTokens,
        stream: true,
      }),
    });

    if (!upstream.ok) {
      const rawText = await upstream.text().catch(() => '');
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        // Non-JSON response
      }
      const errObj = parsed.error as { message?: string } | undefined;
      const cleanRaw = extractHumanReadableErrorMessage(rawText);
      const detail =
        errObj?.message ||
        (typeof parsed.message === 'string' ? parsed.message : '') ||
        (cleanRaw && !cleanRaw.startsWith('{') ? cleanRaw.slice(0, 180) : '') ||
        `HTTP ${upstream.status}`;
      throw new Error(`HTTP ${upstream.status}: ${detail}`);
    }

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    // Some OpenAI-compatible relays return non-streaming JSON even when stream: true
    if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
      const parsed = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const content = parsed.choices?.[0]?.message?.content;
      const reply = typeof content === 'string' ? content : '';
      if (!reply.trim()) {
        throw new Error(`${params.provider.toUpperCase()} returned an empty completion.`);
      }
      ttftMs = Date.now() - started;
      fullText = reply;
      params.onDelta(reply);
      return { fullText, latencyMs: ttftMs, ttftMs };
    }

    const reader = upstream.body?.getReader();
    if (!reader) {
      throw new Error(`${params.provider.toUpperCase()} stream body unavailable.`);
    }

    const decoder = new TextDecoder('utf-8');
    let lineBuffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (params.signal.aborted) {
        await reader.cancel().catch(() => {});
        break;
      }

      lineBuffer += decoder.decode(value, { stream: true });
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (dataStr === '[DONE]') {
          const totalMs = Date.now() - started;
          if (!fullText.trim()) {
            throw new Error(`${params.provider.toUpperCase()} returned an empty completion.`);
          }
          return { fullText, latencyMs: totalMs, ttftMs: ttftMs || totalMs };
        }
        try {
          const parsedChunk = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: unknown } }>;
          };
          const deltaVal = parsedChunk.choices?.[0]?.delta?.content;
          let deltaText = '';
          if (typeof deltaVal === 'string') {
            deltaText = deltaVal;
          } else if (Array.isArray(deltaVal)) {
            deltaText = deltaVal
              .map((p) => (p && typeof p === 'object' && 'text' in p ? String(p.text || '') : ''))
              .join('');
          }
          if (deltaText) {
            if (ttftMs === 0) ttftMs = Date.now() - started;
            fullText += deltaText;
            params.onDelta(deltaText);
          }
        } catch {
          // Ignore partial or heartbeat JSON lines cleanly
        }
      }
    }

    const totalMs = Date.now() - started;
    if (!fullText.trim()) {
      throw new Error(`${params.provider.toUpperCase()} returned an empty completion.`);
    }
    return { fullText, latencyMs: totalMs, ttftMs: ttftMs || totalMs };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError' && !params.signal.aborted) {
      throw new Error('Request timed out waiting for AI provider response.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutTimer);
    params.signal.removeEventListener('abort', onParentAbort);
  }
}

function resolveApiKeyForConfig(cfg: StoredAiProviderConfig): string {
  if (cfg.useServerEnvKey && cfg.provider === 'gemini') {
    return (process.env.GEMINI_API_KEY || '').trim();
  }
  return decryptSecret(cfg.encryptedApiKey);
}

export interface AiAttemptTarget {
  configRef: StoredAiProviderConfig | null;
  id: string;
  label: string;
  provider: AiProviderType;
  model: string;
  apiKey: string;
  baseUrl?: string;
  isFallbackAttempt: boolean;
}

export function buildAiAttemptChain(settings: AiSupportSettingsRecord): AiAttemptTarget[] {
  const activeCfg =
    runtimeStore.configs.find((c) => c.id === settings.activeConfigId && c.enabled) ||
    runtimeStore.configs.find((c) => c.isActive && c.enabled) ||
    runtimeStore.configs.find((c) => c.enabled) ||
    null;

  const attempts: AiAttemptTarget[] = [];

  const envGemini = (process.env.GEMINI_API_KEY || '').trim();

  if (activeCfg) {
    const activeKey = resolveApiKeyForConfig(activeCfg);
    if (activeKey) {
      attempts.push({
        configRef: activeCfg,
        id: activeCfg.id,
        label: activeCfg.label,
        provider: activeCfg.provider,
        model: activeCfg.model || settings.defaultGeminiModel || DEFAULT_GEMINI_MODEL,
        apiKey: activeKey,
        baseUrl: activeCfg.baseUrl,
        isFallbackAttempt: false,
      });
    } else if (envGemini && (activeCfg.provider === 'gemini' || settings.autoFallbackEnabled)) {
      attempts.push({
        configRef: activeCfg.provider === 'gemini' ? activeCfg : null,
        id: activeCfg.provider === 'gemini' ? activeCfg.id : 'server_env_fallback',
        label: activeCfg.provider === 'gemini' ? `${activeCfg.label} (Env Key)` : 'Built-in AI Fallback',
        provider: 'gemini',
        model:
          activeCfg.provider === 'gemini'
            ? activeCfg.model || settings.defaultGeminiModel || DEFAULT_GEMINI_MODEL
            : settings.defaultGeminiModel || DEFAULT_GEMINI_MODEL,
        apiKey: envGemini,
        isFallbackAttempt: activeCfg.provider !== 'gemini',
      });
    }
  } else if (envGemini) {
    attempts.push({
      configRef: null,
      id: 'default_gemini_ai',
      label: 'Primary AI Engine',
      provider: 'gemini',
      model: settings.defaultGeminiModel || DEFAULT_GEMINI_MODEL,
      apiKey: envGemini,
      isFallbackAttempt: false,
    });
  }

  if (settings.autoFallbackEnabled) {
    const fbCfg = runtimeStore.configs.find(
      (c) =>
        (c.id === settings.fallbackConfigId || c.isFallback) &&
        c.enabled &&
        c.id !== activeCfg?.id
    );
    if (fbCfg) {
      const fbKey = resolveApiKeyForConfig(fbCfg);
      if (fbKey) {
        attempts.push({
          configRef: fbCfg,
          id: fbCfg.id,
          label: fbCfg.label,
          provider: fbCfg.provider,
          model: fbCfg.model || settings.defaultGeminiModel || DEFAULT_GEMINI_MODEL,
          apiKey: fbKey,
          baseUrl: fbCfg.baseUrl,
          isFallbackAttempt: true,
        });
      }
    }

    const envFallbackKey = (process.env.GEMINI_API_KEY || '').trim();
    const alreadyTriedServerGemini = attempts.some(
      (a) => a.provider === 'gemini' && a.apiKey === envFallbackKey
    );
    if (envFallbackKey && !alreadyTriedServerGemini) {
      attempts.push({
        configRef: null,
        id: 'server_env_fallback',
        label: 'Built-in AI Fallback',
        provider: 'gemini',
        model: settings.defaultGeminiModel || DEFAULT_GEMINI_MODEL,
        apiKey: envFallbackKey,
        isFallbackAttempt: true,
      });
    }

    // Automatic Gemini cross-model failover prioritizing verified low-latency models for 429/503 resilience.
    const primaryGemini = attempts.find((a) => a.provider === 'gemini');
    if (primaryGemini) {
      const orderedPool = [
        'gemini-3.5-flash-lite',
        'gemini-helium',
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash',
        'gemini-3.6-flash',
        'gemini-3.7-flash',
        'gemini-3.8-flash',
        'gemini-4-hydrogen',
      ];
      const candidateFallbacks = orderedPool.filter((m) => m !== primaryGemini.model);
      for (const altModel of candidateFallbacks) {
        const alreadyHasAlt = attempts.some(
          (a) => a.provider === 'gemini' && a.model === altModel && a.apiKey === primaryGemini.apiKey
        );
        if (!alreadyHasAlt) {
          attempts.push({
            configRef: primaryGemini.configRef,
            id: `${primaryGemini.id}_alt_${altModel}`,
            label: `${primaryGemini.label} (${altModel})`,
            provider: 'gemini',
            model: altModel,
            apiKey: primaryGemini.apiKey,
            isFallbackAttempt: true,
          });
        }
      }
    }
  }

  return attempts;
}

function writeSseEvent(res: Response, event: string, data: Record<string, unknown>): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function warmAiRuntime(): void {
  loadRuntimeStore();
  syncSettingsFromConfigs(false);
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  if (envKey) {
    getGeminiClient(envKey);
  }
  for (const cfg of runtimeStore.configs) {
    if (cfg.enabled && cfg.provider === 'gemini') {
      const k = resolveApiKeyForConfig(cfg);
      if (k) getGeminiClient(k);
    }
  }
}

// ============================================================
// PUBLIC AUTHENTICATED STATUS & META AI CHAT HANDLERS
// ============================================================
export async function handlePublicAiStatus(req: Request, res: Response): Promise<void> {
  let idToken = '';
  try {
    await verifyFirebaseBearerToken(req.headers.authorization);
    idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Authentication required.',
    });
    return;
  }

  const s = await hydratePublicAiSettingsIfCold(idToken);

  res.json({
    ok: true,
    enabled: s.aiSupportEnabled,
    activeProvider: s.activeProvider,
    activeModel: s.activeModel,
    activeLabel: s.activeLabel,
    status: s.connectionStatus,
    updatedAtMs: s.updatedAtMs,
  });
}

export async function handleMetaAiChatStream(req: Request, res: Response): Promise<void> {
  let idToken = '';
  let authUid = '';
  let authEmail = '';
  let authEmailVerified = false;
  try {
    const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
    authUid = verifiedUser.uid;
    authEmail = verifiedUser.email || '';
    authEmailVerified = Boolean(verifiedUser.emailVerified);
    idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Authentication required to use Meta AI.',
    });
    return;
  }

  const [settings, metaCfg] = await Promise.all([
    hydratePublicAiSettingsIfCold(idToken),
    hydrateMetaAiFriendConfigIfCold(idToken),
  ]);

  if (!settings.aiSupportEnabled || !metaCfg.enabled || metaCfg.availability === 'paused') {
    res.status(503).json({
      error: `${metaCfg.displayName || 'Meta AI'} is currently paused by an administrator.`,
      aiDisabled: true,
    });
    return;
  }

  const availGateError = await checkMetaAiAvailabilityGate(metaCfg, {
    uid: authUid,
    email: authEmail,
    emailVerified: authEmailVerified,
    idToken,
  });
  if (availGateError) {
    res.status(403).json({ error: availGateError, aiDisabled: true });
    return;
  }

  const body = (req.body || {}) as IncomingAiChatBody;
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const imagePartParsed =
    typeof body.imageDataUrl === 'string' && body.imageDataUrl.trim()
      ? parseDataUrlImage(body.imageDataUrl)
      : null;

  if (!rawMessage && !imagePartParsed) {
    res.status(400).json({ error: 'Please enter a message or attach a valid image.' });
    return;
  }

  if (imagePartParsed && !metaCfg.imageUnderstandingEnabled) {
    res.status(403).json({ error: 'Image understanding for Meta AI is currently disabled by admin.' });
    return;
  }

  if (rawMessage.length > 8000) {
    res.status(400).json({ error: 'Message is too long. Please keep prompts under 8,000 characters.' });
    return;
  }

  const quotaGate = await enforceAndRecordAiQuota({
    uid: authUid,
    email: authEmail,
    idToken,
    kind: imagePartParsed ? 'image' : 'text',
  });
  if (!quotaGate.allowed) {
    res.status(quotaGate.status || 429).json({
      error: quotaGate.error || 'AI usage quota reached for your current plan.',
      code: 'PLAN_QUOTA_EXCEEDED',
    });
    return;
  }

  const historyItems = Array.isArray(body.history) ? body.history.slice(-HISTORY_TURN_LIMIT) : [];
  const cleanUserName =
    typeof body.userName === 'string' && body.userName.trim()
      ? body.userName.trim().slice(0, 60)
      : '';
  const selectedPersonality =
    body.toneMode === 'funny'
      ? 'funny'
      : body.personality && META_AI_PERSONALITY_ADDONS[body.personality]
        ? body.personality
        : metaCfg.defaultPersonality || 'friendly';
  const systemInstruction = [
    META_AI_SYSTEM_INSTRUCTION,
    `Your configured display name in this chat app is "${metaCfg.displayName || 'Meta AI'}".`,
    META_AI_PERSONALITY_ADDONS[selectedPersonality] || META_AI_PERSONALITY_ADDONS.friendly,
    cleanUserName ? `User name: ${cleanUserName}.` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const attempts = buildAiAttemptChain(settings);
  if (attempts.length === 0) {
    console.error('[AI ERROR]', JSON.stringify({
      route: '/api/ai/chat/stream',
      uid: authUid,
      status: 503,
      code: 'MISSING_API_KEY',
      message: 'No active AI API key configured.',
    }));
    res.status(503).json({
      error:
        'Server AI key is not configured on this backend server. Set the server AI key in Netlify Environment Variables or AI API Management.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  // On serverless functions (Netlify/Lambda), buffered JSON avoids AWS Lambda SSE truncation/early close aborts.
  if (isServerlessRuntime()) {
    await handleMetaAiChat(req, res);
    return;
  }

  // Open SSE stream immediately with TCP_NODELAY so tokens flush without Nagle buffering
  req.socket?.setNoDelay?.(true);
  res.socket?.setNoDelay?.(true);
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  if (!res.writableEnded && !res.destroyed) {
    res.write(': ok\n\n');
  }

  const abortController = new AbortController();
  const handleClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  res.on('close', handleClose);

  let lastErrorMsg = 'Unable to reach AI provider right now.';

  try {
    for (let i = 0; i < attempts.length; i += 1) {
      if (abortController.signal.aborted) return;
      const target = attempts[i];
      let metaSent = false;
      let emittedChunks = false;

      const deadlineMs = Date.now() + getAiExecutionBudgetMs();
      const hasNextAttempt = i < attempts.length - 1;
      const runAttempt = async () =>
        executeStreamingWithConfig({
          provider: target.provider,
          model: target.model,
          apiKey: target.apiKey,
          baseUrl: target.baseUrl,
          systemInstruction,
          promptText: rawMessage,
          history: historyItems,
          imagePart: imagePartParsed,
          timeoutMs: getPerAttemptTimeoutMs(deadlineMs, STREAM_UPSTREAM_TIMEOUT_MS),
          signal: abortController.signal,
          onDelta: (delta) => {
            if (abortController.signal.aborted) return;
            if (!metaSent) {
              metaSent = true;
              writeSseEvent(res, 'meta', {
                ok: true,
                model: target.model,
                provider: target.provider,
                configId: target.id,
                configLabel: target.label,
                usedFallback: target.isFallbackAttempt,
              });
            }
            emittedChunks = true;
            writeSseEvent(res, 'delta', { text: delta });
          },
        });

      try {
        if (target.configRef) {
          target.configRef.usageCount += 1;
          target.configRef.lastUsedAtMs = Date.now();
        }

        let result: { fullText: string; latencyMs: number; ttftMs: number } | undefined;
        let lastTransientErr: unknown = null;
        const maxSameModelRetries = hasNextAttempt ? 1 : 2;
        for (let retryIdx = 0; retryIdx < maxSameModelRetries; retryIdx += 1) {
          try {
            result = await runAttempt();
            break;
          } catch (attemptErr) {
            lastTransientErr = attemptErr;
            const rawMsg = attemptErr instanceof Error ? attemptErr.message : '';
            if (
              !emittedChunks &&
              !abortController.signal.aborted &&
              retryIdx < maxSameModelRetries - 1 &&
              Date.now() < deadlineMs - 2500 &&
              isTransientAiError(rawMsg)
            ) {
              await sleepAbortable(jitteredRetryDelayMs(retryIdx), abortController.signal);
              if (abortController.signal.aborted) return;
              continue;
            }
            throw attemptErr;
          }
        }
        if (!result) {
          throw lastTransientErr instanceof Error
            ? lastTransientErr
            : new Error('Unable to reach AI provider.');
        }

        if (abortController.signal.aborted) return;

        if (target.configRef) {
          target.configRef.successCount += 1;
          target.configRef.status = 'connected';
          target.configRef.lastTestError = undefined;
          target.configRef.lastLatencyMs = result.ttftMs || result.latencyMs;
          if (target.isFallbackAttempt) {
            target.configRef.fallbackCount += 1;
          }
        }
        runtimeStore.settings.connectionStatus = 'connected';
        scheduleRuntimeStoreSave();
        recordMetaAiUsageHit();

        writeSseEvent(res, 'done', {
          ok: true,
          model: target.model,
          provider: target.provider,
          configId: target.id,
          configLabel: target.label,
          usedFallback: target.isFallbackAttempt,
          latencyMs: result.latencyMs,
          ttftMs: result.ttftMs,
          createdAtMs: Date.now(),
        });
        res.end();
        return;
      } catch (err) {
        if (abortController.signal.aborted) return;
        const rawErr = err instanceof Error ? err.message : 'Unable to generate AI response.';
        lastErrorMsg = formatProviderError(rawErr, target.provider);

        if (target.configRef) {
          target.configRef.errorCount += 1;
          target.configRef.status = 'error';
          target.configRef.lastTestError = lastErrorMsg.slice(0, 380);
        }
        if (i === attempts.length - 1) {
          runtimeStore.settings.connectionStatus = 'error';
        }
        scheduleRuntimeStoreSave();

        // If chunks were already streamed or safety blocked, end stream with clear error rather than mixing providers
        if (
          emittedChunks ||
          rawErr.toLowerCase().includes('safety') ||
          rawErr.toLowerCase().includes('blocked')
        ) {
          writeSseEvent(res, 'error', { error: lastErrorMsg });
          res.end();
          return;
        }
      }
    }

    console.error('[AI ERROR]', JSON.stringify({
      route: '/api/ai/chat/stream',
      uid: authUid,
      status: 502,
      message: lastErrorMsg,
    }));
    writeSseEvent(res, 'error', { error: lastErrorMsg });
    res.end();
  } finally {
    res.off('close', handleClose);
  }
}

export async function handleMetaAiChat(req: Request, res: Response): Promise<void> {
  let idToken = '';
  let authUid = '';
  let authEmail = '';
  let authEmailVerified = false;
  try {
    const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
    authUid = verifiedUser.uid;
    authEmail = verifiedUser.email || '';
    authEmailVerified = Boolean(verifiedUser.emailVerified);
    idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Authentication required to use Meta AI.',
    });
    return;
  }

  const [settings, metaCfg] = await Promise.all([
    hydratePublicAiSettingsIfCold(idToken),
    hydrateMetaAiFriendConfigIfCold(idToken),
  ]);

  if (!settings.aiSupportEnabled || !metaCfg.enabled || metaCfg.availability === 'paused') {
    res.status(503).json({
      error: `${metaCfg.displayName || 'Meta AI'} is currently paused by an administrator.`,
      aiDisabled: true,
    });
    return;
  }

  const availGateError = await checkMetaAiAvailabilityGate(metaCfg, {
    uid: authUid,
    email: authEmail,
    emailVerified: authEmailVerified,
    idToken,
  });
  if (availGateError) {
    res.status(403).json({ error: availGateError, aiDisabled: true });
    return;
  }

  const body = (req.body || {}) as IncomingAiChatBody;
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const imagePartParsed =
    typeof body.imageDataUrl === 'string' && body.imageDataUrl.trim()
      ? parseDataUrlImage(body.imageDataUrl)
      : null;

  if (!rawMessage && !imagePartParsed) {
    res.status(400).json({ error: 'Please enter a message or attach a valid image.' });
    return;
  }

  if (imagePartParsed && !metaCfg.imageUnderstandingEnabled) {
    res.status(403).json({ error: 'Image understanding for Meta AI is currently disabled by admin.' });
    return;
  }

  if (rawMessage.length > 8000) {
    res.status(400).json({ error: 'Message is too long. Please keep prompts under 8,000 characters.' });
    return;
  }

  const quotaGate = await enforceAndRecordAiQuota({
    uid: authUid,
    email: authEmail,
    idToken,
    kind: imagePartParsed ? 'image' : 'text',
  });
  if (!quotaGate.allowed) {
    res.status(quotaGate.status || 429).json({
      error: quotaGate.error || 'AI usage quota reached for your current plan.',
      code: 'PLAN_QUOTA_EXCEEDED',
    });
    return;
  }

  const historyItems = Array.isArray(body.history) ? body.history.slice(-HISTORY_TURN_LIMIT) : [];
  const cleanUserName =
    typeof body.userName === 'string' && body.userName.trim()
      ? body.userName.trim().slice(0, 60)
      : '';
  const selectedPersonality =
    body.toneMode === 'funny'
      ? 'funny'
      : body.personality && META_AI_PERSONALITY_ADDONS[body.personality]
        ? body.personality
        : metaCfg.defaultPersonality || 'friendly';
  const systemInstruction = [
    META_AI_SYSTEM_INSTRUCTION,
    `Your configured display name in this chat app is "${metaCfg.displayName || 'Meta AI'}".`,
    META_AI_PERSONALITY_ADDONS[selectedPersonality] || META_AI_PERSONALITY_ADDONS.friendly,
    cleanUserName ? `User name: ${cleanUserName}.` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const attempts = buildAiAttemptChain(settings);

  if (attempts.length === 0) {
    console.error('[AI ERROR]', JSON.stringify({
      route: '/api/ai/chat',
      uid: authUid,
      status: 503,
      code: 'MISSING_API_KEY',
      message: 'No active AI API key configured.',
    }));
    res.status(503).json({
      error:
        'Server AI key is not configured on this backend server. Set the server AI key in Netlify Environment Variables or AI API Management.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  let lastErrorMsg = 'Unable to reach AI provider right now.';
  const deadlineMs = Date.now() + getAiExecutionBudgetMs();

  for (let i = 0; i < attempts.length; i += 1) {
    if (i > 0 && Date.now() >= deadlineMs - 400) break;
    const target = attempts[i];
    const hasNextAttempt = i < attempts.length - 1;
    try {
      if (target.configRef) {
        target.configRef.usageCount += 1;
        target.configRef.lastUsedAtMs = Date.now();
      }

      let result: { reply: string; latencyMs: number } | undefined;
      let lastTransientErr: unknown = null;
      const maxSameModelRetries = hasNextAttempt ? 1 : 2;
      for (let retryIdx = 0; retryIdx < maxSameModelRetries; retryIdx += 1) {
        try {
          result = await executeCompletionWithConfig({
            provider: target.provider,
            model: target.model,
            apiKey: target.apiKey,
            baseUrl: target.baseUrl,
            systemInstruction,
            promptText: rawMessage,
            history: historyItems,
            imagePart: imagePartParsed,
            timeoutMs: getPerAttemptTimeoutMs(deadlineMs, 22_000),
          });
          break;
        } catch (attemptErr) {
          lastTransientErr = attemptErr;
          const rawMsg = attemptErr instanceof Error ? attemptErr.message : '';
          if (
            retryIdx < maxSameModelRetries - 1 &&
            Date.now() < deadlineMs - 2500 &&
            isTransientAiError(rawMsg)
          ) {
            await sleepAbortable(jitteredRetryDelayMs(retryIdx));
            continue;
          }
          throw attemptErr;
        }
      }
      if (!result) {
        throw lastTransientErr instanceof Error
          ? lastTransientErr
          : new Error('Unable to generate AI response.');
      }

      if (target.configRef) {
        target.configRef.successCount += 1;
        target.configRef.status = 'connected';
        target.configRef.lastTestError = undefined;
        target.configRef.lastLatencyMs = result.latencyMs;
        if (target.isFallbackAttempt) {
          target.configRef.fallbackCount += 1;
        }
      }
      runtimeStore.settings.connectionStatus = 'connected';
      scheduleRuntimeStoreSave();
      recordMetaAiUsageHit();

      res.json({
        ok: true,
        reply: result.reply,
        model: target.model,
        provider: target.provider,
        configId: target.id,
        configLabel: target.label,
        usedFallback: target.isFallbackAttempt,
        latencyMs: result.latencyMs,
        createdAtMs: Date.now(),
      });
      return;
    } catch (err) {
      const rawErr = err instanceof Error ? err.message : 'Unable to generate AI response.';
      lastErrorMsg = formatProviderError(rawErr, target.provider);

      if (target.configRef) {
        target.configRef.errorCount += 1;
        target.configRef.status = 'error';
        target.configRef.lastTestError = lastErrorMsg.slice(0, 380);
      }
      if (i === attempts.length - 1) {
        runtimeStore.settings.connectionStatus = 'error';
      }
      scheduleRuntimeStoreSave();

      // Safety errors should not trigger silent retries on another provider
      if (rawErr.toLowerCase().includes('safety') || rawErr.toLowerCase().includes('blocked')) {
        res.status(400).json({ error: lastErrorMsg });
        return;
      }
    }
  }

  const isRateLimit = lastErrorMsg.toLowerCase().includes('rate limit') || lastErrorMsg.includes('429');
  const status = isRateLimit ? 429 : 502;
  console.error('[AI ERROR]', JSON.stringify({
    route: '/api/ai/chat',
    uid: authUid,
    status,
    message: lastErrorMsg,
  }));
  res.status(status).json({ error: lastErrorMsg });
}

// ============================================================
// ADMIN DASHBOARD AI API MANAGEMENT HANDLERS
// ============================================================
function buildDashboardPayload() {
  syncSettingsFromConfigs();
  const sanitized = [...runtimeStore.configs]
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || b.updatedAtMs - a.updatedAtMs)
    .map(sanitizeConfig);

  const totalRequests = sanitized.reduce((acc, c) => acc + c.usageCount, 0);
  const totalSuccess = sanitized.reduce((acc, c) => acc + c.successCount, 0);
  const totalErrors = sanitized.reduce((acc, c) => acc + c.errorCount, 0);
  const totalFallbacks = sanitized.reduce((acc, c) => acc + c.fallbackCount, 0);

  return {
    ok: true,
    configs: sanitized,
    settings: runtimeStore.settings,
    serverEnvGeminiAvailable: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    usageSummary: {
      totalRequests,
      totalSuccess,
      totalErrors,
      totalFallbacks,
      successRatePct: totalRequests > 0 ? Math.round((totalSuccess / totalRequests) * 100) : 100,
    },
  };
}

function handleAdminRouteError(res: Response, err: unknown): void {
  const msg = err instanceof Error ? err.message : 'Request failed.';
  if (msg.startsWith('FORBIDDEN:')) {
    res.status(403).json({ error: msg.replace('FORBIDDEN:', '').trim() });
    return;
  }
  if (
    msg.toLowerCase().includes('token') ||
    msg.toLowerCase().includes('authentication') ||
    msg.toLowerCase().includes('expired')
  ) {
    res.status(401).json({ error: msg });
    return;
  }
  res.status(400).json({ error: msg });
}

export async function handleAdminGetAiConfigs(req: Request, res: Response): Promise<void> {
  try {
    const admin = await verifyAdminAccess(req);
    await hydrateAndSyncAdminStore(admin);
    res.json(buildDashboardPayload());
  } catch (err) {
    handleAdminRouteError(res, err);
  }
}

export async function handleAdminCreateAiConfig(req: Request, res: Response): Promise<void> {
  try {
    const admin = await verifyAdminAccess(req);
    await hydrateAndSyncAdminStore(admin);

    const body = (req.body || {}) as {
      label?: string;
      provider?: AiProviderType;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
      useServerEnvKey?: boolean;
      enabled?: boolean;
      activateImmediately?: boolean;
      setAsFallback?: boolean;
    };

    const label = String(body.label || '').trim().slice(0, 80);
    if (!label) {
      res.status(400).json({ error: 'Configuration name is required.' });
      return;
    }

    const provider: AiProviderType =
      body.provider === 'openai' || body.provider === 'compatible' ? body.provider : 'gemini';
    const model = String(body.model || '').trim().slice(0, 120);
    if (!model) {
      res.status(400).json({ error: 'AI model name is required.' });
      return;
    }

    let safeBaseUrl: string | undefined;
    if (provider === 'compatible') {
      if (!body.baseUrl || !body.baseUrl.trim()) {
        res.status(400).json({ error: 'Base URL is required for compatible AI providers.' });
        return;
      }
      safeBaseUrl = await validateExternalAiBaseUrl(body.baseUrl);
    }

    const useServerEnvKey = provider === 'gemini' && Boolean(body.useServerEnvKey);
    const rawApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';

    if (!useServerEnvKey && !rawApiKey) {
      res.status(400).json({ error: 'Please provide an API key for this provider.' });
      return;
    }
    if (rawApiKey.length > 512) {
      res.status(400).json({ error: 'API key exceeds maximum allowed length.' });
      return;
    }

    const now = Date.now();
    const id = `ai_${now}_${crypto.randomBytes(3).toString('hex')}`;
    const activateNow = Boolean(body.activateImmediately) || runtimeStore.configs.length === 0;
    const setFallback = Boolean(body.setAsFallback) && !activateNow;

    if (activateNow) {
      for (const existing of runtimeStore.configs) {
        if (existing.isActive) {
          existing.isActive = false;
          existing.updatedAtMs = now;
          await fsCommitAiConfig(existing, false, admin.idToken).catch(() => {});
        }
      }
    }
    if (setFallback) {
      for (const existing of runtimeStore.configs) {
        if (existing.isFallback) {
          existing.isFallback = false;
          existing.updatedAtMs = now;
          await fsCommitAiConfig(existing, false, admin.idToken).catch(() => {});
        }
      }
    }

    const newConfig: StoredAiProviderConfig = {
      id,
      label,
      provider,
      model,
      baseUrl: safeBaseUrl,
      useServerEnvKey,
      keyHint: buildKeyHint(rawApiKey, useServerEnvKey),
      encryptedApiKey: useServerEnvKey ? '' : encryptSecret(rawApiKey),
      enabled: body.enabled !== false,
      isActive: activateNow,
      isFallback: setFallback,
      status: 'untested',
      usageCount: 0,
      successCount: 0,
      errorCount: 0,
      fallbackCount: 0,
      createdAtMs: now,
      updatedAtMs: now,
      updatedByUid: admin.uid,
      updatedByEmail: admin.email || undefined,
    };

    await fsCommitAiConfig(newConfig, true, admin.idToken);
    runtimeStore.configs.push(newConfig);
    syncSettingsFromConfigs();
    saveRuntimeStore();
    await fsCommitAiSettings(runtimeStore.settings, admin.idToken);

    res.json({
      ...buildDashboardPayload(),
      createdId: id,
    });
  } catch (err) {
    handleAdminRouteError(res, err);
  }
}

export async function handleAdminUpdateAiConfig(req: Request, res: Response): Promise<void> {
  try {
    const admin = await verifyAdminAccess(req);
    await hydrateAndSyncAdminStore(admin);

    const configId = String(req.params.id || '').trim();
    const target = runtimeStore.configs.find((c) => c.id === configId);
    if (!target) {
      res.status(404).json({ error: 'AI configuration not found.' });
      return;
    }

    const body = (req.body || {}) as {
      label?: string;
      provider?: AiProviderType;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
      useServerEnvKey?: boolean;
      enabled?: boolean;
      isFallback?: boolean;
    };

    const nextProvider: AiProviderType =
      body.provider === 'openai' || body.provider === 'compatible'
        ? body.provider
        : body.provider === 'gemini'
          ? 'gemini'
          : target.provider;

    const nextLabel =
      typeof body.label === 'string' && body.label.trim()
        ? body.label.trim().slice(0, 80)
        : target.label;

    const nextModel =
      typeof body.model === 'string' && body.model.trim()
        ? body.model.trim().slice(0, 120)
        : target.model;

    let nextBaseUrl = target.baseUrl;
    if (nextProvider === 'compatible') {
      const candidate = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : target.baseUrl || '';
      if (!candidate) {
        res.status(400).json({ error: 'Base URL is required for compatible AI providers.' });
        return;
      }
      nextBaseUrl = await validateExternalAiBaseUrl(candidate);
    } else {
      nextBaseUrl = undefined;
    }

    const nextUseEnv =
      nextProvider === 'gemini' && typeof body.useServerEnvKey === 'boolean'
        ? body.useServerEnvKey
        : nextProvider === 'gemini'
          ? target.useServerEnvKey
          : false;

    const incomingRawKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    if (incomingRawKey.length > 512) {
      res.status(400).json({ error: 'API key exceeds maximum allowed length.' });
      return;
    }

    if (nextUseEnv) {
      target.encryptedApiKey = '';
      target.keyHint = buildKeyHint('', true);
    } else if (incomingRawKey) {
      target.encryptedApiKey = encryptSecret(incomingRawKey);
      target.keyHint = buildKeyHint(incomingRawKey, false);
      target.status = 'untested';
      target.lastTestError = undefined;
    } else if (!target.encryptedApiKey) {
      res.status(400).json({ error: 'Please provide an API key for this provider.' });
      return;
    }

    const now = Date.now();
    if (typeof body.isFallback === 'boolean' && body.isFallback) {
      for (const existing of runtimeStore.configs) {
        if (existing.id !== configId && existing.isFallback) {
          existing.isFallback = false;
          existing.updatedAtMs = now;
          await fsCommitAiConfig(existing, false, admin.idToken).catch(() => {});
        }
      }
      target.isFallback = true;
    } else if (typeof body.isFallback === 'boolean') {
      target.isFallback = false;
    }

    target.label = nextLabel;
    target.provider = nextProvider;
    target.model = nextModel;
    target.baseUrl = nextBaseUrl;
    target.useServerEnvKey = nextUseEnv;
    if (typeof body.enabled === 'boolean') {
      target.enabled = body.enabled;
    }
    target.updatedAtMs = now;
    target.updatedByUid = admin.uid;
    target.updatedByEmail = admin.email || undefined;

    await fsCommitAiConfig(target, false, admin.idToken);
    syncSettingsFromConfigs();
    saveRuntimeStore();
    await fsCommitAiSettings(runtimeStore.settings, admin.idToken);

    res.json(buildDashboardPayload());
  } catch (err) {
    handleAdminRouteError(res, err);
  }
}

export async function handleAdminDeleteAiConfig(req: Request, res: Response): Promise<void> {
  try {
    const admin = await verifyAdminAccess(req);
    await hydrateAndSyncAdminStore(admin);

    const configId = String(req.params.id || '').trim();
    const idx = runtimeStore.configs.findIndex((c) => c.id === configId);
    if (idx < 0) {
      res.status(404).json({ error: 'AI configuration not found.' });
      return;
    }

    const wasActive = runtimeStore.configs[idx].isActive;
    await fsDeleteAiConfig(configId, admin.idToken);
    runtimeStore.configs.splice(idx, 1);

    if (wasActive && runtimeStore.configs.length > 0) {
      const next = runtimeStore.configs.find((c) => c.enabled) || runtimeStore.configs[0];
      next.isActive = true;
      next.isFallback = false;
      next.updatedAtMs = Date.now();
      next.updatedByUid = admin.uid;
      next.updatedByEmail = admin.email || undefined;
      await fsCommitAiConfig(next, false, admin.idToken).catch(() => {});
    }

    syncSettingsFromConfigs();
    saveRuntimeStore();
    await fsCommitAiSettings(runtimeStore.settings, admin.idToken);

    res.json(buildDashboardPayload());
  } catch (err) {
    handleAdminRouteError(res, err);
  }
}

export async function handleAdminActivateAiConfig(req: Request, res: Response): Promise<void> {
  try {
    const admin = await verifyAdminAccess(req);
    await hydrateAndSyncAdminStore(admin);

    const configId = String(req.params.id || '').trim();
    const target = runtimeStore.configs.find((c) => c.id === configId);
    if (!target) {
      res.status(404).json({ error: 'AI configuration not found.' });
      return;
    }

    const now = Date.now();
    for (const cfg of runtimeStore.configs) {
      const shouldBeActive = cfg.id === configId;
      const clearFallbackIfActive = shouldBeActive ? false : cfg.isFallback;
      if (cfg.isActive !== shouldBeActive || cfg.isFallback !== clearFallbackIfActive) {
        cfg.isActive = shouldBeActive;
        cfg.isFallback = clearFallbackIfActive;
        if (shouldBeActive) {
          cfg.enabled = true;
        }
        cfg.updatedAtMs = now;
        cfg.updatedByUid = admin.uid;
        cfg.updatedByEmail = admin.email || undefined;
        await fsCommitAiConfig(cfg, false, admin.idToken);
      }
    }

    syncSettingsFromConfigs();
    saveRuntimeStore();
    await fsCommitAiSettings(runtimeStore.settings, admin.idToken);

    res.json(buildDashboardPayload());
  } catch (err) {
    handleAdminRouteError(res, err);
  }
}

export async function handleAdminUpdateAiSettings(req: Request, res: Response): Promise<void> {
  try {
    const admin = await verifyAdminAccess(req);
    await hydrateAndSyncAdminStore(admin);

    const body = (req.body || {}) as {
      aiSupportEnabled?: boolean;
      autoFallbackEnabled?: boolean;
      fallbackConfigId?: string;
      defaultGeminiModel?: string;
    };

    const now = Date.now();
    if (typeof body.aiSupportEnabled === 'boolean') {
      runtimeStore.settings.aiSupportEnabled = body.aiSupportEnabled;
    }
    if (typeof body.autoFallbackEnabled === 'boolean') {
      runtimeStore.settings.autoFallbackEnabled = body.autoFallbackEnabled;
    }
    if (typeof body.defaultGeminiModel === 'string' && body.defaultGeminiModel.trim()) {
      runtimeStore.settings.defaultGeminiModel = body.defaultGeminiModel.trim().slice(0, 120);
    }
    if (typeof body.fallbackConfigId === 'string') {
      const fbId = body.fallbackConfigId.trim();
      for (const cfg of runtimeStore.configs) {
        const nextFb = fbId !== '' && cfg.id === fbId && !cfg.isActive;
        if (cfg.isFallback !== nextFb) {
          cfg.isFallback = nextFb;
          cfg.updatedAtMs = now;
          cfg.updatedByUid = admin.uid;
          cfg.updatedByEmail = admin.email || undefined;
          await fsCommitAiConfig(cfg, false, admin.idToken).catch(() => {});
        }
      }
    }

    syncSettingsFromConfigs();
    runtimeStore.settings.updatedAtMs = now;
    saveRuntimeStore();
    await fsCommitAiSettings(runtimeStore.settings, admin.idToken);

    res.json(buildDashboardPayload());
  } catch (err) {
    handleAdminRouteError(res, err);
  }
}

export async function handleAdminTestAiConnection(req: Request, res: Response): Promise<void> {
  try {
    const admin = await verifyAdminAccess(req);
    await hydrateAndSyncAdminStore(admin);

    const body = (req.body || {}) as {
      configId?: string;
      provider?: AiProviderType;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
      useServerEnvKey?: boolean;
    };

    const savedCfg = body.configId
      ? runtimeStore.configs.find((c) => c.id === body.configId)
      : undefined;

    if (body.configId && !savedCfg) {
      res.status(404).json({ error: 'AI configuration not found.' });
      return;
    }

    const provider: AiProviderType =
      body.provider === 'openai' || body.provider === 'compatible'
        ? body.provider
        : body.provider === 'gemini'
          ? 'gemini'
          : savedCfg?.provider || 'gemini';

    const model =
      (typeof body.model === 'string' && body.model.trim()) ||
      savedCfg?.model ||
      runtimeStore.settings.defaultGeminiModel ||
      DEFAULT_GEMINI_MODEL;

    const baseUrl =
      provider === 'compatible'
        ? (typeof body.baseUrl === 'string' && body.baseUrl.trim()) || savedCfg?.baseUrl || ''
        : undefined;

    const useServerEnv =
      provider === 'gemini' &&
      (typeof body.useServerEnvKey === 'boolean'
        ? body.useServerEnvKey
        : Boolean(savedCfg?.useServerEnvKey));

    const suppliedKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const effectiveKey = useServerEnv
      ? (process.env.GEMINI_API_KEY || '').trim()
      : suppliedKey || (savedCfg ? decryptSecret(savedCfg.encryptedApiKey) : '');

    if (!effectiveKey) {
      const missingMsg = useServerEnv
        ? 'Server AI key secret is not set in environment.'
        : 'Please enter a valid API key to test.';
      if (savedCfg) {
        savedCfg.status = 'error';
        savedCfg.lastTestedAtMs = Date.now();
        savedCfg.lastTestError = missingMsg;
        savedCfg.updatedAtMs = Date.now();
        await fsCommitAiConfig(savedCfg, false, admin.idToken).catch(() => {});
        syncSettingsFromConfigs();
        saveRuntimeStore();
        await fsCommitAiSettings(runtimeStore.settings, admin.idToken).catch(() => {});
      }
      res.status(400).json({ ok: false, status: 'error', error: missingMsg });
      return;
    }

    try {
      const probe = await executeCompletionWithConfig({
        provider,
        model,
        apiKey: effectiveKey,
        baseUrl,
        systemInstruction: 'Respond concisely with the word OK.',
        promptText: 'Reply with OK.',
        history: [],
        maxTokens: 64,
        timeoutMs: isServerlessRuntime() ? 7_500 : 15_000,
      });

      const now = Date.now();
      if (savedCfg) {
        savedCfg.status = 'connected';
        savedCfg.lastTestedAtMs = now;
        savedCfg.lastTestError = undefined;
        savedCfg.lastLatencyMs = probe.latencyMs;
        savedCfg.updatedAtMs = now;
        savedCfg.updatedByUid = admin.uid;
        savedCfg.updatedByEmail = admin.email || undefined;
        await fsCommitAiConfig(savedCfg, false, admin.idToken).catch(() => {});
        syncSettingsFromConfigs();
        saveRuntimeStore();
        await fsCommitAiSettings(runtimeStore.settings, admin.idToken).catch(() => {});
      }

      res.json({
        ...buildDashboardPayload(),
        ok: true,
        status: 'connected',
        provider,
        model,
        latencyMs: probe.latencyMs,
        message: `Connected cleanly to ${provider.toUpperCase()} (${model}) in ${probe.latencyMs}ms.`,
      });
    } catch (testErr) {
      const rawMsg = testErr instanceof Error ? testErr.message : 'Connection test failed.';
      const cleanErr = formatProviderError(rawMsg, provider);
      const now = Date.now();

      if (savedCfg) {
        savedCfg.status = 'error';
        savedCfg.lastTestedAtMs = now;
        savedCfg.lastTestError = cleanErr.slice(0, 380);
        savedCfg.updatedAtMs = now;
        savedCfg.updatedByUid = admin.uid;
        savedCfg.updatedByEmail = admin.email || undefined;
        await fsCommitAiConfig(savedCfg, false, admin.idToken).catch(() => {});
        syncSettingsFromConfigs();
        saveRuntimeStore();
        await fsCommitAiSettings(runtimeStore.settings, admin.idToken).catch(() => {});
      }

      res.status(400).json({
        ...(savedCfg ? buildDashboardPayload() : {}),
        ok: false,
        status: 'error',
        provider,
        model,
        error: cleanErr,
      });
    }
  } catch (err) {
    handleAdminRouteError(res, err);
  }
}

// ============================================================
// NEXUS AI SUPPORT & ADMIN COPILOT HANDLERS
// ============================================================

export const ONLINE_GRACE_WINDOW_MS = 6 * 60_000;

export async function fsRunPublishedKbQuery(idToken: string): Promise<Array<Record<string, unknown>>> {
  const base = getFirestoreDocsBaseUrl();
  if (!base) return [];
  const res = await fetch(`${base}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'app_knowledge_base' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'published' },
            op: 'EQUAL',
            value: { booleanValue: true },
          },
        },
        limit: 60,
      },
    }),
  });
  if (!res.ok) {
    return [];
  }
  const rows = (await res.json()) as Array<{ document?: FsRawDoc }>;
  if (!Array.isArray(rows)) return [];
  return rows
    .map((r) => fsDocToPlain(r.document || null))
    .filter((d): d is Record<string, unknown> => Boolean(d));
}

export function buildKnowledgeContextBlock(params: {
  articles: Array<Record<string, unknown>>;
  appInfo: Record<string, unknown> | null;
  branding: Record<string, unknown> | null;
}): string {
  const appName =
    (typeof params.branding?.appName === 'string' && params.branding.appName.trim()) ||
    (typeof params.appInfo?.appName === 'string' && params.appInfo.appName.trim()) ||
    'NEXUS CHAT PRO';
  const appVersion =
    (typeof params.appInfo?.appVersion === 'string' && params.appInfo.appVersion.trim()) || '2.27.0';
  const latestUpdates =
    typeof params.appInfo?.latestUpdatesSummary === 'string'
      ? params.appInfo.latestUpdatesSummary.trim()
      : '';
  const contactEmail =
    typeof params.appInfo?.contactSupportEmail === 'string'
      ? params.appInfo.contactSupportEmail.trim()
      : '';

  const lines: string[] = [
    `LIVE APP METADATA: App Name="${appName}", Version="${appVersion}"${
      latestUpdates ? `, Latest Updates="${latestUpdates.slice(0, 280)}"` : ''
    }${contactEmail ? `, Support Email="${contactEmail}"` : ''}.`,
  ];

  if (params.articles.length > 0) {
    lines.push('PUBLISHED KNOWLEDGE BASE ARTICLES:');
    for (const art of params.articles.slice(0, 40)) {
      const cat = typeof art.category === 'string' ? art.category : 'help_articles';
      const title = typeof art.title === 'string' ? art.title.trim() : '';
      const summary = typeof art.summary === 'string' ? art.summary.trim() : '';
      const content = typeof art.content === 'string' ? art.content.trim().slice(0, 900) : '';
      if (!title || !content) continue;
      lines.push(`- [${cat}] ${title}${summary ? ` (${summary})` : ''}: ${content}`);
    }
  } else {
    lines.push(
      'CORE APP CAPABILITIES: Real-time 1:1 & group chats with WhatsApp-style emoji scaling, reply/forward/delete/reactions, voice/video calls, Stories shown in Chats list, Discover (Videos & Spotify Music), NEXUS AI PRO assistant (deletable from chat list), Privacy & Security controls (Passkeys, 2FA, Blocked users, Read receipts), Push Notifications & PWA offline support, Dynamic About App & Multi-App Updates in Settings.'
    );
  }
  return lines.join('\n');
}

interface ParsedEscalationBlock {
  subject: string;
  reason: string;
  summary: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
}

export interface SupportConversationMemoryRecord {
  uid: string;
  userName: string;
  summaryFacts: string[];
  lastTopic: string;
  preferredLanguage: string;
  platform: string;
  appVersion: string;
  turnCount: number;
  updatedAtMs: number;
}

const SUPPORT_MEMORY_FILE = getServerDataFilePath('.support-memory.json', __dirname);
const SUPPORT_MEMORY_LIMIT = 2000;
let supportMemoryLoaded = false;
const supportMemoryMap = new Map<string, SupportConversationMemoryRecord>();

function loadSupportMemoryStore(): void {
  if (supportMemoryLoaded) return;
  supportMemoryLoaded = true;
  try {
    if (fs.existsSync(SUPPORT_MEMORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUPPORT_MEMORY_FILE, 'utf8')) as {
        records?: SupportConversationMemoryRecord[];
      };
      if (Array.isArray(parsed.records)) {
        for (const r of parsed.records) {
          if (r && typeof r.uid === 'string' && r.uid) {
            supportMemoryMap.set(r.uid, {
              uid: r.uid,
              userName: typeof r.userName === 'string' ? r.userName : '',
              summaryFacts: Array.isArray(r.summaryFacts)
                ? r.summaryFacts.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 12)
                : [],
              lastTopic: typeof r.lastTopic === 'string' ? r.lastTopic : '',
              preferredLanguage: typeof r.preferredLanguage === 'string' ? r.preferredLanguage : '',
              platform: typeof r.platform === 'string' ? r.platform : '',
              appVersion: typeof r.appVersion === 'string' ? r.appVersion : '',
              turnCount: typeof r.turnCount === 'number' ? r.turnCount : 0,
              updatedAtMs: typeof r.updatedAtMs === 'number' ? r.updatedAtMs : 0,
            });
          }
        }
      }
    }
  } catch {
    // Ignore corrupt memory store and start fresh
  }
}

function persistSupportMemoryStore(): void {
  try {
    if (supportMemoryMap.size > SUPPORT_MEMORY_LIMIT) {
      const sorted = Array.from(supportMemoryMap.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      supportMemoryMap.clear();
      for (const item of sorted.slice(0, SUPPORT_MEMORY_LIMIT)) {
        supportMemoryMap.set(item.uid, item);
      }
    }
    fs.writeFileSync(
      SUPPORT_MEMORY_FILE,
      JSON.stringify({ records: Array.from(supportMemoryMap.values()) }),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    // Non-fatal
  }
}

export function getSupportMemoryForUser(uid: string): SupportConversationMemoryRecord | null {
  loadSupportMemoryStore();
  return supportMemoryMap.get(uid) || null;
}

export function updateSupportMemoryForUser(params: {
  uid: string;
  userName?: string;
  platform?: string;
  appVersion?: string;
  newFacts?: string[];
  lastTopic?: string;
  preferredLanguage?: string;
  turnIncrement?: number;
}): SupportConversationMemoryRecord {
  loadSupportMemoryStore();
  const prev = supportMemoryMap.get(params.uid);
  const mergedFacts = [...(prev?.summaryFacts || [])];
  for (const raw of params.newFacts || []) {
    const clean = String(raw || '').trim().slice(0, 160);
    if (!clean) continue;
    const exists = mergedFacts.some((f) => f.toLowerCase() === clean.toLowerCase());
    if (!exists) mergedFacts.push(clean);
  }
  const next: SupportConversationMemoryRecord = {
    uid: params.uid,
    userName: (params.userName || prev?.userName || '').trim().slice(0, 80),
    summaryFacts: mergedFacts.slice(-10),
    lastTopic: (params.lastTopic || prev?.lastTopic || '').trim().slice(0, 140),
    preferredLanguage: (params.preferredLanguage || prev?.preferredLanguage || '').trim().slice(0, 32),
    platform: (params.platform || prev?.platform || '').trim().slice(0, 64),
    appVersion: (params.appVersion || prev?.appVersion || '').trim().slice(0, 32),
    turnCount: (prev?.turnCount || 0) + (params.turnIncrement ?? 1),
    updatedAtMs: Date.now(),
  };
  supportMemoryMap.set(params.uid, next);
  persistSupportMemoryStore();
  return next;
}

export function extractSupportMetadata(rawReply: string): {
  cleanReply: string;
  needsEscalation: boolean;
  escalationData: ParsedEscalationBlock | null;
  memoryFacts: string[];
  followUpSuggestions: string[];
} {
  let working = rawReply;
  let memoryFacts: string[] = [];
  let followUpSuggestions: string[] = [];

  const memRegex = /\[MEMORY_FACTS\]([\s\S]*?)\[\/MEMORY_FACTS\]/i;
  const memMatch = working.match(memRegex);
  if (memMatch) {
    working = working.replace(memRegex, '').trim();
    try {
      const parsedMem = JSON.parse(memMatch[1].trim()) as unknown;
      if (Array.isArray(parsedMem)) {
        memoryFacts = parsedMem
          .map((item) => String(item || '').trim().slice(0, 140))
          .filter(Boolean)
          .slice(0, 5);
      }
    } catch {
      // Ignore malformed optional memory footer
    }
  }

  const followRegex = /\[FOLLOWUPS\]([\s\S]*?)\[\/FOLLOWUPS\]/i;
  const followMatch = working.match(followRegex);
  if (followMatch) {
    working = working.replace(followRegex, '').trim();
    try {
      const parsedFollow = JSON.parse(followMatch[1].trim()) as unknown;
      if (Array.isArray(parsedFollow)) {
        followUpSuggestions = parsedFollow
          .map((item) => String(item || '').trim().slice(0, 90))
          .filter(Boolean)
          .slice(0, 3);
      }
    } catch {
      // Ignore malformed optional follow-up footer
    }
  }

  const escRegex = /\[ESCALATE_JSON\]([\s\S]*?)\[\/ESCALATE_JSON\]/i;
  const escMatch = working.match(escRegex);
  if (!escMatch) {
    return {
      cleanReply: working.trim(),
      needsEscalation: false,
      escalationData: null,
      memoryFacts,
      followUpSuggestions,
    };
  }

  const cleanReply = working.replace(escRegex, '').trim();
  try {
    const parsed = JSON.parse(escMatch[1].trim()) as Record<string, unknown>;
    const rawPri = String(parsed.priority || 'normal').toLowerCase();
    const priority: 'low' | 'normal' | 'high' | 'urgent' =
      rawPri === 'low' || rawPri === 'high' || rawPri === 'urgent' ? rawPri : 'normal';
    const subject = String(parsed.subject || 'User Support Request').trim().slice(0, 140);
    const reason = String(parsed.reason || 'Complex issue requiring human admin review')
      .trim()
      .slice(0, 380);
    const summary = String(parsed.summary || reason).trim().slice(0, 1100);
    return {
      cleanReply:
        cleanReply ||
        'I have logged a support request with our Super Admin team so they can review your case as soon as they are online.',
      needsEscalation: true,
      escalationData: { subject, reason, summary, priority },
      memoryFacts,
      followUpSuggestions,
    };
  } catch {
    return {
      cleanReply: cleanReply || working.trim(),
      needsEscalation: false,
      escalationData: null,
      memoryFacts,
      followUpSuggestions,
    };
  }
}

export async function handleGetSupportMemory(req: Request, res: Response): Promise<void> {
  try {
    const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    const rec = getSupportMemoryForUser(authUser.uid);
    res.json({
      ok: true,
      memory: rec || {
        uid: authUser.uid,
        userName: '',
        summaryFacts: [],
        lastTopic: '',
        preferredLanguage: '',
        platform: '',
        appVersion: '',
        turnCount: 0,
        updatedAtMs: 0,
      },
    });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
  }
}

export async function handleClearSupportMemory(req: Request, res: Response): Promise<void> {
  try {
    const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    loadSupportMemoryStore();
    supportMemoryMap.delete(authUser.uid);
    persistSupportMemoryStore();
    res.json({ ok: true });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
  }
}

export async function handleSupportAiChat(req: Request, res: Response): Promise<void> {
  let authUser: { uid: string; email?: string; name?: string; emailVerified?: boolean };
  let idToken = '';
  try {
    authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Authentication required to use AI Support.',
    });
    return;
  }

  loadRuntimeStore();
  syncSettingsFromConfigs(false);
  const aiProviderSettings = runtimeStore.settings;

  const body = (req.body || {}) as IncomingAiChatBody & {
    forceAi?: boolean;
    activeContext?: {
      appVersion?: string;
      platform?: string;
      userHandle?: string;
      openTickets?: Array<{ id?: string; subject?: string; status?: string }>;
    };
  };
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const imagePartParsed =
    typeof body.imageDataUrl === 'string' && body.imageDataUrl.trim()
      ? parseDataUrlImage(body.imageDataUrl)
      : null;

  if (!rawMessage && !imagePartParsed) {
    res.status(400).json({ error: 'Please enter a support question or attach a screenshot.' });
    return;
  }
  if (rawMessage.length > 6000) {
    res.status(400).json({ error: 'Support message must be under 6,000 characters.' });
    return;
  }

  const [suppCfgDoc, adminVisDoc, convDoc, appInfoDoc, brandingDoc, kbArticles, aiSettingsDoc] =
    await Promise.all([
      fsGetDoc('app_config/ai_support_config', idToken).catch(() => null),
      fsGetDoc('app_config/admin_visibility', idToken).catch(() => null),
      fsGetDoc(`support_conversations/${authUser.uid}`, idToken).catch(() => null),
      fsGetDoc('app_config/app_info', idToken).catch(() => null),
      fsGetDoc('app_config/branding', idToken).catch(() => null),
      fsRunPublishedKbQuery(idToken).catch(() => []),
      runtimeStore.configs.length === 0
        ? fsGetDoc('app_config/ai_settings', idToken).catch(() => null)
        : Promise.resolve(null),
    ]);

  const effectiveAiSettings: AiSupportSettingsRecord = aiSettingsDoc
    ? {
        ...aiProviderSettings,
        defaultGeminiModel:
          typeof aiSettingsDoc.defaultGeminiModel === 'string' && aiSettingsDoc.defaultGeminiModel.trim()
            ? aiSettingsDoc.defaultGeminiModel.trim()
            : aiProviderSettings.defaultGeminiModel,
        autoFallbackEnabled:
          typeof aiSettingsDoc.autoFallbackEnabled === 'boolean'
            ? aiSettingsDoc.autoFallbackEnabled
            : aiProviderSettings.autoFallbackEnabled,
        aiSupportEnabled:
          typeof aiSettingsDoc.aiSupportEnabled === 'boolean'
            ? aiSettingsDoc.aiSupportEnabled
            : aiProviderSettings.aiSupportEnabled,
      }
    : aiProviderSettings;

  const superAdminUid =
    typeof adminVisDoc?.superAdminUid === 'string' ? adminVisDoc.superAdminUid.trim() : '';
  let adminOnline = false;
  if (superAdminUid) {
    const presDoc = await fsGetDoc(`presence/${superAdminUid}`, idToken).catch(() => null);
    if (presDoc && presDoc.online === true) {
      const lastActive = typeof presDoc.lastActiveAtMs === 'number' ? presDoc.lastActiveAtMs : 0;
      if (Date.now() - lastActive < ONLINE_GRACE_WINDOW_MS) {
        adminOnline = true;
      }
    }
  }

  const aiSupportEnabled =
    suppCfgDoc?.aiSupportEnabled !== undefined
      ? Boolean(suppCfgDoc.aiSupportEnabled)
      : effectiveAiSettings.aiSupportEnabled;
  const autoReplyEnabled =
    suppCfgDoc?.autoReplyEnabled !== undefined ? Boolean(suppCfgDoc.autoReplyEnabled) : true;
  const escalationEnabled =
    suppCfgDoc?.escalationEnabled !== undefined ? Boolean(suppCfgDoc.escalationEnabled) : true;
  const assistantName =
    typeof suppCfgDoc?.assistantName === 'string' && suppCfgDoc.assistantName.trim()
      ? suppCfgDoc.assistantName.trim().slice(0, 60)
      : 'NEXUS AI SUPPORT';
  const assistantBadge =
    typeof suppCfgDoc?.assistantBadge === 'string' && suppCfgDoc.assistantBadge.trim()
      ? suppCfgDoc.assistantBadge.trim().slice(0, 60)
      : 'Verified AI Assistant';

  if (!aiSupportEnabled) {
    res.status(503).json({
      error: 'AI Support Assistant is currently disabled by the Administrator.',
      aiDisabled: true,
      adminOnline,
    });
    return;
  }

  if (convDoc && convDoc.handlerMode === 'human_admin') {
    res.json({
      ok: true,
      skippedForHumanAdmin: true,
      adminOnline,
      assistantName,
      assistantBadge,
    });
    return;
  }

  if (!autoReplyEnabled && !body.forceAi) {
    res.json({
      ok: true,
      autoReplyDisabled: true,
      adminOnline,
      assistantName,
      assistantBadge,
    });
    return;
  }

  const attempts = buildAiAttemptChain(effectiveAiSettings);
  const envGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (attempts.length === 0 && envGeminiKey) {
    attempts.push({
      configRef: null,
      id: 'default_gemini_ai',
      label: 'Primary AI Engine',
      provider: 'gemini',
      model: effectiveAiSettings.defaultGeminiModel || DEFAULT_GEMINI_MODEL,
      apiKey: envGeminiKey,
      isFallbackAttempt: false,
    });
  }
  if (attempts.length === 0) {
    res.status(503).json({
      error: 'AI Support model is temporarily unavailable. You can still send a human support request.',
      adminOnline,
    });
    return;
  }

  const kbContext = buildKnowledgeContextBlock({
    articles: kbArticles,
    appInfo: appInfoDoc,
    branding: brandingDoc,
  });

  const cleanUserName =
    (typeof body.userName === 'string' && body.userName.trim()) ||
    authUser.name ||
    'App User';

  const aiPersonality =
    suppCfgDoc?.aiPersonality === 'funny' || suppCfgDoc?.aiPersonality === 'friendly'
      ? suppCfgDoc.aiPersonality
      : 'professional';
  const personalityInstruction =
    aiPersonality === 'funny'
      ? '\nTONE: Be genuinely helpful AND hilariously funny, witty, and playful! Sprinkle clever jokes or comic relief while giving accurate NEXUS CHAT PRO answers.'
      : aiPersonality === 'friendly'
        ? '\nTONE: Be extra warm, upbeat, encouraging, and approachable.'
        : '';

  const existingMemory = getSupportMemoryForUser(authUser.uid);
  const activePlatform =
    typeof body.activeContext?.platform === 'string'
      ? body.activeContext.platform.trim().slice(0, 64)
      : existingMemory?.platform || '';
  const activeVersion =
    typeof body.activeContext?.appVersion === 'string'
      ? body.activeContext.appVersion.trim().slice(0, 32)
      : existingMemory?.appVersion || '';
  const openTickets = Array.isArray(body.activeContext?.openTickets)
    ? body.activeContext!.openTickets
        .filter((t) => t && (t.id || t.subject))
        .slice(0, 5)
        .map((t) => `#${String(t.id || '').slice(-6)} (${String(t.status || 'open')}: ${String(t.subject || '').slice(0, 80)})`)
    : [];

  const memoryContextLines: string[] = [
    'PERSISTENT CONVERSATION MEMORY & SESSION CONTEXT:',
    `- Remembered Conversation Turns: ${existingMemory?.turnCount || 0} previous exchanges.`,
    ...(activePlatform ? [`- User Device / Platform: ${activePlatform}`] : []),
    ...(activeVersion ? [`- App Version: ${activeVersion}`] : []),
    ...(openTickets.length > 0 ? [`- Active Support Tickets: ${openTickets.join('; ')}`] : []),
    ...(existingMemory?.lastTopic ? [`- Previous Topic Discussed: ${existingMemory.lastTopic}`] : []),
    ...(existingMemory && existingMemory.summaryFacts.length > 0
      ? [`- Remembered User & Troubleshooting Facts:\n  * ${existingMemory.summaryFacts.join('\n  * ')}`]
      : ['- No prior remembered facts yet — capture helpful context from this conversation.']),
  ];

  const systemInstruction = `You are ${assistantName} (${assistantBadge}), the official context-aware intelligent customer & technical support assistant for NEXUS CHAT PRO.

CURRENT STATUS:
- Human Super Admin Online Status: ${adminOnline ? 'ONLINE' : 'OFFLINE (you are providing primary smart offline support)'}.
- Requester Name: ${cleanUserName.slice(0, 60)}.${personalityInstruction}

${memoryContextLines.join('\n')}

MEMORY & CONTINUITY GUIDELINES:
- Remember and actively use everything the user shared earlier in this conversation history and in PERSISTENT CONVERSATION MEMORY above.
- Never ask the user to repeat details (device, feature name, error message, or steps already tried) that appear in conversation history or remembered facts. Reference prior steps naturally (e.g. "Since you already checked...").
- If the user refers to "it", "that", "the error", or asks a follow-up, resolve it accurately against the conversation context.

STRICT SECURITY & PRIVACY RULES:
1. Only answer using the authorized Knowledge Base, conversation context, and official app documentation below.
2. NEVER fabricate private user data, credentials, tokens, or claim access to other users' private chats.
3. Match the user's language naturally (English, Bengali / বাংলা, or Banglish). Keep answers warm, clear, structured, and easy to follow inside mobile chat.
4. When troubleshooting, ask clear step-by-step checks or explain exact Settings/Navigation paths.
5. VERIFIED UPDATE & SUPPORT CENTER GUIDANCE:
   - App Updates / APK / Telegram: Direct users to Settings → Update Center (or About App → Update Center). Explain that Android browser/PWA installs cannot silently install APK files without Android Package Installer confirmation. If a direct APK isn't ready, users can check the official Telegram Update Channel button inside Update Center or install/refresh the PWA.
   - Support Center Modules: Users have AI Support, Live Human Support, Create Ticket, My Tickets (statuses: Open, Pending, In Progress, Waiting for User, Resolved, Closed), Report a Bug (with auto-attached diagnostics), Help Center, 12-category FAQ, live Service Status, Feedback & 1–5★ Ratings, and Official Social Support Links.
   - Never ask for passwords, OTPs, private keys, or API secrets. Never invent features that don't exist.
${
  escalationEnabled
    ? `6. ESCALATION RULE: If the user explicitly asks to speak with a human/Super Admin, OR reports a complex unresolved bug, account suspension/ban dispute, security breach, billing/data-loss issue, or something requiring human Admin intervention, answer helpfully AND append EXACTLY ONE single-line block at the end of your response:
[ESCALATE_JSON]{"subject":"Short ticket title","reason":"Why human admin review is needed","summary":"Concise summary of the user's issue and what was checked","priority":"normal"}[/ESCALATE_JSON]
Priority must be one of: low, normal, high, urgent. Do NOT output [ESCALATE_JSON] for ordinary feature questions you can fully answer.`
    : ''
}
7. MEMORY & FOLLOW-UPS METADATA (REQUIRED ON EVERY RESPONSE, HIDDEN FROM USER):
At the very end after your helpful answer (and after [ESCALATE_JSON] if used), append:
[MEMORY_FACTS]["up to 2 concise new facts worth remembering from this turn (e.g. issue, device, steps tried)"][/MEMORY_FACTS]
[FOLLOWUPS]["short contextual follow-up 1","short contextual follow-up 2"][/FOLLOWUPS]

${kbContext}`;

  const supportHistoryLimits = { turnLimit: 24, maxChars: 1200, maxTotalChars: 14000 };
  const historyItems = Array.isArray(body.history) ? body.history.slice(-24) : [];
  let lastErrorMsg = 'Unable to reach AI Support right now.';
  const deadlineMs = Date.now() + getAiExecutionBudgetMs();

  for (let i = 0; i < attempts.length; i += 1) {
    if (i > 0 && Date.now() >= deadlineMs - 400) break;
    const target = attempts[i];
    const hasNextAttempt = i < attempts.length - 1;
    try {
      if (target.configRef) {
        target.configRef.usageCount += 1;
        target.configRef.lastUsedAtMs = Date.now();
      }
      let result: { reply: string; latencyMs: number } | undefined;
      let lastTransientErr: unknown = null;
      const maxSameModelRetries = hasNextAttempt ? 1 : 2;
      for (let retryIdx = 0; retryIdx < maxSameModelRetries; retryIdx += 1) {
        try {
          result = await executeCompletionWithConfig({
            provider: target.provider,
            model: target.model,
            apiKey: target.apiKey,
            baseUrl: target.baseUrl,
            systemInstruction,
            promptText: rawMessage,
            history: historyItems,
            imagePart: imagePartParsed,
            maxTokens: 1200,
            timeoutMs: getPerAttemptTimeoutMs(deadlineMs, 22_000),
            historyLimits: supportHistoryLimits,
          });
          break;
        } catch (attemptErr) {
          lastTransientErr = attemptErr;
          const rawMsg = attemptErr instanceof Error ? attemptErr.message : '';
          if (
            retryIdx < maxSameModelRetries - 1 &&
            Date.now() < deadlineMs - 2500 &&
            isTransientAiError(rawMsg)
          ) {
            await sleepAbortable(jitteredRetryDelayMs(retryIdx));
            continue;
          }
          throw attemptErr;
        }
      }
      if (!result) {
        throw lastTransientErr instanceof Error
          ? lastTransientErr
          : new Error('Unable to generate AI support response.');
      }

      if (target.configRef) {
        target.configRef.successCount += 1;
        target.configRef.status = 'connected';
        target.configRef.lastLatencyMs = result.latencyMs;
        if (target.isFallbackAttempt) target.configRef.fallbackCount += 1;
      }
      runtimeStore.settings.connectionStatus = 'connected';
      scheduleRuntimeStoreSave();

      const parsed = extractSupportMetadata(result.reply);
      const inferredTopic = rawMessage.slice(0, 120);
      const updatedMem = updateSupportMemoryForUser({
        uid: authUser.uid,
        userName: cleanUserName,
        platform: activePlatform,
        appVersion: activeVersion,
        newFacts: parsed.memoryFacts,
        lastTopic: inferredTopic,
        turnIncrement: 1,
      });

      res.json({
        ok: true,
        reply: parsed.cleanReply,
        needsEscalation: parsed.needsEscalation,
        escalationData: parsed.escalationData,
        memoryFacts: updatedMem.summaryFacts,
        lastTopic: updatedMem.lastTopic,
        rememberedTurns: updatedMem.turnCount,
        followUpSuggestions: parsed.followUpSuggestions,
        assistantName,
        assistantBadge,
        adminOnline,
        model: target.model,
        provider: target.provider,
        createdAtMs: Date.now(),
      });
      return;
    } catch (err) {
      const rawErr = err instanceof Error ? err.message : 'Unable to generate AI support response.';
      lastErrorMsg = formatProviderError(rawErr, target.provider);
      if (target.configRef) {
        target.configRef.errorCount += 1;
      }
      if (i === attempts.length - 1) {
        runtimeStore.settings.connectionStatus = 'error';
      }
      scheduleRuntimeStoreSave();
      if (rawErr.toLowerCase().includes('safety') || rawErr.toLowerCase().includes('blocked')) {
        res.status(400).json({ error: lastErrorMsg });
        return;
      }
    }
  }

  const isRateLimit = lastErrorMsg.toLowerCase().includes('rate limit') || lastErrorMsg.includes('429');
  res.status(isRateLimit ? 429 : 502).json({ error: lastErrorMsg, adminOnline });
}

export type ValidatedAdminAiAction =
  | {
      type: 'set_background_animation';
      summary: string;
      effect: 'none' | 'gradient-wave' | 'particles' | 'floating-orbs' | 'stars';
      speed: number;
      opacity: number;
      intensity: number;
    }
  | {
      type: 'set_welcome_voice';
      summary: string;
      enabled: boolean;
      mode?: 'tts' | 'url';
      text?: string;
    }
  | {
      type: 'set_goodbye_voice';
      summary: string;
      enabled: boolean;
      mode?: 'tts' | 'url';
      text?: string;
    }
  | {
      type: 'set_app_animation';
      summary: string;
      masterEnabled?: boolean;
      lightweightMode?: boolean;
      preset?: 'smooth' | 'bouncy-funny' | 'cyber-fast' | 'minimal';
    }
  | {
      type: 'set_splash_style';
      summary: string;
      enabled?: boolean;
      title?: string;
      subtitle?: string;
      animationStyle?: string;
    }
  | {
      type: 'set_maintenance';
      summary: string;
      enabled: boolean;
      message?: string;
    }
  | {
      type: 'create_announcement';
      summary: string;
      title: string;
      message: string;
      level: 'info' | 'warning' | 'success';
    }
  | {
      type: 'set_free_chat';
      summary: string;
      freeChatEnabled?: boolean;
      offlineNearbyEnabled?: boolean;
      forceDataSaverDefault?: boolean;
    }
  | {
      type: 'set_ai_personality';
      summary: string;
      personality: 'professional' | 'friendly' | 'funny';
    };

function safeParseActionJson(rawInner: string): unknown | null {
  const cleaned = rawInner
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .replace(/,\s*([}\]])/g, '$1')
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    if (startObj !== -1 && endObj > startObj) {
      try {
        return JSON.parse(cleaned.slice(startObj, endObj + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function extractAdminActionsPayload(
  rawReply: string,
  adminPrompt?: string
): {
  cleanReply: string;
  actions: ValidatedAdminAiAction[];
} {
  const regex = /\[ADMIN_ACTION_JSON\]([\s\S]*?)\[\/ADMIN_ACTION_JSON\]/gi;
  const actions: ValidatedAdminAiAction[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawReply)) !== null) {
    try {
      const parsed = safeParseActionJson(match[1]) as { actions?: unknown[] } | Record<string, unknown> | null;
      if (!parsed || typeof parsed !== 'object') continue;
      const list = Array.isArray((parsed as { actions?: unknown[] }).actions)
        ? (parsed as { actions: unknown[] }).actions
        : [parsed];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const a = item as Record<string, unknown>;
        const type = String(a.type || '').trim();
        if (type === 'set_background_animation') {
          const rawEffect = String(a.effect || 'particles');
          const effect =
            rawEffect === 'none' ||
            rawEffect === 'gradient-wave' ||
            rawEffect === 'particles' ||
            rawEffect === 'floating-orbs' ||
            rawEffect === 'stars'
              ? rawEffect
              : 'particles';
          const speed = Math.max(0.2, Math.min(3, Number(a.speed) || 1));
          const opacity = Math.max(0.05, Math.min(1, Number(a.opacity) || 0.4));
          const intensity = Math.max(10, Math.min(100, Math.round(Number(a.intensity) || 60)));
          actions.push({
            type,
            effect,
            speed,
            opacity,
            intensity,
            summary: `Background: ${effect} (${speed}x speed, ${Math.round(opacity * 100)}% opacity)`,
          });
        } else if (type === 'set_welcome_voice') {
          const enabled = a.enabled !== false;
          const mode = a.mode === 'url' ? 'url' : 'tts';
          const text = typeof a.text === 'string' ? a.text.trim().slice(0, 320) : undefined;
          actions.push({
            type,
            enabled,
            mode,
            text,
            summary: enabled
              ? `Welcome Voice ON${text ? `: "${text.slice(0, 60)}"` : ''}`
              : 'Welcome Voice OFF',
          });
        } else if (type === 'set_goodbye_voice') {
          const enabled = a.enabled !== false;
          const mode = a.mode === 'url' ? 'url' : 'tts';
          const text = typeof a.text === 'string' ? a.text.trim().slice(0, 320) : undefined;
          actions.push({
            type,
            enabled,
            mode,
            text,
            summary: enabled
              ? `Goodbye Voice ON${text ? `: "${text.slice(0, 60)}"` : ''}`
              : 'Goodbye Voice OFF',
          });
        } else if (type === 'set_app_animation') {
          const rawPreset = String(a.preset || 'bouncy-funny');
          const preset: 'smooth' | 'bouncy-funny' | 'cyber-fast' | 'minimal' =
            rawPreset === 'smooth' ||
            rawPreset === 'cyber-fast' ||
            rawPreset === 'minimal' ||
            rawPreset === 'bouncy-funny'
              ? rawPreset
              : 'bouncy-funny';
          actions.push({
            type,
            masterEnabled: typeof a.masterEnabled === 'boolean' ? a.masterEnabled : true,
            lightweightMode: typeof a.lightweightMode === 'boolean' ? a.lightweightMode : undefined,
            preset,
            summary: `Global App Animations -> ${preset.toUpperCase()}`,
          });
        } else if (type === 'set_splash_style') {
          actions.push({
            type,
            enabled: typeof a.enabled === 'boolean' ? a.enabled : undefined,
            title: typeof a.title === 'string' ? a.title.trim().slice(0, 80) : undefined,
            subtitle: typeof a.subtitle === 'string' ? a.subtitle.trim().slice(0, 120) : undefined,
            animationStyle:
              typeof a.animationStyle === 'string' ? a.animationStyle.trim().slice(0, 32) : undefined,
            summary: `Update Splash Screen styling`,
          });
        } else if (type === 'set_maintenance') {
          const enabled = Boolean(a.enabled);
          const message = typeof a.message === 'string' ? a.message.trim().slice(0, 300) : undefined;
          actions.push({
            type,
            enabled,
            message,
            summary: `Maintenance Mode ${enabled ? 'ON' : 'OFF'}`,
          });
        } else if (type === 'create_announcement') {
          const title = String(a.title || '').trim().slice(0, 120);
          const message = String(a.message || '').trim().slice(0, 500);
          const rawLevel = String(a.level || 'info');
          const level =
            rawLevel === 'warning' || rawLevel === 'success' ? rawLevel : 'info';
          if (title && message) {
            actions.push({
              type,
              title,
              message,
              level,
              summary: `Post Announcement: "${title}"`,
            });
          }
        } else if (type === 'set_free_chat') {
          const act: Extract<ValidatedAdminAiAction, { type: 'set_free_chat' }> = {
            type,
            summary: 'Update NEXUS Free Chat & Data Saver controls',
          };
          if (typeof a.freeChatEnabled === 'boolean') act.freeChatEnabled = a.freeChatEnabled;
          if (typeof a.offlineNearbyEnabled === 'boolean') {
            act.offlineNearbyEnabled = a.offlineNearbyEnabled;
          }
          if (typeof a.forceDataSaverDefault === 'boolean') {
            act.forceDataSaverDefault = a.forceDataSaverDefault;
          }
          actions.push(act);
        } else if (type === 'set_ai_personality') {
          const rawP = String(a.personality || 'funny');
          const personality =
            rawP === 'professional' || rawP === 'friendly' || rawP === 'funny' ? rawP : 'funny';
          actions.push({
            type,
            personality,
            summary: `Switch AI Support Personality to ${personality.toUpperCase()}`,
          });
        }
      }
    } catch {
      // Ignore malformed action blocks cleanly
    }
  }

  // Natural-language funny control fallback if Admin asked for funny controls/party mode and LLM omitted tag
  if (actions.length === 0 && adminPrompt) {
    const pLower = adminPrompt.toLowerCase();
    const wantsAction =
      pLower.includes('turn on') ||
      pLower.includes('enable') ||
      pLower.includes('activate') ||
      pLower.includes('set ') ||
      pLower.includes('change ') ||
      pLower.includes('make ');
    if (wantsAction && (pLower.includes('funny') || pLower.includes('party') || pLower.includes('comedy'))) {
      actions.push({
        type: 'set_ai_personality',
        personality: 'funny',
        summary: 'Switch AI Support Personality to FUNNY',
      });
      if (pLower.includes('animation') || pLower.includes('party') || pLower.includes('effect')) {
        actions.push({
          type: 'set_background_animation',
          effect: 'floating-orbs',
          speed: 1.8,
          opacity: 0.55,
          intensity: 85,
          summary: 'Background: floating-orbs (1.8x speed, 55% opacity)',
        });
        actions.push({
          type: 'set_app_animation',
          masterEnabled: true,
          preset: 'bouncy-funny',
          summary: 'Global App Animations -> BOUNCY-FUNNY',
        });
      }
      if (pLower.includes('voice') || pLower.includes('welcome')) {
        actions.push({
          type: 'set_welcome_voice',
          enabled: true,
          mode: 'tts',
          text: 'Whoa {name}! You actually opened NEXUS CHAT PRO! Quick, pretend to look busy!',
          summary: 'Welcome Voice ON (Funny greeting)',
        });
      }
    }
  }

  const cleanReply = rawReply.replace(regex, '').trim();
  return {
    cleanReply:
      cleanReply ||
      (actions.length > 0 ? 'Prepared the requested live app control changes below:' : rawReply.trim()),
    actions: actions.slice(0, 6),
  };
}

export async function handleAdminAiAssistant(req: Request, res: Response): Promise<void> {
  try {
    const admin = await verifyAdminAccess(req);
    await hydrateAndSyncAdminStore(admin);

    const body = (req.body || {}) as {
      mode?: 'chat' | 'draft_reply' | 'generate_kb';
      personality?: 'professional' | 'friendly' | 'funny';
      prompt?: string;
      history?: IncomingHistoryItem[];
      appControlState?: Record<string, unknown>;
      ticketContext?: {
        userName?: string;
        userEmail?: string;
        subject?: string;
        reason?: string;
        transcript?: string;
      };
    };

    const mode =
      body.mode === 'draft_reply' || body.mode === 'generate_kb' ? body.mode : 'chat';
    const personality =
      body.personality === 'funny' || body.personality === 'friendly'
        ? body.personality
        : 'professional';
    const promptText = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!promptText && mode === 'chat') {
      res.status(400).json({ error: 'Please enter a prompt for the Admin AI Assistant.' });
      return;
    }
    if (promptText.length > 6000) {
      res.status(400).json({ error: 'Prompt must be under 6,000 characters.' });
      return;
    }

    const attempts = buildAiAttemptChain(runtimeStore.settings);
    const envGemini = (process.env.GEMINI_API_KEY || '').trim();
    if (attempts.length === 0 && envGemini) {
      attempts.push({
        configRef: null,
        id: 'server_env_fallback',
        label: 'Built-in AI Engine',
        provider: 'gemini',
        model: runtimeStore.settings.defaultGeminiModel || DEFAULT_GEMINI_MODEL,
        apiKey: envGemini,
        isFallbackAttempt: true,
      });
    }
    if (attempts.length === 0) {
      res.status(503).json({
        error: 'No active AI provider configured. Open AI API Management to enable Built-in AI or add an API key.',
      });
      return;
    }

    const [kbArticles, appInfoDoc, brandingDoc, suppCfgDoc] = await Promise.all([
      fsListCollection('app_knowledge_base', admin.idToken).catch(() => []),
      fsGetDoc('app_config/app_info', admin.idToken).catch(() => null),
      fsGetDoc('app_config/branding', admin.idToken).catch(() => null),
      fsGetDoc('app_config/ai_support_config', admin.idToken).catch(() => null),
    ]);

    const kbContext = buildKnowledgeContextBlock({
      articles: kbArticles,
      appInfo: appInfoDoc,
      branding: brandingDoc,
    });

    const ticket = body.ticketContext || {};
    const ticketBlock =
      ticket.subject || ticket.transcript
        ? `\nACTIVE SUPPORT TICKET CONTEXT:\nUser: ${String(ticket.userName || 'User').slice(0, 60)}\nSubject: ${String(ticket.subject || '').slice(0, 140)}\nReason: ${String(ticket.reason || '').slice(0, 300)}\nRecent Transcript:\n${String(ticket.transcript || '').slice(0, 2200)}`
        : '';

    const controlSnapshot =
      body.appControlState && typeof body.appControlState === 'object'
        ? `\nCURRENT LIVE APP SETTINGS:\n${JSON.stringify(body.appControlState).slice(0, 900)}`
        : '';

    const adminControlsInstruction = `
LIVE APP CONTROL CAPABILITY:
You can execute real live control changes for the Admin when requested (e.g., changing Background Animation effect/speed, updating Welcome Voice or Goodbye Voice, setting Global App Animations preset, updating Splash Screen styling, toggling Maintenance Mode, publishing an Announcement, toggling Free Chat / Data Saver, or switching global AI Support Personality to 'funny').
When the Admin asks to change any of these settings (or asks you to do something fun/creative with app controls), respond naturally AND append EXACTLY ONE valid JSON block wrapped in [ADMIN_ACTION_JSON]...[/ADMIN_ACTION_JSON] containing {"actions":[...]} using only these action shapes:
- {"type":"set_background_animation","effect":"none|gradient-wave|particles|floating-orbs|stars","speed":1.2,"opacity":0.4,"intensity":65}
- {"type":"set_welcome_voice","enabled":true,"mode":"tts","text":"Spoken welcome line with {name}"}
- {"type":"set_goodbye_voice","enabled":true,"mode":"tts","text":"Spoken goodbye line with {name}"}
- {"type":"set_app_animation","masterEnabled":true,"preset":"smooth|bouncy-funny|cyber-fast|minimal"}
- {"type":"set_splash_style","enabled":true,"title":"App Title","subtitle":"Playful tagline"}
- {"type":"set_maintenance","enabled":false,"message":"Optional notice"}
- {"type":"create_announcement","title":"Short title","message":"Announcement body","level":"info|warning|success"}
- {"type":"set_free_chat","freeChatEnabled":true,"offlineNearbyEnabled":true,"forceDataSaverDefault":false}
- {"type":"set_ai_personality","personality":"professional|friendly|funny"}
Do NOT include [ADMIN_ACTION_JSON] unless the Admin asked to modify or test an app setting.`;

    let modeInstruction =
      'Help the Administrator manage NEXUS CHAT PRO: summarize support escalations, troubleshoot app features, advise on Admin controls, write clear user communications, and control live app settings via [ADMIN_ACTION_JSON] when asked.';
    let finalPrompt = promptText;

    if (mode === 'draft_reply') {
      modeInstruction =
        'Draft a polite, accurate, ready-to-send direct Admin reply for the active support ticket below. Output ONLY the message text the Admin can send directly to the user.';
      finalPrompt =
        promptText ||
        'Draft a helpful direct reply addressing the user’s issue based on the transcript and Knowledge Base.';
    } else if (mode === 'generate_kb') {
      modeInstruction = `Generate a high-quality Knowledge Base article as STRICT JSON with keys: {"category":"messaging|discover|ai_features|user_profiles|privacy|security|notifications|app_updates|account|help_articles","title":"...","summary":"...","content":"...","keywords":["tag1","tag2"]}. Do not wrap in markdown fences unless needed.`;
      finalPrompt = promptText || 'Create a helpful user guide article for NEXUS CHAT PRO.';
    }

    const toneNote =
      mode === 'chat' && personality === 'funny'
        ? '\nHUMOR MODE ACTIVE 😂: Be super witty, entertaining, and hilarious (English / Bengali / Banglish welcome!) with playful Admin banter while staying genuinely helpful and accurate.'
        : mode === 'chat' && personality === 'friendly'
          ? '\nTONE: Extra warm, cheerful, and conversational.'
          : '';

    const systemInstruction = `You are the NEXUS ADMIN AI ASSISTANT serving Administrator ${admin.email || admin.uid}.
Configured User Support Bot: ${
      typeof suppCfgDoc?.assistantName === 'string' ? suppCfgDoc.assistantName : 'NEXUS AI SUPPORT'
    }.
${modeInstruction}${toneNote}
${mode === 'chat' ? adminControlsInstruction : ''}
${controlSnapshot}
${kbContext}
${ticketBlock}`;

    const historyItems = Array.isArray(body.history) ? body.history.slice(-HISTORY_TURN_LIMIT) : [];
    let lastErrorMsg = 'Unable to reach AI provider right now.';

    const deadlineMs = Date.now() + getAiExecutionBudgetMs();

    for (let i = 0; i < attempts.length; i += 1) {
      if (i > 0 && Date.now() >= deadlineMs - 400) break;
      const target = attempts[i];
      const hasNextAttempt = i < attempts.length - 1;
      try {
        if (target.configRef) {
          target.configRef.usageCount += 1;
          target.configRef.lastUsedAtMs = Date.now();
        }
        let result: { reply: string; latencyMs: number } | undefined;
        let lastTransientErr: unknown = null;
        const maxSameModelRetries = hasNextAttempt ? 1 : 2;
        for (let retryIdx = 0; retryIdx < maxSameModelRetries; retryIdx += 1) {
          try {
            result = await executeCompletionWithConfig({
              provider: target.provider,
              model: target.model,
              apiKey: target.apiKey,
              baseUrl: target.baseUrl,
              systemInstruction,
              promptText: finalPrompt,
              history: historyItems,
              maxTokens: 1400,
              timeoutMs: getPerAttemptTimeoutMs(deadlineMs, 22_000),
            });
            break;
          } catch (attemptErr) {
            lastTransientErr = attemptErr;
            const rawMsg = attemptErr instanceof Error ? attemptErr.message : '';
            if (
              retryIdx < maxSameModelRetries - 1 &&
              Date.now() < deadlineMs - 2500 &&
              isTransientAiError(rawMsg)
            ) {
              await sleepAbortable(jitteredRetryDelayMs(retryIdx));
              continue;
            }
            throw attemptErr;
          }
        }
        if (!result) {
          throw lastTransientErr instanceof Error
            ? lastTransientErr
            : new Error('Admin AI error.');
        }

        if (target.configRef) {
          target.configRef.successCount += 1;
          target.configRef.status = 'connected';
          target.configRef.lastTestError = undefined;
          target.configRef.lastLatencyMs = result.latencyMs;
          if (target.isFallbackAttempt) target.configRef.fallbackCount += 1;
        }
        runtimeStore.settings.connectionStatus = 'connected';
        scheduleRuntimeStoreSave();

        let kbDraft: Record<string, unknown> | undefined;
        let finalReply = result.reply;
        let pendingActions: ValidatedAdminAiAction[] = [];

        if (mode === 'generate_kb') {
          const stripped = result.reply
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/```$/i, '')
            .trim();
          try {
            const parsed = JSON.parse(stripped) as Record<string, unknown>;
            if (parsed && typeof parsed.title === 'string' && typeof parsed.content === 'string') {
              kbDraft = parsed;
            }
          } catch {
            // Leave kbDraft undefined if non-JSON
          }
        } else if (mode === 'chat') {
          const parsedActions = extractAdminActionsPayload(result.reply, finalPrompt);
          finalReply = parsedActions.cleanReply;
          pendingActions = parsedActions.actions;
        }

        res.json({
          ok: true,
          reply: finalReply,
          pendingActions,
          kbDraft,
          model: target.model,
          provider: target.provider,
          createdAtMs: Date.now(),
        });
        return;
      } catch (err) {
        lastErrorMsg = formatProviderError(
          err instanceof Error ? err.message : 'Admin AI error.',
          target.provider
        );
        if (target.configRef) {
          target.configRef.errorCount += 1;
          target.configRef.lastTestError = lastErrorMsg.slice(0, 380);
        }
        if (i === attempts.length - 1) {
          runtimeStore.settings.connectionStatus = 'error';
        }
        scheduleRuntimeStoreSave();
      }
    }

    res.status(502).json({ error: lastErrorMsg });
  } catch (err) {
    handleAdminRouteError(res, err);
  }
}

export async function runServerAiTextCompletion(params: {
  idToken: string;
  systemInstruction: string;
  promptText: string;
  history?: Array<{ role?: string; text?: string }>;
  preferLowLatency?: boolean;
  maxTokens?: number;
}): Promise<{ reply: string; model: string; provider: AiProviderType; latencyMs: number }> {
  const settings = await hydratePublicAiSettingsIfCold(params.idToken);
  if (!settings.aiSupportEnabled) {
    throw new Error('AI features are currently disabled by an administrator.');
  }

  let attempts = buildAiAttemptChain(settings);
  if (params.preferLowLatency) {
    const fastGemini = attempts.filter(
      (a) =>
        a.provider === 'gemini' &&
        (a.model === 'gemini-3.5-flash-lite' ||
          a.model === 'gemini-helium' ||
          a.model === 'gemini-3.1-flash-lite')
    );
    const otherAttempts = attempts.filter(
      (a) =>
        !(
          a.provider === 'gemini' &&
          (a.model === 'gemini-3.5-flash-lite' ||
            a.model === 'gemini-helium' ||
            a.model === 'gemini-3.1-flash-lite')
        )
    );
    if (fastGemini.length > 0) {
      attempts = [...fastGemini, ...otherAttempts];
    }
  }
  if (attempts.length === 0) {
    throw new Error(
      'Server AI key is missing or inactive on the backend server. Configure the server AI key in Netlify Environment Variables or AI API Management.'
    );
  }

  const historyItems = Array.isArray(params.history) ? params.history.slice(-HISTORY_TURN_LIMIT) : [];
  let lastErrorMsg = 'Unable to reach AI provider right now.';
  const deadlineMs = Date.now() + getAiExecutionBudgetMs();

  for (let i = 0; i < attempts.length; i += 1) {
    if (i > 0 && Date.now() >= deadlineMs - 400) break;
    const target = attempts[i];
    const hasNextAttempt = i < attempts.length - 1;
    try {
      if (target.configRef) {
        target.configRef.usageCount += 1;
        target.configRef.lastUsedAtMs = Date.now();
      }
      let result: { reply: string; latencyMs: number } | undefined;
      let lastTransientErr: unknown = null;
      const maxSameModelRetries = hasNextAttempt ? 1 : 2;
      for (let retryIdx = 0; retryIdx < maxSameModelRetries; retryIdx += 1) {
        try {
          result = await executeCompletionWithConfig({
            provider: target.provider,
            model: target.model,
            apiKey: target.apiKey,
            baseUrl: target.baseUrl,
            systemInstruction: params.systemInstruction,
            promptText: params.promptText,
            history: historyItems,
            maxTokens: params.maxTokens,
            timeoutMs: getPerAttemptTimeoutMs(deadlineMs, params.preferLowLatency ? 7_500 : 12_000),
          });
          break;
        } catch (attemptErr) {
          lastTransientErr = attemptErr;
          const rawMsg = attemptErr instanceof Error ? attemptErr.message : '';
          if (
            retryIdx < maxSameModelRetries - 1 &&
            Date.now() < deadlineMs - 2500 &&
            isTransientAiError(rawMsg)
          ) {
            await sleepAbortable(jitteredRetryDelayMs(retryIdx));
            continue;
          }
          throw attemptErr;
        }
      }
      if (!result) {
        throw lastTransientErr instanceof Error
          ? lastTransientErr
          : new Error('Unable to generate AI response.');
      }

      if (target.configRef) {
        target.configRef.successCount += 1;
        target.configRef.status = 'connected';
        target.configRef.lastTestError = undefined;
        target.configRef.lastLatencyMs = result.latencyMs;
        if (target.isFallbackAttempt) target.configRef.fallbackCount += 1;
      }
      runtimeStore.settings.connectionStatus = 'connected';
      scheduleRuntimeStoreSave();

      return {
        reply: result.reply,
        model: target.model,
        provider: target.provider,
        latencyMs: result.latencyMs,
      };
    } catch (err) {
      lastErrorMsg = formatProviderError(
        err instanceof Error ? err.message : 'AI provider error.',
        target.provider
      );
      if (target.configRef) {
        target.configRef.errorCount += 1;
        target.configRef.lastTestError = lastErrorMsg.slice(0, 380);
      }
      if (i === attempts.length - 1) {
        runtimeStore.settings.connectionStatus = 'error';
      }
      scheduleRuntimeStoreSave();
    }
  }

  throw new Error(lastErrorMsg);
}

export async function runServerAiAudioTranscription(params: {
  idToken: string;
  mimeType: string;
  base64Data: string;
  targetPrompt?: string;
}): Promise<{ text: string; detectedLanguage: string; model: string; latencyMs: number }> {
  const settings = await hydratePublicAiSettingsIfCold(params.idToken);
  if (!settings.aiSupportEnabled) {
    throw new Error('AI Voice-to-Text is currently disabled by an administrator.');
  }

  const attempts = buildAiAttemptChain(settings).filter((a) => a.provider === 'gemini');
  const envGemini = (process.env.GEMINI_API_KEY || '').trim();
  const apiKey = attempts[0]?.apiKey || envGemini;
  if (!apiKey) {
    throw new Error('AI API key is required for Voice-to-Text transcription.');
  }

  const started = Date.now();
  const client = getGeminiClient(apiKey);
  const audioClient = getAudioGeminiClient(apiKey);
  const transcribeModels = [
    'gemini-3.5-transcribe',
    'gemini-helium',
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
  ];
  const deadlineMs = Date.now() + getAiExecutionBudgetMs();
  let lastErr: unknown = null;

  for (const modelName of transcribeModels) {
    if (Date.now() >= deadlineMs - 400) break;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      getPerAttemptTimeoutMs(deadlineMs, 24_000)
    );
    try {
      const prompt =
        params.targetPrompt ||
        'Transcribe the spoken words accurately in the original language (Bangla, English, or mixed). Return ONLY a valid JSON object: {"text":"<exact transcript>","detectedLanguage":"<language name or code>"}.';
      let rawText = '';
      try {
        const sdkClient = modelName === 'gemini-3.5-transcribe' ? audioClient : client;
        const interaction = await sdkClient.interactions.create(
          {
            model: modelName,
            input: [
              {
                type: 'audio',
                data: params.base64Data,
                mime_type: params.mimeType || 'audio/webm',
              },
              {
                type: 'text',
                text: prompt,
              },
            ],
            store: false,
          },
          { signal: controller.signal }
        );
        rawText = extractInteractionReply(interaction);
      } catch (interErr) {
        if (controller.signal.aborted || isFatalNonEndpointAiError(interErr) || modelName === 'gemini-3.5-transcribe') {
          throw interErr;
        }
        const response = await client.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: params.mimeType || 'audio/webm',
                    data: params.base64Data,
                  },
                },
              ],
            },
          ],
          config: {
            ...buildGeminiConfig({
              model: modelName,
              systemInstruction: 'Return accurate spoken-audio transcripts concisely in JSON.',
              maxOutputTokens: 1024,
            }),
            abortSignal: controller.signal,
          },
        });
        rawText = (response.text || '').trim();
      }

      if (!rawText) continue;

      const stripped = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      let transcript = rawText;
      let detectedLanguage = 'Auto';
      try {
        const parsed = JSON.parse(stripped) as { text?: string; detectedLanguage?: string };
        if (typeof parsed.text === 'string' && parsed.text.trim()) {
          transcript = parsed.text.trim();
        }
        if (typeof parsed.detectedLanguage === 'string' && parsed.detectedLanguage.trim()) {
          detectedLanguage = parsed.detectedLanguage.trim();
        }
      } catch {
        transcript = rawText;
      }

      return {
        text: transcript,
        detectedLanguage,
        model: modelName,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      lastErr =
        err instanceof Error && (err.name === 'AbortError' || controller.signal.aborted)
          ? new Error('Voice-to-text transcription timed out. Please try again.')
          : err;
    } finally {
      clearTimeout(timer);
    }
  }

  const formatted = formatProviderError(
    lastErr instanceof Error ? lastErr.message : 'Voice transcription failed.',
    'gemini'
  );
  throw new Error(formatted);
}

// ============================================================
// META AI FRIEND PROFILE & LIVE USAGE STATS + AI MEMORY SEARCH
// ============================================================
export interface MetaAiFriendServerConfig {
  enabled: boolean;
  displayName: string;
  avatarUrl: string;
  badgeText: string;
  tagline: string;
  welcomeMessage: string;
  availability: 'all' | 'verified_only' | 'admins_only' | 'paused';
  defaultPersonality: 'friendly' | 'professional' | 'funny' | 'poetic' | 'study_buddy';
  voiceChatEnabled: boolean;
  imageUnderstandingEnabled: boolean;
  bilingualBnEnEnabled: boolean;
  totalMessagesCount: number;
  dailyMessagesCount: number;
  lastUsedAtMs: number;
  updatedAtMs: number;
  updatedByUid?: string;
}

const DEFAULT_META_AI_FRIEND_SERVER: MetaAiFriendServerConfig = {
  enabled: true,
  displayName: 'Meta AI',
  avatarUrl: '',
  badgeText: 'AI',
  tagline: 'Ask anything in English or বাংলা',
  welcomeMessage:
    'Hi! I am Meta AI, your friendly bilingual AI companion. Ask me anything in English or বাংলা, brainstorm ideas, translate chats, or share a photo to analyze.',
  availability: 'all',
  defaultPersonality: 'friendly',
  voiceChatEnabled: true,
  imageUnderstandingEnabled: true,
  bilingualBnEnEnabled: true,
  totalMessagesCount: 0,
  dailyMessagesCount: 0,
  lastUsedAtMs: 0,
  updatedAtMs: 0,
};

let metaAiFriendCache: MetaAiFriendServerConfig = { ...DEFAULT_META_AI_FRIEND_SERVER };
let metaAiFriendHydratedAtMs = 0;
let metaAiDayKey = new Date().toISOString().slice(0, 10);

export function recordMetaAiUsageHit(): void {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== metaAiDayKey) {
    metaAiDayKey = today;
    metaAiFriendCache.dailyMessagesCount = 0;
  }
  metaAiFriendCache.totalMessagesCount = (metaAiFriendCache.totalMessagesCount || 0) + 1;
  metaAiFriendCache.dailyMessagesCount = (metaAiFriendCache.dailyMessagesCount || 0) + 1;
  metaAiFriendCache.lastUsedAtMs = Date.now();
}

function sanitizeMetaAiFriendPatch(
  raw: Record<string, unknown>,
  base: MetaAiFriendServerConfig
): MetaAiFriendServerConfig {
  const avail =
    raw.availability === 'verified_only' ||
    raw.availability === 'admins_only' ||
    raw.availability === 'paused'
      ? raw.availability
      : raw.availability === 'all'
        ? 'all'
        : base.availability;
  const personality =
    raw.defaultPersonality === 'professional' ||
    raw.defaultPersonality === 'funny' ||
    raw.defaultPersonality === 'poetic' ||
    raw.defaultPersonality === 'study_buddy' ||
    raw.defaultPersonality === 'friendly'
      ? raw.defaultPersonality
      : base.defaultPersonality;

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    displayName:
      typeof raw.displayName === 'string' && raw.displayName.trim()
        ? raw.displayName.trim().slice(0, 48)
        : base.displayName,
    avatarUrl:
      typeof raw.avatarUrl === 'string' ? raw.avatarUrl.trim().slice(0, 350000) : base.avatarUrl,
    badgeText:
      typeof raw.badgeText === 'string' && raw.badgeText.trim()
        ? raw.badgeText.trim().slice(0, 12)
        : base.badgeText,
    tagline:
      typeof raw.tagline === 'string' ? raw.tagline.trim().slice(0, 120) : base.tagline,
    welcomeMessage:
      typeof raw.welcomeMessage === 'string'
        ? raw.welcomeMessage.trim().slice(0, 600)
        : base.welcomeMessage,
    availability: avail,
    defaultPersonality: personality,
    voiceChatEnabled:
      typeof raw.voiceChatEnabled === 'boolean' ? raw.voiceChatEnabled : base.voiceChatEnabled,
    imageUnderstandingEnabled:
      typeof raw.imageUnderstandingEnabled === 'boolean'
        ? raw.imageUnderstandingEnabled
        : base.imageUnderstandingEnabled,
    bilingualBnEnEnabled:
      typeof raw.bilingualBnEnEnabled === 'boolean'
        ? raw.bilingualBnEnEnabled
        : base.bilingualBnEnEnabled,
    totalMessagesCount: Math.max(
      typeof raw.totalMessagesCount === 'number' ? raw.totalMessagesCount : 0,
      base.totalMessagesCount || 0
    ),
    dailyMessagesCount: Math.max(
      typeof raw.dailyMessagesCount === 'number' ? raw.dailyMessagesCount : 0,
      base.dailyMessagesCount || 0
    ),
    lastUsedAtMs: Math.max(
      typeof raw.lastUsedAtMs === 'number' ? raw.lastUsedAtMs : 0,
      base.lastUsedAtMs || 0
    ),
    updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : Date.now(),
    updatedByUid: typeof raw.updatedByUid === 'string' ? raw.updatedByUid : base.updatedByUid,
  };
}

export async function hydrateMetaAiFriendConfigIfCold(idToken: string): Promise<MetaAiFriendServerConfig> {
  if (Date.now() - metaAiFriendHydratedAtMs < 20_000 && metaAiFriendHydratedAtMs > 0) {
    return metaAiFriendCache;
  }
  try {
    const docData = await fsGetDoc('app_config/meta_ai_friend', idToken);
    if (docData) {
      metaAiFriendCache = sanitizeMetaAiFriendPatch(docData, metaAiFriendCache);
    }
    metaAiFriendHydratedAtMs = Date.now();
  } catch {
    // Keep last known cache if Firestore unavailable
  }
  return metaAiFriendCache;
}

export async function checkMetaAiAvailabilityGate(
  cfg: MetaAiFriendServerConfig,
  user: { uid: string; email: string; emailVerified: boolean; idToken: string }
): Promise<string | null> {
  if (cfg.availability === 'all') return null;
  const emailLower = (user.email || '').trim().toLowerCase();
  const isPrimaryAdmin =
    user.emailVerified &&
    emailLower === 'ankoncosta65@gmail.com';
  if (isPrimaryAdmin) return null;

  if (cfg.availability === 'admins_only') {
    const adminDoc = await fsGetDoc(`admins/${user.uid}`, user.idToken).catch(() => null);
    if (adminDoc && adminDoc.active === true) return null;
    return `${cfg.displayName || 'Meta AI'} is currently restricted to administrators.`;
  }

  if (cfg.availability === 'verified_only') {
    const modDoc = await fsGetDoc(`user_moderation/${user.uid}`, user.idToken).catch(() => null);
    if (modDoc && modDoc.verified === true) return null;
    return `${cfg.displayName || 'Meta AI'} is currently available for verified accounts only.`;
  }

  return null;
}

async function fsCommitMetaAiFriendConfig(
  cfg: MetaAiFriendServerConfig,
  idToken: string
): Promise<void> {
  const docName = getFirestoreDocResourceName('app_config/meta_ai_friend');
  const base = getFirestoreDocsBaseUrl();
  if (!docName || !base) return;
  const fields: Record<string, FsValue> = {
    enabled: { booleanValue: cfg.enabled },
    displayName: { stringValue: cfg.displayName },
    avatarUrl: { stringValue: cfg.avatarUrl },
    badgeText: { stringValue: cfg.badgeText },
    tagline: { stringValue: cfg.tagline },
    welcomeMessage: { stringValue: cfg.welcomeMessage },
    availability: { stringValue: cfg.availability },
    defaultPersonality: { stringValue: cfg.defaultPersonality },
    voiceChatEnabled: { booleanValue: cfg.voiceChatEnabled },
    imageUnderstandingEnabled: { booleanValue: cfg.imageUnderstandingEnabled },
    bilingualBnEnEnabled: { booleanValue: cfg.bilingualBnEnEnabled },
    totalMessagesCount: { integerValue: String(Math.round(cfg.totalMessagesCount || 0)) },
    dailyMessagesCount: { integerValue: String(Math.round(cfg.dailyMessagesCount || 0)) },
    lastUsedAtMs: { integerValue: String(Math.round(cfg.lastUsedAtMs || 0)) },
    updatedAtMs: { integerValue: String(Math.round(cfg.updatedAtMs || Date.now())) },
    ...(cfg.updatedByUid ? { updatedByUid: { stringValue: cfg.updatedByUid } } : {}),
  };

  const res = await fetch(`${base}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: { name: docName, fields },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Failed to persist Meta AI config (${res.status}): ${txt.slice(0, 140)}`);
  }
}

export async function handleGetMetaAiFriendConfig(req: Request, res: Response): Promise<void> {
  let idToken = '';
  try {
    await verifyFirebaseBearerToken(req.headers.authorization);
    idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Authentication required.',
    });
    return;
  }

  const [cfg, aiSettings] = await Promise.all([
    hydrateMetaAiFriendConfigIfCold(idToken),
    hydratePublicAiSettingsIfCold(idToken),
  ]);

  res.json({
    ok: true,
    config: cfg,
    runtimeModel: aiSettings.activeModel,
    runtimeProvider: aiSettings.activeProvider,
    runtimeLabel: aiSettings.activeLabel,
  });
}

export async function handleAdminUpdateMetaAiFriendConfig(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const admin = await verifyAdminAccess(req);
    await hydrateMetaAiFriendConfigIfCold(admin.idToken);
    const body = (req.body || {}) as Record<string, unknown>;
    const updated = sanitizeMetaAiFriendPatch(
      {
        ...body,
        updatedAtMs: Date.now(),
        updatedByUid: admin.uid,
      },
      metaAiFriendCache
    );
    metaAiFriendCache = updated;
    metaAiFriendHydratedAtMs = Date.now();
    await fsCommitMetaAiFriendConfig(updated, admin.idToken);
    res.json({ ok: true, config: updated });
  } catch (err) {
    handleAdminRouteError(res, err);
  }
}

export async function handleAiMemorySearch(req: Request, res: Response): Promise<void> {
  let idToken = '';
  try {
    await verifyFirebaseBearerToken(req.headers.authorization);
    idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Authentication required.',
    });
    return;
  }

  const body = (req.body || {}) as {
    query?: string;
    mode?: 'search' | 'summarize';
    items?: Array<{ id?: string; source?: string; title?: string; text?: string; dateLabel?: string }>;
  };

  const queryText = typeof body.query === 'string' ? body.query.trim().slice(0, 400) : '';
  const mode = body.mode === 'summarize' ? 'summarize' : 'search';
  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 60) : [];

  if (!queryText && mode === 'search') {
    res.status(400).json({ error: 'Enter a memory search query.' });
    return;
  }
  if (rawItems.length === 0) {
    res.json({
      ok: true,
      summary: 'No personal chat messages or memory entries were selected to search.',
      matchedIds: [],
    });
    return;
  }

  const normalizedItems = rawItems
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id.slice(0, 80) : `m_${idx}`,
      source: typeof item.source === 'string' ? item.source.slice(0, 32) : 'chat',
      title: typeof item.title === 'string' ? item.title.slice(0, 80) : '',
      dateLabel: typeof item.dateLabel === 'string' ? item.dateLabel.slice(0, 40) : '',
      text: typeof item.text === 'string' ? item.text.slice(0, 320) : '',
    }))
    .filter((i) => i.text.trim().length > 0);

  const contextLines = normalizedItems
    .map((it) => `[${it.id}] (${it.source} · ${it.dateLabel} · ${it.title}): ${it.text}`)
    .join('\n');

  const prompt =
    mode === 'summarize'
      ? `Summarize the key moments, topics, and highlights across these user-authorized personal entries in English or the language of the entries:\n\n${contextLines}\n\nReturn JSON ONLY: {"summary":"<clear warm 3-5 sentence summary>","matchedIds":["id1","id2"]}`
      : `Find the most relevant memories matching "${queryText}" from ONLY these user-authorized personal entries:\n\n${contextLines}\n\nReturn JSON ONLY: {"summary":"<concise answer citing dates/topics found>","matchedIds":["matching_id_1","matching_id_2"]}`;

  try {
    const completion = await runServerAiTextCompletion({
      idToken,
      systemInstruction:
        'You are a private, user-authorized memory search assistant. Only use the entries explicitly provided in the prompt. Never fabricate memories.',
      promptText: prompt,
    });
    const stripped = completion.reply
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(stripped) as { summary?: string; matchedIds?: string[] };
    res.json({
      ok: true,
      summary: typeof parsed.summary === 'string' ? parsed.summary : completion.reply,
      matchedIds: Array.isArray(parsed.matchedIds)
        ? parsed.matchedIds.filter((x): x is string => typeof x === 'string').slice(0, 20)
        : [],
      model: completion.model,
    });
  } catch {
    // Graceful local keyword fallback so feature always works reliably
    const terms = queryText.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = normalizedItems.filter((it) => {
      if (terms.length === 0) return true;
      const hay = `${it.title} ${it.text} ${it.dateLabel}`.toLowerCase();
      return terms.some((t) => hay.includes(t));
    });
    res.json({
      ok: true,
      summary:
        matches.length > 0
          ? `Found ${matches.length} matching entries in your authorized memories.`
          : 'No exact keyword matches found across the selected memories.',
      matchedIds: matches.slice(0, 15).map((m) => m.id),
      model: 'keyword-fallback',
    });
  }
}



