"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.enforceUnlimitedChatExpiration = exports.getTrustedServerTime = exports.onGroupMessageNotifyPush = exports.enforceBlockedMessageGuard = exports.cleanupExpiredStories = exports.syncRtdbPresenceToFirestore = exports.initializeSuperAdmin = void 0;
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
                channelId: 'cwf_messages',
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
//# sourceMappingURL=index.js.map