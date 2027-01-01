"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.nexusBankAdminUpdateCardStatus = exports.nexusBankAdminAdjustBalance = exports.nexusBankPurchaseCard = exports.nexusBankConvertXp = exports.enforceSubscriptionExpiration = exports.enforceUnlimitedChatExpiration = exports.getTrustedServerTime = exports.onUserNotificationNotifyPush = exports.onMissedCallNotifyPush = exports.onGroupMessageNotifyPush = exports.enforceBlockedMessageGuard = exports.cleanupExpiredStories = exports.syncRtdbPresenceToFirestore = exports.initializeSuperAdmin = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const messaging_1 = require("firebase-admin/messaging");
const v2_1 = require("firebase-functions/v2");
const database_1 = require("firebase-functions/v2/database");
const firestore_2 = require("firebase-functions/v2/firestore");
const https_1 = require("firebase-functions/v2/https");
const scheduler_1 = require("firebase-functions/v2/scheduler");
(0, app_1.initializeApp)();
const DATABASE_ID = 'ai-studio-chatwithfriend-5325aedb-9320-4480-a5c2-f7d39db915ae';
const db = (0, firestore_1.getFirestore)(DATABASE_ID);
const messaging = (0, messaging_1.getMessaging)();
const WARM_CACHE_TTL_MS = 60_000;
const senderAvatarCache = new Map();
let appBrandingCache = null;
async function getCachedAppBranding() {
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
        const badgeLogo = rawLogo && rawLogo !== '/cwf-logo.svg'
            ? `/api/app-icon/192.png?v=${updatedAtMs}`
            : '/pwa-192x192.png';
        const value = { appName, badgeLogo };
        appBrandingCache = { value, expiresAtMs: now + WARM_CACHE_TTL_MS };
        return value;
    }
    catch {
        return appBrandingCache?.value || { appName: 'NEXUS CHAT PRO', badgeLogo: '/pwa-192x192.png' };
    }
}
async function getCachedSenderAvatarUrl(senderUid) {
    const now = Date.now();
    const hit = senderAvatarCache.get(senderUid);
    if (hit && now < hit.expiresAtMs) {
        return hit.url;
    }
    const senderSnap = await db.doc(`users/${senderUid}`).get().catch(() => null);
    const url = resolveHttpsAvatarUrl(senderSnap?.data()?.avatarUrl);
    if (senderAvatarCache.size >= 500) {
        const oldest = senderAvatarCache.keys().next().value;
        if (oldest)
            senderAvatarCache.delete(oldest);
    }
    senderAvatarCache.set(senderUid, { url, expiresAtMs: now + WARM_CACHE_TTL_MS });
    return url;
}
/**
 * Atomic, one-time Super Admin bootstrap Cloud Function.
 * Only succeeds if system_security/super_admin_lock does not exist yet.
 * Permanently locks out future public Super Admin claims.
 */
exports.initializeSuperAdmin = (0, https_1.onCall)(async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication required to initialize Super Admin.');
    }
    const uid = request.auth.uid;
    const email = String(request.auth.token.email || '');
    const displayName = String(request.data?.displayName || email.split('@')[0] || 'Super Admin').slice(0, 80);
    const lockRef = db.doc('system_security/super_admin_lock');
    const adminRef = db.doc(`admins/${uid}`);
    await db.runTransaction(async (tx) => {
        const lockSnap = await tx.get(lockRef);
        if (lockSnap.exists) {
            throw new https_1.HttpsError('already-exists', 'Super Admin has already been initialized and locked.');
        }
        tx.set(lockRef, {
            superAdminUid: uid,
            superAdminEmail: email,
            locked: true,
            initializedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        tx.set(adminRef, {
            uid,
            email,
            displayName,
            role: 'super_admin',
            active: true,
            addedByUid: uid,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
    });
    return { ok: true, uid, role: 'super_admin' };
});
/**
 * Mirrors Firebase Realtime Database presence transitions (including abrupt onDisconnect events)
 * into Firestore `presence/{uid}` while preserving the 6-minute online grace window timestamps.
 */
exports.syncRtdbPresenceToFirestore = (0, database_1.onValueWritten)('/presence/{uid}', async (event) => {
    const uid = event.params.uid;
    const after = event.data.after.val();
    if (!uid || !after)
        return;
    await db.doc(`presence/${uid}`).set({
        uid,
        online: Boolean(after.online),
        lastActiveAtMs: Number(after.lastActiveAtMs) || Date.now(),
        disconnectedAtMs: Number(after.disconnectedAtMs) || 0,
        lastSeen: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
});
/**
 * Automatically removes expired stories (past 24h / 48h / 72h expiresAtMs) every 30 minutes.
 */
exports.cleanupExpiredStories = (0, scheduler_1.onSchedule)('every 30 minutes', async () => {
    const nowMs = Date.now();
    const expiredSnap = await db
        .collection('stories')
        .where('expiresAtMs', '<=', nowMs)
        .select()
        .limit(200)
        .get();
    if (expiredSnap.empty)
        return;
    const batch = db.batch();
    expiredSnap.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref);
    });
    await batch.commit();
});
function isWithinDndWindow(notifSettings) {
    if (!notifSettings || !notifSettings.dndEnabled)
        return false;
    const start = Number(notifSettings.dndStartHour ?? 22);
    const end = Number(notifSettings.dndEndHour ?? 7);
    if (Number.isNaN(start) || Number.isNaN(end) || start === end)
        return false;
    const hour = new Date().getHours();
    if (start < end)
        return hour >= start && hour < end;
    return hour >= start || hour < end;
}
function resolveHttpsAvatarUrl(raw) {
    const clean = String(raw || '').trim();
    return /^https:\/\//i.test(clean) && clean.length <= 750 ? clean : '';
}
function formatMessagePreview(type, text, showPreview) {
    if (!showPreview)
        return 'New message received';
    const cleanText = String(text || '').trim();
    if (cleanText)
        return cleanText.slice(0, 180);
    const cleanType = String(type || 'text').toLowerCase();
    if (cleanType === 'image')
        return 'Photo';
    if (cleanType === 'video')
        return 'Video';
    if (cleanType === 'voice' || cleanType === 'audio')
        return 'Voice message';
    if (cleanType === 'document')
        return 'Document';
    if (cleanType === 'location')
        return 'Location';
    if (cleanType === 'poll')
        return 'Poll';
    return 'New message';
}
function isValidFcmRegistrationToken(token) {
    if (typeof token !== 'string')
        return false;
    const trimmed = token.trim();
    if (!trimmed || trimmed.length < 20 || trimmed.length > 512)
        return false;
    // Raw Web Push endpoints are handled via serverPush.ts VAPID; FCM tokens are opaque registration tokens
    if (/^https?:\/\//i.test(trimmed))
        return false;
    return true;
}
async function dispatchFcmToRecipient(params) {
    const { recipientUid, senderUid, chatId, messageId, isGroup, senderName, chatName, messageType, messageText, } = params;
    const [tokenSnap, devicesSnap, userChatSnap, recipientSettingsSnap] = await Promise.all([
        db.doc(`user_push_tokens/${recipientUid}`).get(),
        db.collection(`user_push_tokens/${recipientUid}/devices`).where('enabled', '==', true).select('fcmToken', 'enabled').get(),
        db.doc(`userChats/${recipientUid}/items/${chatId}`).get(),
        db.doc(`user_settings/${recipientUid}`).get(),
    ]);
    const tokenData = tokenSnap.exists
        ? tokenSnap.data()
        : null;
    if (tokenData && tokenData.browserNotifications === false)
        return;
    const muted = Boolean(userChatSnap.exists && userChatSnap.data()?.muted);
    if (muted)
        return;
    const settingsData = recipientSettingsSnap.exists
        ? recipientSettingsSnap.data()
        : null;
    const notif = settingsData?.notifications;
    if (notif?.allNotificationsEnabled === false)
        return;
    if (!isGroup && notif?.messageNotifications === false)
        return;
    if (isGroup && notif?.groupNotifications === false)
        return;
    if (isWithinDndWindow(notif))
        return;
    const isHighPriority = notif?.highPriorityNotifications !== false;
    const tokenTargets = new Map();
    const addTarget = (tok, source) => {
        if (!isValidFcmRegistrationToken(tok))
            return;
        const list = tokenTargets.get(tok) || [];
        list.push(source);
        tokenTargets.set(tok, list);
    };
    if (tokenData?.token) {
        addTarget(tokenData.token, { type: 'root' });
    }
    devicesSnap.docs.forEach((d) => {
        const devData = d.data();
        if (devData.enabled !== false && devData.fcmToken) {
            addTarget(devData.fcmToken, { type: 'device', deviceId: d.id });
        }
    });
    const tokens = Array.from(tokenTargets.keys());
    if (tokens.length === 0)
        return;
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
        const d = docSnap.data();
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
        const cleanupWrites = [];
        multicastRes.responses.forEach((resp, idx) => {
            if (resp.success)
                return;
            const code = resp.error?.code || '';
            if (code === 'messaging/registration-token-not-registered' ||
                code === 'messaging/invalid-registration-token') {
                const badToken = tokens[idx];
                const sources = tokenTargets.get(badToken) || [];
                sources.forEach((src) => {
                    if (src.type === 'root') {
                        cleanupWrites.push(db
                            .doc(`user_push_tokens/${recipientUid}`)
                            .set({ token: '', updatedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true })
                            .catch(() => { }));
                    }
                    else if (src.deviceId) {
                        cleanupWrites.push(db
                            .doc(`user_push_tokens/${recipientUid}/devices/${src.deviceId}`)
                            .set({ fcmToken: '', updatedAtMs: Date.now(), updatedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true })
                            .catch(() => { }));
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
exports.enforceBlockedMessageGuard = (0, firestore_2.onDocumentCreated)({
    database: DATABASE_ID,
    document: 'chats/{chatId}/messages/{messageId}',
}, async (event) => {
    const data = event.data?.data();
    if (!data?.senderId || !data?.recipientId)
        return;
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
        const participantAvatars = chatData?.participantAvatars || {};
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
    }
    catch (err) {
        v2_1.logger.warn('Direct push dispatch skipped:', err instanceof Error ? err.message : err);
    }
});
/**
 * Dispatches FCM push notifications to all group members (excluding sender) on new group messages.
 */
exports.onGroupMessageNotifyPush = (0, firestore_2.onDocumentCreated)({
    database: DATABASE_ID,
    document: 'groupChats/{groupId}/groupMessages/{messageId}',
}, async (event) => {
    const data = event.data?.data();
    if (!data?.senderId)
        return;
    try {
        const groupSnap = await db.doc(`groupChats/${event.params.groupId}`).get();
        if (!groupSnap.exists)
            return;
        const groupData = groupSnap.data();
        const memberIds = Array.isArray(groupData.memberIds) ? groupData.memberIds : [];
        const recipients = Array.from(new Set(memberIds.filter((uid) => Boolean(uid) && uid !== data.senderId)));
        if (recipients.length === 0)
            return;
        const senderName = String(data.senderName || groupData.memberProfiles?.[data.senderId]?.fullName || 'Member').slice(0, 80);
        const chatName = String(groupData.name || 'Group Chat').slice(0, 80);
        const senderAvatarUrl = groupData.memberProfiles?.[data.senderId]?.avatarUrl || '';
        await Promise.all(recipients.map((recipientUid) => dispatchFcmToRecipient({
            recipientUid,
            senderUid: data.senderId,
            chatId: event.params.groupId,
            messageId: event.params.messageId,
            isGroup: true,
            senderName,
            chatName,
            senderAvatarUrl,
            messageType: String(data.type || 'text'),
            messageText: String(data.text || ''),
        }).catch(() => { })));
    }
    catch (err) {
        v2_1.logger.warn('Group push dispatch skipped:', err instanceof Error ? err.message : err);
    }
});
function resolveNotificationChannelId(rawKind) {
    const k = rawKind.toLowerCase();
    if (k.includes('call') || k.includes('missed'))
        return 'cwf_calls';
    if (k.includes('pay') || k.includes('sub') || k.includes('bill') || k.includes('bank'))
        return 'cwf_payments';
    if (k.includes('sec') || k.includes('login') || k.includes('suspend') || k.includes('alert'))
        return 'cwf_alerts';
    if (k.includes('update') || k.includes('version') || k.includes('announce'))
        return 'cwf_updates';
    return 'cwf_alerts';
}
async function dispatchSystemFcmToUser(params) {
    const { recipientUid, title, body, kind, tag, url } = params;
    if (!recipientUid)
        return;
    const [tokenSnap, devicesSnap, settingsSnap, appBranding] = await Promise.all([
        db.doc(`user_push_tokens/${recipientUid}`).get(),
        db.collection(`user_push_tokens/${recipientUid}/devices`).where('enabled', '==', true).select('fcmToken', 'enabled').get(),
        db.doc(`user_settings/${recipientUid}`).get(),
        getCachedAppBranding(),
    ]);
    const tokenData = tokenSnap.exists
        ? tokenSnap.data()
        : null;
    if (tokenData && tokenData.browserNotifications === false)
        return;
    const notifSettings = settingsSnap.exists
        ? (settingsSnap.data()?.notifications || undefined)
        : undefined;
    if (notifSettings?.allNotificationsEnabled === false && !params.bypassDnd)
        return;
    if (!params.bypassDnd && isWithinDndWindow(notifSettings))
        return;
    const tokenTargets = new Map();
    const addTarget = (tok, source) => {
        if (!isValidFcmRegistrationToken(tok))
            return;
        const list = tokenTargets.get(tok) || [];
        list.push(source);
        tokenTargets.set(tok, list);
    };
    if (tokenData?.token)
        addTarget(tokenData.token, { type: 'root' });
    devicesSnap.docs.forEach((d) => {
        const devData = d.data();
        if (devData.enabled !== false && devData.fcmToken) {
            addTarget(devData.fcmToken, { type: 'device', deviceId: d.id });
        }
    });
    const tokens = Array.from(tokenTargets.keys());
    if (tokens.length === 0)
        return;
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
        const cleanupWrites = [];
        multicastRes.responses.forEach((resp, idx) => {
            if (resp.success)
                return;
            const code = resp.error?.code || '';
            if (code === 'messaging/registration-token-not-registered' ||
                code === 'messaging/invalid-registration-token') {
                const badToken = tokens[idx];
                const sources = tokenTargets.get(badToken) || [];
                sources.forEach((src) => {
                    if (src.type === 'root') {
                        cleanupWrites.push(db
                            .doc(`user_push_tokens/${recipientUid}`)
                            .set({ token: '', updatedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true })
                            .catch(() => { }));
                    }
                    else if (src.deviceId) {
                        cleanupWrites.push(db
                            .doc(`user_push_tokens/${recipientUid}/devices/${src.deviceId}`)
                            .set({ fcmToken: '', updatedAtMs: Date.now(), updatedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true })
                            .catch(() => { }));
                    }
                });
            }
        });
        if (cleanupWrites.length > 0)
            await Promise.all(cleanupWrites);
    }
}
/**
 * Dispatches real FCM missed-call notifications when a missed call_logs record is created.
 */
exports.onMissedCallNotifyPush = (0, firestore_2.onDocumentCreated)({
    database: DATABASE_ID,
    document: 'call_logs/{logId}',
}, async (event) => {
    const data = event.data?.data();
    if (!data?.uid || data.direction !== 'missed' || data.pushNotifiedAtMs)
        return;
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
    }
    catch (err) {
        v2_1.logger.warn('Missed call push skipped:', err instanceof Error ? err.message : err);
    }
});
/**
 * Dispatches real FCM push notifications for user_notifications documents:
 * payment success/failure, subscription expiry reminders, admin announcements,
 * account security alerts, and app update notices.
 */
exports.onUserNotificationNotifyPush = (0, firestore_2.onDocumentCreated)({
    database: DATABASE_ID,
    document: 'user_notifications/{notifId}',
}, async (event) => {
    const data = event.data?.data();
    if (!data?.title || !data?.message || data.pushDispatchedAtMs)
        return;
    try {
        await event.data?.ref.set({ pushDispatchedAtMs: Date.now() }, { merge: true });
        const kind = String(data.category || data.title || 'nexus_event_notification').toLowerCase();
        const targetUrl = typeof data.actionUrl === 'string' && data.actionUrl.startsWith('/')
            ? data.actionUrl
            : '/?open=notifications';
        const isSecurityAlert = kind.includes('security') || kind.includes('suspend') || kind.includes('login');
        const priority = String(data.priority || '').toLowerCase() === 'low' ? 'normal' : 'high';
        if (data.targetMode === 'selected' && Array.isArray(data.targetUids) && data.targetUids.length > 0) {
            const recipients = Array.from(new Set(data.targetUids.map(String).filter(Boolean))).slice(0, 200);
            await Promise.all(recipients.map((uid) => dispatchSystemFcmToUser({
                recipientUid: uid,
                title: String(data.title),
                body: String(data.message),
                kind: 'nexus_event_notification',
                tag: `cwf_notif_${event.params.notifId}`,
                url: targetUrl,
                priority,
                bypassDnd: isSecurityAlert,
            }).catch(() => { })));
        }
        else if (data.targetMode === 'all') {
            const tokensSnap = await db
                .collection('user_push_tokens')
                .where('browserNotifications', '!=', false)
                .limit(300)
                .get();
            await Promise.all(tokensSnap.docs.map((docSnap) => dispatchSystemFcmToUser({
                recipientUid: docSnap.id,
                title: String(data.title),
                body: String(data.message),
                kind: 'nexus_event_notification',
                tag: `cwf_notif_${event.params.notifId}`,
                url: targetUrl,
                priority,
            }).catch(() => { })));
        }
    }
    catch (err) {
        v2_1.logger.warn('User notification push skipped:', err instanceof Error ? err.message : err);
    }
});
/**
 * Returns authoritative server time (UTC ms) so clients cannot bypass
 * the 72-hour Unlimited Chat countdown using device clock manipulation.
 */
exports.getTrustedServerTime = (0, https_1.onCall)(async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication required.');
    }
    return { serverTimeMs: Date.now() };
});
/**
 * Periodically transitions expired 72-hour Unlimited Chat global config and user records
 * from ACTIVE to EXPIRED without ever deleting chats or conversations.
 */
exports.enforceUnlimitedChatExpiration = (0, scheduler_1.onSchedule)({
    schedule: 'every 15 minutes',
}, async () => {
    const now = Date.now();
    try {
        const globalRef = db.doc('unlimited_chat_config/global');
        const globalSnap = await globalRef.get();
        if (globalSnap.exists) {
            const gData = globalSnap.data();
            if (gData.status === 'ACTIVE' &&
                typeof gData.expiresAtMs === 'number' &&
                gData.expiresAtMs > 0 &&
                now >= gData.expiresAtMs) {
                await globalRef.update({
                    status: 'EXPIRED',
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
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
                const data = docSnap.data();
                if (typeof data.expiresAtMs === 'number' && data.expiresAtMs > 0 && now >= data.expiresAtMs) {
                    batch.update(docSnap.ref, {
                        status: 'EXPIRED',
                        updatedAt: firestore_1.FieldValue.serverTimestamp(),
                        updatedAtMs: now,
                    });
                    mutated += 1;
                }
            }
            if (mutated > 0) {
                await batch.commit();
                v2_1.logger.info(`Expired ${mutated} 72-hour user chat access record(s).`);
            }
        }
    }
    catch (err) {
        v2_1.logger.warn('Unlimited Chat expiration sweep warning:', err instanceof Error ? err.message : err);
    }
});
/**
 * Periodically checks active Paid/VIP subscriptions and automatically removes Blue Verified & VIP
 * badges when their expiration timestamp passes, logging audit events & user notices.
 */
exports.enforceSubscriptionExpiration = (0, scheduler_1.onSchedule)({
    schedule: 'every 15 minutes',
}, async () => {
    const now = Date.now();
    try {
        const activeSubsSnap = await db
            .collection('user_subscriptions')
            .where('status', '==', 'active')
            .limit(300)
            .get();
        if (activeSubsSnap.empty)
            return;
        const batch = db.batch();
        let expiredCount = 0;
        for (const subDoc of activeSubsSnap.docs) {
            const data = subDoc.data();
            const uid = data.uid || subDoc.id;
            if (data.planId &&
                data.planId !== 'free' &&
                typeof data.expiresAtMs === 'number' &&
                data.expiresAtMs > now &&
                data.expiresAtMs - now <= 24 * 60 * 60 * 1000 &&
                data.expiryReminderSentForMs !== data.expiresAtMs) {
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
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                });
                expiredCount += 1;
                continue;
            }
            if (data.planId &&
                data.planId !== 'free' &&
                typeof data.expiresAtMs === 'number' &&
                data.expiresAtMs > 0 &&
                now >= data.expiresAtMs) {
                batch.update(subDoc.ref, {
                    planId: 'free',
                    status: 'expired',
                    vipBadge: false,
                    blueVerified: false,
                    updatedAtMs: now,
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                });
                const badgeRef = db.doc(`public_plan_badges/${uid}`);
                batch.set(badgeRef, {
                    uid,
                    planId: 'free',
                    vipBadge: false,
                    blueVerified: false,
                    expiresAtMs: data.expiresAtMs,
                    updatedAtMs: now,
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                }, { merge: true });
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
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                });
                const notifId = `notif_sub_exp_${now.toString(36)}_${uid.slice(0, 8)}`;
                batch.set(db.doc(`user_notifications/${notifId}`), {
                    id: notifId,
                    title: 'Subscription Expired',
                    message: 'Your Blue Verified subscription has expired and your badge was removed. Renew anytime in Plans & Subscription.',
                    category: 'subscription_expiry',
                    priority: 'high',
                    targetMode: 'selected',
                    targetUids: [uid],
                    actionUrl: '/?settings=subscription',
                    createdByUid: 'system',
                    createdAtMs: now,
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                });
                expiredCount += 1;
            }
        }
        if (expiredCount > 0) {
            await batch.commit();
            v2_1.logger.info(`Processed ${expiredCount} subscription reminder(s)/expiration(s).`);
        }
    }
    catch (err) {
        v2_1.logger.warn('Subscription expiration sweep warning:', err instanceof Error ? err.message : err);
    }
});
// ===== NEXUS BANK TRANSACTIONAL CLOUD FUNCTIONS =====
const PRIMARY_BANK_ADMIN_EMAILS = new Set(['ankoncosta65@gmail.com']);
async function assertBankAdminAuth(request) {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication required.');
    }
    const email = String(request.auth?.token?.email || '').toLowerCase();
    if (request.auth?.token?.email_verified && PRIMARY_BANK_ADMIN_EMAILS.has(email)) {
        return { uid, email };
    }
    const adminSnap = await db.doc(`admins/${uid}`).get();
    if (!adminSnap.exists || adminSnap.data()?.active === false) {
        throw new https_1.HttpsError('permission-denied', 'Verified administrator privileges required.');
    }
    return { uid, email };
}
function makeBankId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${node_crypto_1.default.randomBytes(5).toString('hex')}`;
}
function generateCfCardNumber(category) {
    const prefix = category === 'black' ? '4928 9910' : category === 'gold' ? '4928 6020' : '4928 2030';
    const rand4 = () => {
        const b = node_crypto_1.default.randomBytes(4);
        return `${b[0] % 10}${b[1] % 10}${b[2] % 10}${b[3] % 10}`;
    };
    const b3 = rand4();
    const b4 = rand4();
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const rb = node_crypto_1.default.randomBytes(8);
    let code = '';
    for (let i = 0; i < 8; i += 1)
        code += chars[rb[i] % chars.length];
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
exports.nexusBankConvertXp = (0, https_1.onCall)(async (request) => {
    const uid = request.auth?.uid;
    if (!uid)
        throw new https_1.HttpsError('unauthenticated', 'Sign in required.');
    const xpAmount = Math.floor(Number(request.data?.xpAmount || 0));
    if (xpAmount <= 0)
        throw new https_1.HttpsError('invalid-argument', 'Positive XP amount required.');
    return db.runTransaction(async (tx) => {
        const [cfgSnap, accSnap, gamingSnap] = await Promise.all([
            tx.get(db.doc('nexus_bank_config/global')),
            tx.get(db.doc(`nexus_bank_accounts/${uid}`)),
            tx.get(db.doc(`gaming_profiles/${uid}`)),
        ]);
        const cfg = cfgSnap.exists ? cfgSnap.data() : {};
        if (cfg.enabled === false)
            throw new https_1.HttpsError('failed-precondition', 'NEXUS BANK is disabled.');
        if (cfg.xpPaymentEnabled === false)
            throw new https_1.HttpsError('failed-precondition', 'XP conversion is disabled.');
        const xpPerCredit = Math.max(1, Number(cfg.xpPerCredit || 10));
        const minXpConversion = Math.max(1, Number(cfg.minXpConversion || 50));
        const currencyCode = String(cfg.currencyCode || 'NXC');
        if (xpAmount < minXpConversion) {
            throw new https_1.HttpsError('invalid-argument', `Minimum XP conversion is ${minXpConversion}.`);
        }
        const acc = accSnap.exists ? accSnap.data() : {};
        if (acc.status && acc.status !== 'active') {
            throw new https_1.HttpsError('failed-precondition', 'Bank account is not active.');
        }
        const earnedTotal = Math.max(Number(gamingSnap.data()?.xp || 0), Number(acc.xpEarnedTotal || 0));
        const adminBonus = Math.max(0, Number(acc.xpAdminBonus || 0));
        const convertedTotal = Math.max(0, Number(acc.xpConvertedTotal || 0));
        const spentTotal = Math.max(0, Number(acc.xpSpentTotal || 0));
        const xpAvailable = Math.max(0, earnedTotal + adminBonus - convertedTotal - spentTotal);
        if (xpAmount > xpAvailable) {
            throw new https_1.HttpsError('failed-precondition', 'Insufficient available XP.');
        }
        const creditsAdded = Math.round((xpAmount / xpPerCredit) * 100) / 100;
        const prevBal = Number(acc.balance || 0);
        const nextBal = Math.round((prevBal + creditsAdded) * 100) / 100;
        const now = Date.now();
        const txId = makeBankId('tx');
        tx.set(db.doc(`nexus_bank_accounts/${uid}`), {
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
        }, { merge: true });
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
exports.nexusBankPurchaseCard = (0, https_1.onCall)(async (request) => {
    const uid = request.auth?.uid;
    if (!uid)
        throw new https_1.HttpsError('unauthenticated', 'Sign in required.');
    const catalogId = String(request.data?.catalogId || '').trim();
    const paymentMethod = request.data?.paymentMethod === 'xp' ? 'xp' : 'virtual_balance';
    if (!catalogId)
        throw new https_1.HttpsError('invalid-argument', 'catalogId is required.');
    return db.runTransaction(async (tx) => {
        const [cfgSnap, catSnap, accSnap, gamingSnap] = await Promise.all([
            tx.get(db.doc('nexus_bank_config/global')),
            tx.get(db.doc(`nexus_bank_catalog/${catalogId}`)),
            tx.get(db.doc(`nexus_bank_accounts/${uid}`)),
            tx.get(db.doc(`gaming_profiles/${uid}`)),
        ]);
        if (!catSnap.exists)
            throw new https_1.HttpsError('not-found', 'Catalog card not found.');
        const cfg = cfgSnap.exists ? cfgSnap.data() : {};
        const cat = catSnap.data();
        const acc = accSnap.exists ? accSnap.data() : {};
        if (cfg.enabled === false)
            throw new https_1.HttpsError('failed-precondition', 'NEXUS BANK disabled.');
        if (cat.published === false || cat.available === false || Number(cat.stockRemaining || 0) <= 0) {
            throw new https_1.HttpsError('failed-precondition', 'Card edition unavailable or out of stock.');
        }
        if (acc.status && acc.status !== 'active') {
            throw new https_1.HttpsError('failed-precondition', 'Account is not active.');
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
            throw new https_1.HttpsError('failed-precondition', 'Insufficient balance.');
        }
        if (paymentMethod === 'xp' && xpAvailable < finalXp) {
            throw new https_1.HttpsError('failed-precondition', 'Insufficient XP.');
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
        tx.set(db.doc(`nexus_bank_accounts/${uid}`), {
            uid,
            balance: nextBal,
            totalDebited: Math.round((Number(acc.totalDebited || 0) + finalCredits) * 100) / 100,
            xpSpentTotal: spentTotal + finalXp,
            xpAvailable: xpAvailable - finalXp,
            ...(issuedCardId && !acc.activeCardId ? { activeCardId: issuedCardId } : {}),
            updatedAtMs: now,
        }, { merge: true });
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
exports.nexusBankAdminAdjustBalance = (0, https_1.onCall)(async (request) => {
    const admin = await assertBankAdminAuth(request);
    const targetUid = String(request.data?.targetUid || '').trim();
    const balanceDelta = Math.round(Number(request.data?.balanceDelta || 0) * 100) / 100;
    const xpBonusDelta = Math.round(Number(request.data?.xpBonusDelta || 0));
    const reason = String(request.data?.reason || 'Admin balance adjustment').slice(0, 240);
    if (!targetUid)
        throw new https_1.HttpsError('invalid-argument', 'targetUid required.');
    return db.runTransaction(async (tx) => {
        const accRef = db.doc(`nexus_bank_accounts/${targetUid}`);
        const accSnap = await tx.get(accRef);
        const acc = accSnap.exists ? accSnap.data() : {};
        const prevBal = Number(acc.balance || 0);
        const nextBal = Math.max(0, Math.round((prevBal + balanceDelta) * 100) / 100);
        const now = Date.now();
        const txId = makeBankId('tx');
        const logId = makeBankId('audit');
        tx.set(accRef, {
            uid: targetUid,
            balance: nextBal,
            xpAdminBonus: Math.max(0, Number(acc.xpAdminBonus || 0) + xpBonusDelta),
            updatedAtMs: now,
        }, { merge: true });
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
exports.nexusBankAdminUpdateCardStatus = (0, https_1.onCall)(async (request) => {
    const admin = await assertBankAdminAuth(request);
    const cardId = String(request.data?.cardId || '').trim();
    const status = String(request.data?.status || '').trim();
    if (!cardId || !['active', 'suspended', 'revoked'].includes(status)) {
        throw new https_1.HttpsError('invalid-argument', 'Valid cardId and status required.');
    }
    return db.runTransaction(async (tx) => {
        const cardRef = db.doc(`nexus_bank_cards/${cardId}`);
        const cardSnap = await tx.get(cardRef);
        if (!cardSnap.exists)
            throw new https_1.HttpsError('not-found', 'Card not found.');
        const card = cardSnap.data();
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
//# sourceMappingURL=index.js.map