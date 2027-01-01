import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { debitBankForSubscription } from './serverBank.ts';
import { dispatchGlobalNotificationEvent } from './serverGlobalNotifications.ts';
import { resolveCallerAdminHierarchy } from './serverAdminHierarchy.ts';
import { getActiveTransferredOwnerEmail } from './serverAppTransfer.ts';
import {
  buildPurchasedTermsSnapshot,
  DEFAULT_FEATURE_ACCESS_POLICIES,
  evaluateAllEntitlements,
  normalizeAccessPolicies,
  resolveEffectiveBadge,
  type BadgeLifecycleStatus,
  type FeatureAccessPolicy,
  type PurchasedTermsSnapshot,
} from './serverEntitlements.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

const BILLING_CACHE_FILE = getServerDataFilePath('.billing-store.json', __dirname);
const PRIMARY_SUPER_ADMIN_EMAILS = new Set(['ankoncosta65@gmail.com', 'warkmail2026@gmail.com']);

export type SubscriptionPlanId = 'free' | 'blue_badge' | 'paid' | 'vip' | (string & {});
export type PlanPaymentMethod = 'bkash' | 'nagad' | string;
export type PlanBillingCycle = 'monthly' | 'yearly' | 'custom';
export type SubscriptionDurationKey = '7d' | '15d' | '30d' | '90d' | '180d' | '365d' | 'custom';
export type ManualPaymentStatus = 'pending' | 'approved' | 'rejected';

const ALL_DURATION_KEYS: SubscriptionDurationKey[] = ['7d', '15d', '30d', '90d', '180d', '365d', 'custom'];
const DURATION_KEY_DAYS: Record<Exclude<SubscriptionDurationKey, 'custom'>, number> = {
  '7d': 7,
  '15d': 15,
  '30d': 30,
  '90d': 90,
  '180d': 180,
  '365d': 365,
};

export interface PlanFeatureDefinition {
  id: string;
  key: string;
  label: string;
  description: string;
  category: 'messaging' | 'customization' | 'ai' | 'storage' | 'priority' | 'custom';
  enabled: boolean;
  plans: SubscriptionPlanId[];
  badgeText?: string;
  sortOrder: number;
  isSystem?: boolean;
}

export interface PlanTierConfig {
  id: SubscriptionPlanId;
  name: string;
  tagline: string;
  enabled: boolean;
  monthlyPriceBdt: number;
  yearlyPriceBdt: number;
  customPriceBdt: number;
  monthlyDurationDays: number;
  yearlyDurationDays: number;
  customDurationDays: number;
  durationPricesBdt?: Partial<Record<SubscriptionDurationKey, number>>;
  aiTextDailyLimit: number;
  aiTextMonthlyLimit: number;
  aiImageDailyQuota: number;
  badgeLabel?: string;
  highlightLabel?: string;
}

export interface PaymentChannelConfig {
  enabled: boolean;
  accountNumber: string;
  accountType: 'Personal' | 'Merchant' | 'Agent';
  accountTitle: string;
  instructions: string;
  merchantApiEnabled: boolean;
}

export interface CustomPaymentChannelConfig {
  id: string;
  name: string;
  enabled: boolean;
  accountNumber: string;
  accountType: 'Personal' | 'Merchant' | 'Agent' | 'Bank';
  accountTitle: string;
  instructions: string;
  accountLabel?: string;
  accentColor?: string;
}

export interface PlanPaymentGlobalConfig {
  paymentSystemEnabled: boolean;
  preparationNotice: string;
  currencyCode: 'BDT';
  currencySymbol: '৳';
  bkash: PaymentChannelConfig;
  nagad: PaymentChannelConfig;
  customMethods?: CustomPaymentChannelConfig[];
  enabledDurations?: SubscriptionDurationKey[];
  customDurationMinDays?: number;
  customDurationMaxDays?: number;
  plans: Record<SubscriptionPlanId, PlanTierConfig>;
  features: PlanFeatureDefinition[];
  accessPolicies?: Record<string, FeatureAccessPolicy>;
  updatedAtMs: number;
  updatedByUid: string;
}

export interface UserSubscriptionRecord {
  uid: string;
  email?: string;
  displayName?: string;
  avatarUrl?: string;
  planId: SubscriptionPlanId;
  planNameSnapshot?: string;
  status: 'active' | 'expired' | 'revoked' | 'suspended';
  billingCycle: PlanBillingCycle;
  durationKey?: SubscriptionDurationKey;
  agreedPriceBdt?: number;
  agreedDurationDays?: number;
  lockedAtMs?: number;
  startedAtMs: number;
  expiresAtMs: number;
  vipBadge: boolean;
  blueVerified?: boolean;
  verifiedAtMs?: number;
  badgeStatus?: BadgeLifecycleStatus;
  badgeStartedAtMs?: number;
  badgeExpiresAtMs?: number;
  badgePurchaseDateMs?: number;
  badgeSource?: 'subscription' | 'blue_badge_plan' | 'admin_grant';
  badgeSuspendedReason?: string;
  purchasedTermsSnapshot?: PurchasedTermsSnapshot;
  grantedByUid?: string;
  lastPaymentRequestId?: string;
  lastReceiptNumber?: string;
  updatedAtMs: number;
}

export interface ManualPaymentRequestRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  userHandle: string;
  planId: Exclude<SubscriptionPlanId, 'free'>;
  planNameSnapshot?: string;
  billingCycle: PlanBillingCycle;
  durationKey?: SubscriptionDurationKey;
  agreedDurationDays?: number;
  agreedPriceBdt?: number;
  receiptNumber?: string;
  method: PlanPaymentMethod;
  methodLabel?: string;
  senderNumber: string;
  transactionId: string;
  transactionIdNorm: string;
  amountBdt: number;
  paymentDateStr: string;
  note?: string;
  status: ManualPaymentStatus;
  rejectionReason?: string;
  reviewedByUid?: string;
  reviewedByEmail?: string;
  reviewedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PaymentAuditLogRecord {
  id: string;
  action:
    | 'config_updated'
    | 'preparation_toggled'
    | 'payment_submitted'
    | 'payment_approved'
    | 'payment_rejected'
    | 'plan_granted'
    | 'plan_extended'
    | 'plan_revoked'
    | 'plan_expired'
    | 'plan_suspended'
    | 'plan_restored'
    | 'badge_granted'
    | 'badge_revoked'
    | 'badge_suspended'
    | 'badge_restored'
    | 'badge_extended'
    | 'access_policy_updated'
    | 'bank_wallet_paid'
    | 'gateway_checkout_paid';
  actorUid: string;
  actorEmail: string;
  targetUid?: string;
  requestId?: string;
  planId?: SubscriptionPlanId;
  method?: PlanPaymentMethod;
  amountBdt?: number;
  details: string;
  createdAtMs: number;
}

export interface AiUsageQuotaRecord {
  uid: string;
  dayKey: string;
  monthKey: string;
  textToday: number;
  textThisMonth: number;
  imageToday: number;
  updatedAtMs: number;
}

interface BillingLocalStore {
  config: PlanPaymentGlobalConfig;
  subscriptions: Record<string, UserSubscriptionRecord>;
  requests: Record<string, ManualPaymentRequestRecord>;
  txKeys: Record<string, { requestId: string; uid: string; method: PlanPaymentMethod; createdAtMs: number }>;
  auditLogs: PaymentAuditLogRecord[];
  aiQuotas: Record<string, AiUsageQuotaRecord>;
}

export const DEFAULT_PLAN_FEATURES: PlanFeatureDefinition[] = [
  {
    id: 'feat_basic_messaging',
    key: 'basic_messaging',
    label: 'Basic messaging & voice notes',
    description: 'Real-time 1-on-1 chats, voice notes, replies, and receipts.',
    category: 'messaging',
    enabled: true,
    plans: ['free', 'paid', 'vip'],
    sortOrder: 10,
    isSystem: true,
  },
  {
    id: 'feat_group_chat',
    key: 'group_chat',
    label: 'Group & community chats',
    description: 'Create and join group discussions and communities.',
    category: 'messaging',
    enabled: true,
    plans: ['free', 'paid', 'vip'],
    sortOrder: 20,
    isSystem: true,
  },
  {
    id: 'feat_emoji_stickers',
    key: 'emoji_stickers',
    label: 'Emoji & standard stickers',
    description: 'Message reactions, emoji keyboard, and standard stickers.',
    category: 'messaging',
    enabled: true,
    plans: ['free', 'paid', 'vip'],
    sortOrder: 30,
    isSystem: true,
  },
  {
    id: 'feat_basic_profile',
    key: 'basic_profile',
    label: 'Basic profile customization',
    description: 'Avatar, display name, username, and bio.',
    category: 'customization',
    enabled: true,
    plans: ['free', 'paid', 'vip'],
    sortOrder: 40,
    isSystem: true,
  },
  {
    id: 'feat_basic_file_sharing',
    key: 'basic_file_sharing',
    label: 'Basic file & photo sharing',
    description: 'Share standard photos, documents, and locations.',
    category: 'storage',
    enabled: true,
    plans: ['free', 'paid', 'vip'],
    sortOrder: 50,
    isSystem: true,
  },
  {
    id: 'feat_offline_nearby',
    key: 'offline_nearby',
    label: 'Offline Nearby Chat',
    description: 'Bluetooth & Wi-Fi Direct peer messaging where supported.',
    category: 'messaging',
    enabled: true,
    plans: ['free', 'paid', 'vip'],
    sortOrder: 60,
    isSystem: true,
  },
  {
    id: 'feat_basic_ai_companion',
    key: 'basic_ai_companion',
    label: 'Basic AI Companion access',
    description: 'Smart chat assistance and AI replies within Free daily quota.',
    category: 'ai',
    enabled: true,
    plans: ['free', 'paid', 'vip'],
    sortOrder: 70,
    isSystem: true,
  },
  {
    id: 'feat_blue_verified_badge',
    key: 'blue_verified_badge',
    label: 'Blue Verified Badge & Verified Profile',
    description: 'Official circular blue verified checkmark next to your name across profiles, chats, groups, and search.',
    category: 'priority',
    enabled: true,
    plans: ['blue_badge', 'paid', 'vip'],
    badgeText: 'Verified',
    sortOrder: 75,
    isSystem: true,
  },
  {
    id: 'feat_premium_themes',
    key: 'premium_themes',
    label: 'Exclusive chat backgrounds, gradients & patterns',
    description: 'Unlock curated chat wallpapers, gradient presets, and custom background patterns.',
    category: 'customization',
    enabled: true,
    plans: ['paid', 'vip'],
    badgeText: 'Paid+',
    sortOrder: 80,
    isSystem: true,
  },
  {
    id: 'feat_premium_frames',
    key: 'premium_frames_animations',
    label: 'Premium profile frames, themes & animations',
    description: 'Stand out with animated profile rings, premium theme accents, and sleek UI effects.',
    category: 'customization',
    enabled: true,
    plans: ['paid', 'vip'],
    sortOrder: 85,
    isSystem: true,
  },
  {
    id: 'feat_advanced_profile',
    key: 'advanced_profile',
    label: 'Advanced profile customization',
    description: 'Profile banners, rich bio links, and custom accent frames.',
    category: 'customization',
    enabled: true,
    plans: ['paid', 'vip'],
    sortOrder: 90,
    isSystem: true,
  },
  {
    id: 'feat_exclusive_stickers',
    key: 'exclusive_stickers',
    label: 'Exclusive sticker packs',
    description: 'Custom animated sticker studio and exclusive sticker packs.',
    category: 'customization',
    enabled: true,
    plans: ['paid', 'vip'],
    sortOrder: 100,
    isSystem: true,
  },
  {
    id: 'feat_extra_ai_usage',
    key: 'extra_ai_companion',
    label: 'Expanded AI Companion quota',
    description: 'Higher daily and monthly AI text & reply assistant limits.',
    category: 'ai',
    enabled: true,
    plans: ['paid', 'vip'],
    sortOrder: 110,
    isSystem: true,
  },
  {
    id: 'feat_ai_image_quota',
    key: 'ai_image_quota',
    label: 'AI image generation quota',
    description: 'Daily quota for AI image understanding & creative generation.',
    category: 'ai',
    enabled: true,
    plans: ['paid', 'vip'],
    sortOrder: 120,
    isSystem: true,
  },
  {
    id: 'feat_advanced_chat_custom',
    key: 'advanced_chat_custom',
    label: 'Advanced chat customization',
    description: 'Per-chat colors, custom double-tap reactions, and typography controls.',
    category: 'customization',
    enabled: true,
    plans: ['paid', 'vip'],
    sortOrder: 130,
    isSystem: true,
  },
  {
    id: 'feat_enhanced_backup',
    key: 'enhanced_backup',
    label: 'Enhanced backup options',
    description: 'Priority encrypted JSON & cloud backup exports.',
    category: 'storage',
    enabled: true,
    plans: ['paid', 'vip'],
    sortOrder: 140,
    isSystem: true,
  },
  {
    id: 'feat_advanced_security',
    key: 'advanced_account_security',
    label: 'Additional account security options',
    description: 'Enhanced login protection, passkey guard, and extra account verification shields.',
    category: 'priority',
    enabled: true,
    plans: ['paid', 'vip'],
    sortOrder: 145,
    isSystem: true,
  },
  {
    id: 'feat_vip_badge',
    key: 'vip_badge',
    label: 'VIP Crown Badge on Profile & Chats',
    description: 'Distinctive metallic VIP badge alongside your Blue Verified checkmark.',
    category: 'priority',
    enabled: true,
    plans: ['vip'],
    badgeText: 'VIP',
    sortOrder: 150,
    isSystem: true,
  },
  {
    id: 'feat_vip_effects',
    key: 'vip_themes_effects',
    label: 'VIP animated effects & themes',
    description: 'Signature hologram effects, ambient particles, and VIP themes.',
    category: 'customization',
    enabled: true,
    plans: ['vip'],
    badgeText: 'VIP',
    sortOrder: 160,
    isSystem: true,
  },
  {
    id: 'feat_priority_ai',
    key: 'priority_ai_access',
    label: 'Priority / Unlimited AI & highest image quota',
    description: 'Unlimited AI Companion text & maximum daily AI image allowance.',
    category: 'ai',
    enabled: true,
    plans: ['vip'],
    badgeText: 'VIP',
    sortOrder: 170,
    isSystem: true,
  },
  {
    id: 'feat_priority_support',
    key: 'priority_support',
    label: 'Priority NEXUS Support access',
    description: 'Fast-tracked tickets and VIP priority indicator for support agents.',
    category: 'priority',
    enabled: true,
    plans: ['vip'],
    badgeText: 'VIP',
    sortOrder: 180,
    isSystem: true,
  },
  {
    id: 'feat_large_uploads',
    key: 'large_file_uploads',
    label: 'Extended file upload & media limits',
    description: 'Higher file attachment allowance and priority media delivery.',
    category: 'storage',
    enabled: true,
    plans: ['vip'],
    sortOrder: 190,
    isSystem: true,
  },
  {
    id: 'feat_early_access',
    key: 'early_access_features',
    label: 'Early access to upcoming features',
    description: 'First access to newly launched NEXUS Pro tools and capabilities.',
    category: 'priority',
    enabled: true,
    plans: ['vip'],
    sortOrder: 200,
    isSystem: true,
  },
];

export const DEFAULT_PLAN_PAYMENT_CONFIG: PlanPaymentGlobalConfig = {
  paymentSystemEnabled: false, // Preparation Mode ON by default
  preparationNotice:
    'Plans & manual bKash / Nagad payments are currently in Preparation Mode while Super Admin finalizes official payment details.',
  currencyCode: 'BDT',
  currencySymbol: '৳',
  bkash: {
    enabled: true,
    accountNumber: '',
    accountType: 'Personal',
    accountTitle: 'NEXUS CHAT PRO',
    instructions:
      'Open bKash App -> Send Money (or Payment if Merchant) to the official number above, then submit your sender number and Transaction ID.',
    merchantApiEnabled: false,
  },
  nagad: {
    enabled: true,
    accountNumber: '',
    accountType: 'Personal',
    accountTitle: 'NEXUS CHAT PRO',
    instructions:
      'Open Nagad App -> Send Money (or Merchant Pay) to the official number above, then submit your sender number and Transaction ID.',
    merchantApiEnabled: false,
  },
  customMethods: [],
  plans: {
    free: {
      id: 'free',
      name: 'Free',
      tagline: 'Core messaging, groups, and hybrid offline chat at ৳0.',
      enabled: true,
      monthlyPriceBdt: 0,
      yearlyPriceBdt: 0,
      customPriceBdt: 0,
      monthlyDurationDays: 30,
      yearlyDurationDays: 365,
      customDurationDays: 15,
      aiTextDailyLimit: 25,
      aiTextMonthlyLimit: 300,
      aiImageDailyQuota: 2,
      badgeLabel: 'Starter',
    },
    blue_badge: {
      id: 'blue_badge',
      name: 'Blue Badge',
      tagline: 'Official Facebook-style Blue Verified Badge with direct verification activation.',
      enabled: true,
      monthlyPriceBdt: 299,
      yearlyPriceBdt: 2990,
      customPriceBdt: 150,
      monthlyDurationDays: 30,
      yearlyDurationDays: 365,
      customDurationDays: 15,
      aiTextDailyLimit: 100,
      aiTextMonthlyLimit: 2000,
      aiImageDailyQuota: 10,
      badgeLabel: 'Verified',
      highlightLabel: 'Official',
    },
    paid: {
      id: 'paid',
      name: 'Paid',
      tagline: 'Premium themes, exclusive stickers, enhanced backups & extra AI.',
      enabled: true,
      monthlyPriceBdt: 199,
      yearlyPriceBdt: 1990,
      customPriceBdt: 110,
      monthlyDurationDays: 30,
      yearlyDurationDays: 365,
      customDurationDays: 15,
      aiTextDailyLimit: 150,
      aiTextMonthlyLimit: 3000,
      aiImageDailyQuota: 15,
      badgeLabel: 'Plus',
      highlightLabel: 'Popular',
    },
    vip: {
      id: 'vip',
      name: 'VIP',
      tagline: 'VIP Crown badge, unlimited AI Companion, VIP effects & priority support.',
      enabled: true,
      monthlyPriceBdt: 499,
      yearlyPriceBdt: 4990,
      customPriceBdt: 269,
      monthlyDurationDays: 30,
      yearlyDurationDays: 365,
      customDurationDays: 15,
      aiTextDailyLimit: -1,
      aiTextMonthlyLimit: -1,
      aiImageDailyQuota: 60,
      badgeLabel: 'VIP',
      highlightLabel: 'Best Value',
    },
  },
  features: DEFAULT_PLAN_FEATURES,
  updatedAtMs: 0,
  updatedByUid: 'system',
};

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

interface FsWrite {
  update?: {
    name: string;
    fields: Record<string, FsValue>;
  };
  updateMask?: { fieldPaths: string[] };
  updateTransforms?: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }>;
  currentDocument?: { exists: boolean };
}

function cloneDefaultConfig(): PlanPaymentGlobalConfig {
  return JSON.parse(JSON.stringify(DEFAULT_PLAN_PAYMENT_CONFIG)) as PlanPaymentGlobalConfig;
}

function loadStore(): BillingLocalStore {
  try {
    if (fs.existsSync(BILLING_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BILLING_CACHE_FILE, 'utf8')) as Partial<BillingLocalStore>;
      return {
        config: normalizeConfig(parsed.config),
        subscriptions: parsed.subscriptions || {},
        requests: parsed.requests || {},
        txKeys: parsed.txKeys || {},
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs.slice(-300) : [],
        aiQuotas: parsed.aiQuotas || {},
      };
    }
  } catch {
    // Fallback to clean store
  }
  return {
    config: cloneDefaultConfig(),
    subscriptions: {},
    requests: {},
    txKeys: {},
    auditLogs: [],
    aiQuotas: {},
  };
}

function saveStore(store: BillingLocalStore): void {
  try {
    fs.writeFileSync(
      BILLING_CACHE_FILE,
      JSON.stringify(
        {
          ...store,
          auditLogs: store.auditLogs.slice(-300),
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // Non-fatal on ephemeral filesystems
  }
}

function getBearerToken(authHeader?: string): string {
  const raw = String(authHeader || '').trim();
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw;
}

function getFsDbRoot(): string {
  const cfg = readFirebaseAppletConfig(__dirname);
  const projectId = cfg?.projectId;
  if (!projectId) {
    throw new Error('Firebase project configuration is missing.');
  }
  const dbId = cfg?.firestoreDatabaseId || '(default)';
  return `projects/${projectId}/databases/${dbId}`;
}

function getFsDocsBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/${getFsDbRoot()}/documents`;
}

function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return val.length > 0
      ? { arrayValue: { values: val.map((v) => toFsValue(v)) } }
      : { arrayValue: {} };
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

function extractFsErrorMessage(rawText: string, status: number, fallback: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return `${fallback} (${status})`;
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: string; status?: string } };
    const msg = parsed?.error?.message?.trim();
    if (msg) {
      if (msg.toLowerCase().includes('missing or insufficient permissions')) {
        return 'Firestore permission denied. Confirm your signed-in email is verified and registered as an active administrator.';
      }
      return msg.slice(0, 300);
    }
  } catch {
    // Not JSON
  }
  return trimmed.slice(0, 300) || `${fallback} (${status})`;
}

function toFsFields(obj: Record<string, unknown>): Record<string, FsValue> {
  const out: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = toFsValue(v);
    }
  }
  return out;
}

function parseFsValue(v?: FsValue): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return Date.parse(v.timestampValue) || 0;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map((x) => parseFsValue(x));
  if ('mapValue' in v) {
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(v.mapValue.fields || {})) {
      out[k] = parseFsValue(fv);
    }
    return out;
  }
  return undefined;
}

const FS_READ_TIMEOUT_MS = 4500;
const FS_WRITE_TIMEOUT_MS = 8000;
const LIVE_CONFIG_CACHE_TTL_MS = 30_000;
const PUBLIC_BADGES_CACHE_TTL_MS = 20_000;

let liveConfigCache: { config: PlanPaymentGlobalConfig; fetchedAtMs: number } | null = null;
let publicBadgesCache: { docs: Array<Record<string, unknown>>; fetchedAtMs: number } | null = null;

function invalidateBillingReadCaches(): void {
  liveConfigCache = null;
  publicBadgesCache = null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = FS_READ_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function parseFsDoc(doc?: FsDocument | null): Record<string, unknown> | null {
  if (!doc || !doc.fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = parseFsValue(v);
  }
  return out;
}

async function fetchFsDocDetailed(
  docPath: string,
  idToken: string
): Promise<{ data: Record<string, unknown> | null; status: number; error?: string }> {
  try {
    const res = await fetchWithTimeout(
      `${getFsDocsBaseUrl()}/${docPath}`,
      {
        headers: { Authorization: `Bearer ${idToken}` },
      },
      FS_READ_TIMEOUT_MS
    );
    if (res.status === 404) return { data: null, status: 404 };
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        data: null,
        status: res.status,
        error: extractFsErrorMessage(text, res.status, `Firestore read failed for ${docPath}`),
      };
    }
    const json = (await res.json()) as FsDocument;
    return { data: parseFsDoc(json), status: res.status };
  } catch (err) {
    return {
      data: null,
      status: 503,
      error: err instanceof Error ? err.message : 'Firestore network error',
    };
  }
}

async function fetchFsDoc(docPath: string, idToken: string): Promise<Record<string, unknown> | null> {
  const result = await fetchFsDocDetailed(docPath, idToken);
  return result.data;
}

async function listFsCollectionDetailed(
  collectionName: string,
  idToken: string,
  pageSize = 200
): Promise<{ docs: Array<Record<string, unknown>>; status: number; error?: string }> {
  try {
    const res = await fetchWithTimeout(
      `${getFsDocsBaseUrl()}/${collectionName}?pageSize=${pageSize}`,
      {
        headers: { Authorization: `Bearer ${idToken}` },
      },
      FS_READ_TIMEOUT_MS
    );
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        docs: [],
        status: res.status,
        error: extractFsErrorMessage(text, res.status, `Firestore list failed for ${collectionName}`),
      };
    }
    const json = (await res.json()) as { documents?: FsDocument[] };
    return {
      docs: (json.documents || []).map((d) => parseFsDoc(d)).filter(Boolean) as Array<Record<string, unknown>>,
      status: res.status,
    };
  } catch (err) {
    return {
      docs: [],
      status: 503,
      error: err instanceof Error ? err.message : 'Firestore network error',
    };
  }
}

async function listFsCollection(collectionName: string, idToken: string, pageSize = 200): Promise<Array<Record<string, unknown>>> {
  const result = await listFsCollectionDetailed(collectionName, idToken, pageSize);
  return result.docs;
}

async function queryFsByUid(collectionName: string, uid: string, idToken: string): Promise<Array<Record<string, unknown>>> {
  try {
    const res = await fetchWithTimeout(
      `${getFsDocsBaseUrl()}:runQuery`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: collectionName }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'uid' },
                op: 'EQUAL',
                value: { stringValue: uid },
              },
            },
            limit: 50,
          },
        }),
      },
      FS_READ_TIMEOUT_MS
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{ document?: FsDocument }>;
    return rows.map((r) => parseFsDoc(r.document)).filter(Boolean) as Array<Record<string, unknown>>;
  } catch {
    return [];
  }
}

export async function commitFsWrites(
  writes: FsWrite[],
  idToken: string
): Promise<{ ok: boolean; status: number; alreadyExists?: boolean; error?: string }> {
  try {
    const res = await fetchWithTimeout(
      `${getFsDocsBaseUrl()}:commit`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes }),
      },
      FS_WRITE_TIMEOUT_MS
    );
    if (res.ok) {
      invalidateBillingReadCaches();
      return { ok: true, status: res.status };
    }
    const text = await res.text().catch(() => '');
    const lower = text.toLowerCase();
    const alreadyExists =
      res.status === 409 ||
      lower.includes('already_exists') ||
      lower.includes('already exists') ||
      (lower.includes('failed_precondition') && lower.includes('exists'));
    return {
      ok: false,
      status: res.status,
      alreadyExists,
      error: extractFsErrorMessage(text, res.status, 'Firestore commit failed'),
    };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      error: err instanceof Error ? err.message : 'Firestore network error',
    };
  }
}

export async function isAuthorizedAdmin(uid: string, email: string | undefined, idToken: string): Promise<boolean> {
  const emailLower = String(email || '').trim().toLowerCase();
  if (emailLower && (PRIMARY_SUPER_ADMIN_EMAILS.has(emailLower) || emailLower === 'warkmail2026@gmail.com')) return true;
  const transferredOwnerEmail = getActiveTransferredOwnerEmail();
  if (emailLower && transferredOwnerEmail && emailLower === transferredOwnerEmail) return true;
  const hierarchyRec = await resolveCallerAdminHierarchy(uid, emailLower, idToken).catch(() => null);
  if (hierarchyRec && hierarchyRec.active) return true;
  const adminDoc = await fetchFsDoc(`admins/${uid}`, idToken);
  if (
    adminDoc &&
    adminDoc.active === true &&
    typeof adminDoc.role === 'string' &&
    ['super_admin', 'main_super_admin', 'vice_super_admin', 'admin', 'moderator', 'support', 'analyst'].includes(adminDoc.role)
  ) {
    return true;
  }
  return false;
}

function normalizeChannel(raw: unknown, fallback: PaymentChannelConfig): PaymentChannelConfig {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const accType =
    r.accountType === 'Merchant' || r.accountType === 'Agent' ? r.accountType : 'Personal';
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : fallback.enabled,
    accountNumber: typeof r.accountNumber === 'string' ? r.accountNumber.trim().slice(0, 24) : fallback.accountNumber,
    accountType: accType,
    accountTitle: typeof r.accountTitle === 'string' ? r.accountTitle.trim().slice(0, 60) : fallback.accountTitle,
    instructions: typeof r.instructions === 'string' ? r.instructions.trim().slice(0, 400) : fallback.instructions,
    // Keep merchant API strictly disabled until genuine official server credentials exist
    merchantApiEnabled: false,
  };
}

function normalizePlanTier(raw: unknown, fallback: PlanTierConfig): PlanTierConfig {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const num = (v: unknown, def: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : def;
  };
  const rawDurPrices =
    r.durationPricesBdt && typeof r.durationPricesBdt === 'object'
      ? (r.durationPricesBdt as Record<string, unknown>)
      : {};
  const durationPricesBdt: Partial<Record<SubscriptionDurationKey, number>> = {};
  if (fallback.id !== 'free') {
    for (const dk of ALL_DURATION_KEYS) {
      const val = Number(rawDurPrices[dk]);
      if (Number.isFinite(val) && val >= 0 && val <= 500000) {
        durationPricesBdt[dk] = Math.round(val);
      }
    }
  }
  return {
    id: fallback.id,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 32) : fallback.name,
    tagline: typeof r.tagline === 'string' ? r.tagline.trim().slice(0, 140) : fallback.tagline,
    enabled: fallback.id === 'free' ? true : typeof r.enabled === 'boolean' ? r.enabled : fallback.enabled,
    monthlyPriceBdt: fallback.id === 'free' ? 0 : num(r.monthlyPriceBdt, fallback.monthlyPriceBdt, 0, 500000),
    yearlyPriceBdt: fallback.id === 'free' ? 0 : num(r.yearlyPriceBdt, fallback.yearlyPriceBdt, 0, 500000),
    customPriceBdt: fallback.id === 'free' ? 0 : num(r.customPriceBdt, fallback.customPriceBdt, 0, 500000),
    monthlyDurationDays: num(r.monthlyDurationDays, fallback.monthlyDurationDays, 1, 3650),
    yearlyDurationDays: num(r.yearlyDurationDays, fallback.yearlyDurationDays, 1, 3650),
    customDurationDays: num(r.customDurationDays, fallback.customDurationDays, 1, 3650),
    durationPricesBdt,
    aiTextDailyLimit: num(r.aiTextDailyLimit, fallback.aiTextDailyLimit, -1, 100000),
    aiTextMonthlyLimit: num(r.aiTextMonthlyLimit, fallback.aiTextMonthlyLimit, -1, 1000000),
    aiImageDailyQuota: num(r.aiImageDailyQuota, fallback.aiImageDailyQuota, -1, 10000),
    badgeLabel: typeof r.badgeLabel === 'string' ? r.badgeLabel.trim().slice(0, 24) : fallback.badgeLabel || '',
    highlightLabel: typeof r.highlightLabel === 'string' ? r.highlightLabel.trim().slice(0, 24) : fallback.highlightLabel || '',
  };
}

function normalizeCustomMethods(raw: unknown): CustomPaymentChannelConfig[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomPaymentChannelConfig[] = [];
  const seenIds = new Set<string>(['bkash', 'nagad']);
  for (let i = 0; i < Math.min(raw.length, 12); i++) {
    const item = raw[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const rawId = String(item.id || item.name || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 28);
    const id = rawId.length >= 2 ? rawId : `method_${i + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const name = String(item.name || id).trim().slice(0, 40);
    if (!name) continue;
    const accType: CustomPaymentChannelConfig['accountType'] =
      item.accountType === 'Merchant' ||
      item.accountType === 'Agent' ||
      item.accountType === 'Bank'
        ? item.accountType
        : 'Personal';
    const accent =
      typeof item.accentColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(item.accentColor.trim())
        ? item.accentColor.trim()
        : '#1877F2';
    out.push({
      id,
      name,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
      accountNumber:
        typeof item.accountNumber === 'string' ? item.accountNumber.trim().slice(0, 64) : '',
      accountType: accType,
      accountTitle:
        typeof item.accountTitle === 'string' && item.accountTitle.trim()
          ? item.accountTitle.trim().slice(0, 60)
          : 'NEXUS CHAT PRO',
      instructions:
        typeof item.instructions === 'string' ? item.instructions.trim().slice(0, 400) : '',
      accountLabel:
        typeof item.accountLabel === 'string' && item.accountLabel.trim()
          ? item.accountLabel.trim().slice(0, 48)
          : 'Sender Account / Number',
      accentColor: accent,
    });
  }
  return out;
}

function resolveChannelMeta(
  cfg: PlanPaymentGlobalConfig,
  method: string
): {
  id: string;
  name: string;
  enabled: boolean;
  accountNumber: string;
  accountType: string;
  accountTitle: string;
  instructions: string;
  isBuiltinBdMobile: boolean;
} | null {
  if (method === 'bkash') {
    return {
      id: 'bkash',
      name: 'bKash',
      enabled: cfg.bkash.enabled,
      accountNumber: cfg.bkash.accountNumber,
      accountType: cfg.bkash.accountType,
      accountTitle: cfg.bkash.accountTitle,
      instructions: cfg.bkash.instructions,
      isBuiltinBdMobile: true,
    };
  }
  if (method === 'nagad') {
    return {
      id: 'nagad',
      name: 'Nagad',
      enabled: cfg.nagad.enabled,
      accountNumber: cfg.nagad.accountNumber,
      accountType: cfg.nagad.accountType,
      accountTitle: cfg.nagad.accountTitle,
      instructions: cfg.nagad.instructions,
      isBuiltinBdMobile: true,
    };
  }
  const found = (cfg.customMethods || []).find((m) => m.id === method);
  if (!found) return null;
  return {
    id: found.id,
    name: found.name,
    enabled: found.enabled,
    accountNumber: found.accountNumber,
    accountType: found.accountType,
    accountTitle: found.accountTitle,
    instructions: found.instructions,
    isBuiltinBdMobile: false,
  };
}

function normalizeFeatures(raw: unknown): PlanFeatureDefinition[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_PLAN_FEATURES.map((f) => ({ ...f, plans: [...f.plans] }));
  }
  const cleaned: PlanFeatureDefinition[] = [];
  const seenKeys = new Set<string>();
  for (let i = 0; i < Math.min(raw.length, 80); i++) {
    const item = raw[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const rawKey = String(item.key || item.id || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 48);
    if (!rawKey || seenKeys.has(rawKey)) continue;
    seenKeys.add(rawKey);
    const label = String(item.label || rawKey).trim().slice(0, 80);
    if (!label) continue;
    const plansRaw = Array.isArray(item.plans) ? item.plans : [];
    const plans: SubscriptionPlanId[] = [];
    if (plansRaw.includes('free')) plans.push('free');
    if (plansRaw.includes('blue_badge')) plans.push('blue_badge');
    if (plansRaw.includes('paid')) plans.push('paid');
    if (plansRaw.includes('vip')) plans.push('vip');
    const cat =
      item.category === 'messaging' ||
      item.category === 'customization' ||
      item.category === 'ai' ||
      item.category === 'storage' ||
      item.category === 'priority' ||
      item.category === 'custom'
        ? item.category
        : 'custom';
    cleaned.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `feat_${rawKey}`,
      key: rawKey,
      label,
      description: typeof item.description === 'string' ? item.description.trim().slice(0, 180) : '',
      category: cat,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
      plans,
      badgeText: typeof item.badgeText === 'string' ? item.badgeText.trim().slice(0, 24) : '',
      sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : (i + 1) * 10,
      isSystem: Boolean(item.isSystem),
    });
  }
  // Ensure new core system features (e.g. Blue Verified Badge & Extra Account Security) are seeded if missing
  for (const defFeat of DEFAULT_PLAN_FEATURES) {
    if (
      !seenKeys.has(defFeat.key) &&
      (defFeat.key === 'blue_verified_badge' ||
        defFeat.key === 'premium_frames_animations' ||
        defFeat.key === 'advanced_account_security')
    ) {
      cleaned.push({ ...defFeat, plans: [...defFeat.plans] });
      seenKeys.add(defFeat.key);
    }
  }
  return cleaned.sort((a, b) => a.sortOrder - b.sortOrder);
}

export function normalizeConfig(raw: unknown): PlanPaymentGlobalConfig {
  const def = cloneDefaultConfig();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, unknown>;
  const plansObj = r.plans && typeof r.plans === 'object' ? (r.plans as Record<string, unknown>) : {};
  return {
    paymentSystemEnabled: typeof r.paymentSystemEnabled === 'boolean' ? r.paymentSystemEnabled : false,
    preparationNotice:
      typeof r.preparationNotice === 'string' && r.preparationNotice.trim()
        ? r.preparationNotice.trim().slice(0, 400)
        : def.preparationNotice,
    currencyCode: 'BDT',
    currencySymbol: '৳',
    bkash: normalizeChannel(r.bkash, def.bkash),
    nagad: normalizeChannel(r.nagad, def.nagad),
    customMethods: normalizeCustomMethods(r.customMethods),
    enabledDurations: Array.isArray(r.enabledDurations)
      ? (r.enabledDurations.filter((d) => ALL_DURATION_KEYS.includes(d as SubscriptionDurationKey)) as SubscriptionDurationKey[])
      : [...ALL_DURATION_KEYS],
    customDurationMinDays:
      Number.isFinite(Number(r.customDurationMinDays)) && Number(r.customDurationMinDays) >= 1
        ? Math.min(365, Math.round(Number(r.customDurationMinDays)))
        : 3,
    customDurationMaxDays:
      Number.isFinite(Number(r.customDurationMaxDays)) && Number(r.customDurationMaxDays) >= 7
        ? Math.min(3650, Math.round(Number(r.customDurationMaxDays)))
        : 730,
    plans: (() => {
      const normalizedPlans: Record<string, PlanTierConfig> = {
        free: normalizePlanTier(plansObj.free, def.plans.free),
        blue_badge: normalizePlanTier(plansObj.blue_badge, def.plans.blue_badge),
        paid: normalizePlanTier(plansObj.paid, def.plans.paid),
        vip: normalizePlanTier(plansObj.vip, def.plans.vip),
      };
      for (const [rawKey, rawVal] of Object.entries(plansObj)) {
        const key = String(rawKey || '').trim().toLowerCase();
        if (
          key === 'free' ||
          key === 'blue_badge' ||
          key === 'paid' ||
          key === 'vip' ||
          !/^[a-z0-9_]{2,40}$/.test(key) ||
          !rawVal ||
          typeof rawVal !== 'object'
        ) {
          continue;
        }
        const rv = rawVal as Record<string, unknown>;
        const fallbackCustom: PlanTierConfig = {
          id: key,
          name: typeof rv.name === 'string' && rv.name.trim() ? rv.name.trim().slice(0, 60) : key.replace(/_/g, ' ').toUpperCase(),
          tagline: typeof rv.tagline === 'string' ? rv.tagline.trim().slice(0, 140) : 'Custom membership plan',
          enabled: rv.enabled !== false,
          monthlyPriceBdt: Math.max(0, Number(rv.monthlyPriceBdt) || 199),
          yearlyPriceBdt: Math.max(0, Number(rv.yearlyPriceBdt) || 1990),
          customPriceBdt: Math.max(0, Number(rv.customPriceBdt) || 99),
          monthlyDurationDays: Math.max(1, Number(rv.monthlyDurationDays) || 30),
          yearlyDurationDays: Math.max(1, Number(rv.yearlyDurationDays) || 365),
          customDurationDays: Math.max(1, Number(rv.customDurationDays) || 15),
          aiTextDailyLimit: Math.max(0, Number(rv.aiTextDailyLimit) || 150),
          aiTextMonthlyLimit: Math.max(0, Number(rv.aiTextMonthlyLimit) || 3000),
          aiImageDailyQuota: Math.max(0, Number(rv.aiImageDailyQuota) || 15),
          badgeLabel: typeof rv.badgeLabel === 'string' && rv.badgeLabel.trim() ? rv.badgeLabel.trim().slice(0, 24) : 'PRO',
          highlightLabel: typeof rv.highlightLabel === 'string' ? rv.highlightLabel.trim().slice(0, 40) : undefined,
        };
        const tier = normalizePlanTier(rv, fallbackCustom);
        (tier as unknown as Record<string, unknown>).isCustom = true;
        (tier as unknown as Record<string, unknown>).blueVerified = rv.blueVerified !== false;
        (tier as unknown as Record<string, unknown>).vipBadge = rv.vipBadge === true;
        normalizedPlans[key] = tier;
      }
      return normalizedPlans;
    })(),
    features: normalizeFeatures(r.features),
    accessPolicies: normalizeAccessPolicies(r.accessPolicies),
    updatedAtMs: Number(r.updatedAtMs) || 0,
    updatedByUid: typeof r.updatedByUid === 'string' ? r.updatedByUid : 'system',
  };
}

function getDateKeys(nowMs = Date.now()): { dayKey: string; monthKey: string } {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return {
    dayKey: `${y}-${m}-${day}`,
    monthKey: `${y}-${m}`,
  };
}

function makeFreeSubscription(uid: string): UserSubscriptionRecord {
  return {
    uid,
    planId: 'free',
    status: 'active',
    billingCycle: 'monthly',
    startedAtMs: 0,
    expiresAtMs: 0,
    vipBadge: false,
    blueVerified: false,
    updatedAtMs: Date.now(),
  };
}

function resolveEffectiveSubscription(
  uid: string,
  rawSub: UserSubscriptionRecord | null | undefined,
  nowMs = Date.now()
): { sub: UserSubscriptionRecord; expiredJustNow: boolean } {
  if (!rawSub) {
    return { sub: makeFreeSubscription(uid), expiredJustNow: false };
  }
  const badge = resolveEffectiveBadge(rawSub, nowMs);
  const hasTimedPlan = rawSub.planId !== 'free' && rawSub.expiresAtMs > 0;
  if (rawSub.status === 'active' && hasTimedPlan && rawSub.expiresAtMs <= nowMs) {
    return {
      sub: {
        ...rawSub,
        planId: 'free',
        status: 'expired',
        vipBadge: false,
        blueVerified: badge.active,
        badgeStatus: badge.status,
        badgeExpiresAtMs: badge.expiresAtMs || rawSub.badgeExpiresAtMs || 0,
        updatedAtMs: nowMs,
      },
      expiredJustNow: true,
    };
  }
  if (rawSub.status !== 'active') {
    return {
      sub: {
        ...rawSub,
        planId: rawSub.status === 'suspended' ? rawSub.planId : 'free',
        vipBadge: false,
        blueVerified: badge.active,
        badgeStatus: badge.status,
        badgeExpiresAtMs: badge.expiresAtMs || rawSub.badgeExpiresAtMs || 0,
      },
      expiredJustNow: badge.expiredJustNow,
    };
  }
  return {
    sub: {
      ...rawSub,
      vipBadge: (rawSub.planId === 'vip' || rawSub.vipBadge === true) && rawSub.status === 'active',
      blueVerified: badge.active,
      badgeStatus: badge.status,
      badgeExpiresAtMs: badge.expiresAtMs || rawSub.badgeExpiresAtMs || 0,
    },
    expiredJustNow: badge.expiredJustNow,
  };
}

function resolvePlanPriceAndDays(
  planCfg: PlanTierConfig,
  cycle: PlanBillingCycle,
  durationKey?: SubscriptionDurationKey,
  customDays?: number,
  globalCfg?: PlanPaymentGlobalConfig
): { amountBdt: number; durationDays: number; durationKey: SubscriptionDurationKey } {
  if (planCfg.id === 'free') {
    return { amountBdt: 0, durationDays: 0, durationKey: '30d' };
  }

  const baseMonthly = Math.max(1, planCfg.monthlyPriceBdt || 199);
  const dailyRate = baseMonthly / Math.max(1, planCfg.monthlyDurationDays || 30);

  if (durationKey && ALL_DURATION_KEYS.includes(durationKey)) {
    const customPrices = planCfg.durationPricesBdt || {};
    if (durationKey === 'custom') {
      const minD = globalCfg?.customDurationMinDays ?? 3;
      const maxD = globalCfg?.customDurationMaxDays ?? 730;
      const rawDays = Number(customDays || planCfg.customDurationDays || 15);
      const safeDays = Math.max(minD, Math.min(maxD, Math.round(rawDays)));
      const price =
        typeof customPrices.custom === 'number' && customPrices.custom > 0 && !customDays
          ? customPrices.custom
          : safeDays === planCfg.customDurationDays && planCfg.customPriceBdt > 0
            ? planCfg.customPriceBdt
            : Math.max(1, Math.round(dailyRate * safeDays));
      return { amountBdt: price, durationDays: safeDays, durationKey: 'custom' };
    }
    const presetDays = DURATION_KEY_DAYS[durationKey];
    const override = customPrices[durationKey];
    let price =
      typeof override === 'number' && override > 0
        ? override
        : durationKey === '30d'
          ? planCfg.monthlyPriceBdt
          : durationKey === '365d'
            ? planCfg.yearlyPriceBdt
            : durationKey === '90d'
              ? Math.round(dailyRate * 90 * 0.92)
              : durationKey === '180d'
                ? Math.round(dailyRate * 180 * 0.85)
                : Math.max(1, Math.round(dailyRate * presetDays));
    if (price < 0) price = 0;
    return { amountBdt: price, durationDays: presetDays, durationKey };
  }

  if (cycle === 'yearly') {
    return {
      amountBdt: planCfg.yearlyPriceBdt,
      durationDays: planCfg.yearlyDurationDays,
      durationKey: '365d',
    };
  }
  if (cycle === 'custom') {
    return {
      amountBdt: planCfg.customPriceBdt,
      durationDays: planCfg.customDurationDays,
      durationKey: 'custom',
    };
  }
  return {
    amountBdt: planCfg.monthlyPriceBdt,
    durationDays: planCfg.monthlyDurationDays,
    durationKey: '30d',
  };
}

function normalizeBdPhone(raw: string): string | null {
  const cleaned = String(raw || '').replace(/[\s\-()]/g, '');
  if (/^\+8801[3-9]\d{8}$/.test(cleaned)) return `0${cleaned.slice(4)}`;
  if (/^8801[3-9]\d{8}$/.test(cleaned)) return `0${cleaned.slice(3)}`;
  if (/^01[3-9]\d{8}$/.test(cleaned)) return cleaned;
  return null;
}

function normalizeTxId(raw: string): string | null {
  const cleaned = String(raw || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{4,48}$/.test(cleaned)) return null;
  return cleaned;
}

async function loadLiveConfig(idToken?: string): Promise<PlanPaymentGlobalConfig> {
  const nowMs = Date.now();
  if (liveConfigCache && nowMs - liveConfigCache.fetchedAtMs < LIVE_CONFIG_CACHE_TTL_MS) {
    return liveConfigCache.config;
  }
  const store = loadStore();
  if (idToken) {
    try {
      const remote = await fetchFsDoc('app_config/plan_payment_config', idToken);
      if (remote) {
        const normalized = normalizeConfig(remote);
        store.config = normalized;
        saveStore(store);
        liveConfigCache = { config: normalized, fetchedAtMs: Date.now() };
        return normalized;
      }
    } catch {
      // Fallback to local store config on network/quota error
    }
  }
  liveConfigCache = { config: store.config, fetchedAtMs: nowMs };
  return store.config;
}

export async function getBillingConfigSnapshot(idToken?: string): Promise<PlanPaymentGlobalConfig> {
  return loadLiveConfig(idToken);
}

export async function updateBillingConfigDirect(params: {
  patch: Record<string, unknown>;
  adminUid: string;
  adminEmail: string;
  idToken: string;
}): Promise<{ config: PlanPaymentGlobalConfig; firestoreSynced: boolean; warning?: string }> {
  const current = await loadLiveConfig(params.idToken);
  const patch = params.patch || {};
  const mergedPlans = { ...current.plans };
  if (patch.plans && typeof patch.plans === 'object') {
    const patchPlans = patch.plans as Record<string, unknown>;
    for (const [rawPid, pPatch] of Object.entries(patchPlans)) {
      const pid = String(rawPid || '').trim().toLowerCase();
      if (!/^[a-z0-9_]{2,40}$/.test(pid)) continue;
      if (pPatch === null) {
        if (pid !== 'free' && pid !== 'blue_badge' && pid !== 'paid' && pid !== 'vip') {
          delete mergedPlans[pid];
        }
        continue;
      }
      if (pPatch && typeof pPatch === 'object') {
        const existing = mergedPlans[pid];
        mergedPlans[pid] = {
          ...(existing || ({ id: pid } as PlanTierConfig)),
          ...(pPatch as Partial<PlanTierConfig>),
          id: pid,
        };
      }
    }
  }
  const nowMs = Date.now();
  const nextCfg = normalizeConfig({
    ...current,
    ...(typeof patch.paymentSystemEnabled === 'boolean'
      ? { paymentSystemEnabled: patch.paymentSystemEnabled }
      : {}),
    ...(typeof patch.preparationNotice === 'string'
      ? { preparationNotice: patch.preparationNotice }
      : {}),
    bkash:
      patch.bkash && typeof patch.bkash === 'object'
        ? { ...current.bkash, ...(patch.bkash as Partial<PaymentChannelConfig>) }
        : current.bkash,
    nagad:
      patch.nagad && typeof patch.nagad === 'object'
        ? { ...current.nagad, ...(patch.nagad as Partial<PaymentChannelConfig>) }
        : current.nagad,
    plans: mergedPlans,
    updatedAtMs: nowMs,
    updatedByUid: params.adminUid,
  });

  const store = loadStore();
  store.config = nextCfg;
  saveStore(store);
  liveConfigCache = { config: nextCfg, fetchedAtMs: nowMs };

  let firestoreSynced = false;
  let warning: string | undefined;
  try {
    const dbRoot = getFsDbRoot();
    const auditEntry = {
      id: `aud_ai_${nowMs.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      action: 'config_updated' as const,
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      details: `AI Admin updated subscription/payment config (Live: ${nextCfg.paymentSystemEnabled ? 'ON' : 'OFF'}).`,
      createdAtMs: nowMs,
    };
    const commitRes = await commitFsWrites(
      [
        {
          update: {
            name: `${dbRoot}/documents/app_config/plan_payment_config`,
            fields: toFsFields({
              paymentSystemEnabled: nextCfg.paymentSystemEnabled,
              preparationNotice: nextCfg.preparationNotice,
              currencyCode: nextCfg.currencyCode,
              currencySymbol: nextCfg.currencySymbol,
              bkash: nextCfg.bkash,
              nagad: nextCfg.nagad,
              customMethods: nextCfg.customMethods || [],
              plans: nextCfg.plans,
              features: nextCfg.features,
              updatedAtMs: nextCfg.updatedAtMs,
              updatedByUid: nextCfg.updatedByUid,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        buildAuditWrite(auditEntry, dbRoot),
      ],
      params.idToken
    );
    firestoreSynced = Boolean(commitRes.ok);
    if (!commitRes.ok) {
      warning = commitRes.error || 'Saved locally; Firestore sync returned a permission error.';
    }
  } catch (err) {
    warning = err instanceof Error ? err.message : 'Firestore sync failed; saved in backend cache.';
  }

  return { config: nextCfg, firestoreSynced, warning };
}

async function loadUserSubAndQuota(
  uid: string,
  idToken?: string
): Promise<{ sub: UserSubscriptionRecord; quota: AiUsageQuotaRecord; cfg: PlanPaymentGlobalConfig }> {
  const nowMs = Date.now();
  const store = loadStore();
  const { dayKey, monthKey } = getDateKeys(nowMs);

  let cfg: PlanPaymentGlobalConfig = store.config;
  let rawSub = store.subscriptions[uid] || null;
  let fsQuota: Record<string, unknown> | null = null;
  if (idToken) {
    try {
      const [loadedCfg, remoteSub, remoteQuota] = await Promise.all([
        loadLiveConfig(idToken),
        fetchFsDoc(`user_subscriptions/${uid}`, idToken).catch(() => null),
        fetchFsDoc(`ai_usage_quotas/${uid}`, idToken).catch(() => null),
      ]);
      cfg = loadedCfg;
      if (remoteSub) {
        rawSub = remoteSub as unknown as UserSubscriptionRecord;
        store.subscriptions[uid] = rawSub;
      }
      fsQuota = remoteQuota;
    } catch {
      cfg = await loadLiveConfig();
    }
  } else {
    cfg = await loadLiveConfig();
  }

  const { sub } = resolveEffectiveSubscription(uid, rawSub, nowMs);
  if (sub.status === 'expired' && rawSub && rawSub.planId !== 'free') {
    store.subscriptions[uid] = sub;
  }

  const localQuota = store.aiQuotas[uid];
  const sameDayLocal = localQuota && localQuota.dayKey === dayKey;
  const sameMonthLocal = localQuota && localQuota.monthKey === monthKey;
  const sameDayFs = fsQuota && fsQuota.dayKey === dayKey;
  const sameMonthFs = fsQuota && fsQuota.monthKey === monthKey;

  const quota: AiUsageQuotaRecord = {
    uid,
    dayKey,
    monthKey,
    textToday: Math.max(
      sameDayLocal ? Number(localQuota.textToday) || 0 : 0,
      sameDayFs ? Number(fsQuota?.textToday) || 0 : 0
    ),
    textThisMonth: Math.max(
      sameMonthLocal ? Number(localQuota.textThisMonth) || 0 : 0,
      sameMonthFs ? Number(fsQuota?.textThisMonth) || 0 : 0
    ),
    imageToday: Math.max(
      sameDayLocal ? Number(localQuota.imageToday) || 0 : 0,
      sameDayFs ? Number(fsQuota?.imageToday) || 0 : 0
    ),
    updatedAtMs: nowMs,
  };
  store.aiQuotas[uid] = quota;
  saveStore(store);

  return { sub, quota, cfg };
}

export async function resolveUserPlanId(
  uid: string,
  email?: string,
  idToken?: string
): Promise<SubscriptionPlanId> {
  const emailLower = String(email || '').trim().toLowerCase();
  if (emailLower && PRIMARY_SUPER_ADMIN_EMAILS.has(emailLower)) {
    return 'vip';
  }
  try {
    const { sub } = await loadUserSubAndQuota(uid, idToken);
    return sub.planId;
  } catch {
    return 'free';
  }
}

export async function enforceAndRecordAiQuota(params: {
  uid: string;
  email?: string;
  idToken?: string;
  kind: 'text' | 'image';
}): Promise<{
  allowed: boolean;
  status?: number;
  error?: string;
  planId: SubscriptionPlanId;
}> {
  const emailLower = String(params.email || '').trim().toLowerCase();
  if (emailLower && PRIMARY_SUPER_ADMIN_EMAILS.has(emailLower)) {
    return { allowed: true, planId: 'vip' };
  }

  const { sub, quota, cfg } = await loadUserSubAndQuota(params.uid, params.idToken);
  const planId = sub.planId;
  const tier = cfg.plans[planId] || cfg.plans.free;

  if (params.kind === 'image') {
    if (tier.aiImageDailyQuota === 0) {
      return {
        allowed: false,
        status: 403,
        planId,
        error: `AI Image Generation requires Paid or VIP plan. Upgrade in Settings -> Plans & Subscription.`,
      };
    }
    if (tier.aiImageDailyQuota > 0 && quota.imageToday >= tier.aiImageDailyQuota) {
      return {
        allowed: false,
        status: 429,
        planId,
        error: `Daily AI image limit (${tier.aiImageDailyQuota}) reached for your ${tier.name} plan. Upgrade for higher limits.`,
      };
    }
    quota.imageToday += 1;
  } else {
    if (tier.aiTextDailyLimit > 0 && quota.textToday >= tier.aiTextDailyLimit) {
      return {
        allowed: false,
        status: 429,
        planId,
        error: `Daily AI message quota (${tier.aiTextDailyLimit}) reached for your ${tier.name} plan. Upgrade in Settings -> Plans & Subscription.`,
      };
    }
    if (tier.aiTextMonthlyLimit > 0 && quota.textThisMonth >= tier.aiTextMonthlyLimit) {
      return {
        allowed: false,
        status: 429,
        planId,
        error: `Monthly AI message quota (${tier.aiTextMonthlyLimit}) reached for your ${tier.name} plan. Upgrade for higher limits.`,
      };
    }
    quota.textToday += 1;
    quota.textThisMonth += 1;
  }

  const nowMs = Date.now();
  quota.updatedAtMs = nowMs;
  const store = loadStore();
  store.aiQuotas[params.uid] = quota;
  saveStore(store);

  if (params.idToken) {
    const dbRoot = getFsDbRoot();
    void commitFsWrites(
      [
        {
          update: {
            name: `${dbRoot}/documents/ai_usage_quotas/${params.uid}`,
            fields: toFsFields({
              uid: quota.uid,
              dayKey: quota.dayKey,
              monthKey: quota.monthKey,
              textToday: quota.textToday,
              textThisMonth: quota.textThisMonth,
              imageToday: quota.imageToday,
              updatedAtMs: quota.updatedAtMs,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
      params.idToken
    ).catch(() => {});
  }

  return { allowed: true, planId };
}

function buildAuditWrite(entry: PaymentAuditLogRecord, dbRoot: string): FsWrite {
  return {
    update: {
      name: `${dbRoot}/documents/payment_audit_logs/${entry.id}`,
      fields: toFsFields({
        id: entry.id,
        action: entry.action,
        actorUid: entry.actorUid,
        actorEmail: entry.actorEmail,
        targetUid: entry.targetUid,
        requestId: entry.requestId,
        planId: entry.planId,
        method: entry.method,
        amountBdt: entry.amountBdt,
        details: entry.details.slice(0, 500),
        createdAtMs: entry.createdAtMs,
      }),
    },
    updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
  };
}

function buildNotificationWrite(params: {
  notifId: string;
  title: string;
  message: string;
  priority: 'normal' | 'high';
  targetUid: string;
  createdByUid: string;
  createdAtMs: number;
  dbRoot: string;
}): FsWrite {
  return {
    update: {
      name: `${params.dbRoot}/documents/user_notifications/${params.notifId}`,
      fields: toFsFields({
        id: params.notifId,
        title: params.title.slice(0, 120),
        message: params.message.slice(0, 600),
        priority: params.priority,
        targetMode: 'selected',
        targetUids: [params.targetUid],
        createdByUid: params.createdByUid,
        createdAtMs: params.createdAtMs,
      }),
    },
    updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
  };
}

export function registerBillingRoutes(app: express.Application): void {
  // 1. User Subscription & Plan Status
  app.get('/api/billing/status', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const idToken = getBearerToken(req.headers.authorization);
    const [{ sub, quota, cfg }, fsRequests] = await Promise.all([
      loadUserSubAndQuota(authUser.uid, idToken),
      queryFsByUid('manual_payment_requests', authUser.uid, idToken),
    ]);
    const store = loadStore();
    const mergedReqMap = new Map<string, ManualPaymentRequestRecord>();
    for (const r of Object.values(store.requests)) {
      if (r.uid === authUser.uid) mergedReqMap.set(r.id, r);
    }
    for (const r of fsRequests) {
      const rec = r as unknown as ManualPaymentRequestRecord;
      if (rec.id) {
        mergedReqMap.set(rec.id, rec);
        store.requests[rec.id] = rec;
      }
    }
    saveStore(store);

    const requests = Array.from(mergedReqMap.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const nowMs = Date.now();
    const msRemaining = sub.expiresAtMs > 0 ? Math.max(0, sub.expiresAtMs - nowMs) : 0;
    const expiringSoon =
      sub.planId !== 'free' &&
      sub.status === 'active' &&
      sub.expiresAtMs > 0 &&
      msRemaining > 0 &&
      msRemaining <= 3 * 86_400_000;

    const effectiveFeatures = cfg.features
      .filter((f) => f.enabled && f.plans.includes(sub.planId))
      .map((f) => f.key);
    const accessPolicies = normalizeAccessPolicies(cfg.accessPolicies);
    const entitlements = evaluateAllEntitlements(sub, accessPolicies, nowMs);
    const effectiveBadge = resolveEffectiveBadge(sub, nowMs);

    res.json({
      ok: true,
      nowMs,
      subscription: sub,
      quota,
      activePlanTier: cfg.plans[sub.planId] || cfg.plans.free,
      enabledFeatureKeys: effectiveFeatures,
      accessPolicies,
      entitlements,
      effectiveBadge,
      expiringSoon,
      msRemaining,
      config: { ...cfg, accessPolicies },
      requests,
    });
  });

  // 1B. Dedicated Server-Verified Entitlements Endpoint
  app.get('/api/billing/entitlements', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }
    const idToken = getBearerToken(req.headers.authorization);
    const { sub, cfg } = await loadUserSubAndQuota(authUser.uid, idToken);
    const nowMs = Date.now();
    const accessPolicies = normalizeAccessPolicies(cfg.accessPolicies);
    const entitlements = evaluateAllEntitlements(sub, accessPolicies, nowMs);
    const effectiveBadge = resolveEffectiveBadge(sub, nowMs);
    res.json({
      ok: true,
      nowMs,
      planId: sub.status === 'active' ? sub.planId : 'free',
      status: sub.status,
      effectiveBadge,
      entitlements,
      accessPolicies,
    });
  });

  // 2. Public-Safe Plan Badges (Blue Verified & VIP Badges across Chats, Groups, Search, Profiles)
  app.get('/api/billing/badges', async (req, res) => {
    let idToken = '';
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      idToken = getBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const nowMs = Date.now();
    const store = loadStore();
    const cfg = await loadLiveConfig(idToken).catch(() => store.config);
    const badges: Record<
      string,
      {
        planId: SubscriptionPlanId;
        planName?: string;
        vipBadge: boolean;
        blueVerified: boolean;
        expiresAtMs: number;
      }
    > = {};

    let remoteBadges: Array<Record<string, unknown>>;
    if (publicBadgesCache && nowMs - publicBadgesCache.fetchedAtMs < PUBLIC_BADGES_CACHE_TTL_MS) {
      remoteBadges = publicBadgesCache.docs;
    } else {
      const listRes = await listFsCollectionDetailed('public_plan_badges', idToken, 400);
      if (listRes.status >= 200 && listRes.status < 300) {
        remoteBadges = listRes.docs;
        publicBadgesCache = { docs: remoteBadges, fetchedAtMs: Date.now() };
      } else {
        remoteBadges = publicBadgesCache?.docs || [];
      }
    }

    for (const doc of remoteBadges) {
      const uid = String(doc.uid || '');
      const planId = (doc.planId as SubscriptionPlanId) || 'free';
      const expiresAtMs = Number(doc.expiresAtMs) || 0;
      const badgeExpiresAtMs = Number(doc.badgeExpiresAtMs) || expiresAtMs;
      const badgeStatus = typeof doc.badgeStatus === 'string' ? doc.badgeStatus : '';
      const isPlanExpired = planId !== 'free' && expiresAtMs > 0 && expiresAtMs <= nowMs;
      const isBadgeExplicitlyOff = badgeStatus === 'suspended' || badgeStatus === 'revoked' || badgeStatus === 'expired';
      const isBadgeExpired = badgeExpiresAtMs > 0 && badgeExpiresAtMs <= nowMs;
      const hasIndependentActiveBadge =
        badgeStatus === 'active' && !isBadgeExpired;
      const hasLegacyBlue =
        !badgeStatus &&
        Boolean(planId && planId !== 'free') &&
        !isPlanExpired &&
        (typeof doc.blueVerified === 'boolean' ? doc.blueVerified : true);
      const showBlue = !isBadgeExplicitlyOff && (hasIndependentActiveBadge || hasLegacyBlue);
      if (uid && showBlue) {
        badges[uid] = {
          planId: !isPlanExpired ? planId : 'free',
          planName:
            typeof doc.planName === 'string' && doc.planName.trim()
              ? doc.planName.trim()
              : cfg.plans[planId]?.name || '',
          vipBadge: !isPlanExpired && (planId === 'vip' || doc.vipBadge === true),
          blueVerified: true,
          expiresAtMs: badgeExpiresAtMs || expiresAtMs,
        };
      }
    }

    for (const sub of Object.values(store.subscriptions)) {
      const { sub: resolved } = resolveEffectiveSubscription(sub.uid, sub, nowMs);
      const badge = resolveEffectiveBadge(sub, nowMs);
      const isSubActive = resolved.status === 'active' && resolved.planId !== 'free';
      if (badge.active || isSubActive) {
        badges[resolved.uid] = {
          planId: isSubActive ? resolved.planId : 'free',
          planName: isSubActive
            ? resolved.planNameSnapshot || cfg.plans[resolved.planId]?.name || ''
            : badge.active
              ? 'Blue Verified'
              : '',
          vipBadge: isSubActive && (resolved.planId === 'vip' || resolved.vipBadge === true),
          blueVerified: badge.active,
          expiresAtMs: badge.expiresAtMs || resolved.expiresAtMs || 0,
        };
      } else {
        delete badges[resolved.uid];
      }
    }

    res.json({ ok: true, badges });
  });

  // 3. Submit Manual Payment (bKash / Nagad / Admin Custom Methods) -> Always Pending Verification
  app.post('/api/billing/manual-submit', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const idToken = getBearerToken(req.headers.authorization);
    const cfg = await loadLiveConfig(idToken);
    if (!cfg.paymentSystemEnabled) {
      res.status(403).json({
        ok: false,
        code: 'PREPARATION_MODE',
        error:
          cfg.preparationNotice ||
          'Payment system is currently in Preparation Mode. Please try again after Super Admin activates payments.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawPlanId = String(body.planId || '').trim().toLowerCase();
    const planId: Exclude<SubscriptionPlanId, 'free'> | null =
      rawPlanId && rawPlanId !== 'free' && /^[a-z0-9_]{2,40}$/.test(rawPlanId) && cfg.plans[rawPlanId]
        ? rawPlanId
        : null;
    if (!planId || !cfg.plans[planId]?.enabled) {
      res.status(400).json({ ok: false, error: 'Selected subscription plan is invalid or disabled.' });
      return;
    }

    const billingCycle: PlanBillingCycle =
      body.billingCycle === 'yearly'
        ? 'yearly'
        : body.billingCycle === 'custom'
          ? 'custom'
          : 'monthly';

    const rawMethod = String(body.method || '').trim().toLowerCase();
    const methodId = /^[a-z0-9_]{2,32}$/.test(rawMethod) ? rawMethod : '';
    const channelMeta = methodId ? resolveChannelMeta(cfg, methodId) : null;
    if (!channelMeta || !channelMeta.enabled) {
      res.status(400).json({ ok: false, error: 'Selected payment method is currently disabled.' });
      return;
    }
    if (!channelMeta.accountNumber) {
      res.status(503).json({
        ok: false,
        error: `Official ${channelMeta.name} receiving account has not been configured yet.`,
      });
      return;
    }

    const rawSender = String(body.senderNumber || '').trim().slice(0, 64);
    const senderNumber = channelMeta.isBuiltinBdMobile ? normalizeBdPhone(rawSender) : rawSender;
    if (!senderNumber || senderNumber.length < 4) {
      res.status(400).json({
        ok: false,
        error: channelMeta.isBuiltinBdMobile
          ? 'Enter a valid Bangladesh mobile number (e.g., 017XXXXXXXX).'
          : `Enter your ${channelMeta.name} sender account or reference (at least 4 characters).`,
      });
      return;
    }

    const transactionIdRaw = String(body.transactionId || '').trim();
    const transactionIdNorm = normalizeTxId(transactionIdRaw);
    if (!transactionIdNorm) {
      res.status(400).json({
        ok: false,
        error: 'Transaction ID must be 4-48 letters/numbers (e.g., BKH8A93KD2).',
      });
      return;
    }

    const rawDurationKey = String(body.durationKey || '').trim() as SubscriptionDurationKey;
    const requestedDurationKey = ALL_DURATION_KEYS.includes(rawDurationKey) ? rawDurationKey : undefined;
    const requestedCustomDays = Number(body.customDurationDays || body.durationDays) || undefined;
    const { amountBdt: expectedAmountBdt, durationDays: lockedDurationDays, durationKey: resolvedDurationKey } =
      resolvePlanPriceAndDays(cfg.plans[planId], billingCycle, requestedDurationKey, requestedCustomDays, cfg);
    const submittedAmount = Number(body.amountBdt);
    if (!Number.isFinite(submittedAmount) || submittedAmount < 1 || submittedAmount > 500000) {
      res.status(400).json({ ok: false, error: 'Enter a valid payment amount in BDT (৳).' });
      return;
    }
    if (expectedAmountBdt > 0 && submittedAmount < expectedAmountBdt) {
      res.status(400).json({
        ok: false,
        error: `Minimum amount for ${cfg.plans[planId].name} (${lockedDurationDays} days) is ৳${expectedAmountBdt}.`,
      });
      return;
    }

    const paymentDateStr = String(body.paymentDateStr || '').trim().slice(0, 40) || new Date().toISOString().slice(0, 10);
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
    const userName = String(body.userName || authUser.email?.split('@')[0] || 'User').trim().slice(0, 80);
    const userHandle = String(body.userHandle || '').trim().slice(0, 60);

    const txKey = `${channelMeta.id}_${transactionIdNorm}`;
    const store = loadStore();
    if (store.txKeys[txKey]) {
      res.status(409).json({
        ok: false,
        code: 'DUPLICATE_TRANSACTION_ID',
        error: 'This Transaction ID has already been submitted. Duplicate transaction IDs cannot be reused.',
      });
      return;
    }

    const nowMs = Date.now();
    const rand = crypto.randomBytes(4).toString('hex');
    const requestId = `pay_${nowMs.toString(36)}_${rand}`;
    const receiptNumber = `NX-${new Date(nowMs).toISOString().slice(0, 10).replace(/-/g, '')}-${rand.slice(0, 6).toUpperCase()}`;
    const auditId = `aud_${nowMs.toString(36)}_${rand}`;
    const notifId = `notif_pay_sub_${nowMs.toString(36)}_${rand}`;

    const record: ManualPaymentRequestRecord = {
      id: requestId,
      uid: authUser.uid,
      userEmail: authUser.email || '',
      userName,
      userHandle,
      planId,
      planNameSnapshot: cfg.plans[planId].name,
      billingCycle,
      durationKey: resolvedDurationKey,
      agreedDurationDays: lockedDurationDays,
      agreedPriceBdt: expectedAmountBdt,
      receiptNumber,
      method: channelMeta.id,
      methodLabel: channelMeta.name,
      senderNumber,
      transactionId: transactionIdRaw.slice(0, 48),
      transactionIdNorm,
      amountBdt: Math.round(submittedAmount),
      paymentDateStr,
      ...(note ? { note } : {}),
      status: 'pending',
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };

    const auditEntry: PaymentAuditLogRecord = {
      id: auditId,
      action: 'payment_submitted',
      actorUid: authUser.uid,
      actorEmail: authUser.email || '',
      targetUid: authUser.uid,
      requestId,
      planId,
      method: channelMeta.id,
      amountBdt: record.amountBdt,
      details: `${channelMeta.name} manual payment submitted (${transactionIdNorm}) for ${planId.toUpperCase()} (${billingCycle}) — ৳${record.amountBdt}`,
      createdAtMs: nowMs,
    };

    const dbRoot = getFsDbRoot();
    const writes: FsWrite[] = [
      {
        update: {
          name: `${dbRoot}/documents/payment_tx_index/${txKey}`,
          fields: toFsFields({
            txKey,
            requestId,
            uid: authUser.uid,
            method: channelMeta.id,
            createdAtMs: nowMs,
          }),
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: false },
      },
      {
        update: {
          name: `${dbRoot}/documents/manual_payment_requests/${requestId}`,
          fields: toFsFields({
            id: record.id,
            uid: record.uid,
            userEmail: record.userEmail,
            userName: record.userName,
            userHandle: record.userHandle,
            planId: record.planId,
            billingCycle: record.billingCycle,
            method: record.method,
            methodLabel: record.methodLabel,
            senderNumber: record.senderNumber,
            transactionId: record.transactionId,
            transactionIdNorm: record.transactionIdNorm,
            amountBdt: record.amountBdt,
            paymentDateStr: record.paymentDateStr,
            note: record.note,
            status: 'pending',
            createdAtMs: record.createdAtMs,
            updatedAtMs: record.updatedAtMs,
          }),
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      },
      buildAuditWrite(auditEntry, dbRoot),
      buildNotificationWrite({
        notifId,
        title: 'Payment Submitted for Verification',
        message: `Your ${channelMeta.name} payment (৳${record.amountBdt}, TrxID: ${transactionIdNorm}) for ${cfg.plans[planId].name} is pending Super Admin review.`,
        priority: 'normal',
        targetUid: authUser.uid,
        createdByUid: authUser.uid,
        createdAtMs: nowMs,
        dbRoot,
      }),
    ];

    const commitRes = await commitFsWrites(writes, idToken);
    if (!commitRes.ok) {
      if (commitRes.alreadyExists) {
        res.status(409).json({
          ok: false,
          code: 'DUPLICATE_TRANSACTION_ID',
          error: 'This Transaction ID has already been submitted. Duplicate transaction IDs cannot be reused.',
        });
        return;
      }
      res.status(commitRes.status || 400).json({
        ok: false,
        error: commitRes.error || 'Unable to submit manual payment request.',
      });
      return;
    }

    store.txKeys[txKey] = {
      requestId,
      uid: authUser.uid,
      method: methodId,
      createdAtMs: nowMs,
    };
    store.requests[requestId] = record;
    store.auditLogs.push(auditEntry);
    saveStore(store);

    void dispatchGlobalNotificationEvent({
      targetUid: authUser.uid,
      actorUid: authUser.uid,
      category: 'payments',
      eventType: 'payment_submitted',
      title: `Payment Submitted · ${channelMeta.name}`,
      message: `Your ${channelMeta.name} payment (৳${record.amountBdt}, TrxID: ${transactionIdNorm}) for ${cfg.plans[planId].name} is queued for Super Admin verification.`,
      priority: 'normal',
      destination: { kind: 'payment_details', targetId: requestId, label: 'View Payment Status' },
      dedupeKey: `pay_sub_${requestId}`,
      templateVariables: {
        methodName: channelMeta.name,
        amountLabel: `৳${record.amountBdt}`,
        trxId: transactionIdNorm,
      },
      metadata: {
        requestId,
        planId,
        amountBdt: record.amountBdt,
        method: channelMeta.name,
      },
      idToken,
    }).catch(() => {});

    res.status(201).json({ ok: true, request: record });
  });

  // 3b. Pay & Activate Subscription Instantly via NEXUS BANK (NXC Balance or XP Wallet)
  app.post('/api/billing/pay-with-bank', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const idToken = getBearerToken(req.headers.authorization);
    const cfg = await loadLiveConfig(idToken);
    const body = (req.body || {}) as {
      planId?: SubscriptionPlanId;
      billingCycle?: PlanBillingCycle;
      walletMethod?: 'bank_nxc' | 'bank_xp';
      userName?: string;
    };

    const rawPlanId = String(body.planId || '').trim().toLowerCase();
    const planId: Exclude<SubscriptionPlanId, 'free'> | null =
      rawPlanId && rawPlanId !== 'free' && /^[a-z0-9_]{2,40}$/.test(rawPlanId) && cfg.plans[rawPlanId]
        ? rawPlanId
        : null;
    if (!planId || !cfg.plans[planId]?.enabled) {
      res.status(400).json({ ok: false, error: 'Selected subscription plan is invalid or disabled.' });
      return;
    }

    const walletMethod = body.walletMethod === 'bank_xp' ? 'bank_xp' : 'bank_nxc';
    const billingCycle: PlanBillingCycle =
      body.billingCycle === 'yearly'
        ? 'yearly'
        : body.billingCycle === 'custom'
          ? 'custom'
          : 'monthly';

    const planCfg = cfg.plans[planId];
    const { amountBdt, durationDays } = resolvePlanPriceAndDays(planCfg, billingCycle);
    if (amountBdt <= 0) {
      res.status(400).json({ ok: false, error: 'Plan pricing must be positive for NEXUS BANK checkout.' });
      return;
    }

    const nowMs = Date.now();
    const rand = crypto.randomBytes(4).toString('hex');
    const orderRef = `nxb_sub_${nowMs.toString(36)}_${rand}`;
    const store = loadStore();
    const remoteSub = await fetchFsDoc(`user_subscriptions/${authUser.uid}`, idToken);
    const currentSub =
      (remoteSub as unknown as UserSubscriptionRecord | null) || store.subscriptions[authUser.uid];
    const isRenewal = Boolean(currentSub && currentSub.status === 'active' && currentSub.planId === planId);

    const displayName =
      String(body.userName || currentSub?.displayName || authUser.email?.split('@')[0] || 'Nexus User')
        .trim()
        .slice(0, 80);

    let bankResult: Awaited<ReturnType<typeof debitBankForSubscription>>;
    try {
      bankResult = await debitBankForSubscription({
        uid: authUser.uid,
        email: authUser.email || '',
        displayName,
        idToken,
        walletMethod,
        amountBdt,
        planId,
        billingCycle,
        isRenewal,
        description: `${planCfg.name} (${billingCycle} · ${durationDays}d) via ${
          walletMethod === 'bank_xp' ? 'NEXUS XP Wallet' : 'NEXUS BANK Balance'
        }`,
        referenceId: orderRef,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to process NEXUS BANK payment.',
      });
      return;
    }

    const carryForwardMs =
      currentSub &&
      currentSub.status === 'active' &&
      (currentSub.planId === planId ||
        (currentSub.planId === 'blue_badge' && (planId === 'paid' || planId === 'vip')) ||
        (currentSub.planId === 'paid' && planId === 'vip')) &&
      currentSub.expiresAtMs > nowMs
        ? currentSub.expiresAtMs
        : nowMs;

    const expiresAtMs = carryForwardMs + durationDays * 86_400_000;
    const verifiedAtMs =
      currentSub?.blueVerified && currentSub?.verifiedAtMs ? currentSub.verifiedAtMs : nowMs;

    const updatedSub: UserSubscriptionRecord = {
      uid: authUser.uid,
      email: authUser.email || currentSub?.email || '',
      displayName,
      planId,
      status: 'active',
      billingCycle,
      startedAtMs:
        currentSub?.status === 'active' && currentSub?.startedAtMs > 0 ? currentSub.startedAtMs : nowMs,
      expiresAtMs,
      vipBadge: planId === 'vip',
      blueVerified: true,
      verifiedAtMs,
      grantedByUid: 'nexus_bank_wallet',
      lastPaymentRequestId: orderRef,
      updatedAtMs: nowMs,
    };

    const auditEntry: PaymentAuditLogRecord = {
      id: `aud_${nowMs.toString(36)}_${rand}`,
      action: 'bank_wallet_paid',
      actorUid: authUser.uid,
      actorEmail: authUser.email || '',
      targetUid: authUser.uid,
      requestId: orderRef,
      planId,
      method: walletMethod,
      amountBdt,
      details: `Instant NEXUS BANK payment (${
        bankResult.nxcCharged > 0
          ? `${bankResult.nxcCharged} NXC`
          : `${bankResult.xpCharged.toLocaleString()} XP`
      } ≈ ৳${amountBdt}) -> Activated ${planCfg.name} (${billingCycle}) for ${durationDays} days.`,
      createdAtMs: nowMs,
    };

    const dbRoot = getFsDbRoot();
    const writes: FsWrite[] = [
      {
        update: {
          name: `${dbRoot}/documents/user_subscriptions/${authUser.uid}`,
          fields: toFsFields({
            uid: updatedSub.uid,
            email: updatedSub.email || '',
            displayName: updatedSub.displayName || '',
            planId: updatedSub.planId,
            status: updatedSub.status,
            billingCycle: updatedSub.billingCycle,
            startedAtMs: updatedSub.startedAtMs,
            expiresAtMs: updatedSub.expiresAtMs,
            vipBadge: updatedSub.vipBadge,
            blueVerified: true,
            verifiedAtMs,
            grantedByUid: updatedSub.grantedByUid || '',
            lastPaymentRequestId: updatedSub.lastPaymentRequestId || '',
            updatedAtMs: updatedSub.updatedAtMs,
          }),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
      {
        update: {
          name: `${dbRoot}/documents/public_plan_badges/${authUser.uid}`,
          fields: toFsFields({
            uid: authUser.uid,
            planId: updatedSub.planId,
            vipBadge: updatedSub.vipBadge,
            blueVerified: true,
            expiresAtMs: updatedSub.expiresAtMs,
            updatedAtMs: nowMs,
          }),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
      buildAuditWrite(auditEntry, dbRoot),
      buildNotificationWrite({
        notifId: `notif_bank_sub_${nowMs.toString(36)}_${rand}`,
        title: `Blue Verified & ${planCfg.name} Activated`,
        message: `Paid with NEXUS BANK (${
          bankResult.nxcCharged > 0
            ? `${bankResult.nxcCharged} NXC`
            : `${bankResult.xpCharged.toLocaleString()} XP`
        }). Your ${planCfg.name} and Blue Verified Badge are now active for ${durationDays} days!`,
        priority: 'high',
        targetUid: authUser.uid,
        createdByUid: authUser.uid,
        createdAtMs: nowMs,
        dbRoot,
      }),
    ];

    await commitFsWrites(writes, idToken).catch(() => false);
    store.subscriptions[authUser.uid] = updatedSub;
    store.auditLogs.push(auditEntry);
    saveStore(store);

    void dispatchGlobalNotificationEvent({
      targetUid: authUser.uid,
      actorUid: authUser.uid,
      category: 'subscriptions',
      eventType: 'subscription_activated',
      title: `${planCfg.name} Plan Active`,
      message: `Paid via NEXUS BANK (${bankResult.nxcCharged > 0 ? `${bankResult.nxcCharged} NXC` : `${bankResult.xpCharged.toLocaleString()} XP`}). Your ${planCfg.name} & Blue Verified badge are active for ${durationDays} days.`,
      priority: 'high',
      destination: { kind: 'subscription', targetId: updatedSub.planId, label: 'View Subscription' },
      dedupeKey: `sub_bank_${orderRef}`,
      templateVariables: {
        planName: planCfg.name,
        durationLabel: `${durationDays} days`,
      },
      metadata: {
        planId: updatedSub.planId,
        durationDays,
        orderRef,
      },
      idToken,
    }).catch(() => {});

    res.json({
      ok: true,
      subscription: updatedSub,
      account: bankResult.account,
      transaction: bankResult.transaction,
      nxcCharged: bankResult.nxcCharged,
      xpCharged: bankResult.xpCharged,
    });
  });

  // 4. Super Admin & Admin Overview
  app.get('/api/billing/admin/overview', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const idToken = getBearerToken(req.headers.authorization);
    const adminOk = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
    if (!adminOk) {
      res.status(403).json({ ok: false, error: 'Administrator access required.' });
      return;
    }

    const cfg = await loadLiveConfig(idToken);
    const store = loadStore();

    const [remoteReqsRes, remoteSubsRes, remoteLogsRes] = await Promise.all([
      listFsCollectionDetailed('manual_payment_requests', idToken, 250),
      listFsCollectionDetailed('user_subscriptions', idToken, 300),
      listFsCollectionDetailed('payment_audit_logs', idToken, 200),
    ]);

    const warnings = [remoteReqsRes.error, remoteSubsRes.error, remoteLogsRes.error].filter(
      (msg): msg is string => Boolean(msg)
    );

    for (const r of remoteReqsRes.docs) {
      const rec = r as unknown as ManualPaymentRequestRecord;
      if (rec.id) {
        store.requests[rec.id] = rec;
        const txKey = `${rec.method}_${rec.transactionIdNorm}`;
        store.txKeys[txKey] = {
          requestId: rec.id,
          uid: rec.uid,
          method: rec.method,
          createdAtMs: rec.createdAtMs,
        };
      }
    }
    for (const s of remoteSubsRes.docs) {
      const sub = s as unknown as UserSubscriptionRecord;
      if (sub.uid) store.subscriptions[sub.uid] = sub;
    }
    if (remoteLogsRes.docs.length > 0) {
      const logMap = new Map<string, PaymentAuditLogRecord>();
      for (const l of store.auditLogs) logMap.set(l.id, l);
      for (const l of remoteLogsRes.docs) {
        const log = l as unknown as PaymentAuditLogRecord;
        if (log.id) logMap.set(log.id, log);
      }
      store.auditLogs = Array.from(logMap.values())
        .sort((a, b) => a.createdAtMs - b.createdAtMs)
        .slice(-300);
    }
    saveStore(store);

    const nowMs = Date.now();
    const expiryWrites: FsWrite[] = [];
    const dbRoot = getFsDbRoot();

    const subscriptions = Object.values(store.subscriptions)
      .map((s) => {
        const resSub = resolveEffectiveSubscription(s.uid, s, nowMs);
        if (resSub.expiredJustNow) {
          store.subscriptions[s.uid] = resSub.sub;
          const expAudit: PaymentAuditLogRecord = {
            id: `aud_exp_${nowMs.toString(36)}_${s.uid.slice(0, 6)}`,
            action: 'plan_expired',
            actorUid: authUser.uid,
            actorEmail: authUser.email || '',
            targetUid: s.uid,
            planId: 'free',
            details: `Subscription expired automatically (${s.planId.toUpperCase()} -> FREE) and Blue Verified badge removed.`,
            createdAtMs: nowMs,
          };
          store.auditLogs.push(expAudit);
          if (expiryWrites.length < 40) {
            expiryWrites.push(
              {
                update: {
                  name: `${dbRoot}/documents/user_subscriptions/${s.uid}`,
                  fields: toFsFields({
                    uid: resSub.sub.uid,
                    email: resSub.sub.email || '',
                    displayName: resSub.sub.displayName || '',
                    planId: 'free',
                    status: 'expired',
                    billingCycle: resSub.sub.billingCycle || 'monthly',
                    startedAtMs: resSub.sub.startedAtMs || 0,
                    expiresAtMs: resSub.sub.expiresAtMs || nowMs,
                    vipBadge: false,
                    blueVerified: false,
                    grantedByUid: resSub.sub.grantedByUid || 'system',
                    lastPaymentRequestId: resSub.sub.lastPaymentRequestId || '',
                    updatedAtMs: nowMs,
                  }),
                },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              },
              {
                update: {
                  name: `${dbRoot}/documents/public_plan_badges/${s.uid}`,
                  fields: toFsFields({
                    uid: s.uid,
                    planId: 'free',
                    vipBadge: false,
                    blueVerified: false,
                    expiresAtMs: resSub.sub.expiresAtMs || nowMs,
                    updatedAtMs: nowMs,
                  }),
                },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              },
              buildAuditWrite(expAudit, dbRoot),
              buildNotificationWrite({
                notifId: `notif_exp_${nowMs.toString(36)}_${s.uid.slice(0, 6)}`,
                title: 'Subscription Expired',
                message:
                  'Your Blue Verified subscription has expired and your badge was removed. Renew anytime in Plans & Subscription.',
                priority: 'high',
                targetUid: s.uid,
                createdByUid: authUser.uid,
                createdAtMs: nowMs,
                dbRoot,
              })
            );
          }
        }
        return resSub.sub;
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

    if (expiryWrites.length > 0) {
      saveStore(store);
      void commitFsWrites(expiryWrites, idToken).catch(() => {});
    }

    const requests = Object.values(store.requests).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const auditLogs = [...store.auditLogs].sort((a, b) => b.createdAtMs - a.createdAtMs);

    const methodBreakdown: Record<string, number> = {};
    const planRevenueBreakdown: Record<string, number> = {};
    for (const r of requests) {
      if (r.status === 'approved') {
        const amt = Number(r.amountBdt) || 0;
        methodBreakdown[r.method] = (methodBreakdown[r.method] || 0) + amt;
        planRevenueBreakdown[r.planId] = (planRevenueBreakdown[r.planId] || 0) + amt;
      }
    }

    const bkashApprovedBdt = methodBreakdown.bkash || 0;
    const nagadApprovedBdt = methodBreakdown.nagad || 0;
    const approvedTotalBdt = Object.values(methodBreakdown).reduce((a, b) => a + b, 0);
    const customApprovedBdt = Math.max(0, approvedTotalBdt - bkashApprovedBdt - nagadApprovedBdt);

    const nowCheck = Date.now();
    const sevenDaysAgoMs = nowCheck - 7 * 86_400_000;
    let activeBlueBadges = 0;
    let expiredBlueBadges = 0;
    let suspendedBadges = 0;
    let revokedBadges = 0;
    let totalVerifiedUsers = 0;
    let newlyVerifiedCount = 0;

    for (const s of subscriptions) {
      const b = resolveEffectiveBadge(s, nowCheck);
      if (b.active) {
        activeBlueBadges += 1;
        totalVerifiedUsers += 1;
        if ((s.verifiedAtMs || s.badgeStartedAtMs || 0) >= sevenDaysAgoMs) {
          newlyVerifiedCount += 1;
        }
      } else if (b.status === 'suspended') {
        suspendedBadges += 1;
        totalVerifiedUsers += 1;
      } else if (b.status === 'expired') {
        expiredBlueBadges += 1;
        totalVerifiedUsers += 1;
      } else if (b.status === 'revoked') {
        revokedBadges += 1;
        totalVerifiedUsers += 1;
      }
    }

    const activeSubscriptionsCount = subscriptions.filter(
      (s) => s.planId !== 'free' && s.status === 'active'
    ).length;
    const premiumUsersCount = subscriptions.filter(
      (s) => s.planId === 'premium' && s.status === 'active'
    ).length;
    const freeUsersCount = subscriptions.filter(
      (s) => s.planId === 'free' || s.status !== 'active'
    ).length;
    const pendingBadgeApps = requests.filter(
      (r) => r.status === 'pending' && r.planId === 'blue_badge'
    ).length;

    const summary = {
      pendingCount: requests.filter((r) => r.status === 'pending').length,
      approvedCount: requests.filter((r) => r.status === 'approved').length,
      rejectedCount: requests.filter((r) => r.status === 'rejected').length,
      approvedTotalBdt,
      bkashApprovedBdt,
      nagadApprovedBdt,
      customApprovedBdt,
      methodBreakdown,
      planRevenueBreakdown,
      expiredUsersCount: subscriptions.filter(
        (s) => s.status === 'expired' || (s.planId !== 'free' && s.expiresAtMs > 0 && s.expiresAtMs <= nowCheck)
      ).length,
      revokedUsersCount: subscriptions.filter((s) => s.status === 'revoked').length,
      blueBadgeUsersCount: subscriptions.filter((s) => s.planId === 'blue_badge' && s.status === 'active').length,
      paidUsersCount: subscriptions.filter((s) => s.planId === 'paid' && s.status === 'active').length,
      vipUsersCount: subscriptions.filter((s) => s.planId === 'vip' && s.status === 'active').length,
      premiumUsersCount,
      freeUsersCount,
      activeSubscriptionsCount,
      blueVerifiedUsersCount: activeBlueBadges,
      totalVerifiedUsers,
      activeBlueBadges,
      expiredBlueBadges,
      suspendedBadges,
      revokedBadges,
      pendingBadgeApps,
      newlyVerifiedCount,
    };

    res.json({
      ok: true,
      nowMs: nowCheck,
      config: cfg,
      requests,
      subscriptions,
      auditLogs,
      summary,
      ...(warnings.length > 0 ? { syncWarning: warnings[0] } : {}),
    });
  });

  // 4B. Admin Sweep Expired Subscriptions -> Return to Free & Revoke Badges
  app.post('/api/billing/admin/sweep-expired', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }
    const idToken = getBearerToken(req.headers.authorization);
    const adminOk = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
    if (!adminOk) {
      res.status(403).json({ ok: false, error: 'Admin privileges required.' });
      return;
    }

    const nowMs = Date.now();
    const store = loadStore();
    const dbRoot = getFsDbRoot();
    const writes: FsWrite[] = [];
    const expiredUids: string[] = [];

    for (const [uid, rawSub] of Object.entries(store.subscriptions)) {
      if (
        rawSub &&
        rawSub.status === 'active' &&
        rawSub.planId !== 'free' &&
        rawSub.expiresAtMs > 0 &&
        rawSub.expiresAtMs <= nowMs
      ) {
        const keepIndependentBadge =
          rawSub.badgeStatus === 'active' &&
          (rawSub.badgeSource === 'blue_badge_plan' || rawSub.badgeSource === 'admin_grant') &&
          (!rawSub.badgeExpiresAtMs || rawSub.badgeExpiresAtMs > nowMs);
        const nextBadgeStatus = keepIndependentBadge
          ? 'active'
          : rawSub.badgeStatus === 'suspended' || rawSub.badgeStatus === 'revoked'
            ? rawSub.badgeStatus
            : rawSub.blueVerified || rawSub.badgeStatus === 'active'
              ? 'expired'
              : 'none';
        const nextSub: UserSubscriptionRecord = {
          ...rawSub,
          planId: 'free',
          status: 'expired',
          vipBadge: false,
          blueVerified: keepIndependentBadge,
          badgeStatus: nextBadgeStatus,
          updatedAtMs: nowMs,
        };
        store.subscriptions[uid] = nextSub;
        expiredUids.push(uid);
        writes.push(
          {
            update: {
              name: `${dbRoot}/documents/user_subscriptions/${uid}`,
              fields: toFsFields({
                planId: 'free',
                status: 'expired',
                vipBadge: false,
                blueVerified: keepIndependentBadge,
                badgeStatus: nextBadgeStatus,
                updatedAtMs: nowMs,
              }),
            },
            updateMask: { fieldPaths: ['planId', 'status', 'vipBadge', 'blueVerified', 'badgeStatus', 'updatedAtMs'] },
          },
          {
            update: {
              name: `${dbRoot}/documents/public_plan_badges/${uid}`,
              fields: toFsFields({
                uid,
                planId: 'free',
                vipBadge: false,
                blueVerified: keepIndependentBadge,
                badgeStatus: nextBadgeStatus,
                badgeExpiresAtMs: rawSub.badgeExpiresAtMs || rawSub.expiresAtMs || 0,
                expiresAtMs: rawSub.expiresAtMs,
                updatedAtMs: nowMs,
              }),
            },
          }
        );
      }
    }

    if (writes.length > 0) {
      const rand = crypto.randomBytes(3).toString('hex');
      const auditEntry: PaymentAuditLogRecord = {
        id: `aud_${nowMs.toString(36)}_${rand}`,
        action: 'plan_expired',
        actorUid: authUser.uid,
        actorEmail: authUser.email || '',
        details: `Auto-expiry sweep returned ${expiredUids.length} expired subscriber(s) to Free Plan (preserved independent Blue Badges where active).`,
        createdAtMs: nowMs,
      };
      writes.push(buildAuditWrite(auditEntry, dbRoot));
      store.auditLogs.push(auditEntry);
      await commitFsWrites(writes, idToken);
      saveStore(store);
      publicBadgesCache = null;

      for (const expiredUid of expiredUids.slice(0, 40)) {
        void dispatchGlobalNotificationEvent({
          targetUid: expiredUid,
          actorUid: authUser.uid,
          category: 'subscriptions',
          eventType: 'subscription_expired',
          title: 'Subscription Plan Expired',
          message: 'Your timed subscription has expired and reverted to Free. Renew anytime to restore verified benefits.',
          priority: 'high',
          destination: { kind: 'subscription', label: 'Renew Subscription' },
          dedupeKey: `sub_exp_${expiredUid}_${Math.floor(nowMs / 3_600_000)}`,
          templateVariables: { planName: 'Premium' },
          idToken,
        }).catch(() => {});
      }
    }

    res.json({
      ok: true,
      expiredCount: expiredUids.length,
      expiredUids,
      summary:
        expiredUids.length > 0
          ? `Returned ${expiredUids.length} expired subscriber(s) to Free Plan and revoked expired badges.`
          : 'No overdue active subscriptions found.',
    });
  });

  // 5. Admin Update Config (Preparation Mode, bKash/Nagad/Custom Payment Methods, Plans, Feature Matrix)
  app.post('/api/billing/admin/config', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const idToken = getBearerToken(req.headers.authorization);
    const adminOk = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
    if (!adminOk) {
      res.status(403).json({ ok: false, error: 'Administrator access required.' });
      return;
    }

    const store = loadStore();
    const prevCfg = await loadLiveConfig(idToken);
    const nextCfg = normalizeConfig(req.body?.config ?? req.body);
    const nowMs = Date.now();
    nextCfg.updatedAtMs = nowMs;
    nextCfg.updatedByUid = authUser.uid;

    const cleanNumLen = (val: string) => val.replace(/[\s\-()]/g, '').length;
    if (nextCfg.paymentSystemEnabled) {
      const hasAnyCustomNumber = (nextCfg.customMethods || []).some(
        (m) => m.enabled && cleanNumLen(m.accountNumber) >= 4
      );
      const hasAnyActiveNumber =
        (nextCfg.bkash.enabled && cleanNumLen(nextCfg.bkash.accountNumber) >= 8) ||
        (nextCfg.nagad.enabled && cleanNumLen(nextCfg.nagad.accountNumber) >= 8) ||
        hasAnyCustomNumber;
      if (!hasAnyActiveNumber) {
        res.status(400).json({
          ok: false,
          error:
            'Configure at least one official bKash, Nagad, or custom payment channel before turning off Preparation Mode.',
        });
        return;
      }
    }

    const actionType: PaymentAuditLogRecord['action'] =
      prevCfg.paymentSystemEnabled !== nextCfg.paymentSystemEnabled
        ? 'preparation_toggled'
        : 'config_updated';

    const auditEntry: PaymentAuditLogRecord = {
      id: `aud_${nowMs.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      action: actionType,
      actorUid: authUser.uid,
      actorEmail: authUser.email || '',
      details:
        actionType === 'preparation_toggled'
          ? `Payment system ${nextCfg.paymentSystemEnabled ? 'ACTIVATED (live manual payments)' : 'PAUSED (Preparation Mode ON)'}`
          : `Updated plans, ${(nextCfg.customMethods || []).length + 2} payment channels, and ${nextCfg.features.length} dynamic plan features.`,
      createdAtMs: nowMs,
    };

    const dbRoot = getFsDbRoot();
    const commitRes = await commitFsWrites(
      [
        {
          update: {
            name: `${dbRoot}/documents/app_config/plan_payment_config`,
            fields: toFsFields({
              paymentSystemEnabled: nextCfg.paymentSystemEnabled,
              preparationNotice: nextCfg.preparationNotice,
              currencyCode: nextCfg.currencyCode,
              currencySymbol: nextCfg.currencySymbol,
              bkash: nextCfg.bkash,
              nagad: nextCfg.nagad,
              customMethods: nextCfg.customMethods || [],
              plans: nextCfg.plans,
              features: nextCfg.features,
              accessPolicies: nextCfg.accessPolicies || DEFAULT_FEATURE_ACCESS_POLICIES,
              updatedAtMs: nextCfg.updatedAtMs,
              updatedByUid: nextCfg.updatedByUid,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        buildAuditWrite(auditEntry, dbRoot),
      ],
      idToken
    );

    if (!commitRes.ok) {
      res.status(commitRes.status || 400).json({
        ok: false,
        error: commitRes.error || 'Unable to save subscription & payment configuration.',
      });
      return;
    }

    store.config = nextCfg;
    store.auditLogs.push(auditEntry);
    saveStore(store);

    res.json({ ok: true, config: nextCfg });
  });

  // 6. Admin Approve or Reject Manual Payment Request
  app.post('/api/billing/admin/review', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const idToken = getBearerToken(req.headers.authorization);
    const adminOk = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
    if (!adminOk) {
      res.status(403).json({ ok: false, error: 'Administrator access required.' });
      return;
    }

    const body = (req.body || {}) as {
      requestId?: string;
      decision?: 'approve' | 'reject';
      rejectionReason?: string;
    };
    const requestId = String(body.requestId || '').trim();
    const decision = body.decision;
    if (!requestId || (decision !== 'approve' && decision !== 'reject')) {
      res.status(400).json({ ok: false, error: 'requestId and valid decision (approve/reject) required.' });
      return;
    }

    const store = loadStore();
    const cfg = await loadLiveConfig(idToken);
    const remoteReqRes = await fetchFsDocDetailed(`manual_payment_requests/${requestId}`, idToken);
    if (remoteReqRes.error && remoteReqRes.status !== 404) {
      res.status(remoteReqRes.status || 403).json({
        ok: false,
        error: remoteReqRes.error,
      });
      return;
    }
    const existingReq =
      (remoteReqRes.data as unknown as ManualPaymentRequestRecord | null) || store.requests[requestId];

    if (!existingReq) {
      res.status(404).json({ ok: false, error: 'Payment request not found.' });
      return;
    }
    if (existingReq.status !== 'pending') {
      res.status(409).json({
        ok: false,
        error: `This request has already been ${existingReq.status}.`,
      });
      return;
    }

    const nowMs = Date.now();
    const rand = crypto.randomBytes(3).toString('hex');
    const dbRoot = getFsDbRoot();
    const writes: FsWrite[] = [];

    if (decision === 'approve') {
      const planCfg = cfg.plans[existingReq.planId] || cfg.plans.paid;
      // Preserve the subscriber's locked agreed duration & price so later Admin price changes NEVER affect them
      const fallbackResolved = resolvePlanPriceAndDays(planCfg, existingReq.billingCycle, existingReq.durationKey, undefined, cfg);
      const durationDays =
        typeof existingReq.agreedDurationDays === 'number' && existingReq.agreedDurationDays > 0
          ? existingReq.agreedDurationDays
          : fallbackResolved.durationDays;
      const agreedPriceBdt =
        typeof existingReq.agreedPriceBdt === 'number' && existingReq.agreedPriceBdt > 0
          ? existingReq.agreedPriceBdt
          : existingReq.amountBdt;
      const receiptNumber =
        existingReq.receiptNumber ||
        `NX-${new Date(nowMs).toISOString().slice(0, 10).replace(/-/g, '')}-${existingReq.id.slice(-6).toUpperCase()}`;
      const planNameSnapshot = existingReq.planNameSnapshot || planCfg.name;
      const remoteSub = await fetchFsDoc(`user_subscriptions/${existingReq.uid}`, idToken);
      const currentSub =
        (remoteSub as unknown as UserSubscriptionRecord | null) || store.subscriptions[existingReq.uid];

      const carryForwardMs =
        currentSub &&
        currentSub.status === 'active' &&
        (currentSub.planId === existingReq.planId ||
          (currentSub.planId === 'blue_badge' && (existingReq.planId === 'paid' || existingReq.planId === 'vip')) ||
          (currentSub.planId === 'paid' && existingReq.planId === 'vip')) &&
        currentSub.expiresAtMs > nowMs
          ? currentSub.expiresAtMs
          : nowMs;

      const expiresAtMs = carryForwardMs + durationDays * 86_400_000;
      const planExtra = planCfg as unknown as { blueVerified?: boolean; vipBadge?: boolean };
      const isBlueVerified =
        existingReq.planId !== 'free' && planExtra.blueVerified !== false;
      const verifiedAtMs =
        currentSub?.blueVerified && currentSub?.verifiedAtMs ? currentSub.verifiedAtMs : nowMs;
      const methodLabel =
        existingReq.methodLabel ||
        resolveChannelMeta(cfg, existingReq.method)?.name ||
        existingReq.method.toUpperCase();

      const updatedSub: UserSubscriptionRecord = {
        uid: existingReq.uid,
        email: existingReq.userEmail,
        displayName: existingReq.userName,
        planId: existingReq.planId,
        planNameSnapshot,
        status: 'active',
        billingCycle: existingReq.billingCycle,
        durationKey: existingReq.durationKey || fallbackResolved.durationKey,
        agreedPriceBdt,
        agreedDurationDays: durationDays,
        lockedAtMs: nowMs,
        startedAtMs:
          currentSub?.status === 'active' && currentSub?.startedAtMs > 0
            ? currentSub.startedAtMs
            : nowMs,
        expiresAtMs,
        vipBadge: existingReq.planId === 'vip',
        blueVerified: isBlueVerified,
        verifiedAtMs,
        badgeStatus: isBlueVerified ? 'active' : (currentSub?.badgeStatus || 'none'),
        badgeStartedAtMs: isBlueVerified ? (currentSub?.badgeStartedAtMs || nowMs) : currentSub?.badgeStartedAtMs,
        badgeExpiresAtMs: isBlueVerified
          ? Math.max(currentSub?.badgeExpiresAtMs || 0, expiresAtMs)
          : currentSub?.badgeExpiresAtMs,
        badgePurchaseDateMs: isBlueVerified ? nowMs : currentSub?.badgePurchaseDateMs,
        badgeSource: existingReq.planId === 'blue_badge' ? 'blue_badge_plan' : 'subscription',
        purchasedTermsSnapshot: buildPurchasedTermsSnapshot({
          planId: existingReq.planId,
          planName: planNameSnapshot,
          priceBdt: agreedPriceBdt,
          currencyCode: cfg.currencyCode || 'BDT',
          durationDays,
          features: cfg.features,
          blueVerified: isBlueVerified,
          vipBadge: existingReq.planId === 'vip',
          nowMs,
        }),
        grantedByUid: authUser.uid,
        lastPaymentRequestId: existingReq.id,
        lastReceiptNumber: receiptNumber,
        updatedAtMs: nowMs,
      };

      const updatedReq: ManualPaymentRequestRecord = {
        ...existingReq,
        receiptNumber,
        agreedDurationDays: durationDays,
        agreedPriceBdt,
        planNameSnapshot,
        status: 'approved',
        reviewedByUid: authUser.uid,
        reviewedByEmail: authUser.email || '',
        reviewedAtMs: nowMs,
        updatedAtMs: nowMs,
      };

      const auditEntry: PaymentAuditLogRecord = {
        id: `aud_${nowMs.toString(36)}_${rand}`,
        action: 'payment_approved',
        actorUid: authUser.uid,
        actorEmail: authUser.email || '',
        targetUid: existingReq.uid,
        requestId: existingReq.id,
        planId: existingReq.planId,
        method: existingReq.method,
        amountBdt: existingReq.amountBdt,
        details: `Approved ${methodLabel} TrxID ${existingReq.transactionIdNorm} (৳${existingReq.amountBdt}, receipt ${receiptNumber}) -> Activated ${planNameSnapshot} & Blue Verified Badge for ${durationDays} days (locked price ৳${agreedPriceBdt}).`,
        createdAtMs: nowMs,
      };

      writes.push(
        {
          update: {
            name: `${dbRoot}/documents/manual_payment_requests/${existingReq.id}`,
            fields: toFsFields({
              status: 'approved',
              receiptNumber,
              agreedDurationDays: durationDays,
              agreedPriceBdt,
              planNameSnapshot,
              reviewedByUid: authUser.uid,
              reviewedByEmail: authUser.email || '',
              reviewedAtMs: nowMs,
              updatedAtMs: nowMs,
            }),
          },
          updateMask: {
            fieldPaths: [
              'status',
              'receiptNumber',
              'agreedDurationDays',
              'agreedPriceBdt',
              'planNameSnapshot',
              'reviewedByUid',
              'reviewedByEmail',
              'reviewedAtMs',
              'updatedAtMs',
            ],
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        {
          update: {
            name: `${dbRoot}/documents/user_subscriptions/${existingReq.uid}`,
            fields: toFsFields({
              uid: updatedSub.uid,
              email: updatedSub.email || '',
              displayName: updatedSub.displayName || '',
              planId: updatedSub.planId,
              planNameSnapshot,
              status: updatedSub.status,
              billingCycle: updatedSub.billingCycle,
              durationKey: updatedSub.durationKey || '30d',
              agreedPriceBdt,
              agreedDurationDays: durationDays,
              lockedAtMs: nowMs,
              startedAtMs: updatedSub.startedAtMs,
              expiresAtMs: updatedSub.expiresAtMs,
              vipBadge: updatedSub.vipBadge,
              blueVerified: Boolean(updatedSub.blueVerified),
              verifiedAtMs,
              badgeStatus: updatedSub.badgeStatus || 'active',
              badgeStartedAtMs: updatedSub.badgeStartedAtMs || nowMs,
              badgeExpiresAtMs: updatedSub.badgeExpiresAtMs || updatedSub.expiresAtMs,
              badgePurchaseDateMs: updatedSub.badgePurchaseDateMs || nowMs,
              badgeSource: updatedSub.badgeSource || 'subscription',
              purchasedTermsSnapshot: updatedSub.purchasedTermsSnapshot || null,
              grantedByUid: updatedSub.grantedByUid || '',
              lastPaymentRequestId: updatedSub.lastPaymentRequestId || '',
              lastReceiptNumber: receiptNumber,
              updatedAtMs: updatedSub.updatedAtMs,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        {
          update: {
            name: `${dbRoot}/documents/public_plan_badges/${existingReq.uid}`,
            fields: toFsFields({
              uid: existingReq.uid,
              planId: updatedSub.planId,
              vipBadge: updatedSub.vipBadge,
              blueVerified: Boolean(updatedSub.blueVerified),
              badgeStatus: updatedSub.badgeStatus || 'active',
              badgeExpiresAtMs: updatedSub.badgeExpiresAtMs || updatedSub.expiresAtMs,
              planName: planNameSnapshot,
              expiresAtMs: updatedSub.expiresAtMs,
              updatedAtMs: nowMs,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        buildAuditWrite(auditEntry, dbRoot),
        buildNotificationWrite({
          notifId: `notif_pay_ok_${nowMs.toString(36)}_${rand}`,
          title: `Blue Verified & ${planCfg.name} Activated`,
          message: `Your ${methodLabel} payment (৳${existingReq.amountBdt}) was verified and approved. Your Blue Verified Badge and ${planCfg.name} benefits are now active!`,
          priority: 'high',
          targetUid: existingReq.uid,
          createdByUid: authUser.uid,
          createdAtMs: nowMs,
          dbRoot,
        })
      );

      const commitRes = await commitFsWrites(writes, idToken);
      if (!commitRes.ok) {
        res.status(commitRes.status || 400).json({
          ok: false,
          error: commitRes.error || 'Failed to approve payment request.',
        });
        return;
      }

      store.requests[existingReq.id] = updatedReq;
      store.subscriptions[existingReq.uid] = updatedSub;
      store.auditLogs.push(auditEntry);
      saveStore(store);
      publicBadgesCache = null;

      void dispatchGlobalNotificationEvent({
        targetUid: existingReq.uid,
        actorUid: authUser.uid,
        category: 'payments',
        eventType: 'payment_approved',
        title: `Payment Approved · ৳${existingReq.amountBdt}`,
        message: `Your ${methodLabel} payment (TrxID: ${existingReq.transactionIdNorm}, Receipt: ${receiptNumber}) was verified and approved.`,
        priority: 'high',
        destination: { kind: 'payment_details', targetId: existingReq.id, label: 'View Receipt' },
        dedupeKey: `pay_ok_${existingReq.id}`,
        templateVariables: {
          amountLabel: `৳${existingReq.amountBdt}`,
          methodName: methodLabel,
          trxId: existingReq.transactionIdNorm,
        },
        idToken,
      }).catch(() => {});

      void dispatchGlobalNotificationEvent({
        targetUid: existingReq.uid,
        actorUid: authUser.uid,
        category: 'subscriptions',
        eventType: 'subscription_activated',
        title: `${planNameSnapshot} & Blue Verified Active`,
        message: `Your ${planNameSnapshot} subscription is now active for ${durationDays} days. Enjoy your unlocked NEXUS privileges.`,
        priority: 'high',
        destination: { kind: 'subscription', targetId: updatedSub.planId, label: 'Open Subscription' },
        dedupeKey: `sub_act_${existingReq.id}`,
        templateVariables: {
          planName: planNameSnapshot,
          durationLabel: `${durationDays} days`,
        },
        idToken,
      }).catch(() => {});

      res.json({ ok: true, request: updatedReq, subscription: updatedSub });
      return;
    }

    // Reject path
    const rejectionReason = String(body.rejectionReason || '').trim().slice(0, 300);
    const rejMethodLabel =
      existingReq.methodLabel ||
      resolveChannelMeta(cfg, existingReq.method)?.name ||
      existingReq.method.toUpperCase();
    const updatedReq: ManualPaymentRequestRecord = {
      ...existingReq,
      status: 'rejected',
      ...(rejectionReason ? { rejectionReason } : {}),
      reviewedByUid: authUser.uid,
      reviewedByEmail: authUser.email || '',
      reviewedAtMs: nowMs,
      updatedAtMs: nowMs,
    };

    const auditEntry: PaymentAuditLogRecord = {
      id: `aud_${nowMs.toString(36)}_${rand}`,
      action: 'payment_rejected',
      actorUid: authUser.uid,
      actorEmail: authUser.email || '',
      targetUid: existingReq.uid,
      requestId: existingReq.id,
      planId: existingReq.planId,
      method: existingReq.method,
      amountBdt: existingReq.amountBdt,
      details: `Rejected ${rejMethodLabel} TrxID ${existingReq.transactionIdNorm}${rejectionReason ? `: ${rejectionReason}` : ''}`,
      createdAtMs: nowMs,
    };

    writes.push(
      {
        update: {
          name: `${dbRoot}/documents/manual_payment_requests/${existingReq.id}`,
          fields: toFsFields({
            status: 'rejected',
            rejectionReason: rejectionReason || '',
            reviewedByUid: authUser.uid,
            reviewedByEmail: authUser.email || '',
            reviewedAtMs: nowMs,
            updatedAtMs: nowMs,
          }),
        },
        updateMask: {
          fieldPaths: [
            'status',
            'rejectionReason',
            'reviewedByUid',
            'reviewedByEmail',
            'reviewedAtMs',
            'updatedAtMs',
          ],
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
      buildAuditWrite(auditEntry, dbRoot),
      buildNotificationWrite({
        notifId: `notif_pay_rej_${nowMs.toString(36)}_${rand}`,
        title: 'Payment Verification Rejected',
        message: rejectionReason
          ? `Your ${rejMethodLabel} submission (${existingReq.transactionIdNorm}) could not be verified: ${rejectionReason}`
          : `Your ${rejMethodLabel} submission (${existingReq.transactionIdNorm}) was declined. Please double-check details and resubmit.`,
        priority: 'high',
        targetUid: existingReq.uid,
        createdByUid: authUser.uid,
        createdAtMs: nowMs,
        dbRoot,
      })
    );

    const commitRes = await commitFsWrites(writes, idToken);
    if (!commitRes.ok) {
      res.status(commitRes.status || 400).json({
        ok: false,
        error: commitRes.error || 'Failed to reject payment request.',
      });
      return;
    }

    store.requests[existingReq.id] = updatedReq;
    store.auditLogs.push(auditEntry);
    saveStore(store);

    void dispatchGlobalNotificationEvent({
      targetUid: existingReq.uid,
      actorUid: authUser.uid,
      category: 'payments',
      eventType: 'payment_rejected',
      title: 'Payment Declined · Action Needed',
      message: rejectionReason
        ? `Your ${rejMethodLabel} payment (${existingReq.transactionIdNorm}) was declined: ${rejectionReason}`
        : `Your ${rejMethodLabel} payment (${existingReq.transactionIdNorm}) was declined. Please review and resubmit.`,
      priority: 'high',
      destination: { kind: 'payment_details', targetId: existingReq.id, label: 'View Payment Status' },
      dedupeKey: `pay_rej_${existingReq.id}`,
      templateVariables: {
        methodName: rejMethodLabel,
        trxId: existingReq.transactionIdNorm,
        reason: rejectionReason || 'Could not verify transaction details',
      },
      idToken,
    }).catch(() => {});

    res.json({ ok: true, request: updatedReq });
  });

  // 7. Admin Manual Subscription Control (Grant / Extend / Revoke / Expire)
  app.post('/api/billing/admin/subscription', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const idToken = getBearerToken(req.headers.authorization);
    const adminOk = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
    if (!adminOk) {
      res.status(403).json({ ok: false, error: 'Administrator access required.' });
      return;
    }

    const body = (req.body || {}) as {
      targetUid?: string;
      targetEmail?: string;
      targetName?: string;
      action?: 'grant' | 'extend' | 'revoke' | 'expire' | 'suspend' | 'restore';
      planId?: SubscriptionPlanId;
      durationDays?: number;
      reason?: string;
    };

    const targetUid = String(body.targetUid || '').trim();
    const action = body.action;
    if (!targetUid || !action || !['grant', 'extend', 'revoke', 'expire', 'suspend', 'restore'].includes(action)) {
      res.status(400).json({ ok: false, error: 'targetUid and valid action required.' });
      return;
    }

    const nowMs = Date.now();
    const rand = crypto.randomBytes(3).toString('hex');
    const store = loadStore();
    const remoteSub = await fetchFsDoc(`user_subscriptions/${targetUid}`, idToken);
    const currentSub =
      (remoteSub as unknown as UserSubscriptionRecord | null) ||
      store.subscriptions[targetUid] ||
      makeFreeSubscription(targetUid);

    let nextSub: UserSubscriptionRecord = { ...currentSub };
    let auditAction: PaymentAuditLogRecord['action'] = 'plan_granted';
    let notifTitle = 'Subscription Updated';
    let notifMsg = 'Your subscription status has been updated by an administrator.';
    let auditDetails = '';

    const sanitizeTargetEmail = (rawEmail: unknown, fallbackEmail?: string) => {
      const s = typeof rawEmail === 'string' ? rawEmail.trim() : '';
      if (s && s.includes('@') && !s.startsWith('@')) return s.slice(0, 160);
      return fallbackEmail || '';
    };

    if (action === 'grant') {
      const cfgForGrant = await loadLiveConfig(idToken);
      const rawGrantPid = String(body.planId || '').trim().toLowerCase();
      const planId: SubscriptionPlanId =
        rawGrantPid && /^[a-z0-9_]{2,40}$/.test(rawGrantPid) && (rawGrantPid === 'free' || cfgForGrant.plans[rawGrantPid])
          ? rawGrantPid
          : 'free';
      const targetPlanExtra = (cfgForGrant.plans[planId] || {}) as unknown as {
        blueVerified?: boolean;
        vipBadge?: boolean;
        name?: string;
      };
      const days = Math.max(1, Math.min(3650, Math.round(Number(body.durationDays) || 30)));
      const hasBlue = planId !== 'free' && targetPlanExtra.blueVerified !== false;
      const isVip = planId === 'vip' || targetPlanExtra.vipBadge === true;
      nextSub = {
        uid: targetUid,
        email: sanitizeTargetEmail(body.targetEmail, currentSub.email),
        displayName: (typeof body.targetName === 'string' && body.targetName.trim()) || currentSub.displayName || '',
        planId,
        planNameSnapshot: targetPlanExtra.name || planId.toUpperCase(),
        status: 'active',
        billingCycle: days >= 360 ? 'yearly' : days === 30 ? 'monthly' : 'custom',
        startedAtMs: nowMs,
        expiresAtMs: planId === 'free' ? 0 : nowMs + days * 86_400_000,
        vipBadge: isVip,
        blueVerified: hasBlue,
        verifiedAtMs: hasBlue ? (currentSub.verifiedAtMs || nowMs) : 0,
        grantedByUid: authUser.uid,
        updatedAtMs: nowMs,
      };
      auditAction = 'plan_granted';
      auditDetails = `Granted ${planId.toUpperCase()} plan${planId === 'free' ? '' : ` + Blue Verified Badge for ${days} days`} to ${targetUid}`;
      notifTitle = planId === 'free' ? 'Plan Changed to Free' : `Blue Verified & ${planId.toUpperCase()} Plan Granted`;
      notifMsg =
        planId === 'free'
          ? 'Your account subscription was switched to the Free plan by an administrator.'
          : `An administrator activated your Blue Verified Badge and ${planId.toUpperCase()} plan for ${days} days.`;
    } else if (action === 'extend') {
      const extraDays = Math.max(1, Math.min(3650, Math.round(Number(body.durationDays) || 30)));
      const effectivePlan = currentSub.planId === 'free' ? 'paid' : currentSub.planId;
      const baseMs = currentSub.expiresAtMs > nowMs ? currentSub.expiresAtMs : nowMs;
      nextSub = {
        ...currentSub,
        email: sanitizeTargetEmail(body.targetEmail, currentSub.email),
        displayName: (typeof body.targetName === 'string' && body.targetName.trim()) || currentSub.displayName || '',
        planId: effectivePlan,
        status: 'active',
        startedAtMs:
          currentSub.startedAtMs > 0 && currentSub.status === 'active'
            ? currentSub.startedAtMs
            : nowMs,
        expiresAtMs: baseMs + extraDays * 86_400_000,
        vipBadge: effectivePlan === 'vip',
        blueVerified: true,
        verifiedAtMs: currentSub.verifiedAtMs || nowMs,
        grantedByUid: authUser.uid,
        updatedAtMs: nowMs,
      };
      auditAction = 'plan_extended';
      auditDetails = `Extended ${effectivePlan.toUpperCase()} plan & Blue Verified Badge by +${extraDays} days for ${targetUid}`;
      notifTitle = 'Subscription Extended';
      notifMsg = `Your Blue Verified & ${effectivePlan.toUpperCase()} plan was extended by ${extraDays} days.`;
    } else if (action === 'suspend') {
      nextSub = {
        ...currentSub,
        status: 'suspended',
        vipBadge: false,
        grantedByUid: authUser.uid,
        updatedAtMs: nowMs,
      };
      auditAction = 'plan_suspended';
      auditDetails = `Suspended subscription (${currentSub.planId.toUpperCase()}) for ${targetUid}${body.reason ? `: ${body.reason}` : ''}`;
      notifTitle = 'Subscription Suspended';
      notifMsg = body.reason || 'Your subscription has been temporarily suspended by an administrator.';
    } else if (action === 'restore') {
      const hasFuture = currentSub.expiresAtMs > nowMs;
      const restorePlan = currentSub.planId && currentSub.planId !== 'free' ? currentSub.planId : 'paid';
      nextSub = {
        ...currentSub,
        planId: restorePlan,
        status: 'active',
        expiresAtMs: hasFuture ? currentSub.expiresAtMs : nowMs + 30 * 86_400_000,
        vipBadge: restorePlan === 'vip',
        grantedByUid: authUser.uid,
        updatedAtMs: nowMs,
      };
      auditAction = 'plan_restored';
      auditDetails = `Restored ${restorePlan.toUpperCase()} subscription for ${targetUid}`;
      notifTitle = 'Subscription Restored';
      notifMsg = `Your ${restorePlan.toUpperCase()} subscription has been restored by an administrator.`;
    } else if (action === 'revoke') {
      nextSub = {
        ...currentSub,
        planId: 'free',
        status: 'revoked',
        expiresAtMs: nowMs,
        vipBadge: false,
        blueVerified: currentSub.badgeSource === 'blue_badge_plan' || currentSub.badgeSource === 'admin_grant'
          ? resolveEffectiveBadge(currentSub, nowMs).active
          : false,
        badgeStatus: currentSub.badgeSource === 'blue_badge_plan' || currentSub.badgeSource === 'admin_grant'
          ? resolveEffectiveBadge(currentSub, nowMs).status
          : 'revoked',
        grantedByUid: authUser.uid,
        updatedAtMs: nowMs,
      };
      auditAction = 'plan_revoked';
      auditDetails = `Revoked subscription for ${targetUid} -> reverted to FREE`;
      notifTitle = 'Subscription Revoked';
      notifMsg =
        body.reason ||
        'Your paid subscription was cancelled by an administrator.';
    } else {
      const badgeCheck = resolveEffectiveBadge(currentSub, nowMs);
      const keepIndependentBadge =
        badgeCheck.active && (currentSub.badgeSource === 'blue_badge_plan' || currentSub.badgeSource === 'admin_grant');
      nextSub = {
        ...currentSub,
        planId: 'free',
        status: 'expired',
        expiresAtMs: nowMs,
        vipBadge: false,
        blueVerified: keepIndependentBadge,
        badgeStatus: keepIndependentBadge ? 'active' : 'expired',
        grantedByUid: authUser.uid,
        updatedAtMs: nowMs,
      };
      auditAction = 'plan_expired';
      auditDetails = `Marked subscription expired for ${targetUid} -> reverted to FREE${keepIndependentBadge ? ' (independent Blue Badge kept active)' : ''}`;
      notifTitle = 'Subscription Expired';
      notifMsg = 'Your subscription has expired. Visit Plans & Subscription to renew.';
    }

    const auditEntry: PaymentAuditLogRecord = {
      id: `aud_${nowMs.toString(36)}_${rand}`,
      action: auditAction,
      actorUid: authUser.uid,
      actorEmail: authUser.email || '',
      targetUid,
      planId: nextSub.planId,
      details: auditDetails,
      createdAtMs: nowMs,
    };

    const dbRoot = getFsDbRoot();
    const commitRes = await commitFsWrites(
      [
        {
          update: {
            name: `${dbRoot}/documents/user_subscriptions/${targetUid}`,
            fields: toFsFields({
              uid: nextSub.uid,
              email: nextSub.email || '',
              displayName: nextSub.displayName || '',
              planId: nextSub.planId,
              status: nextSub.status,
              billingCycle: nextSub.billingCycle,
              startedAtMs: nextSub.startedAtMs,
              expiresAtMs: nextSub.expiresAtMs,
              vipBadge: nextSub.vipBadge,
              blueVerified: Boolean(nextSub.blueVerified),
              verifiedAtMs: nextSub.verifiedAtMs || 0,
              badgeStatus: nextSub.badgeStatus || (nextSub.blueVerified ? 'active' : 'none'),
              badgeExpiresAtMs: nextSub.badgeExpiresAtMs || nextSub.expiresAtMs || 0,
              badgeSource: nextSub.badgeSource || 'subscription',
              grantedByUid: nextSub.grantedByUid || authUser.uid,
              lastPaymentRequestId: nextSub.lastPaymentRequestId || '',
              updatedAtMs: nextSub.updatedAtMs,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        {
          update: {
            name: `${dbRoot}/documents/public_plan_badges/${targetUid}`,
            fields: toFsFields({
              uid: targetUid,
              planId: nextSub.planId,
              vipBadge: nextSub.vipBadge,
              blueVerified: Boolean(nextSub.blueVerified),
              badgeStatus: nextSub.badgeStatus || (nextSub.blueVerified ? 'active' : 'none'),
              badgeExpiresAtMs: nextSub.badgeExpiresAtMs || nextSub.expiresAtMs || 0,
              expiresAtMs: nextSub.expiresAtMs,
              updatedAtMs: nowMs,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        buildAuditWrite(auditEntry, dbRoot),
        buildNotificationWrite({
          notifId: `notif_plan_${nowMs.toString(36)}_${rand}`,
          title: notifTitle,
          message: notifMsg,
          priority: 'high',
          targetUid,
          createdByUid: authUser.uid,
          createdAtMs: nowMs,
          dbRoot,
        }),
      ],
      idToken
    );

    void dispatchGlobalNotificationEvent({
      targetUid,
      actorUid: authUser.uid,
      category: 'subscriptions',
      eventType: action === 'expire' ? 'subscription_expired' : action === 'revoke' ? 'subscription_rejected' : 'subscription_activated',
      title: notifTitle,
      message: notifMsg,
      priority: action === 'revoke' || action === 'expire' ? 'urgent' : 'high',
      destination: { kind: 'subscription', targetId: nextSub.planId, label: 'View Subscription' },
      dedupeKey: `admin_sub_${action}_${targetUid}_${Math.floor(nowMs / 10_000)}`,
      templateVariables: {
        planName: nextSub.planId.toUpperCase(),
        durationLabel: `${Math.max(1, Math.round((nextSub.expiresAtMs - nowMs) / 86_400_000))} days`,
        reason: body.reason || 'Administrator action',
      },
      idToken,
    }).catch(() => {});

    if (!commitRes.ok) {
      res.status(commitRes.status || 400).json({
        ok: false,
        error: commitRes.error || 'Failed to update user subscription.',
      });
      return;
    }

    store.subscriptions[targetUid] = nextSub;
    store.auditLogs.push(auditEntry);
    publicBadgesCache = null;
    saveStore(store);

    res.json({ ok: true, subscription: nextSub });
  });

  // 8. Independent Blue Verified Badge Lifecycle Control (Grant / Extend / Suspend / Restore / Revoke)
  app.post('/api/billing/admin/badge', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const idToken = getBearerToken(req.headers.authorization);
    const adminOk = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
    if (!adminOk) {
      res.status(403).json({ ok: false, error: 'Administrator access required.' });
      return;
    }

    const body = (req.body || {}) as {
      targetUid?: string;
      targetEmail?: string;
      targetName?: string;
      action?: 'grant' | 'extend' | 'suspend' | 'restore' | 'revoke';
      durationDays?: number;
      reason?: string;
    };
    const targetUid = String(body.targetUid || '').trim();
    const action = body.action;
    if (!targetUid || !action || !['grant', 'extend', 'suspend', 'restore', 'revoke'].includes(action)) {
      res.status(400).json({ ok: false, error: 'targetUid and valid badge action required.' });
      return;
    }

    const nowMs = Date.now();
    const rand = crypto.randomBytes(3).toString('hex');
    const store = loadStore();
    const remoteSub = await fetchFsDoc(`user_subscriptions/${targetUid}`, idToken);
    const currentSub =
      (remoteSub as unknown as UserSubscriptionRecord | null) ||
      store.subscriptions[targetUid] ||
      makeFreeSubscription(targetUid);
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 240) : '';
    const days = Math.max(1, Math.min(3650, Math.round(Number(body.durationDays) || 30)));

    let nextSub: UserSubscriptionRecord = { ...currentSub };
    let auditAction: PaymentAuditLogRecord['action'] = 'badge_granted';
    let auditDetails = '';
    let notifTitle = 'Blue Verified Badge Updated';
    let notifMsg = 'Your Blue Verified Badge status has been updated by an administrator.';

    if (action === 'grant') {
      nextSub = {
        ...currentSub,
        email: currentSub.email || (typeof body.targetEmail === 'string' ? body.targetEmail.trim() : ''),
        displayName: currentSub.displayName || (typeof body.targetName === 'string' ? body.targetName.trim() : ''),
        blueVerified: true,
        badgeStatus: 'active',
        badgeStartedAtMs: currentSub.badgeStartedAtMs || nowMs,
        badgeExpiresAtMs: nowMs + days * 86_400_000,
        badgePurchaseDateMs: currentSub.badgePurchaseDateMs || nowMs,
        badgeSource: 'admin_grant',
        badgeSuspendedReason: '',
        verifiedAtMs: currentSub.verifiedAtMs || nowMs,
        updatedAtMs: nowMs,
      };
      auditAction = 'badge_granted';
      auditDetails = `Granted independent Blue Verified Badge for ${days} days to ${targetUid}`;
      notifTitle = 'Blue Verified Badge Activated';
      notifMsg = `An administrator granted your Blue Verified Badge for ${days} days.`;
    } else if (action === 'extend') {
      const baseMs =
        (currentSub.badgeExpiresAtMs || 0) > nowMs
          ? currentSub.badgeExpiresAtMs!
          : nowMs;
      nextSub = {
        ...currentSub,
        blueVerified: true,
        badgeStatus: 'active',
        badgeStartedAtMs: currentSub.badgeStartedAtMs || nowMs,
        badgeExpiresAtMs: baseMs + days * 86_400_000,
        badgeSource: currentSub.badgeSource || 'admin_grant',
        badgeSuspendedReason: '',
        verifiedAtMs: currentSub.verifiedAtMs || nowMs,
        updatedAtMs: nowMs,
      };
      auditAction = 'badge_extended';
      auditDetails = `Extended Blue Verified Badge by +${days} days for ${targetUid}`;
      notifTitle = 'Blue Verified Badge Extended';
      notifMsg = `Your Blue Verified Badge validity was extended by ${days} days.`;
    } else if (action === 'suspend') {
      nextSub = {
        ...currentSub,
        blueVerified: false,
        badgeStatus: 'suspended',
        badgeSuspendedReason: reason || 'Suspended by administrator',
        updatedAtMs: nowMs,
      };
      auditAction = 'badge_suspended';
      auditDetails = `Suspended Blue Verified Badge for ${targetUid}${reason ? `: ${reason}` : ''}`;
      notifTitle = 'Blue Verified Badge Suspended';
      notifMsg = reason || 'Your Blue Verified Badge has been temporarily suspended by an administrator.';
    } else if (action === 'restore') {
      const futureMs =
        (currentSub.badgeExpiresAtMs || 0) > nowMs
          ? currentSub.badgeExpiresAtMs!
          : nowMs + days * 86_400_000;
      nextSub = {
        ...currentSub,
        blueVerified: true,
        badgeStatus: 'active',
        badgeExpiresAtMs: futureMs,
        badgeSuspendedReason: '',
        verifiedAtMs: currentSub.verifiedAtMs || nowMs,
        updatedAtMs: nowMs,
      };
      auditAction = 'badge_restored';
      auditDetails = `Restored Blue Verified Badge for ${targetUid}`;
      notifTitle = 'Blue Verified Badge Restored';
      notifMsg = 'Your Blue Verified Badge has been restored by an administrator.';
    } else {
      nextSub = {
        ...currentSub,
        blueVerified: false,
        badgeStatus: 'revoked',
        badgeExpiresAtMs: nowMs,
        badgeSuspendedReason: reason || '',
        updatedAtMs: nowMs,
      };
      auditAction = 'badge_revoked';
      auditDetails = `Revoked Blue Verified Badge for ${targetUid}${reason ? `: ${reason}` : ''}`;
      notifTitle = 'Blue Verified Badge Revoked';
      notifMsg = reason || 'Your Blue Verified Badge was revoked by an administrator.';
    }

    const auditEntry: PaymentAuditLogRecord = {
      id: `aud_bdg_${nowMs.toString(36)}_${rand}`,
      action: auditAction,
      actorUid: authUser.uid,
      actorEmail: authUser.email || '',
      targetUid,
      planId: nextSub.planId,
      details: auditDetails,
      createdAtMs: nowMs,
    };

    const dbRoot = getFsDbRoot();
    const commitRes = await commitFsWrites(
      [
        {
          update: {
            name: `${dbRoot}/documents/user_subscriptions/${targetUid}`,
            fields: toFsFields({
              uid: nextSub.uid,
              email: nextSub.email || '',
              displayName: nextSub.displayName || '',
              planId: nextSub.planId,
              status: nextSub.status,
              billingCycle: nextSub.billingCycle,
              startedAtMs: nextSub.startedAtMs || 0,
              expiresAtMs: nextSub.expiresAtMs || 0,
              vipBadge: Boolean(nextSub.vipBadge),
              blueVerified: Boolean(nextSub.blueVerified),
              verifiedAtMs: nextSub.verifiedAtMs || 0,
              badgeStatus: nextSub.badgeStatus || 'none',
              badgeStartedAtMs: nextSub.badgeStartedAtMs || 0,
              badgeExpiresAtMs: nextSub.badgeExpiresAtMs || 0,
              badgePurchaseDateMs: nextSub.badgePurchaseDateMs || 0,
              badgeSource: nextSub.badgeSource || 'admin_grant',
              badgeSuspendedReason: nextSub.badgeSuspendedReason || '',
              updatedAtMs: nowMs,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        {
          update: {
            name: `${dbRoot}/documents/public_plan_badges/${targetUid}`,
            fields: toFsFields({
              uid: targetUid,
              planId: nextSub.status === 'active' ? nextSub.planId : 'free',
              vipBadge: nextSub.status === 'active' && Boolean(nextSub.vipBadge),
              blueVerified: Boolean(nextSub.blueVerified),
              badgeStatus: nextSub.badgeStatus || 'none',
              badgeExpiresAtMs: nextSub.badgeExpiresAtMs || 0,
              expiresAtMs: nextSub.expiresAtMs || 0,
              updatedAtMs: nowMs,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        buildAuditWrite(auditEntry, dbRoot),
        buildNotificationWrite({
          notifId: `notif_bdg_${nowMs.toString(36)}_${rand}`,
          title: notifTitle,
          message: notifMsg,
          priority: 'high',
          targetUid,
          createdByUid: authUser.uid,
          createdAtMs: nowMs,
          dbRoot,
        }),
      ],
      idToken
    );

    if (!commitRes.ok) {
      res.status(commitRes.status || 400).json({
        ok: false,
        error: commitRes.error || 'Failed to update Blue Verified Badge.',
      });
      return;
    }

    store.subscriptions[targetUid] = nextSub;
    store.auditLogs.push(auditEntry);
    publicBadgesCache = null;
    saveStore(store);

    res.json({ ok: true, subscription: nextSub });
  });

  // 9. Admin Single-Setting Access Policy Update (VIP-Only & User Permissions Matrix)
  app.post('/api/billing/admin/access-policy', async (req, res) => {
    let authUser: Awaited<ReturnType<typeof verifyFirebaseBearerToken>>;
    try {
      authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const idToken = getBearerToken(req.headers.authorization);
    const adminOk = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
    if (!adminOk) {
      res.status(403).json({ ok: false, error: 'Administrator access required.' });
      return;
    }

    const body = (req.body || {}) as {
      key?: string;
      policy?: Partial<FeatureAccessPolicy>;
      policies?: Record<string, FeatureAccessPolicy>;
    };

    const store = loadStore();
    const currentCfg = await loadLiveConfig(idToken);
    const currentPolicies = normalizeAccessPolicies(currentCfg.accessPolicies);
    const nowMs = Date.now();
    let nextPolicies: Record<string, FeatureAccessPolicy>;
    let auditDetail = '';

    if (body.policies && typeof body.policies === 'object') {
      nextPolicies = normalizeAccessPolicies(body.policies);
      auditDetail = `Updated centralized access policies (${Object.keys(nextPolicies).length} settings).`;
    } else {
      const key = String(body.key || '').trim().toLowerCase();
      if (!key || !/^[a-z0-9_]{2,64}$/.test(key) || !body.policy) {
        res.status(400).json({ ok: false, error: 'Valid feature key and policy object required.' });
        return;
      }
      const mergedOne = {
        ...(currentPolicies[key] || {
          key,
          label: key.replace(/_/g, ' '),
          description: '',
          category: 'settings' as const,
          accessLevel: 'everyone' as const,
          allowedPlans: ['vip'],
          permissionMode: 'user_toggle' as const,
        }),
        ...body.policy,
        key,
        updatedAtMs: nowMs,
        updatedByUid: authUser.uid,
      };
      nextPolicies = normalizeAccessPolicies({
        ...currentPolicies,
        [key]: mergedOne,
      });
      auditDetail = `Setting "${nextPolicies[key].label}" -> Access: ${nextPolicies[key].accessLevel}, Permission: ${nextPolicies[key].permissionMode}.`;
    }

    const nextCfg: PlanPaymentGlobalConfig = {
      ...currentCfg,
      accessPolicies: nextPolicies,
      updatedAtMs: nowMs,
      updatedByUid: authUser.uid,
    };

    const auditEntry: PaymentAuditLogRecord = {
      id: `aud_pol_${nowMs.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      action: 'access_policy_updated',
      actorUid: authUser.uid,
      actorEmail: authUser.email || '',
      details: auditDetail,
      createdAtMs: nowMs,
    };

    const dbRoot = getFsDbRoot();
    const commitRes = await commitFsWrites(
      [
        {
          update: {
            name: `${dbRoot}/documents/app_config/plan_payment_config`,
            fields: toFsFields({
              accessPolicies: nextPolicies,
              updatedAtMs: nowMs,
              updatedByUid: authUser.uid,
            }),
          },
          updateMask: { fieldPaths: ['accessPolicies', 'updatedAtMs', 'updatedByUid'] },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        buildAuditWrite(auditEntry, dbRoot),
      ],
      idToken
    );

    if (!commitRes.ok) {
      res.status(commitRes.status || 400).json({
        ok: false,
        error: commitRes.error || 'Failed to save access policy.',
      });
      return;
    }

    store.config = nextCfg;
    store.auditLogs.push(auditEntry);
    liveConfigCache = { config: nextCfg, fetchedAtMs: nowMs };
    saveStore(store);

    res.json({ ok: true, accessPolicies: nextPolicies, config: nextCfg });
  });
}

export async function resolveSubscriptionCheckoutQuote(
  planId: SubscriptionPlanId,
  billingCycle: PlanBillingCycle,
  idToken?: string,
  durationKey?: SubscriptionDurationKey,
  customDays?: number
): Promise<{
  planCfg: PlanTierConfig;
  amountBdt: number;
  durationDays: number;
}> {
  const token = (idToken || '').trim() || (await getOptionalServiceAccountAccessToken());
  const cfg = await loadLiveConfig(token);
  const planCfg = cfg.plans[planId];
  if (!planCfg || !planCfg.enabled || planId === 'free') {
    throw new Error('Selected subscription plan is invalid or disabled.');
  }
  const { amountBdt, durationDays } = resolvePlanPriceAndDays(planCfg, billingCycle, durationKey, customDays, cfg);
  return { planCfg, amountBdt, durationDays };
}

export async function activateSubscriptionFromVerifiedCheckout(params: {
  uid: string;
  email?: string;
  displayName?: string;
  planId: Exclude<SubscriptionPlanId, 'free'>;
  billingCycle: PlanBillingCycle;
  durationKey?: SubscriptionDurationKey;
  durationDays?: number;
  providerId: string;
  txId: string;
  amountBdt: number;
  idToken?: string;
}): Promise<UserSubscriptionRecord> {
  const token = (params.idToken || '').trim() || (await getOptionalServiceAccountAccessToken());
  const cfg = await loadLiveConfig(token);
  const planCfg = cfg.plans[params.planId];
  if (!planCfg || !planCfg.enabled) {
    throw new Error('Selected subscription plan is invalid or disabled.');
  }
  const resolved = resolvePlanPriceAndDays(planCfg, params.billingCycle, params.durationKey, params.durationDays, cfg);
  const durationDays =
    typeof params.durationDays === 'number' && params.durationDays > 0
      ? Math.round(params.durationDays)
      : resolved.durationDays;
  const nowMs = Date.now();
  const rand = crypto.randomBytes(4).toString('hex');
  const receiptNumber = `NX-${new Date(nowMs).toISOString().slice(0, 10).replace(/-/g, '')}-${rand.slice(0, 6).toUpperCase()}`;
  const store = loadStore();
  const remoteSub = token ? await fetchFsDoc(`user_subscriptions/${params.uid}`, token) : null;
  const currentSub =
    (remoteSub as unknown as UserSubscriptionRecord | null) || store.subscriptions[params.uid];

  const carryForwardMs =
    currentSub &&
    currentSub.status === 'active' &&
    (currentSub.planId === params.planId ||
      (currentSub.planId === 'blue_badge' && (params.planId === 'paid' || params.planId === 'vip')) ||
      (currentSub.planId === 'paid' && params.planId === 'vip')) &&
    currentSub.expiresAtMs > nowMs
      ? currentSub.expiresAtMs
      : nowMs;

  const expiresAtMs = carryForwardMs + durationDays * 86_400_000;
  const verifiedAtMs =
    currentSub?.blueVerified && currentSub?.verifiedAtMs ? currentSub.verifiedAtMs : nowMs;
  const displayName =
    String(params.displayName || currentSub?.displayName || params.email?.split('@')[0] || 'Nexus User')
      .trim()
      .slice(0, 80);

  const updatedSub: UserSubscriptionRecord = {
    uid: params.uid,
    email: params.email || currentSub?.email || '',
    displayName,
    planId: params.planId,
    planNameSnapshot: planCfg.name,
    status: 'active',
    billingCycle: params.billingCycle,
    durationKey: params.durationKey || resolved.durationKey,
    agreedPriceBdt: Math.round(params.amountBdt),
    agreedDurationDays: durationDays,
    lockedAtMs: nowMs,
    startedAtMs:
      currentSub?.status === 'active' && currentSub?.startedAtMs > 0 ? currentSub.startedAtMs : nowMs,
    expiresAtMs,
    vipBadge: params.planId === 'vip',
    blueVerified: true,
    verifiedAtMs,
    grantedByUid: `checkout_${params.providerId}`,
    lastPaymentRequestId: params.txId,
    lastReceiptNumber: receiptNumber,
    updatedAtMs: nowMs,
  };

  const auditEntry: PaymentAuditLogRecord = {
    id: `aud_${nowMs.toString(36)}_${rand}`,
    action: 'gateway_checkout_paid',
    actorUid: params.uid,
    actorEmail: params.email || '',
    targetUid: params.uid,
    requestId: params.txId,
    planId: params.planId,
    method: params.providerId,
    amountBdt: Math.round(params.amountBdt),
    details: `Verified ${params.providerId.toUpperCase()} checkout (${params.txId}) -> Activated ${planCfg.name} (${params.billingCycle}) for ${durationDays} days.`,
    createdAtMs: nowMs,
  };

  const dbRoot = getFsDbRoot();
  if (token) {
    await commitFsWrites(
      [
        {
          update: {
            name: `${dbRoot}/documents/user_subscriptions/${params.uid}`,
            fields: toFsFields({
              uid: updatedSub.uid,
              email: updatedSub.email || '',
              displayName: updatedSub.displayName || '',
              planId: updatedSub.planId,
              status: updatedSub.status,
              billingCycle: updatedSub.billingCycle,
              startedAtMs: updatedSub.startedAtMs,
              expiresAtMs: updatedSub.expiresAtMs,
              vipBadge: updatedSub.vipBadge,
              blueVerified: true,
              verifiedAtMs,
              grantedByUid: updatedSub.grantedByUid || '',
              lastPaymentRequestId: updatedSub.lastPaymentRequestId || '',
              updatedAtMs: updatedSub.updatedAtMs,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        {
          update: {
            name: `${dbRoot}/documents/public_plan_badges/${params.uid}`,
            fields: toFsFields({
              uid: params.uid,
              planId: updatedSub.planId,
              vipBadge: updatedSub.vipBadge,
              blueVerified: true,
              expiresAtMs: updatedSub.expiresAtMs,
              updatedAtMs: nowMs,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        buildAuditWrite(auditEntry, dbRoot),
        buildNotificationWrite({
          notifId: `notif_chk_sub_${nowMs.toString(36)}_${rand}`,
          title: `Blue Verified & ${planCfg.name} Activated`,
          message: `Payment verified via ${params.providerId.toUpperCase()}. Your ${planCfg.name} and Blue Verified Badge are now active for ${durationDays} days!`,
          priority: 'high',
          targetUid: params.uid,
          createdByUid: params.uid,
          createdAtMs: nowMs,
          dbRoot,
        }),
      ],
      token
    ).catch(() => false);
  }

  store.subscriptions[params.uid] = updatedSub;
  store.auditLogs.push(auditEntry);
  saveStore(store);
  return updatedSub;
}

