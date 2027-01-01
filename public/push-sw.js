/* eslint-disable no-undef */
/**
 * NEXUS CHAT PRO Unified Service Worker Push & Quick Action Handler
 * Imported directly by Workbox (dist/sw.js & dev-sw.js) and firebase-messaging-sw.js
 */

const CWF_SW_DB_NAME = 'cwf_push_sw_db';
const CWF_SW_DB_VERSION = 1;
const CWF_SW_STORE = 'state';
const CWF_DEFAULT_APP_NAME = 'NEXUS CHAT PRO';
const CWF_DEFAULT_APP_LOGO = '/pwa-192x192.png';

// Synchronous in-memory deduplication guards against same-tick races between
// Workbox push listeners and firebase-messaging onBackgroundMessage.
const inMemorySeenMessageIds = new Map();
const inMemorySeenFingerprints = new Map();
const inFlightNotificationLocks = new Map();
const MSG_ID_DEDUPE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MSG_FP_DEDUPE_TTL_MS = 30 * 1000;

function openPushSwDb() {
  return new Promise(function (resolve, reject) {
    try {
      const req = indexedDB.open(CWF_SW_DB_NAME, CWF_SW_DB_VERSION);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(CWF_SW_STORE)) {
          db.createObjectStore(CWF_SW_STORE);
        }
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error);
      };
    } catch (err) {
      reject(err);
    }
  });
}

function idbGet(key) {
  return openPushSwDb()
    .then(function (db) {
      return new Promise(function (resolve) {
        const tx = db.transaction(CWF_SW_STORE, 'readonly');
        const store = tx.objectStore(CWF_SW_STORE);
        const req = store.get(key);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          resolve(null);
        };
      });
    })
    .catch(function () {
      return null;
    });
}

function idbSet(key, value) {
  return openPushSwDb()
    .then(function (db) {
      return new Promise(function (resolve) {
        const tx = db.transaction(CWF_SW_STORE, 'readwrite');
        const store = tx.objectStore(CWF_SW_STORE);
        store.put(value, key);
        tx.oncomplete = function () {
          resolve(true);
        };
        tx.onerror = function () {
          resolve(false);
        };
      });
    })
    .catch(function () {
      return false;
    });
}

function idbDelete(key) {
  return openPushSwDb()
    .then(function (db) {
      return new Promise(function (resolve) {
        const tx = db.transaction(CWF_SW_STORE, 'readwrite');
        const store = tx.objectStore(CWF_SW_STORE);
        store.delete(key);
        tx.oncomplete = function () {
          resolve(true);
        };
        tx.onerror = function () {
          resolve(false);
        };
      });
    })
    .catch(function () {
      return false;
    });
}

function closeNotificationsByTag(tag) {
  if (!self.registration || !self.registration.getNotifications) {
    return Promise.resolve();
  }
  return self.registration.getNotifications({ tag: tag }).then(function (list) {
    for (let i = 0; i < list.length; i++) {
      list[i].close();
    }
  });
}

function closeAllCwfNotifications() {
  if (!self.registration || !self.registration.getNotifications) {
    return Promise.resolve();
  }
  return self.registration.getNotifications().then(function (list) {
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (n.tag && n.tag.indexOf('cwf_chat_') === 0) {
        n.close();
      }
    }
  });
}

function parseBoolFlag(val, defaultVal) {
  if (val === undefined || val === null || val === '') return defaultVal;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    if (lower === 'false' || lower === '0' || lower === 'no') return false;
    if (lower === 'true' || lower === '1' || lower === 'yes') return true;
  }
  return Boolean(val);
}

function isValidAvatarNotificationIcon(url) {
  const clean = String(url || '').trim();
  return /^https:\/\//i.test(clean) && clean.length <= 750;
}

async function applySwAppBadge(count) {
  const safeCount = Math.max(0, Math.floor(Number(count) || 0));
  await idbSet('badgeCount', safeCount);
  try {
    if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
      if (safeCount > 0) {
        await self.navigator.setAppBadge(safeCount);
      } else if (typeof self.navigator.clearAppBadge === 'function') {
        await self.navigator.clearAppBadge();
      } else {
        await self.navigator.setAppBadge(0);
      }
    }
  } catch {
    // App Badging API unsupported in current context
  }
}

function claimSyncNotificationSlot(messageId, fingerprint) {
  const nowMs = Date.now();
  if (inMemorySeenMessageIds.size > 400) {
    for (const [k, ts] of inMemorySeenMessageIds.entries()) {
      if (nowMs - ts > MSG_ID_DEDUPE_TTL_MS) inMemorySeenMessageIds.delete(k);
    }
  }
  if (inMemorySeenFingerprints.size > 200) {
    for (const [k, ts] of inMemorySeenFingerprints.entries()) {
      if (nowMs - ts > MSG_FP_DEDUPE_TTL_MS) inMemorySeenFingerprints.delete(k);
    }
  }

  if (messageId) {
    const seenTs = inMemorySeenMessageIds.get(messageId);
    if (seenTs && nowMs - seenTs < MSG_ID_DEDUPE_TTL_MS) return false;
  }
  if (fingerprint) {
    const fpTs = inMemorySeenFingerprints.get(fingerprint);
    if (fpTs && nowMs - fpTs < MSG_FP_DEDUPE_TTL_MS) return false;
  }

  if (messageId) inMemorySeenMessageIds.set(messageId, nowMs);
  if (fingerprint) inMemorySeenFingerprints.set(fingerprint, nowMs);
  return true;
}

async function checkAndRecordNotifiedMessage(messageId, fingerprint) {
  const nowMs = Date.now();
  const recentMap = (await idbGet('recentMessageIds')) || {};
  const fpMap = (await idbGet('recentPushFingerprints')) || {};

  if (messageId && recentMap[messageId] && nowMs - Number(recentMap[messageId]) < MSG_ID_DEDUPE_TTL_MS) {
    return true;
  }
  if (fingerprint && fpMap[fingerprint] && nowMs - Number(fpMap[fingerprint]) < MSG_FP_DEDUPE_TTL_MS) {
    return true;
  }

  // Prune older entries to keep IDB tiny
  const prunedMsgs = {};
  const msgKeys = Object.keys(recentMap);
  for (let i = Math.max(0, msgKeys.length - 300); i < msgKeys.length; i++) {
    const k = msgKeys[i];
    if (nowMs - Number(recentMap[k] || 0) < MSG_ID_DEDUPE_TTL_MS) {
      prunedMsgs[k] = recentMap[k];
    }
  }
  if (messageId) {
    prunedMsgs[messageId] = nowMs;
  }

  const prunedFps = {};
  const fpKeys = Object.keys(fpMap);
  for (let i = Math.max(0, fpKeys.length - 120); i < fpKeys.length; i++) {
    const k = fpKeys[i];
    if (nowMs - Number(fpMap[k] || 0) < MSG_FP_DEDUPE_TTL_MS) {
      prunedFps[k] = fpMap[k];
    }
  }
  if (fingerprint) {
    prunedFps[fingerprint] = nowMs;
  }

  await Promise.all([
    idbSet('recentMessageIds', prunedMsgs),
    idbSet('recentPushFingerprints', prunedFps),
  ]);
  return false;
}

const inMemorySeenUpdateReleaseIds = new Set();

async function showAppUpdateNotification(payload) {
  const data = (payload && payload.data) || payload || {};
  const releaseId = String(data.releaseId || 'rel_' + Date.now());
  const isTest = parseBoolFlag(data.isTest, false);

  if (!isTest) {
    if (inMemorySeenUpdateReleaseIds.has(releaseId)) {
      return;
    }
    inMemorySeenUpdateReleaseIds.add(releaseId);
    const seenReleases = (await idbGet('recentUpdateReleases')) || {};
    if (seenReleases[releaseId]) {
      return;
    }
    const nextSeen = {};
    const keys = Object.keys(seenReleases);
    for (let i = Math.max(0, keys.length - 50); i < keys.length; i++) {
      nextSeen[keys[i]] = seenReleases[keys[i]];
    }
    nextSeen[releaseId] = Date.now();
    await idbSet('recentUpdateReleases', nextSeen);
  }

  const cachedBranding = (await idbGet('branding')) || {};
  const appName = String(data.appName || cachedBranding.appName || CWF_DEFAULT_APP_NAME);
  const defaultBadge = String(cachedBranding.badgeLogo || CWF_DEFAULT_APP_LOGO);
  const icon = String(data.icon || defaultBadge);
  const badge = String(data.badge || defaultBadge);
  const version = String(data.version || '').replace(/^v/i, '');
  const title = String(data.title || '').trim() || (version ? appName + ' v' + version + ' Update Ready' : appName + ' Update Available');
  const description =
    String(data.description || data.releaseNotes || '').trim() ||
    'A new app update is available. Tap Update Now to load the latest version.';
  const forceUpdate = parseBoolFlag(data.forceUpdate, false);
  const tag = isTest ? 'cwf_app_update_test_' + Date.now() : 'cwf_app_update_' + releaseId;

  const baseOptions = {
    body: (version ? 'v' + version + ' · ' : '') + description,
    icon: icon,
    badge: badge,
    tag: tag,
    renotify: true,
    requireInteraction: forceUpdate,
    timestamp: Number(data.timestampMs) || Date.now(),
    data: {
      kind: 'app_update',
      releaseId: releaseId,
      version: version,
      title: title,
      forceUpdate: forceUpdate,
      isTest: isTest,
      url: '/?appUpdate=1&releaseId=' + encodeURIComponent(releaseId) + (version ? '&version=' + encodeURIComponent(version) : ''),
    },
  };

  try {
    await self.registration.showNotification(title, {
      ...baseOptions,
      actions: [
        { action: 'update_now', title: 'Update Now' },
        { action: 'view_updates', title: 'Release Notes' },
      ],
    });
  } catch {
    await self.registration.showNotification(title, baseOptions);
  }
}

function getNexusCategoryBadgeLabel(cat) {
  const map = {
    payments: 'PAYMENTS',
    subscriptions: 'SUBSCRIPTION',
    security: 'SECURITY',
    bank_card: 'BANK CARD',
    add_money: 'ADD MONEY',
    deposit_approved: 'DEPOSIT APPROVED',
    deposit_rejected: 'DEPOSIT REJECTED',
    pet_store: 'PET STORE',
    pet_purchase: 'PET PURCHASE',
    music: 'NEXUS MUSIC',
    marketplace: 'MARKETPLACE',
    meet: 'NEXUS MEET',
    calendar: 'CALENDAR',
    maintenance: 'MAINTENANCE',
    quota_warning: 'QUOTA WARNING',
    app_update: 'APP UPDATE',
    messages: 'MESSAGES',
    admin: 'NEXUS ADMIN',
    games_rewards: 'GAMES & XP',
    xp_rewards: 'XP REWARDS',
    account: 'ACCOUNT',
  };
  return map[String(cat || '').toLowerCase()] || 'NEXUS';
}

async function showSmartAdminNotification(payload) {
  const data = (payload && payload.data) || payload || {};
  const notifId = String(data.notifId || 'notif_' + Date.now());
  if (!claimSyncNotificationSlot(notifId, 'admin:' + notifId)) {
    return;
  }
  const alreadyNotified = await checkAndRecordNotifiedMessage(notifId, 'admin:' + notifId);
  if (alreadyNotified) {
    return;
  }

  const cachedBranding = (await idbGet('branding')) || {};
  const appName = String(data.appName || cachedBranding.appName || CWF_DEFAULT_APP_NAME);
  const defaultBadge = String(cachedBranding.badgeLogo || CWF_DEFAULT_APP_LOGO);
  const icon = String(data.icon || defaultBadge);
  const badge = String(data.badge || defaultBadge);
  const priority = String(data.priority || 'normal');
  const category = String(data.category || 'admin');
  const rawTitle = String(data.title || '').trim() || appName;
  const title = priority === 'urgent' ? '[URGENT] ' + rawTitle : rawTitle;
  const message = String(data.message || '').trim() || 'New announcement from ' + appName;
  const rawDest =
    data.destination && typeof data.destination === 'object' ? data.destination : null;
  const destinationKind = String(
    data.destinationKind || data.destKind || (rawDest && rawDest.kind) || 'admin_announcement'
  );
  const destinationTargetId = String(
    data.destinationTargetId || data.destTargetId || (rawDest && rawDest.targetId) || ''
  );
  const deepUrl =
    '/?notifId=' +
    encodeURIComponent(notifId) +
    '&dest=' +
    encodeURIComponent(destinationKind) +
    (destinationTargetId ? '&targetId=' + encodeURIComponent(destinationTargetId) : '');

  await self.registration.showNotification(title, {
    body: message,
    icon: icon,
    badge: badge,
    tag: 'cwf_admin_notif_' + notifId,
    renotify: true,
    requireInteraction: priority === 'urgent',
    timestamp: Number(data.timestampMs) || Date.now(),
    data: {
      kind: 'admin_smart_notification',
      notifId: notifId,
      category: category,
      priority: priority,
      destination: {
        kind: destinationKind,
        ...(destinationTargetId ? { targetId: destinationTargetId } : {}),
      },
      url: deepUrl,
    },
  });
}

async function showNexusEventNotification(payload) {
  const data = (payload && payload.data) || payload || {};
  const notifMeta = (payload && payload.notification) || {};
  const notifId = String(data.notifId || 'nxn_' + Date.now());
  const fingerprint =
    'nxn:' + String(data.eventType || 'event') + ':' + String(data.title || notifMeta.title || '') + ':' + notifId;

  if (!claimSyncNotificationSlot(notifId, fingerprint)) {
    return;
  }
  const alreadyNotified = await checkAndRecordNotifiedMessage(notifId, fingerprint);
  if (alreadyNotified) {
    return;
  }

  const cachedBranding = (await idbGet('branding')) || {};
  const appName = String(data.appName || cachedBranding.appName || CWF_DEFAULT_APP_NAME);
  const defaultBadge = String(cachedBranding.badgeLogo || CWF_DEFAULT_APP_LOGO);
  const icon = String(data.icon || notifMeta.icon || defaultBadge);
  const badge = String(data.badge || defaultBadge);
  const category = String(data.category || 'account');
  const eventType = String(data.eventType || 'system_event');
  const priority = String(data.priority || 'normal');
  const silent = parseBoolFlag(data.silent, false);
  const rawTitle = String(data.title || notifMeta.title || '').trim() || appName;
  const catLabel = getNexusCategoryBadgeLabel(category);
  const title =
    priority === 'urgent'
      ? '[' + catLabel + ' · URGENT] ' + rawTitle
      : rawTitle.indexOf(catLabel) === 0
        ? rawTitle
        : appName + ' · ' + catLabel;
  const message =
    String(data.message || notifMeta.body || '').trim() || rawTitle;
  const displayBody = title.indexOf(rawTitle) !== -1 ? message : rawTitle + '\n' + message;
  const rawDest =
    data.destination && typeof data.destination === 'object' ? data.destination : null;
  const destinationKind = String(
    data.destinationKind || data.destKind || (rawDest && rawDest.kind) || 'notifications_center'
  );
  const destinationTargetId = String(
    data.destinationTargetId || data.destTargetId || (rawDest && rawDest.targetId) || ''
  );
  const deepUrl =
    '/?notifId=' +
    encodeURIComponent(notifId) +
    '&dest=' +
    encodeURIComponent(destinationKind) +
    (destinationTargetId ? '&targetId=' + encodeURIComponent(destinationTargetId) : '');

  const storedBadge = Number(await idbGet('badgeCount')) || 0;
  await applySwAppBadge(storedBadge + 1);

  const options = {
    body: displayBody,
    icon: icon,
    badge: badge,
    tag: 'cwf_nxn_' + category + '_' + notifId,
    renotify: true,
    silent: silent,
    requireInteraction: priority === 'urgent' || priority === 'high',
    timestamp: Number(data.timestampMs) || Date.now(),
    data: {
      kind: 'nexus_event_notification',
      notifId: notifId,
      category: category,
      eventType: eventType,
      priority: priority,
      destination: {
        kind: destinationKind,
        ...(destinationTargetId ? { targetId: destinationTargetId } : {}),
      },
      url: deepUrl,
    },
  };

  if (!silent) {
    options.vibrate = priority === 'urgent' ? [180, 80, 180, 80, 180] : [120, 60, 120];
  }

  try {
    await self.registration.showNotification(title, {
      ...options,
      actions: [{ action: 'open_nexus_notif', title: 'View Details' }],
    });
  } catch {
    await self.registration.showNotification(title, options);
  }
}

async function showAiFriendNotification(payload) {
  const data = (payload && payload.data) || payload || {};
  const notifMeta = (payload && payload.notification) || {};
  const notifId = String(data.notifId || 'aif_' + Date.now());
  const title = String(data.title || notifMeta.title || 'NEXUS AI Friend').trim();
  const body = String(data.body || data.message || notifMeta.body || '').trim() || 'Tap to say hello in NEXUS';
  const fingerprint = 'aif:' + title + ':' + body + ':' + notifId;

  if (!claimSyncNotificationSlot(notifId, fingerprint)) {
    return;
  }
  const alreadyNotified = await checkAndRecordNotifiedMessage(notifId, fingerprint);
  if (alreadyNotified) {
    return;
  }

  const cachedBranding = (await idbGet('branding')) || {};
  const defaultBadge = String(cachedBranding.badgeLogo || CWF_DEFAULT_APP_LOGO);
  const icon = String(data.icon || notifMeta.icon || defaultBadge);
  const badge = String(data.badge || defaultBadge);
  const silent = parseBoolFlag(data.silent, false);
  const deepUrl = String(data.url || '/?dest=nexus_ai_friend&notifId=' + encodeURIComponent(notifId));

  const storedBadge = Number(await idbGet('badgeCount')) || 0;
  await applySwAppBadge(storedBadge + 1);

  const options = {
    body: body,
    icon: icon,
    badge: badge,
    tag: 'cwf_ai_friend_' + notifId,
    renotify: true,
    silent: silent,
    timestamp: Number(data.timestampMs) || Date.now(),
    data: {
      kind: 'nexus_ai_friend',
      notifId: notifId,
      category: 'ai_friend',
      destination: {
        kind: 'nexus_ai_friend',
        targetId: notifId,
      },
      url: deepUrl,
    },
  };

  if (!silent) {
    options.vibrate = Array.isArray(data.vibratePattern) ? data.vibratePattern : [100, 50, 100];
  }

  try {
    await self.registration.showNotification(title, {
      ...options,
      actions: [{ action: 'open_ai_friend', title: 'Say Hi' }],
    });
  } catch {
    await self.registration.showNotification(title, options);
  }
}

function openOrFocusNexusNotification(data) {
  const notifId = String((data && data.notifId) || '');
  const category = String((data && data.category) || '');
  const rawDest =
    data && data.destination && typeof data.destination === 'object' ? data.destination : null;
  const destKind = String(
    (rawDest && rawDest.kind) ||
      (data && (data.destinationKind || data.destKind)) ||
      'notifications_center'
  );
  const targetId = String(
    (rawDest && rawDest.targetId) ||
      (data && (data.destinationTargetId || data.destTargetId)) ||
      ''
  );
  const dest = {
    kind: destKind,
    ...(targetId ? { targetId: targetId } : {}),
    ...(rawDest && rawDest.subTab ? { subTab: String(rawDest.subTab) } : {}),
    ...(rawDest && rawDest.label ? { label: String(rawDest.label) } : {}),
  };
  const targetUrl =
    String((data && data.url) || '') ||
    '/?notifId=' +
      encodeURIComponent(notifId) +
      '&dest=' +
      encodeURIComponent(destKind) +
      (targetId ? '&targetId=' + encodeURIComponent(targetId) : '');

  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then(async function (clientList) {
      const origin = self.location.origin;
      let chosen = null;
      for (let i = 0; i < clientList.length; i++) {
        const c = clientList[i];
        if (!c.url || c.url.indexOf(origin) !== 0) continue;
        chosen = c;
        if (c.visibilityState === 'visible' || c.focused) break;
      }
      if (chosen) {
        if ('focus' in chosen) {
          await chosen.focus().catch(function () {});
        }
        try {
          chosen.postMessage({
            type: 'CWF_NOTIFICATION_ACTION',
            action: 'open_nexus_notif',
            notifId: notifId,
            category: category,
            destination: dest,
          });
        } catch {
          // URL query fallback handles cold boot
        }
        return chosen;
      }
      if (self.clients.openWindow) {
        const opened = await self.clients.openWindow(targetUrl);
        if (opened) {
          setTimeout(function () {
            try {
              opened.postMessage({
                type: 'CWF_NOTIFICATION_ACTION',
                action: 'open_nexus_notif',
                notifId: notifId,
                category: category,
                destination: dest,
              });
            } catch {
              // ignore
            }
          }, 1200);
        }
        return opened;
      }
      return null;
    });
}

function openOrFocusAppUpdate(data, actionName) {
  const releaseId = String((data && data.releaseId) || '');
  const version = String((data && data.version) || '');
  const forceUpdate = parseBoolFlag(data && data.forceUpdate, false);
  const bridgedAction = actionName === 'view_updates' ? 'view_app_updates' : 'apply_app_update';
  const targetUrl =
    '/?appUpdate=1' +
    (releaseId ? '&releaseId=' + encodeURIComponent(releaseId) : '') +
    (version ? '&version=' + encodeURIComponent(version) : '') +
    (actionName === 'view_updates' ? '&view=history' : '');

  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then(async function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if (client && 'focus' in client) {
          await client.focus().catch(function () {});
          client.postMessage({
            type: 'CWF_NOTIFICATION_ACTION',
            action: bridgedAction,
            releaseId: releaseId,
            version: version,
            forceUpdate: forceUpdate,
          });
          return client;
        }
      }
      if (self.clients.openWindow) {
        const opened = await self.clients.openWindow(targetUrl);
        if (opened) {
          setTimeout(function () {
            try {
              opened.postMessage({
                type: 'CWF_NOTIFICATION_ACTION',
                action: bridgedAction,
                releaseId: releaseId,
                version: version,
                forceUpdate: forceUpdate,
              });
            } catch {
              // Ignore initial postMessage failure; URL param handles cold boot
            }
          }, 1200);
        }
        return opened;
      }
      return null;
    });
}

function broadcastToClients(message) {
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        try {
          clientList[i].postMessage(message);
        } catch {
          // Ignore closed client errors
        }
      }
    })
    .catch(function () {
      // Ignore client broadcast errors
    });
}

function openOrFocusChat(chatId, options) {
  const quickReply = Boolean(options && options.quickReply);
  const senderUid = (options && options.senderUid) || '';
  const messageId = (options && options.messageId) || '';
  const targetUrl = chatId
    ? '/?chatId=' +
      encodeURIComponent(chatId) +
      (quickReply ? '&quickReply=1' : '')
    : '/';

  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then(async function (clientList) {
      const origin = self.location.origin;
      let chosen = null;
      for (let i = 0; i < clientList.length; i++) {
        const candidate = clientList[i];
        if (!candidate.url || candidate.url.indexOf(origin) !== 0) continue;
        if (candidate.url.indexOf('/admin') !== -1) continue;
        chosen = candidate;
        if (candidate.visibilityState === 'visible' || candidate.focused) {
          break;
        }
      }

      if (chosen) {
        try {
          chosen.postMessage({
            type: 'CWF_NOTIFICATION_ACTION',
            action: quickReply ? 'open_reply' : 'open',
            chatId: chatId || '',
            senderUid: senderUid,
            messageId: messageId,
          });
        } catch {
          // ignore
        }
        if ('focus' in chosen) {
          try {
            return await chosen.focus();
          } catch {
            // Fall back to openWindow if OS denies focus
          }
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    });
}

async function getFreshFirebaseIdTokenFromSw() {
  const authCtx = await idbGet('auth');
  if (!authCtx || !authCtx.refreshToken || !authCtx.apiKey) {
    return null;
  }

  // Request a fresh ID token via Firebase Secure Token Service
  const res = await fetch(
    'https://securetoken.googleapis.com/v1/token?key=' +
      encodeURIComponent(authCtx.apiKey),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body:
        'grant_type=refresh_token&refresh_token=' +
        encodeURIComponent(authCtx.refreshToken),
    }
  );

  if (!res.ok) {
    return null;
  }

  const tokenData = await res.json();
  if (!tokenData || !tokenData.id_token) {
    return null;
  }

  if (tokenData.refresh_token && tokenData.refresh_token !== authCtx.refreshToken) {
    await idbSet('auth', {
      uid: authCtx.uid,
      senderName: authCtx.senderName,
      refreshToken: tokenData.refresh_token,
      apiKey: authCtx.apiKey,
      deviceId: authCtx.deviceId,
      appLockEnabled: Boolean(authCtx.appLockEnabled),
      updatedAtMs: Date.now(),
    });
  }

  return {
    idToken: tokenData.id_token,
    uid: authCtx.uid,
    deviceId: authCtx.deviceId || '',
  };
}

function showGroupedNexusNotification(payload) {
  const data = (payload && payload.data) || payload || {};
  const notifMeta = (payload && payload.notification) || {};
  const chatId = String(data.chatId || 'general');
  const senderName = String(data.senderName || notifMeta.title || 'Friend');
  const preview = String(data.preview || notifMeta.body || 'New message received');
  const isGroup = parseBoolFlag(data.isGroup, false);
  const messageId = String(data.messageId || 'msg_' + Date.now());
  const nextLine = isGroup ? senderName + ': ' + preview : preview;
  const normalizedLine = nextLine.trim().replace(/\s+/g, ' ').slice(0, 100).toLowerCase();
  const fingerprint =
    chatId + '|' + String(data.senderUid || senderName).trim() + '|' + normalizedLine;

  if (inFlightNotificationLocks.has(messageId)) {
    return inFlightNotificationLocks.get(messageId);
  }
  if (!claimSyncNotificationSlot(messageId, fingerprint)) {
    return Promise.resolve();
  }

  const workPromise = (async function () {
    const tag = 'cwf_chat_' + chatId;
    const chatName = String(data.chatName || senderName);
    const showPreview = parseBoolFlag(data.showPreview, true);
    const timestampMs = Number(data.timestampMs) || Date.now();
    const cachedBranding = (await idbGet('branding')) || {};
    const appName = String(data.appName || cachedBranding.appName || CWF_DEFAULT_APP_NAME);
    const defaultBadge = String(cachedBranding.badgeLogo || CWF_DEFAULT_APP_LOGO);
    const senderAvatarUrl = isValidAvatarNotificationIcon(data.senderAvatarUrl)
      ? String(data.senderAvatarUrl).trim()
      : '';
    const icon = senderAvatarUrl || String(data.icon || defaultBadge);
    const badge = String(data.badge || defaultBadge);
    const silent = parseBoolFlag(data.silent, false);
    let vibrate = Array.isArray(data.vibratePattern) ? data.vibratePattern : undefined;
    if (!vibrate && typeof data.vibratePattern === 'string' && data.vibratePattern) {
      try {
        const parsedVib = JSON.parse(data.vibratePattern);
        if (Array.isArray(parsedVib)) vibrate = parsedVib;
      } catch {
        // Ignore malformed vibrate pattern
      }
    }

    // Check if user is actively viewing this exact chat in a visible, unlocked client
    const activeState = await idbGet('activeChat');
    const openClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    const hasVisibleClientOnThisChat = openClients.some(function (client) {
      return (
        client.visibilityState === 'visible' &&
        activeState &&
        activeState.visible === true &&
        activeState.appLocked !== true &&
        activeState.activeChatId === chatId &&
        Date.now() - (activeState.updatedAtMs || 0) < 43200000
      );
    });

    if (hasVisibleClientOnThisChat) {
      return;
    }

    // Group and deduplicate against active notifications AND persistent IDB history (FCM + WebPush + foreground)
    const existingNotifications =
      self.registration && self.registration.getNotifications
        ? await self.registration.getNotifications({ tag: tag })
        : [];

    let existingData = null;
    if (existingNotifications && existingNotifications.length > 0) {
      existingData = existingNotifications[existingNotifications.length - 1].data || null;
    }

    const prevMessageIds = Array.isArray(existingData && existingData.messageIds)
      ? existingData.messageIds.slice(-24)
      : [];
    if (prevMessageIds.indexOf(messageId) !== -1) {
      return;
    }

    const alreadyNotified = await checkAndRecordNotifiedMessage(messageId, fingerprint);
    if (alreadyNotified) {
      return;
    }

    const nextMessageIds = prevMessageIds.concat([messageId]);
    const prevPreviews = Array.isArray(existingData && existingData.previews)
      ? existingData.previews.slice(-3)
      : [];
    const nextPreviews = prevPreviews.concat([nextLine]);
    const count = (Number(existingData && existingData.count) || 0) + 1;

    // Update PWA App Badge count when background push arrives
    const storedBadge = Number(await idbGet('badgeCount')) || 0;
    const remoteUnread = Number(data.totalUnread) || 0;
    const nextBadge = Math.max(storedBadge + 1, remoteUnread, count);
    await applySwAppBadge(nextBadge);

    const title =
      count > 1 ? appName + ' · ' + count + ' new messages' : appName;

    const headerLine = isGroup && senderName !== chatName ? chatName : senderName;
    let body = '';
    if (!showPreview) {
      body =
        count > 1
          ? headerLine + '\n' + count + ' new messages received'
          : headerLine + '\nNew message received';
    } else if (count === 1) {
      body = isGroup
        ? senderName + ' · ' + chatName + '\n' + preview
        : senderName + '\n' + preview;
    } else {
      body = headerLine + '\n' + nextPreviews.slice(-3).join('\n');
    }

    const baseOptions = {
      body: body,
      icon: icon,
      badge: badge,
      tag: tag,
      renotify: true,
      timestamp: timestampMs,
      silent: silent,
      data: {
        chatId: chatId,
        isGroup: isGroup,
        messageId: messageId,
        messageIds: nextMessageIds,
        senderUid: String(data.senderUid || ''),
        senderName: senderName,
        chatName: chatName,
        senderAvatarUrl: String(data.senderAvatarUrl || ''),
        previews: nextPreviews,
        count: count,
        timestampMs: timestampMs,
        url: '/?chatId=' + encodeURIComponent(chatId),
      },
    };

    if (Array.isArray(vibrate) && vibrate.length > 0 && !silent) {
      baseOptions.vibrate = vibrate;
    }

    // Provide WhatsApp-style Reply (inline text input where supported) + Mark as Read
    const replyPlaceholder = 'Reply to ' + senderName + '...';
    const inlineActions = [
      {
        action: 'reply',
        type: 'text',
        title: 'Reply',
        placeholder: replyPlaceholder.slice(0, 60),
      },
      { action: 'mark_read', title: 'Mark as Read' },
    ];
    const buttonActions = [
      { action: 'reply', title: 'Reply' },
      { action: 'mark_read', title: 'Mark as Read' },
    ];

    try {
      await self.registration.showNotification(title, {
        ...baseOptions,
        actions: inlineActions,
      });
    } catch {
      try {
        await self.registration.showNotification(title, {
          ...baseOptions,
          actions: buttonActions,
        });
      } catch {
        await self.registration.showNotification(title, baseOptions);
      }
    }
  })().finally(function () {
    inFlightNotificationLocks.delete(messageId);
  });

  inFlightNotificationLocks.set(messageId, workPromise);
  return workPromise;
}

async function executeSwMarkAsRead(data) {
  const chatId = String(data.chatId || '');
  if (!chatId) return;

  if (chatId !== 'nexus_push_test') {
    const authInfo = await getFreshFirebaseIdTokenFromSw();
    if (authInfo && authInfo.idToken) {
      await fetch('/api/push/mark-read', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + authInfo.idToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          chatId: chatId,
          isGroup: Boolean(data.isGroup),
          deviceId: authInfo.deviceId,
        }),
      }).catch(function () {
        // Non-fatal network error; open client handler will sync if active
      });
    }
  }

  await closeNotificationsByTag('cwf_chat_' + chatId);
  await broadcastToClients({
    type: 'CWF_NOTIFICATION_ACTION',
    action: 'mark_read',
    chatId: chatId,
    senderUid: data.senderUid || '',
  });
}

async function executeSwInlineQuickReply(data, replyText) {
  const chatId = String(data.chatId || '');
  const cleanText = String(replyText || '').trim();
  if (!chatId || !cleanText) {
    return openOrFocusChat(chatId, {
      quickReply: true,
      senderUid: data.senderUid,
      messageId: data.messageId,
    });
  }

  if (chatId === 'nexus_push_test') {
    await broadcastToClients({
      type: 'CWF_NOTIFICATION_ACTION',
      action: 'test_reply_received',
      chatId: chatId,
      replyText: cleanText,
      text: cleanText,
    });
    return;
  }

  // Deduplicate rapid double-clicks on the same notification reply
  const recentKey = chatId + ':' + (data.messageId || '') + ':' + cleanText;
  const recentMap = (await idbGet('recentReplies')) || {};
  const lastTs = Number(recentMap[recentKey] || 0);
  if (Date.now() - lastTs < 15000) {
    return;
  }
  recentMap[recentKey] = Date.now();
  await idbSet('recentReplies', recentMap);

  const authInfo = await getFreshFirebaseIdTokenFromSw();
  if (!authInfo || !authInfo.idToken) {
    return openOrFocusChat(chatId, {
      quickReply: true,
      senderUid: data.senderUid,
      messageId: data.messageId,
    });
  }

  const replyNonce =
    'qr_' +
    (data.messageId || Date.now()) +
    '_' +
    Math.random().toString(36).slice(2, 8);

  const res = await fetch('/api/push/quick-reply', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + authInfo.idToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      chatId: chatId,
      isGroup: Boolean(data.isGroup),
      text: cleanText,
      replyNonce: replyNonce,
      replyToMessageId: data.messageId || '',
      senderDeviceId: authInfo.deviceId,
    }),
  }).catch(function () {
    return null;
  });

  if (!res || !res.ok) {
    return openOrFocusChat(chatId, {
      quickReply: true,
      senderUid: data.senderUid,
      messageId: data.messageId,
    });
  }

  const json = await res.json().catch(function () {
    return {};
  });

  await broadcastToClients({
    type: 'CWF_NOTIFICATION_ACTION',
    action: 'quick_reply_sent',
    chatId: chatId,
    messageId: json.messageId || '',
    text: cleanText,
  });
}

self.addEventListener('message', function (event) {
  const msg = event.data;
  if (!msg || !msg.type) return;

  if (msg.type === 'CWF_SYNC_SW_AUTH') {
    event.waitUntil(
      idbSet('auth', {
        uid: String(msg.uid || ''),
        senderName: String(msg.senderName || ''),
        refreshToken: String(msg.refreshToken || ''),
        apiKey: String(msg.apiKey || ''),
        deviceId: String(msg.deviceId || ''),
        appLockEnabled: Boolean(msg.appLockEnabled),
        updatedAtMs: Date.now(),
      })
    );
  } else if (msg.type === 'CWF_SYNC_SW_BRANDING') {
    event.waitUntil(
      idbSet('branding', {
        appName: String(msg.appName || CWF_DEFAULT_APP_NAME),
        badgeLogo: String(msg.badgeLogo || CWF_DEFAULT_APP_LOGO),
        updatedAtMs: Date.now(),
      })
    );
  } else if (msg.type === 'CWF_CLEAR_SW_AUTH') {
    inMemorySeenMessageIds.clear();
    inMemorySeenFingerprints.clear();
    event.waitUntil(
      Promise.all([
        idbDelete('auth'),
        idbDelete('activeChat'),
        idbDelete('recentMessageIds'),
        idbDelete('recentPushFingerprints'),
        applySwAppBadge(0),
        closeAllCwfNotifications(),
      ])
    );
  } else if (msg.type === 'CWF_ACTIVE_CHAT_STATE') {
    event.waitUntil(
      idbSet('activeChat', {
        activeChatId: msg.activeChatId || null,
        visible: Boolean(msg.visible),
        appLocked: Boolean(msg.appLocked),
        updatedAtMs: Date.now(),
      })
    );
  } else if (msg.type === 'CWF_CLOSE_CHAT_NOTIFICATION' && msg.chatId) {
    event.waitUntil(closeNotificationsByTag('cwf_chat_' + msg.chatId));
  } else if (msg.type === 'CWF_SYNC_BADGE_COUNT') {
    event.waitUntil(applySwAppBadge(msg.unreadCount || 0));
  } else if (msg.type === 'CWF_MARK_MESSAGE_NOTIFIED' && msg.messageId) {
    claimSyncNotificationSlot(String(msg.messageId), String(msg.fingerprint || ''));
    event.waitUntil(
      checkAndRecordNotifiedMessage(
        String(msg.messageId),
        String(msg.fingerprint || '')
      )
    );
  } else if (msg.type === 'SKIP_WAITING' && typeof self.skipWaiting === 'function') {
    self.skipWaiting();
  }
});

function dispatchUnifiedPushPayload(payload) {
  const pData = (payload && payload.data) || payload || {};
  if (pData.kind === 'clear_chat' && pData.chatId) {
    return closeNotificationsByTag('cwf_chat_' + pData.chatId);
  }
  if (pData.kind === 'app_update') {
    return showAppUpdateNotification(payload);
  }
  if (pData.kind === 'admin_smart_notification') {
    return showSmartAdminNotification(payload);
  }
  if (pData.kind === 'nexus_event_notification') {
    return showNexusEventNotification(payload);
  }
  if (pData.kind === 'nexus_ai_friend') {
    return showAiFriendNotification(payload);
  }
  return showGroupedNexusNotification(payload);
}

self.addEventListener('push', function (event) {
  if (!event.data) return;
  let payload = null;
  try {
    payload = event.data.json();
  } catch {
    try {
      payload = { preview: event.data.text() };
    } catch {
      payload = null;
    }
  }
  if (!payload) return;

  event.waitUntil(dispatchUnifiedPushPayload(payload));
});

self.addEventListener('pushsubscriptionchange', function (event) {
  if (self.__CWF_FCM_SW) return;
  event.waitUntil(
    (async function () {
      try {
        const authInfo = await getFreshFirebaseIdTokenFromSw();
        if (!authInfo || !authInfo.idToken || !authInfo.deviceId) return;

        let appServerKey =
          event.oldSubscription &&
          event.oldSubscription.options &&
          event.oldSubscription.options.applicationServerKey;

        if (!appServerKey) {
          const keyRes = await fetch('/api/push/vapid-public-key');
          if (!keyRes.ok) return;
          const keyJson = await keyRes.json();
          if (!keyJson || !keyJson.publicKey) return;
          const padding = '='.repeat((4 - (keyJson.publicKey.length % 4)) % 4);
          const b64 = (keyJson.publicKey + padding).replace(/-/g, '+').replace(/_/g, '/');
          const raw = atob(b64);
          const bytes = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
          appServerKey = bytes.buffer;
        }

        const newSub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey,
        });
        await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + authInfo.idToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            deviceId: authInfo.deviceId,
            subscription: newSub.toJSON(),
          }),
        });
      } catch {
        // Will recover on next foreground resume
      }
    })()
  );
});

self.addEventListener('notificationclick', function (event) {
  const action = event.action || 'open';
  const data = (event.notification && event.notification.data) || {};
  const inlineReply = typeof event.reply === 'string' ? event.reply.trim() : '';

  event.notification.close();

  if (data.kind === 'app_update' || action === 'update_now' || action === 'view_updates') {
    event.waitUntil(openOrFocusAppUpdate(data, action));
    return;
  }

  if (data.kind === 'nexus_event_notification' || data.kind === 'nexus_ai_friend' || action === 'open_nexus_notif' || action === 'open_ai_friend') {
    event.waitUntil(openOrFocusNexusNotification(data));
    return;
  }

  if (data.kind === 'admin_smart_notification') {
    event.waitUntil(openOrFocusNexusNotification(data));
    return;
  }

  if (action === 'mark_read') {
    event.waitUntil(executeSwMarkAsRead(data));
    return;
  }

  if (action === 'reply') {
    if (inlineReply.length > 0) {
      event.waitUntil(executeSwInlineQuickReply(data, inlineReply));
    } else {
      // Platform without inline reply support (e.g. iOS Safari PWA / Firefox): open chat composer ready
      event.waitUntil(
        openOrFocusChat(data.chatId || '', {
          quickReply: true,
          senderUid: data.senderUid,
          messageId: data.messageId,
        })
      );
    }
    return;
  }

  event.waitUntil(
    openOrFocusChat(data.chatId || '', {
      quickReply: false,
      senderUid: data.senderUid,
      messageId: data.messageId,
    })
  );
});
