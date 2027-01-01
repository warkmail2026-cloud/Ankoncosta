import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { apiFetch, parseApiJson } from './apiClient';
import {
  AiJobKind,
  AiJobRecord,
  AppGuideConfig,
  AppGuideLanguage,
  DEFAULT_APP_GUIDE_CONFIG,
  DEFAULT_OFFICIAL_ADMIN_AI_CONFIG,
  OfficialAdminAiConfig,
  OfficialAdminChatAiState,
} from '../types';

export function makeClientRequestId(prefix = 'ai'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function submitBackgroundAiJob(params: {
  kind: AiJobKind;
  clientRequestId?: string;
  payload: Record<string, unknown>;
}): Promise<AiJobRecord> {
  const res = await apiFetch('/api/ai/jobs', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 14_000,
    body: JSON.stringify({
      kind: params.kind,
      clientRequestId: params.clientRequestId || makeClientRequestId(params.kind),
      payload: params.payload,
    }),
  });
  const data = await parseApiJson<{ ok?: boolean; job?: AiJobRecord; error?: string }>(
    res,
    'Unable to queue AI job.'
  );
  if (!data.job) {
    throw new Error(data.error || 'Failed to queue background AI job.');
  }
  return data.job;
}

export async function retryBackgroundAiJob(
  jobId: string,
  options?: {
    kind?: AiJobKind;
    fallbackPayload?: Record<string, unknown>;
  }
): Promise<AiJobRecord> {
  const res = await apiFetch(`/api/ai/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    withAuth: true,
    timeoutMs: 14_000,
    body: JSON.stringify({
      ...(options?.kind ? { kind: options.kind } : {}),
      ...(options?.fallbackPayload ? { fallbackPayload: options.fallbackPayload } : {}),
    }),
  });
  const data = await parseApiJson<{ ok?: boolean; expired?: boolean; job?: AiJobRecord; error?: string }>(
    res,
    'Unable to retry AI job.'
  );
  if (!data.job) {
    throw new Error(data.error || 'Retry failed.');
  }
  return data.job;
}

export function subscribeUserAiJobs(
  uid: string,
  onUpdate: (jobs: AiJobRecord[]) => void
): () => void {
  if (!uid) return () => {};
  const q = query(
    collection(db, 'users', uid, 'ai_jobs'),
    orderBy('updatedAtMs', 'desc'),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: AiJobRecord[] = snap.docs
        .map((d) => {
          const data = d.data() as Partial<AiJobRecord>;
          return {
            id: typeof data.id === 'string' ? data.id : d.id,
            clientRequestId: typeof data.clientRequestId === 'string' ? data.clientRequestId : d.id,
            uid: typeof data.uid === 'string' ? data.uid : uid,
            kind: (data.kind || 'meta_ai') as AiJobKind,
            status: (data.status || 'pending') as AiJobRecord['status'],
            chatId: typeof data.chatId === 'string' ? data.chatId : undefined,
            targetMessageId:
              typeof data.targetMessageId === 'string' ? data.targetMessageId : undefined,
            replyMessageId:
              typeof data.replyMessageId === 'string' ? data.replyMessageId : undefined,
            promptPreview: typeof data.promptPreview === 'string' ? data.promptPreview : '',
            replyText: typeof data.replyText === 'string' ? data.replyText : undefined,
            error: typeof data.error === 'string' ? data.error : undefined,
            retryAvailable: Boolean(data.retryAvailable),
            skippedReason: typeof data.skippedReason === 'string' ? data.skippedReason : undefined,
            model: typeof data.model === 'string' ? data.model : undefined,
            provider: data.provider,
            attempts: typeof data.attempts === 'number' ? data.attempts : 0,
            createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : 0,
            updatedAtMs: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : 0,
            completedAtMs: typeof data.completedAtMs === 'number' ? data.completedAtMs : undefined,
          };
        })
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onUpdate(items);
    },
    () => {
      // Ignore offline errors cleanly
    }
  );
}

export function subscribeOfficialAdminAiConfig(
  onUpdate: (cfg: OfficialAdminAiConfig) => void
): () => void {
  const ref = doc(db, 'app_config', 'admin_ai_reply_config');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate({ ...DEFAULT_OFFICIAL_ADMIN_AI_CONFIG });
        return;
      }
      onUpdate({
        ...DEFAULT_OFFICIAL_ADMIN_AI_CONFIG,
        ...(snap.data() as Partial<OfficialAdminAiConfig>),
      });
    },
    () => {
      onUpdate({ ...DEFAULT_OFFICIAL_ADMIN_AI_CONFIG });
    }
  );
}

export async function saveOfficialAdminAiConfig(
  patch: Partial<OfficialAdminAiConfig>
): Promise<OfficialAdminAiConfig> {
  const res = await apiFetch('/api/admin/ai/official-admin-config', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 14_000,
    body: JSON.stringify(patch),
  });
  const data = await parseApiJson<{ ok?: boolean; config?: OfficialAdminAiConfig; error?: string }>(
    res,
    'Failed to save Official Admin AI config.'
  );
  return {
    ...DEFAULT_OFFICIAL_ADMIN_AI_CONFIG,
    ...(data.config || {}),
  };
}

export function subscribeOfficialAdminChatAiState(
  chatId: string,
  onUpdate: (state: OfficialAdminChatAiState) => void
): () => void {
  if (!chatId) return () => {};
  const ref = doc(db, 'chats', chatId, 'ai_replies', 'state');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate({
          chatId,
          aiPaused: false,
          humanTakeover: false,
          updatedAtMs: 0,
        });
        return;
      }
      const d = snap.data() as Partial<OfficialAdminChatAiState>;
      onUpdate({
        chatId,
        aiPaused: Boolean(d.aiPaused),
        humanTakeover: Boolean(d.humanTakeover),
        lastHumanReplyAtMs:
          typeof d.lastHumanReplyAtMs === 'number' ? d.lastHumanReplyAtMs : undefined,
        lastAiReplyAtMs: typeof d.lastAiReplyAtMs === 'number' ? d.lastAiReplyAtMs : undefined,
        pausedByUid: typeof d.pausedByUid === 'string' ? d.pausedByUid : undefined,
        updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : 0,
      });
    },
    () => {
      onUpdate({
        chatId,
        aiPaused: false,
        humanTakeover: false,
        updatedAtMs: 0,
      });
    }
  );
}

export async function setOfficialAdminChatAiPaused(params: {
  chatId: string;
  aiPaused: boolean;
  humanTakeover?: boolean;
}): Promise<void> {
  if (!params.chatId) return;
  const uid = auth.currentUser?.uid || '';
  const now = Date.now();
  await setDoc(
    doc(db, 'chats', params.chatId, 'ai_replies', 'state'),
    {
      chatId: params.chatId,
      aiPaused: params.aiPaused,
      humanTakeover: params.humanTakeover ?? params.aiPaused,
      ...(params.humanTakeover ? { lastHumanReplyAtMs: now } : {}),
      pausedByUid: params.aiPaused ? uid : '',
      updatedAtMs: now,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export function subscribeAppGuideConfig(
  onUpdate: (cfg: AppGuideConfig) => void
): () => void {
  const ref = doc(db, 'app_config', 'app_guide_config');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate({ ...DEFAULT_APP_GUIDE_CONFIG });
        return;
      }
      onUpdate({
        ...DEFAULT_APP_GUIDE_CONFIG,
        ...(snap.data() as Partial<AppGuideConfig>),
      });
    },
    () => {
      onUpdate({ ...DEFAULT_APP_GUIDE_CONFIG });
    }
  );
}

export async function saveAppGuideConfig(cfg: Partial<AppGuideConfig>): Promise<void> {
  const uid = auth.currentUser?.uid || '';
  await setDoc(
    doc(db, 'app_config', 'app_guide_config'),
    {
      ...DEFAULT_APP_GUIDE_CONFIG,
      ...cfg,
      updatedAtMs: Date.now(),
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function askAppGuideAi(params: {
  question: string;
  language?: AppGuideLanguage | 'auto';
  catalogSummary: string;
}): Promise<{ reply: string; suggestedGuideId?: string; model?: string }> {
  const res = await apiFetch('/api/ai/guide/ask', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 26_000,
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    reply?: string;
    suggestedGuideId?: string;
    model?: string;
    error?: string;
  }>(res, 'Guide AI could not answer right now.');
  if (!data.reply) {
    throw new Error(data.error || 'Empty guide response.');
  }
  return {
    reply: data.reply,
    suggestedGuideId: data.suggestedGuideId,
    model: data.model,
  };
}

export async function fetchAdminAiJobsLog(): Promise<AiJobRecord[]> {
  const res = await apiFetch('/api/admin/ai/jobs', {
    method: 'GET',
    withAuth: true,
    timeoutMs: 14_000,
  });
  const data = await parseApiJson<{ ok?: boolean; jobs?: AiJobRecord[]; error?: string }>(
    res,
    'Unable to load AI jobs log.'
  );
  return Array.isArray(data.jobs) ? data.jobs : [];
}
