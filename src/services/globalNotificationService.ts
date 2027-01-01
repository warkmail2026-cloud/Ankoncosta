import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { apiFetch } from './apiClient';
import {
  GlobalInboxNotification,
  GlobalNotificationControlConfig,
  NexusNotificationCategory,
  NexusNotificationDestination,
  NotificationDeliveryLog,
  NotificationPriority,
} from '../types';

const CONFIG_CACHE_KEY = 'cwf_global_notif_config_v1';

export const DEFAULT_CLIENT_NOTIFICATION_CONFIG: GlobalNotificationControlConfig = {
  enabled: true,
  categories: {
    payments: {
      enabled: true,
      pushEnabled: true,
      soundEnabled: true,
      defaultPriority: 'high',
      label: 'Payments',
    },
    subscriptions: {
      enabled: true,
      pushEnabled: true,
      soundEnabled: true,
      defaultPriority: 'high',
      label: 'Subscriptions',
    },
    security: {
      enabled: true,
      pushEnabled: true,
      soundEnabled: true,
      defaultPriority: 'urgent',
      label: 'Security Alerts',
    },
    bank_card: {
      enabled: true,
      pushEnabled: true,
      soundEnabled: true,
      defaultPriority: 'high',
      label: 'NEXUS Bank & Card',
    },
    messages: {
      enabled: true,
      pushEnabled: true,
      soundEnabled: true,
      defaultPriority: 'normal',
      label: 'Messages & Social',
    },
    admin: {
      enabled: true,
      pushEnabled: true,
      soundEnabled: true,
      defaultPriority: 'high',
      label: 'Admin Announcements',
    },
    games_rewards: {
      enabled: true,
      pushEnabled: true,
      soundEnabled: true,
      defaultPriority: 'normal',
      label: 'Games & Rewards',
    },
    account: {
      enabled: true,
      pushEnabled: true,
      soundEnabled: false,
      defaultPriority: 'normal',
      label: 'Account & Profile',
    },
  },
  retentionDays: 30,
  maxInboxPerUser: 150,
  quietHoursRespectUserDnd: true,
  templates: [],
  updatedAtMs: 0,
  updatedByUid: 'system',
};

function mapRawInboxDoc(id: string, d: Record<string, unknown>, fallbackUid: string): GlobalInboxNotification {
  const validCategories = new Set<NexusNotificationCategory>([
    'payments',
    'subscriptions',
    'security',
    'bank_card',
    'messages',
    'admin',
    'games_rewards',
    'account',
  ]);
  const validPriorities = new Set<NotificationPriority>(['low', 'normal', 'high', 'urgent']);
  const cat = validCategories.has(d.category as NexusNotificationCategory)
    ? (d.category as NexusNotificationCategory)
    : 'account';
  const pri = validPriorities.has(d.priority as NotificationPriority)
    ? (d.priority as NotificationPriority)
    : 'normal';

  return {
    id: String(d.id || id),
    uid: String(d.uid || fallbackUid),
    actorUid: typeof d.actorUid === 'string' && d.actorUid ? d.actorUid : undefined,
    category: cat,
    eventType: String(d.eventType || 'event'),
    title: String(d.title || 'Notification'),
    message: String(d.message || ''),
    details: typeof d.details === 'string' && d.details ? d.details : undefined,
    priority: pri,
    read: Boolean(d.read),
    readAtMs: typeof d.readAtMs === 'number' ? d.readAtMs : undefined,
    dedupeKey: typeof d.dedupeKey === 'string' ? d.dedupeKey : undefined,
    destination:
      d.destination && typeof d.destination === 'object'
        ? (d.destination as NexusNotificationDestination)
        : undefined,
    metadata:
      d.metadata && typeof d.metadata === 'object'
        ? (d.metadata as Record<string, string | number | boolean>)
        : undefined,
    pushDeliveredCount: typeof d.pushDeliveredCount === 'number' ? d.pushDeliveredCount : 0,
    createdAtMs: typeof d.createdAtMs === 'number' && d.createdAtMs > 0 ? d.createdAtMs : Date.now(),
    expiresAtMs: typeof d.expiresAtMs === 'number' ? d.expiresAtMs : undefined,
    source: 'inbox',
  };
}

export function subscribeGlobalNotificationConfig(
  onConfig: (config: GlobalNotificationControlConfig) => void
): () => void {
  try {
    const cached = localStorage.getItem(CONFIG_CACHE_KEY);
    if (cached) {
      onConfig({
        ...DEFAULT_CLIENT_NOTIFICATION_CONFIG,
        ...(JSON.parse(cached) as Partial<GlobalNotificationControlConfig>),
      });
    }
  } catch {
    // ignore storage errors
  }

  const unsub = onSnapshot(
    doc(db, 'app_config', 'notification_system_config'),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data() as Partial<GlobalNotificationControlConfig>;
      const merged: GlobalNotificationControlConfig = {
        ...DEFAULT_CLIENT_NOTIFICATION_CONFIG,
        ...d,
        categories: {
          ...DEFAULT_CLIENT_NOTIFICATION_CONFIG.categories,
          ...(d.categories || {}),
        },
        templates: Array.isArray(d.templates) ? d.templates : [],
      };
      try {
        localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(merged));
      } catch {
        // ignore
      }
      onConfig(merged);
    },
    () => {
      // Fall back to /api/notifications/config
      void apiFetch('/api/notifications/config', {
        method: 'GET',
        withAuth: false,
        silent: true,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((json: Partial<GlobalNotificationControlConfig> | null) => {
          if (!json) return;
          const merged: GlobalNotificationControlConfig = {
            ...DEFAULT_CLIENT_NOTIFICATION_CONFIG,
            ...json,
            categories: {
              ...DEFAULT_CLIENT_NOTIFICATION_CONFIG.categories,
              ...(json.categories || {}),
            },
          };
          onConfig(merged);
        })
        .catch(() => {});
    }
  );

  return unsub;
}

export function subscribeUserInboxNotifications(
  uid: string,
  onData: (items: GlobalInboxNotification[], hasMoreServer?: boolean) => void,
  pageSize = 35
): () => void {
  if (!uid) {
    onData([], false);
    return () => {};
  }

  const byId = new Map<string, GlobalInboxNotification>();
  let hasMoreFromServer = false;

  const emitMerged = () => {
    const now = Date.now();
    const list = Array.from(byId.values())
      .filter((x) => !x.expiresAtMs || x.expiresAtMs > now)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    onData(list, hasMoreFromServer);
  };

  // Sync recent notifications from server store (catches SA-less events & offline events)
  const syncFromServer = async () => {
    if (!auth.currentUser) return;
    try {
      const res = await apiFetch(`/api/notifications/inbox?limit=${pageSize}`, {
        method: 'GET',
        withAuth: true,
        silent: true,
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        items?: GlobalInboxNotification[];
        hasMore?: boolean;
      };
      if (Array.isArray(json.items)) {
        for (const it of json.items) {
          if (!it?.id) continue;
          const prev = byId.get(it.id);
          byId.set(it.id, {
            ...it,
            read: Boolean(it.read || prev?.read),
            readAtMs: it.readAtMs || prev?.readAtMs,
            source: 'inbox',
          });
        }
        hasMoreFromServer = Boolean(json.hasMore);
        emitMerged();
      }
    } catch {
      // Non-fatal fallback to Firestore stream
    }
  };

  void syncFromServer();

  const onPushArrived = () => {
    void syncFromServer();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('nexus:global-notif-arrived', onPushArrived);
  }

  const q = query(
    collection(db, 'user_inbox_notifications', uid, 'items'),
    orderBy('createdAtMs', 'desc'),
    limit(pageSize)
  );
  const unsubFs = onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      for (const docSnap of snap.docs) {
        const mapped = mapRawInboxDoc(docSnap.id, docSnap.data(), uid);
        if (mapped.expiresAtMs && mapped.expiresAtMs <= now) continue;
        const prev = byId.get(mapped.id);
        byId.set(mapped.id, {
          ...mapped,
          read: Boolean(mapped.read || prev?.read),
          readAtMs: mapped.readAtMs || prev?.readAtMs,
        });
      }
      emitMerged();
    },
    () => {
      emitMerged();
    }
  );

  return () => {
    unsubFs();
    if (typeof window !== 'undefined') {
      window.removeEventListener('nexus:global-notif-arrived', onPushArrived);
    }
  };
}

export async function fetchOlderInboxNotifications(
  uid: string,
  beforeCreatedAtMs: number,
  pageSize = 30
): Promise<{ items: GlobalInboxNotification[]; hasMore: boolean }> {
  if (!uid || !beforeCreatedAtMs) return { items: [], hasMore: false };
  const byId = new Map<string, GlobalInboxNotification>();
  let hasMore = false;

  try {
    const q = query(
      collection(db, 'user_inbox_notifications', uid, 'items'),
      orderBy('createdAtMs', 'desc'),
      startAfter(beforeCreatedAtMs),
      limit(pageSize + 1)
    );
    const snap = await getDocs(q);
    const docs = snap.docs;
    if (docs.length > pageSize) {
      hasMore = true;
    }
    for (const d of docs.slice(0, pageSize)) {
      byId.set(d.id, mapRawInboxDoc(d.id, d.data(), uid));
    }
  } catch {
    // Fall through to server archive
  }

  if (auth.currentUser) {
    try {
      const res = await apiFetch(
        `/api/notifications/inbox?limit=${pageSize}&beforeMs=${encodeURIComponent(String(beforeCreatedAtMs))}`,
        { method: 'GET', withAuth: true, silent: true }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          items?: GlobalInboxNotification[];
          hasMore?: boolean;
        };
        if (json.hasMore) hasMore = true;
        for (const it of json.items || []) {
          if (it?.id && !byId.has(it.id)) {
            byId.set(it.id, { ...it, source: 'inbox' });
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    items: Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs),
    hasMore,
  };
}

export async function setInboxNotificationReadState(
  uid: string,
  notifIds: string[],
  read: boolean
): Promise<void> {
  if (!uid || notifIds.length === 0) return;
  const now = Date.now();
  const payload = { read, readAtMs: read ? now : 0 };

  if (notifIds.length === 1) {
    await updateDoc(doc(db, 'user_inbox_notifications', uid, 'items', notifIds[0]), payload).catch(
      () => {}
    );
  } else {
    const batch = writeBatch(db);
    for (const id of notifIds.slice(0, 400)) {
      batch.update(doc(db, 'user_inbox_notifications', uid, 'items', id), payload);
    }
    await batch.commit().catch(() => {});
  }

  if (auth.currentUser) {
    await apiFetch('/api/notifications/inbox/action', {
      method: 'POST',
      withAuth: true,
      silent: true,
      body: JSON.stringify({
        action: read ? 'mark_read' : 'mark_unread',
        notifIds: notifIds.slice(0, 40),
      }),
    }).catch(() => {});
  }
}

export async function markAllInboxNotificationsRead(
  uid: string,
  unreadInboxIds: string[]
): Promise<void> {
  if (!uid) return;
  if (unreadInboxIds.length > 0) {
    await setInboxNotificationReadState(uid, unreadInboxIds, true);
  }
  if (auth.currentUser) {
    await apiFetch('/api/notifications/inbox/action', {
      method: 'POST',
      withAuth: true,
      silent: true,
      body: JSON.stringify({ action: 'mark_all_read' }),
    }).catch(() => {});
  }
}

export async function deleteInboxNotification(uid: string, notifId: string): Promise<void> {
  if (!uid || !notifId) return;
  await deleteDoc(doc(db, 'user_inbox_notifications', uid, 'items', notifId)).catch(() => {});
  if (auth.currentUser) {
    await apiFetch('/api/notifications/inbox/action', {
      method: 'POST',
      withAuth: true,
      silent: true,
      body: JSON.stringify({ action: 'delete', notifIds: [notifId] }),
    }).catch(() => {});
  }
}

export async function clearAllInboxNotifications(uid: string, inboxIds: string[]): Promise<void> {
  if (!uid) return;
  if (inboxIds.length > 0) {
    const batch = writeBatch(db);
    for (const id of inboxIds.slice(0, 400)) {
      batch.delete(doc(db, 'user_inbox_notifications', uid, 'items', id));
    }
    await batch.commit().catch(() => {});
  }
  if (auth.currentUser) {
    await apiFetch('/api/notifications/inbox/action', {
      method: 'POST',
      withAuth: true,
      silent: true,
      body: JSON.stringify({ action: 'clear_all' }),
    }).catch(() => {});
  }
}

const recentClientEventKeys = new Map<string, number>();

export async function emitClientGlobalNotificationEvent(params: {
  targetUid?: string;
  category: NexusNotificationCategory;
  eventType: string;
  title: string;
  message: string;
  details?: string;
  priority?: NotificationPriority;
  destination?: NexusNotificationDestination;
  dedupeKey?: string;
  metadata?: Record<string, string | number | boolean>;
}): Promise<void> {
  if (!auth.currentUser) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  if (params.dedupeKey) {
    const last = recentClientEventKeys.get(params.dedupeKey) || 0;
    if (Date.now() - last < 60_000) return;
    recentClientEventKeys.set(params.dedupeKey, Date.now());
  }

  await apiFetch('/api/notifications/event', {
    method: 'POST',
    withAuth: true,
    silent: true,
    keepalive: true,
    body: JSON.stringify({
      targetUid: params.targetUid || auth.currentUser.uid,
      category: params.category,
      eventType: params.eventType,
      title: params.title,
      message: params.message,
      details: params.details,
      priority: params.priority,
      destination: params.destination,
      dedupeKey: params.dedupeKey,
      metadata: params.metadata,
    }),
  }).catch(() => {});
}

export async function fetchAdminNotificationControl(): Promise<{
  config: GlobalNotificationControlConfig;
  deliveryLogs: NotificationDeliveryLog[];
  pushStats: { registeredUsers: number; registeredDevices: number };
}> {
  const res = await apiFetch('/api/admin/notifications/control', {
    method: 'GET',
    withAuth: true,
  });
  const json = (await res.json()) as {
    ok?: boolean;
    config?: GlobalNotificationControlConfig;
    deliveryLogs?: NotificationDeliveryLog[];
    pushStats?: { registeredUsers: number; registeredDevices: number };
    error?: string;
  };
  if (!res.ok || !json.config) {
    throw new Error(json.error || 'Failed to load Global Notification Control Panel.');
  }
  return {
    config: json.config,
    deliveryLogs: Array.isArray(json.deliveryLogs) ? json.deliveryLogs : [],
    pushStats: json.pushStats || { registeredUsers: 0, registeredDevices: 0 },
  };
}

export async function saveAdminNotificationControl(
  config: Partial<GlobalNotificationControlConfig>
): Promise<GlobalNotificationControlConfig> {
  const res = await apiFetch('/api/admin/notifications/control', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(config),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    config?: GlobalNotificationControlConfig;
    error?: string;
  };
  if (!res.ok || !json.config) {
    throw new Error(json.error || 'Failed to save Global Notification settings.');
  }
  return json.config;
}
