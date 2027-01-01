import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Application, Request, Response } from 'express';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAi360EmergencyShutdown, isAi360ModuleEnabled } from './serverAi360.ts';
import { enforceAndRecordAiQuota } from './serverBilling.ts';
import {
  buildAiAttemptChain,
  buildKnowledgeContextBlock,
  checkMetaAiAvailabilityGate,
  DEFAULT_GEMINI_MODEL,
  executeCompletionWithConfig,
  extractHumanReadableErrorMessage,
  extractSupportMetadata,
  formatProviderError,
  fsGetDoc,
  fsRunPublishedKbQuery,
  type FsValue,
  getAiExecutionBudgetMs,
  getFirestoreDocResourceName,
  getFirestoreDocsBaseUrl,
  getPerAttemptTimeoutMs,
  getSupportMemoryForUser,
  hydrateMetaAiFriendConfigIfCold,
  hydratePublicAiSettingsIfCold,
  type IncomingHistoryItem,
  isTransientAiError,
  jitteredRetryDelayMs,
  loadRuntimeStore,
  META_AI_PERSONALITY_ADDONS,
  META_AI_SYSTEM_INSTRUCTION,
  ONLINE_GRACE_WINDOW_MS,
  parseDataUrlImage,
  recordMetaAiUsageHit,
  runtimeStore,
  scheduleRuntimeStoreSave,
  sleepAbortable,
  syncSettingsFromConfigs,
  toFsValue,
  updateSupportMemoryForUser,
  verifyAdminAccess,
} from './serverAi.ts';

export type ServerAiJobStatus =
  | 'pending'
  | 'processing'
  | 'generating'
  | 'completed'
  | 'failed'
  | 'retry_available';

export type ServerAiJobKind = 'meta_ai' | 'support_ai' | 'official_admin_reply';

export interface ServerAiJobRecord {
  id: string;
  clientRequestId: string;
  uid: string;
  kind: ServerAiJobKind;
  status: ServerAiJobStatus;
  chatId?: string;
  targetMessageId?: string;
  replyMessageId?: string;
  promptPreview: string;
  replyText?: string;
  error?: string;
  retryAvailable: boolean;
  skippedReason?: string;
  model?: string;
  provider?: 'gemini' | 'openai' | 'compatible';
  attempts: number;
  createdAtMs: number;
  updatedAtMs: number;
  completedAtMs?: number;
}

interface StoredJobPayload {
  job: ServerAiJobRecord;
  idToken: string;
  authUser: { uid: string; email: string; name: string; emailVerified: boolean };
  payload: Record<string, unknown>;
}

const jobMemoryStore = new Map<string, StoredJobPayload>();
const clientRequestIndex = new Map<string, string>();
const AI_JOBS_STORE_FILE = getServerDataFilePath(
  '.ai-jobs-store.json',
  resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined)
);
let jobsDiskLoaded = false;
let jobsDiskSaveTimer: ReturnType<typeof setTimeout> | null = null;

function sanitizeJobPayload(
  rawPayload: Record<string, unknown> | undefined,
  maxImageLen = 280_000
): Record<string, unknown> {
  if (!rawPayload || typeof rawPayload !== 'object') return {};
  const out: Record<string, unknown> = {};
  if (typeof rawPayload.message === 'string') {
    out.message = rawPayload.message.slice(0, 8000);
  }
  if (typeof rawPayload.userName === 'string' && rawPayload.userName.trim()) {
    out.userName = rawPayload.userName.trim().slice(0, 80);
  }
  if (typeof rawPayload.userHandle === 'string' && rawPayload.userHandle.trim()) {
    out.userHandle = rawPayload.userHandle.trim().slice(0, 80);
  }
  if (typeof rawPayload.personality === 'string' && rawPayload.personality.trim()) {
    out.personality = rawPayload.personality.trim().slice(0, 40);
  }
  if (typeof rawPayload.chatId === 'string' && rawPayload.chatId.trim()) {
    out.chatId = rawPayload.chatId.trim().slice(0, 160);
  }
  if (typeof rawPayload.targetMessageId === 'string' && rawPayload.targetMessageId.trim()) {
    out.targetMessageId = rawPayload.targetMessageId.trim().slice(0, 120);
  }
  if (typeof rawPayload.adminUid === 'string' && rawPayload.adminUid.trim()) {
    out.adminUid = rawPayload.adminUid.trim().slice(0, 128);
  }
  if (typeof rawPayload.forceAi === 'boolean') {
    out.forceAi = rawPayload.forceAi;
  }
  if (Array.isArray(rawPayload.history)) {
    out.history = (rawPayload.history as Array<Record<string, unknown>>)
      .slice(-12)
      .map((item) => ({
        role: item?.role === 'assistant' ? 'assistant' : 'user',
        text: typeof item?.text === 'string' ? item.text.slice(0, 900) : '',
      }))
      .filter((item) => item.text.length > 0);
  }
  if (typeof rawPayload.imageDataUrl === 'string' && rawPayload.imageDataUrl.trim()) {
    out.hadImageAttachment = true;
    if (maxImageLen > 0 && rawPayload.imageDataUrl.length <= maxImageLen) {
      out.imageDataUrl = rawPayload.imageDataUrl;
    }
  } else if (rawPayload.hadImageAttachment) {
    out.hadImageAttachment = true;
  }
  return out;
}

function scheduleJobsDiskSave(): void {
  if (jobsDiskSaveTimer) return;
  jobsDiskSaveTimer = setTimeout(() => {
    jobsDiskSaveTimer = null;
    try {
      const entries = Array.from(jobMemoryStore.values())
        .sort((a, b) => b.job.updatedAtMs - a.job.updatedAtMs)
        .slice(0, 300)
        .map((entry) => ({
          job: entry.job,
          authUser: entry.authUser,
          payload: sanitizeJobPayload(entry.payload, 240_000),
        }));
      fs.writeFileSync(AI_JOBS_STORE_FILE, JSON.stringify(entries), 'utf8');
    } catch {
      // Ignore read-only or transient disk write errors
    }
  }, 400);
}

function ensureJobsLoaded(): void {
  if (jobsDiskLoaded) return;
  jobsDiskLoaded = true;
  try {
    if (!fs.existsSync(AI_JOBS_STORE_FILE)) return;
    const raw = fs.readFileSync(AI_JOBS_STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as {
        job?: ServerAiJobRecord;
        authUser?: StoredJobPayload['authUser'];
        payload?: Record<string, unknown>;
      };
      if (!rec.job?.id || !rec.job?.uid) continue;
      // If a previous process died mid-execution, expose retry cleanly once reloaded
      if (
        rec.job.status === 'pending' ||
        rec.job.status === 'processing' ||
        rec.job.status === 'generating'
      ) {
        rec.job.status = 'failed';
        rec.job.retryAvailable = true;
        rec.job.error = rec.job.error || 'Server restarted before reply finished. Tap Retry Job.';
      }
      jobMemoryStore.set(rec.job.id, {
        job: rec.job,
        idToken: '',
        authUser: rec.authUser || { uid: rec.job.uid, email: '', name: '', emailVerified: false },
        payload: rec.payload && typeof rec.payload === 'object' ? rec.payload : {},
      });
      if (rec.job.clientRequestId) {
        clientRequestIndex.set(`${rec.job.uid}::${rec.job.clientRequestId}`, rec.job.id);
      }
    }
  } catch {
    // Ignore corrupted cache file
  }
}

const OFFICIAL_ADMIN_DEFAULT_CONFIG = {
  enabled: true,
  mode: 'auto' as 'auto' | 'always_on' | 'manual',
  replyWhenOnline: false,
  discloseAiIdentity: true,
  autoPauseOnHumanReply: true,
  assistantLabel: 'Nexus Admin AI Assistant',
  autoWelcomeMessage:
    'Welcome! I am the Nexus Admin AI Assistant helping Ankon Costa while he is away.',
  offlineGreeting:
    'Ankon Costa (Official Nexus Admin) is currently offline — I am Nexus Admin AI Assistant and can help you right away!',
  personality: 'friendly' as 'professional' | 'friendly' | 'funny',
  languageMode: 'auto' as 'auto' | 'en' | 'bn' | 'banglish',
  customSystemPrompt: '',
  cooldownSec: 5,
  updatedAtMs: 0,
  updatedByUid: '',
};

const APP_GUIDE_DEFAULT_CONFIG = {
  enabled: true,
  guidedModeEnabled: true,
  screenshotCaptureEnabled: true,
  defaultLanguage: 'auto' as 'auto' | 'en' | 'bn' | 'banglish',
  customTips: [] as string[],
  updatedAtMs: 0,
  updatedByUid: '',
};

async function fsCommitDocument(params: {
  relPath: string;
  fields: Record<string, FsValue>;
  idToken: string;
  requestTimeFields?: string[];
  existsPrecondition?: boolean;
}): Promise<boolean> {
  const docName = getFirestoreDocResourceName(params.relPath);
  const base = getFirestoreDocsBaseUrl();
  if (!docName || !base || !params.idToken) return false;

  const writeObj: Record<string, unknown> = {
    update: {
      name: docName,
      fields: params.fields,
    },
  };

  if (params.requestTimeFields && params.requestTimeFields.length > 0) {
    writeObj.updateTransforms = params.requestTimeFields.map((fieldPath) => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME',
    }));
  }

  if (typeof params.existsPrecondition === 'boolean') {
    writeObj.currentDocument = { exists: params.existsPrecondition };
  }

  try {
    const res = await fetch(`${base}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes: [writeObj] }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function persistJobToFirestore(
  job: ServerAiJobRecord,
  idToken: string,
  payload?: Record<string, unknown>
): Promise<void> {
  scheduleJobsDiskSave();
  if (!idToken || !job.uid || !job.id) return;
  const fields: Record<string, FsValue> = {};
  const setVal = (k: string, v: unknown) => {
    const fv = toFsValue(v);
    if (fv !== undefined) fields[k] = fv;
  };
  setVal('id', job.id.slice(0, 120));
  setVal('clientRequestId', job.clientRequestId.slice(0, 120));
  setVal('uid', job.uid.slice(0, 128));
  setVal('kind', job.kind);
  setVal('status', job.status);
  if (job.chatId) setVal('chatId', job.chatId.slice(0, 160));
  if (job.targetMessageId) setVal('targetMessageId', job.targetMessageId.slice(0, 140));
  if (job.replyMessageId) setVal('replyMessageId', job.replyMessageId.slice(0, 140));
  setVal('promptPreview', (job.promptPreview || '').slice(0, 200));
  if (job.replyText) setVal('replyText', job.replyText.slice(0, 16000));
  if (job.error) setVal('error', job.error.slice(0, 400));
  setVal('retryAvailable', job.retryAvailable);
  if (job.skippedReason) setVal('skippedReason', job.skippedReason.slice(0, 240));
  if (job.model) setVal('model', job.model.slice(0, 80));
  if (job.provider) setVal('provider', job.provider);
  setVal('attempts', job.attempts);
  setVal('createdAtMs', job.createdAtMs);
  setVal('updatedAtMs', job.updatedAtMs);
  if (job.completedAtMs) setVal('completedAtMs', job.completedAtMs);

  const memPayload = payload ?? jobMemoryStore.get(job.id)?.payload;
  if (memPayload && typeof memPayload === 'object') {
    const compact = sanitizeJobPayload(memPayload, 64_000);
    let serialized = JSON.stringify(compact);
    if (serialized.length > 48_000 && typeof compact.imageDataUrl === 'string') {
      delete compact.imageDataUrl;
      serialized = JSON.stringify(compact);
    }
    if (serialized.length <= 48_000) {
      setVal('payloadJson', serialized);
    }
  }

  await fsCommitDocument({
    relPath: `users/${job.uid}/ai_jobs/${job.id}`,
    fields,
    idToken,
    requestTimeFields: ['updatedAt'],
  });
}

function pruneMemoryJobs(): void {
  if (jobMemoryStore.size <= 1500) return;
  const sorted = Array.from(jobMemoryStore.values()).sort(
    (a, b) => b.job.updatedAtMs - a.job.updatedAtMs
  );
  jobMemoryStore.clear();
  clientRequestIndex.clear();
  for (const entry of sorted.slice(0, 1000)) {
    jobMemoryStore.set(entry.job.id, entry);
    clientRequestIndex.set(`${entry.job.uid}::${entry.job.clientRequestId}`, entry.job.id);
  }
}

async function runAttemptChainWithRetries(params: {
  idToken: string;
  systemInstruction: string;
  promptText: string;
  history: IncomingHistoryItem[];
  imagePart?: { mimeType: string; data: string; dataUrl: string } | null;
  maxTokens?: number;
  historyLimits?: { turnLimit?: number; maxChars?: number; maxTotalChars?: number };
}): Promise<{
  reply: string;
  model: string;
  provider: 'gemini' | 'openai' | 'compatible';
  latencyMs: number;
  attemptsUsed: number;
}> {
  const settings = await hydratePublicAiSettingsIfCold(params.idToken);
  if (!settings.aiSupportEnabled) {
    throw new Error('AI features are currently disabled by the Administrator.');
  }
  const attempts = buildAiAttemptChain(settings);
  const envGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (attempts.length === 0 && envGeminiKey) {
    attempts.push({
      configRef: null,
      id: 'default_gemini_ai',
      label: 'Primary AI Engine',
      provider: 'gemini',
      model: settings.defaultGeminiModel || DEFAULT_GEMINI_MODEL,
      apiKey: envGeminiKey,
      isFallbackAttempt: false,
    });
  }
  if (attempts.length === 0) {
    throw new Error('No active AI provider or server AI key configured on backend server.');
  }

  let lastErrorMsg = 'Unable to reach AI provider right now.';
  let attemptsUsed = 0;
  const deadlineMs = Date.now() + Math.max(getAiExecutionBudgetMs(), 24_000);

  for (let i = 0; i < attempts.length; i += 1) {
    if (i > 0 && Date.now() >= deadlineMs - 500) break;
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
        attemptsUsed += 1;
        try {
          result = await executeCompletionWithConfig({
            provider: target.provider,
            model: target.model,
            apiKey: target.apiKey,
            baseUrl: target.baseUrl,
            systemInstruction: params.systemInstruction,
            promptText: params.promptText,
            history: params.history,
            imagePart: params.imagePart,
            maxTokens: params.maxTokens ?? 1100,
            timeoutMs: getPerAttemptTimeoutMs(deadlineMs, 22_000),
            historyLimits: params.historyLimits,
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
        attemptsUsed,
      };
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
      if (rawErr.toLowerCase().includes('safety') || rawErr.toLowerCase().includes('blocked')) {
        throw new Error(lastErrorMsg);
      }
    }
  }

  throw new Error(lastErrorMsg);
}

async function processMetaAiJob(entry: StoredJobPayload): Promise<void> {
  const { job, idToken, authUser, payload } = entry;
  const metaCfg = await hydrateMetaAiFriendConfigIfCold(idToken);
  if (!metaCfg.enabled || metaCfg.availability === 'paused') {
    throw new Error(`${metaCfg.displayName || 'Meta AI'} is currently paused by an administrator.`);
  }
  const availGateError = await checkMetaAiAvailabilityGate(metaCfg, {
    uid: authUser.uid,
    email: authUser.email,
    emailVerified: authUser.emailVerified,
    idToken,
  });
  if (availGateError) {
    throw new Error(availGateError);
  }

  const rawMessage = typeof payload.message === 'string' ? payload.message.trim() : '';
  const imagePartParsed =
    typeof payload.imageDataUrl === 'string' && payload.imageDataUrl.trim()
      ? parseDataUrlImage(payload.imageDataUrl)
      : null;
  if (!rawMessage && !imagePartParsed) {
    throw new Error('Prompt message or image is required.');
  }
  if (imagePartParsed && !metaCfg.imageUnderstandingEnabled) {
    throw new Error('Image understanding is currently disabled by admin.');
  }

  const personalityRaw = typeof payload.personality === 'string' ? payload.personality : 'friendly';
  const selectedPersonality =
    META_AI_PERSONALITY_ADDONS[personalityRaw] ? personalityRaw : metaCfg.defaultPersonality || 'friendly';
  const cleanUserName =
    typeof payload.userName === 'string' && payload.userName.trim()
      ? payload.userName.trim().slice(0, 60)
      : authUser.name || '';
  const systemInstruction = [
    META_AI_SYSTEM_INSTRUCTION,
    `Your configured display name in this chat app is "${metaCfg.displayName || 'Meta AI'}".`,
    META_AI_PERSONALITY_ADDONS[selectedPersonality] || META_AI_PERSONALITY_ADDONS.friendly,
    cleanUserName ? `User name: ${cleanUserName}.` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const historyItems = Array.isArray(payload.history)
    ? (payload.history as IncomingHistoryItem[]).slice(-10)
    : [];

  job.status = 'generating';
  job.updatedAtMs = Date.now();
  void persistJobToFirestore(job, idToken);

  const generated = await runAttemptChainWithRetries({
    idToken,
    systemInstruction,
    promptText: rawMessage || 'Describe this image concisely and helpfully.',
    history: historyItems,
    imagePart: imagePartParsed,
    maxTokens: 1200,
  });

  recordMetaAiUsageHit();

  const replyId =
    (job.replyMessageId && job.replyMessageId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120)) ||
    `mai_a_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const replyCreatedAtMs = Date.now();

  await fsCommitDocument({
    relPath: `users/${authUser.uid}/meta_ai_messages/${replyId}`,
    idToken,
    fields: {
      id: { stringValue: replyId },
      role: { stringValue: 'assistant' },
      text: { stringValue: generated.reply.slice(0, 20000) },
      createdAtMs: { integerValue: String(replyCreatedAtMs) },
    },
    requestTimeFields: ['updatedAt'],
  });

  job.replyMessageId = replyId;
  job.replyText = generated.reply;
  job.model = generated.model;
  job.provider = generated.provider;
  job.attempts = generated.attemptsUsed;
  job.status = 'completed';
  job.completedAtMs = Date.now();
  job.updatedAtMs = Date.now();
  job.retryAvailable = false;
  await persistJobToFirestore(job, idToken);
}

async function processSupportAiJob(entry: StoredJobPayload): Promise<void> {
  const { job, idToken, authUser, payload } = entry;
  const rawMessage = typeof payload.message === 'string' ? payload.message.trim() : '';
  const imagePartParsed =
    typeof payload.imageDataUrl === 'string' && payload.imageDataUrl.trim()
      ? parseDataUrlImage(payload.imageDataUrl)
      : null;

  if (!rawMessage && !imagePartParsed) {
    throw new Error('Support message or screenshot is required.');
  }

  const [suppCfgDoc, adminVisDoc, convDoc, appInfoDoc, brandingDoc, kbArticles] = await Promise.all([
    fsGetDoc('app_config/ai_support_config', idToken).catch(() => null),
    fsGetDoc('app_config/admin_visibility', idToken).catch(() => null),
    fsGetDoc(`support_conversations/${authUser.uid}`, idToken).catch(() => null),
    fsGetDoc('app_config/app_info', idToken).catch(() => null),
    fsGetDoc('app_config/branding', idToken).catch(() => null),
    fsRunPublishedKbQuery(idToken).catch(() => []),
  ]);

  if (convDoc && convDoc.handlerMode === 'human_admin') {
    job.status = 'completed';
    job.skippedReason = 'Human Super Admin takeover active.';
    job.completedAtMs = Date.now();
    job.updatedAtMs = Date.now();
    await persistJobToFirestore(job, idToken);
    return;
  }

  const aiSupportEnabled =
    suppCfgDoc?.aiSupportEnabled !== undefined ? Boolean(suppCfgDoc.aiSupportEnabled) : true;
  const autoReplyEnabled =
    suppCfgDoc?.autoReplyEnabled !== undefined ? Boolean(suppCfgDoc.autoReplyEnabled) : true;
  if (!aiSupportEnabled || (!autoReplyEnabled && !payload.forceAi)) {
    job.status = 'completed';
    job.skippedReason = !aiSupportEnabled
      ? 'AI Support disabled by administrator.'
      : 'Automatic Support AI replies paused.';
    job.completedAtMs = Date.now();
    job.updatedAtMs = Date.now();
    await persistJobToFirestore(job, idToken);
    return;
  }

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

  const assistantName =
    typeof suppCfgDoc?.assistantName === 'string' && suppCfgDoc.assistantName.trim()
      ? suppCfgDoc.assistantName.trim().slice(0, 60)
      : 'NEXUS AI SUPPORT';
  const assistantBadge =
    typeof suppCfgDoc?.assistantBadge === 'string' && suppCfgDoc.assistantBadge.trim()
      ? suppCfgDoc.assistantBadge.trim().slice(0, 60)
      : 'Verified AI Assistant';
  const cleanUserName =
    (typeof payload.userName === 'string' && payload.userName.trim()) ||
    authUser.name ||
    'App User';
  const userHandle = typeof payload.userHandle === 'string' ? payload.userHandle.trim() : '';
  const kbContext = buildKnowledgeContextBlock({
    articles: kbArticles,
    appInfo: appInfoDoc,
    branding: brandingDoc,
  });

  const existingMemory = getSupportMemoryForUser(authUser.uid);
  const systemInstruction = `You are ${assistantName} (${assistantBadge}), the official customer & technical support AI assistant for NEXUS CHAT PRO.

STATUS:
- Human Super Admin Online Status: ${adminOnline ? 'ONLINE' : 'OFFLINE (24/7 AI support active)'}.
- Requester Name: ${cleanUserName.slice(0, 60)}.
- Prior Support Turns: ${existingMemory?.turnCount || 0}.

RULES:
1. Answer naturally in the user's language (English, Bengali / বাংলা, or Banglish).
2. Ground answers in the official Knowledge Base & app metadata below; never fabricate fake UI paths or credentials.
3. End with hidden metadata tags:
[MEMORY_FACTS]["up to 2 concise facts"][/MEMORY_FACTS]
[FOLLOWUPS]["short follow-up 1","short follow-up 2"][/FOLLOWUPS]

${kbContext}`;

  job.status = 'generating';
  job.updatedAtMs = Date.now();
  void persistJobToFirestore(job, idToken);

  const historyItems = Array.isArray(payload.history)
    ? (payload.history as IncomingHistoryItem[]).slice(-24)
    : [];

  const generated = await runAttemptChainWithRetries({
    idToken,
    systemInstruction,
    promptText: rawMessage || 'Inspect this support screenshot and assist the user.',
    history: historyItems,
    imagePart: imagePartParsed,
    maxTokens: 1200,
    historyLimits: { turnLimit: 24, maxChars: 1200, maxTotalChars: 14000 },
  });

  const parsed = extractSupportMetadata(generated.reply);
  updateSupportMemoryForUser({
    uid: authUser.uid,
    userName: cleanUserName,
    lastTopic: rawMessage.slice(0, 120),
    newFacts: parsed.memoryFacts,
    turnIncrement: 1,
  });

  const aiNow = Date.now();
  const aiMsgId = `smsg_${aiNow.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  await fsCommitDocument({
    relPath: `support_conversations/${authUser.uid}/messages/${aiMsgId}`,
    idToken,
    fields: {
      id: { stringValue: aiMsgId },
      uid: { stringValue: authUser.uid },
      senderRole: { stringValue: 'ai' },
      senderUid: { stringValue: authUser.uid },
      senderName: { stringValue: assistantName.slice(0, 80) },
      senderBadge: { stringValue: assistantBadge.slice(0, 60) },
      text: { stringValue: parsed.cleanReply.slice(0, 6000) },
      imageDataUrl: { stringValue: '' },
      escalated: { booleanValue: false },
      requestId: { stringValue: '' },
      createdAtMs: { integerValue: String(aiNow) },
    },
    requestTimeFields: ['createdAt'],
  });

  const existingCreatedAt =
    typeof convDoc?.createdAt === 'string' && convDoc.createdAt ? convDoc.createdAt : undefined;
  const convFields: Record<string, FsValue> = {
    uid: { stringValue: authUser.uid },
    userName: { stringValue: cleanUserName.slice(0, 80) },
    userHandle: { stringValue: userHandle.slice(0, 60) },
    userEmail: { stringValue: (authUser.email || '').slice(0, 120) },
    handlerMode: { stringValue: 'ai' },
    activeAdminUid: { stringValue: '' },
    activeAdminName: { stringValue: '' },
    status: { stringValue: 'open' },
    lastMessageText: { stringValue: parsed.cleanReply.slice(0, 480) },
    lastSenderRole: { stringValue: 'ai' },
    unreadForAdmin: { integerValue: String(typeof convDoc?.unreadForAdmin === 'number' ? convDoc.unreadForAdmin : 0) },
    unreadForUser: { integerValue: String((typeof convDoc?.unreadForUser === 'number' ? convDoc.unreadForUser : 0) + 1) },
    createdAtMs: { integerValue: String(typeof convDoc?.createdAtMs === 'number' ? convDoc.createdAtMs : aiNow) },
    updatedAtMs: { integerValue: String(aiNow) },
  };
  if (existingCreatedAt) {
    convFields.createdAt = { timestampValue: existingCreatedAt };
  }
  await fsCommitDocument({
    relPath: `support_conversations/${authUser.uid}`,
    idToken,
    fields: convFields,
    requestTimeFields: existingCreatedAt ? ['updatedAt'] : ['createdAt', 'updatedAt'],
  });

  job.replyMessageId = aiMsgId;
  job.replyText = parsed.cleanReply;
  job.model = generated.model;
  job.provider = generated.provider;
  job.attempts = generated.attemptsUsed;
  job.status = 'completed';
  job.completedAtMs = Date.now();
  job.updatedAtMs = Date.now();
  job.retryAvailable = false;
  await persistJobToFirestore(job, idToken);
}

async function processOfficialAdminReplyJob(entry: StoredJobPayload): Promise<void> {
  const { job, idToken, authUser, payload } = entry;
  const chatId = typeof payload.chatId === 'string' ? payload.chatId.trim().slice(0, 160) : '';
  const targetMessageId =
    typeof payload.targetMessageId === 'string' ? payload.targetMessageId.trim().slice(0, 120) : '';
  const userMessage = typeof payload.message === 'string' ? payload.message.trim().slice(0, 4000) : '';
  const adminUid = typeof payload.adminUid === 'string' ? payload.adminUid.trim() : '';

  if (!chatId || !userMessage || !adminUid) {
    throw new Error('chatId, adminUid, and message are required for Official Admin AI reply.');
  }

  const [cfgDoc, visDoc, presDoc, chatStateDoc, kbArticles, appInfoDoc, brandingDoc] =
    await Promise.all([
      fsGetDoc('app_config/admin_ai_reply_config', idToken).catch(() => null),
      fsGetDoc('app_config/admin_visibility', idToken).catch(() => null),
      fsGetDoc(`presence/${adminUid}`, idToken).catch(() => null),
      fsGetDoc(`chats/${chatId}/ai_replies/state`, idToken).catch(() => null),
      fsRunPublishedKbQuery(idToken).catch(() => []),
      fsGetDoc('app_config/app_info', idToken).catch(() => null),
      fsGetDoc('app_config/branding', idToken).catch(() => null),
    ]);

  const effectiveCfg = {
    ...OFFICIAL_ADMIN_DEFAULT_CONFIG,
    ...(cfgDoc || {}),
  };

  if (!effectiveCfg.enabled || effectiveCfg.mode === 'manual') {
    job.status = 'completed';
    job.skippedReason = 'Manual Mode active — AI auto-reply disabled for Official Admin chats.';
    job.completedAtMs = Date.now();
    job.updatedAtMs = Date.now();
    await persistJobToFirestore(job, idToken);
    return;
  }

  if (chatStateDoc && chatStateDoc.aiPaused === true) {
    job.status = 'completed';
    job.skippedReason = 'AI auto-reply is paused for this conversation (Human takeover active).';
    job.completedAtMs = Date.now();
    job.updatedAtMs = Date.now();
    await persistJobToFirestore(job, idToken);
    return;
  }

  const adminOnline =
    presDoc?.online === true &&
    typeof presDoc.lastActiveAtMs === 'number' &&
    Date.now() - presDoc.lastActiveAtMs < ONLINE_GRACE_WINDOW_MS;

  if (effectiveCfg.mode === 'auto' && adminOnline && !effectiveCfg.replyWhenOnline) {
    job.status = 'completed';
    job.skippedReason = 'Official Admin Ankon Costa is currently online.';
    job.completedAtMs = Date.now();
    job.updatedAtMs = Date.now();
    await persistJobToFirestore(job, idToken);
    return;
  }

  // Cooldown anti-flood check per chat
  const cooldownMs = Math.max(2, Number(effectiveCfg.cooldownSec) || 5) * 1000;
  const lastAiReplyAtMs =
    typeof chatStateDoc?.lastAiReplyAtMs === 'number' ? chatStateDoc.lastAiReplyAtMs : 0;
  if (lastAiReplyAtMs > 0 && Date.now() - lastAiReplyAtMs < cooldownMs) {
    await sleepAbortable(Math.min(4000, cooldownMs - (Date.now() - lastAiReplyAtMs)));
  }

  const adminDisplayName =
    (typeof visDoc?.superAdminDisplayName === 'string' && visDoc.superAdminDisplayName.trim()) ||
    'Ankon Costa';
  const assistantLabel =
    (typeof effectiveCfg.assistantLabel === 'string' && effectiveCfg.assistantLabel.trim()) ||
    'Nexus Admin AI Assistant';
  const languageDirective =
    effectiveCfg.languageMode === 'bn'
      ? 'Always reply in clear natural Bengali (বাংলা).'
      : effectiveCfg.languageMode === 'banglish'
        ? 'Reply naturally in warm Banglish.'
        : effectiveCfg.languageMode === 'en'
          ? 'Always reply in clear natural English.'
          : 'Automatically match the sender language (English, Bengali / বাংলা, or Banglish).';
  const personalityDirective =
    effectiveCfg.personality === 'funny'
      ? 'Keep a clever, warm, lighthearted touch while being genuinely helpful.'
      : effectiveCfg.personality === 'professional'
        ? 'Keep responses concise, polite, structured, and executive.'
        : 'Keep responses warm, friendly, empathetic, and clear.';

  const kbContext = buildKnowledgeContextBlock({
    articles: kbArticles,
    appInfo: appInfoDoc,
    branding: brandingDoc,
  });

  const systemInstruction = `You are "${assistantLabel}", the official AI Auto-Reply assistant representing ${adminDisplayName} (Official Nexus Admin of NEXUS CHAT PRO) inside a 1:1 private chat thread.

HONESTY & DISCLOSURE:
- Never pretend to be a live typing human if asked directly; politely identify yourself as ${assistantLabel} helping ${adminDisplayName} (${adminOnline ? 'online, AI-assisted mode active' : 'currently offline / away'}).
- Do not fabricate fake actions, promises, payments, or account changes. If a request needs personal human verification or admin action (e.g. account unlocks, payment approvals, custom VIP requests), politely tell the user you have logged their message for ${adminDisplayName} to review personally when online.

STYLE:
- ${languageDirective}
- ${personalityDirective}
- Sender Name: ${authUser.name || 'Friend'}
- Offline Greeting context: "${String(effectiveCfg.offlineGreeting || '').slice(0, 240)}"
${effectiveCfg.customSystemPrompt ? `\nADMIN CUSTOM INSTRUCTIONS:\n${String(effectiveCfg.customSystemPrompt).slice(0, 600)}` : ''}

${kbContext}`;

  job.status = 'generating';
  job.updatedAtMs = Date.now();
  void persistJobToFirestore(job, idToken);

  const historyItems = Array.isArray(payload.history)
    ? (payload.history as IncomingHistoryItem[]).slice(-10)
    : [];

  const generated = await runAttemptChainWithRetries({
    idToken,
    systemInstruction,
    promptText: userMessage,
    history: historyItems,
    maxTokens: 700,
    historyLimits: { turnLimit: 10, maxChars: 900, maxTotalChars: 6500 },
  });

  const replyId = `ai_rep_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const replyCreatedAtMs = Date.now();

  await fsCommitDocument({
    relPath: `chats/${chatId}/ai_replies/${replyId}`,
    idToken,
    fields: {
      id: { stringValue: replyId },
      chatId: { stringValue: chatId },
      senderId: { stringValue: adminUid },
      senderName: { stringValue: `${adminDisplayName} • AI` },
      text: { stringValue: generated.reply.slice(0, 6000) },
      aiGenerated: { booleanValue: true },
      assistantLabel: { stringValue: assistantLabel.slice(0, 64) },
      aiJobId: { stringValue: job.id },
      replyToMessageId: { stringValue: targetMessageId },
      createdAtMs: { integerValue: String(replyCreatedAtMs) },
      updatedAtMs: { integerValue: String(replyCreatedAtMs) },
    },
    requestTimeFields: ['createdAt', 'updatedAt'],
  });

  await fsCommitDocument({
    relPath: `chats/${chatId}/ai_replies/state`,
    idToken,
    fields: {
      chatId: { stringValue: chatId },
      aiPaused: { booleanValue: false },
      humanTakeover: { booleanValue: false },
      lastAiReplyAtMs: { integerValue: String(replyCreatedAtMs) },
      updatedAtMs: { integerValue: String(replyCreatedAtMs) },
    },
    requestTimeFields: ['updatedAt'],
  });

  job.replyMessageId = replyId;
  job.replyText = generated.reply;
  job.model = generated.model;
  job.provider = generated.provider;
  job.attempts = generated.attemptsUsed;
  job.status = 'completed';
  job.completedAtMs = Date.now();
  job.updatedAtMs = Date.now();
  job.retryAvailable = false;
  await persistJobToFirestore(job, idToken);
}

async function runBackgroundAiJob(jobId: string): Promise<void> {
  const entry = jobMemoryStore.get(jobId);
  if (!entry) return;
  const { job, idToken } = entry;

  job.status = 'processing';
  job.updatedAtMs = Date.now();
  await persistJobToFirestore(job, idToken);

  try {
    if (job.kind === 'meta_ai') {
      await processMetaAiJob(entry);
    } else if (job.kind === 'support_ai') {
      await processSupportAiJob(entry);
    } else if (job.kind === 'official_admin_reply') {
      await processOfficialAdminReplyJob(entry);
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Background AI job failed.';
    job.status = 'failed';
    job.retryAvailable = true;
    job.error = rawMsg.slice(0, 380);
    job.updatedAtMs = Date.now();
    await persistJobToFirestore(job, idToken);
  }
}

async function hydrateJobEntryFromFirestore(params: {
  jobId: string;
  authUser: StoredJobPayload['authUser'];
  idToken: string;
  fallbackPayload?: Record<string, unknown>;
}): Promise<StoredJobPayload | null> {
  const fsDoc = await fsGetDoc(`users/${params.authUser.uid}/ai_jobs/${params.jobId}`, params.idToken).catch(
    () => null
  );
  if (!fsDoc) return null;

  const rawKind = fsDoc.kind;
  const kind: ServerAiJobKind =
    rawKind === 'support_ai' || rawKind === 'official_admin_reply' ? rawKind : 'meta_ai';
  const rawStatus = fsDoc.status;
  const status: ServerAiJobStatus =
    rawStatus === 'pending' ||
    rawStatus === 'processing' ||
    rawStatus === 'generating' ||
    rawStatus === 'completed' ||
    rawStatus === 'failed' ||
    rawStatus === 'retry_available'
      ? rawStatus
      : 'failed';

  const job: ServerAiJobRecord = {
    id: typeof fsDoc.id === 'string' && fsDoc.id ? fsDoc.id : params.jobId,
    clientRequestId:
      typeof fsDoc.clientRequestId === 'string' && fsDoc.clientRequestId
        ? fsDoc.clientRequestId
        : params.jobId,
    uid: params.authUser.uid,
    kind,
    status,
    chatId: typeof fsDoc.chatId === 'string' ? fsDoc.chatId : undefined,
    targetMessageId: typeof fsDoc.targetMessageId === 'string' ? fsDoc.targetMessageId : undefined,
    replyMessageId: typeof fsDoc.replyMessageId === 'string' ? fsDoc.replyMessageId : undefined,
    promptPreview: typeof fsDoc.promptPreview === 'string' ? fsDoc.promptPreview : '',
    replyText: typeof fsDoc.replyText === 'string' ? fsDoc.replyText : undefined,
    error: typeof fsDoc.error === 'string' ? fsDoc.error : undefined,
    retryAvailable: Boolean(fsDoc.retryAvailable),
    skippedReason: typeof fsDoc.skippedReason === 'string' ? fsDoc.skippedReason : undefined,
    model: typeof fsDoc.model === 'string' ? fsDoc.model : undefined,
    provider:
      fsDoc.provider === 'gemini' || fsDoc.provider === 'openai' || fsDoc.provider === 'compatible'
        ? fsDoc.provider
        : undefined,
    attempts: typeof fsDoc.attempts === 'number' ? fsDoc.attempts : 0,
    createdAtMs: typeof fsDoc.createdAtMs === 'number' ? fsDoc.createdAtMs : Date.now(),
    updatedAtMs: typeof fsDoc.updatedAtMs === 'number' ? fsDoc.updatedAtMs : Date.now(),
    completedAtMs: typeof fsDoc.completedAtMs === 'number' ? fsDoc.completedAtMs : undefined,
  };

  let savedPayload: Record<string, unknown> = {};
  if (typeof fsDoc.payloadJson === 'string' && fsDoc.payloadJson.trim()) {
    try {
      const parsed = JSON.parse(fsDoc.payloadJson);
      if (parsed && typeof parsed === 'object') {
        savedPayload = parsed as Record<string, unknown>;
      }
    } catch {
      savedPayload = {};
    }
  }

  const cleanFallback = sanitizeJobPayload(params.fallbackPayload, 280_000);
  const mergedPayload: Record<string, unknown> = {
    ...cleanFallback,
    ...savedPayload,
  };
  if (typeof cleanFallback.imageDataUrl === 'string' && !mergedPayload.imageDataUrl) {
    mergedPayload.imageDataUrl = cleanFallback.imageDataUrl;
  }
  if (!mergedPayload.message && job.promptPreview && job.promptPreview !== '[Image Prompt]') {
    mergedPayload.message = job.promptPreview;
  }
  if (!mergedPayload.chatId && job.chatId) {
    mergedPayload.chatId = job.chatId;
  }
  if (!mergedPayload.targetMessageId && job.targetMessageId) {
    mergedPayload.targetMessageId = job.targetMessageId;
  }

  const hydrated: StoredJobPayload = {
    job,
    idToken: params.idToken,
    authUser: params.authUser,
    payload: mergedPayload,
  };
  pruneMemoryJobs();
  jobMemoryStore.set(job.id, hydrated);
  if (job.clientRequestId) {
    clientRequestIndex.set(`${job.uid}::${job.clientRequestId}`, job.id);
  }
  scheduleJobsDiskSave();
  return hydrated;
}

export function registerAiJobRoutes(app: Application): void {
  ensureJobsLoaded();

  // Submit detached background AI job (survives screen navigation / page close / offline admin phone)
  app.post('/api/ai/jobs', async (req: Request, res: Response) => {
    ensureJobsLoaded();
    let authUser: { uid: string; email?: string; name?: string; emailVerified?: boolean };
    let idToken = '';
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const body = (req.body || {}) as {
      clientRequestId?: string;
      kind?: ServerAiJobKind;
      payload?: Record<string, unknown>;
    };

    const kind = body.kind;
    if (kind !== 'meta_ai' && kind !== 'support_ai' && kind !== 'official_admin_reply') {
      res.status(400).json({ error: 'Invalid AI job kind.' });
      return;
    }

    const clientRequestId =
      typeof body.clientRequestId === 'string' && body.clientRequestId.trim()
        ? body.clientRequestId.trim().slice(0, 120)
        : `creq_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

    const dedupeKey = `${authUser.uid}::${clientRequestId}`;
    const existingId = clientRequestIndex.get(dedupeKey);
    if (existingId && jobMemoryStore.has(existingId)) {
      res.json({ ok: true, deduplicated: true, job: jobMemoryStore.get(existingId)!.job });
      return;
    }

    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};

    if (kind === 'meta_ai') {
      const hasImage = typeof payload.imageDataUrl === 'string' && payload.imageDataUrl.trim().length > 0;
      const quotaGate = await enforceAndRecordAiQuota({
        uid: authUser.uid,
        email: authUser.email || '',
        idToken,
        kind: hasImage ? 'image' : 'text',
      });
      if (!quotaGate.allowed) {
        res.status(quotaGate.status || 429).json({
          error: quotaGate.error || 'AI usage quota reached for your current plan.',
          code: 'PLAN_QUOTA_EXCEEDED',
        });
        return;
      }
    }

    const now = Date.now();
    const jobId = `job_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const rawMsg = typeof payload.message === 'string' ? payload.message.trim() : '';

    const job: ServerAiJobRecord = {
      id: jobId,
      clientRequestId,
      uid: authUser.uid,
      kind,
      status: 'pending',
      chatId: typeof payload.chatId === 'string' ? payload.chatId.slice(0, 160) : undefined,
      targetMessageId:
        typeof payload.targetMessageId === 'string' ? payload.targetMessageId.slice(0, 120) : undefined,
      promptPreview: (rawMsg || '[Image Prompt]').slice(0, 140),
      retryAvailable: false,
      attempts: 0,
      createdAtMs: now,
      updatedAtMs: now,
    };

    pruneMemoryJobs();
    jobMemoryStore.set(jobId, {
      job,
      idToken,
      authUser: {
        uid: authUser.uid,
        email: authUser.email || '',
        name: authUser.name || '',
        emailVerified: Boolean(authUser.emailVerified),
      },
      payload,
    });
    clientRequestIndex.set(dedupeKey, jobId);

    // Best-effort initial write so user's onSnapshot immediately sees 'pending'
    await persistJobToFirestore(job, idToken, payload);

    // Detached background execution
    setImmediate(() => {
      void runBackgroundAiJob(jobId);
    });

    res.json({ ok: true, job });
  });

  app.get('/api/ai/jobs', async (req: Request, res: Response) => {
    ensureJobsLoaded();
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const list = Array.from(jobMemoryStore.values())
        .filter((e) => e.job.uid === authUser.uid)
        .map((e) => e.job)
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        .slice(0, 40);
      res.json({ ok: true, jobs: list });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.get('/api/ai/jobs/:jobId', async (req: Request, res: Response) => {
    ensureJobsLoaded();
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const jobId = String(req.params.jobId || '').trim();
      const mem = jobMemoryStore.get(jobId);
      if (mem && mem.job.uid === authUser.uid) {
        res.json({ ok: true, job: mem.job });
        return;
      }
      const fsDoc = await fsGetDoc(`users/${authUser.uid}/ai_jobs/${jobId}`, idToken).catch(() => null);
      if (!fsDoc) {
        res.status(404).json({ error: 'AI job not found.' });
        return;
      }
      res.json({ ok: true, job: fsDoc });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/ai/jobs/:jobId/retry', async (req: Request, res: Response) => {
    ensureJobsLoaded();
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const freshToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const jobId = String(req.params.jobId || '').trim();
      const body = (req.body || {}) as {
        kind?: ServerAiJobKind;
        fallbackPayload?: Record<string, unknown>;
      };
      const fallbackPayload =
        body.fallbackPayload && typeof body.fallbackPayload === 'object' ? body.fallbackPayload : undefined;

      const authSummary: StoredJobPayload['authUser'] = {
        uid: authUser.uid,
        email: authUser.email || '',
        name: (authUser as { name?: string }).name || '',
        emailVerified: Boolean(authUser.emailVerified),
      };

      let entry = jobMemoryStore.get(jobId);
      if (entry && entry.job.uid !== authUser.uid) {
        entry = undefined;
      }

      if (!entry) {
        entry =
          (await hydrateJobEntryFromFirestore({
            jobId,
            authUser: authSummary,
            idToken: freshToken,
            fallbackPayload,
          })) || undefined;
      }

      if (!entry && fallbackPayload) {
        const fallbackMsg =
          typeof fallbackPayload.message === 'string' ? fallbackPayload.message.trim() : '';
        const fallbackImg =
          typeof fallbackPayload.imageDataUrl === 'string' ? fallbackPayload.imageDataUrl.trim() : '';
        const fallbackKind: ServerAiJobKind =
          body.kind === 'support_ai' || body.kind === 'official_admin_reply'
            ? body.kind
            : 'meta_ai';
        if (fallbackMsg || fallbackImg) {
          const now = Date.now();
          const recoveredJob: ServerAiJobRecord = {
            id: jobId,
            clientRequestId: `retry_${jobId}`.slice(0, 120),
            uid: authUser.uid,
            kind: fallbackKind,
            status: 'pending',
            chatId: typeof fallbackPayload.chatId === 'string' ? fallbackPayload.chatId.slice(0, 160) : undefined,
            targetMessageId:
              typeof fallbackPayload.targetMessageId === 'string'
                ? fallbackPayload.targetMessageId.slice(0, 120)
                : undefined,
            promptPreview: (fallbackMsg || '[Image Prompt]').slice(0, 140),
            retryAvailable: false,
            attempts: 0,
            createdAtMs: now,
            updatedAtMs: now,
          };
          entry = {
            job: recoveredJob,
            idToken: freshToken,
            authUser: authSummary,
            payload: sanitizeJobPayload(fallbackPayload, 280_000),
          };
          pruneMemoryJobs();
          jobMemoryStore.set(jobId, entry);
        }
      }

      if (!entry) {
        res.status(200).json({
          ok: false,
          expired: true,
          error: 'This previous AI request expired. Please send your message again.',
        });
        return;
      }

      if (fallbackPayload) {
        const cleanFallback = sanitizeJobPayload(fallbackPayload, 280_000);
        if (!entry.payload.message && cleanFallback.message) {
          entry.payload.message = cleanFallback.message;
        }
        if (!entry.payload.imageDataUrl && cleanFallback.imageDataUrl) {
          entry.payload.imageDataUrl = cleanFallback.imageDataUrl;
        }
        if (!Array.isArray(entry.payload.history) && Array.isArray(cleanFallback.history)) {
          entry.payload.history = cleanFallback.history;
        }
      }

      if (entry.job.status === 'completed') {
        res.json({ ok: true, alreadyCompleted: true, job: entry.job });
        return;
      }

      if (
        (entry.job.status === 'processing' || entry.job.status === 'generating') &&
        Date.now() - entry.job.updatedAtMs < 45_000
      ) {
        res.json({ ok: true, alreadyRunning: true, job: entry.job });
        return;
      }

      const hasPromptText =
        typeof entry.payload.message === 'string' && entry.payload.message.trim().length > 0;
      const hasImageBytes =
        typeof entry.payload.imageDataUrl === 'string' && entry.payload.imageDataUrl.trim().length > 0;
      if (!hasPromptText && !hasImageBytes) {
        entry.job.status = 'failed';
        entry.job.retryAvailable = false;
        entry.job.error = 'Original attachment expired after server restart. Please resend your message.';
        entry.job.updatedAtMs = Date.now();
        await persistJobToFirestore(entry.job, freshToken, entry.payload);
        res.json({ ok: true, expired: true, job: entry.job });
        return;
      }

      entry.idToken = freshToken;
      entry.job.status = 'pending';
      entry.job.error = undefined;
      entry.job.retryAvailable = false;
      entry.job.updatedAtMs = Date.now();
      await persistJobToFirestore(entry.job, freshToken, entry.payload);
      setImmediate(() => {
        void runBackgroundAiJob(jobId);
      });
      res.json({ ok: true, job: entry.job });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.get('/api/admin/ai/jobs', async (req: Request, res: Response) => {
    ensureJobsLoaded();
    try {
      await verifyAdminAccess(req);
      const jobs = Array.from(jobMemoryStore.values())
        .map((e) => e.job)
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        .slice(0, 80);
      res.json({ ok: true, jobs });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      res.status(msg.startsWith('FORBIDDEN') ? 403 : 401).json({ error: msg });
    }
  });

  // Official Admin AI Auto-Reply Config
  app.get('/api/ai/official-admin-config', async (req: Request, res: Response) => {
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const docData = await fsGetDoc('app_config/admin_ai_reply_config', idToken).catch(() => null);
      res.json({
        ok: true,
        config: {
          ...OFFICIAL_ADMIN_DEFAULT_CONFIG,
          ...(docData || {}),
        },
      });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/admin/ai/official-admin-config', async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminAccess(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const prev = await fsGetDoc('app_config/admin_ai_reply_config', admin.idToken).catch(() => null);
      const merged = {
        ...OFFICIAL_ADMIN_DEFAULT_CONFIG,
        ...(prev || {}),
        enabled: typeof body.enabled === 'boolean' ? body.enabled : (prev?.enabled as boolean | undefined) ?? true,
        mode:
          body.mode === 'auto' || body.mode === 'always_on' || body.mode === 'manual'
            ? body.mode
            : (prev?.mode as 'auto' | 'always_on' | 'manual' | undefined) || 'auto',
        replyWhenOnline:
          typeof body.replyWhenOnline === 'boolean'
            ? body.replyWhenOnline
            : Boolean(prev?.replyWhenOnline),
        discloseAiIdentity:
          typeof body.discloseAiIdentity === 'boolean'
            ? body.discloseAiIdentity
            : (prev?.discloseAiIdentity as boolean | undefined) ?? true,
        autoPauseOnHumanReply:
          typeof body.autoPauseOnHumanReply === 'boolean'
            ? body.autoPauseOnHumanReply
            : (prev?.autoPauseOnHumanReply as boolean | undefined) ?? true,
        assistantLabel:
          typeof body.assistantLabel === 'string' && body.assistantLabel.trim()
            ? body.assistantLabel.trim().slice(0, 64)
            : (typeof prev?.assistantLabel === 'string' && prev.assistantLabel) ||
              OFFICIAL_ADMIN_DEFAULT_CONFIG.assistantLabel,
        autoWelcomeMessage:
          typeof body.autoWelcomeMessage === 'string'
            ? body.autoWelcomeMessage.trim().slice(0, 400)
            : (typeof prev?.autoWelcomeMessage === 'string' && prev.autoWelcomeMessage) ||
              OFFICIAL_ADMIN_DEFAULT_CONFIG.autoWelcomeMessage,
        offlineGreeting:
          typeof body.offlineGreeting === 'string'
            ? body.offlineGreeting.trim().slice(0, 400)
            : (typeof prev?.offlineGreeting === 'string' && prev.offlineGreeting) ||
              OFFICIAL_ADMIN_DEFAULT_CONFIG.offlineGreeting,
        personality:
          body.personality === 'professional' || body.personality === 'friendly' || body.personality === 'funny'
            ? body.personality
            : (prev?.personality as 'professional' | 'friendly' | 'funny' | undefined) || 'friendly',
        languageMode:
          body.languageMode === 'auto' || body.languageMode === 'en' || body.languageMode === 'bn' || body.languageMode === 'banglish'
            ? body.languageMode
            : (prev?.languageMode as 'auto' | 'en' | 'bn' | 'banglish' | undefined) || 'auto',
        customSystemPrompt:
          typeof body.customSystemPrompt === 'string'
            ? body.customSystemPrompt.trim().slice(0, 800)
            : typeof prev?.customSystemPrompt === 'string'
              ? prev.customSystemPrompt
              : '',
        cooldownSec:
          typeof body.cooldownSec === 'number' && Number.isFinite(body.cooldownSec)
            ? Math.max(2, Math.min(120, Math.round(body.cooldownSec)))
            : typeof prev?.cooldownSec === 'number'
              ? prev.cooldownSec
              : 5,
        updatedAtMs: Date.now(),
        updatedByUid: admin.uid,
      };

      const fields: Record<string, FsValue> = {};
      for (const [k, v] of Object.entries(merged)) {
        const fv = toFsValue(v);
        if (fv) fields[k] = fv;
      }
      await fsCommitDocument({
        relPath: 'app_config/admin_ai_reply_config',
        idToken: admin.idToken,
        fields,
        requestTimeFields: ['updatedAt'],
      });
      res.json({ ok: true, config: merged });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save config';
      res.status(msg.startsWith('FORBIDDEN') ? 403 : 400).json({ error: msg });
    }
  });

  // App Guide Grounded AI Q&A
  app.post('/api/ai/guide/ask', async (req: Request, res: Response) => {
    let idToken = '';
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    if (isAi360EmergencyShutdown() || !isAi360ModuleEnabled('smartAssistant')) {
      res.status(503).json({ error: 'AI App Guide is currently paused by an administrator.' });
      return;
    }
    const guideDoc = await fsGetDoc('app_config/app_guide_config', idToken).catch(() => null);
    if (guideDoc && guideDoc.enabled === false) {
      res.status(503).json({ error: 'AI App Guide is currently disabled in Admin Settings.' });
      return;
    }

    const body = (req.body || {}) as {
      question?: string;
      language?: 'auto' | 'en' | 'bn' | 'banglish';
      catalogSummary?: string;
    };
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 2000) : '';
    if (!question) {
      res.status(400).json({ error: 'Please enter a question about NEXUS CHAT PRO.' });
      return;
    }

    const langRule =
      body.language === 'bn'
        ? 'Respond exclusively in clear natural Bengali (বাংলা).'
        : body.language === 'banglish'
          ? 'Respond in friendly, easy-to-read Banglish.'
          : body.language === 'en'
            ? 'Respond clearly in English.'
            : 'Automatically match the language of the question (English, Bengali / বাংলা, or Banglish).';

    const catalogText =
      typeof body.catalogSummary === 'string' && body.catalogSummary.trim()
        ? body.catalogSummary.trim().slice(0, 6000)
        : '';

    const systemInstruction = `You are the Official Interactive App Guide for NEXUS CHAT PRO.

STRICT ACCURACY & GROUNDING RULES:
1. ${langRule}
2. ONLY reference real screens, tabs, settings, and features listed in VERIFIED APP ROUTES & GUIDES below.
3. NEVER invent menus, buttons, or paths that do not exist.
4. Distinguish accurately between Web/PWA browser behavior and Android APK capabilities when relevant (e.g., Bluetooth & Wi-Fi Direct Offline Nearby Chat works natively on Android APK; browsers use WebAuthn Google Password Manager passkeys and standard online features).
5. If a known guide ID from the catalog matches the user's question, include EXACTLY ONE tag at the very end: [GUIDE_ID]exact_guide_id[/GUIDE_ID].

VERIFIED APP ROUTES & GUIDES:
${catalogText}`;

    try {
      loadRuntimeStore();
      syncSettingsFromConfigs(false);
      const generated = await runAttemptChainWithRetries({
        idToken,
        systemInstruction,
        promptText: question,
        history: [],
        maxTokens: 750,
      });

      let reply = generated.reply;
      let suggestedGuideId: string | undefined;
      const match = reply.match(/\[GUIDE_ID\]([a-z0-9_-]+)\[\/GUIDE_ID\]/i);
      if (match) {
        suggestedGuideId = match[1].trim();
        reply = reply.replace(/\[GUIDE_ID\][a-z0-9_-]+\[\/GUIDE_ID\]/gi, '').trim();
      }

      res.json({
        ok: true,
        reply,
        suggestedGuideId,
        model: generated.model,
        provider: generated.provider,
      });
    } catch (err) {
      const msg = extractHumanReadableErrorMessage(
        err instanceof Error ? err.message : 'Unable to reach Guide AI right now.'
      );
      res.status(502).json({ error: msg });
    }
  });
}
