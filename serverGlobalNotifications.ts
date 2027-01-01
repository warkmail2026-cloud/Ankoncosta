import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import {
  dispatchSmartAdminNotificationPush,
  getRegisteredPushSummary,
  sendGlobalEventPushToUser,
} from './serverPush.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import type {
  GlobalInboxNotification,
  GlobalNotificationControlConfig,
  NexusNotificationCategory,
  NexusNotificationDestination,
  NexusNotificationDestinationKind,
  NexusNotificationTemplate,
  NotificationCategoryRule,
  NotificationDeliveryLog,
  NotificationPriority,
} from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const CONFIG_FILE = getServerDataFilePath('.notification-system-config.json', __dirname);
const STORE_FILE = getServerDataFilePath('.global-notifications-store.json', __dirname);

const PRIMARY_SUPER_ADMIN_EMAILS = new Set<string>([
  'ankoncosta65@gmail.com',
]);

const VALID_CATEGORIES = new Set<NexusNotificationCategory>([
  'payments',
  'subscriptions',
  'security',
  'bank_card',
  'messages',
  'admin',
  'games_rewards',
  'account',
]);

const VALID_PRIORITIES = new Set<NotificationPriority>(['low', 'normal', 'high', 'urgent']);

const VALID_DESTINATION_KINDS = new Set<NexusNotificationDestinationKind>([
  'payment_details',
  'subscription',
  'bank_card',
  'bank_wallet',
  'security_settings',
  'account_settings',
  'messages',
  'discover_requests',
  'admin_announcement',
  'games_rewards',
  'app_updates',
  'notifications_center',
]);

export const DEFAULT_NOTIFICATION_TEMPLATES: NexusNotificationTemplate[] = [
  {
    id: 'tpl_payment_submitted',
    name: 'Payment Submitted',
    category: 'payments',
    eventType: 'payment_submitted',
    titleTemplate: 'Payment Submitted · {{methodName}}',
    messageTemplate: 'Your payment of {{amountLabel}} (Ref: {{trxId}}) has been received and queued for verification.',
    priority: 'normal',
    destinationKind: 'payment_details',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_payment_approved',
    name: 'Payment Approved',
    category: 'payments',
    eventType: 'payment_approved',
    titleTemplate: 'Payment Approved · {{amountLabel}}',
    messageTemplate: 'Your {{methodName}} payment (Ref: {{trxId}}) has been verified and approved.',
    priority: 'high',
    destinationKind: 'payment_details',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_payment_rejected',
    name: 'Payment Rejected',
    category: 'payments',
    eventType: 'payment_rejected',
    titleTemplate: 'Payment Declined · Action Needed',
    messageTemplate: 'Your {{methodName}} payment (Ref: {{trxId}}) could not be verified. Reason: {{reason}}',
    priority: 'high',
    destinationKind: 'payment_details',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_subscription_activated',
    name: 'Subscription Activated',
    category: 'subscriptions',
    eventType: 'subscription_activated',
    titleTemplate: '{{planName}} Plan Active',
    messageTemplate: 'Your {{planName}} subscription is now active for {{durationLabel}}. Enjoy your unlocked NEXUS privileges.',
    priority: 'high',
    destinationKind: 'subscription',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_subscription_rejected',
    name: 'Subscription Request Declined',
    category: 'subscriptions',
    eventType: 'subscription_rejected',
    titleTemplate: 'Subscription Payment Declined',
    messageTemplate: 'Your {{planName}} upgrade request was declined. Reason: {{reason}}',
    priority: 'high',
    destinationKind: 'subscription',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_subscription_expired',
    name: 'Subscription Expired',
    category: 'subscriptions',
    eventType: 'subscription_expired',
    titleTemplate: 'Subscription Plan Expired',
    messageTemplate: 'Your {{planName}} plan has expired and your account reverted to Free. Renew anytime to restore perks.',
    priority: 'high',
    destinationKind: 'subscription',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_card_issued',
    name: 'NEXUS Card Issued',
    category: 'bank_card',
    eventType: 'card_issued',
    titleTemplate: 'NEXUS {{categoryLabel}} Card Issued',
    messageTemplate: 'Your virtual card {{cardCode}} ending in {{last4}} is now active in NEXUS Bank.',
    priority: 'high',
    destinationKind: 'bank_card',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_card_locked',
    name: 'NEXUS Card Lock State Changed',
    category: 'bank_card',
    eventType: 'card_lock_changed',
    titleTemplate: 'Card {{lockState}} · {{cardCode}}',
    messageTemplate: 'Your NEXUS {{cardTitle}} card ({{cardCode}}) was {{lockStateLower}}.',
    priority: 'high',
    destinationKind: 'bank_card',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_card_suspended',
    name: 'NEXUS Card Status Updated',
    category: 'bank_card',
    eventType: 'card_status_changed',
    titleTemplate: 'NEXUS Card {{statusLabel}}',
    messageTemplate: 'Your NEXUS card ({{cardCode}}) status changed to {{statusLabel}}. {{reason}}',
    priority: 'urgent',
    destinationKind: 'bank_card',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_security_login_alert',
    name: 'New Login / Security Alert',
    category: 'security',
    eventType: 'login_alert',
    titleTemplate: 'New Sign-In Detected ({{platform}})',
    messageTemplate: 'A new {{method}} sign-in occurred on your NEXUS account from {{locationHint}}. Review Security Settings if this was not you.',
    priority: 'high',
    destinationKind: 'security_settings',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_security_password_changed',
    name: 'Password or 2FA Updated',
    category: 'security',
    eventType: 'security_credential_updated',
    titleTemplate: '{{credentialLabel}} Updated',
    messageTemplate: 'Your account {{credentialLabel}} was updated. If you did not perform this change, lock your account immediately.',
    priority: 'urgent',
    destinationKind: 'security_settings',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_p2p_received',
    name: 'P2P Transfer Received',
    category: 'bank_card',
    eventType: 'p2p_received',
    titleTemplate: 'Received {{amountLabel}} from {{senderName}}',
    messageTemplate: '{{senderName}} sent {{amountLabel}} to your NEXUS Bank wallet. {{note}}',
    priority: 'high',
    destinationKind: 'bank_wallet',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_xp_reward',
    name: 'XP Reward Credited',
    category: 'games_rewards',
    eventType: 'xp_reward_credited',
    titleTemplate: '+{{xpAmount}} XP Reward Credited',
    messageTemplate: '{{description}} — Your XP balance is now ready inside NEXUS Bank & Games Hub.',
    priority: 'normal',
    destinationKind: 'games_rewards',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_friend_request',
    name: 'Friend / Follow Request',
    category: 'messages',
    eventType: 'friend_request',
    titleTemplate: '{{actorName}} wants to connect',
    messageTemplate: '{{actorName}} sent you a connection request on NEXUS CHAT PRO.',
    priority: 'normal',
    destinationKind: 'discover_requests',
    enabled: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_maintenance_alert',
    name: 'Maintenance & Platform Update',
    category: 'admin',
    eventType: 'maintenance_alert',
    titleTemplate: 'NEXUS System Notice · {{headline}}',
    messageTemplate: '{{details}}',
    priority: 'urgent',
    destinationKind: 'admin_announcement',
    enabled: true,
    updatedAtMs: 0,
  },
];

export const DEFAULT_NOTIFICATION_SYSTEM_CONFIG: GlobalNotificationControlConfig = {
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
  templates: DEFAULT_NOTIFICATION_TEMPLATES.map((t) => ({ ...t })),
  updatedAtMs: 0,
  updatedByUid: 'system',
};

interface GlobalNotificationDiskStore {
  userInboxes: Record<string, GlobalInboxNotification[]>;
  deliveryLogs: NotificationDeliveryLog[];
  recentDedupe: Record<string, number>;
}

const recentDedupeMemory = new Map<string, number>();
let cachedConfig: { value: GlobalNotificationControlConfig; expiresAtMs: number } | null = null;
const CONFIG_CACHE_TTL_MS = 15_000;

function getBearerToken(authHeader?: string): string {
  const raw = String(authHeader || '').trim();
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw;
}

function getFsDocsBaseUrl(): string {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return '';
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

function toFsValue(v: unknown): Record<string, unknown> {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.map((x) => toFsValue(x)) } };
  }
  if (typeof v === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (val !== undefined) fields[k] = toFsValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function toFsFields(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = toFsValue(v);
  }
  return out;
}

function fromFsValue(v: any): unknown {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return String(v.stringValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(fromFsValue);
  if ('mapValue' in v) {
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(v.mapValue?.fields || {})) {
      out[k] = fromFsValue(fv);
    }
    return out;
  }
  return undefined;
}

function fromFsDoc(fields: Record<string, any> | undefined): Record<string, unknown> | null {
  if (!fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

async function resolveFsToken(preferredToken?: string): Promise<string> {
  const sa = await getOptionalServiceAccountAccessToken().catch(() => '');
  if (sa) return sa;
  return String(preferredToken || '').trim();
}

async function fsGetDoc(docPath: string, token?: string): Promise<Record<string, unknown> | null> {
  const base = getFsDocsBaseUrl();
  if (!base) return null;
  const cleanPath = docPath.split('/').map((s) => encodeURIComponent(s)).join('/');
  try {
    const res = await fetch(`${base}/${cleanPath}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, any> };
    return fromFsDoc(json.fields);
  } catch {
    return null;
  }
}

async function fsPatchDoc(docPath: string, data: Record<string, unknown>, token: string): Promise<boolean> {
  const base = getFsDocsBaseUrl();
  if (!base || !token) return false;
  const cleanPath = docPath.split('/').map((s) => encodeURIComponent(s)).join('/');
  try {
    const res = await fetch(`${base}/${cleanPath}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields: toFsFields(data) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function fsDeleteDoc(docPath: string, token: string): Promise<boolean> {
  const base = getFsDocsBaseUrl();
  if (!base || !token) return false;
  const cleanPath = docPath.split('/').map((s) => encodeURIComponent(s)).join('/');
  try {
    const res = await fetch(`${base}/${cleanPath}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

async function fsListCollection(
  collectionPath: string,
  token: string,
  pageSize = 60
): Promise<Array<Record<string, unknown>>> {
  const base = getFsDocsBaseUrl();
  if (!base || !token) return [];
  const cleanPath = collectionPath.split('/').map((s) => encodeURIComponent(s)).join('/');
  try {
    const res = await fetch(`${base}/${cleanPath}?pageSize=${pageSize}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { documents?: Array<{ fields?: Record<string, any> }> };
    return (json.documents || [])
      .map((d) => fromFsDoc(d.fields))
      .filter((d): d is Record<string, unknown> => Boolean(d));
  } catch {
    return [];
  }
}

async function verifyNotificationAdmin(
  uid: string,
  email: string | undefined,
  idToken: string
): Promise<boolean> {
  const emailLower = String(email || '').trim().toLowerCase();
  if (emailLower && PRIMARY_SUPER_ADMIN_EMAILS.has(emailLower)) return true;
  const token = await resolveFsToken(idToken);
  if (!token) return false;
  const adminDoc = await fsGetDoc(`admins/${uid}`, token);
  if (
    adminDoc &&
    adminDoc.active === true &&
    typeof adminDoc.role === 'string' &&
    ['super_admin', 'moderator', 'support', 'analyst'].includes(adminDoc.role)
  ) {
    return true;
  }
  return false;
}

function loadStore(): GlobalNotificationDiskStore {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as Partial<GlobalNotificationDiskStore>;
      return {
        userInboxes: parsed.userInboxes && typeof parsed.userInboxes === 'object' ? parsed.userInboxes : {},
        deliveryLogs: Array.isArray(parsed.deliveryLogs) ? parsed.deliveryLogs : [],
        recentDedupe: parsed.recentDedupe && typeof parsed.recentDedupe === 'object' ? parsed.recentDedupe : {},
      };
    }
  } catch {
    // fallback below
  }
  return { userInboxes: {}, deliveryLogs: [], recentDedupe: {} };
}

function saveStore(store: GlobalNotificationDiskStore): void {
  try {
    const prunedLogs = store.deliveryLogs.slice(0, 250);
    const now = Date.now();
    const prunedDedupe: Record<string, number> = {};
    for (const [k, ts] of Object.entries(store.recentDedupe)) {
      if (now - ts < 600_000) prunedDedupe[k] = ts;
    }
    const entries = Object.entries(store.userInboxes);
    const compactInboxes: Record<string, GlobalInboxNotification[]> = {};
    for (const [uid, items] of entries.slice(-250)) {
      compactInboxes[uid] = Array.isArray(items)
        ? items.filter((it) => !it.expiresAtMs || it.expiresAtMs > now).slice(0, 120)
        : [];
    }
    fs.writeFileSync(
      STORE_FILE,
      JSON.stringify(
        {
          userInboxes: compactInboxes,
          deliveryLogs: prunedLogs,
          recentDedupe: prunedDedupe,
        },
        null,
        2
      ),
      { mode: 0o600 }
    );
  } catch {
    // Non-fatal in serverless
  }
}

export function normalizeGlobalNotificationConfig(raw: unknown): GlobalNotificationControlConfig {
  const def = JSON.parse(JSON.stringify(DEFAULT_NOTIFICATION_SYSTEM_CONFIG)) as GlobalNotificationControlConfig;
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, unknown>;
  const rawCats = r.categories && typeof r.categories === 'object' ? (r.categories as Record<string, unknown>) : {};

  for (const cat of VALID_CATEGORIES) {
    const fallbackRule = def.categories[cat];
    const incoming = rawCats[cat] && typeof rawCats[cat] === 'object' ? (rawCats[cat] as Record<string, unknown>) : {};
    const pr = String(incoming.defaultPriority || '');
    def.categories[cat] = {
      enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : fallbackRule.enabled,
      pushEnabled: typeof incoming.pushEnabled === 'boolean' ? incoming.pushEnabled : fallbackRule.pushEnabled,
      soundEnabled: typeof incoming.soundEnabled === 'boolean' ? incoming.soundEnabled : fallbackRule.soundEnabled,
      defaultPriority: VALID_PRIORITIES.has(pr as NotificationPriority)
        ? (pr as NotificationPriority)
        : fallbackRule.defaultPriority,
      label: typeof incoming.label === 'string' && incoming.label.trim() ? incoming.label.trim().slice(0, 48) : fallbackRule.label,
    };
  }

  let templates = def.templates;
  if (Array.isArray(r.templates) && r.templates.length > 0) {
    const cleaned: NexusNotificationTemplate[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < Math.min(r.templates.length, 60); i += 1) {
      const item = r.templates[i] as Record<string, unknown> | null;
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || `tpl_${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const cat = VALID_CATEGORIES.has(item.category as NexusNotificationCategory)
        ? (item.category as NexusNotificationCategory)
        : 'admin';
      const pr = VALID_PRIORITIES.has(item.priority as NotificationPriority)
        ? (item.priority as NotificationPriority)
        : 'normal';
      const dk = VALID_DESTINATION_KINDS.has(item.destinationKind as NexusNotificationDestinationKind)
        ? (item.destinationKind as NexusNotificationDestinationKind)
        : 'notifications_center';
      const titleTemplate = String(item.titleTemplate || '').trim().slice(0, 140);
      const messageTemplate = String(item.messageTemplate || '').trim().slice(0, 800);
      if (!titleTemplate || !messageTemplate) continue;
      cleaned.push({
        id,
        name: String(item.name || id).trim().slice(0, 64),
        category: cat,
        eventType: String(item.eventType || id).trim().slice(0, 80),
        titleTemplate,
        messageTemplate,
        priority: pr,
        destinationKind: dk,
        enabled: item.enabled !== false,
        updatedAtMs: Number(item.updatedAtMs) || 0,
      });
    }
    if (cleaned.length > 0) templates = cleaned;
  }

  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    categories: def.categories,
    retentionDays: Math.max(1, Math.min(365, Math.round(Number(r.retentionDays) || 30))),
    maxInboxPerUser: Math.max(20, Math.min(500, Math.round(Number(r.maxInboxPerUser) || 150))),
    quietHoursRespectUserDnd:
      typeof r.quietHoursRespectUserDnd === 'boolean' ? r.quietHoursRespectUserDnd : true,
    templates,
    updatedAtMs: Number(r.updatedAtMs) || 0,
    updatedByUid: typeof r.updatedByUid === 'string' ? r.updatedByUid : 'system',
    updatedByEmail: typeof r.updatedByEmail === 'string' ? r.updatedByEmail : undefined,
  };
}

export async function getGlobalNotificationConfig(
  idToken?: string
): Promise<GlobalNotificationControlConfig> {
  const now = Date.now();
  if (cachedConfig && now < cachedConfig.expiresAtMs) {
    return cachedConfig.value;
  }

  const token = await resolveFsToken(idToken);
  const remote = await fsGetDoc('app_config/notification_system_config', token || undefined);
  if (remote) {
    const norm = normalizeGlobalNotificationConfig(remote);
    try {
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(norm, null, 2), { mode: 0o600 });
    } catch {
      // Non-fatal
    }
    cachedConfig = { value: norm, expiresAtMs: now + CONFIG_CACHE_TTL_MS };
    return norm;
  }

  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const localParsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      const norm = normalizeGlobalNotificationConfig(localParsed);
      cachedConfig = { value: norm, expiresAtMs: now + CONFIG_CACHE_TTL_MS };
      return norm;
    }
  } catch {
    // Fallback to default
  }

  const fallback = normalizeGlobalNotificationConfig(DEFAULT_NOTIFICATION_SYSTEM_CONFIG);
  cachedConfig = { value: fallback, expiresAtMs: now + CONFIG_CACHE_TTL_MS };
  return fallback;
}

export async function saveGlobalNotificationConfig(params: {
  config: Partial<GlobalNotificationControlConfig>;
  adminUid: string;
  adminEmail?: string;
  idToken: string;
}): Promise<GlobalNotificationControlConfig> {
  const current = await getGlobalNotificationConfig(params.idToken);
  const merged = normalizeGlobalNotificationConfig({
    ...current,
    ...params.config,
    updatedAtMs: Date.now(),
    updatedByUid: params.adminUid,
    updatedByEmail: params.adminEmail,
  });

  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(merged, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal
  }

  const token = await resolveFsToken(params.idToken);
  if (token) {
    await fsPatchDoc('app_config/notification_system_config', merged as unknown as Record<string, unknown>, token);
  }
  cachedConfig = { value: merged, expiresAtMs: Date.now() + CONFIG_CACHE_TTL_MS };
  return merged;
}

function interpolateTemplate(tpl: string, vars?: Record<string, string | number | boolean>): string {
  if (!vars) return tpl.replace(/\{\{[a-zA-Z0-9_]+\}\}/g, '').trim();
  return tpl
    .replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key: string) => {
      const v = vars[key];
      return v !== undefined && v !== null ? String(v) : '';
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function makeDeterministicNotifId(uid: string, eventType: string, dedupeKey?: string): string {
  if (dedupeKey && dedupeKey.trim()) {
    const hash = crypto
      .createHash('sha256')
      .update(`${uid}:${dedupeKey.trim()}`)
      .digest('hex')
      .slice(0, 20);
    return `nxn_${hash}`;
  }
  return `nxn_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}

function appendDeliveryLogToDisk(store: GlobalNotificationDiskStore, log: NotificationDeliveryLog): void {
  store.deliveryLogs.unshift(log);
  if (store.deliveryLogs.length > 250) {
    store.deliveryLogs.length = 250;
  }
}

export async function dispatchGlobalNotificationEvent(params: {
  targetUid: string;
  actorUid?: string;
  category: NexusNotificationCategory;
  eventType: string;
  title: string;
  message: string;
  details?: string;
  priority?: NotificationPriority;
  destination?: NexusNotificationDestination;
  dedupeKey?: string;
  templateVariables?: Record<string, string | number | boolean>;
  metadata?: Record<string, string | number | boolean>;
  idToken?: string;
  skipPush?: boolean;
}): Promise<{ ok: boolean; skipped?: string; notifId?: string; pushDelivered?: number }> {
  const targetUid = String(params.targetUid || '').trim();
  if (!targetUid || !/^[a-zA-Z0-9_-]{2,128}$/.test(targetUid)) {
    return { ok: false, skipped: 'invalid_target_uid' };
  }

  const category: NexusNotificationCategory = VALID_CATEGORIES.has(params.category)
    ? params.category
    : 'account';
  const eventType = String(params.eventType || 'system_event').trim().slice(0, 80) || 'system_event';

  const cfg = await getGlobalNotificationConfig(params.idToken);
  const catRule: NotificationCategoryRule =
    cfg.categories[category] || DEFAULT_NOTIFICATION_SYSTEM_CONFIG.categories[category];

  if (!cfg.enabled || !catRule.enabled) {
    return { ok: true, skipped: 'category_disabled' };
  }

  // Resolve Admin-editable template override if matching eventType is active
  const matchedTemplate = cfg.templates.find(
    (t) => t.enabled && (t.eventType === eventType || t.id === `tpl_${eventType}`)
  );

  const vars = params.templateVariables || params.metadata;
  const resolvedTitle = (
    matchedTemplate ? interpolateTemplate(matchedTemplate.titleTemplate, vars) : params.title
  )
    .trim()
    .slice(0, 140);
  const resolvedMessage = (
    matchedTemplate ? interpolateTemplate(matchedTemplate.messageTemplate, vars) : params.message
  )
    .trim()
    .slice(0, 1000);
  const resolvedPriority: NotificationPriority =
    params.priority && VALID_PRIORITIES.has(params.priority)
      ? params.priority
      : matchedTemplate?.priority || catRule.defaultPriority || 'normal';
  const resolvedDestination: NexusNotificationDestination = params.destination || {
    kind: matchedTemplate?.destinationKind || 'notifications_center',
  };

  if (!resolvedTitle || !resolvedMessage) {
    return { ok: false, skipped: 'empty_content' };
  }

  const store = loadStore();
  const now = Date.now();
  const cleanDedupeKey = params.dedupeKey ? params.dedupeKey.trim().slice(0, 160) : undefined;
  if (cleanDedupeKey) {
    const compositeDedupe = `${targetUid}:${cleanDedupeKey}`;
    const memSeenAt = recentDedupeMemory.get(compositeDedupe) || store.recentDedupe[compositeDedupe] || 0;
    if (now - memSeenAt < 600_000) {
      return { ok: true, skipped: 'deduplicated' };
    }
    recentDedupeMemory.set(compositeDedupe, now);
    store.recentDedupe[compositeDedupe] = now;
    if (recentDedupeMemory.size > 2000) {
      const oldestKey = recentDedupeMemory.keys().next().value;
      if (oldestKey) recentDedupeMemory.delete(oldestKey);
    }
  }

  const notifId = makeDeterministicNotifId(targetUid, eventType, cleanDedupeKey);
  const expiresAtMs = now + Math.max(1, cfg.retentionDays) * 86_400_000;

  const item: GlobalInboxNotification = {
    id: notifId,
    uid: targetUid,
    ...(params.actorUid ? { actorUid: String(params.actorUid).slice(0, 128) } : {}),
    category,
    eventType,
    title: resolvedTitle,
    message: resolvedMessage,
    ...(params.details ? { details: String(params.details).trim().slice(0, 2000) } : {}),
    priority: resolvedPriority,
    read: false,
    ...(cleanDedupeKey ? { dedupeKey: cleanDedupeKey } : {}),
    destination: resolvedDestination,
    ...(params.metadata ? { metadata: params.metadata } : {}),
    pushDeliveredCount: 0,
    createdAtMs: now,
    expiresAtMs,
    source: 'inbox',
  };

  let pushDelivered = 0;
  let pushAttempted = 0;
  let pushFailed = 0;

  if (!params.skipPush && catRule.pushEnabled) {
    const pushRes = await sendGlobalEventPushToUser({
      targetUid,
      idToken: params.idToken,
      notifId,
      category,
      eventType,
      title: resolvedTitle,
      message: resolvedMessage,
      priority: resolvedPriority,
      destination: resolvedDestination,
      soundEnabled: catRule.soundEnabled,
      respectUserDnd: cfg.quietHoursRespectUserDnd,
    }).catch(() => ({ attempted: 0, delivered: 0, failed: 0, expiredRemoved: 0 }));

    pushDelivered = pushRes.delivered;
    pushAttempted = pushRes.attempted;
    pushFailed = pushRes.failed;
    item.pushDeliveredCount = pushDelivered;
  }

  // Persist to fast local store (capped by maxInboxPerUser)
  const existingUserList = Array.isArray(store.userInboxes[targetUid]) ? store.userInboxes[targetUid] : [];
  const filtered = existingUserList.filter((x) => x.id !== notifId && (!x.expiresAtMs || x.expiresAtMs > now));
  filtered.unshift(item);
  store.userInboxes[targetUid] = filtered.slice(0, cfg.maxInboxPerUser);

  const logId = `ndlog_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const status: NotificationDeliveryLog['status'] =
    pushDelivered > 0
      ? pushFailed > 0
        ? 'partial'
        : 'delivered'
      : pushAttempted > 0 && pushFailed >= pushAttempted
        ? 'failed'
        : 'in_app_only';

  const logEntry: NotificationDeliveryLog = {
    logId,
    notifId,
    category,
    eventType,
    title: resolvedTitle,
    priority: resolvedPriority,
    targetMode: 'single',
    targetedUsers: 1,
    targetedDevices: pushAttempted,
    deliveredDevices: pushDelivered,
    failedDevices: pushFailed,
    expiredRemoved: 0,
    status,
    triggeredByUid: params.actorUid,
    createdAtMs: now,
  };
  appendDeliveryLogToDisk(store, logEntry);
  saveStore(store);

  // Persist to Firestore (service account OR caller token if owner/admin/peer-allowed)
  const fsToken = await resolveFsToken(params.idToken);
  if (fsToken) {
    const fsPayload: Record<string, unknown> = {
      id: item.id,
      uid: item.uid,
      ...(item.actorUid ? { actorUid: item.actorUid } : {}),
      category: item.category,
      eventType: item.eventType,
      title: item.title,
      message: item.message,
      ...(item.details ? { details: item.details } : {}),
      priority: item.priority,
      read: false,
      ...(item.dedupeKey ? { dedupeKey: item.dedupeKey } : {}),
      destination: item.destination,
      ...(item.metadata ? { metadata: item.metadata } : {}),
      pushDeliveredCount: item.pushDeliveredCount || 0,
      createdAtMs: item.createdAtMs,
      expiresAtMs: item.expiresAtMs,
    };
    await fsPatchDoc(
      `user_inbox_notifications/${targetUid}/items/${notifId}`,
      fsPayload,
      fsToken
    ).catch(() => false);

    // Try writing delivery log (succeeds when SA token or Admin bearer token)
    await fsPatchDoc(
      `notification_delivery_logs/${logId}`,
      logEntry as unknown as Record<string, unknown>,
      fsToken
    ).catch(() => false);
  }

  return { ok: true, notifId, pushDelivered };
}

export async function dispatchBulkGlobalNotification(params: {
  adminUid: string;
  idToken: string;
  notifId: string;
  category: NexusNotificationCategory;
  eventType?: string;
  title: string;
  message: string;
  priority: NotificationPriority;
  targetMode: 'all' | 'selected';
  targetUids: string[];
  destination?: NexusNotificationDestination;
  dispatchPush?: boolean;
}): Promise<{
  ok: boolean;
  notifId: string;
  targetedUsers: number;
  targetedDevices: number;
  deliveredDevices: number;
  failedDevices: number;
  expiredRemoved: number;
}> {
  const cfg = await getGlobalNotificationConfig(params.idToken);
  const category = VALID_CATEGORIES.has(params.category) ? params.category : 'admin';
  const catRule = cfg.categories[category] || DEFAULT_NOTIFICATION_SYSTEM_CONFIG.categories[category];
  const shouldPush = params.dispatchPush !== false && cfg.enabled && catRule.enabled && catRule.pushEnabled;

  let pushResult = {
    ok: true,
    notifId: params.notifId,
    targetedUsers: 0,
    targetedDevices: 0,
    deliveredDevices: 0,
    failedDevices: 0,
    expiredRemoved: 0,
  };

  if (shouldPush) {
    pushResult = await dispatchSmartAdminNotificationPush({
      adminUid: params.adminUid,
      idToken: params.idToken,
      notifId: params.notifId,
      title: params.title,
      message: params.message,
      category,
      priority: params.priority,
      targetMode: params.targetMode,
      targetUids: params.targetUids,
      destination: params.destination || { kind: 'admin_announcement', targetId: params.notifId },
    });
  }

  // Mirror targeted notifications into selected users' inbox collections as well
  const now = Date.now();
  const store = loadStore();
  if (params.targetMode === 'selected' && params.targetUids.length > 0) {
    const token = await resolveFsToken(params.idToken);
    await Promise.all(
      params.targetUids.slice(0, 60).map(async (uid) => {
        const cleanUid = String(uid || '').trim();
        if (!cleanUid) return;
        const inboxDoc: GlobalInboxNotification = {
          id: params.notifId,
          uid: cleanUid,
          actorUid: params.adminUid,
          category,
          eventType: params.eventType || 'admin_targeted_alert',
          title: params.title.slice(0, 140),
          message: params.message.slice(0, 1000),
          priority: params.priority,
          read: false,
          destination: params.destination || { kind: 'admin_announcement', targetId: params.notifId },
          pushDeliveredCount: pushResult.deliveredDevices,
          createdAtMs: now,
          expiresAtMs: now + cfg.retentionDays * 86_400_000,
          source: 'inbox',
        };
        const arr = store.userInboxes[cleanUid] || [];
        store.userInboxes[cleanUid] = [inboxDoc, ...arr.filter((x) => x.id !== params.notifId)].slice(
          0,
          cfg.maxInboxPerUser
        );
        if (token) {
          await fsPatchDoc(
            `user_inbox_notifications/${cleanUid}/items/${params.notifId}`,
            inboxDoc as unknown as Record<string, unknown>,
            token
          ).catch(() => false);
        }
      })
    );
  }

  const logId = `ndlog_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const targetedCount =
    params.targetMode === 'selected' ? params.targetUids.length : Math.max(pushResult.targetedUsers, 1);
  const logEntry: NotificationDeliveryLog = {
    logId,
    notifId: params.notifId,
    category,
    eventType: params.eventType || 'admin_broadcast',
    title: params.title.slice(0, 140),
    priority: params.priority,
    targetMode: params.targetMode,
    targetedUsers: targetedCount,
    targetedDevices: pushResult.targetedDevices,
    deliveredDevices: pushResult.deliveredDevices,
    failedDevices: pushResult.failedDevices,
    expiredRemoved: Number(pushResult.expiredRemoved || 0),
    status:
      !cfg.enabled || !catRule.enabled
        ? 'skipped_disabled'
        : pushResult.deliveredDevices > 0
          ? pushResult.failedDevices > 0
            ? 'partial'
            : 'delivered'
          : 'in_app_only',
    triggeredByUid: params.adminUid,
    createdAtMs: now,
  };
  appendDeliveryLogToDisk(store, logEntry);
  saveStore(store);

  const token = await resolveFsToken(params.idToken);
  if (token) {
    await fsPatchDoc(
      `notification_delivery_logs/${logId}`,
      logEntry as unknown as Record<string, unknown>,
      token
    ).catch(() => false);
  }

  return {
    ...pushResult,
    targetedUsers: targetedCount,
  };
}

export function registerGlobalNotificationRoutes(app: express.Application): void {
  // 1. Public/Authenticated summary config (no sensitive templates/emails exposed to guests)
  app.get('/api/notifications/config', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const cfg = await getGlobalNotificationConfig(idToken || undefined);
      res.json({
        ok: true,
        enabled: cfg.enabled,
        categories: cfg.categories,
        retentionDays: cfg.retentionDays,
        maxInboxPerUser: cfg.maxInboxPerUser,
        quietHoursRespectUserDnd: cfg.quietHoursRespectUserDnd,
        updatedAtMs: cfg.updatedAtMs,
      });
    } catch {
      res.json({
        ok: true,
        enabled: true,
        categories: DEFAULT_NOTIFICATION_SYSTEM_CONFIG.categories,
        retentionDays: 30,
        maxInboxPerUser: 150,
        quietHoursRespectUserDnd: true,
        updatedAtMs: 0,
      });
    }
  });

  // 2. Authenticated paginated inbox hydration (merges server store + Firestore)
  app.get('/api/notifications/inbox', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const categoryFilter = String(req.query.category || '').trim();
      const limitNum = Math.max(5, Math.min(80, Number(req.query.limit) || 30));
      const beforeMs = Number(req.query.beforeMs || 0);

      const store = loadStore();
      const localItems = store.userInboxes[authUser.uid] || [];
      const token = await resolveFsToken(idToken);
      const fsItemsRaw = token
        ? await fsListCollection(`user_inbox_notifications/${authUser.uid}/items`, token, 100)
        : [];

      const byId = new Map<string, GlobalInboxNotification>();
      const now = Date.now();
      for (const it of localItems) {
        if (!it || !it.id) continue;
        if (it.expiresAtMs && it.expiresAtMs <= now) continue;
        byId.set(it.id, it);
      }
      for (const raw of fsItemsRaw) {
        const id = String(raw.id || '').trim();
        if (!id) continue;
        const exp = Number(raw.expiresAtMs || 0);
        if (exp > 0 && exp <= now) continue;
        const prev = byId.get(id);
        const item: GlobalInboxNotification = {
          id,
          uid: String(raw.uid || authUser.uid),
          actorUid: raw.actorUid ? String(raw.actorUid) : undefined,
          category: VALID_CATEGORIES.has(raw.category as NexusNotificationCategory)
            ? (raw.category as NexusNotificationCategory)
            : 'account',
          eventType: String(raw.eventType || 'event'),
          title: String(raw.title || 'Notification'),
          message: String(raw.message || ''),
          details: raw.details ? String(raw.details) : undefined,
          priority: VALID_PRIORITIES.has(raw.priority as NotificationPriority)
            ? (raw.priority as NotificationPriority)
            : 'normal',
          read: Boolean(raw.read || prev?.read),
          readAtMs: Number(raw.readAtMs || prev?.readAtMs || 0) || undefined,
          destination: (raw.destination as NexusNotificationDestination) || prev?.destination,
          metadata: (raw.metadata as Record<string, string | number | boolean>) || prev?.metadata,
          pushDeliveredCount: Number(raw.pushDeliveredCount ?? prev?.pushDeliveredCount ?? 0),
          createdAtMs: Number(raw.createdAtMs || prev?.createdAtMs || now),
          expiresAtMs: exp || prev?.expiresAtMs,
          source: 'inbox',
        };
        byId.set(id, item);
      }

      const allSorted = Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
      const unreadCount = allSorted.filter((i) => !i.read).length;

      let filtered = allSorted;
      if (categoryFilter && categoryFilter !== 'all') {
        filtered = filtered.filter((i) => i.category === categoryFilter);
      }
      if (beforeMs > 0) {
        filtered = filtered.filter((i) => i.createdAtMs < beforeMs);
      }

      const pageItems = filtered.slice(0, limitNum);
      res.json({
        ok: true,
        items: pageItems,
        unreadCount,
        totalCount: allSorted.length,
        hasMore: filtered.length > limitNum,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized inbox access.',
      });
    }
  });

  // 3. Emit verified client-triggered Global Notification event
  //    Enforces authorization: non-admins may only emit self events OR peer events in messages/games_rewards
  app.post('/api/notifications/event', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        targetUid?: string;
        category?: NexusNotificationCategory;
        eventType?: string;
        title?: string;
        message?: string;
        details?: string;
        priority?: NotificationPriority;
        destination?: NexusNotificationDestination;
        dedupeKey?: string;
        metadata?: Record<string, string | number | boolean>;
      };

      const targetUid = String(body.targetUid || authUser.uid).trim();
      const category = VALID_CATEGORIES.has(body.category as NexusNotificationCategory)
        ? (body.category as NexusNotificationCategory)
        : 'account';

      if (targetUid !== authUser.uid) {
        const isPeerSocialCategory = category === 'messages' || category === 'games_rewards';
        if (!isPeerSocialCategory) {
          const isAdmin = await verifyNotificationAdmin(authUser.uid, authUser.email, idToken);
          if (!isAdmin) {
            res.status(403).json({
              ok: false,
              error: 'Forbidden: Cannot emit privileged notification events for another user.',
            });
            return;
          }
        }
      }

      const title = String(body.title || '').trim();
      const message = String(body.message || '').trim();
      if (!title || !message) {
        res.status(400).json({ ok: false, error: 'Missing notification title or message.' });
        return;
      }

      const out = await dispatchGlobalNotificationEvent({
        targetUid,
        actorUid: authUser.uid,
        category,
        eventType: String(body.eventType || 'client_event'),
        title,
        message,
        details: body.details,
        priority: body.priority,
        destination: body.destination,
        dedupeKey: body.dedupeKey,
        metadata: body.metadata,
        idToken,
      });
      res.json(out);
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to emit notification event.',
      });
    }
  });

  // 4. Inbox management actions (mark_read, mark_unread, mark_all_read, delete, clear_all, cleanup_expired)
  app.post('/api/notifications/inbox/action', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        action?: 'mark_read' | 'mark_unread' | 'mark_all_read' | 'delete' | 'clear_all' | 'cleanup_expired';
        notifIds?: string[];
      };

      const action = body.action;
      if (!action) {
        res.status(400).json({ ok: false, error: 'Missing inbox action.' });
        return;
      }

      const store = loadStore();
      const list = store.userInboxes[authUser.uid] || [];
      const token = await resolveFsToken(idToken);
      const now = Date.now();
      const targetIds = Array.isArray(body.notifIds)
        ? body.notifIds.map((x) => String(x).trim()).filter(Boolean)
        : [];
      const idSet = new Set(targetIds);

      if (action === 'mark_read' || action === 'mark_unread') {
        const readVal = action === 'mark_read';
        store.userInboxes[authUser.uid] = list.map((it) =>
          idSet.has(it.id)
            ? { ...it, read: readVal, readAtMs: readVal ? now : 0 }
            : it
        );
        saveStore(store);
        if (token && targetIds.length > 0) {
          await Promise.all(
            targetIds.slice(0, 30).map((id) =>
              fsPatchDoc(
                `user_inbox_notifications/${authUser.uid}/items/${id}`,
                { read: readVal, readAtMs: readVal ? now : 0 },
                token
              ).catch(() => false)
            )
          );
        }
        res.json({ ok: true, updated: targetIds.length });
        return;
      }

      if (action === 'mark_all_read') {
        store.userInboxes[authUser.uid] = list.map((it) => ({
          ...it,
          read: true,
          readAtMs: it.readAtMs || now,
        }));
        saveStore(store);
        res.json({ ok: true, updated: list.length });
        return;
      }

      if (action === 'delete') {
        store.userInboxes[authUser.uid] = list.filter((it) => !idSet.has(it.id));
        saveStore(store);
        if (token && targetIds.length > 0) {
          await Promise.all(
            targetIds.slice(0, 30).map((id) =>
              fsDeleteDoc(`user_inbox_notifications/${authUser.uid}/items/${id}`, token).catch(() => false)
            )
          );
        }
        res.json({ ok: true, deleted: targetIds.length });
        return;
      }

      if (action === 'clear_all') {
        const oldIds = list.map((x) => x.id);
        store.userInboxes[authUser.uid] = [];
        saveStore(store);
        if (token && oldIds.length > 0) {
          await Promise.all(
            oldIds.slice(0, 40).map((id) =>
              fsDeleteDoc(`user_inbox_notifications/${authUser.uid}/items/${id}`, token).catch(() => false)
            )
          );
        }
        res.json({ ok: true, cleared: oldIds.length });
        return;
      }

      if (action === 'cleanup_expired') {
        const before = list.length;
        const kept = list.filter((it) => !it.expiresAtMs || it.expiresAtMs > now);
        store.userInboxes[authUser.uid] = kept;
        saveStore(store);
        res.json({ ok: true, removed: before - kept.length });
        return;
      }

      res.status(400).json({ ok: false, error: 'Unsupported inbox action.' });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update notifications.',
      });
    }
  });

  // 5. Admin Control Center: GET full configuration, templates, delivery logs & push summary
  app.get('/api/admin/notifications/control', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const ok = await verifyNotificationAdmin(authUser.uid, authUser.email, idToken);
      if (!ok) {
        res.status(403).json({ ok: false, error: 'Forbidden: Administrator privileges required.' });
        return;
      }

      const config = await getGlobalNotificationConfig(idToken);
      const store = loadStore();
      const token = await resolveFsToken(idToken);
      const fsLogs = token ? await fsListCollection('notification_delivery_logs', token, 100) : [];

      const logsById = new Map<string, NotificationDeliveryLog>();
      for (const l of store.deliveryLogs) {
        if (l && l.logId) logsById.set(l.logId, l);
      }
      for (const raw of fsLogs) {
        const logId = String(raw.logId || '').trim();
        if (!logId || logsById.has(logId)) continue;
        logsById.set(logId, {
          logId,
          notifId: raw.notifId ? String(raw.notifId) : undefined,
          category: VALID_CATEGORIES.has(raw.category as NexusNotificationCategory)
            ? (raw.category as NexusNotificationCategory)
            : 'admin',
          eventType: String(raw.eventType || 'event'),
          title: String(raw.title || 'Notification'),
          priority: VALID_PRIORITIES.has(raw.priority as NotificationPriority)
            ? (raw.priority as NotificationPriority)
            : 'normal',
          targetMode:
            raw.targetMode === 'all' || raw.targetMode === 'selected' ? raw.targetMode : 'single',
          targetedUsers: Number(raw.targetedUsers || 0),
          targetedDevices: Number(raw.targetedDevices || 0),
          deliveredDevices: Number(raw.deliveredDevices || 0),
          failedDevices: Number(raw.failedDevices || 0),
          expiredRemoved: Number(raw.expiredRemoved || 0),
          status:
            raw.status === 'delivered' ||
            raw.status === 'partial' ||
            raw.status === 'in_app_only' ||
            raw.status === 'failed' ||
            raw.status === 'skipped_disabled'
              ? raw.status
              : 'in_app_only',
          createdAtMs: Number(raw.createdAtMs || 0),
          triggeredByUid: raw.triggeredByUid
            ? String(raw.triggeredByUid)
            : raw.actorUid
              ? String(raw.actorUid)
              : undefined,
        });
      }

      const logs = Array.from(logsById.values())
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 120);

      const pushSummary = getRegisteredPushSummary();
      res.json({
        ok: true,
        config,
        deliveryLogs: logs,
        pushStats: {
          registeredUsers: pushSummary.userUids.length,
          registeredDevices: pushSummary.totalDevices,
        },
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized admin control query.',
      });
    }
  });

  // 6. Admin Control Center: Save category toggles, retention policy & templates
  app.post('/api/admin/notifications/control', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const ok = await verifyNotificationAdmin(authUser.uid, authUser.email, idToken);
      if (!ok) {
        res.status(403).json({ ok: false, error: 'Forbidden: Administrator privileges required.' });
        return;
      }

      const body = (req.body || {}) as Partial<GlobalNotificationControlConfig>;
      const saved = await saveGlobalNotificationConfig({
        config: body,
        adminUid: authUser.uid,
        adminEmail: authUser.email,
        idToken,
      });
      res.json({ ok: true, config: saved });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save notification control config.',
      });
    }
  });
}
