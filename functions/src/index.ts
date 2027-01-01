import crypto from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions/v2';
import { onValueWritten } from 'firebase-functions/v2/database';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

initializeApp();

const DATABASE_ID = 'ai-studio-chatwithfriend-5325aedb-9320-4480-a5c2-f7d39db915ae';
const db = getFirestore(DATABASE_ID);
const messaging = getMessaging();

const WARM_CACHE_TTL_MS = 60_000;
const senderAvatarCache = new Map<string, { url: string; expiresAtMs: number }>();
interface CachedAppBranding {
  appName: string;
  badgeLogo: string;
}

let appBrandingCache: { value: CachedAppBranding; expiresAtMs: number } | null = null;

async function getCachedAppBranding(): Promise<CachedAppBranding> {
  const now = Date.now();
  if (appBrandingCache && now < appBrandingCache.expiresAtMs) {
    return appBrandingCache.value;
  }
  try {
    const snap = await db.doc('app_config/branding').get();
    const data = snap.exists ? snap.data() : undefined;
    const rawName = String(data?.appName || '').trim();
    const appName = rawName || 'NEXUS CHAT PRO';
    const rawLogo = String(data?.logoUrl || '').trim();
    const updatedAtMs = Number(data?.updatedAtMs || 0) || 1;
    const badgeLogo =
      rawLogo && rawLogo !== '/cwf-logo.svg'
        ? `/api/app-icon/192.png?v=${updatedAtMs}`
        : '/pwa-192x192.png';
    const value = { appName, badgeLogo };
    appBrandingCache = { value, expiresAtMs: now + WARM_CACHE_TTL_MS };
    return value;
  } catch {
    return appBrandingCache?.value || { appName: 'NEXUS CHAT PRO', badgeLogo: '/pwa-192x192.png' };
  }
}

async function getCachedSenderAvatarUrl(senderUid: string): Promise<string> {
  const now = Date.now();
  const hit = senderAvatarCache.get(senderUid);
  if (hit && now < hit.expiresAtMs) {
    return hit.url;
  }
  const senderSnap = await db.doc(`users/${senderUid}`).get().catch(() => null);
  const url = resolveHttpsAvatarUrl(senderSnap?.data()?.avatarUrl);
  if (senderAvatarCache.size >= 500) {
    const oldest = senderAvatarCache.keys().next().value;
    if (oldest) senderAvatarCache.delete(oldest);
  }
  senderAvatarCache.set(senderUid, { url, expiresAtMs: now + WARM_CACHE_TTL_MS });
  return url;
}

/**
 * Atomic, one-time Super Admin bootstrap Cloud Function.
 * Only succeeds if system_security/super_admin_lock does not exist yet.
 * Permanently locks out future public Super Admin claims.
 */
export const initializeSuperAdmin = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authentication required to initialize Super Admin.');
  }
  const uid = request.auth.uid;
  const email = String(request.auth.token.email || '');
  const displayName = String(request.data?.displayName || email.split('@')[0] || 'Super Admin').slice(0, 80);

  const lockRef = db.doc('system_security/super_admin_lock');
  const adminRef = db.doc(`admins/${uid}`);

  await db.runTransaction(async (tx) => {
    const lockSnap = await tx.get(lockRef);
    if (lockSnap.exists) {
      throw new HttpsError('already-exists', 'Super Admin has already been initialized and locked.');
    }
    tx.set(lockRef, {
      superAdminUid: uid,
      superAdminEmail: email,
      locked: true,
      initializedAt: FieldValue.serverTimestamp(),
    });
    tx.set(adminRef, {
      uid,
      email,
      displayName,
      role: 'super_admin',
      active: true,
      addedByUid: uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  return { ok: true, uid, role: 'super_admin' };
});

/**
 * Mirrors Firebase Realtime Database presence transitions (including abrupt onDisconnect events)
 * into Firestore `presence/{uid}` while preserving the 6-minute online grace window timestamps.
 */
export const syncRtdbPresenceToFirestore = onValueWritten(
  '/presence/{uid}',
  async (event) => {
    const uid = event.params.uid;
    const after = event.data.after.val() as
      | { online?: boolean; lastActiveAtMs?: number; disconnectedAtMs?: number }
      | null;

    if (!uid || !after) return;

    await db.doc(`presence/${uid}`).set(
      {
        uid,
        online: Boolean(after.online),
        lastActiveAtMs: Number(after.lastActiveAtMs) || Date.now(),
        disconnectedAtMs: Number(after.disconnectedAtMs) || 0,
        lastSeen: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
);

/**
 * Automatically removes expired stories (past 24h / 48h / 72h expiresAtMs) every 30 minutes.
 */
export const cleanupExpiredStories = onSchedule('every 30 minutes', async () => {
  const nowMs = Date.now();
  const expiredSnap = await db
    .collection('stories')
    .where('expiresAtMs', '<=', nowMs)
    .select()
    .limit(200)
    .get();

  if (expiredSnap.empty) return;

  const batch = db.batch();
  expiredSnap.docs.forEach((docSnap) => {
    batch.delete(docSnap.ref);
  });
  await batch.commit();
});

function isWithinDndWindow(notifSettings: Record<string, unknown> | undefined): boolean {
  if (!notifSettings || !notifSettings.dndEnabled) return false;
  const start = Number(notifSettings.dndStartHour ?? 22);
  const end = Number(notifSettings.dndEndHour ?? 7);
  if (Number.isNaN(start) || Number.isNaN(end) || start === end) return false;
  const hour = new Date().getHours();
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

function resolveHttpsAvatarUrl(raw: unknown): string {
  const clean = String(raw || '').trim();
  return /^https:\/\//i.test(clean) && clean.length <= 750 ? clean : '';
}

function formatMessagePreview(
  type: unknown,
  text: unknown,
  showPreview: boolean
): string {
  if (!showPreview) return 'New message received';
  const cleanText = String(text || '').trim();
  if (cleanText) return cleanText.slice(0, 180);
  const cleanType = String(type || 'text').toLowerCase();
  if (cleanType === 'image') return 'Photo';
  if (cleanType === 'video') return 'Video';
  if (cleanType === 'voice' || cleanType === 'audio') return 'Voice message';
  if (cleanType === 'document') return 'Document';
  if (cleanType === 'location') return 'Location';
  if (cleanType === 'poll') return 'Poll';
  return 'New message';
}

function isValidFcmRegistrationToken(token: unknown): token is string {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length < 20 || trimmed.length > 512) return false;
  // Raw Web Push endpoints are handled via serverPush.ts VAPID; FCM tokens are opaque registration tokens
  if (/^https?:\/\//i.test(trimmed)) return false;
  return true;
}

async function dispatchFcmToRecipient(params: {
  recipientUid: string;
  senderUid: string;
  chatId: string;
  messageId: string;
  isGroup: boolean;
  senderName: string;
  chatName: string;
  senderAvatarUrl: string;
  messageType: string;
  messageText: string;
}): Promise<void> {
  const {
    recipientUid,
    senderUid,
    chatId,
    messageId,
    isGroup,
    senderName,
    chatName,
    messageType,
    messageText,
  } = params;

  const [tokenSnap, devicesSnap, userChatSnap, recipientSettingsSnap] = await Promise.all([
    db.doc(`user_push_tokens/${recipientUid}`).get(),
    db.collection(`user_push_tokens/${recipientUid}/devices`).where('enabled', '==', true).select('fcmToken', 'enabled').get(),
    db.doc(`userChats/${recipientUid}/items/${chatId}`).get(),
    db.doc(`user_settings/${recipientUid}`).get(),
  ]);

  const tokenData = tokenSnap.exists
    ? (tokenSnap.data() as { token?: string; browserNotifications?: boolean })
    : null;
  if (tokenData && tokenData.browserNotifications === false) return;

  const muted = Boolean(userChatSnap.exists && userChatSnap.data()?.muted);
  if (muted) return;

  const settingsData = recipientSettingsSnap.exists
    ? (recipientSettingsSnap.data() as { notifications?: Record<string, unknown> })
    : null;
  const notif = settingsData?.notifications;

  if (notif?.allNotificationsEnabled === false) return;
  if (!isGroup && notif?.messageNotifications === false) return;
  if (isGroup && notif?.groupNotifications === false) return;
  if (isWithinDndWindow(notif)) return;

  const isHighPriority = notif?.highPriorityNotifications !== false;

  const tokenTargets = new Map<string, Array<{ type: 'root' | 'device'; deviceId?: string }>>();
  const addTarget = (tok: unknown, source: { type: 'root' | 'device'; deviceId?: string }) => {
    if (!isValidFcmRegistrationToken(tok)) return;
    const list = tokenTargets.get(tok) || [];
    list.push(source);
    tokenTargets.set(tok, list);
  };

  if (tokenData?.token) {
    addTarget(tokenData.token, { type: 'root' });
  }
  devicesSnap.docs.forEach((d) => {
    const devData = d.data() as { fcmToken?: string; enabled?: boolean };
    if (devData.enabled !== false && devData.fcmToken) {
      addTarget(devData.fcmToken, { type: 'device', deviceId: d.id });
    }
  });

  const tokens = Array.from(tokenTargets.keys());
  if (tokens.length === 0) return;

  const showPreview = notif?.showMessagePreview !== false;
  const messageTone = String(notif?.messageTone || 'Chime (Default)');
  const silent = messageTone === 'Silent';
  const bodyText = formatMessagePreview(messageType, messageText, showPreview);

  const [unreadChatsSnap, resolvedAvatar, appBranding] = await Promise.all([
    db
      .collection(`userChats/${recipientUid}/items`)
      .where('unreadCount', '>', 0)
      .select('unreadCount', 'archived')
      .limit(100)
      .get(),
    resolveHttpsAvatarUrl(params.senderAvatarUrl)
      ? Promise.resolve(resolveHttpsAvatarUrl(params.senderAvatarUrl))
      : getCachedSenderAvatarUrl(senderUid),
    getCachedAppBranding(),
  ]);
  const senderAvatarUrl = resolvedAvatar;
  const { appName, badgeLogo } = appBranding;

  let totalUnread = 0;
  unreadChatsSnap.docs.forEach((docSnap) => {
    const d = docSnap.data() as { unreadCount?: number; archived?: boolean };
    if (!d.archived) {
      totalUnread += Math.max(0, Number(d.unreadCount) || 0);
    }
  });
  totalUnread = Math.max(1, totalUnread);

  const notifTitle = isGroup ? `${senderName} · ${chatName}` : senderName;
  const targetUrl = `/?chatId=${encodeURIComponent(chatId)}`;

  const multicastRes = await messaging.sendEachForMulticast({
    tokens,
    data: {
      kind: 'message',
      appName,
      chatId,
      isGroup: isGroup ? 'true' : 'false',
      messageId,
      senderUid,
      senderName,
      chatName,
      senderAvatarUrl,
      icon: senderAvatarUrl || badgeLogo,
      badge: badgeLogo,
      preview: bodyText,
      showPreview: showPreview ? 'true' : 'false',
      silent: silent ? 'true' : 'false',
      timestampMs: String(Date.now()),
      totalUnread: String(totalUnread),
      url: targetUrl,
    },
    android: {
      priority: isHighPriority ? 'high' : 'normal',
      collapseKey: `cwf_chat_${chatId}`,
      notification: {
        channelId: isGroup ? 'cwf_groups' : 'cwf_messages',
        tag: `cwf_chat_${chatId}`,
        title: notifTitle,
        body: bodyText,
        icon: 'ic_cwf_notification',
        color: '#25D366',
        sound: silent ? undefined : 'default',
      },
    },
    apns: {
      headers: {
        'apns-priority': isHighPriority ? '10' : '5',
        'apns-collapse-id': `cwf_chat_${chatId}`,
      },
      payload: {
        aps: {
          badge: totalUnread,
          sound: silent ? undefined : 'default',
          'thread-id': chatId,
          'mutable-content': 1,
        },
      },
    },
    webpush: {
      headers: {
        Urgency: isHighPriority ? 'high' : 'normal',
        TTL: '86400',
      },
      fcmOptions: {
        link: targetUrl,
      },
    },
  });

  // Automatically prune expired / unregistered FCM tokens
  if (multicastRes.failureCount > 0) {
    const cleanupWrites: Array<Promise<unknown>> = [];
    multicastRes.responses.forEach((resp, idx) => {
      if (resp.success) return;
      const code = resp.error?.code || '';
      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token'
      ) {
        const badToken = tokens[idx];
        const sources = tokenTargets.get(badToken) || [];
        sources.forEach((src) => {
          if (src.type === 'root') {
            cleanupWrites.push(
              db
                .doc(`user_push_tokens/${recipientUid}`)
                .set({ token: '', updatedAt: FieldValue.serverTimestamp() }, { merge: true })
                .catch(() => {})
            );
          } else if (src.deviceId) {
            cleanupWrites.push(
              db
                .doc(`user_push_tokens/${recipientUid}/devices/${src.deviceId}`)
                .set(
                  { fcmToken: '', updatedAtMs: Date.now(), updatedAt: FieldValue.serverTimestamp() },
                  { merge: true }
                )
                .catch(() => {})
            );
          }
        });
      }
    });
    if (cleanupWrites.length > 0) {
      await Promise.all(cleanupWrites);
    }
  }
}

/**
 * Server-side safety check rejecting private messages if either participant has blocked the other,
 * and dispatching real FCM push notifications across all registered devices when permitted.
 */
export const enforceBlockedMessageGuard = onDocumentCreated(
  {
    database: DATABASE_ID,
    document: 'chats/{chatId}/messages/{messageId}',
  },
  async (event) => {
    const data = event.data?.data() as
      | {
          senderId?: string;
          recipientId?: string;
          senderName?: string;
          text?: string;
          type?: string;
        }
      | undefined;
    if (!data?.senderId || !data?.recipientId) return;

    const [blkA, blkB, legacyBlkA, legacyBlkB] = await Promise.all([
      db.doc(`blockedUsers/blk_${data.recipientId}_${data.senderId}`).get(),
      db.doc(`blockedUsers/blk_${data.senderId}_${data.recipientId}`).get(),
      db.doc(`user_blocks/blk_${data.recipientId}_${data.senderId}`).get(),
      db.doc(`user_blocks/blk_${data.senderId}_${data.recipientId}`).get(),
    ]);

    if (blkA.exists || blkB.exists || legacyBlkA.exists || legacyBlkB.exists) {
      await event.data?.ref.delete();
      return;
    }

    try {
      const chatSnap = await db.doc(`chats/${event.params.chatId}`).get();
      const chatData = chatSnap.exists ? chatSnap.data() : null;
      const participantAvatars =
        (chatData?.participantAvatars as Record<string, string> | undefined) || {};
      const senderName = String(data.senderName || 'Friend').slice(0, 80);

      await dispatchFcmToRecipient({
        recipientUid: data.recipientId,
        senderUid: data.senderId,
        chatId: event.params.chatId,
        messageId: event.params.messageId,
        isGroup: false,
        senderName,
        chatName: senderName,
        senderAvatarUrl: participantAvatars[data.senderId] || '',
        messageType: String(data.type || 'text'),
        messageText: String(data.text || ''),
      });
    } catch (err) {
      logger.warn('Direct push dispatch skipped:', err instanceof Error ? err.message : err);
    }
  }
);

/**
 * Dispatches FCM push notifications to all group members (excluding sender) on new group messages.
 */
export const onGroupMessageNotifyPush = onDocumentCreated(
  {
    database: DATABASE_ID,
    document: 'groupChats/{groupId}/groupMessages/{messageId}',
  },
  async (event) => {
    const data = event.data?.data() as
      | {
          senderId?: string;
          senderName?: string;
          text?: string;
          type?: string;
        }
      | undefined;
    if (!data?.senderId) return;

    try {
      const groupSnap = await db.doc(`groupChats/${event.params.groupId}`).get();
      if (!groupSnap.exists) return;
      const groupData = groupSnap.data() as {
        name?: string;
        memberIds?: string[];
        memberProfiles?: Record<string, { fullName?: string; avatarUrl?: string }>;
      };

      const memberIds = Array.isArray(groupData.memberIds) ? groupData.memberIds : [];
      const recipients = Array.from(
        new Set(memberIds.filter((uid) => Boolean(uid) && uid !== data.senderId))
      );
      if (recipients.length === 0) return;

      const senderName = String(
        data.senderName || groupData.memberProfiles?.[data.senderId]?.fullName || 'Member'
      ).slice(0, 80);
      const chatName = String(groupData.name || 'Group Chat').slice(0, 80);
      const senderAvatarUrl = groupData.memberProfiles?.[data.senderId]?.avatarUrl || '';

      await Promise.all(
        recipients.map((recipientUid) =>
          dispatchFcmToRecipient({
            recipientUid,
            senderUid: data.senderId!,
            chatId: event.params.groupId,
            messageId: event.params.messageId,
            isGroup: true,
            senderName,
            chatName,
            senderAvatarUrl,
            messageType: String(data.type || 'text'),
            messageText: String(data.text || ''),
          }).catch(() => {})
        )
      );
    } catch (err) {
      logger.warn('Group push dispatch skipped:', err instanceof Error ? err.message : err);
    }
  }
);

function resolveNotificationChannelId(rawKind: string): string {
  const k = rawKind.toLowerCase();
  if (k.includes('call') || k.includes('missed')) return 'cwf_calls';
  if (k.includes('pay') || k.includes('sub') || k.includes('bill') || k.includes('bank')) return 'cwf_payments';
  if (k.includes('sec') || k.includes('login') || k.includes('suspend') || k.includes('alert')) return 'cwf_alerts';
  if (k.includes('update') || k.includes('version') || k.includes('announce')) return 'cwf_updates';
  return 'cwf_alerts';
}

async function dispatchSystemFcmToUser(params: {
  recipientUid: string;
  title: string;
  body: string;
  kind: string;
  tag: string;
  url: string;
  priority?: 'high' | 'normal';
  bypassDnd?: boolean;
}): Promise<void> {
  const { recipientUid, title, body, kind, tag, url } = params;
  if (!recipientUid) return;

  const [tokenSnap, devicesSnap, settingsSnap, appBranding] = await Promise.all([
    db.doc(`user_push_tokens/${recipientUid}`).get(),
    db.collection(`user_push_tokens/${recipientUid}/devices`).where('enabled', '==', true).select('fcmToken', 'enabled').get(),
    db.doc(`user_settings/${recipientUid}`).get(),
    getCachedAppBranding(),
  ]);

  const tokenData = tokenSnap.exists
    ? (tokenSnap.data() as { token?: string; browserNotifications?: boolean })
    : null;
  if (tokenData && tokenData.browserNotifications === false) return;

  const notifSettings = settingsSnap.exists
    ? ((settingsSnap.data() as { notifications?: Record<string, unknown> })?.notifications || undefined)
    : undefined;
  if (notifSettings?.allNotificationsEnabled === false && !params.bypassDnd) return;
  if (!params.bypassDnd && isWithinDndWindow(notifSettings)) return;

  const tokenTargets = new Map<string, Array<{ type: 'root' | 'device'; deviceId?: string }>>();
  const addTarget = (tok: unknown, source: { type: 'root' | 'device'; deviceId?: string }) => {
    if (!isValidFcmRegistrationToken(tok)) return;
    const list = tokenTargets.get(tok) || [];
    list.push(source);
    tokenTargets.set(tok, list);
  };

  if (tokenData?.token) addTarget(tokenData.token, { type: 'root' });
  devicesSnap.docs.forEach((d) => {
    const devData = d.data() as { fcmToken?: string; enabled?: boolean };
    if (devData.enabled !== false && devData.fcmToken) {
      addTarget(devData.fcmToken, { type: 'device', deviceId: d.id });
    }
  });

  const tokens = Array.from(tokenTargets.keys());
  if (tokens.length === 0) return;

  const channelId = resolveNotificationChannelId(kind);
  const isHighPriority = params.priority !== 'normal' && notifSettings?.highPriorityNotifications !== false;
  const silent = String(notifSettings?.messageTone || '') === 'Silent' && !params.bypassDnd;

  const multicastRes = await messaging.sendEachForMulticast({
    tokens,
    data: {
      kind,
      appName: appBranding.appName,
      title: title.slice(0, 120),
      body: body.slice(0, 260),
      preview: body.slice(0, 260),
      badge: appBranding.badgeLogo,
      icon: appBranding.badgeLogo,
      channelId,
      tag: tag.slice(0, 96),
      silent: silent ? 'true' : 'false',
      timestampMs: String(Date.now()),
      url,
    },
    android: {
      priority: isHighPriority ? 'high' : 'normal',
      collapseKey: tag.slice(0, 64),
      notification: {
        channelId,
        tag: tag.slice(0, 96),
        title: title.slice(0, 120),
        body: body.slice(0, 260),
        icon: 'ic_cwf_notification',
        color: '#25D366',
        sound: silent ? undefined : 'default',
      },
    },
    apns: {
      headers: {
        'apns-priority': isHighPriority ? '10' : '5',
        'apns-collapse-id': tag.slice(0, 64),
      },
      payload: {
        aps: {
          alert: { title: title.slice(0, 120), body: body.slice(0, 260) },
          sound: silent ? undefined : 'default',
          'mutable-content': 1,
        },
      },
    },
    webpush: {
      headers: {
        Urgency: isHighPriority ? 'high' : 'normal',
        TTL: '86400',
      },
      fcmOptions: { link: url },
    },
  });

  if (multicastRes.failureCount > 0) {
    const cleanupWrites: Array<Promise<unknown>> = [];
    multicastRes.responses.forEach((resp, idx) => {
      if (resp.success) return;
      const code = resp.error?.code || '';
      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token'
      ) {
        const badToken = tokens[idx];
        const sources = tokenTargets.get(badToken) || [];
        sources.forEach((src) => {
          if (src.type === 'root') {
            cleanupWrites.push(
              db
                .doc(`user_push_tokens/${recipientUid}`)
                .set({ token: '', updatedAt: FieldValue.serverTimestamp() }, { merge: true })
                .catch(() => {})
            );
          } else if (src.deviceId) {
            cleanupWrites.push(
              db
                .doc(`user_push_tokens/${recipientUid}/devices/${src.deviceId}`)
                .set(
                  { fcmToken: '', updatedAtMs: Date.now(), updatedAt: FieldValue.serverTimestamp() },
                  { merge: true }
                )
                .catch(() => {})
            );
          }
        });
      }
    });
    if (cleanupWrites.length > 0) await Promise.all(cleanupWrites);
  }
}

/**
 * Dispatches real FCM missed-call notifications when a missed call_logs record is created.
 */
export const onMissedCallNotifyPush = onDocumentCreated(
  {
    database: DATABASE_ID,
    document: 'call_logs/{logId}',
  },
  async (event) => {
    const data = event.data?.data() as
      | {
          uid?: string;
          contactName?: string;
          direction?: string;
          callType?: string;
          isGroupCall?: boolean;
          pushNotifiedAtMs?: number;
        }
      | undefined;
    if (!data?.uid || data.direction !== 'missed' || data.pushNotifiedAtMs) return;

    try {
      await event.data?.ref.set({ pushNotifiedAtMs: Date.now() }, { merge: true });
      const caller = String(data.contactName || 'Unknown').slice(0, 80);
      const callLabel = data.callType === 'video' ? 'video call' : 'voice call';
      await dispatchSystemFcmToUser({
        recipientUid: data.uid,
        title: data.isGroupCall ? `Missed group ${callLabel}` : `Missed ${callLabel}`,
        body: `You missed a ${callLabel} from ${caller}. Tap to call back.`,
        kind: 'missed_call',
        tag: `cwf_call_${event.params.logId}`,
        url: '/?tab=calls',
        priority: 'high',
      });
    } catch (err) {
      logger.warn('Missed call push skipped:', err instanceof Error ? err.message : err);
    }
  }
);

/**
 * Dispatches real FCM push notifications for user_notifications documents:
 * payment success/failure, subscription expiry reminders, admin announcements,
 * account security alerts, and app update notices.
 */
export const onUserNotificationNotifyPush = onDocumentCreated(
  {
    database: DATABASE_ID,
    document: 'user_notifications/{notifId}',
  },
  async (event) => {
    const data = event.data?.data() as
      | {
          title?: string;
          message?: string;
          priority?: string;
          category?: string;
          targetMode?: string;
          targetUids?: string[];
          pushDispatchedAtMs?: number;
          actionUrl?: string;
        }
      | undefined;
    if (!data?.title || !data?.message || data.pushDispatchedAtMs) return;

    try {
      await event.data?.ref.set({ pushDispatchedAtMs: Date.now() }, { merge: true });
      const kind = String(data.category || data.title || 'nexus_event_notification').toLowerCase();
      const targetUrl =
        typeof data.actionUrl === 'string' && data.actionUrl.startsWith('/')
          ? data.actionUrl
          : '/?open=notifications';
      const isSecurityAlert = kind.includes('security') || kind.includes('suspend') || kind.includes('login');
      const priority: 'high' | 'normal' =
        String(data.priority || '').toLowerCase() === 'low' ? 'normal' : 'high';

      if (data.targetMode === 'selected' && Array.isArray(data.targetUids) && data.targetUids.length > 0) {
        const recipients = Array.from(new Set(data.targetUids.map(String).filter(Boolean))).slice(0, 200);
        await Promise.all(
          recipients.map((uid) =>
            dispatchSystemFcmToUser({
              recipientUid: uid,
              title: String(data.title),
              body: String(data.message),
              kind: 'nexus_event_notification',
              tag: `cwf_notif_${event.params.notifId}`,
              url: targetUrl,
              priority,
              bypassDnd: isSecurityAlert,
            }).catch(() => {})
          )
        );
      } else if (data.targetMode === 'all') {
        const tokensSnap = await db
          .collection('user_push_tokens')
          .where('browserNotifications', '!=', false)
          .limit(300)
          .get();
        await Promise.all(
          tokensSnap.docs.map((docSnap) =>
            dispatchSystemFcmToUser({
              recipientUid: docSnap.id,
              title: String(data.title),
              body: String(data.message),
              kind: 'nexus_event_notification',
              tag: `cwf_notif_${event.params.notifId}`,
              url: targetUrl,
              priority,
            }).catch(() => {})
          )
        );
      }
    } catch (err) {
      logger.warn('User notification push skipped:', err instanceof Error ? err.message : err);
    }
  }
);

/**
 * Returns authoritative server time (UTC ms) so clients cannot bypass
 * the 72-hour Unlimited Chat countdown using device clock manipulation.
 */
export const getTrustedServerTime = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  return { serverTimeMs: Date.now() };
});

/**
 * Periodically transitions expired 72-hour Unlimited Chat global config and user records
 * from ACTIVE to EXPIRED without ever deleting chats or conversations.
 */
export const enforceUnlimitedChatExpiration = onSchedule(
  {
    schedule: 'every 15 minutes',
  },
  async () => {
    const now = Date.now();
    try {
      const globalRef = db.doc('unlimited_chat_config/global');
      const globalSnap = await globalRef.get();
      if (globalSnap.exists) {
        const gData = globalSnap.data() as {
          status?: string;
          expiresAtMs?: number;
        };
        if (
          gData.status === 'ACTIVE' &&
          typeof gData.expiresAtMs === 'number' &&
          gData.expiresAtMs > 0 &&
          now >= gData.expiresAtMs
        ) {
          await globalRef.update({
            status: 'EXPIRED',
            updatedAt: FieldValue.serverTimestamp(),
            updatedAtMs: now,
          });
        }
      }

      const activeUsersSnap = await db
        .collection('user_chat_access')
        .where('status', '==', 'ACTIVE')
        .limit(200)
        .get();

      if (!activeUsersSnap.empty) {
        const batch = db.batch();
        let mutated = 0;
        for (const docSnap of activeUsersSnap.docs) {
          const data = docSnap.data() as { expiresAtMs?: number };
          if (typeof data.expiresAtMs === 'number' && data.expiresAtMs > 0 && now >= data.expiresAtMs) {
            batch.update(docSnap.ref, {
              status: 'EXPIRED',
              updatedAt: FieldValue.serverTimestamp(),
              updatedAtMs: now,
            });
            mutated += 1;
          }
        }
        if (mutated > 0) {
          await batch.commit();
          logger.info(`Expired ${mutated} 72-hour user chat access record(s).`);
        }
      }
    } catch (err) {
      logger.warn('Unlimited Chat expiration sweep warning:', err instanceof Error ? err.message : err);
    }
  }
);

/**
 * Periodically checks active Paid/VIP subscriptions and automatically removes Blue Verified & VIP
 * badges when their expiration timestamp passes, logging audit events & user notices.
 */
export const enforceSubscriptionExpiration = onSchedule(
  {
    schedule: 'every 15 minutes',
  },
  async () => {
    const now = Date.now();
    try {
      const activeSubsSnap = await db
        .collection('user_subscriptions')
        .where('status', '==', 'active')
        .limit(300)
        .get();

      if (activeSubsSnap.empty) return;

      const batch = db.batch();
      let expiredCount = 0;

      for (const subDoc of activeSubsSnap.docs) {
        const data = subDoc.data() as {
          uid?: string;
          planId?: string;
          expiresAtMs?: number;
          expiryReminderSentForMs?: number;
        };
        const uid = data.uid || subDoc.id;
        if (
          data.planId &&
          data.planId !== 'free' &&
          typeof data.expiresAtMs === 'number' &&
          data.expiresAtMs > now &&
          data.expiresAtMs - now <= 24 * 60 * 60 * 1000 &&
          data.expiryReminderSentForMs !== data.expiresAtMs
        ) {
          const remId = `notif_sub_rem_${data.expiresAtMs.toString(36)}_${uid.slice(0, 8)}`;
          batch.update(subDoc.ref, { expiryReminderSentForMs: data.expiresAtMs });
          batch.set(db.doc(`user_notifications/${remId}`), {
            id: remId,
            title: 'Subscription Expiring Soon',
            message: `Your ${String(data.planId).toUpperCase()} subscription expires within 24 hours. Renew in Plans & Subscription to keep your perks.`,
            category: 'subscription_expiry',
            priority: 'high',
            targetMode: 'selected',
            targetUids: [uid],
            actionUrl: '/?settings=subscription',
            createdByUid: 'system',
            createdAtMs: now,
            createdAt: FieldValue.serverTimestamp(),
          });
          expiredCount += 1;
          continue;
        }
        if (
          data.planId &&
          data.planId !== 'free' &&
          typeof data.expiresAtMs === 'number' &&
          data.expiresAtMs > 0 &&
          now >= data.expiresAtMs
        ) {
          batch.update(subDoc.ref, {
            planId: 'free',
            status: 'expired',
            vipBadge: false,
            blueVerified: false,
            updatedAtMs: now,
            updatedAt: FieldValue.serverTimestamp(),
          });

          const badgeRef = db.doc(`public_plan_badges/${uid}`);
          batch.set(
            badgeRef,
            {
              uid,
              planId: 'free',
              vipBadge: false,
              blueVerified: false,
              expiresAtMs: data.expiresAtMs,
              updatedAtMs: now,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );

          const auditId = `aud_exp_${now.toString(36)}_${uid.slice(0, 8)}`;
          batch.set(db.doc(`payment_audit_logs/${auditId}`), {
            id: auditId,
            action: 'plan_expired',
            actorUid: 'system',
            actorEmail: 'scheduler@nexuschat.app',
            targetUid: uid,
            planId: 'free',
            details: `Subscription expired automatically (${String(data.planId).toUpperCase()} -> FREE) and Blue Verified badge removed.`,
            createdAtMs: now,
            createdAt: FieldValue.serverTimestamp(),
          });

          const notifId = `notif_sub_exp_${now.toString(36)}_${uid.slice(0, 8)}`;
          batch.set(db.doc(`user_notifications/${notifId}`), {
            id: notifId,
            title: 'Subscription Expired',
            message:
              'Your Blue Verified subscription has expired and your badge was removed. Renew anytime in Plans & Subscription.',
            category: 'subscription_expiry',
            priority: 'high',
            targetMode: 'selected',
            targetUids: [uid],
            actionUrl: '/?settings=subscription',
            createdByUid: 'system',
            createdAtMs: now,
            createdAt: FieldValue.serverTimestamp(),
          });

          expiredCount += 1;
        }
      }

      if (expiredCount > 0) {
        await batch.commit();
        logger.info(`Processed ${expiredCount} subscription reminder(s)/expiration(s).`);
      }
    } catch (err) {
      logger.warn('Subscription expiration sweep warning:', err instanceof Error ? err.message : err);
    }
  }
);

// ===== NEXUS BANK TRANSACTIONAL CLOUD FUNCTIONS =====

const PRIMARY_BANK_ADMIN_EMAILS = new Set(['ankoncosta65@gmail.com']);

async function assertBankAdminAuth(request: { auth?: { uid?: string; token?: { email?: string; email_verified?: boolean } } }): Promise<{ uid: string; email: string }> {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const email = String(request.auth?.token?.email || '').toLowerCase();
  if (request.auth?.token?.email_verified && PRIMARY_BANK_ADMIN_EMAILS.has(email)) {
    return { uid, email };
  }
  const adminSnap = await db.doc(`admins/${uid}`).get();
  if (!adminSnap.exists || adminSnap.data()?.active === false) {
    throw new HttpsError('permission-denied', 'Verified administrator privileges required.');
  }
  return { uid, email };
}

function makeBankId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}

function generateCfCardNumber(category: string): { cardNumberFormatted: string; last4: string; cardIdCode: string; expiryDate: string } {
  const prefix = category === 'black' ? '4928 9910' : category === 'gold' ? '4928 6020' : '4928 2030';
  const rand4 = () => {
    const b = crypto.randomBytes(4);
    return `${b[0] % 10}${b[1] % 10}${b[2] % 10}${b[3] % 10}`;
  };
  const b3 = rand4();
  const b4 = rand4();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rb = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i += 1) code += chars[rb[i] % chars.length];
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String((d.getFullYear() + 4) % 100).padStart(2, '0');
  return {
    cardNumberFormatted: `${prefix} ${b3} ${b4}`,
    last4: b4,
    cardIdCode: `NXB-${code}`,
    expiryDate: `${mm}/${yy}`,
  };
}

export const nexusBankConvertXp = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in required.');
  const xpAmount = Math.floor(Number(request.data?.xpAmount || 0));
  if (xpAmount <= 0) throw new HttpsError('invalid-argument', 'Positive XP amount required.');

  return db.runTransaction(async (tx) => {
    const [cfgSnap, accSnap, gamingSnap] = await Promise.all([
      tx.get(db.doc('nexus_bank_config/global')),
      tx.get(db.doc(`nexus_bank_accounts/${uid}`)),
      tx.get(db.doc(`gaming_profiles/${uid}`)),
    ]);

    const cfg = cfgSnap.exists ? (cfgSnap.data() as Record<string, unknown>) : {};
    if (cfg.enabled === false) throw new HttpsError('failed-precondition', 'NEXUS BANK is disabled.');
    if (cfg.xpPaymentEnabled === false) throw new HttpsError('failed-precondition', 'XP conversion is disabled.');
    const xpPerCredit = Math.max(1, Number(cfg.xpPerCredit || 10));
    const minXpConversion = Math.max(1, Number(cfg.minXpConversion || 50));
    const currencyCode = String(cfg.currencyCode || 'NXC');

    if (xpAmount < minXpConversion) {
      throw new HttpsError('invalid-argument', `Minimum XP conversion is ${minXpConversion}.`);
    }

    const acc = accSnap.exists ? (accSnap.data() as Record<string, unknown>) : {};
    if (acc.status && acc.status !== 'active') {
      throw new HttpsError('failed-precondition', 'Bank account is not active.');
    }

    const earnedTotal = Math.max(Number(gamingSnap.data()?.xp || 0), Number(acc.xpEarnedTotal || 0));
    const adminBonus = Math.max(0, Number(acc.xpAdminBonus || 0));
    const convertedTotal = Math.max(0, Number(acc.xpConvertedTotal || 0));
    const spentTotal = Math.max(0, Number(acc.xpSpentTotal || 0));
    const xpAvailable = Math.max(0, earnedTotal + adminBonus - convertedTotal - spentTotal);

    if (xpAmount > xpAvailable) {
      throw new HttpsError('failed-precondition', 'Insufficient available XP.');
    }

    const creditsAdded = Math.round((xpAmount / xpPerCredit) * 100) / 100;
    const prevBal = Number(acc.balance || 0);
    const nextBal = Math.round((prevBal + creditsAdded) * 100) / 100;
    const now = Date.now();
    const txId = makeBankId('tx');

    tx.set(
      db.doc(`nexus_bank_accounts/${uid}`),
      {
        uid,
        balance: nextBal,
        totalCredited: Math.round((Number(acc.totalCredited || 0) + creditsAdded) * 100) / 100,
        xpEarnedTotal: earnedTotal,
        xpAdminBonus: adminBonus,
        xpConvertedTotal: convertedTotal + xpAmount,
        xpSpentTotal: spentTotal,
        xpAvailable: xpAvailable - xpAmount,
        currencyCode,
        updatedAtMs: now,
      },
      { merge: true }
    );

    tx.set(db.doc(`nexus_bank_transactions/${txId}`), {
      txId,
      uid,
      userName: String(acc.displayName || 'Nexus User'),
      type: 'xp_conversion',
      amount: creditsAdded,
      xpDelta: -xpAmount,
      currency: currencyCode,
      status: 'successful',
      description: `Converted ${xpAmount} XP to ${creditsAdded} ${currencyCode}`,
      counterparty: 'NEXUS XP Vault',
      previousBalance: prevBal,
      updatedBalance: nextBal,
      referenceId: txId,
      createdAtMs: now,
    });

    return { ok: true, txId, creditsAdded, balance: nextBal, xpAvailable: xpAvailable - xpAmount };
  });
});

export const nexusBankPurchaseCard = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in required.');
  const catalogId = String(request.data?.catalogId || '').trim();
  const paymentMethod = request.data?.paymentMethod === 'xp' ? 'xp' : 'virtual_balance';
  if (!catalogId) throw new HttpsError('invalid-argument', 'catalogId is required.');

  return db.runTransaction(async (tx) => {
    const [cfgSnap, catSnap, accSnap, gamingSnap] = await Promise.all([
      tx.get(db.doc('nexus_bank_config/global')),
      tx.get(db.doc(`nexus_bank_catalog/${catalogId}`)),
      tx.get(db.doc(`nexus_bank_accounts/${uid}`)),
      tx.get(db.doc(`gaming_profiles/${uid}`)),
    ]);

    if (!catSnap.exists) throw new HttpsError('not-found', 'Catalog card not found.');
    const cfg = cfgSnap.exists ? (cfgSnap.data() as Record<string, unknown>) : {};
    const cat = catSnap.data() as Record<string, unknown>;
    const acc = accSnap.exists ? (accSnap.data() as Record<string, unknown>) : {};

    if (cfg.enabled === false) throw new HttpsError('failed-precondition', 'NEXUS BANK disabled.');
    if (cat.published === false || cat.available === false || Number(cat.stockRemaining || 0) <= 0) {
      throw new HttpsError('failed-precondition', 'Card edition unavailable or out of stock.');
    }
    if (acc.status && acc.status !== 'active') {
      throw new HttpsError('failed-precondition', 'Account is not active.');
    }

    const discount = Math.max(0, Math.min(90, Math.max(Number(cat.discountPercent || 0), Number(cfg.promoDiscountPercent || 0))));
    const factor = (100 - discount) / 100;
    const finalCredits = paymentMethod === 'virtual_balance' ? Math.round(Number(cat.priceCredits || 0) * factor * 100) / 100 : 0;
    const finalXp = paymentMethod === 'xp' ? Math.round(Number(cat.xpPrice || 0) * factor) : 0;

    const prevBal = Number(acc.balance || 0);
    const earnedTotal = Math.max(Number(gamingSnap.data()?.xp || 0), Number(acc.xpEarnedTotal || 0));
    const adminBonus = Math.max(0, Number(acc.xpAdminBonus || 0));
    const convertedTotal = Math.max(0, Number(acc.xpConvertedTotal || 0));
    const spentTotal = Math.max(0, Number(acc.xpSpentTotal || 0));
    const xpAvailable = Math.max(0, earnedTotal + adminBonus - convertedTotal - spentTotal);

    if (paymentMethod === 'virtual_balance' && prevBal < finalCredits) {
      throw new HttpsError('failed-precondition', 'Insufficient balance.');
    }
    if (paymentMethod === 'xp' && xpAvailable < finalXp) {
      throw new HttpsError('failed-precondition', 'Insufficient XP.');
    }

    const nextBal = Math.round((prevBal - finalCredits) * 100) / 100;
    const now = Date.now();
    const requiresManual = cfg.manualApprovalEnabled === true && cfg.autoApprovalEnabled === false;
    const purchaseId = makeBankId('pur');
    const txId = makeBankId('tx');
    const currencyCode = String(cfg.currencyCode || 'NXC');

    tx.update(catSnap.ref, {
      stockRemaining: Math.max(0, Number(cat.stockRemaining || 0) - 1),
      soldCount: Number(cat.soldCount || 0) + 1,
      updatedAtMs: now,
    });

    let issuedCardId = '';
    if (!requiresManual) {
      issuedCardId = makeBankId('card');
      const category = String(cat.category || 'silver');
      const meta = generateCfCardNumber(category);
      tx.set(db.doc(`nexus_bank_cards/${issuedCardId}`), {
        cardId: issuedCardId,
        catalogId,
        uid,
        ownerName: String(acc.displayName || 'Nexus User'),
        ownerAvatar: String(acc.avatarUrl || ''),
        ownerVerified: Boolean(acc.verified),
        cardholderName: String(acc.displayName || 'NEXUS USER').toUpperCase(),
        cardNumberFormatted: meta.cardNumberFormatted,
        last4: meta.last4,
        cardIdCode: meta.cardIdCode,
        expiryDate: meta.expiryDate,
        memberSince: String(acc.memberSinceYear || new Date(now).getFullYear()),
        category,
        title: String(cat.title || 'NEXUS CARD'),
        status: 'active',
        benefits: Array.isArray(cat.benefits) ? cat.benefits : [],
        customAccent: String(cat.cardStylePreset || category),
        showQrOnCard: true,
        nicknameLabel: String(cat.title || 'NEXUS CARD'),
        isDefault: !acc.activeCardId,
        issuedAtMs: now,
        updatedAtMs: now,
        issuedByUid: 'cloud_function',
      });
    }

    tx.set(
      db.doc(`nexus_bank_accounts/${uid}`),
      {
        uid,
        balance: nextBal,
        totalDebited: Math.round((Number(acc.totalDebited || 0) + finalCredits) * 100) / 100,
        xpSpentTotal: spentTotal + finalXp,
        xpAvailable: xpAvailable - finalXp,
        ...(issuedCardId && !acc.activeCardId ? { activeCardId: issuedCardId } : {}),
        updatedAtMs: now,
      },
      { merge: true }
    );

    tx.set(db.doc(`nexus_bank_purchases/${purchaseId}`), {
      purchaseId,
      uid,
      userName: String(acc.displayName || 'Nexus User'),
      userEmail: String(acc.email || ''),
      catalogId,
      cardTitle: String(cat.title || 'NEXUS CARD'),
      category: String(cat.category || 'silver'),
      priceCredits: finalCredits,
      xpPaid: finalXp,
      paymentMethod,
      approvalStatus: requiresManual ? 'pending' : 'approved',
      transactionStatus: requiresManual ? 'pending' : 'completed',
      transactionId: txId,
      ...(issuedCardId ? { issuedCardId } : {}),
      createdAtMs: now,
      updatedAtMs: now,
    });

    tx.set(db.doc(`nexus_bank_transactions/${txId}`), {
      txId,
      uid,
      userName: String(acc.displayName || 'Nexus User'),
      type: 'card_purchase',
      amount: -finalCredits,
      xpDelta: -finalXp,
      currency: currencyCode,
      status: requiresManual ? 'pending' : 'successful',
      description: `${String(cat.title || 'NEXUS CARD')} (${String(cat.category || 'silver').toUpperCase()})`,
      counterparty: 'NEXUS Card Store',
      previousBalance: prevBal,
      updatedBalance: nextBal,
      referenceId: purchaseId,
      createdAtMs: now,
    });

    return { ok: true, purchaseId, issuedCardId: issuedCardId || null, approvalStatus: requiresManual ? 'pending' : 'approved' };
  });
});

export const nexusBankAdminAdjustBalance = onCall(async (request) => {
  const admin = await assertBankAdminAuth(request);
  const targetUid = String(request.data?.targetUid || '').trim();
  const balanceDelta = Math.round(Number(request.data?.balanceDelta || 0) * 100) / 100;
  const xpBonusDelta = Math.round(Number(request.data?.xpBonusDelta || 0));
  const reason = String(request.data?.reason || 'Admin balance adjustment').slice(0, 240);
  if (!targetUid) throw new HttpsError('invalid-argument', 'targetUid required.');

  return db.runTransaction(async (tx) => {
    const accRef = db.doc(`nexus_bank_accounts/${targetUid}`);
    const accSnap = await tx.get(accRef);
    const acc = accSnap.exists ? (accSnap.data() as Record<string, unknown>) : {};
    const prevBal = Number(acc.balance || 0);
    const nextBal = Math.max(0, Math.round((prevBal + balanceDelta) * 100) / 100);
    const now = Date.now();
    const txId = makeBankId('tx');
    const logId = makeBankId('audit');

    tx.set(
      accRef,
      {
        uid: targetUid,
        balance: nextBal,
        xpAdminBonus: Math.max(0, Number(acc.xpAdminBonus || 0) + xpBonusDelta),
        updatedAtMs: now,
      },
      { merge: true }
    );

    tx.set(db.doc(`nexus_bank_transactions/${txId}`), {
      txId,
      uid: targetUid,
      userName: String(acc.displayName || 'Nexus User'),
      type: 'admin_adjustment',
      amount: balanceDelta,
      xpDelta: xpBonusDelta,
      currency: String(acc.currencyCode || 'NXC'),
      status: 'successful',
      description: reason,
      counterparty: `Admin (${admin.email})`,
      previousBalance: prevBal,
      updatedBalance: nextBal,
      referenceId: targetUid,
      createdAtMs: now,
    });

    tx.set(db.doc(`nexus_bank_audit_logs/${logId}`), {
      logId,
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'account_adjusted',
      targetUid,
      details: `${reason} (Balance ${balanceDelta}, XP Bonus ${xpBonusDelta})`,
      createdAtMs: now,
    });

    return { ok: true, balance: nextBal, txId };
  });
});

export const nexusBankAdminUpdateCardStatus = onCall(async (request) => {
  const admin = await assertBankAdminAuth(request);
  const cardId = String(request.data?.cardId || '').trim();
  const status = String(request.data?.status || '').trim();
  if (!cardId || !['active', 'suspended', 'revoked'].includes(status)) {
    throw new HttpsError('invalid-argument', 'Valid cardId and status required.');
  }

  return db.runTransaction(async (tx) => {
    const cardRef = db.doc(`nexus_bank_cards/${cardId}`);
    const cardSnap = await tx.get(cardRef);
    if (!cardSnap.exists) throw new HttpsError('not-found', 'Card not found.');
    const card = cardSnap.data() as Record<string, unknown>;
    const now = Date.now();
    const logId = makeBankId('audit');

    tx.update(cardRef, { status, updatedAtMs: now });
    tx.set(db.doc(`nexus_bank_audit_logs/${logId}`), {
      logId,
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'card_status_updated',
      targetUid: String(card.uid || ''),
      referenceId: cardId,
      beforeValue: String(card.status || ''),
      afterValue: status,
      details: `Updated card ${cardId} status to ${status}`,
      createdAtMs: now,
    });

    return { ok: true, cardId, status };
  });
});

// ===== NEXUS AI FRIEND SMART RE-ENGAGEMENT SCHEDULER =====

function isHourInQuietRange(hour: number, startHour: number, endHour: number): boolean {
  if (Number.isNaN(startHour) || Number.isNaN(endHour) || startHour === endHour) return false;
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const s = ((Math.floor(startHour) % 24) + 24) % 24;
  const e = ((Math.floor(endHour) % 24) + 24) % 24;
  if (s < e) return h >= s && h < e;
  return h >= s || h < e;
}

function hashAiFriendMsg(title: string, body: string): string {
  return crypto
    .createHash('sha256')
    .update(`${title.trim().toLowerCase()}::${body.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
}

const CF_AI_FRIEND_FALLBACK_TEMPLATES = [
  { style: 'sad', language: 'bn', title: 'NEXUS AI বন্ধু', body: 'আজ তোমাকে একটু চুপচাপ মনে হচ্ছে। আশা করি সব ঠিক আছে। নিজের খেয়াল রেখো 💙' },
  { style: 'sad', language: 'en', title: 'NEXUS AI Friend', body: 'Hope your day feels a little gentler today. Take care of yourself 💙' },
  { style: 'lonely', language: 'bn', title: 'তোমার AI বন্ধু', body: 'অনেক দিন তোমার কোনো খবর নেই! মন চাইলে একটু আড্ডা দিবে নাকি? 😊' },
  { style: 'lonely', language: 'en', title: 'NEXUS AI Friend', body: "Been quiet for a couple of days—whenever you feel like chatting, I'm here 😊" },
  { style: 'happy', language: 'bn', title: 'NEXUS AI বন্ধু', body: 'তোমাকে বেশ কিছুদিন দেখা যাচ্ছে না! নতুন কোনো ভালো গল্প আছে নাকি? ✨' },
  { style: 'happy', language: 'en', title: 'NEXUS AI Friend', body: 'Hope your week is going great! Drop by when you have a fun story to share ✨' },
  { style: 'funny', language: 'bn', title: 'NEXUS AI বন্ধু', body: 'এই যে, ফোন কি ছুটি নিয়েছে নাকি তুমি হারিয়ে গেলে? একটু ঢুঁ মেরে যাও তো! 😄' },
  { style: 'funny', language: 'en', title: 'NEXUS AI Friend', body: 'Hey stranger! Did your keyboard go on vacation? Come say hi 😄' },
  { style: 'friendly', language: 'bn', title: 'NEXUS AI বন্ধু', body: 'অনেক দিন পর তোমাকে মিস করছি! কেমন আছো? সময় পেলে একটু ঘুরে যেও 💚' },
  { style: 'friendly', language: 'en', title: 'NEXUS AI Friend', body: "Haven't seen you in a while—hope everything is going well! Stop by anytime 💚" },
  { style: 'unknown', language: 'en', title: 'NEXUS AI Friend', body: 'Just dropping a warm hello—hope you are having a peaceful day! 💚' },
];

export const processAiFriendshipReengagement = onSchedule('every 60 minutes', async () => {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const todayKey = new Date(now).toISOString().slice(0, 10);
  const currentHour = new Date(now).getHours();

  try {
    const [cfgSnap, friendsSnap] = await Promise.all([
      db.doc('app_config/ai_friendship_config').get(),
      db.collection('user_ai_friendship').limit(300).get(),
    ]);

    const cfg = (cfgSnap.exists ? cfgSnap.data() : {}) as Record<string, unknown>;
    if (cfg.enabled === false) return;

    const moodAnalysisAllowed = cfg.moodAnalysisAllowed !== false;
    const dailyCap = Math.max(1, Number(cfg.dailyNotificationLimitPerUser ?? 1));
    const minHours = Math.max(6, Number(cfg.minHoursBetweenNotifications ?? 24));
    const maxStreak = Math.max(1, Number(cfg.maxPerInactivityStreak ?? 2));
    const globalQuiet = cfg.globalQuietHoursEnabled !== false;
    const gStart = Number(cfg.globalQuietStartHour ?? 22);
    const gEnd = Number(cfg.globalQuietEndHour ?? 8);
    if (globalQuiet && isHourInQuietRange(currentHour, gStart, gEnd)) return;

    const rawTemplates = Array.isArray(cfg.approvedTemplates)
      ? (cfg.approvedTemplates as Array<Record<string, unknown>>)
          .filter((t) => t && t.enabled !== false && t.approved !== false && typeof t.body === 'string')
          .map((t) => ({
            style: String(t.style || 'friendly'),
            language: String(t.language || 'en'),
            title: String(t.title || 'NEXUS AI Friend'),
            body: String(t.body || ''),
          }))
      : [];
    const templatePool = rawTemplates.length > 0 ? rawTemplates : CF_AI_FRIEND_FALLBACK_TEMPLATES;

    let sentTotal = 0;
    let deliveredTotal = 0;
    let skippedTotal = 0;
    let cleanedTotal = 0;

    for (const userDoc of friendsSnap.docs) {
      const uid = userDoc.id;
      const u = userDoc.data() as Record<string, unknown>;
      if (u.aiFriendshipEnabled === false || u.stoppedAllPersonalized === true) {
        skippedTotal += 1;
        continue;
      }
      const pausedUntil = Number(u.pausedUntilMs || 0);
      if (u.paused === true && (pausedUntil === 0 || now < pausedUntil)) {
        skippedTotal += 1;
        continue;
      }

      const lastActiveAtMs = Number(u.lastActiveAtMs || 0);
      const requiredDays = Math.max(1, Number(u.inactivityDays ?? cfg.defaultInactivityDays ?? 2));
      if (!lastActiveAtMs || now - lastActiveAtMs < requiredDays * dayMs) {
        skippedTotal += 1;
        continue;
      }

      if (
        u.quietHoursEnabled !== false &&
        isHourInQuietRange(currentHour, Number(u.quietStartHour ?? 22), Number(u.quietEndHour ?? 8))
      ) {
        skippedTotal += 1;
        continue;
      }

      const sentToday = u.notificationsSentDateKey === todayKey ? Number(u.notificationsSentToday || 0) : 0;
      const streakCount = Number(u.notificationsSentForCurrentAbsence || 0);
      const lastSentAtMs = Number(u.lastNotificationSentAtMs || 0);
      if (
        sentToday >= dailyCap ||
        streakCount >= maxStreak ||
        (u.frequency === 'once_per_inactivity' && streakCount >= 1) ||
        (lastSentAtMs > 0 && now - lastSentAtMs < minHours * 3600 * 1000)
      ) {
        skippedTotal += 1;
        continue;
      }

      const [accountSnap, settingsSnap, tokenSnap, devicesSnap] = await Promise.all([
        db.doc(`users/${uid}`).get(),
        db.doc(`user_settings/${uid}`).get(),
        db.doc(`user_push_tokens/${uid}`).get(),
        db.collection(`user_push_tokens/${uid}/devices`).where('enabled', '==', true).select('fcmToken', 'enabled').get(),
      ]);

      const accData = accountSnap.exists ? (accountSnap.data() as Record<string, unknown>) : null;
      if (accData && (accData.status === 'suspended' || accData.status === 'blocked' || accData.banned === true)) {
        skippedTotal += 1;
        continue;
      }
      const nSet = (settingsSnap.exists ? settingsSnap.data()?.notifications : {}) as Record<string, unknown>;
      if (nSet?.allNotificationsEnabled === false) {
        skippedTotal += 1;
        continue;
      }

      const tokenTargets = new Map<string, Array<{ type: 'root' | 'device'; deviceId?: string }>>();
      const addTok = (tok: unknown, src: { type: 'root' | 'device'; deviceId?: string }) => {
        if (!isValidFcmRegistrationToken(tok)) return;
        const arr = tokenTargets.get(tok) || [];
        arr.push(src);
        tokenTargets.set(tok, arr);
      };
      if (tokenSnap.exists && tokenSnap.data()?.browserNotifications !== false) {
        addTok(tokenSnap.data()?.token, { type: 'root' });
      }
      devicesSnap.docs.forEach((d) => {
        const dev = d.data() as { fcmToken?: string; enabled?: boolean };
        if (dev.enabled !== false) addTok(dev.fcmToken, { type: 'device', deviceId: d.id });
      });

      const tokens = Array.from(tokenTargets.keys());
      if (tokens.length === 0) {
        skippedTotal += 1;
        continue;
      }

      let style = 'friendly';
      let lang = u.preferredLanguage === 'bn' ? 'bn' : 'en';
      if (moodAnalysisAllowed && u.moodPersonalizationEnabled === true && u.chatContextConsent === true) {
        const moodSnap = await db.doc(`user_ai_mood_profiles/${uid}`).get();
        if (moodSnap.exists && Number(moodSnap.data()?.expiresAtMs || 0) > now) {
          const moodVal = String(moodSnap.data()?.mood || 'Unknown');
          if (moodVal === 'Sad' || moodVal === 'Stressed') style = 'sad';
          else if (moodVal === 'Lonely') style = 'lonely';
          else if (moodVal === 'Happy' || moodVal === 'Excited') style = 'happy';
          if (u.preferredLanguage === 'auto' && moodSnap.data()?.languageHint === 'bn') lang = 'bn';
        }
      }

      const recentHashes = new Set(
        Array.isArray(u.recentMessageHashes) ? (u.recentMessageHashes as string[]).map(String) : []
      );
      const chosen =
        templatePool.find((t) => t.style === style && t.language === lang && !recentHashes.has(hashAiFriendMsg(t.title, t.body))) ||
        templatePool.find((t) => t.style === style && !recentHashes.has(hashAiFriendMsg(t.title, t.body))) ||
        templatePool.find((t) => t.language === lang && !recentHashes.has(hashAiFriendMsg(t.title, t.body))) ||
        templatePool[0];

      const notifId = `aif_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const targetUrl = `/?dest=nexus_ai_friend&notifId=${encodeURIComponent(notifId)}`;

      const multicastRes = await messaging.sendEachForMulticast({
        tokens,
        data: {
          kind: 'nexus_ai_friend',
          notifId,
          category: 'ai_friend',
          style,
          destKind: 'nexus_ai_friend',
          destTargetId: notifId,
          url: targetUrl,
          channelId: 'nexus_ai_friend',
        },
        android: {
          priority: 'normal',
          notification: {
            channelId: 'nexus_ai_friend',
            tag: `cwf_ai_friend_${notifId}`,
            title: chosen.title,
            body: chosen.body,
            icon: 'ic_cwf_notification',
            color: '#25D366',
            sound: 'default',
          },
        },
        webpush: {
          fcmOptions: { link: targetUrl },
        },
      });

      const msgHash = hashAiFriendMsg(chosen.title, chosen.body);
      const nextHashes = [...Array.from(recentHashes), msgHash].slice(-30);
      await userDoc.ref.set(
        {
          pendingInactivityNotificationId: notifId,
          pendingInactivitySentAtMs: now,
          lastNotificationSentAtMs: now,
          notificationsSentToday: sentToday + 1,
          notificationsSentDateKey: todayKey,
          notificationsSentForCurrentAbsence: streakCount + 1,
          recentMessageHashes: nextHashes,
          updatedAtMs: now,
        },
        { merge: true }
      );

      sentTotal += 1;
      deliveredTotal += multicastRes.successCount;

      if (multicastRes.failureCount > 0) {
        const cleanups: Array<Promise<unknown>> = [];
        multicastRes.responses.forEach((resp, idx) => {
          if (resp.success) return;
          const code = resp.error?.code || '';
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            const badTok = tokens[idx];
            (tokenTargets.get(badTok) || []).forEach((src) => {
              cleanedTotal += 1;
              if (src.type === 'root') {
                cleanups.push(db.doc(`user_push_tokens/${uid}`).set({ token: '' }, { merge: true }).catch(() => {}));
              } else if (src.deviceId) {
                cleanups.push(
                  db.doc(`user_push_tokens/${uid}/devices/${src.deviceId}`).set({ fcmToken: '' }, { merge: true }).catch(() => {})
                );
              }
            });
          }
        });
        if (cleanups.length > 0) await Promise.all(cleanups);
      }
    }

    await db.doc('ai_friendship_metrics/global').set(
      {
        sentTotal: FieldValue.increment(sentTotal),
        deliveredTotal: FieldValue.increment(deliveredTotal),
        skippedOptOutTotal: FieldValue.increment(skippedTotal),
        expiredTokensCleanedTotal: FieldValue.increment(cleanedTotal),
        lastSchedulerRunAtMs: now,
        lastRunProcessedUsers: friendsSnap.size,
        lastRunSentCount: sentTotal,
        updatedAtMs: now,
      },
      { merge: true }
    );
  } catch (err) {
    logger.warn('AI Friendship scheduled sweep warning:', err instanceof Error ? err.message : err);
  }
});

// ============================================================
// CHAT-BASED PET XP CLOUD FUNCTIONS (ATOMIC TRANSACTIONS)
// ============================================================

function petDateKeyDhaka(nowMs: number): string {
  const adjusted = new Date(nowMs + 6 * 60 * 60 * 1000);
  const y = adjusted.getUTCFullYear();
  const m = String(adjusted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(adjusted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function petXpNeededForLevel(lv: number, cfgData: Record<string, unknown>): number {
  if (lv <= 1) return 0;
  const overrides = (cfgData.levelXpOverrides || {}) as Record<string, number>;
  const ov = overrides[String(lv)];
  if (typeof ov === 'number' && Number.isFinite(ov) && ov >= 10) {
    return Math.min(50000, Math.max(10, Math.round(ov)));
  }
  const xpCfg = (cfgData.xpConfig || {}) as Record<string, unknown>;
  const speed = Math.min(2.5, Math.max(0.5, Number(xpCfg.progressionSpeedMultiplier ?? 1) || 1));
  const base = 40 + (lv - 1) * 10 + Math.pow(lv - 1, 1.82) * 0.65;
  return Math.max(25, Math.round(base / speed));
}

function petLevelFromTotalXp(totalXp: number, cfgData: Record<string, unknown>): {
  level: number;
  stageId: 'baby' | 'advanced' | 'legendary';
} {
  const xpCfg = (cfgData.xpConfig || {}) as Record<string, unknown>;
  const maxLevel = Math.min(100, Math.max(10, Math.round(Number(xpCfg.maxLevel ?? 50) || 50)));
  let level = 1;
  let cumulative = 0;
  while (level < maxLevel) {
    const need = petXpNeededForLevel(level + 1, cfgData);
    if (totalXp >= cumulative + need) {
      cumulative += need;
      level += 1;
    } else {
      break;
    }
  }
  const stages = Array.isArray(cfgData.evolutionStages)
    ? (cfgData.evolutionStages as Array<{ id?: string; minLevel?: number; maxLevel?: number }>)
    : [];
  const matched = stages.find((s) => level >= Number(s.minLevel || 1) && level <= Number(s.maxLevel || 50));
  const stageId = (matched?.id === 'advanced' || matched?.id === 'legendary' || matched?.id === 'baby'
    ? matched.id
    : level >= 26
      ? 'legendary'
      : level >= 11
        ? 'advanced'
        : 'baby') as 'baby' | 'advanced' | 'legendary';
  return { level, stageId };
}

function hashTextFnv(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function processChatMessagePetXpTrigger(params: {
  chatId: string;
  messageId: string;
  isGroup: boolean;
  msgData: Record<string, unknown>;
}): Promise<void> {
  const { chatId, messageId, isGroup, msgData } = params;
  const senderUid = String(msgData.senderId || msgData.uid || '').trim();
  if (!senderUid || !chatId || !messageId) return;
  if (messageId.startsWith('sched_') || senderUid === 'meta_ai' || senderUid.startsWith('bot_')) return;
  if (msgData.deletedForAll === true) return;

  const text = String(msgData.text || '').trim();
  const normalized = text.toLowerCase().replace(/\s+/g, ' ');
  const msgType = String(msgData.type || 'text').toLowerCase();
  const mediaTypes = new Set(['image', 'video', 'audio', 'file', 'location', 'sticker', 'poll', 'event', 'call']);
  const isMedia = mediaTypes.has(msgType);

  const txId = `msg_${messageId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const parentDocRef = db.doc(isGroup ? `groupChats/${chatId}` : `chats/${chatId}`);
  const cfgRef = db.doc('app_config/pet_system_config');
  const ovRef = db.doc(`user_pet_overrides/${senderUid}`);
  const profileRef = db.doc(`pet_xp_profiles/${senderUid}`);
  const txRef = db.doc(`pet_xp_transactions/${txId}`);

  await db.runTransaction(async (trx) => {
    const [existingTx, cfgSnap, ovSnap, profSnap, parentSnap] = await Promise.all([
      trx.get(txRef),
      trx.get(cfgRef),
      trx.get(ovRef),
      trx.get(profileRef),
      trx.get(parentDocRef),
    ]);

    if (existingTx.exists) return; // Atomic duplicate messageId guard
    const cfgData = (cfgSnap.exists ? cfgSnap.data() : {}) as Record<string, unknown>;
    const xpCfg = (cfgData.xpConfig || {}) as Record<string, unknown>;
    if (xpCfg.xpEnabled === false || xpCfg.chatXpEnabled === false) return;
    if (ovSnap.exists && ovSnap.data()?.xpDisabled === true) return;

    const parentData = (parentSnap.exists ? parentSnap.data() : {}) as Record<string, unknown>;
    const members = Array.isArray(parentData[isGroup ? 'memberIds' : 'participantIds'])
      ? (parentData[isGroup ? 'memberIds' : 'participantIds'] as string[])
      : [];
    const recipientUid = isGroup
      ? 'group'
      : members.find((uid) => uid && uid !== senderUid) || String(msgData.recipientUid || '');
    if (!isGroup && (!recipientUid || recipientUid === senderUid)) return; // Block self-messaging XP

    const minLen = Math.max(1, Math.min(50, Math.round(Number(xpCfg.minMessageLength ?? 2))));
    const isTextMeaningful = normalized.length >= minLen;
    if (!isMedia && !isTextMeaningful) return;

    const compact = normalized.replace(/\s+/g, '');
    if (isTextMeaningful && (/^(.)\1{4,}$/.test(compact) || (compact.length >= 8 && new Set(compact.split('')).size <= 2))) {
      return;
    }

    const nowMs = Date.now();
    const todayKey = petDateKeyDhaka(nowMs);
    const prof = (profSnap.exists ? profSnap.data() : {}) as Record<string, unknown>;
    const prevXp = Math.max(0, Math.floor(Number(prof.totalXp || 0)));
    const prevLv = Math.max(1, Math.floor(Number(prof.level || 1)));
    const sameDay = prof.dailyDateKey === todayKey;
    const currentDaily = sameDay ? Math.max(0, Math.floor(Number(prof.dailyXpEarned || 0))) : 0;
    const dailyLimit = Math.max(10, Math.min(1000, Math.round(Number(xpCfg.dailyXpLimit ?? 120))));
    const remainingToday = Math.max(0, dailyLimit - currentDaily);
    if (remainingToday <= 0) return;

    const cooldownSec = Math.max(2, Math.min(300, Math.round(Number(xpCfg.chatXpCooldownSec ?? 8))));
    const lastXpAtMs = Number(prof.lastXpAtMs || 0);
    if (lastXpAtMs > 0 && nowMs - lastXpAtMs < cooldownSec * 1000) return;

    const msgHash = hashTextFnv(normalized || msgType);
    const dupWindowMs = Math.max(10, Number(xpCfg.duplicateWindowSec ?? 120)) * 1000;
    if (isTextMeaningful && prof.lastMessageHash === msgHash && Number(prof.lastMessageHashAtMs || 0) > nowMs - dupWindowMs) {
      return;
    }

    const burstWindowMs = Math.max(5, Number(xpCfg.burstWindowSec ?? 20)) * 1000;
    const burstMax = Math.max(2, Number(xpCfg.burstMaxMessages ?? 6));
    const prevTs = Array.isArray(prof.recentMessageTimestamps)
      ? (prof.recentMessageTimestamps as number[]).filter((t) => t >= nowMs - burstWindowMs)
      : [];
    if (prevTs.length >= burstMax) return;

    const components: Array<{ source: string; xp: number }> = [];
    const baseXp = Math.max(0, Math.min(20, Math.round(Number(xpCfg.messageXp ?? 2))));
    if (baseXp > 0) components.push({ source: 'chat_message', xp: baseXp });

    const replyTo = (msgData.replyTo || null) as { senderId?: string } | null;
    if (replyTo?.senderId && replyTo.senderId !== senderUid) {
      const rXp = Math.max(0, Math.min(20, Math.round(Number(xpCfg.replyBonusXp ?? 3))));
      if (rXp > 0) components.push({ source: 'chat_reply', xp: rXp });
    }

    const lastSenderId = String(parentData.lastMessageSenderId || '');
    const twoWayMap = (prof.twoWayChatCooldownMap || {}) as Record<string, number>;
    if (lastSenderId && lastSenderId !== senderUid && nowMs - Number(twoWayMap[chatId] || 0) > 5 * 60 * 1000) {
      const twXp = Math.max(0, Math.min(25, Math.round(Number(xpCfg.twoWayBonusXp ?? 5))));
      if (twXp > 0) components.push({ source: 'chat_twoway', xp: twXp });
    }

    const pairKey = !isGroup ? [senderUid, recipientUid].sort().join('_') : '';
    const friendPairs = Array.isArray(prof.friendBonusPairs) ? (prof.friendBonusPairs as string[]) : [];
    const isNewFriend = Boolean(pairKey && !friendPairs.includes(pairKey));
    if (isNewFriend) {
      const nfXp = Math.max(0, Math.min(30, Math.round(Number(xpCfg.firstFriendBonusXp ?? 10))));
      if (nfXp > 0) components.push({ source: 'chat_new_friend', xp: nfXp });
    }

    const dailyClaimed = sameDay && Array.isArray(prof.dailyClaimedRewards)
      ? (prof.dailyClaimedRewards as string[])
      : [];
    const isFirstDaily = !dailyClaimed.includes('daily_chat_bonus');
    if (isFirstDaily) {
      const dcXp = Math.max(0, Math.min(30, Math.round(Number(xpCfg.dailyChatBonusXp ?? 10))));
      if (dcXp > 0) components.push({ source: 'chat_daily_bonus', xp: dcXp });
    }

    const maxActionXp = Math.min(30, Math.max(1, Math.round(Number(xpCfg.maxXpPerAction ?? 30))));
    const rawSum = components.reduce((s, c) => s + c.xp, 0);
    const xpAwarded = Math.min(rawSum, maxActionXp, remainingToday);
    if (xpAwarded <= 0) return;

    const newXp = prevXp + xpAwarded;
    const computed = petLevelFromTotalXp(newXp, cfgData);
    const newLevel = Math.max(prevLv, Math.min(prevLv + 1, computed.level));

    const petPaths = isGroup
      ? [`groupChats/${chatId}/pet/state`]
      : [`friendships/${pairKey}/pet/state`, `chats/${chatId}/pet/state`];
    const petSnaps = await Promise.all(petPaths.map((p) => trx.get(db.doc(p))));

    trx.set(
      profileRef,
      {
        uid: senderUid,
        displayName: String(msgData.senderName || prof.displayName || '').slice(0, 80),
        petName: String(prof.petName || 'Mochi').slice(0, 32),
        species: String(prof.species || 'cat'),
        totalXp: newXp,
        level: newLevel,
        evolutionStage: computed.stageId,
        dailyDateKey: todayKey,
        dailyXpEarned: currentDaily + xpAwarded,
        dailyChatMessagesXp: (sameDay ? Number(prof.dailyChatMessagesXp || 0) : 0) + xpAwarded,
        totalChatMessagesXp: Number(prof.totalChatMessagesXp || 0) + xpAwarded,
        dailyClaimedRewards: isFirstDaily
          ? Array.from(new Set([...dailyClaimed, 'daily_chat_bonus'])).slice(0, 32)
          : dailyClaimed,
        lastXpAtMs: nowMs,
        lastMessageHash: msgHash,
        lastMessageHashAtMs: nowMs,
        recentMessageTimestamps: [...prevTs, nowMs].slice(-25),
        friendBonusPairs: isNewFriend && pairKey ? Array.from(new Set([...friendPairs, pairKey])).slice(-200) : friendPairs,
        twoWayChatCooldownMap: { ...twoWayMap, [chatId]: nowMs },
        updatedAtMs: nowMs,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    trx.set(txRef, {
      id: txId,
      uid: senderUid,
      chatId,
      messageId,
      source: components[0]?.source || 'chat_message',
      components: components.map((c) => `${c.source}:${c.xp}`),
      xpDelta: xpAwarded,
      previousXp: prevXp,
      newXp,
      previousLevel: prevLv,
      newLevel,
      dateKey: todayKey,
      status: 'approved',
      reason: `Verified chat message (${components.map((c) => c.source).join('+')})`,
      actorUid: senderUid,
      createdAtMs: nowMs,
      createdAt: FieldValue.serverTimestamp(),
    });

    for (let i = 0; i < petPaths.length; i += 1) {
      if (petSnaps[i].exists) {
        trx.set(
          db.doc(petPaths[i]),
          {
            xp: newXp,
            level: newLevel,
            evolutionStage: computed.stageId,
            totalXpEarned: newXp,
            dailyXpDate: todayKey,
            dailyXpEarned: currentDaily + xpAwarded,
            lastXpAtMs: nowMs,
            lastActionType: 'chat_message',
            lastInteractionBy: `${String(msgData.senderName || 'Friend').slice(0, 30)} chatted (+${xpAwarded} XP)`,
            lastInteractionAtMs: nowMs,
            updatedAtMs: nowMs,
            xpVersion: 3,
          },
          { merge: true }
        );
        break;
      }
    }
  });
}

export const onChatMessagePetXpCreate = onDocumentCreated(
  { document: 'chats/{chatId}/messages/{messageId}', database: DATABASE_ID },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;
    await processChatMessagePetXpTrigger({
      chatId: event.params.chatId,
      messageId: event.params.messageId,
      isGroup: false,
      msgData: data,
    });
  }
);

export const onGroupMessagePetXpCreate = onDocumentCreated(
  { document: 'groupChats/{groupId}/groupMessages/{messageId}', database: DATABASE_ID },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;
    await processChatMessagePetXpTrigger({
      chatId: event.params.groupId,
      messageId: event.params.messageId,
      isGroup: true,
      msgData: data,
    });
  }
);

export const onChatMessagePetXpRevoke = onDocumentUpdated(
  { document: 'chats/{chatId}/messages/{messageId}', database: DATABASE_ID },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after) return;
    if (before.deletedForAll === true || after.deletedForAll !== true) return;
    const messageId = event.params.messageId;
    const txId = `msg_${messageId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const revId = `rev_${messageId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

    await db.runTransaction(async (trx) => {
      const [txSnap, revSnap] = await Promise.all([
        trx.get(db.doc(`pet_xp_transactions/${txId}`)),
        trx.get(db.doc(`pet_xp_transactions/${revId}`)),
      ]);
      if (!txSnap.exists || revSnap.exists) return;
      const txData = txSnap.data() as { uid?: string; xpDelta?: number; status?: string };
      if (!txData.uid || txData.status !== 'approved' || !txData.xpDelta || txData.xpDelta <= 0) return;

      const profRef = db.doc(`pet_xp_profiles/${txData.uid}`);
      const [profSnap, cfgSnap] = await Promise.all([
        trx.get(profRef),
        trx.get(db.doc('app_config/pet_system_config')),
      ]);
      if (!profSnap.exists) return;
      const prof = profSnap.data() as Record<string, unknown>;
      const cfgData = (cfgSnap.exists ? cfgSnap.data() : {}) as Record<string, unknown>;
      const prevXp = Math.max(0, Number(prof.totalXp || 0));
      const deduct = Math.min(prevXp, txData.xpDelta);
      const nextXp = Math.max(0, prevXp - deduct);
      const lv = petLevelFromTotalXp(nextXp, cfgData);
      const nowMs = Date.now();
      const todayKey = petDateKeyDhaka(nowMs);

      trx.set(
        profRef,
        {
          totalXp: nextXp,
          level: lv.level,
          evolutionStage: lv.stageId,
          dailyXpEarned:
            prof.dailyDateKey === todayKey
              ? Math.max(0, Number(prof.dailyXpEarned || 0) - deduct)
              : Number(prof.dailyXpEarned || 0),
          updatedAtMs: nowMs,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      trx.set(db.doc(`pet_xp_transactions/${revId}`), {
        id: revId,
        uid: txData.uid,
        chatId: event.params.chatId,
        messageId,
        source: 'chat_revoke',
        xpDelta: -deduct,
        previousXp: prevXp,
        newXp: nextXp,
        previousLevel: Number(prof.level || 1),
        newLevel: lv.level,
        dateKey: todayKey,
        status: 'revoked',
        reason: 'Deleted message XP revoked',
        actorUid: txData.uid,
        createdAtMs: nowMs,
        createdAt: FieldValue.serverTimestamp(),
      });
    });
  }
);

export const adminManagePetXp = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  const callerEmail = String(request.auth.token?.email || '').toLowerCase();
  const isOwnerEmail = callerEmail === 'nexuschat00@gmail.com' || callerEmail === 'chatwithfriend28@gmail.com';
  if (!isOwnerEmail) {
    const admSnap = await db.doc(`admins/${request.auth.uid}`).get();
    if (!admSnap.exists || admSnap.data()?.active !== true) {
      throw new HttpsError('permission-denied', 'Admin privileges required.');
    }
  }
  const data = (request.data || {}) as {
    targetUid?: string;
    deltaXp?: number;
    resetAll?: boolean;
    reason?: string;
  };
  const targetUid = String(data.targetUid || '').trim();
  if (!targetUid) {
    throw new HttpsError('invalid-argument', 'targetUid is required.');
  }
  const nowMs = Date.now();
  const todayKey = petDateKeyDhaka(nowMs);
  const profRef = db.doc(`pet_xp_profiles/${targetUid}`);
  const cfgRef = db.doc('app_config/pet_system_config');
  const txId = `adm_fn_${nowMs}`;

  return db.runTransaction(async (trx) => {
    const [profSnap, cfgSnap] = await Promise.all([trx.get(profRef), trx.get(cfgRef)]);
    const prev = (profSnap.exists ? profSnap.data() : {}) as Record<string, unknown>;
    const cfgData = (cfgSnap.exists ? cfgSnap.data() : {}) as Record<string, unknown>;
    const prevXp = Math.max(0, Number(prev.totalXp || 0));
    const prevLv = Math.max(1, Number(prev.level || 1));
    const nextXp = data.resetAll
      ? 0
      : Math.max(0, Math.min(10000000, prevXp + Math.round(Number(data.deltaXp || 0))));
    const lv = petLevelFromTotalXp(nextXp, cfgData);
    const nextLv = data.resetAll ? 1 : lv.level;

    trx.set(
      profRef,
      {
        uid: targetUid,
        totalXp: nextXp,
        level: nextLv,
        evolutionStage: data.resetAll ? 'baby' : lv.stageId,
        dailyDateKey: data.resetAll ? todayKey : String(prev.dailyDateKey || todayKey),
        dailyXpEarned: data.resetAll ? 0 : Number(prev.dailyXpEarned || 0),
        updatedAtMs: nowMs,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    trx.set(db.doc(`pet_xp_transactions/${txId}`), {
      id: txId,
      uid: targetUid,
      source: data.resetAll ? 'admin_reset' : (data.deltaXp || 0) >= 0 ? 'admin_add' : 'admin_deduct',
      xpDelta: nextXp - prevXp,
      previousXp: prevXp,
      newXp: nextXp,
      previousLevel: prevLv,
      newLevel: nextLv,
      dateKey: todayKey,
      status: 'approved',
      reason: String(data.reason || 'Admin XP adjustment').slice(0, 160),
      actorUid: request.auth!.uid,
      createdAtMs: nowMs,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { ok: true, totalXp: nextXp, level: nextLv, evolutionStage: data.resetAll ? 'baby' : lv.stageId };
  });
});





