import crypto from 'node:crypto';
import fs from 'node:fs';
import * as webpushMod from 'web-push';
import type webpushTypes from 'web-push';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

const webpush = ((webpushMod as unknown as { default?: typeof webpushTypes }).default ||
  webpushMod) as typeof webpushTypes;

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

const VAPID_FILE = getServerDataFilePath('.push-vapid-keys.json', __dirname);
const SUBSCRIPTIONS_FILE = getServerDataFilePath('.push-subscriptions.json', __dirname);
const PREFERENCES_FILE = getServerDataFilePath('.push-preferences.json', __dirname);
const UPDATE_HISTORY_FILE = getServerDataFilePath('.push-update-history.json', __dirname);

const DEFAULT_APP_NAME = 'NEXUS CHAT PRO';
const DEFAULT_ICON = '/pwa-192x192.png';
const DEFAULT_BADGE = '/pwa-192x192.png';
const MAX_DEVICES_PER_USER = 20;

interface LivePushBranding {
  appName: string;
  badgeLogo: string;
}

let cachedPushBranding: { value: LivePushBranding; expiresAtMs: number } | null = null;
const PUSH_BRANDING_TTL_MS = 15_000;

export function invalidatePushBrandingCache(): void {
  cachedPushBranding = null;
}

async function fetchLivePushBranding(): Promise<LivePushBranding> {
  const now = Date.now();
  if (cachedPushBranding && now < cachedPushBranding.expiresAtMs) {
    return cachedPushBranding.value;
  }
  try {
    const base = getFirestoreDocumentsBaseUrl();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(`${base}/app_config/branding`, { signal: controller.signal });
      if (res.ok) {
        const docJson = (await res.json()) as FsDocument;
        const plain = docToPlainObject(docJson);
        const appName =
          String(plain?.appName || '').trim().slice(0, 60) || DEFAULT_APP_NAME;
        const logoUrl = String(plain?.androidIconUrl || plain?.logoUrl || '').trim();
        const updatedAtMs = Number(plain?.updatedAtMs || 0) || 1;
        const badgeLogo =
          logoUrl && logoUrl !== '/cwf-logo.svg'
            ? `/api/app-icon/192.png?v=${updatedAtMs}`
            : DEFAULT_BADGE;
        const live = { appName, badgeLogo };
        cachedPushBranding = { value: live, expiresAtMs: now + PUSH_BRANDING_TTL_MS };
        return live;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Non-fatal fallback
  }
  return cachedPushBranding?.value || { appName: DEFAULT_APP_NAME, badgeLogo: DEFAULT_BADGE };
}

export interface PushSubscriptionJSON {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface StoredPushSubscription {
  uid: string;
  deviceId: string;
  deviceName: string;
  platform: string;
  userAgent: string;
  supportsInlineReply: boolean;
  appId?: string;
  subscribedTopics?: string[];
  subscription: PushSubscriptionJSON;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface StoredUserPushPreferences {
  uid: string;
  allNotificationsEnabled: boolean;
  messageNotifications: boolean;
  groupNotifications: boolean;
  showMessagePreview: boolean;
  vibrate: 'Default' | 'Short' | 'Long' | 'Off';
  messageTone: string;
  highPriorityNotifications: boolean;
  dndEnabled: boolean;
  dndStartHour: number;
  dndEndHour: number;
  mutedChatIds: string[];
  readReceipts: boolean;
  updatedAtMs: number;
}

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

function getFirebaseConfig(): FirebaseAppletConfig {
  return readFirebaseAppletConfig(__dirname);
}

function getFirestoreDocumentsBaseUrl(): string {
  const cfg = getFirebaseConfig();
  if (!cfg.projectId) {
    throw new Error('Firebase project configuration is missing on server.');
  }
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;
}

function getFirestoreDatabaseRootPath(): string {
  const cfg = getFirebaseConfig();
  return `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents`;
}

// ============================================================
// VAPID KEYS (Strictly Server-Side Private Key)
// ============================================================
interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
  subject: string;
}

let cachedVapid: VapidKeyPair | null = null;

function ensureVapidConfigured(): VapidKeyPair {
  if (cachedVapid) return cachedVapid;

  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const envSub = (process.env.VAPID_SUBJECT || '').trim() || 'mailto:notifications@nexuschatx.app';

  if (envPub && envPriv) {
    cachedVapid = { publicKey: envPub, privateKey: envPriv, subject: envSub };
  } else {
    try {
      if (fs.existsSync(VAPID_FILE)) {
        const raw = fs.readFileSync(VAPID_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<VapidKeyPair>;
        if (parsed.publicKey && parsed.privateKey) {
          cachedVapid = {
            publicKey: parsed.publicKey,
            privateKey: parsed.privateKey,
            subject: parsed.subject || envSub,
          };
        }
      }
    } catch {
      // Regenerate below if unreadable
    }
  }

  if (!cachedVapid) {
    const generated = webpush.generateVAPIDKeys();
    cachedVapid = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: envSub,
    };
    try {
      fs.writeFileSync(VAPID_FILE, JSON.stringify(cachedVapid, null, 2), { mode: 0o600 });
    } catch {
      // Non-fatal in read-only filesystems
    }
  }

  webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
  return cachedVapid;
}

export function getPublicVapidKey(): string {
  return ensureVapidConfigured().publicKey;
}

// ============================================================
// PERSISTED SUBSCRIPTION & PREFERENCE STORES
// ============================================================
const subscriptionMap = new Map<string, StoredPushSubscription[]>();
const preferenceMap = new Map<string, StoredUserPushPreferences>();
const recentQuickReplies = new Map<string, { messageId: string; createdAtMs: number }>();

let storesLoaded = false;

function loadStoresFromDisk(): void {
  if (storesLoaded) return;
  storesLoaded = true;

  try {
    if (fs.existsSync(SUBSCRIPTIONS_FILE)) {
      const raw = fs.readFileSync(SUBSCRIPTIONS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredPushSubscription[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || !item.uid || !item.deviceId || !item.subscription?.endpoint) continue;
          const list = subscriptionMap.get(item.uid) || [];
          list.push(item);
          subscriptionMap.set(item.uid, list);
        }
      }
    }
  } catch {
    // Ignore malformed disk cache
  }

  try {
    if (fs.existsSync(PREFERENCES_FILE)) {
      const raw = fs.readFileSync(PREFERENCES_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredUserPushPreferences[];
      if (Array.isArray(parsed)) {
        for (const pref of parsed) {
          if (pref && pref.uid) {
            preferenceMap.set(pref.uid, pref);
          }
        }
      }
    }
  } catch {
    // Ignore malformed disk cache
  }

  try {
    if (fs.existsSync(UPDATE_HISTORY_FILE)) {
      const raw = fs.readFileSync(UPDATE_HISTORY_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredUpdatePushRecord[];
      if (Array.isArray(parsed)) {
        for (const rec of parsed) {
          if (rec && rec.releaseId) {
            updateHistoryMap.set(rec.releaseId, {
              ...rec,
              notifiedDeviceKeys: Array.isArray(rec.notifiedDeviceKeys) ? rec.notifiedDeviceKeys : [],
            });
          }
        }
      }
    }
  } catch {
    // Ignore malformed disk cache
  }
}

interface StoredUpdatePushRecord {
  releaseId: string;
  version: string;
  title: string;
  notifiedDeviceKeys: string[];
  targetedUsers: number;
  targetedDevices: number;
  deliveredDevices: number;
  failedDevices: number;
  skippedDuplicates: number;
  sentAtMs: number;
}

const updateHistoryMap = new Map<string, StoredUpdatePushRecord>();

function saveUpdateHistoryToDisk(): void {
  try {
    const all = Array.from(updateHistoryMap.values()).slice(-100);
    fs.writeFileSync(UPDATE_HISTORY_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal in restricted environments
  }
}

function saveSubscriptionsToDisk(): void {
  try {
    const all: StoredPushSubscription[] = [];
    for (const list of subscriptionMap.values()) {
      all.push(...list);
    }
    fs.writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal in restricted environments
  }
}

function savePreferencesToDisk(): void {
  try {
    const all = Array.from(preferenceMap.values());
    fs.writeFileSync(PREFERENCES_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal in restricted environments
  }
}

function isValidPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && u.hostname.length >= 4;
  } catch {
    return false;
  }
}

export function upsertUserPushSubscription(params: {
  uid: string;
  deviceId: string;
  deviceName?: string;
  platform?: string;
  userAgent?: string;
  supportsInlineReply?: boolean;
  appId?: string;
  subscribedTopics?: string[];
  subscription: PushSubscriptionJSON;
}): StoredPushSubscription {
  loadStoresFromDisk();
  const cleanUid = params.uid.trim();
  const cleanDeviceId = params.deviceId.trim().slice(0, 128);
  if (!cleanUid || !cleanDeviceId || !/^[a-zA-Z0-9_\-]+$/.test(cleanDeviceId)) {
    throw new Error('Invalid device identifier for push registration.');
  }

  const endpoint = String(params.subscription?.endpoint || '').trim();
  const p256dh = String(params.subscription?.keys?.p256dh || '').trim();
  const auth = String(params.subscription?.keys?.auth || '').trim();

  if (!isValidPushEndpoint(endpoint) || p256dh.length < 16 || auth.length < 8) {
    throw new Error('Invalid Web Push subscription keys or endpoint.');
  }

  const nowMs = Date.now();

  // Remove any stale records across users that still hold the exact same browser push endpoint
  for (const [otherUid, list] of subscriptionMap.entries()) {
    if (otherUid === cleanUid) continue;
    const filtered = list.filter((s) => s.subscription.endpoint !== endpoint);
    if (filtered.length !== list.length) {
      if (filtered.length > 0) subscriptionMap.set(otherUid, filtered);
      else subscriptionMap.delete(otherUid);
    }
  }

  const existingList = subscriptionMap.get(cleanUid) || [];
  const prevMatch = existingList.find((s) => s.deviceId === cleanDeviceId);

  // Deduplicate same deviceId OR same endpoint for this user so a browser never receives duplicates
  const deduped = existingList.filter(
    (s) => s.deviceId !== cleanDeviceId && s.subscription.endpoint !== endpoint
  );

  const cleanAppId = String(params.appId || prevMatch?.appId || 'cwf_web_pwa').trim().slice(0, 64) || 'cwf_web_pwa';
  const rawTopics = Array.isArray(params.subscribedTopics)
    ? params.subscribedTopics.map((t) => String(t).trim().slice(0, 100)).filter(Boolean)
    : prevMatch?.subscribedTopics || [`app_updates_${cleanAppId}`];

  const record: StoredPushSubscription = {
    uid: cleanUid,
    deviceId: cleanDeviceId,
    deviceName: String(params.deviceName || 'Web Device').trim().slice(0, 80) || 'Web Device',
    platform: String(params.platform || 'Web').trim().slice(0, 40) || 'Web',
    userAgent: String(params.userAgent || '').trim().slice(0, 256),
    supportsInlineReply: Boolean(params.supportsInlineReply),
    appId: cleanAppId,
    subscribedTopics: Array.from(new Set([`app_updates_${cleanAppId}`, ...rawTopics])).slice(0, 25),
    subscription: {
      endpoint,
      expirationTime: params.subscription.expirationTime ?? null,
      keys: { p256dh, auth },
    },
    createdAtMs: prevMatch?.createdAtMs || nowMs,
    updatedAtMs: nowMs,
  };

  deduped.unshift(record);
  if (deduped.length > MAX_DEVICES_PER_USER) {
    deduped.length = MAX_DEVICES_PER_USER;
  }

  subscriptionMap.set(cleanUid, deduped);
  saveSubscriptionsToDisk();
  return record;
}

export function removeUserPushSubscription(params: {
  uid: string;
  deviceId?: string;
  endpoint?: string;
}): number {
  loadStoresFromDisk();
  const list = subscriptionMap.get(params.uid) || [];
  if (list.length === 0) return 0;

  let next: StoredPushSubscription[];
  if (!params.deviceId && !params.endpoint) {
    next = [];
  } else {
    next = list.filter((item) => {
      if (params.deviceId && item.deviceId === params.deviceId) return false;
      if (params.endpoint && item.subscription.endpoint === params.endpoint) return false;
      return true;
    });
  }

  const removedCount = list.length - next.length;
  if (next.length > 0) subscriptionMap.set(params.uid, next);
  else subscriptionMap.delete(params.uid);

  if (removedCount > 0) {
    saveSubscriptionsToDisk();
  }
  return removedCount;
}

const hydratedPushUsersAt = new Map<string, number>();

async function persistPushDeviceToFirestore(
  record: StoredPushSubscription,
  idToken: string
): Promise<void> {
  if (!idToken) return;
  try {
    const root = getFirestoreDatabaseRootPath();
    await firestoreCommitWrites(
      [
        {
          update: {
            name: `${root}/user_push_tokens/${record.uid}/devices/${record.deviceId}`,
            fields: {
              uid: toFsValue(record.uid),
              deviceId: toFsValue(record.deviceId),
              deviceName: toFsValue(record.deviceName),
              platform: toFsValue(record.platform),
              supportsInlineReply: toFsValue(record.supportsInlineReply),
              enabled: toFsValue(true),
              webPushEndpoint: toFsValue(record.subscription.endpoint),
              webPushP256dh: toFsValue(record.subscription.keys.p256dh),
              webPushAuth: toFsValue(record.subscription.keys.auth),
              appId: toFsValue(record.appId || 'cwf_web_pwa'),
              subscribedTopics: toFsValue(record.subscribedTopics || []),
              updatedAtMs: toFsValue(record.updatedAtMs),
            },
          },
          updateMask: {
            fieldPaths: [
              'uid',
              'deviceId',
              'deviceName',
              'platform',
              'supportsInlineReply',
              'enabled',
              'webPushEndpoint',
              'webPushP256dh',
              'webPushAuth',
              'appId',
              'subscribedTopics',
              'updatedAtMs',
            ],
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
      idToken
    );
  } catch {
    // Non-fatal if rules/network reject
  }
}

export async function hydrateUserPushStateFromFirestore(
  uid: string,
  idToken: string,
  force = false
): Promise<void> {
  loadStoresFromDisk();
  if (!uid || !idToken) return;
  const lastAt = hydratedPushUsersAt.get(uid) || 0;
  if (!force && Date.now() - lastAt < 30_000) return;
  hydratedPushUsersAt.set(uid, Date.now());

  try {
    const base = getFirestoreDocumentsBaseUrl();
    const [devicesRes, settingsDoc] = await Promise.all([
      fetch(`${base}/user_push_tokens/${encodeURIComponent(uid)}/devices?pageSize=25`, {
        headers: { Authorization: `Bearer ${idToken}` },
      }).catch(() => null),
      firestoreGetDoc(`user_settings/${uid}`, idToken).catch(() => null),
    ]);

    if (devicesRes && devicesRes.ok) {
      const json = (await devicesRes.json()) as { documents?: FsDocument[] };
      const docs = Array.isArray(json.documents) ? json.documents : [];
      const hydratedList: StoredPushSubscription[] = [];
      for (const d of docs) {
        const plain = docToPlainObject(d);
        if (!plain) continue;
        const endpoint = String(plain.webPushEndpoint || '').trim();
        const p256dh = String(plain.webPushP256dh || '').trim();
        const authKey = String(plain.webPushAuth || '').trim();
        const deviceId = String(plain.deviceId || '').trim();
        if (!deviceId || !isValidPushEndpoint(endpoint) || p256dh.length < 16 || authKey.length < 8) {
          continue;
        }
        if (plain.enabled === false) continue;
        hydratedList.push({
          uid,
          deviceId,
          deviceName: String(plain.deviceName || 'Web Device').slice(0, 80),
          platform: String(plain.platform || 'Web').slice(0, 40),
          userAgent: '',
          supportsInlineReply: Boolean(plain.supportsInlineReply),
          appId: String(plain.appId || 'cwf_web_pwa').slice(0, 64),
          subscribedTopics: Array.isArray(plain.subscribedTopics)
            ? plain.subscribedTopics.map(String).slice(0, 25)
            : undefined,
          subscription: {
            endpoint,
            expirationTime: null,
            keys: { p256dh, auth: authKey },
          },
          createdAtMs: Number(plain.updatedAtMs) || Date.now(),
          updatedAtMs: Number(plain.updatedAtMs) || Date.now(),
        });
      }
      if (hydratedList.length > 0) {
        const existing = subscriptionMap.get(uid) || [];
        const byDevice = new Map<string, StoredPushSubscription>();
        for (const item of existing) byDevice.set(item.deviceId, item);
        for (const item of hydratedList) {
          const cur = byDevice.get(item.deviceId);
          if (!cur || item.updatedAtMs >= cur.updatedAtMs) {
            byDevice.set(item.deviceId, item);
          }
        }
        subscriptionMap.set(uid, Array.from(byDevice.values()).slice(0, MAX_DEVICES_PER_USER));
        saveSubscriptionsToDisk();
      }
    }

    if (settingsDoc && typeof settingsDoc.notifications === 'object' && settingsDoc.notifications) {
      const n = settingsDoc.notifications as Record<string, unknown>;
      const priv =
        typeof settingsDoc.privacy === 'object' && settingsDoc.privacy
          ? (settingsDoc.privacy as Record<string, unknown>)
          : {};
      const prev = preferenceMap.get(uid);
      const merged: StoredUserPushPreferences = {
        uid,
        allNotificationsEnabled:
          typeof n.allNotificationsEnabled === 'boolean'
            ? n.allNotificationsEnabled
            : prev?.allNotificationsEnabled ?? true,
        messageNotifications:
          typeof n.messageNotifications === 'boolean'
            ? n.messageNotifications
            : prev?.messageNotifications ?? true,
        groupNotifications:
          typeof n.groupNotifications === 'boolean'
            ? n.groupNotifications
            : prev?.groupNotifications ?? true,
        showMessagePreview:
          typeof n.showMessagePreview === 'boolean'
            ? n.showMessagePreview
            : prev?.showMessagePreview ?? true,
        vibrate:
          typeof n.vibrate === 'string' && ['Default', 'Short', 'Long', 'Off'].includes(n.vibrate)
            ? (n.vibrate as StoredUserPushPreferences['vibrate'])
            : prev?.vibrate || 'Default',
        messageTone: String(n.messageTone ?? prev?.messageTone ?? 'Chime (Default)').slice(0, 60),
        highPriorityNotifications:
          typeof n.highPriorityNotifications === 'boolean'
            ? n.highPriorityNotifications
            : prev?.highPriorityNotifications ?? true,
        dndEnabled:
          typeof n.dndEnabled === 'boolean' ? n.dndEnabled : prev?.dndEnabled ?? false,
        dndStartHour:
          typeof n.dndStartHour === 'number' ? Math.floor(n.dndStartHour) : prev?.dndStartHour ?? 22,
        dndEndHour:
          typeof n.dndEndHour === 'number' ? Math.floor(n.dndEndHour) : prev?.dndEndHour ?? 7,
        mutedChatIds: prev?.mutedChatIds || [],
        readReceipts:
          typeof priv.readReceipts === 'boolean'
            ? priv.readReceipts
            : prev?.readReceipts ?? true,
        updatedAtMs: Date.now(),
      };
      preferenceMap.set(uid, merged);
      savePreferencesToDisk();
    }
  } catch {
    // Graceful warm-cache fallback
  }
}

export async function upsertUserPushSubscriptionAsync(
  params: Parameters<typeof upsertUserPushSubscription>[0] & { idToken?: string }
): Promise<StoredPushSubscription> {
  const saved = upsertUserPushSubscription(params);
  if (params.idToken) {
    await persistPushDeviceToFirestore(saved, params.idToken);
  }
  return saved;
}

export async function listSanitizedUserPushDevicesAsync(
  uid: string,
  idToken?: string
): Promise<ReturnType<typeof listSanitizedUserPushDevices>> {
  if (idToken) {
    await hydrateUserPushStateFromFirestore(uid, idToken);
  }
  return listSanitizedUserPushDevices(uid);
}

export function listSanitizedUserPushDevices(uid: string): Array<{
  deviceId: string;
  deviceName: string;
  platform: string;
  supportsInlineReply: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}> {
  loadStoresFromDisk();
  const list = subscriptionMap.get(uid) || [];
  return list.map((d) => ({
    deviceId: d.deviceId,
    deviceName: d.deviceName,
    platform: d.platform,
    supportsInlineReply: d.supportsInlineReply,
    createdAtMs: d.createdAtMs,
    updatedAtMs: d.updatedAtMs,
  }));
}

export function saveUserPushPreferences(
  uid: string,
  raw: Partial<Omit<StoredUserPushPreferences, 'uid' | 'updatedAtMs'>>
): StoredUserPushPreferences {
  loadStoresFromDisk();
  const prev = preferenceMap.get(uid);
  const next: StoredUserPushPreferences = {
    uid,
    allNotificationsEnabled: raw.allNotificationsEnabled ?? prev?.allNotificationsEnabled ?? true,
    messageNotifications: raw.messageNotifications ?? prev?.messageNotifications ?? true,
    groupNotifications: raw.groupNotifications ?? prev?.groupNotifications ?? true,
    showMessagePreview: raw.showMessagePreview ?? prev?.showMessagePreview ?? true,
    vibrate:
      raw.vibrate && ['Default', 'Short', 'Long', 'Off'].includes(raw.vibrate)
        ? raw.vibrate
        : prev?.vibrate || 'Default',
    messageTone: String(raw.messageTone ?? prev?.messageTone ?? 'Chime (Default)').slice(0, 60),
    highPriorityNotifications:
      raw.highPriorityNotifications ?? prev?.highPriorityNotifications ?? true,
    dndEnabled: raw.dndEnabled ?? prev?.dndEnabled ?? false,
    dndStartHour:
      typeof raw.dndStartHour === 'number' && raw.dndStartHour >= 0 && raw.dndStartHour <= 23
        ? Math.floor(raw.dndStartHour)
        : prev?.dndStartHour ?? 22,
    dndEndHour:
      typeof raw.dndEndHour === 'number' && raw.dndEndHour >= 0 && raw.dndEndHour <= 23
        ? Math.floor(raw.dndEndHour)
        : prev?.dndEndHour ?? 7,
    mutedChatIds: Array.isArray(raw.mutedChatIds)
      ? Array.from(new Set(raw.mutedChatIds.map((id) => String(id).trim()).filter(Boolean))).slice(
          0,
          500
        )
      : prev?.mutedChatIds || [],
    readReceipts: raw.readReceipts ?? prev?.readReceipts ?? true,
    updatedAtMs: Date.now(),
  };
  preferenceMap.set(uid, next);
  savePreferencesToDisk();
  return next;
}

export async function saveUserPushPreferencesAsync(
  uid: string,
  raw: Partial<Omit<StoredUserPushPreferences, 'uid' | 'updatedAtMs'>>,
  idToken?: string
): Promise<StoredUserPushPreferences> {
  if (idToken) {
    await hydrateUserPushStateFromFirestore(uid, idToken);
  }
  return saveUserPushPreferences(uid, raw);
}

function getUserPushPreferences(uid: string): StoredUserPushPreferences {
  loadStoresFromDisk();
  return (
    preferenceMap.get(uid) || {
      uid,
      allNotificationsEnabled: true,
      messageNotifications: true,
      groupNotifications: true,
      showMessagePreview: true,
      vibrate: 'Default',
      messageTone: 'Chime (Default)',
      highPriorityNotifications: true,
      dndEnabled: false,
      dndStartHour: 22,
      dndEndHour: 7,
      mutedChatIds: [],
      readReceipts: true,
      updatedAtMs: 0,
    }
  );
}

function isUserWithinDndWindow(pref: StoredUserPushPreferences): boolean {
  if (!pref.dndEnabled) return false;
  const start = pref.dndStartHour;
  const end = pref.dndEndHour;
  if (start === end) return false;
  const hr = new Date().getHours();
  if (start < end) return hr >= start && hr < end;
  return hr >= start || hr < end;
}

function getVibratePattern(pref: StoredUserPushPreferences): number[] | undefined {
  if (pref.vibrate === 'Off') return undefined;
  if (pref.vibrate === 'Short') return [90];
  if (pref.vibrate === 'Long') return [160, 80, 160];
  return [110, 60, 110];
}

// ============================================================
// FIRESTORE REST API HELPERS (Verified with User's ID Token)
// ============================================================
type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

interface FsDocument {
  name?: string;
  fields?: Record<string, FsValue>;
}

function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFsValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFsValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFsValue(val: FsValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((v) => fromFsValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFsValue(v);
    }
    return out;
  }
  return undefined;
}

function docToPlainObject(docObj: FsDocument | null): Record<string, unknown> | null {
  if (!docObj || !docObj.fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(docObj.fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

async function firestoreGetDoc(
  docRelativePath: string,
  idToken: string
): Promise<Record<string, unknown> | null> {
  const base = getFirestoreDocumentsBaseUrl();
  const cleanPath = docRelativePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const res = await fetch(`${base}/${cleanPath}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    if (res.status === 403 || res.status === 401) {
      throw new Error('Permission denied accessing chat conversation.');
    }
    let readable = '';
    try {
      const parsed = JSON.parse(txt) as { error?: { message?: string } };
      readable = parsed?.error?.message?.trim() || '';
    } catch {
      // Ignore parse error
    }
    throw new Error(`Firestore read failed (${res.status}): ${readable || 'Unable to read document.'}`);
  }
  const docJson = (await res.json()) as FsDocument;
  return docToPlainObject(docJson);
}

interface FsWrite {
  update?: {
    name: string;
    fields: Record<string, FsValue>;
  };
  updateMask?: { fieldPaths: string[] };
  updateTransforms?: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }>;
  currentDocument?: { exists: boolean };
}

async function firestoreCommitWrites(writes: FsWrite[], idToken: string): Promise<void> {
  const base = getFirestoreDocumentsBaseUrl();
  const commitUrl = `${base}:commit`;
  const res = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    if (res.status === 409 || txt.includes('ALREADY_EXISTS')) {
      const err = new Error('ALREADY_EXISTS');
      (err as Error & { code?: string }).code = 'ALREADY_EXISTS';
      throw err;
    }
    if (res.status === 403 || res.status === 401) {
      throw new Error('Unable to complete action due to chat permissions or block status.');
    }
    let readable = '';
    try {
      const parsed = JSON.parse(txt) as { error?: { message?: string } };
      readable = parsed?.error?.message?.trim() || '';
    } catch {
      // Ignore parse error
    }
    throw new Error(`Firestore write failed (${res.status}): ${readable || 'Unable to commit write.'}`);
  }
}

async function areUsersBlocked(uidA: string, uidB: string, idToken: string): Promise<boolean> {
  const pairs = [
    `blockedUsers/blk_${uidA}_${uidB}`,
    `blockedUsers/blk_${uidB}_${uidA}`,
    `user_blocks/blk_${uidA}_${uidB}`,
    `user_blocks/blk_${uidB}_${uidA}`,
  ];
  const results = await Promise.all(
    pairs.map((p) => firestoreGetDoc(p, idToken).catch(() => null))
  );
  return results.some((docObj) => Boolean(docObj));
}

async function getOptionalFcmAccessToken(): Promise<string> {
  try {
    const { readServiceAccountCredentials } = await import('./serverDataDir.ts');
    const creds = readServiceAccountCredentials();
    if (!creds) return '';
    const now = Math.floor(Date.now() / 1000);
    const b64u = (obj: Record<string, unknown>) =>
      Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    const unsigned = `${b64u({ alg: 'RS256', typ: 'JWT' })}.${b64u({
      iss: creds.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const assertion = `${unsigned}.${signer.sign(creds.privateKey, 'base64url')}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type-jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`,
        signal: controller.signal,
      });
      if (!res.ok) return '';
      const json = (await res.json()) as { access_token?: string };
      return String(json.access_token || '');
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return '';
  }
}

async function sendFcmV1PushToTokens(params: {
  fcmTokens: string[];
  title: string;
  body: string;
  icon: string;
  data: Record<string, string>;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  channelId?: string;
}): Promise<{ delivered: number; failed: number; expiredTokens: string[] }> {
  if (!params.fcmTokens.length) return { delivered: 0, failed: 0, expiredTokens: [] };
  const cfg = getFirebaseConfig();
  if (!cfg.projectId) return { delivered: 0, failed: 0, expiredTokens: [] };
  const accessToken = await getOptionalFcmAccessToken();
  if (!accessToken) return { delivered: 0, failed: 0, expiredTokens: [] };

  let delivered = 0;
  let failed = 0;
  const expiredTokens: string[] = [];
  const targetChannelId = String(params.channelId || 'nexus_global_alerts').trim() || 'nexus_global_alerts';

  await Promise.all(
    params.fcmTokens.slice(0, 15).map(async (token) => {
      try {
        const res = await fetch(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/messages:send`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token,
                notification: {
                  title: params.title,
                  body: params.body,
                },
                android: {
                  priority: params.priority === 'low' ? 'normal' : 'high',
                  notification: {
                    channelId: targetChannelId,
                    sound: params.priority === 'low' ? undefined : 'default',
                  },
                },
                data: {
                  ...params.data,
                  channelId: targetChannelId,
                },
              },
            }),
          }
        );
        if (res.ok) {
          delivered += 1;
        } else {
          const errTxt = (await res.text().catch(() => '')).toUpperCase();
          if (
            res.status === 404 ||
            res.status === 410 ||
            errTxt.includes('UNREGISTERED') ||
            errTxt.includes('REGISTRATION_TOKEN_NOT_REGISTERED') ||
            errTxt.includes('INVALID_ARGUMENT')
          ) {
            expiredTokens.push(token);
          } else {
            failed += 1;
          }
        }
      } catch {
        failed += 1;
      }
    })
  );
  return { delivered, failed, expiredTokens };
}

// ============================================================
// WEB PUSH DISPATCH WITH AUTOMATIC EXPIRED CLEANUP (404 / 410)
// ============================================================
async function sendWebPushToUserDevices(params: {
  targetUid: string;
  payload: Record<string, unknown>;
  excludeDeviceId?: string;
  urgency?: 'low' | 'high' | 'normal';
}): Promise<{ attempted: number; delivered: number; failed: number; expiredRemoved: number }> {
  ensureVapidConfigured();
  loadStoresFromDisk();

  const subs = subscriptionMap.get(params.targetUid) || [];
  const targets = subs.filter(
    (s) => !params.excludeDeviceId || s.deviceId !== params.excludeDeviceId
  );

  if (targets.length === 0) {
    return { attempted: 0, delivered: 0, failed: 0, expiredRemoved: 0 };
  }

  const serializedPayload = JSON.stringify(params.payload);
  const urgencyHeader =
    params.urgency === 'normal' ? 'normal' : params.urgency === 'low' ? 'low' : 'high';
  let delivered = 0;
  let failed = 0;
  const expiredEndpoints: string[] = [];

  await Promise.all(
    targets.map(async (item) => {
      try {
        await webpush.sendNotification(item.subscription, serializedPayload, {
          TTL: 86400,
          urgency: urgencyHeader,
          headers: {
            Urgency: urgencyHeader,
          },
        });
        delivered += 1;
      } catch (err) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(item.subscription.endpoint);
        } else {
          failed += 1;
          console.warn(
            `Web Push delivery error (${statusCode || 'unknown'}) for uid=${params.targetUid}:`,
            err instanceof Error ? err.message : err
          );
        }
      }
    })
  );

  if (expiredEndpoints.length > 0) {
    for (const ep of expiredEndpoints) {
      removeUserPushSubscription({ uid: params.targetUid, endpoint: ep });
    }
  }

  return {
    attempted: targets.length,
    delivered,
    failed,
    expiredRemoved: expiredEndpoints.length,
  };
}

export async function sendGlobalEventPushToUser(params: {
  targetUid: string;
  idToken?: string;
  notifId: string;
  category: string;
  eventType: string;
  title: string;
  message: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  destination?: { kind?: string; targetId?: string; subTab?: string; label?: string };
  soundEnabled?: boolean;
  respectUserDnd?: boolean;
}): Promise<{ attempted: number; delivered: number; failed: number; expiredRemoved: number }> {
  loadStoresFromDisk();
  const saToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  const hydrateToken = saToken || params.idToken || '';
  if (hydrateToken) {
    await hydrateUserPushStateFromFirestore(params.targetUid, hydrateToken).catch(() => {});
  }

  const pref = getUserPushPreferences(params.targetUid);
  if (pref.allNotificationsEnabled === false && params.priority !== 'urgent') {
    return { attempted: 0, delivered: 0, failed: 0, expiredRemoved: 0 };
  }

  const inDnd = params.respectUserDnd !== false && isUserWithinDndWindow(pref);
  const silent = inDnd || params.soundEnabled === false || pref.messageTone === 'Silent';
  const vibratePattern = silent ? undefined : getVibratePattern(pref);
  const branding = await fetchLivePushBranding();

  const payload = {
    kind: 'nexus_event_notification',
    appName: branding.appName,
    icon: branding.badgeLogo || DEFAULT_ICON,
    badge: branding.badgeLogo || DEFAULT_BADGE,
    notifId: params.notifId,
    category: params.category,
    eventType: params.eventType,
    title: params.title.slice(0, 140),
    message: params.message.slice(0, 600),
    priority: params.priority,
    destination: params.destination || { kind: 'notifications_center' },
    silent,
    ...(vibratePattern ? { vibratePattern } : {}),
    timestampMs: Date.now(),
  };

  const urgency: 'low' | 'normal' | 'high' =
    params.priority === 'urgent' || params.priority === 'high'
      ? 'high'
      : params.priority === 'low'
        ? 'low'
        : 'normal';

  const webPushRes = await sendWebPushToUserDevices({
    targetUid: params.targetUid,
    payload,
    urgency,
  });

  // Also attempt direct FCM HTTP v1 delivery if SA credentials + device fcmTokens are available
  if (hydrateToken) {
    try {
      const base = getFirestoreDocumentsBaseUrl();
      const devRes = await fetch(
        `${base}/user_push_tokens/${encodeURIComponent(params.targetUid)}/devices?pageSize=20`,
        { headers: { Authorization: `Bearer ${hydrateToken}` } }
      ).catch(() => null);
      if (devRes && devRes.ok) {
        const devJson = (await devRes.json()) as { documents?: FsDocument[] };
        const fcmTokens = Array.isArray(devJson.documents)
          ? devJson.documents
              .map((d) => docToPlainObject(d))
              .filter((p) => p && p.enabled !== false && typeof p.fcmToken === 'string' && p.fcmToken.trim())
              .map((p) => String(p!.fcmToken).trim())
          : [];
        if (fcmTokens.length > 0) {
          const fcmRes = await sendFcmV1PushToTokens({
            fcmTokens,
            title: params.title.slice(0, 140),
            body: params.message.slice(0, 240),
            icon: branding.badgeLogo || DEFAULT_ICON,
            priority: params.priority,
            data: {
              kind: 'nexus_event_notification',
              notifId: params.notifId,
              category: params.category,
              eventType: params.eventType,
              destKind: String(params.destination?.kind || 'notifications_center'),
              destTargetId: String(params.destination?.targetId || ''),
            },
          });
          webPushRes.delivered += fcmRes.delivered;
          webPushRes.failed += fcmRes.failed;
          webPushRes.expiredRemoved += fcmRes.expiredTokens.length;
        }
      }
    } catch {
      // Non-fatal FCM fallback
    }
  }

  return webPushRes;
}

export async function dispatchAiFriendPushToUser(params: {
  targetUid: string;
  notificationId: string;
  title: string;
  body: string;
  style: string;
  silent?: boolean;
  fcmTokens?: string[];
  idToken?: string;
}): Promise<{
  attempted: number;
  delivered: number;
  failed: number;
  expiredRemoved: number;
  expiredFcmTokens: string[];
}> {
  loadStoresFromDisk();
  const saToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  const hydrateToken = saToken || params.idToken || '';
  if (hydrateToken) {
    await hydrateUserPushStateFromFirestore(params.targetUid, hydrateToken).catch(() => {});
  }

  const pref = getUserPushPreferences(params.targetUid);
  if (pref.allNotificationsEnabled === false) {
    return {
      attempted: 0,
      delivered: 0,
      failed: 0,
      expiredRemoved: 0,
      expiredFcmTokens: [],
    };
  }

  const inDnd = isUserWithinDndWindow(pref);
  const silent = Boolean(params.silent || inDnd || pref.messageTone === 'Silent');
  const vibratePattern = silent ? undefined : getVibratePattern(pref);
  const branding = await fetchLivePushBranding();
  const targetUrl = `/?dest=nexus_ai_friend&notifId=${encodeURIComponent(params.notificationId)}`;

  const payload = {
    kind: 'nexus_ai_friend',
    appName: branding.appName,
    icon: branding.badgeLogo || DEFAULT_ICON,
    badge: branding.badgeLogo || DEFAULT_BADGE,
    notifId: params.notificationId,
    category: 'ai_friend',
    channelId: 'nexus_ai_friend',
    style: params.style,
    title: params.title.slice(0, 100),
    message: params.body.slice(0, 320),
    body: params.body.slice(0, 320),
    destination: {
      kind: 'nexus_ai_friend',
      targetId: params.notificationId,
      label: 'Chat with NEXUS AI Friend',
    },
    url: targetUrl,
    silent,
    ...(vibratePattern ? { vibratePattern } : {}),
    timestampMs: Date.now(),
  };

  const webPushRes = await sendWebPushToUserDevices({
    targetUid: params.targetUid,
    payload,
    urgency: silent ? 'low' : 'normal',
  });

  const explicitTokens = Array.isArray(params.fcmTokens) ? params.fcmTokens : [];
  let collectedFcmTokens = [...explicitTokens];

  if (hydrateToken) {
    try {
      const base = getFirestoreDocumentsBaseUrl();
      const [rootDoc, devRes] = await Promise.all([
        firestoreGetDoc(`user_push_tokens/${params.targetUid}`, hydrateToken).catch(() => null),
        fetch(
          `${base}/user_push_tokens/${encodeURIComponent(params.targetUid)}/devices?pageSize=20`,
          { headers: { Authorization: `Bearer ${hydrateToken}` } }
        ).catch(() => null),
      ]);
      if (rootDoc && rootDoc.browserNotifications !== false && typeof rootDoc.token === 'string') {
        const tok = rootDoc.token.trim();
        if (tok && !/^https?:\/\//i.test(tok)) collectedFcmTokens.push(tok);
      }
      if (devRes && devRes.ok) {
        const devJson = (await devRes.json()) as { documents?: FsDocument[] };
        for (const d of devJson.documents || []) {
          const p = docToPlainObject(d);
          if (p && p.enabled !== false && typeof p.fcmToken === 'string') {
            const tok = p.fcmToken.trim();
            if (tok && !/^https?:\/\//i.test(tok)) collectedFcmTokens.push(tok);
          }
        }
      }
    } catch {
      // Non-fatal token fetch
    }
  }

  collectedFcmTokens = Array.from(new Set(collectedFcmTokens.map((t) => t.trim()).filter(Boolean)));
  let expiredFcmTokens: string[] = [];

  if (collectedFcmTokens.length > 0) {
    const fcmRes = await sendFcmV1PushToTokens({
      fcmTokens: collectedFcmTokens,
      title: params.title.slice(0, 100),
      body: params.body.slice(0, 240),
      icon: branding.badgeLogo || DEFAULT_ICON,
      priority: silent ? 'low' : 'normal',
      channelId: 'nexus_ai_friend',
      data: {
        kind: 'nexus_ai_friend',
        notifId: params.notificationId,
        category: 'ai_friend',
        style: params.style,
        destKind: 'nexus_ai_friend',
        destTargetId: params.notificationId,
        url: targetUrl,
        silent: silent ? 'true' : 'false',
      },
    });
    webPushRes.attempted += collectedFcmTokens.length;
    webPushRes.delivered += fcmRes.delivered;
    webPushRes.failed += fcmRes.failed;
    webPushRes.expiredRemoved += fcmRes.expiredTokens.length;
    expiredFcmTokens = fcmRes.expiredTokens;
  }

  return {
    ...webPushRes,
    expiredFcmTokens,
  };
}

export function getRegisteredPushSummary(): {
  userUids: string[];
  totalDevices: number;
} {
  loadStoresFromDisk();
  const userUids: string[] = [];
  let totalDevices = 0;
  for (const [uid, devices] of subscriptionMap.entries()) {
    if (devices.length > 0) {
      userUids.push(uid);
      totalDevices += devices.length;
    }
  }
  return { userUids, totalDevices };
}

function buildCompactPushPayload(params: {
  chatId: string;
  isGroup: boolean;
  messageId: string;
  senderUid: string;
  senderName: string;
  chatName: string;
  senderAvatarUrl?: string;
  messageType: string;
  previewText: string;
  timestampMs: number;
  pref: StoredUserPushPreferences;
  branding: LivePushBranding;
}): Record<string, unknown> {
  // Strictly keep APNs/FCM payload under ~3KB (never include huge base64 data URIs)
  const rawAvatar = String(params.senderAvatarUrl || '').trim();
  const safeAvatarUrl =
    /^https:\/\//i.test(rawAvatar) && rawAvatar.length <= 750 ? rawAvatar : '';

  const cleanSender = params.senderName.trim().slice(0, 60) || 'Friend';
  const cleanChatName = params.chatName.trim().slice(0, 60) || cleanSender;
  const showPreview = params.pref.showMessagePreview !== false;
  const preview = showPreview
    ? params.previewText.trim().slice(0, 220) || 'New message received'
    : 'New message received';

  const silent = isUserWithinDndWindow(params.pref) || params.pref.messageTone === 'Silent';
  const vibratePattern = silent ? undefined : getVibratePattern(params.pref);

  return {
    kind: 'message',
    appName: params.branding.appName,
    icon: safeAvatarUrl || params.branding.badgeLogo || DEFAULT_ICON,
    badge: params.branding.badgeLogo || DEFAULT_BADGE,
    chatId: params.chatId,
    isGroup: params.isGroup,
    messageId: params.messageId,
    senderUid: params.senderUid,
    senderName: cleanSender,
    chatName: cleanChatName,
    senderAvatarUrl: safeAvatarUrl,
    messageType: params.messageType,
    preview,
    showPreview,
    timestampMs: params.timestampMs || Date.now(),
    silent,
    ...(vibratePattern ? { vibratePattern } : {}),
  };
}

// ============================================================
// HIGH-LEVEL SERVER HANDLERS
// ============================================================
const dispatchedMessagePushMap = new Map<string, number>();
const MESSAGE_PUSH_DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;

function claimServerMessagePushSlot(chatId: string, messageId: string): boolean {
  const key = `${chatId}:${messageId}`;
  const now = Date.now();
  const prev = dispatchedMessagePushMap.get(key);
  if (prev && now - prev < MESSAGE_PUSH_DEDUPE_TTL_MS) {
    return false;
  }
  if (dispatchedMessagePushMap.size > 10_000) {
    for (const [k, ts] of dispatchedMessagePushMap.entries()) {
      if (now - ts >= MESSAGE_PUSH_DEDUPE_TTL_MS) {
        dispatchedMessagePushMap.delete(k);
      }
    }
    if (dispatchedMessagePushMap.size > 10_000) {
      const oldest = dispatchedMessagePushMap.keys().next().value;
      if (oldest) dispatchedMessagePushMap.delete(oldest);
    }
  }
  dispatchedMessagePushMap.set(key, now);
  return true;
}

export async function dispatchMessagePushNotifications(params: {
  senderUid: string;
  idToken: string;
  chatId: string;
  isGroup: boolean;
  messageId: string;
  messageType: string;
  previewText: string;
  senderName: string;
  senderAvatarUrl?: string;
  chatName?: string;
  timestampMs?: number;
  senderDeviceId?: string;
}): Promise<{ recipientsNotified: number; deliveries: number }> {
  const { senderUid, idToken, chatId, isGroup, messageId } = params;
  if (!chatId || !messageId || !/^[a-zA-Z0-9_\-]+$/.test(chatId) || !/^[a-zA-Z0-9_\-]+$/.test(messageId)) {
    throw new Error('Invalid chat or message identifier.');
  }
  if (!claimServerMessagePushSlot(chatId, messageId)) {
    return { recipientsNotified: 0, deliveries: 0 };
  }

  // 1. Verify parent chat & message ownership directly via Firestore with caller's ID token
  const chatPath = isGroup ? `groupChats/${chatId}` : `chats/${chatId}`;
  const msgPath = isGroup
    ? `groupChats/${chatId}/groupMessages/${messageId}`
    : `chats/${chatId}/messages/${messageId}`;

  const [chatDoc, msgDoc] = await Promise.all([
    firestoreGetDoc(chatPath, idToken),
    firestoreGetDoc(msgPath, idToken),
  ]);

  if (!chatDoc || !msgDoc) {
    throw new Error('Referenced message could not be verified.');
  }
  if (String(msgDoc.senderId || '') !== senderUid) {
    throw new Error('Only the message sender can dispatch push notifications.');
  }

  const rawParticipants = isGroup
    ? (chatDoc.memberIds as unknown[])
    : (chatDoc.participantIds as unknown[]);
  const participants = Array.isArray(rawParticipants)
    ? rawParticipants.map((p) => String(p)).filter(Boolean)
    : [];

  if (!participants.includes(senderUid)) {
    throw new Error('Sender is not a participant of this conversation.');
  }

  const recipients = Array.from(new Set(participants.filter((uid) => uid !== senderUid)));
  if (recipients.length === 0) {
    return { recipientsNotified: 0, deliveries: 0 };
  }

  const participantNames = (chatDoc.participantNames as Record<string, string> | undefined) || {};
  const verifiedSenderName =
    String(msgDoc.senderName || participantNames[senderUid] || params.senderName || 'Friend').slice(
      0,
      80
    );
  const verifiedChatName = isGroup
    ? String(chatDoc.name || params.chatName || 'Group Chat').slice(0, 80)
    : verifiedSenderName;
  const verifiedPreview = String(
    msgDoc.text || params.previewText || 'New message received'
  ).slice(0, 300);

  const participantAvatars = (chatDoc.participantAvatars as Record<string, string> | undefined) || {};
  const memberProfiles =
    (chatDoc.memberProfiles as Record<string, { avatarUrl?: string }> | undefined) || {};
  const fallbackChatAvatar = isGroup
    ? memberProfiles[senderUid]?.avatarUrl || ''
    : participantAvatars[senderUid] || '';
  const resolvedSenderAvatarUrl = String(params.senderAvatarUrl || fallbackChatAvatar || '').trim();

  const branding = await fetchLivePushBranding();
  const saToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  let recipientsNotified = 0;
  let deliveries = 0;

  await Promise.all(
    recipients.map(async (recipientUid) => {
      // Enforce bilateral block rules before notifying
      if (!isGroup) {
        const blocked = await areUsersBlocked(senderUid, recipientUid, idToken).catch(() => false);
        if (blocked) return;
      }

      if (saToken) {
        await hydrateUserPushStateFromFirestore(recipientUid, saToken).catch(() => {});
      }

      const pref = getUserPushPreferences(recipientUid);
      if (pref.allNotificationsEnabled === false) return;
      if (!isGroup && pref.messageNotifications === false) return;
      if (isGroup && pref.groupNotifications === false) return;
      if (pref.mutedChatIds.includes(chatId)) return;
      if (isUserWithinDndWindow(pref)) return;

      const payload = buildCompactPushPayload({
        chatId,
        isGroup,
        messageId,
        senderUid,
        senderName: verifiedSenderName,
        chatName: verifiedChatName,
        senderAvatarUrl: resolvedSenderAvatarUrl,
        messageType: String(msgDoc.type || params.messageType || 'text'),
        previewText: verifiedPreview,
        timestampMs: params.timestampMs || Date.now(),
        pref,
        branding,
      });

      const res = await sendWebPushToUserDevices({
        targetUid: recipientUid,
        payload,
        urgency: pref.highPriorityNotifications !== false ? 'high' : 'normal',
      });
      if (res.delivered > 0) {
        recipientsNotified += 1;
        deliveries += res.delivered;
      }

      void import('./serverGlobalNotifications.ts')
        .then(({ dispatchGlobalNotificationEvent }) =>
          dispatchGlobalNotificationEvent({
            targetUid: recipientUid,
            actorUid: senderUid,
            category: 'messages',
            eventType: isGroup ? 'new_group_message' : 'new_direct_message',
            title: isGroup ? `${verifiedSenderName} in ${verifiedChatName}` : `Message from ${verifiedSenderName}`,
            message: pref.showMessagePreview === false ? 'New message received' : verifiedPreview.slice(0, 180),
            priority: 'normal',
            destination: { kind: 'messages', targetId: chatId },
            dedupeKey: `msg_win_${chatId}_${Math.floor(Date.now() / 180_000)}`,
            idToken: saToken || idToken,
            skipPush: true,
          })
        )
        .catch(() => {});
    })
  );

  return { recipientsNotified, deliveries };
}

export async function broadcastClearChatToOtherDevices(params: {
  uid: string;
  chatId: string;
  excludeDeviceId?: string;
}): Promise<number> {
  if (!params.chatId || !/^[a-zA-Z0-9_\-]+$/.test(params.chatId)) return 0;
  const res = await sendWebPushToUserDevices({
    targetUid: params.uid,
    excludeDeviceId: params.excludeDeviceId,
    payload: {
      kind: 'clear_chat',
      chatId: params.chatId,
      timestampMs: Date.now(),
    },
  });
  return res.delivered;
}

export async function handleQuickReplyFromNotification(params: {
  uid: string;
  idToken: string;
  chatId: string;
  isGroup: boolean;
  text: string;
  replyNonce?: string;
  replyToMessageId?: string;
  senderDeviceId?: string;
}): Promise<{ ok: boolean; messageId: string; status: 'sent'; deduplicated: boolean }> {
  const { uid, idToken, chatId, isGroup } = params;
  const cleanText = params.text.trim().slice(0, 4000);

  if (!chatId || !/^[a-zA-Z0-9_\-]+$/.test(chatId)) {
    throw new Error('Invalid conversation identifier.');
  }
  if (!cleanText) {
    throw new Error('Reply message cannot be empty.');
  }

  // Deterministic deduplication ID prevents duplicate replies on retries or double-clicks
  const nonceSeed = params.replyNonce?.trim() || `${cleanText}:${Math.floor(Date.now() / 8000)}`;
  const dedupeKey = `${uid}:${chatId}:${nonceSeed}`;
  const existingReply = recentQuickReplies.get(dedupeKey);
  if (existingReply && Date.now() - existingReply.createdAtMs < 60_000) {
    return { ok: true, messageId: existingReply.messageId, status: 'sent', deduplicated: true };
  }

  const hashHex = crypto.createHash('sha256').update(dedupeKey).digest('hex').slice(0, 24);
  const messageId = `qr_${hashHex}`;

  const chatPath = isGroup ? `groupChats/${chatId}` : `chats/${chatId}`;
  const [chatDoc, senderProfile] = await Promise.all([
    firestoreGetDoc(chatPath, idToken),
    firestoreGetDoc(`users/${uid}`, idToken).catch(() => null),
  ]);

  if (!chatDoc) {
    throw new Error('Conversation no longer exists or access is denied.');
  }

  const root = getFirestoreDatabaseRootPath();
  const previewText = cleanText.slice(0, 500);
  const nowMs = Date.now();
  const existingEntry = await firestoreGetDoc(`userChats/${uid}/items/${chatId}`, idToken).catch(
    () => null
  );

  let senderName = String(senderProfile?.fullName || '').trim();
  const writes: FsWrite[] = [];
  let senderAvatarUrl = String(senderProfile?.avatarUrl || '');
  let chatDisplayName = '';

  if (isGroup) {
    const memberIds = Array.isArray(chatDoc.memberIds) ? chatDoc.memberIds.map(String) : [];
    if (!memberIds.includes(uid)) {
      throw new Error('You are no longer a member of this group.');
    }
    const memberProfiles =
      (chatDoc.memberProfiles as Record<string, { fullName?: string }> | undefined) || {};
    if (!senderName) {
      senderName = memberProfiles[uid]?.fullName || 'Member';
    }
    chatDisplayName = String(chatDoc.name || 'Group Chat');

    const msgFields: Record<string, FsValue> = {
      id: toFsValue(messageId),
      groupId: toFsValue(chatId),
      senderId: toFsValue(uid),
      senderName: toFsValue(senderName.slice(0, 80)),
      text: toFsValue(cleanText),
      type: toFsValue('text'),
      mediaUrl: toFsValue(''),
      fileName: toFsValue(''),
      fileSize: toFsValue(0),
      mimeType: toFsValue(''),
      duration: toFsValue(''),
      forwarded: toFsValue(false),
      sharedVideoTitle: toFsValue(''),
      sharedVideoCreator: toFsValue(''),
      reactions: toFsValue({}),
      edited: toFsValue(false),
      deletedForAll: toFsValue(false),
      deletedFor: toFsValue([]),
      starredBy: toFsValue([]),
    };

    writes.push({
      update: {
        name: `${root}/groupChats/${chatId}/groupMessages/${messageId}`,
        fields: msgFields,
      },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: false },
    });

    writes.push({
      update: {
        name: `${root}/groupChats/${chatId}`,
        fields: {
          lastMessageText: toFsValue(previewText),
          lastMessageType: toFsValue('text'),
          lastMessageSenderId: toFsValue(uid),
          lastMessageSenderName: toFsValue(senderName.slice(0, 80)),
        },
      },
      updateMask: {
        fieldPaths: [
          'lastMessageText',
          'lastMessageType',
          'lastMessageSenderId',
          'lastMessageSenderName',
        ],
      },
      updateTransforms: [
        { fieldPath: 'lastMessageAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: true },
    });
  } else {
    const participantIds = Array.isArray(chatDoc.participantIds)
      ? chatDoc.participantIds.map(String)
      : [];
    if (!participantIds.includes(uid) || participantIds.length !== 2) {
      throw new Error('You do not have permission to reply in this conversation.');
    }
    const otherUid = participantIds.find((p) => p !== uid) || '';
    if (!otherUid) {
      throw new Error('Recipient missing from conversation.');
    }

    const blocked = await areUsersBlocked(uid, otherUid, idToken);
    if (blocked) {
      throw new Error('Unable to send message');
    }

    const participantNames =
      (chatDoc.participantNames as Record<string, string> | undefined) || {};
    if (!senderName) {
      senderName = participantNames[uid] || 'User';
    }
    chatDisplayName = senderName;

    const sortedParticipants = [participantIds[0], participantIds[1]].sort();
    const msgFields: Record<string, FsValue> = {
      id: toFsValue(messageId),
      chatId: toFsValue(chatId),
      senderId: toFsValue(uid),
      recipientId: toFsValue(otherUid),
      senderName: toFsValue(senderName.slice(0, 80)),
      participantIds: toFsValue(sortedParticipants),
      text: toFsValue(cleanText),
      type: toFsValue('text'),
      mediaUrl: toFsValue(''),
      fileName: toFsValue(''),
      fileSize: toFsValue(0),
      mimeType: toFsValue(''),
      duration: toFsValue(''),
      forwarded: toFsValue(false),
      sharedVideoTitle: toFsValue(''),
      sharedVideoCreator: toFsValue(''),
      reactions: toFsValue({}),
      edited: toFsValue(false),
      deletedForAll: toFsValue(false),
      deletedFor: toFsValue([]),
      starredBy: toFsValue([]),
      status: toFsValue('sent'),
    };

    writes.push({
      update: {
        name: `${root}/chats/${chatId}/messages/${messageId}`,
        fields: msgFields,
      },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: false },
    });

    writes.push({
      update: {
        name: `${root}/chats/${chatId}`,
        fields: {
          lastMessageText: toFsValue(previewText),
          lastMessageType: toFsValue('text'),
          lastMessageSenderId: toFsValue(uid),
          lastMessageStatus: toFsValue('sent'),
        },
      },
      updateMask: {
        fieldPaths: [
          'lastMessageText',
          'lastMessageType',
          'lastMessageSenderId',
          'lastMessageStatus',
        ],
      },
      updateTransforms: [
        { fieldPath: 'lastMessageAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: true },
    });
  }

  // Also clear caller's unread state since they just replied to the conversation
  writes.push({
    update: {
      name: `${root}/userChats/${uid}/items/${chatId}`,
      fields: {
        uid: toFsValue(uid),
        chatId: toFsValue(chatId),
        isGroup: toFsValue(isGroup),
        pinned: toFsValue(Boolean(existingEntry?.pinned)),
        archived: toFsValue(Boolean(existingEntry?.archived)),
        muted: toFsValue(Boolean(existingEntry?.muted)),
        favorite: toFsValue(Boolean(existingEntry?.favorite)),
        unreadCount: toFsValue(0),
        manualUnread: toFsValue(false),
        clearedAtMs: toFsValue(Math.max(0, Number(existingEntry?.clearedAtMs) || 0)),
        deletedAtMs: toFsValue(Math.max(0, Number(existingEntry?.deletedAtMs) || 0)),
        lastReadAtMs: toFsValue(nowMs),
      },
    },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
  });

  try {
    await firestoreCommitWrites(writes, idToken);
  } catch (err) {
    if ((err as Error & { code?: string }).code === 'ALREADY_EXISTS') {
      recentQuickReplies.set(dedupeKey, { messageId, createdAtMs: nowMs });
      return { ok: true, messageId, status: 'sent', deduplicated: true };
    }
    throw err;
  }

  recentQuickReplies.set(dedupeKey, { messageId, createdAtMs: nowMs });
  if (recentQuickReplies.size > 5000) {
    const cutoff = nowMs - 120_000;
    for (const [k, v] of recentQuickReplies.entries()) {
      if (v.createdAtMs < cutoff) recentQuickReplies.delete(k);
    }
  }

  // Dispatch Web Push to recipient devices + clear notification on caller's other devices before serverless exit
  await Promise.allSettled([
    dispatchMessagePushNotifications({
      senderUid: uid,
      idToken,
      chatId,
      isGroup,
      messageId,
      messageType: 'text',
      previewText,
      senderName,
      senderAvatarUrl,
      chatName: chatDisplayName,
      timestampMs: nowMs,
      senderDeviceId: params.senderDeviceId,
    }),
    broadcastClearChatToOtherDevices({
      uid,
      chatId,
      excludeDeviceId: params.senderDeviceId,
    }),
  ]);

  return { ok: true, messageId, status: 'sent', deduplicated: false };
}

export async function handleMarkAsReadFromNotification(params: {
  uid: string;
  idToken: string;
  chatId: string;
  isGroup: boolean;
  deviceId?: string;
}): Promise<{ ok: boolean; chatId: string; markedReadAtMs: number }> {
  const { uid, idToken, chatId, isGroup } = params;
  if (!chatId || !/^[a-zA-Z0-9_\-]+$/.test(chatId)) {
    throw new Error('Invalid conversation identifier.');
  }

  const chatPath = isGroup ? `groupChats/${chatId}` : `chats/${chatId}`;
  const [chatDoc, existingEntry] = await Promise.all([
    firestoreGetDoc(chatPath, idToken),
    firestoreGetDoc(`userChats/${uid}/items/${chatId}`, idToken).catch(() => null),
  ]);

  if (!chatDoc) {
    throw new Error('Conversation not found or access denied.');
  }

  const nowMs = Date.now();
  const root = getFirestoreDatabaseRootPath();
  const writes: FsWrite[] = [
    {
      update: {
        name: `${root}/userChats/${uid}/items/${chatId}`,
        fields: {
          uid: toFsValue(uid),
          chatId: toFsValue(chatId),
          isGroup: toFsValue(isGroup),
          pinned: toFsValue(Boolean(existingEntry?.pinned)),
          archived: toFsValue(Boolean(existingEntry?.archived)),
          muted: toFsValue(Boolean(existingEntry?.muted)),
          favorite: toFsValue(Boolean(existingEntry?.favorite)),
          unreadCount: toFsValue(0),
          manualUnread: toFsValue(false),
          clearedAtMs: toFsValue(Math.max(0, Number(existingEntry?.clearedAtMs) || 0)),
          deletedAtMs: toFsValue(Math.max(0, Number(existingEntry?.deletedAtMs) || 0)),
          lastReadAtMs: toFsValue(nowMs),
        },
      },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    },
  ];

  if (!isGroup) {
    const participantIds = Array.isArray(chatDoc.participantIds)
      ? chatDoc.participantIds.map(String)
      : [];
    if (!participantIds.includes(uid)) {
      throw new Error('Permission denied marking conversation as read.');
    }
    const pref = getUserPushPreferences(uid);
    const effectiveStatus = pref.readReceipts === false ? 'delivered' : 'read';

    if (
      String(chatDoc.lastMessageSenderId || '') !== uid &&
      String(chatDoc.lastMessageStatus || '') !== 'read'
    ) {
      writes.push({
        update: {
          name: `${root}/chats/${chatId}`,
          fields: {
            lastMessageStatus: toFsValue(effectiveStatus),
          },
        },
        updateMask: { fieldPaths: ['lastMessageStatus'] },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: true },
      });
    }

    const statusId = `${chatId}_${uid}`;
    writes.push({
      update: {
        name: `${root}/messageStatus/${statusId}`,
        fields: {
          id: toFsValue(statusId),
          chatId: toFsValue(chatId),
          uid: toFsValue(uid),
          participantIds: toFsValue(participantIds.slice(0, 100)),
          lastDeliveredMs: toFsValue(nowMs),
          lastReadMs: toFsValue(effectiveStatus === 'read' ? nowMs : 0),
        },
      },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    });
  } else {
    const memberIds = Array.isArray(chatDoc.memberIds) ? chatDoc.memberIds.map(String) : [];
    if (!memberIds.includes(uid)) {
      throw new Error('Permission denied marking group conversation as read.');
    }
  }

  await firestoreCommitWrites(writes, idToken);

  // Sync notification dismissal across user's other active devices
  void broadcastClearChatToOtherDevices({
    uid,
    chatId,
    excludeDeviceId: params.deviceId,
  }).catch(() => {});

  return { ok: true, chatId, markedReadAtMs: nowMs };
}

export async function sendTestPushToUser(uid: string, idToken?: string): Promise<{
  attempted: number;
  delivered: number;
  expiredRemoved: number;
}> {
  if (idToken) {
    await hydrateUserPushStateFromFirestore(uid, idToken);
  }
  const pref = getUserPushPreferences(uid);
  const branding = await fetchLivePushBranding();
  const res = await sendWebPushToUserDevices({
    targetUid: uid,
    urgency: 'high',
    payload: {
      kind: 'message',
      appName: branding.appName,
      icon: branding.badgeLogo || DEFAULT_ICON,
      badge: branding.badgeLogo || DEFAULT_BADGE,
      chatId: 'nexus_push_test',
      isGroup: false,
      messageId: `test_${Date.now()}`,
      senderUid: 'system',
      senderName: branding.appName,
      chatName: branding.appName,
      senderAvatarUrl: '',
      messageType: 'text',
      preview: 'Push notifications & quick actions are active on this device.',
      showPreview: true,
      timestampMs: Date.now(),
      silent: false,
      ...(getVibratePattern(pref) ? { vibratePattern: getVibratePattern(pref) } : {}),
    },
  });
  return res;
}

// ============================================================
// ADMIN APP UPDATE PUSH NOTIFICATIONS & DELIVERY TELEMETRY
// ============================================================
async function verifyActiveAdminFromToken(uid: string, idToken: string): Promise<void> {
  if (!uid || !idToken) {
    throw new Error('Authentication required for admin push operations.');
  }
  const verified = await verifyFirebaseBearerToken(`Bearer ${idToken}`).catch(() => null);
  const verifiedEmail = (verified?.email || '').trim().toLowerCase();
  if (
    verified &&
    verified.uid === uid &&
    verifiedEmail === 'ankoncosta65@gmail.com' &&
    verified.emailVerified
  ) {
    return;
  }
  const adminDoc = await firestoreGetDoc(`admins/${uid}`, idToken).catch(() => null);
  const role = typeof adminDoc?.role === 'string' ? adminDoc.role : '';
  const isDelegatedRole = role === 'moderator' || role === 'support' || role === 'analyst';
  if (!adminDoc || adminDoc.active !== true || !isDelegatedRole) {
    throw new Error('Forbidden: Active administrator privileges required.');
  }
  const grantId = typeof adminDoc.grantId === 'string' ? adminDoc.grantId.trim() : '';
  if (grantId) {
    const grantDoc = await firestoreGetDoc(`admin_email_grants/${grantId}`, idToken).catch(() => null);
    if (!grantDoc || grantDoc.active !== true) {
      throw new Error('Forbidden: Delegated administrator grant is revoked or paused.');
    }
  }
}

export async function getAppUpdatePushStats(params: {
  adminUid: string;
  idToken: string;
}): Promise<{
  registeredPushUsers: number;
  registeredPushDevices: number;
  releasesNotifiedCount: number;
  totalDeliveredDevices: number;
  recentDispatches: Array<{
    releaseId: string;
    version: string;
    title: string;
    targetedUsers: number;
    targetedDevices: number;
    deliveredDevices: number;
    failedDevices: number;
    skippedDuplicates: number;
    sentAtMs: number;
  }>;
}> {
  await verifyActiveAdminFromToken(params.adminUid, params.idToken);
  loadStoresFromDisk();

  let registeredPushUsers = 0;
  let registeredPushDevices = 0;
  for (const list of subscriptionMap.values()) {
    if (list.length > 0) {
      registeredPushUsers += 1;
      registeredPushDevices += list.length;
    }
  }

  const history = Array.from(updateHistoryMap.values())
    .sort((a, b) => b.sentAtMs - a.sentAtMs)
    .slice(0, 20);

  let totalDeliveredDevices = 0;
  for (const rec of updateHistoryMap.values()) {
    totalDeliveredDevices += Number(rec.deliveredDevices || 0);
  }

  return {
    registeredPushUsers,
    registeredPushDevices,
    releasesNotifiedCount: updateHistoryMap.size,
    totalDeliveredDevices,
    recentDispatches: history.map((rec) => ({
      releaseId: rec.releaseId,
      version: rec.version,
      title: rec.title,
      targetedUsers: rec.targetedUsers,
      targetedDevices: rec.targetedDevices,
      deliveredDevices: rec.deliveredDevices,
      failedDevices: rec.failedDevices,
      skippedDuplicates: rec.skippedDuplicates,
      sentAtMs: rec.sentAtMs,
    })),
  };
}

export async function dispatchAppUpdatePushNotification(params: {
  adminUid: string;
  idToken: string;
  releaseId: string;
  appId?: string;
  appName?: string;
  version: string;
  title: string;
  description?: string;
  releaseNotes?: string;
  releaseDate?: string;
  updateUrl?: string;
  fcmTopic?: string;
  forceUpdate?: boolean;
  notificationsEnabled?: boolean;
}): Promise<{
  ok: boolean;
  releaseId: string;
  notificationsEnabled: boolean;
  targetedUsers: number;
  targetedDevices: number;
  deliveredDevices: number;
  failedDevices: number;
  expiredRemoved: number;
  skippedDuplicates: number;
}> {
  await verifyActiveAdminFromToken(params.adminUid, params.idToken);
  ensureVapidConfigured();
  loadStoresFromDisk();

  const cleanReleaseId = String(params.releaseId || '').trim().slice(0, 128);
  if (!cleanReleaseId || !/^[a-zA-Z0-9_\-]+$/.test(cleanReleaseId)) {
    throw new Error('Invalid update release ID.');
  }

  const cleanAppId = String(params.appId || 'cwf_web_pwa').trim().slice(0, 64) || 'cwf_web_pwa';
  const cleanAppName = String(params.appName || '').trim().slice(0, 80);
  const cleanFcmTopic = String(params.fcmTopic || `app_updates_${cleanAppId}`).trim().slice(0, 100);
  const cleanUpdateUrl = String(params.updateUrl || '').trim().slice(0, 500);
  const cleanVersion = String(params.version || '').trim().replace(/^v/i, '').slice(0, 40) || '1.0.0';
  const cleanTitle = String(params.title || '').trim().slice(0, 120) || `Update v${cleanVersion} Available`;
  const cleanDescription = String(params.description || '').trim().slice(0, 400);
  const cleanNotes = String(params.releaseNotes || '').trim().slice(0, 300);
  const cleanReleaseDate = String(params.releaseDate || '').trim().slice(0, 40);
  const notificationsEnabled = params.notificationsEnabled !== false;

  if (!notificationsEnabled) {
    return {
      ok: true,
      releaseId: cleanReleaseId,
      notificationsEnabled: false,
      targetedUsers: 0,
      targetedDevices: 0,
      deliveredDevices: 0,
      failedDevices: 0,
      expiredRemoved: 0,
      skippedDuplicates: 0,
    };
  }

  const branding = await fetchLivePushBranding();
  const resolvedAppLabel = cleanAppName || branding.appName;
  const payload = {
    kind: 'app_update',
    appId: cleanAppId,
    appName: resolvedAppLabel,
    fcmTopic: cleanFcmTopic,
    updateUrl: cleanUpdateUrl,
    icon: branding.badgeLogo || DEFAULT_ICON,
    badge: branding.badgeLogo || DEFAULT_BADGE,
    releaseId: cleanReleaseId,
    version: cleanVersion,
    title: cleanTitle,
    description: cleanDescription || cleanNotes || `Version ${cleanVersion} is now ready. Tap Update Now to apply.`,
    releaseNotes: cleanNotes,
    releaseDate: cleanReleaseDate,
    forceUpdate: Boolean(params.forceUpdate),
    isTest: false,
    timestampMs: Date.now(),
  };
  const serializedPayload = JSON.stringify(payload);

  const existingRecord = updateHistoryMap.get(cleanReleaseId);
  const seenKeySet = new Set<string>(existingRecord?.notifiedDeviceKeys || []);

  const targetedUserSet = new Set<string>();
  let targetedDevices = 0;
  let deliveredDevices = 0;
  let failedDevices = 0;
  let skippedDuplicates = 0;
  const expiredToRemove: Array<{ uid: string; endpoint: string }> = [];

  const isPrimaryBroadcast =
    cleanAppId === 'cwf_web_pwa' && cleanFcmTopic === 'app_updates_cwf_web_pwa';

  const dispatchTasks: Array<Promise<void>> = [];

  for (const [targetUid, devices] of subscriptionMap.entries()) {
    const pref = getUserPushPreferences(targetUid);
    if (pref.allNotificationsEnabled === false) continue;

    for (const device of devices) {
      if (!isPrimaryBroadcast) {
        const deviceAppId = device.appId || 'cwf_web_pwa';
        const deviceTopics = Array.isArray(device.subscribedTopics)
          ? device.subscribedTopics
          : [`app_updates_${deviceAppId}`];
        const matchesAppOrTopic =
          deviceAppId === cleanAppId ||
          deviceTopics.includes(cleanFcmTopic) ||
          deviceTopics.includes('all_app_updates');
        if (!matchesAppOrTopic) continue;
      }

      const endpointHash = crypto
        .createHash('sha256')
        .update(device.subscription.endpoint)
        .digest('hex')
        .slice(0, 24);
      const dedupeKey = `${targetUid}:${device.deviceId}:${endpointHash}`;

      if (seenKeySet.has(dedupeKey) || seenKeySet.has(endpointHash)) {
        skippedDuplicates += 1;
        continue;
      }

      targetedUserSet.add(targetUid);
      targetedDevices += 1;

      dispatchTasks.push(
        (async () => {
          try {
            await webpush.sendNotification(device.subscription, serializedPayload, {
              TTL: 86400,
              urgency: 'high',
              headers: { Urgency: 'high' },
            });
            deliveredDevices += 1;
            seenKeySet.add(dedupeKey);
            seenKeySet.add(endpointHash);
          } catch (err) {
            const statusCode =
              typeof err === 'object' && err !== null && 'statusCode' in err
                ? Number((err as { statusCode?: number }).statusCode)
                : 0;
            if (statusCode === 404 || statusCode === 410) {
              expiredToRemove.push({ uid: targetUid, endpoint: device.subscription.endpoint });
            } else {
              failedDevices += 1;
              console.warn(
                `App update push error (${statusCode || 'unknown'}) for uid=${targetUid}:`,
                err instanceof Error ? err.message : err
              );
            }
          }
        })()
      );
    }
  }

  await Promise.all(dispatchTasks);

  if (expiredToRemove.length > 0) {
    for (const item of expiredToRemove) {
      removeUserPushSubscription({ uid: item.uid, endpoint: item.endpoint });
    }
  }

  const nextRec: StoredUpdatePushRecord = {
    releaseId: cleanReleaseId,
    version: cleanVersion,
    title: cleanTitle,
    notifiedDeviceKeys: Array.from(seenKeySet).slice(-5000),
    targetedUsers: (existingRecord?.targetedUsers || 0) + targetedUserSet.size,
    targetedDevices: (existingRecord?.targetedDevices || 0) + targetedDevices,
    deliveredDevices: (existingRecord?.deliveredDevices || 0) + deliveredDevices,
    failedDevices: (existingRecord?.failedDevices || 0) + failedDevices,
    skippedDuplicates: (existingRecord?.skippedDuplicates || 0) + skippedDuplicates,
    sentAtMs: Date.now(),
  };
  updateHistoryMap.set(cleanReleaseId, nextRec);
  saveUpdateHistoryToDisk();

  return {
    ok: true,
    releaseId: cleanReleaseId,
    notificationsEnabled: true,
    targetedUsers: targetedUserSet.size,
    targetedDevices,
    deliveredDevices,
    failedDevices,
    expiredRemoved: expiredToRemove.length,
    skippedDuplicates,
  };
}

export async function sendTestAppUpdatePush(params: {
  adminUid: string;
  idToken: string;
  appId?: string;
  appName?: string;
  version?: string;
  title?: string;
  description?: string;
  forceUpdate?: boolean;
  updateUrl?: string;
  fcmTopic?: string;
}): Promise<{
  ok: boolean;
  attempted: number;
  delivered: number;
  expiredRemoved: number;
}> {
  await verifyActiveAdminFromToken(params.adminUid, params.idToken);
  const branding = await fetchLivePushBranding();
  const cleanAppId = String(params.appId || 'cwf_web_pwa').trim().slice(0, 64) || 'cwf_web_pwa';
  const cleanVersion = String(params.version || '').trim().replace(/^v/i, '').slice(0, 40) || '1.0.0';
  const cleanTitle =
    String(params.title || '').trim().slice(0, 120) || `Test Update v${cleanVersion}`;
  const cleanDescription =
    String(params.description || '').trim().slice(0, 300) ||
    'Sample push notification for an app update release with Update Now action.';

  const res = await sendWebPushToUserDevices({
    targetUid: params.adminUid,
    urgency: 'high',
    payload: {
      kind: 'app_update',
      appId: cleanAppId,
      appName: (params.appName || '').trim().slice(0, 80) || branding.appName,
      fcmTopic: (params.fcmTopic || `app_updates_${cleanAppId}`).trim().slice(0, 100),
      updateUrl: (params.updateUrl || '').trim().slice(0, 500),
      icon: branding.badgeLogo || DEFAULT_ICON,
      badge: branding.badgeLogo || DEFAULT_BADGE,
      releaseId: `test_rel_${Date.now()}`,
      version: cleanVersion,
      title: cleanTitle,
      description: cleanDescription,
      releaseNotes: cleanDescription,
      releaseDate: new Date().toISOString().slice(0, 10),
      forceUpdate: Boolean(params.forceUpdate),
      isTest: true,
      timestampMs: Date.now(),
    },
  });

  return {
    ok: true,
    ...res,
  };
}

export async function dispatchSmartAdminNotificationPush(params: {
  adminUid: string;
  idToken: string;
  notifId: string;
  title: string;
  message: string;
  category?: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  targetMode: 'all' | 'selected';
  targetUids: string[];
  destination?: { kind?: string; targetId?: string; subTab?: string; label?: string };
}): Promise<{
  ok: boolean;
  notifId: string;
  targetedUsers: number;
  targetedDevices: number;
  deliveredDevices: number;
  failedDevices: number;
  expiredRemoved: number;
}> {
  await verifyActiveAdminFromToken(params.adminUid, params.idToken);
  ensureVapidConfigured();
  loadStoresFromDisk();

  const cleanNotifId = String(params.notifId || '').trim().slice(0, 128) || `notif_${Date.now()}`;
  const cleanTitle = String(params.title || '').trim().slice(0, 120) || 'Announcement';
  const cleanMessage = String(params.message || '').trim().slice(0, 600) || '';
  const cleanCategory = String(params.category || 'admin').trim().slice(0, 40) || 'admin';
  const priority =
    params.priority === 'low' ||
    params.priority === 'normal' ||
    params.priority === 'high' ||
    params.priority === 'urgent'
      ? params.priority
      : 'normal';
  const targetMode = params.targetMode === 'selected' ? 'selected' : 'all';
  const targetSet = new Set(
    Array.isArray(params.targetUids) ? params.targetUids.map((u) => String(u).trim()).filter(Boolean) : []
  );

  const branding = await fetchLivePushBranding();
  const payload = {
    kind: 'admin_smart_notification',
    appName: branding.appName,
    icon: branding.badgeLogo || DEFAULT_ICON,
    badge: branding.badgeLogo || DEFAULT_BADGE,
    notifId: cleanNotifId,
    category: cleanCategory,
    title: cleanTitle,
    message: cleanMessage,
    priority,
    destination: params.destination || { kind: 'admin_announcement', targetId: cleanNotifId },
    timestampMs: Date.now(),
  };
  const serializedPayload = JSON.stringify(payload);
  const urgency: 'low' | 'normal' | 'high' =
    priority === 'urgent' || priority === 'high' ? 'high' : priority === 'low' ? 'low' : 'normal';

  const targetedUserSet = new Set<string>();
  let targetedDevices = 0;
  let deliveredDevices = 0;
  let failedDevices = 0;
  const expiredToRemove: Array<{ uid: string; endpoint: string }> = [];
  const tasks: Array<Promise<void>> = [];

  for (const [uid, devices] of subscriptionMap.entries()) {
    if (targetMode === 'selected' && !targetSet.has(uid)) continue;
    const pref = getUserPushPreferences(uid);
    if (pref.allNotificationsEnabled === false && priority !== 'urgent') continue;

    for (const device of devices) {
      targetedUserSet.add(uid);
      targetedDevices += 1;
      tasks.push(
        (async () => {
          try {
            await webpush.sendNotification(device.subscription, serializedPayload, {
              TTL: 86400,
              urgency,
              headers: { Urgency: urgency },
            });
            deliveredDevices += 1;
          } catch (err) {
            const statusCode =
              typeof err === 'object' && err !== null && 'statusCode' in err
                ? Number((err as { statusCode?: number }).statusCode)
                : 0;
            if (statusCode === 404 || statusCode === 410) {
              expiredToRemove.push({ uid, endpoint: device.subscription.endpoint });
            } else {
              failedDevices += 1;
            }
          }
        })()
      );
    }
  }

  await Promise.all(tasks);

  for (const item of expiredToRemove) {
    removeUserPushSubscription({ uid: item.uid, endpoint: item.endpoint });
  }

  return {
    ok: true,
    notifId: cleanNotifId,
    targetedUsers: targetedUserSet.size,
    targetedDevices,
    deliveredDevices,
    failedDevices,
    expiredRemoved: expiredToRemove.length,
  };
}

export async function dispatchSystemAdminQuotaPush(params: {
  notifId: string;
  title: string;
  message: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  targetUids: string[];
  destination?: { kind?: string; targetId?: string; subTab?: string; label?: string };
}): Promise<{
  ok: boolean;
  notifId: string;
  targetedUsers: number;
  targetedDevices: number;
  deliveredDevices: number;
  failedDevices: number;
  expiredRemoved: number;
}> {
  ensureVapidConfigured();
  loadStoresFromDisk();

  const cleanNotifId = String(params.notifId || '').trim().slice(0, 128) || `qg_notif_${Date.now()}`;
  const cleanTitle = String(params.title || '').trim().slice(0, 120) || 'NEXUS QUOTA GUARD';
  const cleanMessage = String(params.message || '').trim().slice(0, 600) || '';
  const priority =
    params.priority === 'low' ||
    params.priority === 'normal' ||
    params.priority === 'high' ||
    params.priority === 'urgent'
      ? params.priority
      : 'high';
  const targetSet = new Set(
    Array.isArray(params.targetUids) ? params.targetUids.map((u) => String(u).trim()).filter(Boolean) : []
  );

  const branding = await fetchLivePushBranding();
  const payload = {
    kind: 'admin_smart_notification',
    appName: branding.appName,
    icon: branding.badgeLogo || DEFAULT_ICON,
    badge: branding.badgeLogo || DEFAULT_BADGE,
    notifId: cleanNotifId,
    category: 'admin',
    title: cleanTitle,
    message: cleanMessage,
    priority,
    destination: params.destination || { kind: 'admin_announcement', targetId: 'quota_guard_control' },
    timestampMs: Date.now(),
  };
  const serializedPayload = JSON.stringify(payload);
  const urgency: 'low' | 'normal' | 'high' =
    priority === 'urgent' || priority === 'high' ? 'high' : priority === 'low' ? 'low' : 'normal';

  const targetedUserSet = new Set<string>();
  let targetedDevices = 0;
  let deliveredDevices = 0;
  let failedDevices = 0;
  const expiredToRemove: Array<{ uid: string; endpoint: string }> = [];
  const tasks: Array<Promise<void>> = [];

  for (const [uid, devices] of subscriptionMap.entries()) {
    if (targetSet.size > 0 && !targetSet.has(uid)) continue;
    for (const device of devices) {
      targetedUserSet.add(uid);
      targetedDevices += 1;
      tasks.push(
        (async () => {
          try {
            await webpush.sendNotification(device.subscription, serializedPayload, {
              TTL: 86400,
              urgency,
              headers: { Urgency: urgency },
            });
            deliveredDevices += 1;
          } catch (err) {
            const statusCode =
              typeof err === 'object' && err !== null && 'statusCode' in err
                ? Number((err as { statusCode?: number }).statusCode)
                : 0;
            if (statusCode === 404 || statusCode === 410) {
              expiredToRemove.push({ uid, endpoint: device.subscription.endpoint });
            } else {
              failedDevices += 1;
            }
          }
        })()
      );
    }
  }

  await Promise.all(tasks);

  for (const item of expiredToRemove) {
    removeUserPushSubscription({ uid: item.uid, endpoint: item.endpoint });
  }

  return {
    ok: true,
    notifId: cleanNotifId,
    targetedUsers: targetedUserSet.size,
    targetedDevices,
    deliveredDevices,
    failedDevices,
    expiredRemoved: expiredToRemove.length,
  };
}

export async function dispatchScheduledDuePushNotification(params: {
  uid: string;
  idToken: string;
  chatId: string;
  chatName: string;
  previewText: string;
  tag: string;
}): Promise<boolean> {
  const cleanUid = String(params.uid || '').trim();
  if (!cleanUid || !params.idToken) return false;
  ensureVapidConfigured();
  await hydrateUserPushStateFromFirestore(cleanUid, params.idToken);
  const devices = subscriptionMap.get(cleanUid) || [];
  if (devices.length === 0) return false;

  const branding = await fetchLivePushBranding();
  const payload = JSON.stringify({
    kind: 'scheduled_message_due',
    appName: branding.appName,
    icon: branding.badgeLogo || DEFAULT_ICON,
    badge: branding.badgeLogo || DEFAULT_BADGE,
    title: `Scheduled message due · ${params.chatName}`,
    body: params.previewText.slice(0, 100),
    url: '/?action=sync_scheduled',
    chatId: params.chatId,
    tag: params.tag,
    timestampMs: Date.now(),
  });

  let delivered = false;
  const expired: string[] = [];
  await Promise.all(
    devices.map(async (device) => {
      try {
        await webpush.sendNotification(device.subscription, payload, {
          TTL: 3600,
          urgency: 'high',
          headers: { Urgency: 'high' },
        });
        delivered = true;
      } catch (err) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expired.push(device.subscription.endpoint);
        }
      }
    })
  );

  for (const endpoint of expired) {
    removeUserPushSubscription({ uid: cleanUid, endpoint });
  }
  return delivered;
}
