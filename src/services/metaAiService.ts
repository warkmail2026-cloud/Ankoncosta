import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { ApiClientError, apiFetch, parseApiJson, resolveApiBaseUrl } from './apiClient';
import {
  DEFAULT_META_AI_FRIEND_CONFIG,
  MetaAiFriendConfig,
  MetaAiPersonalityId,
} from '../types';

export const META_AI_CONTACT_ID = 'meta_ai_assistant';

export interface MetaAiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imageDataUrl?: string;
  createdAtMs: number;
  error?: boolean;
}

export interface MetaAiStarterPrompt {
  id: string;
  label: string;
  prompt: string;
}

export const META_AI_PERSONALITIES: Array<{
  id: MetaAiPersonalityId;
  label: string;
  emoji: string;
  hint: string;
}> = [
  { id: 'friendly', label: 'Friendly', emoji: '✨', hint: 'Warm, caring & natural bilingual friend' },
  { id: 'professional', label: 'Professional', emoji: '💼', hint: 'Structured, concise & clear' },
  { id: 'funny', label: 'Funny', emoji: '😄', hint: 'Witty banter & playful humor' },
  { id: 'poetic', label: 'Poetic', emoji: '🌸', hint: 'Expressive & thoughtful phrasing' },
  { id: 'study_buddy', label: 'Study Buddy', emoji: '📚', hint: 'Step-by-step tutor & quiz partner' },
];

export const META_AI_STARTER_PROMPTS: MetaAiStarterPrompt[] = [
  {
    id: 'explain_topic',
    label: 'Explain a topic simply',
    prompt: 'Explain how Wi-Fi works in 4 simple bullet points.',
  },
  {
    id: 'bangla_reply',
    label: 'বাংলায় লিখুন (Bengali)',
    prompt: 'বন্ধুকে জন্মদিনের একটি সুন্দর ও আন্তরিক শুভেচ্ছা বার্তা বাংলায় লিখে দাও।',
  },
  {
    id: 'polish_msg',
    label: 'Polish a message',
    prompt: 'Rewrite this politely and clearly: "Hey, running 15 mins late, will join soon."',
  },
  {
    id: 'brainstorm',
    label: 'Plan & brainstorm ideas',
    prompt: 'Give me 5 quick and healthy 10-minute breakfast ideas.',
  },
];

function getStorageKey(uid: string): string {
  return `cwf_meta_ai_history_${uid || 'guest'}`;
}

export function loadMetaAiHistory(uid: string): MetaAiMessage[] {
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is MetaAiMessage =>
          Boolean(m && typeof m === 'object' && typeof m.id === 'string' && typeof m.text === 'string')
      )
      .slice(-80);
  } catch {
    return [];
  }
}

export function saveMetaAiHistory(uid: string, messages: MetaAiMessage[]): void {
  try {
    const compact = messages.slice(-80).map((m, idx, arr) => {
      if (idx < arr.length - 4 && m.imageDataUrl) {
        return { ...m, imageDataUrl: undefined };
      }
      return m;
    });
    localStorage.setItem(getStorageKey(uid), JSON.stringify(compact));
  } catch {
    try {
      const textOnly = messages.slice(-40).map(({ imageDataUrl: _img, ...rest }) => rest);
      localStorage.setItem(getStorageKey(uid), JSON.stringify(textOnly));
    } catch {
      // Ignore storage errors in private browsing
    }
  }
}

export function clearMetaAiHistory(uid: string): void {
  try {
    localStorage.removeItem(getStorageKey(uid));
  } catch {
    // Ignore storage errors
  }
}

function getDeletedKey(uid: string): string {
  return `cwf_nexus_ai_deleted_${uid || 'guest'}`;
}

export function isMetaAiDeletedLocally(uid: string): boolean {
  try {
    return localStorage.getItem(getDeletedKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function setMetaAiDeletedLocally(uid: string, deleted: boolean): void {
  try {
    if (deleted) {
      localStorage.setItem(getDeletedKey(uid), '1');
    } else {
      localStorage.removeItem(getDeletedKey(uid));
    }
  } catch {
    // Ignore storage errors
  }
}

// ---------- FIRESTORE SYNC FOR META AI CHAT HISTORY ----------

export function subscribeMetaAiMessages(
  uid: string,
  onUpdate: (messages: MetaAiMessage[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (!uid) return () => {};
  const q = query(
    collection(db, 'users', uid, 'meta_ai_messages'),
    orderBy('createdAtMs', 'asc'),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: MetaAiMessage[] = snap.docs
        .map((d) => {
          const data = d.data() as Partial<MetaAiMessage>;
          return {
            id: typeof data.id === 'string' ? data.id : d.id,
            role: (data.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
            text: typeof data.text === 'string' ? data.text : '',
            imageDataUrl: typeof data.imageDataUrl === 'string' ? data.imageDataUrl : undefined,
            createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : Date.now(),
          };
        })
        .filter((m) => m.text.length > 0 || Boolean(m.imageDataUrl));
      onUpdate(items);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveMetaAiMessageToFirestore(uid: string, message: MetaAiMessage): Promise<void> {
  if (!uid || !message.id || message.error) return;
  const safeImage =
    message.imageDataUrl && message.imageDataUrl.length <= 340_000 ? message.imageDataUrl : undefined;
  const payload: Record<string, unknown> = {
    id: message.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
    role: message.role,
    text: message.text.slice(0, 20_000),
    createdAtMs: message.createdAtMs || Date.now(),
    updatedAt: serverTimestamp(),
  };
  if (safeImage) {
    payload.imageDataUrl = safeImage;
  }
  await setDoc(doc(db, 'users', uid, 'meta_ai_messages', String(payload.id)), payload, { merge: true });
}

export async function deleteMetaAiMessageInFirestore(uid: string, msgId: string): Promise<void> {
  if (!uid || !msgId) return;
  await deleteDoc(doc(db, 'users', uid, 'meta_ai_messages', msgId));
}

export async function clearMetaAiMessagesInFirestore(
  uid: string,
  messageIds: string[]
): Promise<void> {
  if (!uid || messageIds.length === 0) return;
  const chunks: string[][] = [];
  for (let i = 0; i < messageIds.length; i += 400) {
    chunks.push(messageIds.slice(i, i + 400));
  }
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    chunk.forEach((id) => {
      batch.delete(doc(db, 'users', uid, 'meta_ai_messages', id));
    });
    await batch.commit();
  }
}

// ---------- META AI FRIEND CONFIG (ADMIN SYNCED) ----------

export function subscribeMetaAiFriendConfig(
  onUpdate: (cfg: MetaAiFriendConfig) => void
): () => void {
  const ref = doc(db, 'app_config', 'meta_ai_friend');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_META_AI_FRIEND_CONFIG);
        return;
      }
      onUpdate({
        ...DEFAULT_META_AI_FRIEND_CONFIG,
        ...(snap.data() as Partial<MetaAiFriendConfig>),
      });
    },
    () => {
      // Fallback gracefully if listener is offline
    }
  );
}

export async function fetchMetaAiFriendConfig(): Promise<MetaAiFriendConfig> {
  try {
    const res = await apiFetch('/api/ai/meta-config', {
      method: 'GET',
      withAuth: true,
      silent: true,
      timeoutMs: 12_000,
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      config?: Partial<MetaAiFriendConfig>;
    };
    if (res.ok && data.config) {
      return {
        ...DEFAULT_META_AI_FRIEND_CONFIG,
        ...data.config,
      };
    }
  } catch {
    // Fallback to default config
  }
  return DEFAULT_META_AI_FRIEND_CONFIG;
}

export async function adminSaveMetaAiFriendConfig(
  patch: Partial<MetaAiFriendConfig>
): Promise<MetaAiFriendConfig> {
  const res = await apiFetch('/api/admin/ai/meta-config', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 15_000,
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    config?: MetaAiFriendConfig;
    error?: string;
  };
  if (!res.ok || !data.config) {
    throw new ApiClientError(data.error || 'Failed to save Meta AI Friend settings.', {
      status: res.status,
    });
  }
  return {
    ...DEFAULT_META_AI_FRIEND_CONFIG,
    ...data.config,
  };
}

export interface MetaAiStreamMeta {
  model?: string;
  provider?: 'gemini' | 'openai' | 'compatible';
  configLabel?: string;
  usedFallback?: boolean;
}

export interface MetaAiChatResult extends MetaAiStreamMeta {
  reply: string;
  createdAtMs: number;
  latencyMs?: number;
  ttftMs?: number;
}

const MAX_CLIENT_HISTORY_TURNS = 8;
const MAX_CLIENT_TURN_CHARS = 1000;
const MAX_CLIENT_TOTAL_CHARS = 5000;

function buildCompactHistory(history: MetaAiMessage[]): Array<{ role: 'user' | 'assistant'; text: string }> {
  const slice = history
    .filter((m) => !m.error && m.text.trim().length > 0)
    .slice(-MAX_CLIENT_HISTORY_TURNS);

  const selected: Array<{ role: 'user' | 'assistant'; text: string }> = [];
  let total = 0;
  for (let i = slice.length - 1; i >= 0; i -= 1) {
    const trimmed = slice[i].text.slice(0, MAX_CLIENT_TURN_CHARS);
    if (total + trimmed.length > MAX_CLIENT_TOTAL_CHARS && selected.length > 0) {
      break;
    }
    total += trimmed.length;
    selected.push({ role: slice[i].role, text: trimmed });
  }
  return selected.reverse();
}

export function sanitizeAiErrorMessage(raw: unknown, status: number): string {
  const fallback = `Meta AI is temporarily busy (${status || 503}). Please tap Retry.`;
  if (!raw) return fallback;
  let current =
    typeof raw === 'string'
      ? raw.trim()
      : typeof raw === 'object'
        ? (() => {
            const obj = raw as Record<string, unknown>;
            if (typeof obj.message === 'string') return obj.message.trim();
            if (obj.error && typeof obj.error === 'object') {
              const inner = obj.error as Record<string, unknown>;
              if (typeof inner.message === 'string') return inner.message.trim();
            }
            if (typeof obj.error === 'string') return obj.error.trim();
            try {
              return JSON.stringify(obj);
            } catch {
              return '';
            }
          })()
        : String(raw).trim();

  for (let i = 0; i < 5; i += 1) {
    const idx = current.indexOf('{');
    if (idx !== -1 && (idx === 0 || current.slice(0, idx).includes('HTTP') || current.slice(0, idx).includes('error'))) {
      const slice = current.slice(idx);
      try {
        const parsed = JSON.parse(slice) as Record<string, unknown>;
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
        const msgMatches = Array.from(
          slice.matchAll(/\\?"message\\?"\s*:\s*\\?"((?:[^"\\]|\\.)*)/g)
        );
        if (msgMatches.length > 0) {
          const deepest = msgMatches[msgMatches.length - 1][1]
            .replace(/\\n/g, ' ')
            .replace(/\\"/g, '"')
            .trim();
          if (deepest) {
            current = deepest;
            continue;
          }
        }
        break;
      }
    }
    break;
  }

  const lower = current.toLowerCase();
  if (
    lower.includes('vite_api_base_url') ||
    lower.includes('backend api url') ||
    lower.includes('authentication wall') ||
    lower.includes('html page instead of an api response') ||
    lower.includes('appear to be offline') ||
    lower.includes('cannot reach the backend') ||
    lower.includes('request timed out') ||
    lower.includes('netlify') ||
    lower.includes('gemini_api_key') ||
    lower.includes('not configured')
  ) {
    return current.slice(0, 280);
  }
  if (
    status === 503 ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('spikes in demand')
  ) {
    return 'The AI model is experiencing temporary high demand right now. Please tap Retry in a moment.';
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return 'AI rate limit reached right now. Please wait a few seconds and tap Retry.';
  }
  if (lower.includes('api_key') || lower.includes('unauthorized') || lower.includes('permission_denied')) {
    return 'AI service credentials need attention. Please contact an administrator.';
  }
  if (current.includes('{') || current.includes('}') || current.includes('"error"') || current.includes('"code"')) {
    return fallback;
  }
  return current.slice(0, 240) || fallback;
}

export async function sendMetaAiChatMessageStream(params: {
  message: string;
  history: MetaAiMessage[];
  imageDataUrl?: string;
  userName?: string;
  toneMode?: 'default' | 'funny';
  personality?: MetaAiPersonalityId;
  signal?: AbortSignal;
  onMeta?: (meta: MetaAiStreamMeta) => void;
  onDelta: (deltaText: string) => void;
}): Promise<MetaAiChatResult> {
  const cleanHistory = buildCompactHistory(params.history);
  let receivedAnyDelta = false;

  const fallbackToNonStreaming = async (reason: unknown): Promise<MetaAiChatResult> => {
    console.warn('[Meta AI] Stream fallback to /api/ai/chat:', {
      reason: reason instanceof Error ? reason.message : String(reason),
      baseUrlSource: resolveApiBaseUrl().source,
    });
    const res = await sendMetaAiChatMessage({
      message: params.message,
      history: params.history,
      imageDataUrl: params.imageDataUrl,
      userName: params.userName,
      toneMode: params.toneMode,
      personality: params.personality,
      signal: params.signal,
    });
    params.onMeta?.({
      model: res.model,
      provider: res.provider,
      configLabel: res.configLabel,
      usedFallback: res.usedFallback,
    });
    params.onDelta(res.reply);
    return res;
  };

  try {
    const response = await apiFetch('/api/ai/chat/stream', {
      method: 'POST',
      withAuth: true,
      timeoutMs: 32_000,
      signal: params.signal,
      headers: {
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        message: params.message,
        history: cleanHistory,
        imageDataUrl: params.imageDataUrl,
        userName: params.userName,
        toneMode: params.toneMode || (params.personality === 'funny' ? 'funny' : 'default'),
        personality: params.personality || (params.toneMode === 'funny' ? 'funny' : 'friendly'),
      }),
    });

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!response.ok || !contentType.includes('text/event-stream')) {
      const rawText = await response.text().catch(() => '');
      let data: {
        reply?: string;
        error?: unknown;
        aiDisabled?: boolean;
        createdAtMs?: number;
        model?: string;
        provider?: 'gemini' | 'openai' | 'compatible';
        configLabel?: string;
        usedFallback?: boolean;
      } = {};
      try {
        if (rawText) {
          data = JSON.parse(rawText) as typeof data;
        }
      } catch {
        // Non-JSON or truncated JSON response
      }

      if (response.ok && data.reply) {
        params.onMeta?.({
          model: data.model,
          provider: data.provider,
          configLabel: data.configLabel,
          usedFallback: data.usedFallback,
        });
        params.onDelta(data.reply);
        return {
          reply: data.reply,
          createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : Date.now(),
          model: data.model,
          provider: data.provider,
          configLabel: data.configLabel,
          usedFallback: data.usedFallback,
        };
      }

      const canFallback =
        !data.aiDisabled &&
        response.status !== 401 &&
        response.status !== 403 &&
        (response.status === 404 || response.status >= 500 || response.ok);

      if (canFallback) {
        return await fallbackToNonStreaming(`HTTP ${response.status}`);
      }

      const err = new ApiClientError(sanitizeAiErrorMessage(data.error ?? rawText, response.status), {
        status: response.status,
      });
      if (data.aiDisabled) {
        (err as Error & { aiDisabled?: boolean }).aiDisabled = true;
      }
      throw err;
    }

    const reader = response.body?.getReader();
    if (!reader) {
      return await fallbackToNonStreaming('Streaming response body is unavailable');
    }

    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let accumulatedReply = '';
    let finalMeta: MetaAiStreamMeta = {};
    let finalCreatedAtMs = Date.now();
    let finalLatencyMs: number | undefined;
    let finalTtftMs: number | undefined;
    let timedOut = false;

    const streamAbort = new AbortController();
    let watchdogTimer = window.setTimeout(() => {
      timedOut = true;
      streamAbort.abort();
      void reader.cancel().catch(() => {});
    }, 30_000);

    const resetWatchdog = () => {
      window.clearTimeout(watchdogTimer);
      watchdogTimer = window.setTimeout(() => {
        timedOut = true;
        streamAbort.abort();
        void reader.cancel().catch(() => {});
      }, 30_000);
    };

    const processFrame = (rawFrame: string) => {
      const trimmed = rawFrame.trim();
      if (!trimmed || trimmed.startsWith(':')) return;
      let eventName = 'message';
      const dataLines: string[] = [];

      for (const line of trimmed.split(/\r?\n/)) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }

      if (dataLines.length === 0) return;
      const payloadStr = dataLines.join('\n');
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(payloadStr) as Record<string, unknown>;
      } catch {
        return;
      }

      if (eventName === 'delta') {
        const delta = typeof payload.text === 'string' ? payload.text : '';
        if (delta) {
          receivedAnyDelta = true;
          accumulatedReply += delta;
          params.onDelta(delta);
        }
        return;
      }

      if (eventName === 'meta') {
        finalMeta = {
          model: typeof payload.model === 'string' ? payload.model : finalMeta.model,
          provider:
            payload.provider === 'gemini' ||
            payload.provider === 'openai' ||
            payload.provider === 'compatible'
              ? payload.provider
              : finalMeta.provider,
          configLabel:
            typeof payload.configLabel === 'string' ? payload.configLabel : finalMeta.configLabel,
          usedFallback:
            typeof payload.usedFallback === 'boolean'
              ? payload.usedFallback
              : finalMeta.usedFallback,
        };
        params.onMeta?.(finalMeta);
        return;
      }

      if (eventName === 'done') {
        if (typeof payload.createdAtMs === 'number') finalCreatedAtMs = payload.createdAtMs;
        if (typeof payload.latencyMs === 'number') finalLatencyMs = payload.latencyMs;
        if (typeof payload.ttftMs === 'number') finalTtftMs = payload.ttftMs;
        finalMeta = {
          model: typeof payload.model === 'string' ? payload.model : finalMeta.model,
          provider:
            payload.provider === 'gemini' ||
            payload.provider === 'openai' ||
            payload.provider === 'compatible'
              ? payload.provider
              : finalMeta.provider,
          configLabel:
            typeof payload.configLabel === 'string' ? payload.configLabel : finalMeta.configLabel,
          usedFallback:
            typeof payload.usedFallback === 'boolean'
              ? payload.usedFallback
              : finalMeta.usedFallback,
        };
        return;
      }

      if (eventName === 'error') {
        const err = new Error(
          typeof payload.error === 'string'
            ? sanitizeAiErrorMessage(payload.error, 502)
            : 'Unable to reach Meta AI right now.'
        );
        if (payload.aiDisabled) {
          (err as Error & { aiDisabled?: boolean }).aiDisabled = true;
        }
        throw err;
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        resetWatchdog();
        buffer += decoder.decode(value, { stream: true });

        let scanFrom = 0;
        while (true) {
          const lfIdx = buffer.indexOf('\n\n', scanFrom);
          const crlfIdx = buffer.indexOf('\r\n\r\n', scanFrom);
          let sepIndex = -1;
          let sepLen = 2;
          if (lfIdx !== -1 && (crlfIdx === -1 || lfIdx < crlfIdx)) {
            sepIndex = lfIdx;
            sepLen = 2;
          } else if (crlfIdx !== -1) {
            sepIndex = crlfIdx;
            sepLen = 4;
          }
          if (sepIndex === -1) break;
          const frame = buffer.slice(scanFrom, sepIndex);
          scanFrom = sepIndex + sepLen;
          processFrame(frame);
        }
        if (scanFrom > 0) {
          buffer = buffer.slice(scanFrom);
        }
      }

      if (timedOut && !accumulatedReply.trim()) {
        throw new Error('Connection timed out waiting for AI response. Please tap Retry.');
      }

      if (buffer.trim()) {
        processFrame(buffer);
      }

      if (!accumulatedReply.trim()) {
        throw new Error('Meta AI returned an empty response.');
      }

      return {
        reply: accumulatedReply,
        createdAtMs: finalCreatedAtMs,
        latencyMs: finalLatencyMs,
        ttftMs: finalTtftMs,
        ...finalMeta,
      };
    } finally {
      window.clearTimeout(watchdogTimer);
    }
  } catch (err) {
    const isAbort =
      params.signal?.aborted || (err instanceof Error && err.name === 'AbortError');
    const isDisabled = Boolean((err as { aiDisabled?: boolean })?.aiDisabled);
    const isAuthError =
      err instanceof ApiClientError && (err.status === 401 || err.status === 403);
    const isHtmlOrConfigError =
      err instanceof ApiClientError && (err.isHtmlFallback || err.isConfigMissing);

    if (
      !receivedAnyDelta &&
      !isAbort &&
      !isDisabled &&
      !isAuthError &&
      !isHtmlOrConfigError
    ) {
      return await fallbackToNonStreaming(err);
    }
    throw err;
  }
}

export async function sendMetaAiChatMessage(params: {
  message: string;
  history: MetaAiMessage[];
  imageDataUrl?: string;
  userName?: string;
  toneMode?: 'default' | 'funny';
  personality?: MetaAiPersonalityId;
  signal?: AbortSignal;
}): Promise<MetaAiChatResult> {
  const cleanHistory = buildCompactHistory(params.history);

  const response = await apiFetch('/api/ai/chat', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 32_000,
    signal: params.signal,
    body: JSON.stringify({
      message: params.message,
      history: cleanHistory,
      imageDataUrl: params.imageDataUrl,
      userName: params.userName,
      toneMode: params.toneMode || (params.personality === 'funny' ? 'funny' : 'default'),
      personality: params.personality || (params.toneMode === 'funny' ? 'funny' : 'friendly'),
    }),
  });

  const data = await parseApiJson<{
    reply?: string;
    error?: string;
    aiDisabled?: boolean;
    createdAtMs?: number;
    model?: string;
    provider?: 'gemini' | 'openai' | 'compatible';
    configLabel?: string;
    usedFallback?: boolean;
  }>(response, 'Meta AI request failed.').catch((err) => {
    if (err instanceof ApiClientError) {
      throw new ApiClientError(sanitizeAiErrorMessage(err.message, err.status), {
        status: err.status,
        isTimeout: err.isTimeout,
        isNetworkError: err.isNetworkError,
        isHtmlFallback: err.isHtmlFallback,
        isConfigMissing: err.isConfigMissing,
      });
    }
    throw err;
  });

  if (!data.reply) {
    const err = new ApiClientError(sanitizeAiErrorMessage(data.error, response.status), {
      status: response.status,
    });
    if (data.aiDisabled) {
      (err as Error & { aiDisabled?: boolean }).aiDisabled = true;
    }
    throw err;
  }

  return {
    reply: data.reply,
    createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : Date.now(),
    model: data.model,
    provider: data.provider,
    configLabel: data.configLabel,
    usedFallback: data.usedFallback,
  };
}
