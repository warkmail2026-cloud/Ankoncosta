import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { apiFetch } from './apiClient';
import {
  NexusNotificationCategory,
  NexusNotificationDestination,
  NotificationPriority,
  SmartNotificationRecord,
  UserNotificationReadsRecord,
} from '../types';

export function subscribeUserSmartNotifications(
  uid: string | undefined,
  isAdmin: boolean,
  onData: (items: SmartNotificationRecord[]) => void
): () => void {
  if (!uid) {
    onData([]);
    return () => {};
  }

  let broadcastList: SmartNotificationRecord[] = [];
  let targetedList: SmartNotificationRecord[] = [];

  const emit = () => {
    const map = new Map<string, SmartNotificationRecord>();
    for (const n of broadcastList) map.set(n.id, n);
    for (const n of targetedList) map.set(n.id, n);
    const merged = Array.from(map.values()).sort(
      (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)
    );
    onData(merged);
  };

  const unsubAll = onSnapshot(
    query(collection(db, 'user_notifications'), where('targetMode', '==', 'all'), limit(50)),
    (snap) => {
      broadcastList = snap.docs.map((d) => d.data() as SmartNotificationRecord);
      emit();
    },
    () => {
      broadcastList = [];
      emit();
    }
  );

  const unsubSel = onSnapshot(
    query(collection(db, 'user_notifications'), where('targetUids', 'array-contains', uid), limit(50)),
    (snap) => {
      targetedList = snap.docs.map((d) => d.data() as SmartNotificationRecord);
      emit();
    },
    () => {
      targetedList = [];
      emit();
    }
  );

  return () => {
    unsubAll();
    unsubSel();
  };
}

export function subscribeUserNotificationReads(
  uid: string | undefined,
  onData: (reads: UserNotificationReadsRecord) => void
): () => void {
  if (!uid) {
    onData({ uid: '', readIds: [], dismissedIds: [], updatedAtMs: 0 });
    return () => {};
  }
  return onSnapshot(
    doc(db, 'user_notification_reads', uid),
    (snap) => {
      if (!snap.exists()) {
        onData({ uid, readIds: [], dismissedIds: [], updatedAtMs: 0 });
        return;
      }
      const d = snap.data() as Partial<UserNotificationReadsRecord>;
      onData({
        uid,
        readIds: Array.isArray(d.readIds) ? d.readIds : [],
        dismissedIds: Array.isArray(d.dismissedIds) ? d.dismissedIds : [],
        updatedAtMs: Number(d.updatedAtMs || 0),
      });
    },
    () => {
      onData({ uid, readIds: [], dismissedIds: [], updatedAtMs: 0 });
    }
  );
}

export async function markSmartNotificationsRead(
  uid: string,
  notifIds: string[],
  current: UserNotificationReadsRecord
): Promise<void> {
  if (!uid || notifIds.length === 0) return;
  const merged = Array.from(new Set([...current.readIds, ...notifIds])).slice(-280);
  await setDoc(doc(db, 'user_notification_reads', uid), {
    uid,
    readIds: merged,
    dismissedIds: (current.dismissedIds || []).slice(-280),
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

export async function markSmartNotificationsUnread(
  uid: string,
  notifIds: string[],
  current: UserNotificationReadsRecord
): Promise<void> {
  if (!uid || notifIds.length === 0) return;
  const dropSet = new Set(notifIds);
  const remaining = current.readIds.filter((id) => !dropSet.has(id));
  await setDoc(doc(db, 'user_notification_reads', uid), {
    uid,
    readIds: remaining.slice(-280),
    dismissedIds: (current.dismissedIds || []).slice(-280),
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

export async function dismissSmartNotifications(
  uid: string,
  notifIds: string[],
  current: UserNotificationReadsRecord
): Promise<void> {
  if (!uid || notifIds.length === 0) return;
  const mergedDismissed = Array.from(
    new Set([...(current.dismissedIds || []), ...notifIds])
  ).slice(-280);
  const mergedRead = Array.from(new Set([...current.readIds, ...notifIds])).slice(-280);
  await setDoc(doc(db, 'user_notification_reads', uid), {
    uid,
    readIds: mergedRead,
    dismissedIds: mergedDismissed,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

export async function sendSmartAdminNotification(params: {
  title: string;
  message: string;
  priority: NotificationPriority;
  targetMode: 'all' | 'selected';
  targetUids: string[];
  adminUid: string;
  adminEmail?: string;
  dispatchPush?: boolean;
  category?: NexusNotificationCategory;
  destination?: NexusNotificationDestination;
}): Promise<{ notifId: string; deliveredDevices: number; targetedUsers: number }> {
  const notifId = `sn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  const cleanTargetUids =
    params.targetMode === 'selected'
      ? Array.from(new Set(params.targetUids.map((u) => u.trim()).filter(Boolean))).slice(0, 200)
      : [];

  if (params.targetMode === 'selected' && cleanTargetUids.length === 0) {
    throw new Error('Select at least one recipient user for targeted notifications.');
  }

  let pushResult = { deliveredDevices: 0, targetedUsers: 0 };
  if (params.dispatchPush !== false && auth.currentUser) {
    const res = await apiFetch('/api/admin/notifications/send', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        notifId,
        title: params.title.trim().slice(0, 120),
        message: params.message.trim().slice(0, 600),
        priority: params.priority,
        targetMode: params.targetMode,
        targetUids: cleanTargetUids,
        category: params.category || 'admin',
        destination: params.destination || { kind: 'admin_announcement', targetId: notifId },
      }),
    }).catch(() => null);
    if (res && res.ok) {
      const json = (await res.json().catch(() => ({}))) as {
        deliveredDevices?: number;
        targetedUsers?: number;
      };
      pushResult = {
        deliveredDevices: Number(json.deliveredDevices || 0),
        targetedUsers: Number(json.targetedUsers || 0),
      };
    }
  }

  await setDoc(doc(db, 'user_notifications', notifId), {
    id: notifId,
    title: params.title.trim().slice(0, 120),
    message: params.message.trim().slice(0, 600),
    priority: params.priority,
    targetMode: params.targetMode,
    targetUids: cleanTargetUids,
    category: params.category || 'admin',
    ...(params.destination ? { destination: params.destination } : {}),
    pushSentCount: pushResult.deliveredDevices,
    createdByUid: params.adminUid,
    ...(params.adminEmail ? { createdByEmail: params.adminEmail.slice(0, 120) } : {}),
    createdAtMs: now,
    createdAt: serverTimestamp(),
  });

  return {
    notifId,
    deliveredDevices: pushResult.deliveredDevices,
    targetedUsers: pushResult.targetedUsers,
  };
}

export async function deleteSmartNotification(notifId: string): Promise<void> {
  await deleteDoc(doc(db, 'user_notifications', notifId));
}
