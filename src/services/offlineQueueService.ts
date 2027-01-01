import { Conversation, MessageSyncStatus, PendingQueuedMessage } from '../types';
import {
  decryptLocalJson,
  encryptLocalJson,
  isEncryptedLocalEnvelope,
} from './nearbyCryptoService';

const DB_NAME = 'cwf_offline_queue_v2';
const DB_VERSION = 1;
const STORE_PENDING = 'pending_messages';
const STORE_CHATS = 'cached_conversations';

const LEGACY_CACHE_PREFIX = 'cwf_offline_chats_';
const LEGACY_QUEUE_PREFIX = 'cwf_pending_msgs_';

const pendingCacheByUid = new Map<string, PendingQueuedMessage[]>();
const chatsCacheByUid = new Map<string, Conversation[]>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_PENDING)) {
          const store = db.createObjectStore(STORE_PENDING, { keyPath: 'localId' });
          store.createIndex('by_uid', 'uid', { unique: false });
          store.createIndex('by_created', 'createdAtMs', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_CHATS)) {
          db.createObjectStore(STORE_CHATS, { keyPath: 'uid' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function readLegacyQueueSync(uid: string): PendingQueuedMessage[] {
  try {
    const raw = localStorage.getItem(`${LEGACY_QUEUE_PREFIX}${uid}`);
    if (!raw || isEncryptedLocalEnvelope(raw)) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingQueuedMessage[]) : [];
  } catch {
    return [];
  }
}

async function readProtectedQueue(uid: string): Promise<PendingQueuedMessage[]> {
  try {
    const raw = localStorage.getItem(`${LEGACY_QUEUE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = await decryptLocalJson<PendingQueuedMessage[]>(uid, raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLegacyQueueMirror(uid: string, list: PendingQueuedMessage[]): void {
  const trimmed = list.slice(0, 150);
  if (trimmed.length === 0) {
    try {
      localStorage.removeItem(`${LEGACY_QUEUE_PREFIX}${uid}`);
    } catch {
      // Ignore
    }
    return;
  }
  void encryptLocalJson(uid, trimmed)
    .then((sealed) => {
      try {
        localStorage.setItem(`${LEGACY_QUEUE_PREFIX}${uid}`, sealed);
      } catch {
        // Ignore quota limits
      }
    })
    .catch(() => {
      // Ignore crypto fallback errors
    });
}

function writeLegacyChatsMirror(uid: string, list: Conversation[]): void {
  const slim = list.slice(0, 60).map((c) => ({
    ...c,
    messages: (c.messages || []).slice(-35),
  }));
  void encryptLocalJson(uid, slim)
    .then((sealed) => {
      try {
        localStorage.setItem(`${LEGACY_CACHE_PREFIX}${uid}`, sealed);
      } catch {
        // Ignore quota limits
      }
    })
    .catch(() => {
      // Ignore crypto fallback errors
    });
}

function readLegacyChatsSync(uid: string): Conversation[] {
  try {
    const raw = localStorage.getItem(`${LEGACY_CACHE_PREFIX}${uid}`);
    if (!raw || isEncryptedLocalEnvelope(raw)) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Conversation[]) : [];
  } catch {
    return [];
  }
}

async function readProtectedChats(uid: string): Promise<Conversation[]> {
  try {
    const raw = localStorage.getItem(`${LEGACY_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = await decryptLocalJson<Conversation[]>(uid, raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function persistPendingToIndexedDB(uid: string, list: PendingQueuedMessage[]): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PENDING, 'readwrite');
      const store = tx.objectStore(STORE_PENDING);
      const index = store.index('by_uid');
      const req = index.getAllKeys(uid);
      req.onsuccess = () => {
        const existingKeys = Array.isArray(req.result) ? req.result : [];
        for (const k of existingKeys) {
          store.delete(k);
        }
        for (const item of list.slice(0, 150)) {
          store.put({
            ...item,
            uid,
            syncStatus: item.syncStatus || 'pending',
          });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function persistChatsToIndexedDB(uid: string, conversations: Conversation[]): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const slim = conversations.slice(0, 80).map((c) => ({
    ...c,
    messages: (c.messages || []).slice(-50),
  }));
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_CHATS, 'readwrite');
      tx.objectStore(STORE_CHATS).put({
        uid,
        conversations: slim,
        updatedAtMs: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function hydrateOfflineQueueFromIndexedDB(uid: string): Promise<PendingQueuedMessage[]> {
  if (!uid) return [];
  const legacy = await readProtectedQueue(uid);
  const db = await openOfflineDb();
  if (!db) {
    pendingCacheByUid.set(uid, legacy);
    return legacy;
  }

  const fromIdb = await new Promise<PendingQueuedMessage[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_PENDING, 'readonly');
      const index = tx.objectStore(STORE_PENDING).index('by_uid');
      const req = index.getAll(uid);
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        const clean: PendingQueuedMessage[] = rows.map((row) => ({
          localId: String(row.localId),
          clientMsgId: row.clientMsgId ? String(row.clientMsgId) : undefined,
          chatId: String(row.chatId),
          isGroup: Boolean(row.isGroup),
          text: String(row.text || ''),
          type: row.type || 'text',
          replyTo: row.replyTo ?? null,
          createdAtMs: Number(row.createdAtMs || Date.now()),
          retryCount: Number(row.retryCount || 0),
          syncStatus: (row.syncStatus as MessageSyncStatus) || 'pending',
          lastError: row.lastError ? String(row.lastError) : undefined,
        }));
        clean.sort((a, b) => a.createdAtMs - b.createdAtMs);
        resolve(clean);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });

  // Merge any localStorage items not yet in IndexedDB
  const seenIds = new Set(fromIdb.map((m) => m.clientMsgId || m.localId));
  const merged = [...fromIdb];
  for (const item of legacy) {
    const key = item.clientMsgId || item.localId;
    if (!seenIds.has(key)) {
      seenIds.add(key);
      merged.push(item);
    }
  }
  merged.sort((a, b) => a.createdAtMs - b.createdAtMs);
  pendingCacheByUid.set(uid, merged);
  writeLegacyQueueMirror(uid, merged);
  if (merged.length > fromIdb.length) {
    void persistPendingToIndexedDB(uid, merged);
  }
  return merged;
}

export async function hydrateCachedConversationsFromIndexedDB(uid: string): Promise<Conversation[]> {
  if (!uid) return [];
  const protectedMirror = await readProtectedChats(uid);
  const db = await openOfflineDb();
  if (!db) {
    chatsCacheByUid.set(uid, protectedMirror);
    return protectedMirror;
  }

  const fromIdb = await new Promise<Conversation[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_CHATS, 'readonly');
      const req = tx.objectStore(STORE_CHATS).get(uid);
      req.onsuccess = () => {
        const res = req.result as { conversations?: Conversation[] } | undefined;
        resolve(Array.isArray(res?.conversations) ? res.conversations : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });

  const best = fromIdb.length > 0 ? fromIdb : protectedMirror;
  chatsCacheByUid.set(uid, best);
  return best;
}

export function cacheConversationsLocally(uid: string, conversations: Conversation[]): void {
  if (!uid) return;
  chatsCacheByUid.set(uid, conversations.slice(0, 80));
  writeLegacyChatsMirror(uid, conversations);
  void persistChatsToIndexedDB(uid, conversations);
}

export function loadCachedConversations(uid: string): Conversation[] {
  if (!uid) return [];
  const mem = chatsCacheByUid.get(uid);
  if (mem && mem.length > 0) return mem;
  const legacy = readLegacyChatsSync(uid);
  if (legacy.length > 0) {
    chatsCacheByUid.set(uid, legacy);
  }
  return legacy;
}

export function getPendingQueue(uid: string): PendingQueuedMessage[] {
  if (!uid) return [];
  const mem = pendingCacheByUid.get(uid);
  if (mem) return mem;
  const legacy = readLegacyQueueSync(uid);
  pendingCacheByUid.set(uid, legacy);
  return legacy;
}

function savePendingQueue(uid: string, list: PendingQueuedMessage[]): PendingQueuedMessage[] {
  const sorted = [...list].sort((a, b) => a.createdAtMs - b.createdAtMs).slice(0, 150);
  pendingCacheByUid.set(uid, sorted);
  writeLegacyQueueMirror(uid, sorted);
  void persistPendingToIndexedDB(uid, sorted);
  return sorted;
}

export function enqueuePendingMessage(uid: string, item: PendingQueuedMessage): PendingQueuedMessage[] {
  const existing = getPendingQueue(uid);
  const alreadyQueued = existing.some(
    (m) =>
      m.localId === item.localId ||
      (Boolean(item.clientMsgId) && Boolean(m.clientMsgId) && m.clientMsgId === item.clientMsgId)
  );
  if (alreadyQueued) {
    return existing;
  }
  return savePendingQueue(uid, [
    ...existing,
    { ...item, syncStatus: item.syncStatus || 'pending' },
  ]);
}

export function updatePendingMessageText(
  uid: string,
  localId: string,
  newText: string
): PendingQueuedMessage[] {
  const clean = newText.trim();
  if (!clean) return getPendingQueue(uid);
  const next = getPendingQueue(uid).map((m) =>
    m.localId === localId || m.clientMsgId === localId
      ? { ...m, text: clean, syncStatus: 'pending' as MessageSyncStatus }
      : m
  );
  return savePendingQueue(uid, next);
}

export function updatePendingMessageStatus(
  uid: string,
  localId: string,
  syncStatus: MessageSyncStatus,
  lastError?: string
): PendingQueuedMessage[] {
  const next = getPendingQueue(uid).map((m) =>
    m.localId === localId || m.clientMsgId === localId
      ? { ...m, syncStatus, lastError }
      : m
  );
  return savePendingQueue(uid, next);
}

export function removePendingMessage(uid: string, localId: string): PendingQueuedMessage[] {
  const next = getPendingQueue(uid).filter(
    (m) => m.localId !== localId && m.clientMsgId !== localId
  );
  return savePendingQueue(uid, next);
}

export const MAX_AUTO_QUEUE_RETRIES = 3;

export function isPermanentQueueError(errMsg?: string): boolean {
  const lower = String(errMsg || '').toLowerCase();
  return (
    lower.includes('unable to send message') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied') ||
    lower.includes('suspended') ||
    lower.includes('banned') ||
    lower.includes('blocked') ||
    lower.includes('missing recipient')
  );
}

export async function flushPendingQueue(
  uid: string,
  dispatchFn: (item: PendingQueuedMessage) => Promise<void>
): Promise<{ sentCount: number; remaining: PendingQueuedMessage[] }> {
  const queue = [...getPendingQueue(uid)].sort((a, b) => a.createdAtMs - b.createdAtMs);
  if (queue.length === 0) return { sentCount: 0, remaining: [] };

  let sentCount = 0;
  const remaining: PendingQueuedMessage[] = [];

  for (const item of queue) {
    // Do not auto-retry items that exceeded max automatic attempts or hit permanent permission/block rejection
    if (
      item.syncStatus === 'failed' &&
      (item.retryCount >= MAX_AUTO_QUEUE_RETRIES || isPermanentQueueError(item.lastError))
    ) {
      remaining.push(item);
      continue;
    }

    // Respect backoff only when device has multiple prior failures
    if (item.retryCount > 0) {
      const backoffMs = Math.min(4_000, 300 * Math.pow(2, item.retryCount - 1));
      await new Promise((resolve) => window.setTimeout(resolve, backoffMs));
    }
    try {
      await dispatchFn(item);
      sentCount += 1;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Send failed';
      const nextRetryCount = isPermanentQueueError(errMsg)
        ? MAX_AUTO_QUEUE_RETRIES
        : item.retryCount + 1;
      remaining.push({
        ...item,
        retryCount: nextRetryCount,
        syncStatus: 'failed',
        lastError: errMsg,
      });
    }
  }

  const saved = savePendingQueue(uid, remaining);
  return { sentCount, remaining: saved };
}
