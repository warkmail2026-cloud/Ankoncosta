import { collection, deleteDoc, doc, getDocs, limit, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { deleteToken, getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { activeFirebaseConfig as firebaseConfig, app, auth, db, handleFirestoreError, OperationType } from '../firebase';
import { AppSettings } from '../types';
import { apiFetch, resolveApiUrl } from './apiClient';
import { detectDeviceMeta, getOrCreateDeviceId } from './firebaseUserService';

export interface PushSetupResult {
  permission: NotificationPermission | 'unsupported';
  fcmToken: string;
  message: string;
  webPushRegistered?: boolean;
  supportsInlineReply?: boolean;
  deviceId?: string;
}

export interface NotificationCapabilities {
  notificationSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  serviceWorkerSupported: boolean;
  pushManagerSupported: boolean;
  isSecureContext: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isStandalonePwa: boolean;
  supportsInlineReply: boolean;
  canSubscribeWebPush: boolean;
}

export interface RegisteredPushDevice {
  deviceId: string;
  deviceName: string;
  platform: string;
  supportsInlineReply: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PushDiagnostics {
  capabilities: NotificationCapabilities;
  rootSwRegistered: boolean;
  fcmSwRegistered: boolean;
  webPushSubscribed: boolean;
  fcmWebVapidConfigured: boolean;
  fcmTokenPresent: boolean;
  serverWebPushReady: boolean;
  serverRegisteredDevicesCount: number;
  firestoreRegisteredDevicesCount: number;
  deviceId: string;
}

const SW_IDB_NAME = 'cwf_push_sw_db';
const SW_IDB_VERSION = 1;
const SW_IDB_STORE = 'state';
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';
const DEFAULT_NOTIF_APP_NAME = 'NEXUS CHAT PRO';
const DEFAULT_NOTIF_APP_LOGO = '/pwa-192x192.png';

function getNotificationBranding(): { appName: string; badgeLogo: string } {
  try {
    const raw = localStorage.getItem('cwf_branding_cache');
    if (raw) {
      const parsed = JSON.parse(raw) as { appName?: string; logoUrl?: string; updatedAtMs?: number };
      const appName = (parsed.appName || '').trim() || DEFAULT_NOTIF_APP_NAME;
      const customLogo = (parsed.logoUrl || '').trim();
      const badgeLogo =
        customLogo && customLogo !== '/cwf-logo.svg'
          ? `/api/app-icon/192.png?v=${parsed.updatedAtMs || 1}`
          : DEFAULT_NOTIF_APP_LOGO;
      return { appName, badgeLogo };
    }
  } catch {
    // Fallback
  }
  return { appName: DEFAULT_NOTIF_APP_NAME, badgeLogo: DEFAULT_NOTIF_APP_LOGO };
}

const NOTIFIED_IDS_STORAGE_KEY = 'cwf_notified_msg_ids_v1';
const NOTIFIED_FPS_STORAGE_KEY = 'cwf_notified_msg_fps_v1';
const NOTIFIED_CHAT_TS_STORAGE_KEY = 'cwf_notified_chat_ts_v1';
const NOTIFIED_ID_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NOTIFIED_FP_TTL_MS = 30 * 1000;

const foregroundNotifiedIds = new Set<string>();
let fcmForegroundListenerAttached = false;
let lastPushRefreshAtMs = 0;
let inFlightPushSync: Promise<void> | null = null;

function readJsonRecord(key: string): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeJsonRecord(key: string, data: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeMessageFingerprint(
  chatId: string,
  senderKey: string,
  body: string,
  isGroup = false
): string {
  const cleanLine = (isGroup ? `${senderKey}: ${body}` : body)
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 100)
    .toLowerCase();
  return `${chatId}|${String(senderKey || '').trim()}|${cleanLine}`;
}

async function hasSwAlreadyNotified(messageId: string, fingerprint: string): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return false;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(SW_IDB_NAME, SW_IDB_VERSION);
      req.onerror = () => resolve(false);
      req.onupgradeneeded = () => {
        const dbInst = req.result;
        if (!dbInst.objectStoreNames.contains(SW_IDB_STORE)) {
          dbInst.createObjectStore(SW_IDB_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const dbInst = req.result;
          const tx = dbInst.transaction(SW_IDB_STORE, 'readonly');
          const store = tx.objectStore(SW_IDB_STORE);
          const idsReq = store.get('recentMessageIds');
          const fpsReq = store.get('recentPushFingerprints');
          tx.oncomplete = () => {
            const now = Date.now();
            const ids = (idsReq.result || {}) as Record<string, number>;
            const fps = (fpsReq.result || {}) as Record<string, number>;
            if (messageId && ids[messageId] && now - Number(ids[messageId]) < NOTIFIED_ID_TTL_MS) {
              resolve(true);
              return;
            }
            if (fingerprint && fps[fingerprint] && now - Number(fps[fingerprint]) < NOTIFIED_FP_TTL_MS) {
              resolve(true);
              return;
            }
            resolve(false);
          };
          tx.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      };
    } catch {
      resolve(false);
    }
  });
}

export function claimIncomingMessageNotificationSlot(params: {
  chatId: string;
  messageId: string;
  senderUid?: string;
  senderName?: string;
  body: string;
  isGroup?: boolean;
  atMs?: number;
  hasRealMessageId?: boolean;
  markSw?: boolean;
}): boolean {
  const {
    chatId,
    messageId,
    senderUid = '',
    senderName = '',
    body,
    isGroup = false,
    atMs = 0,
    hasRealMessageId = false,
    markSw = true,
  } = params;
  if (!chatId || !messageId) return false;
  const now = Date.now();
  const senderKey = senderUid || senderName || 'Friend';
  const fingerprint = normalizeMessageFingerprint(chatId, senderKey, body, isGroup);

  if (foregroundNotifiedIds.has(messageId)) {
    return false;
  }

  const ids = readJsonRecord(NOTIFIED_IDS_STORAGE_KEY);
  if (ids[messageId] && now - Number(ids[messageId]) < NOTIFIED_ID_TTL_MS) {
    foregroundNotifiedIds.add(messageId);
    return false;
  }

  const fps = readJsonRecord(NOTIFIED_FPS_STORAGE_KEY);
  if (fps[fingerprint] && now - Number(fps[fingerprint]) < NOTIFIED_FP_TTL_MS) {
    foregroundNotifiedIds.add(messageId);
    return false;
  }

  // Guard against serverTimestamp() resolution shifting atMs slightly on the exact same message
  if (!hasRealMessageId && atMs > 0) {
    const chatTs = readJsonRecord(NOTIFIED_CHAT_TS_STORAGE_KEY);
    const prevTs = Number(chatTs[chatId] || 0);
    if (prevTs > 0 && atMs <= prevTs + 2500) {
      return false;
    }
  }

  // Persist immediately so reloads / concurrent snapshots / push races never double-fire
  foregroundNotifiedIds.add(messageId);
  if (foregroundNotifiedIds.size > 400) {
    const first = foregroundNotifiedIds.values().next().value;
    if (first) foregroundNotifiedIds.delete(first);
  }

  const nextIds: Record<string, number> = {};
  const idKeys = Object.keys(ids);
  for (let i = Math.max(0, idKeys.length - 300); i < idKeys.length; i++) {
    const k = idKeys[i];
    if (now - Number(ids[k] || 0) < NOTIFIED_ID_TTL_MS) nextIds[k] = ids[k];
  }
  nextIds[messageId] = now;
  writeJsonRecord(NOTIFIED_IDS_STORAGE_KEY, nextIds);

  const nextFps: Record<string, number> = {};
  const fpKeys = Object.keys(fps);
  for (let i = Math.max(0, fpKeys.length - 120); i < fpKeys.length; i++) {
    const k = fpKeys[i];
    if (now - Number(fps[k] || 0) < NOTIFIED_FP_TTL_MS) nextFps[k] = fps[k];
  }
  nextFps[fingerprint] = now;
  writeJsonRecord(NOTIFIED_FPS_STORAGE_KEY, nextFps);

  if (atMs > 0) {
    const chatTs = readJsonRecord(NOTIFIED_CHAT_TS_STORAGE_KEY);
    chatTs[chatId] = Math.max(Number(chatTs[chatId] || 0), atMs);
    writeJsonRecord(NOTIFIED_CHAT_TS_STORAGE_KEY, chatTs);
  }

  if (markSw) {
    void postToServiceWorker({
      type: 'CWF_MARK_MESSAGE_NOTIFIED',
      messageId,
      fingerprint,
    });
  }

  return true;
}

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function resolveNotificationAvatarIcon(rawUrl?: string, allowDataUri = false): string {
  const clean = String(rawUrl || '').trim();
  if (/^https:\/\//i.test(clean) && clean.length <= 750) {
    return clean;
  }
  if (allowDataUri && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(clean) && clean.length <= 65536) {
    return clean;
  }
  return getNotificationBranding().badgeLogo;
}

export function getNotificationCapabilities(): NotificationCapabilities {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      notificationSupported: false,
      permission: 'unsupported',
      serviceWorkerSupported: false,
      pushManagerSupported: false,
      isSecureContext: false,
      isIOS: false,
      isAndroid: false,
      isStandalonePwa: false,
      supportsInlineReply: false,
      canSubscribeWebPush: false,
    };
  }

  const ua = navigator.userAgent || '';
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isStandalonePwa =
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as { standalone?: boolean }).standalone);

  const notificationSupported = 'Notification' in window;
  const permission: NotificationPermission | 'unsupported' = notificationSupported
    ? Notification.permission
    : 'unsupported';
  const serviceWorkerSupported = 'serviceWorker' in navigator;
  const pushManagerSupported = 'PushManager' in window;
  const isSecureContext = Boolean(window.isSecureContext);

  const maxActions =
    notificationSupported && 'maxActions' in Notification
      ? Number((Notification as unknown as { maxActions?: number }).maxActions || 0)
      : 0;
  const isFirefox = /Firefox/i.test(ua);
  const supportsInlineReply =
    notificationSupported && maxActions >= 2 && !isIOS && !isFirefox;

  const canSubscribeWebPush =
    notificationSupported &&
    serviceWorkerSupported &&
    pushManagerSupported &&
    isSecureContext &&
    (!isIOS || isStandalonePwa);

  return {
    notificationSupported,
    permission,
    serviceWorkerSupported,
    pushManagerSupported,
    isSecureContext,
    isIOS,
    isAndroid,
    isStandalonePwa,
    supportsInlineReply,
    canSubscribeWebPush,
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputBuffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(outputBuffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function writeSwIdbState(key: string, value: unknown): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    await new Promise<void>((resolve) => {
      const req = indexedDB.open(SW_IDB_NAME, SW_IDB_VERSION);
      req.onupgradeneeded = () => {
        const dbConn = req.result;
        if (!dbConn.objectStoreNames.contains(SW_IDB_STORE)) {
          dbConn.createObjectStore(SW_IDB_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const tx = req.result.transaction(SW_IDB_STORE, 'readwrite');
          tx.objectStore(SW_IDB_STORE).put(value, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      };
      req.onerror = () => resolve();
    });
  } catch {
    // Non-fatal in private browsing contexts
  }
}

async function deleteSwIdbState(key: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    await new Promise<void>((resolve) => {
      const req = indexedDB.open(SW_IDB_NAME, SW_IDB_VERSION);
      req.onupgradeneeded = () => {
        const dbConn = req.result;
        if (!dbConn.objectStoreNames.contains(SW_IDB_STORE)) {
          dbConn.createObjectStore(SW_IDB_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const tx = req.result.transaction(SW_IDB_STORE, 'readwrite');
          tx.objectStore(SW_IDB_STORE).delete(key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      };
      req.onerror = () => resolve();
    });
  } catch {
    // Non-fatal
  }
}

async function getSwRegistrationWithTimeout(
  timeoutMs = 5000
): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing && (existing.active || existing.waiting || existing.installing)) {
      if (existing.active) return existing;
    }
  } catch {
    // Ignore and attempt direct registration
  }

  // Register push-sw.js explicitly when dev mode / fresh origin has no root SW yet
  try {
    const registered = await navigator.serviceWorker.register('/push-sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    if (registered.active) return registered;
  } catch {
    // Fall through to navigator.serviceWorker.ready
  }

  try {
    const ready = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (ready) return ready;
  } catch {
    // Ignore timeout / restricted iframe error
  }

  try {
    return (await navigator.serviceWorker.getRegistration('/')) || null;
  } catch {
    return null;
  }
}

async function getFcmSwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE);
    if (existing && (existing.active || existing.waiting || existing.installing)) {
      return existing;
    }
  } catch {
    // Proceed to dedicated FCM SW registration
  }
  try {
    return await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: FCM_SW_SCOPE,
    });
  } catch {
    return null;
  }
}

async function postToServiceWorker(message: Record<string, unknown>): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const posted = new Set<ServiceWorker>();
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage(message);
      posted.add(navigator.serviceWorker.controller);
    }
    const regs = await Promise.all([
      navigator.serviceWorker.getRegistration('/').catch(() => undefined),
      navigator.serviceWorker.getRegistration(FCM_SW_SCOPE).catch(() => undefined),
    ]);
    for (const reg of regs) {
      const target = reg?.active || reg?.waiting;
      if (target && !posted.has(target)) {
        target.postMessage(message);
        posted.add(target);
      }
    }
  } catch {
    // Non-fatal if SW is unavailable
  }
}

async function getCurrentAuthHeaders(forceRefresh = false): Promise<Record<string, string> | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const token = await user.getIdToken(forceRefresh);
    if (!token) return null;
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  } catch {
    return null;
  }
}

export async function syncSwAuthContext(params: {
  uid: string;
  senderName: string;
  refreshToken: string;
  deviceId?: string;
  appLockEnabled?: boolean;
}): Promise<void> {
  const deviceId = params.deviceId || getOrCreateDeviceId(params.uid);
  const payload = {
    uid: params.uid,
    senderName: params.senderName,
    refreshToken: params.refreshToken,
    apiKey: firebaseConfig.apiKey || '',
    deviceId,
    appLockEnabled: Boolean(params.appLockEnabled),
    updatedAtMs: Date.now(),
  };
  await writeSwIdbState('auth', payload);
  await postToServiceWorker({
    type: 'CWF_SYNC_SW_AUTH',
    ...payload,
  });
}

export async function clearSwAuthContext(): Promise<void> {
  await Promise.all([deleteSwIdbState('auth'), deleteSwIdbState('activeChat')]);
  await postToServiceWorker({ type: 'CWF_CLEAR_SW_AUTH' });
}

export async function syncSwActiveChatState(params: {
  activeChatId: string | null;
  visible: boolean;
  appLocked: boolean;
}): Promise<void> {
  const payload = {
    activeChatId: params.activeChatId,
    visible: Boolean(params.visible),
    appLocked: Boolean(params.appLocked),
    updatedAtMs: Date.now(),
  };
  await writeSwIdbState('activeChat', payload);
  await postToServiceWorker({
    type: 'CWF_ACTIVE_CHAT_STATE',
    ...payload,
  });
}

export async function syncSwBrandingContext(params: {
  appName: string;
  badgeLogo: string;
}): Promise<void> {
  const payload = {
    appName: (params.appName || '').trim() || DEFAULT_NOTIF_APP_NAME,
    badgeLogo: (params.badgeLogo || '').trim() || DEFAULT_NOTIF_APP_LOGO,
    updatedAtMs: Date.now(),
  };
  await writeSwIdbState('branding', payload);
  await postToServiceWorker({
    type: 'CWF_SYNC_SW_BRANDING',
    ...payload,
  });
}

export async function closeLocalChatNotifications(chatId: string): Promise<void> {
  if (!chatId) return;
  await postToServiceWorker({
    type: 'CWF_CLOSE_CHAT_NOTIFICATION',
    chatId,
  });
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await Promise.all([
        navigator.serviceWorker.getRegistration('/').catch(() => undefined),
        navigator.serviceWorker.getRegistration(FCM_SW_SCOPE).catch(() => undefined),
      ]);
      for (const reg of regs) {
        if (reg && reg.getNotifications) {
          const list = await reg.getNotifications({ tag: `cwf_chat_${chatId}` });
          list.forEach((n) => n.close());
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

export async function syncAppUnreadBadge(totalUnread: number): Promise<void> {
  const safeCount = Math.max(0, Math.floor(Number(totalUnread) || 0));
  await writeSwIdbState('badgeCount', safeCount);
  await postToServiceWorker({
    type: 'CWF_SYNC_BADGE_COUNT',
    unreadCount: safeCount,
  });
  if (typeof navigator === 'undefined') return;
  try {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (typeof nav.setAppBadge === 'function') {
      if (safeCount > 0) {
        await nav.setAppBadge(safeCount);
      } else if (typeof nav.clearAppBadge === 'function') {
        await nav.clearAppBadge();
      } else {
        await nav.setAppBadge(0);
      }
    }
  } catch {
    // App Badging API unsupported in current browser
  }
}

export function isWithinDndWindow(notifSettings: AppSettings['notifications']): boolean {
  if (!notifSettings.dndEnabled) return false;
  const start = typeof notifSettings.dndStartHour === 'number' ? notifSettings.dndStartHour : 22;
  const end = typeof notifSettings.dndEndHour === 'number' ? notifSettings.dndEndHour : 7;
  const hr = new Date().getHours();
  if (start === end) return false;
  if (start < end) return hr >= start && hr < end;
  return hr >= start || hr < end;
}

export function playNotificationTone(toneName?: string): void {
  if (!toneName || toneName === 'Silent') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (toneName === 'Emerald Drop') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
    } else if (toneName === 'Soft Woodblock') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.09);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(784, now);
      osc.frequency.setValueAtTime(1046.5, now + 0.08);
    }

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.start(now);
    osc.stop(now + 0.23);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 300);
  } catch {
    // Ignore autoplay restriction before user gesture
  }
}

export function playRingtonePreview(ringtoneName?: string): void {
  if (!ringtoneName || ringtoneName === 'Silent') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (ringtoneName === 'Classic Ring') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(740, now + 0.12);
      osc.frequency.setValueAtTime(587.33, now + 0.24);
    } else if (ringtoneName === 'Warm Marimba') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.14);
      osc.frequency.setValueAtTime(783.99, now + 0.28);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(659.25, now);
      osc.frequency.setValueAtTime(880, now + 0.16);
    }

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.start(now);
    osc.stop(now + 0.5);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore autoplay restriction
  }
}

export function triggerDeviceVibration(mode: AppSettings['notifications']['vibrate']): void {
  if (mode === 'Off' || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    if (mode === 'Short') navigator.vibrate(90);
    else if (mode === 'Long') navigator.vibrate([160, 80, 160]);
    else navigator.vibrate([110, 60, 110]);
  } catch {
    // Ignore vibration errors
  }
}

async function subscribeBrowserWebPush(
  uid: string,
  options?: { silent?: boolean }
): Promise<{
  deviceId: string;
  endpoint: string;
  supportsInlineReply: boolean;
}> {
  const silent = Boolean(options?.silent);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Device is offline; push subscription will sync when back online.');
  }
  if (!auth.currentUser) {
    throw new Error('Sign in required before registering push notifications.');
  }
  const caps = getNotificationCapabilities();
  if (!caps.canSubscribeWebPush) {
    if (caps.isIOS && !caps.isStandalonePwa) {
      const brand = getNotificationBranding();
      throw new Error(
        `On iPhone/iPad, tap Share → Add to Home Screen and open ${brand.appName} from your Home Screen to enable background push notifications.`
      );
    }
    throw new Error('Web Push API is unavailable in this browser or context.');
  }

  const reg = await getSwRegistrationWithTimeout();
  if (!reg || !reg.pushManager) {
    throw new Error('Service Worker is not ready yet. Reload the app once and try again.');
  }

  const keyRes = await apiFetch('/api/push/vapid-public-key', {
    method: 'GET',
    withAuth: false,
    json: false,
    retryOnNetworkError: true,
    silent,
  });
  if (!keyRes.ok) {
    throw new Error('Unable to fetch push server public key.');
  }
  const keyJson = (await keyRes.json()) as { publicKey?: string };
  if (!keyJson.publicKey) {
    throw new Error('Push server public key was empty.');
  }

  const expectedKey = urlBase64ToUint8Array(keyJson.publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options?.applicationServerKey) {
    try {
      const existingKey = new Uint8Array(sub.options.applicationServerKey);
      if (!uint8ArraysEqual(existingKey, expectedKey)) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
      }
    } catch {
      // Ignore comparison errors and keep active subscription
    }
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKey,
    });
  }

  const subJson = sub.toJSON();
  if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
    throw new Error('Browser produced an incomplete Web Push subscription.');
  }

  if (!auth.currentUser) {
    throw new Error('Sign in required before registering push notifications.');
  }

  const deviceId = getOrCreateDeviceId(uid);
  const meta = detectDeviceMeta();
  const payloadBody = JSON.stringify({
    deviceId,
    deviceName: meta.deviceName,
    platform: caps.isStandalonePwa ? `${meta.platform} PWA` : meta.platform,
    supportsInlineReply: caps.supportsInlineReply,
    subscription: subJson,
  });

  const registerRes = await apiFetch('/api/push/subscribe', {
    method: 'POST',
    withAuth: true,
    retryOnNetworkError: true,
    silent,
    body: payloadBody,
  });

  if (!registerRes.ok) {
    const errJson = (await registerRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || 'Failed to save Web Push subscription on server.');
  }

  // Persist per-device metadata in Firestore alongside server Web Push registry
  const devicePath = `user_push_tokens/${uid}/devices/${deviceId}`;
  try {
    await setDoc(
      doc(db, 'user_push_tokens', uid, 'devices', deviceId),
      {
        uid,
        deviceId,
        deviceName: meta.deviceName,
        platform: (caps.isStandalonePwa ? `${meta.platform} PWA` : meta.platform).slice(0, 40),
        supportsInlineReply: caps.supportsInlineReply,
        enabled: true,
        updatedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, devicePath);
    } catch (wrappedErr) {
      console.warn('Firestore device push metadata sync warning:', wrappedErr);
    }
  }

  return {
    deviceId,
    endpoint: subJson.endpoint,
    supportsInlineReply: caps.supportsInlineReply,
  };
}

async function syncFcmTokenForDevice(
  uid: string,
  deviceId: string
): Promise<string> {
  const fcmVapidKey = (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
  if (!fcmVapidKey || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return '';
  }

  try {
    const supported = await isSupported();
    if (!supported) return '';

    const caps = getNotificationCapabilities();
    const meta = detectDeviceMeta();
    const registration = await getFcmSwRegistration();
    if (!registration) return '';

    const messaging = getMessaging(app);
    const fcmToken =
      (await getToken(messaging, {
        vapidKey: fcmVapidKey,
        serviceWorkerRegistration: registration,
      })) || '';

    if (!fcmForegroundListenerAttached) {
      fcmForegroundListenerAttached = true;
      onMessage(messaging, (payload) => {
        const payloadData = (payload.data || {}) as Record<string, string>;
        const kind = payloadData.kind || '';
        if (kind === 'nexus_event_notification' || kind === 'admin_smart_notification') {
          try {
            window.dispatchEvent(
              new CustomEvent('nexus:global-notif-arrived', { detail: payloadData })
            );
          } catch {
            // Non-fatal
          }
          if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
            const brand = getNotificationBranding();
            const title = payloadData.title || payload.notification?.title || brand.appName;
            const body = payloadData.message || payload.notification?.body || '';
            try {
              new Notification(title, {
                body,
                icon: brand.badgeLogo,
                badge: brand.badgeLogo,
                tag: `cwf_nxn_${payloadData.notifId || Date.now()}`,
              });
            } catch {
              // Ignore Notification constructor errors in embedded WebViews
            }
          }
          return;
        }
        const chatId = payloadData.chatId || 'general';
        const senderUid = payloadData.senderUid || '';
        const senderName = payloadData.senderName || payload.notification?.title || 'Friend';
        const body = payloadData.preview || payload.notification?.body || 'New message received';
        const isGroup = payloadData.isGroup === 'true';
        const deterministicId =
          payloadData.messageId ||
          payload.messageId ||
          `fcm_${chatId}_${senderUid || senderName}_${body.slice(0, 40).replace(/[^a-zA-Z0-9]/g, '')}`;
        if (document.hidden) {
          if (
            !claimIncomingMessageNotificationSlot({
              chatId,
              messageId: deterministicId,
              senderUid,
              senderName,
              body,
              isGroup,
              hasRealMessageId: Boolean(payloadData.messageId || payload.messageId),
            })
          ) {
            return;
          }
          triggerIncomingMessageNotification({
            senderName,
            chatName: payloadData.chatName || senderName || 'Chat',
            body,
            chatId,
            messageId: deterministicId,
            isGroup,
            senderUid,
            senderAvatarUrl: payloadData.senderAvatarUrl || payload.notification?.icon || '',
            showPreview: payloadData.showPreview !== 'false',
            skipSlotClaim: true,
          });
        }
      });
    }

    if (fcmToken) {
      const nowMs = Date.now();
      const devicePath = `user_push_tokens/${uid}/devices/${deviceId}`;
      try {
        await setDoc(
          doc(db, 'user_push_tokens', uid, 'devices', deviceId),
          {
            uid,
            deviceId,
            deviceName: meta.deviceName,
            platform: (caps.isStandalonePwa ? `${meta.platform} PWA` : meta.platform).slice(0, 40),
            supportsInlineReply: caps.supportsInlineReply,
            enabled: true,
            fcmToken: fcmToken.slice(0, 512),
            fcmUpdatedAtMs: nowMs,
            updatedAtMs: nowMs,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, devicePath);
        } catch {
          // Non-fatal Firestore metadata sync warning
        }
      }
    }

    return fcmToken;
  } catch (err) {
    console.warn('FCM token sync skipped:', err);
    return '';
  }
}

export async function setupPushNotificationsForUser(uid: string): Promise<PushSetupResult> {
  const caps = getNotificationCapabilities();
  if (!caps.notificationSupported) {
    if (caps.isIOS && !caps.isStandalonePwa) {
      const brand = getNotificationBranding();
      return {
        permission: 'unsupported',
        fcmToken: '',
        webPushRegistered: false,
        message: `On iPhone/iPad, install ${brand.appName} to your Home Screen (Share → Add to Home Screen) to enable Push Notifications.`,
      };
    }
    return {
      permission: 'unsupported',
      fcmToken: '',
      webPushRegistered: false,
      message: 'Browser notifications are not supported on this device.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission !== 'granted') {
    await savePushTokenState(uid, '', false);
    return {
      permission,
      fcmToken: '',
      webPushRegistered: false,
      message:
        permission === 'denied'
          ? 'Notifications are blocked in your browser site permissions. Allow notifications in browser settings and try again.'
          : 'Notification permission request was dismissed.',
    };
  }

  let webPushRegistered = false;
  let webPushEndpoint = '';
  let webPushError = '';
  let deviceId = getOrCreateDeviceId(uid);

  try {
    const webPush = await subscribeBrowserWebPush(uid);
    webPushRegistered = true;
    webPushEndpoint = webPush.endpoint;
    deviceId = webPush.deviceId;
  } catch (err) {
    webPushError = err instanceof Error ? err.message : 'Unable to register background push.';
  }

  const fcmToken = await syncFcmTokenForDevice(uid, deviceId);

  await savePushTokenState(uid, fcmToken || webPushEndpoint, webPushRegistered || Boolean(fcmToken) || permission === 'granted');

  if (auth.currentUser?.refreshToken) {
    await syncSwAuthContext({
      uid,
      senderName: auth.currentUser.displayName || 'Friend',
      refreshToken: auth.currentUser.refreshToken,
      deviceId,
    });
  }

  if (!webPushRegistered && !fcmToken) {
    return {
      permission: 'granted',
      fcmToken,
      webPushRegistered: false,
      supportsInlineReply: caps.supportsInlineReply,
      deviceId,
      message:
        webPushError ||
        'Foreground alerts enabled, but background Web Push registration did not complete on this browser.',
    };
  }

  return {
    permission: 'granted',
    fcmToken: fcmToken || webPushEndpoint,
    webPushRegistered: webPushRegistered || Boolean(fcmToken),
    supportsInlineReply: caps.supportsInlineReply,
    deviceId,
    message: caps.supportsInlineReply
      ? 'Background Web Push & inline Quick Reply active on this device.'
      : 'Background Web Push enabled. Tapping Reply opens the conversation composer ready.',
  };
}

export async function syncExistingPushSubscription(
  uid: string,
  options?: { force?: boolean }
): Promise<void> {
  if (!uid || !auth.currentUser) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (inFlightPushSync) return inFlightPushSync;
  const now = Date.now();
  if (!options?.force && now - lastPushRefreshAtMs < 60_000) return;

  const caps = getNotificationCapabilities();
  if (!caps.notificationSupported || Notification.permission !== 'granted') return;
  if (!caps.canSubscribeWebPush) return;

  lastPushRefreshAtMs = now;
  const task = (async () => {
    try {
      const webPush = await subscribeBrowserWebPush(uid, { silent: true });
      const fcmToken = await syncFcmTokenForDevice(uid, webPush.deviceId);
      if (fcmToken) {
        await savePushTokenState(uid, fcmToken, true);
      }
    } catch {
      // Allow a retry sooner than 60s on transient network/restart errors
      lastPushRefreshAtMs = Date.now() - 45_000;
    } finally {
      inFlightPushSync = null;
    }
  })();

  inFlightPushSync = task;
  return task;
}

export async function disablePushNotificationsForUser(
  uid: string,
  options?: { keepPermissionNote?: boolean }
): Promise<{ message: string }> {
  const deviceId = getOrCreateDeviceId(uid);
  let endpoint = '';

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const rootReg = await navigator.serviceWorker.getRegistration('/');
      const rootSub = await rootReg?.pushManager?.getSubscription();
      if (rootSub) {
        endpoint = rootSub.endpoint;
        await rootSub.unsubscribe().catch(() => {});
      }
      const fcmReg = await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE).catch(() => undefined);
      const fcmSub = await fcmReg?.pushManager?.getSubscription();
      if (fcmSub) {
        await fcmSub.unsubscribe().catch(() => {});
      }
    }
  } catch {
    // Non-fatal unsubscribe error
  }

  try {
    if (await isSupported()) {
      const messaging = getMessaging(app);
      await deleteToken(messaging).catch(() => {});
    }
  } catch {
    // Non-fatal FCM deleteToken error
  }

  if (auth.currentUser && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    await apiFetch('/api/push/unsubscribe', {
      method: 'POST',
      withAuth: true,
      silent: true,
      body: JSON.stringify({ deviceId, endpoint }),
    }).catch(() => {});
  }

  const deviceDocPath = `user_push_tokens/${uid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'user_push_tokens', uid, 'devices', deviceId));
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.DELETE, deviceDocPath);
    } catch {
      // Non-fatal if doc doesn't exist
    }
  }

  // Only disable root browserNotifications when no other enabled devices remain for this user
  let hasOtherEnabledDevices = false;
  let fallbackToken = '';
  const devicesPath = `user_push_tokens/${uid}/devices`;
  try {
    const snap = await getDocs(query(collection(db, 'user_push_tokens', uid, 'devices'), limit(25)));
    for (const d of snap.docs) {
      const data = d.data() as { enabled?: boolean; fcmToken?: string };
      if (data.enabled !== false) {
        hasOtherEnabledDevices = true;
        if (!fallbackToken && typeof data.fcmToken === 'string' && data.fcmToken) {
          fallbackToken = data.fcmToken;
        }
      }
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.LIST, devicesPath);
    } catch {
      // Non-fatal fallback
    }
  }

  await savePushTokenState(uid, hasOtherEnabledDevices ? fallbackToken : '', hasOtherEnabledDevices);

  return {
    message: options?.keepPermissionNote
      ? 'Push notifications disabled for this device.'
      : 'Background Web Push unsubscribed on this device.',
  };
}

export async function fetchRegisteredPushDevices(uid?: string): Promise<RegisteredPushDevice[]> {
  const byId = new Map<string, RegisteredPushDevice>();
  if (auth.currentUser) {
    try {
      const res = await apiFetch('/api/push/devices', {
        method: 'GET',
        withAuth: true,
        json: false,
      });
      if (res.ok) {
        const json = (await res.json()) as { devices?: RegisteredPushDevice[] };
        if (Array.isArray(json.devices)) {
          for (const d of json.devices) {
            if (d?.deviceId) byId.set(d.deviceId, d);
          }
        }
      }
    } catch {
      // Fall through to Firestore device merge
    }
  }

  const targetUid = uid || auth.currentUser?.uid || '';
  if (targetUid) {
    const devicesPath = `user_push_tokens/${targetUid}/devices`;
    try {
      const snap = await getDocs(query(collection(db, 'user_push_tokens', targetUid, 'devices'), limit(25)));
      for (const d of snap.docs) {
        const data = d.data() as Partial<RegisteredPushDevice> & {
          enabled?: boolean;
          fcmToken?: string;
        };
        if (data.enabled === false) continue;
        const devId = data.deviceId || d.id;
        const existing = byId.get(devId);
        const updatedAtMs = Number(data.updatedAtMs) || 0;
        if (!existing || updatedAtMs >= (existing.updatedAtMs || 0)) {
          byId.set(devId, {
            deviceId: devId,
            deviceName: data.deviceName || existing?.deviceName || 'Registered Device',
            platform: data.platform || existing?.platform || 'Web',
            supportsInlineReply:
              typeof data.supportsInlineReply === 'boolean'
                ? data.supportsInlineReply
                : Boolean(existing?.supportsInlineReply),
            createdAtMs: Number(data.createdAtMs) || existing?.createdAtMs || updatedAtMs || Date.now(),
            updatedAtMs: updatedAtMs || existing?.updatedAtMs || Date.now(),
          });
        }
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, devicesPath);
      } catch {
        // Non-fatal fallback to server list
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
}

export async function getPushDiagnostics(uid?: string): Promise<PushDiagnostics> {
  const capabilities = getNotificationCapabilities();
  const targetUid = uid || auth.currentUser?.uid || '';
  const deviceId = targetUid ? getOrCreateDeviceId(targetUid) : '';
  const fcmWebVapidConfigured = Boolean((import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim());

  let rootSwRegistered = false;
  let fcmSwRegistered = false;
  let webPushSubscribed = false;

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const rootReg = await navigator.serviceWorker.getRegistration('/');
      rootSwRegistered = Boolean(rootReg && (rootReg.active || rootReg.waiting || rootReg.installing));
      if (rootReg?.pushManager) {
        const sub = await rootReg.pushManager.getSubscription();
        webPushSubscribed = Boolean(sub?.endpoint);
      }
      const fcmReg = await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE);
      fcmSwRegistered = Boolean(fcmReg && (fcmReg.active || fcmReg.waiting || fcmReg.installing));
    } catch {
      // Non-fatal
    }
  }

  let serverWebPushReady = false;
  let serverRegisteredDevicesCount = 0;
  let firestoreRegisteredDevicesCount = 0;
  let fcmTokenPresent = false;

  if (auth.currentUser) {
    try {
      const statusRes = await apiFetch('/api/push/status', {
        method: 'GET',
        withAuth: true,
        json: false,
      });
      if (statusRes.ok) {
        const json = (await statusRes.json()) as {
          webPushReady?: boolean;
          registeredDevicesCount?: number;
        };
        serverWebPushReady = Boolean(json.webPushReady);
        serverRegisteredDevicesCount = Number(json.registeredDevicesCount) || 0;
      }
    } catch {
      // Offline or unavailable
    }
  }

  if (targetUid) {
    try {
      const snap = await getDocs(query(collection(db, 'user_push_tokens', targetUid, 'devices'), limit(25)));
      for (const d of snap.docs) {
        const data = d.data() as { enabled?: boolean; fcmToken?: string; deviceId?: string };
        if (data.enabled !== false) {
          firestoreRegisteredDevicesCount += 1;
          if ((d.id === deviceId || data.deviceId === deviceId) && typeof data.fcmToken === 'string' && data.fcmToken.trim()) {
            fcmTokenPresent = true;
          }
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return {
    capabilities,
    rootSwRegistered,
    fcmSwRegistered,
    webPushSubscribed,
    fcmWebVapidConfigured,
    fcmTokenPresent,
    serverWebPushReady,
    serverRegisteredDevicesCount,
    firestoreRegisteredDevicesCount,
    deviceId,
  };
}

export function subscribePushLifecycleListeners(uid: string): () => void {
  if (!uid || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }

  const handleControllerChange = () => {
    void syncExistingPushSubscription(uid, { force: true });
  };

  const handleSwMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string } | null;
    if (data?.type === 'CWF_PUSH_SUBSCRIPTION_REFRESH') {
      void syncExistingPushSubscription(uid, { force: true });
    }
  };

  navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
  navigator.serviceWorker.addEventListener('message', handleSwMessage);
  return () => {
    navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    navigator.serviceWorker.removeEventListener('message', handleSwMessage);
  };
}

export async function revokePushDevice(uid: string, deviceId: string): Promise<void> {
  const currentDeviceId = getOrCreateDeviceId(uid);
  if (deviceId === currentDeviceId) {
    await disablePushNotificationsForUser(uid);
    return;
  }
  const res = await apiFetch('/api/push/unsubscribe', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ deviceId }),
  });
  if (!res.ok) {
    throw new Error('Unable to remove push device.');
  }
  const devicePath = `user_push_tokens/${uid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'user_push_tokens', uid, 'devices', deviceId));
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.DELETE, devicePath);
    } catch {
      // Non-fatal cleanup
    }
  }
}

export async function syncPushPreferences(params: {
  notifSettings: AppSettings['notifications'];
  readReceipts: boolean;
  mutedChatIds: string[];
}): Promise<void> {
  if (!auth.currentUser) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  await apiFetch('/api/push/preferences', {
    method: 'POST',
    withAuth: true,
    silent: true,
    body: JSON.stringify({
      allNotificationsEnabled: params.notifSettings.allNotificationsEnabled !== false,
      messageNotifications: params.notifSettings.messageNotifications !== false,
      groupNotifications: params.notifSettings.groupNotifications !== false,
      showMessagePreview: params.notifSettings.showMessagePreview !== false,
      vibrate: params.notifSettings.vibrate,
      messageTone: params.notifSettings.messageTone,
      highPriorityNotifications: params.notifSettings.highPriorityNotifications,
      dndEnabled: Boolean(params.notifSettings.dndEnabled),
      dndStartHour: params.notifSettings.dndStartHour ?? 22,
      dndEndHour: params.notifSettings.dndEndHour ?? 7,
      mutedChatIds: params.mutedChatIds,
      readReceipts: params.readReceipts,
    }),
  }).catch(() => {});
}

export async function dispatchPushForMessage(params: {
  chatId: string;
  isGroup: boolean;
  messageId: string;
  messageType: string;
  previewText: string;
  senderName: string;
  senderAvatarUrl?: string;
  chatName?: string;
  timestampMs?: number;
}): Promise<void> {
  const headers = await getCurrentAuthHeaders(false);
  if (!headers) return;
  const uid = auth.currentUser?.uid || '';
  const deviceId = uid ? getOrCreateDeviceId(uid) : undefined;
  const rawAvatar = String(params.senderAvatarUrl || '').trim();
  const safeAvatarUrl =
    /^https:\/\//i.test(rawAvatar) && rawAvatar.length <= 750 ? rawAvatar : undefined;

  const payloadJson = JSON.stringify({
    chatId: params.chatId,
    isGroup: params.isGroup,
    messageId: params.messageId,
    messageType: params.messageType,
    previewText: params.previewText,
    senderName: params.senderName,
    senderAvatarUrl: safeAvatarUrl,
    chatName: params.chatName,
    timestampMs: params.timestampMs || Date.now(),
    senderDeviceId: deviceId,
  });

  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    await apiFetch('/api/push/notify-message', {
      method: 'POST',
      withAuth: true,
      silent: true,
      keepalive: true,
      body: payloadJson,
    });
  } catch {
    // Non-blocking background push trigger
  }
}

export async function broadcastClearChatNotification(chatId: string): Promise<void> {
  if (!chatId) return;
  await closeLocalChatNotifications(chatId);
  if (!auth.currentUser) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const uid = auth.currentUser?.uid || '';
  const excludeDeviceId = uid ? getOrCreateDeviceId(uid) : undefined;
  await apiFetch('/api/push/clear-chat', {
    method: 'POST',
    withAuth: true,
    silent: true,
    keepalive: true,
    body: JSON.stringify({ chatId, excludeDeviceId }),
  }).catch(() => {});
}

export async function sendTestPushNotification(): Promise<{
  attempted: number;
  delivered: number;
}> {
  const res = await apiFetch('/api/push/test', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({}),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    attempted?: number;
    delivered?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(json.error || 'Failed to dispatch test push notification.');
  }
  if (!json.attempted || json.attempted === 0) {
    throw new Error('No active push subscription found on this device. Enable push first.');
  }
  if (!json.delivered || json.delivered === 0) {
    throw new Error('Push endpoint could not be reached or expired. Re-enable push on this device.');
  }
  return { attempted: json.attempted, delivered: json.delivered };
}

async function savePushTokenState(
  uid: string,
  token: string,
  browserNotifications: boolean
): Promise<void> {
  const path = `user_push_tokens/${uid}`;
  try {
    await setDoc(doc(db, 'user_push_tokens', uid), {
      uid,
      token: token.slice(0, 512),
      browserNotifications: Boolean(browserNotifications),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, path);
    } catch (wrappedErr) {
      console.warn('Could not persist push token state:', wrappedErr);
    }
  }
}

export function triggerIncomingMessageNotification(params: {
  senderName: string;
  chatName: string;
  body: string;
  chatId: string;
  messageId?: string;
  isGroup?: boolean;
  senderUid?: string;
  senderAvatarUrl?: string;
  isMuted?: boolean;
  highPriorityEnabled?: boolean;
  showPreview?: boolean;
  skipSlotClaim?: boolean;
}): void {
  const {
    senderName,
    chatName,
    body,
    chatId,
    messageId = `msg_${chatId}_${params.senderUid || senderName}_${body.slice(0, 32).replace(/[^a-zA-Z0-9]/g, '')}`,
    isGroup = false,
    senderUid = '',
    senderAvatarUrl = '',
    isMuted,
    showPreview = true,
    skipSlotClaim = false,
  } = params;
  if (isMuted) return;
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const displaySender = senderName || 'Friend';
  const displayPreview = showPreview ? body.slice(0, 140) : 'New message received';
  const fingerprint = normalizeMessageFingerprint(chatId, senderUid || displaySender, body, isGroup);

  if (!skipSlotClaim) {
    if (
      !claimIncomingMessageNotificationSlot({
        chatId,
        messageId,
        senderUid,
        senderName: displaySender,
        body,
        isGroup,
        hasRealMessageId: Boolean(params.messageId),
        markSw: false,
      })
    ) {
      return;
    }
  }

  const caps = getNotificationCapabilities();
  const displayHeader = isGroup && chatName !== displaySender ? `${displaySender} · ${chatName}` : displaySender;
  const tag = `cwf_chat_${chatId}`;
  const notifIcon = resolveNotificationAvatarIcon(senderAvatarUrl, true);

  const tryShowViaSw = async (): Promise<boolean> => {
    // Final cross-context check against Service Worker IDB BEFORE marking it
    if (!skipSlotClaim) {
      const swAlready = await hasSwAlreadyNotified(messageId, fingerprint);
      if (swAlready) return true;
      void postToServiceWorker({
        type: 'CWF_MARK_MESSAGE_NOTIFIED',
        messageId,
        fingerprint,
      });
    }
    if (!('serviceWorker' in navigator)) return false;
    try {
      const reg =
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE)) ||
        (await getSwRegistrationWithTimeout(2500));
      if (!reg || !reg.showNotification) return false;

      const existing = reg.getNotifications ? await reg.getNotifications({ tag }) : [];
      const existingData = existing.length > 0 ? (existing[existing.length - 1].data as Record<string, unknown> | undefined) : undefined;
      const prevIds = Array.isArray(existingData?.messageIds) ? (existingData.messageIds as string[]).slice(-24) : [];
      if (prevIds.includes(messageId)) return true;

      const count = (Number(existingData?.count) || 0) + 1;
      const prevPreviews = Array.isArray(existingData?.previews) ? (existingData.previews as string[]).slice(-3) : [];
      const nextPreviews = [...prevPreviews, isGroup ? `${displaySender}: ${displayPreview}` : displayPreview];

      const brand = getNotificationBranding();
      const options: NotificationOptions & {
        actions?: Array<{ action: string; title: string; type?: string; placeholder?: string }>;
        renotify?: boolean;
        timestamp?: number;
      } = {
        body:
          count > 1 && showPreview
            ? `${chatName || displaySender}\n${nextPreviews.slice(-3).join('\n')}`
            : `${displayHeader}\n${displayPreview}`,
        icon: notifIcon,
        badge: brand.badgeLogo,
        tag,
        renotify: true,
        timestamp: Date.now(),
        data: {
          chatId,
          isGroup,
          messageId,
          messageIds: [...prevIds, messageId],
          senderUid,
          senderName: displaySender,
          chatName,
          senderAvatarUrl: notifIcon,
          previews: nextPreviews,
          count,
          url: `/?chatId=${encodeURIComponent(chatId)}`,
        },
        actions: caps.supportsInlineReply
          ? [
              {
                action: 'reply',
                type: 'text',
                title: 'Reply',
                placeholder: `Reply to ${displaySender}...`.slice(0, 60),
              },
              { action: 'mark_read', title: 'Mark as Read' },
            ]
          : [
              { action: 'reply', title: 'Reply' },
              { action: 'mark_read', title: 'Mark as Read' },
            ],
      };

      await reg.showNotification(
        count > 1 ? `${brand.appName} · ${count} new messages` : brand.appName,
        options
      );
      return true;
    } catch {
      return false;
    }
  };

  void tryShowViaSw().then((shown) => {
    if (shown) return;
    const brand = getNotificationBranding();
    try {
      new Notification(brand.appName, {
        body: `${displayHeader}\n${displayPreview}`,
        icon: notifIcon,
        badge: brand.badgeLogo,
        tag,
      });
    } catch {
      // Ignore restricted Notification constructor errors in embedded iframes
    }
  });
}
