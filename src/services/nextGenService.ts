import { auth } from '../firebase';
import { ApiClientError, apiFetch, parseApiJson, resolveApiBaseUrl } from './apiClient';
import {
  PresenceStatusMode,
  ScheduledMessageRecord,
} from '../types';
import { sendChatMessage } from './chatService';

export interface TranslationLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
}

export const TRANSLATION_LANGUAGES: TranslationLanguageOption[] = [
  { code: 'bn', label: 'Bangla', nativeLabel: 'বাংলা' },
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ur', label: 'Urdu', nativeLabel: 'اردو' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español' },
  { code: 'fr', label: 'French', nativeLabel: 'Français' },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch' },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語' },
];

export const PRESENCE_MODES: Array<{
  id: PresenceStatusMode;
  label: string;
  description: string;
  dotColor: string;
}> = [
  { id: 'online', label: 'Online', description: 'Active and visible to contacts', dotColor: '#25D366' },
  { id: 'busy', label: 'Busy', description: 'Show Busy badge while active', dotColor: '#F59E0B' },
  { id: 'away', label: 'Away', description: 'Appear temporarily away', dotColor: '#38BDF8' },
  { id: 'invisible', label: 'Invisible', description: 'Hide Online & Last Seen from everyone', dotColor: '#64748B' },
];

// ============================================================
// 01. NEXUS AI COMPANION
// ============================================================
export type AiCompanionMode = 'reply_suggestions' | 'write_assist' | 'rewrite' | 'summarize';

export async function fetchAiCompanion(params: {
  mode: AiCompanionMode;
  text?: string;
  tone?: 'natural' | 'friendly' | 'professional' | 'concise' | 'funny';
  language?: string;
  privacyAuthorized?: boolean;
  conversationContext?: Array<{ sender: string; text: string }>;
  lastReceivedMessage?: { sender: string; text: string; type?: string };
  conversationType?: 'direct' | 'group';
  conversationName?: string;
}): Promise<{ text?: string; suggestions?: string[]; model?: string }> {
  try {
    const res = await apiFetch('/api/ai/companion', {
      method: 'POST',
      withAuth: true,
      timeoutMs: 34_000,
      body: JSON.stringify(params),
    });
    return await parseApiJson<{ text?: string; suggestions?: string[]; model?: string }>(
      res,
      'AI Companion request failed.'
    );
  } catch (err) {
    const status = err instanceof ApiClientError ? err.status : 0;
    const message = err instanceof Error ? err.message : 'AI Companion request failed.';
    console.error('[AI Companion Error]', {
      mode: params.mode,
      status,
      message,
      baseUrlSource: resolveApiBaseUrl().source,
    });
    throw err;
  }
}

const quickReplyCache = new Map<string, string[]>();

export async function fetchQuickReplySuggestions(params: {
  chatId: string;
  messageId: string;
  lastReceivedMessage: { sender: string; text: string; type?: string };
  precedingContext?: Array<{ sender: string; text: string }>;
  conversationType?: 'direct' | 'group';
  conversationName?: string;
  language?: string;
  forceRefresh?: boolean;
}): Promise<string[]> {
  const cacheKey = `${params.chatId}::${params.messageId}::${params.language || 'Auto'}`;
  if (!params.forceRefresh) {
    const cached = quickReplyCache.get(cacheKey);
    if (cached && cached.length > 0) return cached;
  }

  const res = await fetchAiCompanion({
    mode: 'reply_suggestions',
    tone: 'natural',
    language: params.language || 'Auto',
    privacyAuthorized: true,
    lastReceivedMessage: params.lastReceivedMessage,
    conversationContext: params.precedingContext,
    conversationType: params.conversationType,
    conversationName: params.conversationName,
  });

  const clean = Array.isArray(res.suggestions)
    ? Array.from(new Set(res.suggestions.map((s) => s.trim()).filter(Boolean))).slice(0, 3)
    : [];

  if (clean.length > 0) {
    if (quickReplyCache.size >= 80) {
      const oldest = quickReplyCache.keys().next().value;
      if (oldest) quickReplyCache.delete(oldest);
    }
    quickReplyCache.set(cacheKey, clean);
  }
  return clean;
}

// ============================================================
// 03. INSTANT MESSAGE TRANSLATOR (ORIGINALS UNCHANGED)
// ============================================================
const translationCache = new Map<string, { translatedText: string; detectedSourceLang: string; targetLang: string }>();

export async function translateMessageText(params: {
  cacheKey?: string;
  text: string;
  targetLang: string;
  sourceLang?: string;
}): Promise<{ translatedText: string; detectedSourceLang: string; targetLang: string }> {
  const fullKey = params.cacheKey
    ? `${params.cacheKey}::${params.targetLang}`
    : `${params.text.slice(0, 64)}::${params.targetLang}`;
  const hit = translationCache.get(fullKey);
  if (hit) return hit;

  try {
    const res = await apiFetch('/api/ai/translate', {
      method: 'POST',
      withAuth: true,
      timeoutMs: 32_000,
      body: JSON.stringify({
        text: params.text,
        targetLang: params.targetLang,
        sourceLang: params.sourceLang || 'auto',
      }),
    });
    const payload = await parseApiJson<{
      translatedText?: string;
      detectedSourceLang?: string;
      targetLang?: string;
    }>(res, 'Unable to translate message.');
    if (!payload.translatedText) {
      throw new ApiClientError('Translation returned empty text.', { status: res.status || 502 });
    }
    const out = {
      translatedText: payload.translatedText,
      detectedSourceLang: payload.detectedSourceLang || 'Auto',
      targetLang: payload.targetLang || params.targetLang,
    };
    if (translationCache.size > 200) {
      const first = translationCache.keys().next().value;
      if (first) translationCache.delete(first);
    }
    translationCache.set(fullKey, out);
    return out;
  } catch (err) {
    console.error('[AI Translate Error]', {
      status: err instanceof ApiClientError ? err.status : 0,
      message: err instanceof Error ? err.message : String(err),
      baseUrlSource: resolveApiBaseUrl().source,
    });
    throw err;
  }
}

// ============================================================
// 04. VOICE TO TEXT TRANSCRIPTION
// ============================================================
const VOICE_TRANSCRIPT_CACHE_PREFIX = 'cwf_vtt_cache_v1_';

export function getCachedVoiceTranscript(messageId: string): { text: string; detectedLanguage: string } | null {
  try {
    const raw = localStorage.getItem(`${VOICE_TRANSCRIPT_CACHE_PREFIX}${messageId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { text?: string; detectedLanguage?: string };
    if (parsed && typeof parsed.text === 'string' && parsed.text.trim()) {
      return {
        text: parsed.text,
        detectedLanguage: parsed.detectedLanguage || 'Auto',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function transcribeVoiceAudio(params: {
  messageId: string;
  mediaUrl: string;
  mimeType?: string;
}): Promise<{ text: string; detectedLanguage: string }> {
  const cached = getCachedVoiceTranscript(params.messageId);
  if (cached) return cached;

  const isDataUri = params.mediaUrl.startsWith('data:');
  try {
    const res = await apiFetch('/api/ai/transcribe', {
      method: 'POST',
      withAuth: true,
      timeoutMs: 42_000,
      body: JSON.stringify(
        isDataUri
          ? { audioDataUrl: params.mediaUrl, mimeType: params.mimeType }
          : { audioUrl: params.mediaUrl, mimeType: params.mimeType }
      ),
    });
    const payload = await parseApiJson<{
      text?: string;
      detectedLanguage?: string;
    }>(res, 'Voice transcription failed.');
    if (!payload.text) {
      throw new ApiClientError('Voice transcription returned empty text.', {
        status: res.status || 502,
      });
    }
    const result = {
      text: payload.text,
      detectedLanguage: payload.detectedLanguage || 'Auto',
    };
    try {
      localStorage.setItem(`${VOICE_TRANSCRIPT_CACHE_PREFIX}${params.messageId}`, JSON.stringify(result));
    } catch {
      // ignore storage limits
    }
    return result;
  } catch (err) {
    console.error('[AI Transcribe Error]', {
      status: err instanceof ApiClientError ? err.status : 0,
      message: err instanceof Error ? err.message : String(err),
      baseUrlSource: resolveApiBaseUrl().source,
    });
    throw err;
  }
}

// ============================================================
// 05. SCHEDULED MESSAGES ENGINE
// ============================================================
export async function fetchScheduledMessages(
  chatId?: string,
  options?: { silent?: boolean }
): Promise<ScheduledMessageRecord[]> {
  const url = chatId
    ? `/api/scheduled-messages?chatId=${encodeURIComponent(chatId)}`
    : '/api/scheduled-messages';
  const res = await apiFetch(url, {
    method: 'GET',
    withAuth: true,
    json: false,
    silent: options?.silent,
    retryOnNetworkError: true,
  });
  const payload = await parseApiJson<{ items?: ScheduledMessageRecord[] }>(
    res,
    'Failed to load scheduled messages.'
  );
  return Array.isArray(payload.items) ? payload.items : [];
}

export async function createScheduledMessage(input: {
  chatId: string;
  chatName: string;
  isGroup: boolean;
  recipientUid?: string;
  participantIds: string[];
  senderName: string;
  senderAvatarUrl?: string;
  text: string;
  scheduledAtMs: number;
}): Promise<ScheduledMessageRecord> {
  const res = await apiFetch('/api/scheduled-messages', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(input),
  });
  const payload = await parseApiJson<{ item?: ScheduledMessageRecord }>(
    res,
    'Failed to schedule message.'
  );
  if (!payload.item) throw new Error('Failed to schedule message.');
  return payload.item;
}

export async function updateScheduledMessage(
  id: string,
  patch: { text?: string; scheduledAtMs?: number }
): Promise<ScheduledMessageRecord> {
  const res = await apiFetch(`/api/scheduled-messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    withAuth: true,
    body: JSON.stringify(patch),
  });
  const payload = await parseApiJson<{ item?: ScheduledMessageRecord }>(
    res,
    'Failed to update scheduled message.'
  );
  if (!payload.item) throw new Error('Failed to update scheduled message.');
  return payload.item;
}

export async function cancelScheduledMessage(id: string): Promise<void> {
  const res = await apiFetch(`/api/scheduled-messages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    withAuth: true,
    json: false,
  });
  await parseApiJson<{ ok?: boolean }>(res, 'Failed to cancel scheduled message.');
}

let flushingScheduled = false;
let scheduledFailureCount = 0;
let scheduledBackoffUntilMs = 0;

export async function deliverDueScheduledMessages(): Promise<number> {
  if (flushingScheduled || !auth.currentUser) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  if (Date.now() < scheduledBackoffUntilMs) return 0;
  flushingScheduled = true;
  let deliveredCount = 0;
  try {
    const list = await fetchScheduledMessages(undefined, { silent: true });
    scheduledFailureCount = 0;
    scheduledBackoffUntilMs = 0;
    const now = Date.now();
    const due = list.filter((item) => (item.status === 'due' || item.status === 'scheduled') && item.scheduledAtMs <= now);
    for (const item of due) {
      const claimRes = await apiFetch(`/api/scheduled-messages/${encodeURIComponent(item.id)}/claim`, {
        method: 'POST',
        withAuth: true,
        json: false,
        silent: true,
      });
      const claimData = (await claimRes.json().catch(() => ({}))) as {
        claimed?: boolean;
        deterministicMessageId?: string;
        item?: ScheduledMessageRecord;
      };
      if (!claimRes.ok || !claimData.claimed || !claimData.item) continue;

      const deterministicId = claimData.deterministicMessageId || `sched_${item.id}`;
      try {
        const sentId = await sendChatMessage({
          chatId: item.chatId,
          isGroup: item.isGroup,
          senderUid: auth.currentUser.uid,
          senderName: item.senderName,
          senderAvatarUrl: item.senderAvatarUrl,
          chatName: item.chatName,
          recipientUid: item.recipientUid,
          participantIds: item.participantIds,
          text: item.text,
          type: 'text',
          clientMsgId: deterministicId,
        });
        await apiFetch(`/api/scheduled-messages/${encodeURIComponent(item.id)}/confirm`, {
          method: 'POST',
          withAuth: true,
          body: JSON.stringify({ success: true, deliveredMessageId: sentId }),
        });
        deliveredCount += 1;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Delivery retry pending';
        const alreadyExists =
          errMsg.toLowerCase().includes('already-exists') ||
          errMsg.toLowerCase().includes('already exists');
        if (alreadyExists) {
          await apiFetch(`/api/scheduled-messages/${encodeURIComponent(item.id)}/confirm`, {
            method: 'POST',
            withAuth: true,
            body: JSON.stringify({ success: true, deliveredMessageId: deterministicId }),
          }).catch(() => {});
          deliveredCount += 1;
        } else {
          await apiFetch(`/api/scheduled-messages/${encodeURIComponent(item.id)}/confirm`, {
            method: 'POST',
            withAuth: true,
            body: JSON.stringify({
              success: false,
              error: errMsg,
            }),
          }).catch(() => {});
        }
      }
    }
  } catch {
    scheduledFailureCount = Math.min(scheduledFailureCount + 1, 5);
    const delayMs = Math.min(20_000 * Math.pow(2, scheduledFailureCount - 1), 300_000);
    scheduledBackoffUntilMs = Date.now() + delayMs;
    // Non-fatal background check
  } finally {
    flushingScheduled = false;
  }
  return deliveredCount;
}

// ============================================================
// 09. PRIVATE CHAT VAULT CRYPTOGRAPHIC PIN (PBKDF2-HMAC-SHA256)
// ============================================================
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function derivePinDigest(pin: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(pin.trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export async function hashVaultPin(pin: string): Promise<{ pinHash: string; pinSalt: string }> {
  const clean = pin.trim();
  if (!/^\d{4,12}$/.test(clean)) {
    throw new Error('Vault PIN must be 4 to 12 digits.');
  }
  const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
  const pinSalt = bytesToHex(saltBytes);
  const pinHash = await derivePinDigest(clean, pinSalt);
  return { pinHash, pinSalt };
}

export async function verifyVaultPin(
  pin: string,
  pinSalt: string | undefined,
  expectedHash: string | undefined
): Promise<boolean> {
  if (!pinSalt || !expectedHash) return false;
  const candidate = await derivePinDigest(pin.trim(), pinSalt);
  if (candidate.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i += 1) {
    diff |= candidate.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

// ============================================================
// 10. NEXUS CONNECT QR TOKEN REVOCATION & REGENERATION
// ============================================================
export interface MyQrTokenState {
  uid: string;
  version: number;
  revokedAll: boolean;
  suspendedByAdmin: boolean;
  token: string;
  updatedAtMs: number;
}

export async function fetchMyQrToken(): Promise<MyQrTokenState> {
  const res = await apiFetch('/api/qr/my-token', { method: 'GET', withAuth: true, json: false });
  const payload = await parseApiJson<Partial<MyQrTokenState>>(res, 'Failed to fetch QR status.');
  if (!payload.token) throw new Error('Failed to fetch QR status.');
  return payload as MyQrTokenState;
}

export async function regenerateMyQrToken(): Promise<MyQrTokenState> {
  const res = await apiFetch('/api/qr/regenerate', { method: 'POST', withAuth: true, json: false });
  const payload = await parseApiJson<Partial<MyQrTokenState>>(res, 'Failed to regenerate QR token.');
  if (!payload.token) throw new Error('Failed to regenerate QR token.');
  return payload as MyQrTokenState;
}

export async function revokeMyQrToken(): Promise<MyQrTokenState> {
  const res = await apiFetch('/api/qr/revoke', { method: 'POST', withAuth: true, json: false });
  const payload = await parseApiJson<Partial<MyQrTokenState>>(res, 'Failed to revoke QR token.');
  if (!payload.token) throw new Error('Failed to revoke QR token.');
  return payload as MyQrTokenState;
}

export async function performAdminQrUserAction(
  targetUid: string,
  action: 'revoke' | 'regenerate' | 'suspend' | 'unsuspend'
): Promise<void> {
  const res = await apiFetch('/api/qr/admin/user-action', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ targetUid, action }),
  });
  await parseApiJson<{ ok?: boolean }>(res, 'Admin QR action failed.');
}

// ============================================================
// ADMIN NEXT-GEN OVERVIEW, LIMITS & ERROR LOGS
// ============================================================
export interface NextGenAdminOverview {
  limits: {
    aiCompanionDailyLimit: number;
    translatorDailyLimit: number;
    voiceToTextDailyLimit: number;
    scheduledMessagesDailyLimit: number;
    voiceToTextMaxMb: number;
    aiCompanionEnabled: boolean;
    translatorEnabled: boolean;
    voiceToTextEnabled: boolean;
    scheduledMessagesEnabled: boolean;
  };
  usage: {
    dateKey: string;
    totals: Record<string, number>;
    perUser: Record<string, Record<string, number>>;
  };
  userControls: Array<{
    uid: string;
    email?: string;
    displayName?: string;
    aiSuspended?: boolean;
    nextGenSuspended?: boolean;
    reason?: string;
    updatedAtMs: number;
  }>;
  qrTokenCount: number;
  revokedQrCount: number;
  scheduledPendingCount: number;
  scheduledSentCount: number;
  errors: Array<{
    id: string;
    tsMs: number;
    feature: string;
    code: string;
    message: string;
    uid?: string;
  }>;
}

export async function fetchNextGenAdminOverview(): Promise<NextGenAdminOverview> {
  const res = await apiFetch('/api/admin/nextgen/overview', {
    method: 'GET',
    withAuth: true,
    json: false,
  });
  return parseApiJson<NextGenAdminOverview>(res, 'Failed to load Next-Gen overview.');
}

export async function saveNextGenAdminConfig(limits: NextGenAdminOverview['limits']): Promise<void> {
  const res = await apiFetch('/api/admin/nextgen/config', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ limits }),
  });
  await parseApiJson<{ ok?: boolean }>(res, 'Failed to save Next-Gen limits.');
}

export async function performNextGenAdminUserAction(
  targetUid: string,
  action: 'suspend_ai' | 'unsuspend_ai' | 'suspend_all' | 'unsuspend_all',
  reason?: string
): Promise<void> {
  const res = await apiFetch('/api/admin/nextgen/user-action', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ targetUid, action, reason }),
  });
  await parseApiJson<{ ok?: boolean }>(res, 'Failed to update user restriction.');
}

export async function clearNextGenAdminErrors(): Promise<void> {
  const res = await apiFetch('/api/admin/nextgen/clear-errors', {
    method: 'POST',
    withAuth: true,
    json: false,
  });
  await parseApiJson<{ ok?: boolean }>(res, 'Failed to clear error logs.');
}
