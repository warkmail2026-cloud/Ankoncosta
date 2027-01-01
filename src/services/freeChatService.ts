import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { apiFetch } from './apiClient';
import {
  DEFAULT_FREE_CHAT_CONFIG,
  FREE_CHAT_EXPIRED_MESSAGE,
  FreeChatAccessMode,
  FreeChatAdminUserRecord,
  FreeChatAllowancePublicStatus,
  FreeChatGlobalConfig,
  FreeChatHybridStats,
  FreeChatMessageRecord,
  FreeChatNearbyDeviceTelemetry,
  FreeChatPendingItem,
  FreeChatSystemErrorRecord,
  FreeChatThreadDoc,
  FreeChatTransport,
  NearbyMessagePacket,
  PublicUserRecord,
} from '../types';
export { FREE_CHAT_EXPIRED_MESSAGE };
import { recordNetworkUsage } from './networkUsageService';
import {
  decryptLocalJson,
  encryptLocalJson,
  isEncryptedLocalEnvelope,
} from './nearbyCryptoService';

const FREE_CHAT_CONFIG_PATH = 'app_config/free_chat_config';
const PENDING_STORAGE_PREFIX = 'nexus_free_chat_pending_';
const THREAD_CACHE_PREFIX = 'nexus_free_chat_threads_';

export class FreeChatQuotaError extends Error {
  code: string;
  expired: boolean;
  suspended: boolean;
  accessDenied: boolean;

  constructor(
    message: string,
    opts?: { code?: string; expired?: boolean; suspended?: boolean; accessDenied?: boolean }
  ) {
    super(message);
    this.name = 'FreeChatQuotaError';
    this.code = opts?.code || 'FREE_CHAT_EXPIRED';
    this.expired = Boolean(opts?.expired);
    this.suspended = Boolean(opts?.suspended);
    this.accessDenied = Boolean(opts?.accessDenied);
  }
}

function getClientPlatformLabel(): string {
  if (typeof window === 'undefined') return 'web';
  if (window.NexusNativeNearby?.isSupported?.()) return 'android_apk';
  if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)) {
    return 'android_web';
  }
  return 'web';
}

function normalizeFreeChatConfig(
  raw?: Partial<FreeChatGlobalConfig> | null
): FreeChatGlobalConfig {
  const maxCharsRaw = Number(raw?.maxFreeMessageChars ?? DEFAULT_FREE_CHAT_CONFIG.maxFreeMessageChars);
  const maxFreeMessageChars = Math.min(1000, Math.max(120, Math.round(maxCharsRaw || 500)));
  const durationMinRaw = Number(
    raw?.allowanceDurationMinutes ?? DEFAULT_FREE_CHAT_CONFIG.allowanceDurationMinutes ?? 4320
  );
  const allowanceDurationMinutes = Math.min(43_200, Math.max(1, Math.round(durationMinRaw || 4320)));
  const maxMsgsRaw = Number(
    raw?.maxMessagesPerUser ?? DEFAULT_FREE_CHAT_CONFIG.maxMessagesPerUser ?? 0
  );
  const maxMessagesPerUser = Math.min(
    50_000,
    Math.max(0, Math.round(Number.isFinite(maxMsgsRaw) ? maxMsgsRaw : 0))
  );
  const accessMode: FreeChatAccessMode =
    raw?.accessMode === 'verified_only' || raw?.accessMode === 'approved_users'
      ? raw.accessMode
      : 'all';
  const approvedUids = Array.isArray(raw?.approvedUids)
    ? Array.from(new Set(raw.approvedUids.map((u) => String(u).trim()).filter(Boolean))).slice(0, 500)
    : [];

  return {
    freeChatEnabled: raw?.freeChatEnabled ?? DEFAULT_FREE_CHAT_CONFIG.freeChatEnabled,
    dataSaverAllowed: raw?.dataSaverAllowed ?? DEFAULT_FREE_CHAT_CONFIG.dataSaverAllowed,
    forceDataSaverDefault:
      raw?.forceDataSaverDefault ?? DEFAULT_FREE_CHAT_CONFIG.forceDataSaverDefault,
    offlineNearbyEnabled:
      raw?.offlineNearbyEnabled ?? DEFAULT_FREE_CHAT_CONFIG.offlineNearbyEnabled,
    zeroRatedPartnerEnabled:
      raw?.zeroRatedPartnerEnabled ?? DEFAULT_FREE_CHAT_CONFIG.zeroRatedPartnerEnabled,
    zeroRatedPartnerName: String(raw?.zeroRatedPartnerName || '').slice(0, 80),
    zeroRatedEndpointUrl: String(raw?.zeroRatedEndpointUrl || '').slice(0, 240),
    zeroRatedNotes: String(
      raw?.zeroRatedNotes ?? DEFAULT_FREE_CHAT_CONFIG.zeroRatedNotes
    ).slice(0, 400),
    activeAgreementVerified: Boolean(raw?.activeAgreementVerified),
    maxFreeMessageChars,
    enforceLimits: raw?.enforceLimits ?? DEFAULT_FREE_CHAT_CONFIG.enforceLimits ?? false,
    allowanceDurationMinutes,
    maxMessagesPerUser,
    accessMode,
    approvedUids,
    updatedAtMs: Number(raw?.updatedAtMs || 0),
    updatedByUid: String(raw?.updatedByUid || ''),
  };
}

export function subscribeFreeChatConfig(
  onData: (cfg: FreeChatGlobalConfig) => void
): () => void {
  const ref = doc(db, 'app_config', 'free_chat_config');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_FREE_CHAT_CONFIG });
        return;
      }
      onData(normalizeFreeChatConfig(snap.data() as Partial<FreeChatGlobalConfig>));
    },
    (err) => {
      console.warn(`Free chat config subscription fallback (${FREE_CHAT_CONFIG_PATH}):`, err?.message || err);
      onData({ ...DEFAULT_FREE_CHAT_CONFIG });
    }
  );
}

export async function saveFreeChatConfig(
  cfg: FreeChatGlobalConfig
): Promise<FreeChatGlobalConfig> {
  const actorUid = auth.currentUser?.uid;
  if (!actorUid) {
    throw new Error('Authentication required to update NEXUS Free Chat settings.');
  }
  const normalized = normalizeFreeChatConfig({
    ...cfg,
    updatedAtMs: Date.now(),
    updatedByUid: actorUid,
  });

  const payload = {
    freeChatEnabled: normalized.freeChatEnabled,
    dataSaverAllowed: normalized.dataSaverAllowed,
    forceDataSaverDefault: normalized.forceDataSaverDefault,
    offlineNearbyEnabled: normalized.offlineNearbyEnabled,
    zeroRatedPartnerEnabled: normalized.zeroRatedPartnerEnabled,
    zeroRatedPartnerName: normalized.zeroRatedPartnerName.trim(),
    zeroRatedEndpointUrl: normalized.zeroRatedEndpointUrl.trim(),
    zeroRatedNotes: normalized.zeroRatedNotes.trim(),
    activeAgreementVerified: normalized.activeAgreementVerified,
    maxFreeMessageChars: normalized.maxFreeMessageChars,
    enforceLimits: Boolean(normalized.enforceLimits),
    allowanceDurationMinutes: normalized.allowanceDurationMinutes ?? 4320,
    maxMessagesPerUser: normalized.maxMessagesPerUser ?? 200,
    accessMode: normalized.accessMode || 'all',
    approvedUids: normalized.approvedUids || [],
    updatedAtMs: normalized.updatedAtMs,
    updatedByUid: actorUid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'app_config', 'free_chat_config'), payload);
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, FREE_CHAT_CONFIG_PATH);
  }
}

export function getFreeChatThreadId(uidA: string, uidB: string): string {
  const sorted = [uidA.trim(), uidB.trim()].sort();
  return `fchat_${sorted[0]}_${sorted[1]}`;
}

export function computePayloadBytes(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return Math.max(1, new TextEncoder().encode(text).length);
  }
  return Math.max(1, text.length * 2);
}

export function generateClientMsgId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `fc_${Date.now().toString(36)}_${rand}`;
}

const pendingMemCache = new Map<string, FreeChatPendingItem[]>();
const threadMemCache = new Map<string, FreeChatThreadDoc[]>();

export function getCachedFreeChatThreads(uid: string): FreeChatThreadDoc[] {
  if (!uid || typeof localStorage === 'undefined') return [];
  const mem = threadMemCache.get(uid);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(`${THREAD_CACHE_PREFIX}${uid}`);
    if (!raw || isEncryptedLocalEnvelope(raw)) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? (parsed as FreeChatThreadDoc[]) : [];
    threadMemCache.set(uid, list);
    return list;
  } catch {
    return [];
  }
}

export async function hydrateCachedFreeChatThreadsEncrypted(
  uid: string
): Promise<FreeChatThreadDoc[]> {
  if (!uid || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${THREAD_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = await decryptLocalJson<FreeChatThreadDoc[]>(uid, raw);
    const list = Array.isArray(parsed) ? parsed : [];
    threadMemCache.set(uid, list);
    return list;
  } catch {
    return [];
  }
}

function cacheFreeChatThreads(uid: string, threads: FreeChatThreadDoc[]): void {
  if (!uid || typeof localStorage === 'undefined') return;
  const slim = threads.slice(0, 30);
  threadMemCache.set(uid, slim);
  void encryptLocalJson(uid, slim)
    .then((sealed) => {
      try {
        localStorage.setItem(`${THREAD_CACHE_PREFIX}${uid}`, sealed);
      } catch {
        // ignore storage errors
      }
    })
    .catch(() => {
      // ignore
    });
}

export function subscribeFreeChatThreads(
  uid: string,
  onData: (threads: FreeChatThreadDoc[]) => void
): () => void {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'free_chat_threads'),
    where('participantIds', 'array-contains', uid),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: FreeChatThreadDoc[] = snap.docs
        .map((d) => {
          const data = d.data() as Partial<FreeChatThreadDoc>;
          return {
            id: d.id,
            participantIds: Array.isArray(data.participantIds) ? data.participantIds : [],
            participantNames: data.participantNames || {},
            participantColors: data.participantColors || {},
            lastMessageText: String(data.lastMessageText || ''),
            lastSenderUid: String(data.lastSenderUid || ''),
            lastStatus: (data.lastStatus || 'sent') as FreeChatThreadDoc['lastStatus'],
            lastTransport: (data.lastTransport || 'cloud') as FreeChatTransport,
            lastMessageAtMs: Number(data.lastMessageAtMs || 0),
            createdAtMs: Number(data.createdAtMs || 0),
            updatedAtMs: Number(data.updatedAtMs || 0),
          };
        })
        .sort((a, b) => (b.lastMessageAtMs || b.updatedAtMs) - (a.lastMessageAtMs || a.updatedAtMs));
      cacheFreeChatThreads(uid, list);
      onData(list);
    },
    (err) => {
      console.warn('Free chat threads subscription fallback:', err?.message || err);
      onData(getCachedFreeChatThreads(uid));
    }
  );
}

export function subscribeFreeChatMessages(
  threadId: string,
  limitCount: number,
  onData: (messages: FreeChatMessageRecord[]) => void
): () => void {
  if (!threadId) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'free_chat_threads', threadId, 'messages'),
    orderBy('createdAtMs', 'desc'),
    limit(Math.max(10, Math.min(60, limitCount)))
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: FreeChatMessageRecord[] = snap.docs
        .map((d) => {
          const data = d.data() as Partial<FreeChatMessageRecord>;
          return {
            id: d.id,
            threadId: String(data.threadId || threadId),
            clientMsgId: String(data.clientMsgId || d.id),
            senderUid: String(data.senderUid || ''),
            recipientUid: String(data.recipientUid || ''),
            senderName: String(data.senderName || 'User'),
            participantIds: Array.isArray(data.participantIds) ? data.participantIds : [],
            text: String(data.text || ''),
            transport: (data.transport || 'cloud') as FreeChatTransport,
            byteSize: Number(data.byteSize || 0),
            status: (data.status || 'sent') as FreeChatMessageRecord['status'],
            createdAtMs: Number(data.createdAtMs || 0),
          };
        })
        .reverse();
      onData(items);
    },
    (err) => {
      console.warn(`Free chat messages subscription fallback (${threadId}):`, err?.message || err);
      onData([]);
    }
  );
}

export async function ensureFreeChatThread(params: {
  selfUid: string;
  selfName: string;
  selfColor: string;
  peerUid: string;
  peerName: string;
  peerColor: string;
}): Promise<string> {
  const { selfUid, selfName, selfColor, peerUid, peerName, peerColor } = params;
  if (!selfUid || !peerUid || selfUid === peerUid) {
    throw new Error('Select another verified Nexus user to start a Free Chat.');
  }
  const threadId = getFreeChatThreadId(selfUid, peerUid);
  const threadRef = doc(db, 'free_chat_threads', threadId);
  const existing = await getDoc(threadRef);
  if (existing.exists()) {
    return threadId;
  }

  const now = Date.now();
  const participantIds = [selfUid, peerUid].sort();
  try {
    await setDoc(threadRef, {
      id: threadId,
      participantIds,
      participantNames: {
        [selfUid]: selfName.slice(0, 60) || 'Nexus User',
        [peerUid]: peerName.slice(0, 60) || 'Contact',
      },
      participantColors: {
        [selfUid]: selfColor || '#25D366',
        [peerUid]: peerColor || '#00A884',
      },
      lastMessageText: '',
      lastSenderUid: selfUid,
      lastStatus: 'sent',
      lastTransport: 'cloud',
      lastMessageAtMs: now,
      createdAtMs: now,
      updatedAtMs: now,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return threadId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `free_chat_threads/${threadId}`);
  }
}

export async function fetchFreeChatAllowance(): Promise<FreeChatAllowancePublicStatus> {
  const user = auth.currentUser;
  if (!user) {
    return {
      allowed: false,
      expired: false,
      suspended: false,
      accessDenied: true,
      freeChatEnabled: false,
      offlineNearbyEnabled: true,
    };
  }
  const res = await apiFetch('/api/free-chat/allowance', {
    method: 'GET',
    withAuth: true,
    json: false,
    cache: 'no-store',
    headers: {
      'X-Nexus-Platform': getClientPlatformLabel(),
    },
  });
  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || 'Unable to verify Free Chat allowance.');
  }
  return (await res.json()) as FreeChatAllowancePublicStatus;
}

export async function sendFreeChatMessage(params: {
  selfUid: string;
  selfName: string;
  selfColor: string;
  peerUid: string;
  peerName: string;
  peerColor: string;
  text: string;
  clientMsgId?: string;
  transport?: FreeChatTransport;
  maxChars?: number;
}): Promise<{ threadId: string; messageId: string; byteSize: number; deduplicated: boolean }> {
  const {
    selfUid,
    selfName,
    selfColor,
    peerUid,
    peerName,
    peerColor,
    text,
    clientMsgId = generateClientMsgId(),
    transport = 'cloud',
    maxChars = 500,
  } = params;

  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('Cannot send an empty Free Chat message.');
  }
  if (trimmed.length > maxChars) {
    throw new Error(`Free Chat messages are capped at ${maxChars} characters to save data.`);
  }

  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required to send Free Chat message.');
  }

  const res = await apiFetch('/api/free-chat/send', {
    method: 'POST',
    withAuth: true,
    headers: {
      'X-Nexus-Platform': getClientPlatformLabel(),
    },
    body: JSON.stringify({
      peerUid,
      peerName,
      peerColor,
      selfName,
      selfColor,
      text: trimmed,
      clientMsgId,
      transport,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    threadId?: string;
    messageId?: string;
    byteSize?: number;
    deduplicated?: boolean;
    code?: string;
    error?: string;
    expired?: boolean;
    suspended?: boolean;
    accessDenied?: boolean;
  };

  if (res.status === 403) {
    const expired = payload.expired || payload.code === 'FREE_CHAT_EXPIRED';
    throw new FreeChatQuotaError(
      expired ? FREE_CHAT_EXPIRED_MESSAGE : payload.error || FREE_CHAT_EXPIRED_MESSAGE,
      {
        code: payload.code || 'FREE_CHAT_EXPIRED',
        expired,
        suspended: Boolean(payload.suspended),
        accessDenied: Boolean(payload.accessDenied),
      }
    );
  }

  if (!res.ok || !payload.ok || !payload.threadId || !payload.messageId) {
    throw new Error(payload.error || 'Failed to send Free Chat message.');
  }

  const byteSize = Number(payload.byteSize || computePayloadBytes(trimmed));
  if (!payload.deduplicated) {
    recordNetworkUsage(selfUid, { sentMessages: 1, sentBytes: byteSize });
  }
  return {
    threadId: payload.threadId,
    messageId: payload.messageId,
    byteSize,
    deduplicated: Boolean(payload.deduplicated),
  };
}

export async function markFreeChatMessagesRead(
  threadId: string,
  selfUid: string,
  messages: FreeChatMessageRecord[]
): Promise<void> {
  if (!threadId || !selfUid) return;
  const unreadIncoming = messages.filter(
    (m) => m.recipientUid === selfUid && m.status !== 'read'
  );
  if (unreadIncoming.length === 0) return;

  const batch = writeBatch(db);
  let updates = 0;
  for (const m of unreadIncoming.slice(-15)) {
    const ref = doc(db, 'free_chat_threads', threadId, 'messages', m.id);
    batch.update(ref, {
      status: 'read',
      updatedAt: serverTimestamp(),
    });
    updates += 1;
  }
  const latest = unreadIncoming[unreadIncoming.length - 1];
  if (latest) {
    batch.update(doc(db, 'free_chat_threads', threadId), {
      lastStatus: 'read',
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  }
  if (updates > 0) {
    try {
      await batch.commit();
    } catch {
      // ignore passive receipt update failure while offline
    }
  }
}

export async function hydrateFreeChatPendingEncrypted(
  uid: string
): Promise<FreeChatPendingItem[]> {
  if (!uid || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${PENDING_STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = await decryptLocalJson<FreeChatPendingItem[]>(uid, raw);
    const list = Array.isArray(parsed) ? parsed : [];
    pendingMemCache.set(uid, list);
    return list;
  } catch {
    return [];
  }
}

export function getFreeChatPending(uid: string): FreeChatPendingItem[] {
  if (!uid || typeof localStorage === 'undefined') return [];
  const mem = pendingMemCache.get(uid);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(`${PENDING_STORAGE_PREFIX}${uid}`);
    if (!raw || isEncryptedLocalEnvelope(raw)) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? (parsed as FreeChatPendingItem[]) : [];
    pendingMemCache.set(uid, list);
    return list;
  } catch {
    return [];
  }
}

function saveFreeChatPending(uid: string, list: FreeChatPendingItem[]): void {
  if (!uid || typeof localStorage === 'undefined') return;
  const slim = list.slice(0, 80);
  pendingMemCache.set(uid, slim);
  void encryptLocalJson(uid, slim)
    .then((sealed) => {
      try {
        localStorage.setItem(`${PENDING_STORAGE_PREFIX}${uid}`, sealed);
      } catch {
        // ignore storage quota errors
      }
    })
    .catch(() => {
      // ignore
    });
}

export function enqueueFreeChatPending(
  uid: string,
  item: FreeChatPendingItem
): FreeChatPendingItem[] {
  const existing = getFreeChatPending(uid);
  if (existing.some((x) => x.clientMsgId === item.clientMsgId)) {
    return existing;
  }
  const next = [...existing, item];
  saveFreeChatPending(uid, next);
  return next;
}

export function removeFreeChatPending(
  uid: string,
  clientMsgId: string
): FreeChatPendingItem[] {
  const next = getFreeChatPending(uid).filter((x) => x.clientMsgId !== clientMsgId);
  saveFreeChatPending(uid, next);
  return next;
}

export async function flushFreeChatPending(params: {
  selfUid: string;
  selfName: string;
  selfColor: string;
  maxChars?: number;
}): Promise<{
  sentCount: number;
  remaining: FreeChatPendingItem[];
  expired?: boolean;
  errorMessage?: string;
}> {
  const { selfUid, selfName, selfColor, maxChars = 500 } = params;
  const queue = getFreeChatPending(selfUid);
  if (queue.length === 0) return { sentCount: 0, remaining: [] };

  let sentCount = 0;
  let expired = false;
  let errorMessage: string | undefined;
  const remaining: FreeChatPendingItem[] = [];

  for (let i = 0; i < queue.length; i += 1) {
    const item = queue[i];
    try {
      await sendFreeChatMessage({
        selfUid,
        selfName,
        selfColor,
        peerUid: item.recipientUid,
        peerName: item.recipientName,
        peerColor: item.recipientColor,
        text: item.text,
        clientMsgId: item.clientMsgId,
        transport: item.transport || 'cloud',
        maxChars,
      });
      sentCount += 1;
    } catch (err) {
      if (err instanceof FreeChatQuotaError) {
        if (err.expired) expired = true;
        errorMessage = err.message;
        // Stop draining further items when quota/allowance blocks sends; keep remaining preserved cleanly
        for (let j = i; j < queue.length; j += 1) {
          remaining.push({
            ...queue[j],
            lastError: err.message,
          });
        }
        break;
      }
      remaining.push({
        ...item,
        retryCount: item.retryCount + 1,
        lastError: err instanceof Error ? err.message : 'Network error',
      });
    }
  }

  saveFreeChatPending(selfUid, remaining);
  return { sentCount, remaining, expired, errorMessage };
}

export async function lookupFreeChatPeer(
  selfUid: string,
  rawQuery: string
): Promise<PublicUserRecord[]> {
  const clean = rawQuery.trim().replace(/^@/, '').toLowerCase();
  if (!clean) return [];

  const results: PublicUserRecord[] = [];
  const seen = new Set<string>();

  // 1) Exact @username index lookup (1 single Firestore doc read — minimal data!)
  if (/^[a-z0-9_.]{3,32}$/.test(clean)) {
    try {
      const idxSnap = await getDoc(doc(db, 'username_index', clean));
      if (idxSnap.exists()) {
        const uid = String((idxSnap.data() as { uid?: string }).uid || '');
        if (uid && uid !== selfUid) {
          const pubSnap = await getDoc(doc(db, 'users', uid));
          if (pubSnap.exists()) {
            const p = pubSnap.data() as Partial<PublicUserRecord>;
            seen.add(uid);
            results.push({
              uid,
              fullName: String(p.fullName || 'Nexus User'),
              username: String(p.username || `@${clean}`),
              usernameLower: String(p.usernameLower || clean),
              avatarColor: String(p.avatarColor || '#25D366'),
              avatarUrl: p.avatarUrl,
              about: String(p.about || ''),
              verified: Boolean(p.verified),
              online: Boolean(p.online),
              lastSeenText: String(p.lastSeenText || ''),
              createdAtText: String(p.createdAtText || ''),
              profileComplete: p.profileComplete !== false,
            });
          }
        }
      }
    } catch {
      // ignore if index unavailable
    }
  }

  // 2) Filter caller's saved contacts (capped read)
  try {
    const contactSnap = await getDocs(
      query(collection(db, 'contacts', selfUid, 'items'), limit(25))
    );
    for (const d of contactSnap.docs) {
      const c = d.data() as {
        contactUid?: string;
        fullName?: string;
        username?: string;
        avatarColor?: string;
        avatarUrl?: string;
      };
      const uid = String(c.contactUid || d.id);
      if (!uid || uid === selfUid || seen.has(uid)) continue;
      const nameMatch = String(c.fullName || '').toLowerCase().includes(clean);
      const handleMatch = String(c.username || '').toLowerCase().includes(clean);
      if (nameMatch || handleMatch) {
        seen.add(uid);
        const handle = String(c.username || '@user');
        results.push({
          uid,
          fullName: String(c.fullName || 'Contact'),
          username: handle,
          usernameLower: handle.replace(/^@/, '').toLowerCase(),
          avatarColor: String(c.avatarColor || '#25D366'),
          avatarUrl: c.avatarUrl,
          about: '',
          online: false,
          lastSeenText: '',
          createdAtText: '',
          profileComplete: true,
        });
      }
    }
  } catch {
    // ignore contact lookup errors
  }

  return results;
}

export async function fetchFreeChatAdminStats(): Promise<{
  threadCount: number;
  configUpdatedMs: number;
}> {
  try {
    const [countSnap, cfgSnap] = await Promise.all([
      getCountFromServer(collection(db, 'free_chat_threads')),
      getDoc(doc(db, 'app_config', 'free_chat_config')),
    ]);
    const cfgData = cfgSnap.exists()
      ? (cfgSnap.data() as Partial<FreeChatGlobalConfig>)
      : null;
    return {
      threadCount: countSnap.data().count || 0,
      configUpdatedMs: Number(cfgData?.updatedAtMs || 0),
    };
  } catch {
    return { threadCount: 0, configUpdatedMs: 0 };
  }
}

export async function reportFreeChatSystemError(params: {
  source: FreeChatSystemErrorRecord['source'];
  code: string;
  message: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  try {
    await apiFetch('/api/free-chat/telemetry/error', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        source: params.source,
        code: params.code,
        message: params.message,
        platform: getClientPlatformLabel(),
      }),
    });
  } catch {
    // Non-critical runtime telemetry
  }
}

export async function syncNearbyPacketToFirebase(params: {
  selfUid: string;
  selfName: string;
  selfColor: string;
  packet: NearbyMessagePacket;
  peerDisplayName: string;
  maxChars?: number;
}): Promise<{ synced: boolean; deduplicated: boolean; threadId?: string }> {
  const { selfUid, selfName, selfColor, packet, peerDisplayName, maxChars = 500 } = params;
  // Only outgoing packets sent by this authenticated user to a valid Nexus peer UID can sync cleanly to Firebase
  // with full duplicate prevention via deterministic clientMsgId === packet.packetId.
  const targetUid = packet.recipientUid?.trim();
  if (
    !selfUid ||
    packet.direction !== 'out' ||
    !targetUid ||
    targetUid === selfUid ||
    targetUid.startsWith('peer_') ||
    targetUid.startsWith('ble_')
  ) {
    return { synced: false, deduplicated: false };
  }

  const res = await sendFreeChatMessage({
    selfUid,
    selfName,
    selfColor,
    peerUid: targetUid,
    peerName: peerDisplayName || 'Nearby Peer',
    peerColor: '#00A884',
    text: packet.text.slice(0, maxChars),
    clientMsgId: packet.packetId,
    transport: packet.transport || 'nearby_wifi',
    maxChars,
  });

  return {
    synced: true,
    deduplicated: res.deduplicated,
    threadId: res.threadId,
  };
}

export async function reportNearbyDeviceTelemetry(
  payload: Omit<FreeChatNearbyDeviceTelemetry, 'uid' | 'platform' | 'updatedAtMs'>
): Promise<void> {
  const user = auth.currentUser;
  if (!user || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  try {
    await apiFetch('/api/free-chat/telemetry/nearby-status', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        ...payload,
        platform: getClientPlatformLabel(),
      }),
    });
  } catch {
    // Non-critical telemetry report
  }
}

export async function fetchFreeChatAdminOverview(): Promise<{
  stats: {
    trackedUsers: number;
    activeUsers: number;
    expiredUsers: number;
    suspendedUsers: number;
    totalMessagesSent: number;
    totalBytesTransferred: number;
    errorCount: number;
  };
  hybridStats: FreeChatHybridStats;
  users: FreeChatAdminUserRecord[];
  errors: FreeChatSystemErrorRecord[];
}> {
  const res = await apiFetch('/api/free-chat/admin/overview', {
    method: 'GET',
    withAuth: true,
    json: false,
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    stats?: {
      trackedUsers: number;
      activeUsers: number;
      expiredUsers: number;
      suspendedUsers: number;
      totalMessagesSent: number;
      totalBytesTransferred: number;
      errorCount: number;
    };
    hybridStats?: FreeChatHybridStats;
    users?: FreeChatAdminUserRecord[];
    errors?: FreeChatSystemErrorRecord[];
  };
  if (!res.ok || !json.ok || !json.stats) {
    throw new Error(json.error || 'Failed to fetch Free Chat Admin overview.');
  }
  return {
    stats: json.stats,
    hybridStats: json.hybridStats || {
      onlineMessagesSent: json.stats.totalMessagesSent || 0,
      offlineMessagesSent: 0,
      offlineMessagesReceived: 0,
      pendingSyncCount: 0,
      syncedMessagesCount: 0,
      lastSyncAtMs: 0,
      activeNearbyDevices: 0,
      connectedNearbyLinks: 0,
      devices: [],
    },
    users: json.users || [],
    errors: json.errors || [],
  };
}

export async function performFreeChatAdminUserAction(params: {
  targetUid: string;
  email?: string;
  displayName?: string;
  action: 'suspend' | 'restore' | 'reset_allowance' | 'approve' | 'revoke_approval';
}): Promise<void> {
  const res = await apiFetch('/api/free-chat/admin/user-action', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to update user Free Chat access.');
  }
}

export async function clearFreeChatSystemErrors(): Promise<void> {
  const res = await apiFetch('/api/free-chat/admin/clear-errors', {
    method: 'POST',
    withAuth: true,
    json: false,
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to clear system errors.');
  }
}
