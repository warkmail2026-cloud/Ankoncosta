import crypto from 'node:crypto';
import fs from 'node:fs';
import { GoogleGenAI } from '@google/genai';
import type express from 'express';
import {
  getServerDataFilePath,
  hasFirebaseServiceAccountConfigured,
  isServerlessRuntime,
  readFirebaseAppletConfig,
  readServiceAccountCredentials,
  resolveAssetFilePath,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import {
  isAuthorizedAdmin,
  getBillingConfigSnapshot,
  updateBillingConfigDirect,
} from './serverBilling.ts';
import {
  PRIMARY_MAIN_SUPER_ADMIN_EMAILS,
  resolveCallerAdminHierarchy,
} from './serverAdminHierarchy.ts';
import {
  getAi360ConfigSnapshot,
  getAi360HealthSnapshot,
  updateAi360ConfigDirect,
} from './serverAi360.ts';
import {
  getGlobalNotificationConfig,
  saveGlobalNotificationConfig,
} from './serverGlobalNotifications.ts';
import { getPublicVapidKey, getRegisteredPushSummary } from './serverPush.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const ACTIVITY_FILE = getServerDataFilePath('.ai-admin-control-history.json', __dirname);
const ADMIN_AI_MODEL = 'gemini-3.5-flash-lite';
const MAX_HISTORY = 250;

export type AiAdminSettingId =
  | 'push_notifications'
  | 'subscription_billing'
  | 'harassment_ai'
  | 'ai_modules'
  | 'maintenance_mode'
  | 'registrations_auth'
  | 'core_tabs_features'
  | 'welcome_notice'
  | 'branding_audio';

export type AiAdminFieldType = 'boolean' | 'select' | 'text' | 'textarea' | 'number';

export interface AiAdminSettingFieldMeta {
  key: string;
  label: string;
  description?: string;
  type: AiAdminFieldType;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  step?: number;
  sensitive?: boolean;
  unit?: string;
}

export interface AiAdminSettingCardMeta {
  id: AiAdminSettingId;
  title: string;
  category: string;
  storageSource: 'server_notifications' | 'server_billing' | 'server_ai360' | 'firestore_system' | 'firestore_welcome';
  adminSectionId: string;
  summary: string;
  keywords: string[];
  sensitive: boolean;
  permissionHint: 'canManageNotifications' | 'canManagePayments' | 'canManageSettings' | 'canManageFeatures';
  fields: AiAdminSettingFieldMeta[];
}

export interface AiAdminActivityEntry {
  id: string;
  timestampMs: number;
  actorUid: string;
  actorEmail: string;
  actorLevel: string;
  action: 'setting_updated' | 'diagnostic_run' | 'chat_query' | 'blocked_unauthorized';
  settingId?: string;
  summary: string;
  changes?: Array<{ key: string; before: unknown; after: unknown }>;
  status: 'ok' | 'warning' | 'blocked';
  firestoreSynced?: boolean;
  prevHash: string;
  entryHash: string;
}

export interface AiAdminDiagnosticItem {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'error';
  summary: string;
  detail: string;
  actionLabel?: string;
  consoleUrl?: string;
  requiredRole?: string;
}

export interface AiAdminProposedChange {
  settingId: AiAdminSettingId;
  fieldKey: string;
  label: string;
  currentValue: unknown;
  proposedValue: unknown;
  requiresConfirmation: boolean;
}

export interface AiAdminMissingFeatureInfo {
  requestedName: string;
  explanation: string;
  missingComponents: string[];
  suggestedNextStep: string;
  previewMockTitle: string;
  previewMockDescription: string;
}

export interface AiAdminChatResponse {
  ok: true;
  reply: string;
  matchedSettingIds: AiAdminSettingId[];
  proposedChanges: AiAdminProposedChange[];
  missingFeature: AiAdminMissingFeatureInfo | null;
  openPreviewFor: AiAdminSettingId | null;
  diagnosticRequested: boolean;
  modelUsed: string;
  latencyMs: number;
  aiUnavailable?: boolean;
}

export const AI_ADMIN_SETTINGS_CATALOG: AiAdminSettingCardMeta[] = [
  {
    id: 'push_notifications',
    title: 'Push Notification & Broadcast Control',
    category: 'Notifications',
    storageSource: 'server_notifications',
    adminSectionId: 'notifications_admin',
    summary: 'Real-time FCM/Web Push master switches, quiet-hours DND respect, retention & inbox limits.',
    keywords: ['push', 'notification', 'notifications', 'fcm', 'alert', 'broadcast', 'dnd', 'নোটিফিকেশন', 'পুশ'],
    sensitive: true,
    permissionHint: 'canManageNotifications',
    fields: [
      { key: 'enabled', label: 'Master Notification System', type: 'boolean', sensitive: true, description: 'Enable or pause global push and inbox delivery.' },
      { key: 'quietHoursRespectUserDnd', label: 'Respect User Quiet Hours / DND', type: 'boolean', description: 'Delay non-urgent pushes during user Do Not Disturb hours.' },
      { key: 'retentionDays', label: 'Notification Retention', type: 'number', min: 1, max: 365, unit: 'days' },
      { key: 'maxInboxPerUser', label: 'Max Inbox Items / User', type: 'number', min: 10, max: 500 },
      { key: 'cat_admin_push', label: 'Admin Announcements Push', type: 'boolean' },
      { key: 'cat_messages_push', label: 'Message Push Alerts', type: 'boolean' },
      { key: 'cat_payments_push', label: 'Payment Alert Pushes', type: 'boolean' },
      { key: 'cat_security_push', label: 'Security Alert Pushes', type: 'boolean', sensitive: true },
    ],
  },
  {
    id: 'subscription_billing',
    title: 'Subscription & Payment System',
    category: 'Billing & Revenue',
    storageSource: 'server_billing',
    adminSectionId: 'plan_payments',
    summary: 'Facebook-style manual subscription system, plan availability, bKash/Nagad channels & pricing.',
    keywords: ['subscription', 'payment', 'billing', 'plan', 'bkash', 'nagad', 'vip', 'blue badge', 'pro', 'সাবস্ক্রিপশন', 'পেমেন্ট'],
    sensitive: true,
    permissionHint: 'canManagePayments',
    fields: [
      { key: 'paymentSystemEnabled', label: 'Subscription & Payment System LIVE', type: 'boolean', sensitive: true, description: 'Turn OFF to show Preparation Mode to users.' },
      { key: 'preparationNotice', label: 'Preparation Mode Notice', type: 'textarea', description: 'Displayed when payments are paused.' },
      { key: 'bkash_enabled', label: 'bKash Payment Channel', type: 'boolean' },
      { key: 'nagad_enabled', label: 'Nagad Payment Channel', type: 'boolean' },
      { key: 'blue_badge_enabled', label: 'Blue Badge Plan Enabled', type: 'boolean' },
      { key: 'blue_badge_monthly', label: 'Blue Badge Monthly Price', type: 'number', min: 0, max: 50000, unit: 'BDT' },
      { key: 'paid_enabled', label: 'Pro Plan Enabled', type: 'boolean' },
      { key: 'paid_monthly', label: 'Pro Monthly Price', type: 'number', min: 0, max: 50000, unit: 'BDT' },
      { key: 'vip_enabled', label: 'VIP Plan Enabled', type: 'boolean' },
      { key: 'vip_monthly', label: 'VIP Monthly Price', type: 'number', min: 0, max: 100000, unit: 'BDT' },
    ],
  },
  {
    id: 'harassment_ai',
    title: 'Harassment AI 2.0 & Safety Shield',
    category: 'AI & Safety',
    storageSource: 'server_ai360',
    adminSectionId: 'ai360_safety',
    summary: 'Real Gemini contextual harassment detection across Bangla, Banglish, English & mixed chats.',
    keywords: ['harassment', 'safety', 'toxicity', 'moderation', 'link guard', 'scam', 'spam', 'হ্যারাসমেন্ট', 'সেফটি', 'গালি'],
    sensitive: true,
    permissionHint: 'canManageSettings',
    fields: [
      { key: 'antiHarassment', label: 'Harassment AI 2.0 Enabled', type: 'boolean', sensitive: true },
      { key: 'autoAnalysisEnabled', label: 'Automatic Message Analysis', type: 'boolean' },
      {
        key: 'sensitivity',
        label: 'Detection Sensitivity',
        type: 'select',
        options: [
          { value: 'low', label: 'Low (Conservative)' },
          { value: 'balanced', label: 'Balanced (Recommended)' },
          { value: 'strict', label: 'Strict (Maximum Safety)' },
        ],
      },
      { key: 'autoPunishHighConfidenceOnly', label: 'Never Auto-Punish Uncertain Predictions', type: 'boolean', sensitive: true },
      { key: 'autoPunishMinConfidence', label: 'Extreme Escalation Min Confidence', type: 'number', min: 70, max: 99, unit: '%' },
      { key: 'linkGuard', label: 'Malicious Link Guard', type: 'boolean' },
      { key: 'antiScam', label: 'Anti-Scam Detector', type: 'boolean' },
      { key: 'antiSpam', label: 'Anti-Spam Burst Guard', type: 'boolean' },
      { key: 'emergencyAiShutdown', label: 'Emergency AI Shutdown', type: 'boolean', sensitive: true, description: 'Immediately halts all AI 360 modules.' },
    ],
  },
  {
    id: 'ai_modules',
    title: 'AI 360 Smart Modules',
    category: 'AI & Safety',
    storageSource: 'server_ai360',
    adminSectionId: 'ai360_control',
    summary: 'Toggle assistant chat, translation, smart replies, voice transcription & media moderation.',
    keywords: ['ai', 'smart reply', 'translation', 'translate', 'voice', 'transcription', 'summary', 'assistant', 'এআই'],
    sensitive: false,
    permissionHint: 'canManageFeatures',
    fields: [
      { key: 'smartAssistant', label: 'Smart AI Assistant', type: 'boolean' },
      { key: 'translation', label: 'Message Translation', type: 'boolean' },
      { key: 'smartReply', label: 'Smart Reply Suggestions', type: 'boolean' },
      { key: 'voiceTranscription', label: 'Voice-to-Text Transcription', type: 'boolean' },
      { key: 'chatSummary', label: 'Chat Summaries', type: 'boolean' },
      { key: 'mediaModeration', label: 'AI Media Moderation', type: 'boolean' },
      { key: 'fakeAccountDetection', label: 'Fake Account Risk Signals', type: 'boolean' },
    ],
  },
  {
    id: 'maintenance_mode',
    title: 'Maintenance Mode Banner',
    category: 'System & Ops',
    storageSource: 'firestore_system',
    adminSectionId: 'maintenance',
    summary: 'Display a global downtime banner and pause normal user actions during upgrades.',
    keywords: ['maintenance', 'downtime', 'offline', 'banner', 'lock app', 'মেইনটেন্যান্স', 'বন্ধ'],
    sensitive: true,
    permissionHint: 'canManageSettings',
    fields: [
      { key: 'maintenanceMode', label: 'Maintenance Mode Active', type: 'boolean', sensitive: true },
      { key: 'maintenanceTitle', label: 'Maintenance Title', type: 'text' },
      { key: 'maintenanceMessage', label: 'Maintenance Message', type: 'textarea' },
      { key: 'maintenanceWindow', label: 'Expected Window', type: 'text' },
    ],
  },
  {
    id: 'registrations_auth',
    title: 'Registration & Security Policies',
    category: 'Security & Auth',
    storageSource: 'firestore_system',
    adminSectionId: 'auth_settings',
    summary: 'Control new account signups, email verification rules, password length & session timeout.',
    keywords: ['auth', 'login', 'register', 'registration', 'signup', 'password', 'session', 'verification', 'লগইন', 'সাইনআপ'],
    sensitive: true,
    permissionHint: 'canManageSettings',
    fields: [
      { key: 'allowNewRegistrations', label: 'Allow New Registrations', type: 'boolean', sensitive: true },
      { key: 'requireEmailVerification', label: 'Require Email Verification', type: 'boolean', sensitive: true },
      { key: 'adminSessionTimeoutMin', label: 'Admin Session Timeout', type: 'number', min: 5, max: 720, unit: 'min' },
      { key: 'passwordMinLength', label: 'Minimum Password Length', type: 'number', min: 6, max: 32, unit: 'chars' },
    ],
  },
  {
    id: 'core_tabs_features',
    title: 'Core Tabs & Media Limits',
    category: 'Features',
    storageSource: 'firestore_system',
    adminSectionId: 'features',
    summary: 'Show or hide Discover, TikTok videos, and Communities tabs plus upload & retention limits.',
    keywords: ['discover', 'tiktok', 'video', 'videos', 'community', 'communities', 'upload', 'limit', 'retention', 'feature', 'ফিচার', 'ট্যাব'],
    sensitive: false,
    permissionHint: 'canManageFeatures',
    fields: [
      { key: 'enableDiscoverTab', label: 'Discover Social Tab', type: 'boolean' },
      { key: 'enableTikTokTab', label: 'TikTok Short Video Tab', type: 'boolean' },
      { key: 'enableCommunitiesTab', label: 'Communities Tab', type: 'boolean' },
      { key: 'maxUploadSizeMb', label: 'Max Upload Size', type: 'number', min: 1, max: 500, unit: 'MB' },
      { key: 'messageRetentionDays', label: 'Message Retention', type: 'number', min: 0, max: 3650, unit: 'days' },
    ],
  },
  {
    id: 'welcome_notice',
    title: 'Welcome Notice Popup',
    category: 'Notifications',
    storageSource: 'firestore_welcome',
    adminSectionId: 'welcome_notice',
    summary: 'First-visit animated greeting popup with custom theme, animation style & CTA button.',
    keywords: ['welcome', 'popup', 'notice', 'modal', 'greeting', 'announcement', 'ওয়েলকাম', 'পপআপ'],
    sensitive: false,
    permissionHint: 'canManageNotifications',
    fields: [
      { key: 'enabled', label: 'Welcome Popup Enabled', type: 'boolean' },
      { key: 'title', label: 'Popup Title', type: 'text' },
      { key: 'message', label: 'Popup Message', type: 'textarea' },
      { key: 'badgeText', label: 'Badge Label', type: 'text' },
      { key: 'ctaLabel', label: 'Button Label', type: 'text' },
      {
        key: 'theme',
        label: 'Theme Color',
        type: 'select',
        options: [
          { value: 'emerald', label: 'Emerald (NEXUS)' },
          { value: 'midnight', label: 'Midnight Dark' },
          { value: 'ocean', label: 'Ocean Blue' },
          { value: 'amber', label: 'Amber Gold' },
        ],
      },
      {
        key: 'animationStyle',
        label: 'Animation Style',
        type: 'select',
        options: [
          { value: 'spring', label: 'Spring Bounce' },
          { value: 'fade', label: 'Smooth Fade' },
          { value: 'slide', label: 'Slide Up' },
          { value: 'zoom', label: 'Zoom Pop' },
        ],
      },
      {
        key: 'showFrequency',
        label: 'Show Frequency',
        type: 'select',
        options: [
          { value: 'once_per_version', label: 'Once Per Version' },
          { value: 'every_session', label: 'Every Session' },
          { value: 'always', label: 'Always' },
        ],
      },
    ],
  },
  {
    id: 'branding_audio',
    title: 'App Branding & Welcome Audio',
    category: 'Branding',
    storageSource: 'firestore_system',
    adminSectionId: 'branding_identity',
    summary: 'Application display name, email sender identity, background music & launch welcome voice.',
    keywords: ['branding', 'name', 'app name', 'voice', 'music', 'audio', 'sound', 'email', 'ব্র্যান্ডিং', 'নাম', 'অডিও'],
    sensitive: false,
    permissionHint: 'canManageSettings',
    fields: [
      { key: 'appName', label: 'App Display Name', type: 'text' },
      { key: 'emailSenderName', label: 'Email Sender Name', type: 'text' },
      { key: 'welcomeVoiceEnabled', label: 'Welcome Voice Greeting', type: 'boolean' },
      { key: 'welcomeVoiceText', label: 'Welcome Voice Text', type: 'text' },
      { key: 'bgMusicAutoPlay', label: 'Background Music Auto-Play', type: 'boolean' },
    ],
  },
];

let activityHistory: AiAdminActivityEntry[] = [];
let historyLoaded = false;

function loadHistory(): void {
  if (historyLoaded) return;
  historyLoaded = true;
  try {
    if (fs.existsSync(ACTIVITY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ACTIVITY_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        activityHistory = parsed.slice(0, MAX_HISTORY);
      }
    }
  } catch {
    activityHistory = [];
  }
}

function saveHistory(): void {
  try {
    fs.writeFileSync(ACTIVITY_FILE, JSON.stringify(activityHistory.slice(0, MAX_HISTORY), null, 2), {
      mode: 0o600,
    });
  } catch {
    // Non-fatal in read-only runtimes
  }
}

function appendActivity(entry: Omit<AiAdminActivityEntry, 'id' | 'timestampMs' | 'prevHash' | 'entryHash'>): AiAdminActivityEntry {
  loadHistory();
  const prevHash = activityHistory[0]?.entryHash || 'GENESIS';
  const timestampMs = Date.now();
  const id = `aa_${timestampMs.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const hashPayload = JSON.stringify({ id, timestampMs, prevHash, actorUid: entry.actorUid, action: entry.action, settingId: entry.settingId, summary: entry.summary });
  const entryHash = crypto.createHash('sha256').update(hashPayload).digest('hex').slice(0, 24);
  const full: AiAdminActivityEntry = {
    id,
    timestampMs,
    prevHash,
    entryHash,
    ...entry,
  };
  activityHistory.unshift(full);
  if (activityHistory.length > MAX_HISTORY) activityHistory.length = MAX_HISTORY;
  saveHistory();
  return full;
}

function extractBearer(authHeader?: string): string {
  const raw = String(authHeader || '').trim();
  return raw.toLowerCase().startsWith('bearer ') ? raw.slice(7).trim() : '';
}

async function authorizeAiAdmin(req: express.Request, res: express.Response): Promise<{
  uid: string;
  email: string;
  level: string;
  idToken: string;
  permissions: Record<string, boolean>;
} | null> {
  const idToken = extractBearer(req.headers.authorization);
  if (!idToken) {
    res.status(401).json({ ok: false, error: 'Authentication required. Please sign in as Admin.' });
    return null;
  }
  let authUser: { uid: string; email?: string; emailVerified?: boolean };
  try {
    authUser = await verifyFirebaseBearerToken(req.headers.authorization);
  } catch {
    res.status(401).json({ ok: false, error: 'Invalid or expired Firebase ID token.' });
    return null;
  }

  const email = String(authUser.email || '').trim().toLowerCase();
  const isOwner = PRIMARY_MAIN_SUPER_ADMIN_EMAILS.has(email);
  const hierarchyRecord = await resolveCallerAdminHierarchy(authUser.uid, email, idToken);
  const billingAdmin = hierarchyRecord?.active
    ? true
    : await isAuthorizedAdmin(authUser.uid, email, idToken).catch(() => false);

  if (!isOwner && !hierarchyRecord?.active && !billingAdmin) {
    appendActivity({
      actorUid: authUser.uid,
      actorEmail: email || 'unknown',
      actorLevel: 'unauthorized',
      action: 'blocked_unauthorized',
      summary: `Blocked unauthorized AI Admin request to ${req.path}.`,
      status: 'blocked',
    });
    res.status(403).json({ ok: false, error: 'Authorized Admin privileges are required to use NEXUS AI ADMIN.' });
    return null;
  }

  const fullPerms = isOwner || hierarchyRecord?.level === 'main_super_admin' || billingAdmin;
  const p = hierarchyRecord?.permissions;
  return {
    uid: authUser.uid,
    email,
    level: isOwner ? 'main_super_admin' : hierarchyRecord?.level || 'admin',
    idToken,
    permissions: {
      canManageUsers: fullPerms || Boolean(p?.canManageUsers),
      canManagePayments: fullPerms || Boolean(p?.canManagePayments),
      canManageFeatures: fullPerms || Boolean(p?.canManageFeatures),
      canManageSettings: fullPerms || Boolean(p?.canManageSettings),
      canManageNotifications: fullPerms || Boolean(p?.canManageNotifications),
      canManageGames: fullPerms || Boolean(p?.canManageGames),
      canManageFirebase: fullPerms || Boolean(p?.canManageFirebase),
      canManageAdmins: fullPerms || Boolean(p?.canManageAdmins),
    },
  };
}

function flattenServerValues(params: {
  notif: Awaited<ReturnType<typeof getGlobalNotificationConfig>>;
  billing: Awaited<ReturnType<typeof getBillingConfigSnapshot>>;
  ai360: ReturnType<typeof getAi360ConfigSnapshot>;
}): Record<AiAdminSettingId, Record<string, unknown>> {
  const { notif, billing, ai360 } = params;
  return {
    push_notifications: {
      enabled: notif.enabled,
      quietHoursRespectUserDnd: notif.quietHoursRespectUserDnd,
      retentionDays: notif.retentionDays,
      maxInboxPerUser: notif.maxInboxPerUser,
      cat_admin_push: Boolean(notif.categories?.admin?.pushEnabled ?? true),
      cat_messages_push: Boolean(notif.categories?.messages?.pushEnabled ?? true),
      cat_payments_push: Boolean(notif.categories?.payments?.pushEnabled ?? true),
      cat_security_push: Boolean(notif.categories?.security?.pushEnabled ?? true),
    },
    subscription_billing: {
      paymentSystemEnabled: billing.paymentSystemEnabled,
      preparationNotice: billing.preparationNotice,
      bkash_enabled: Boolean(billing.bkash?.enabled),
      nagad_enabled: Boolean(billing.nagad?.enabled),
      blue_badge_enabled: Boolean(billing.plans?.blue_badge?.enabled),
      blue_badge_monthly: Number(billing.plans?.blue_badge?.monthlyPriceBdt ?? 0),
      paid_enabled: Boolean(billing.plans?.paid?.enabled),
      paid_monthly: Number(billing.plans?.paid?.monthlyPriceBdt ?? 0),
      vip_enabled: Boolean(billing.plans?.vip?.enabled),
      vip_monthly: Number(billing.plans?.vip?.monthlyPriceBdt ?? 0),
    },
    harassment_ai: {
      antiHarassment: Boolean(ai360.modules.antiHarassment),
      autoAnalysisEnabled: Boolean(ai360.autoAnalysisEnabled),
      sensitivity: ai360.sensitivity,
      autoPunishHighConfidenceOnly: Boolean(ai360.autoPunishHighConfidenceOnly),
      autoPunishMinConfidence: Number(ai360.autoPunishMinConfidence ?? 92),
      linkGuard: Boolean(ai360.modules.linkGuard),
      antiScam: Boolean(ai360.modules.antiScam),
      antiSpam: Boolean(ai360.modules.antiSpam),
      emergencyAiShutdown: Boolean(ai360.emergencyAiShutdown),
    },
    ai_modules: {
      smartAssistant: Boolean(ai360.modules.smartAssistant),
      translation: Boolean(ai360.modules.translation),
      smartReply: Boolean(ai360.modules.smartReply),
      voiceTranscription: Boolean(ai360.modules.voiceTranscription),
      chatSummary: Boolean(ai360.modules.chatSummary),
      mediaModeration: Boolean(ai360.modules.mediaModeration),
      fakeAccountDetection: Boolean(ai360.modules.fakeAccountDetection),
    },
    maintenance_mode: {},
    registrations_auth: {},
    core_tabs_features: {},
    welcome_notice: {},
    branding_audio: {},
  };
}

async function runLiveDiagnostics(caller: {
  uid: string;
  email: string;
  level: string;
  idToken: string;
  permissions: Record<string, boolean>;
}): Promise<{
  checkedAtMs: number;
  projectId: string;
  firestoreDatabaseId: string;
  overallStatus: 'ok' | 'warning' | 'error';
  items: AiAdminDiagnosticItem[];
}> {
  const cfg = readFirebaseAppletConfig(__dirname);
  const items: AiAdminDiagnosticItem[] = [];
  const projectId = cfg.projectId || '';
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const iamUrl = projectId
    ? `https://console.cloud.google.com/iam-admin/iam?project=${encodeURIComponent(projectId)}`
    : 'https://console.cloud.google.com/iam-admin/iam';
  const firestoreUrl = projectId
    ? `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore/databases/${encodeURIComponent(dbId)}/data`
    : 'https://console.firebase.google.com/';
  const storageUrl = projectId
    ? `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/storage`
    : 'https://console.firebase.google.com/';
  const rtdbUrlConsole = projectId
    ? `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/database`
    : 'https://console.firebase.google.com/';

  // 1. Firebase Config
  items.push({
    id: 'firebase_config',
    label: 'Firebase Connection Config',
    status: projectId && dbId ? 'ok' : 'error',
    summary: projectId ? `Connected to ${projectId} (${dbId})` : 'Missing Firebase projectId',
    detail: `Project: ${projectId || 'unset'} · Firestore DB: ${dbId} · RTDB fallback: ${cfg.databaseURL || 'not configured'}.`,
    consoleUrl: firestoreUrl,
  });

  // 2. Firestore live probe
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const probeUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/test/connection`;
    const res = await fetch(probeUrl, {
      headers: caller.idToken ? { Authorization: `Bearer ${caller.idToken}` } : {},
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (res.ok) {
      items.push({
        id: 'firestore_access',
        label: 'Firestore Database Permissions',
        status: 'ok',
        summary: 'Firestore REST read verified (HTTP 200)',
        detail: `Database "${dbId}" responded cleanly to authorized read probe.`,
        consoleUrl: firestoreUrl,
      });
    } else if (res.status === 404) {
      items.push({
        id: 'firestore_access',
        label: 'Firestore Database Permissions',
        status: 'ok',
        summary: 'Database active & reachable (test/connection doc absent)',
        detail: 'Firestore API and named database are reachable (HTTP 404 means the sentinel document does not exist yet, not a permission block).',
        consoleUrl: firestoreUrl,
      });
    } else if (res.status === 403) {
      items.push({
        id: 'firestore_access',
        label: 'Firestore Database Permissions',
        status: 'error',
        summary: 'Permission denied (HTTP 403)',
        detail: `Grant the least-privilege role "Cloud Datastore User" (roles/datastore.user) to the accessing account in Google Cloud IAM.`,
        actionLabel: 'Open IAM Console',
        consoleUrl: iamUrl,
        requiredRole: 'roles/datastore.user',
      });
    } else {
      items.push({
        id: 'firestore_access',
        label: 'Firestore Database Permissions',
        status: 'warning',
        summary: `Firestore probe returned HTTP ${res.status}`,
        detail: 'Check Firestore API enablement and database status in Firebase Console.',
        consoleUrl: firestoreUrl,
      });
    }
  } catch (err) {
    items.push({
      id: 'firestore_access',
      label: 'Firestore Database Permissions',
      status: 'warning',
      summary: 'Network timeout probing Firestore REST API',
      detail: err instanceof Error ? err.message : 'Unable to reach firestore.googleapis.com.',
      consoleUrl: firestoreUrl,
    });
  }

  // 3. Firebase Admin SDK / Service Account
  const hasSa = hasFirebaseServiceAccountConfigured();
  const saCreds = readServiceAccountCredentials();
  items.push({
    id: 'admin_sdk',
    label: 'Server Admin SDK (Service Account)',
    status: hasSa ? 'ok' : 'warning',
    summary: hasSa ? 'Service Account configured' : 'FIREBASE_SERVICE_ACCOUNT_JSON not set',
    detail: hasSa
      ? `Active server identity domain: ${saCreds?.clientEmail.split('@')[1] || 'configured'} (private key kept server-side).`
      : 'ID token verification works, but background cross-user Firestore writes and serverless persistence need FIREBASE_SERVICE_ACCOUNT_JSON in Netlify/Cloud env vars.',
    actionLabel: 'Open Service Accounts',
    consoleUrl: `https://console.cloud.google.com/iam-admin/serviceaccounts?project=${encodeURIComponent(projectId)}`,
    requiredRole: 'roles/datastore.user',
  });

  // 4. Storage Rules & Admin Alignment
  const storageRulesPath = resolveAssetFilePath(['storage.rules'], __dirname);
  const storageRulesText = storageRulesPath ? fs.readFileSync(storageRulesPath, 'utf8') : '';
  const callerMatchesStoragePrimary = Boolean(
    caller.email && storageRulesText.toLowerCase().includes(caller.email.toLowerCase())
  );
  items.push({
    id: 'storage_permissions',
    label: 'Firebase Storage & Rules',
    status: !storageRulesPath ? 'warning' : callerMatchesStoragePrimary || PRIMARY_MAIN_SUPER_ADMIN_EMAILS.has(caller.email) ? 'ok' : 'warning',
    summary: !storageRulesPath
      ? 'storage.rules not bundled in runtime'
      : callerMatchesStoragePrimary
        ? 'Storage rules aligned with active Admin'
        : 'Storage primary admin email differs from current session',
    detail: callerMatchesStoragePrimary
      ? 'Branding/game asset uploads and admin deletes are authorized by storage.rules.'
      : `storage.rules currently restricts primary admin actions to listed owner email(s). Sign in as the rules owner email (${Array.from(PRIMARY_MAIN_SUPER_ADMIN_EMAILS).join(', ')}) or update storage.rules and deploy.`,
    consoleUrl: storageUrl,
  });

  // 5. Realtime Database Audit
  const rtdbRulesPath = resolveAssetFilePath(['database.rules.json'], __dirname);
  const rawAppletPath = resolveAssetFilePath(['firebase-applet-config.json'], __dirname);
  const rawApplet = rawAppletPath ? (JSON.parse(fs.readFileSync(rawAppletPath, 'utf8')) as { databaseURL?: string; recaptchaSiteKey?: string }) : {};
  items.push({
    id: 'rtdb_status',
    label: 'Realtime Database (Presence/Games)',
    status: rawApplet.databaseURL ? 'ok' : 'warning',
    summary: rawApplet.databaseURL ? 'Explicit databaseURL configured' : 'Using default fallback databaseURL',
    detail: rawApplet.databaseURL
      ? `RTDB rules file: ${rtdbRulesPath ? 'present' : 'missing'}.`
      : 'databaseURL is omitted in firebase-applet-config.json; verify Realtime Database is created in Firebase Console if using RTDB presence/rooms.',
    consoleUrl: rtdbUrlConsole,
  });

  // 6. Push Notifications / FCM / VAPID
  const hasVapidEnv = Boolean(
    (process.env.VAPID_PUBLIC_KEY || '').trim() && (process.env.VAPID_PRIVATE_KEY || '').trim()
  );
  const pushSwPath = resolveAssetFilePath(['public', 'firebase-messaging-sw.js'], __dirname);
  const pushSummary = getRegisteredPushSummary();
  let publicVapidReady = false;
  try {
    publicVapidReady = Boolean(getPublicVapidKey());
  } catch {
    publicVapidReady = false;
  }
  items.push({
    id: 'push_notifications',
    label: 'Push Notifications (FCM / VAPID / SW)',
    status: hasVapidEnv && pushSwPath ? 'ok' : publicVapidReady && pushSwPath ? 'warning' : 'error',
    summary: hasVapidEnv
      ? `Ready (${pushSummary.totalDevices} devices · env VAPID)`
      : publicVapidReady
        ? `Local VAPID active (${pushSummary.totalDevices} devices) — set env keys for Netlify`
        : 'VAPID push keys missing',
    detail: hasVapidEnv
      ? 'FCM service worker and persistent VAPID keys are configured for web/PWA/supported Android.'
      : 'On Netlify serverless deployments, auto-generated local VAPID keys reset on cold starts. Set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT in Netlify environment variables.',
    consoleUrl: `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/settings/cloudmessaging`,
  });

  // 7. Authentication & Admin Authorization
  const isRulesPrimary = PRIMARY_MAIN_SUPER_ADMIN_EMAILS.has(caller.email);
  items.push({
    id: 'admin_auth',
    label: 'Authentication & Admin Authorization',
    status: isRulesPrimary || caller.level === 'main_super_admin' ? 'ok' : 'warning',
    summary: `Verified as ${caller.level.replace(/_/g, ' ')} (${caller.email || caller.uid.slice(0, 8)})`,
    detail: isRulesPrimary
      ? 'Server token verified and matches primary rules owner account.'
      : `Token verified by backend hierarchy as "${caller.level}". Primary Firestore/Storage rules owner email is ${Array.from(PRIMARY_MAIN_SUPER_ADMIN_EMAILS).join(', ')}.`,
    consoleUrl: `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/authentication/users`,
  });

  // 8. Gemini AI Backend Health
  const aiHealth = getAi360HealthSnapshot();
  items.push({
    id: 'gemini_ai',
    label: 'Gemini AI Backend Engine',
    status: !aiHealth.hasGeminiKey ? 'error' : aiHealth.emergencyAiShutdown ? 'warning' : 'ok',
    summary: !aiHealth.hasGeminiKey
      ? 'GEMINI_API_KEY missing'
      : aiHealth.emergencyAiShutdown
        ? 'Emergency AI Shutdown is ON'
        : `Active (${aiHealth.activeModel})`,
    detail: !aiHealth.hasGeminiKey
      ? 'Set GEMINI_API_KEY in server environment variables (and Netlify Environment Variables for production).'
      : `Failures recorded: ${aiHealth.errorCount}${aiHealth.lastError ? ` · Last error: ${aiHealth.lastError.slice(0, 120)}` : ''}.`,
  });

  // 9. Production API / Netlify / CORS
  const serverless = isServerlessRuntime();
  const hasAppUrl = Boolean((process.env.APP_URL || process.env.URL || process.env.PUBLIC_API_URL || '').trim());
  const netlifyTomlExists = Boolean(resolveAssetFilePath(['netlify.toml'], __dirname));
  items.push({
    id: 'production_api',
    label: 'Production API & Netlify Routing',
    status: netlifyTomlExists ? (serverless || hasAppUrl ? 'ok' : 'warning') : 'warning',
    summary: serverless
      ? 'Running in serverless mode (Netlify Functions)'
      : `Express server running · netlify.toml ${netlifyTomlExists ? 'found' : 'missing'}`,
    detail: `APP_URL/URL configured: ${hasAppUrl ? 'Yes' : 'No'} · App Check reCAPTCHA site key: ${rawApplet.recaptchaSiteKey ? 'Configured' : 'Optional (not set)'}.`,
  });

  const hasError = items.some((i) => i.status === 'error');
  const hasWarning = items.some((i) => i.status === 'warning');
  return {
    checkedAtMs: Date.now(),
    projectId,
    firestoreDatabaseId: dbId,
    overallStatus: hasError ? 'error' : hasWarning ? 'warning' : 'ok',
    items,
  };
}

function coerceFieldValue(meta: AiAdminSettingFieldMeta, raw: unknown): unknown {
  if (meta.type === 'boolean') return Boolean(raw);
  if (meta.type === 'number') {
    const n = Number(raw);
    if (!Number.isFinite(n)) return meta.min ?? 0;
    const min = meta.min ?? -1e9;
    const max = meta.max ?? 1e9;
    return Math.min(max, Math.max(min, Math.round(n)));
  }
  if (meta.type === 'select') {
    const val = String(raw || '').trim();
    if (meta.options && meta.options.some((o) => o.value === val)) return val;
    return meta.options?.[0]?.value ?? val;
  }
  return String(raw ?? '').trim().slice(0, meta.type === 'textarea' ? 1200 : 240);
}

function buildFallbackCatalogMatch(message: string): {
  matched: AiAdminSettingId[];
  diagnosticRequested: boolean;
} {
  const lower = message.toLowerCase();
  const matched: AiAdminSettingId[] = [];
  for (const card of AI_ADMIN_SETTINGS_CATALOG) {
    if (card.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      matched.push(card.id);
    }
  }
  const diagnosticRequested = /diagnos|health|status|permission|iam|error|firebase|netlify|storage|ডায়াগনস্টিক|স্ট্যাটাস|সমস্যা/.test(lower);
  return { matched: matched.slice(0, 3), diagnosticRequested };
}

export function registerAiAdminControlRoutes(app: express.Application): void {
  // 1. Load settings catalog + live server values
  app.get('/api/admin/ai-control/catalog', async (req, res) => {
    const caller = await authorizeAiAdmin(req, res);
    if (!caller) return;
    try {
      const [notif, billing] = await Promise.all([
        getGlobalNotificationConfig(caller.idToken),
        getBillingConfigSnapshot(caller.idToken),
      ]);
      const ai360 = getAi360ConfigSnapshot();
      res.json({
        ok: true,
        caller: {
          uid: caller.uid,
          email: caller.email,
          level: caller.level,
          permissions: caller.permissions,
        },
        catalog: AI_ADMIN_SETTINGS_CATALOG,
        serverValues: flattenServerValues({ notif, billing, ai360 }),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load AI Admin catalog.',
      });
    }
  });

  // 2. Real Gemini AI Admin Assistant Chat
  app.post('/api/admin/ai-control/chat', async (req, res) => {
    const caller = await authorizeAiAdmin(req, res);
    if (!caller) return;
    const startedAt = Date.now();
    const message = String(req.body?.message || '').trim().slice(0, 2000);
    const clientSnapshot =
      req.body?.clientSnapshot && typeof req.body.clientSnapshot === 'object'
        ? (req.body.clientSnapshot as Record<string, Record<string, unknown>>)
        : {};
    if (!message) {
      res.status(400).json({ ok: false, error: 'Please enter a command or question.' });
      return;
    }

    const [notif, billing] = await Promise.all([
      getGlobalNotificationConfig(caller.idToken).catch(() => getGlobalNotificationConfig()),
      getBillingConfigSnapshot(caller.idToken),
    ]);
    const ai360 = getAi360ConfigSnapshot();
    const serverVals = flattenServerValues({ notif, billing, ai360 });
    const mergedSnapshot: Record<string, Record<string, unknown>> = {
      ...serverVals,
      maintenance_mode: clientSnapshot.maintenance_mode || {},
      registrations_auth: clientSnapshot.registrations_auth || {},
      core_tabs_features: clientSnapshot.core_tabs_features || {},
      welcome_notice: clientSnapshot.welcome_notice || {},
      branding_audio: clientSnapshot.branding_audio || {},
    };

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      const fb = buildFallbackCatalogMatch(message);
      appendActivity({
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorLevel: caller.level,
        action: 'chat_query',
        summary: `AI key missing; returned direct catalog match for "${message.slice(0, 80)}".`,
        status: 'warning',
      });
      res.json({
        ok: true,
        reply:
          fb.matched.length > 0 || fb.diagnosticRequested
            ? 'GEMINI_API_KEY is not set on this server, so I matched the real settings card(s) directly from the live catalog.'
            : 'GEMINI_API_KEY is not configured on this server. Set it in your server environment to enable natural-language AI control.',
        matchedSettingIds: fb.matched,
        proposedChanges: [],
        missingFeature: null,
        openPreviewFor: null,
        diagnosticRequested: fb.diagnosticRequested,
        modelUsed: ADMIN_AI_MODEL,
        latencyMs: Date.now() - startedAt,
        aiUnavailable: true,
      } satisfies AiAdminChatResponse);
      return;
    }

    const compactCatalog = AI_ADMIN_SETTINGS_CATALOG.map((c) => ({
      id: c.id,
      title: c.title,
      summary: c.summary,
      sensitive: c.sensitive,
      fields: c.fields.map((f) => ({
        key: f.key,
        label: f.label,
        type: f.type,
        currentValue: mergedSnapshot[c.id]?.[f.key] ?? null,
        ...(f.options ? { options: f.options.map((o) => o.value) } : {}),
      })),
    }));

    const systemInstruction = [
      'You are NEXUS AI ADMIN, the intelligent chat-based Control Center inside NEXUS CHAT PRO.',
      'Respond naturally in the same language as the Admin (Bangla, Banglish, or English).',
      'YOUR PRIMARY JOB: Always bring the REAL interactive setting cards into chat by returning their exact IDs in matchedSettingIds whenever the Admin asks to see, find, toggle, edit, diagnose, or preview a setting.',
      'NEVER invent fake settings that are not in the provided catalog.',
      'If the Admin requests a change to an existing setting, include proposedChanges with exact settingId, fieldKey, label, currentValue, proposedValueJson (JSON-encoded string), and requiresConfirmation (true for sensitive changes or turning off core systems).',
      'If the Admin asks for a feature or setting that does NOT exist in the catalog (e.g., crypto payments, NFT marketplace, live video ads), set missingFeature with honest details and clearly state it is NOT implemented yet. Never pretend a development preview is a working feature.',
      'If the Admin asks about Firebase permissions, IAM, Storage, Firestore, Netlify, API health, push status, or "why is X not working", set diagnosticRequested: true.',
      'If the Admin explicitly asks to preview a setting, set openPreviewFor to its exact settingId.',
      'Keep reply concise (1-3 crisp sentences). Never mention API keys or secrets.',
    ].join('\n');

    const inputPayload = `ADMIN MESSAGE:\n${message}\n\nREAL LIVE SETTINGS CATALOG & VALUES:\n${JSON.stringify(compactCatalog)}`;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: ADMIN_AI_MODEL,
        input: inputPayload,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              matchedSettingIds: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: AI_ADMIN_SETTINGS_CATALOG.map((c) => c.id),
                },
              },
              proposedChanges: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    settingId: {
                      type: 'string',
                      enum: AI_ADMIN_SETTINGS_CATALOG.map((c) => c.id),
                    },
                    fieldKey: { type: 'string' },
                    label: { type: 'string' },
                    proposedValueJson: { type: 'string' },
                    requiresConfirmation: { type: 'boolean' },
                  },
                  required: ['settingId', 'fieldKey', 'label', 'proposedValueJson', 'requiresConfirmation'],
                },
              },
              hasMissingFeature: { type: 'boolean' },
              missingFeature: {
                type: 'object',
                properties: {
                  requestedName: { type: 'string' },
                  explanation: { type: 'string' },
                  missingComponents: { type: 'array', items: { type: 'string' } },
                  suggestedNextStep: { type: 'string' },
                  previewMockTitle: { type: 'string' },
                  previewMockDescription: { type: 'string' },
                },
              },
              openPreviewFor: { type: 'string' },
              diagnosticRequested: { type: 'boolean' },
            },
            required: ['reply', 'matchedSettingIds', 'proposedChanges', 'hasMissingFeature', 'diagnosticRequested'],
          },
        },
      });

      const rawText = (interaction.output_text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
      const parsed = JSON.parse(rawText || '{}') as {
        reply?: string;
        matchedSettingIds?: string[];
        proposedChanges?: Array<{
          settingId: string;
          fieldKey: string;
          label: string;
          proposedValueJson: string;
          requiresConfirmation: boolean;
        }>;
        hasMissingFeature?: boolean;
        missingFeature?: AiAdminMissingFeatureInfo;
        openPreviewFor?: string;
        diagnosticRequested?: boolean;
      };

      const validIds = new Set<string>(AI_ADMIN_SETTINGS_CATALOG.map((c) => c.id));
      const matchedSettingIds = Array.from(
        new Set((parsed.matchedSettingIds || []).filter((id) => validIds.has(id)))
      ) as AiAdminSettingId[];

      const proposedChanges: AiAdminProposedChange[] = [];
      for (const ch of parsed.proposedChanges || []) {
        if (!validIds.has(ch.settingId)) continue;
        const card = AI_ADMIN_SETTINGS_CATALOG.find((c) => c.id === ch.settingId);
        const field = card?.fields.find((f) => f.key === ch.fieldKey);
        if (!card || !field) continue;
        let decoded: unknown;
        try {
          decoded = JSON.parse(ch.proposedValueJson);
        } catch {
          decoded = ch.proposedValueJson;
        }
        proposedChanges.push({
          settingId: card.id,
          fieldKey: field.key,
          label: field.label,
          currentValue: mergedSnapshot[card.id]?.[field.key] ?? null,
          proposedValue: coerceFieldValue(field, decoded),
          requiresConfirmation: Boolean(ch.requiresConfirmation || field.sensitive || card.sensitive),
        });
        if (!matchedSettingIds.includes(card.id)) {
          matchedSettingIds.push(card.id);
        }
      }

      const openPreviewFor =
        parsed.openPreviewFor && validIds.has(parsed.openPreviewFor)
          ? (parsed.openPreviewFor as AiAdminSettingId)
          : null;
      if (openPreviewFor && !matchedSettingIds.includes(openPreviewFor)) {
        matchedSettingIds.push(openPreviewFor);
      }

      const missingFeature =
        parsed.hasMissingFeature && parsed.missingFeature?.requestedName
          ? {
              requestedName: String(parsed.missingFeature.requestedName).slice(0, 100),
              explanation: String(parsed.missingFeature.explanation || 'This feature is not currently implemented.').slice(0, 400),
              missingComponents: Array.isArray(parsed.missingFeature.missingComponents)
                ? parsed.missingFeature.missingComponents.slice(0, 6).map((x) => String(x).slice(0, 120))
                : [],
              suggestedNextStep: String(parsed.missingFeature.suggestedNextStep || 'Authorize implementation before adding to production.').slice(0, 260),
              previewMockTitle: String(parsed.missingFeature.previewMockTitle || parsed.missingFeature.requestedName).slice(0, 100),
              previewMockDescription: String(parsed.missingFeature.previewMockDescription || 'Conceptual development preview only — not wired to production backend.').slice(0, 260),
            }
          : null;

      appendActivity({
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorLevel: caller.level,
        action: 'chat_query',
        summary: `AI Admin query: "${message.slice(0, 90)}" → ${matchedSettingIds.join(', ') || (missingFeature ? 'missing feature' : parsed.diagnosticRequested ? 'diagnostics' : 'info')}.`,
        status: 'ok',
      });

      res.json({
        ok: true,
        reply: String(parsed.reply || 'Here are the matching live controls.').slice(0, 700),
        matchedSettingIds,
        proposedChanges,
        missingFeature,
        openPreviewFor,
        diagnosticRequested: Boolean(parsed.diagnosticRequested),
        modelUsed: ADMIN_AI_MODEL,
        latencyMs: Date.now() - startedAt,
      } satisfies AiAdminChatResponse);
    } catch (err) {
      const fb = buildFallbackCatalogMatch(message);
      const errMsg = err instanceof Error ? err.message : 'AI Admin model request failed.';
      res.status(502).json({
        ok: false,
        error: errMsg,
        fallbackMatchedSettingIds: fb.matched,
        diagnosticRequested: fb.diagnosticRequested,
      });
    }
  });

  // 3. Apply changes directly to real backend setting stores
  app.post('/api/admin/ai-control/apply', async (req, res) => {
    const caller = await authorizeAiAdmin(req, res);
    if (!caller) return;
    const settingId = String(req.body?.settingId || '') as AiAdminSettingId;
    const patch = (req.body?.patch && typeof req.body.patch === 'object' ? req.body.patch : {}) as Record<string, unknown>;
    const confirmed = Boolean(req.body?.confirmed);

    const card = AI_ADMIN_SETTINGS_CATALOG.find((c) => c.id === settingId);
    if (!card) {
      res.status(400).json({ ok: false, error: 'Unknown setting ID.' });
      return;
    }

    if (!caller.permissions[card.permissionHint]) {
      res.status(403).json({ ok: false, error: `Missing permission (${card.permissionHint}) to update ${card.title}.` });
      return;
    }

    const sanitized: Record<string, unknown> = {};
    let needsConfirm = card.sensitive;
    for (const [k, v] of Object.entries(patch)) {
      const field = card.fields.find((f) => f.key === k);
      if (!field) continue;
      sanitized[k] = coerceFieldValue(field, v);
      if (field.sensitive) needsConfirm = true;
    }
    if (Object.keys(sanitized).length === 0) {
      res.status(400).json({ ok: false, error: 'No valid editable fields provided.' });
      return;
    }
    if (needsConfirm && !confirmed) {
      res.status(409).json({
        ok: false,
        requiresConfirmation: true,
        error: `Confirmation required before applying changes to "${card.title}".`,
      });
      return;
    }

    try {
      const changes: Array<{ key: string; before: unknown; after: unknown }> = [];
      let firestoreSynced = false;
      let warning: string | undefined;

      if (settingId === 'push_notifications') {
        const before = await getGlobalNotificationConfig(caller.idToken);
        const nextCategories = { ...before.categories };
        for (const catKey of ['admin', 'messages', 'payments', 'security'] as const) {
          const patchKey = `cat_${catKey}_push`;
          if (typeof sanitized[patchKey] === 'boolean' && nextCategories[catKey]) {
            const prevVal = Boolean(nextCategories[catKey].pushEnabled);
            const nextVal = Boolean(sanitized[patchKey]);
            if (prevVal !== nextVal) changes.push({ key: patchKey, before: prevVal, after: nextVal });
            nextCategories[catKey] = { ...nextCategories[catKey], pushEnabled: nextVal };
          }
        }
        const topPatch: Record<string, unknown> = { categories: nextCategories };
        for (const key of ['enabled', 'quietHoursRespectUserDnd', 'retentionDays', 'maxInboxPerUser'] as const) {
          if (key in sanitized) {
            const prevVal = before[key];
            if (prevVal !== sanitized[key]) changes.push({ key, before: prevVal, after: sanitized[key] });
            topPatch[key] = sanitized[key];
          }
        }
        await saveGlobalNotificationConfig({
          config: topPatch,
          adminUid: caller.uid,
          adminEmail: caller.email,
          idToken: caller.idToken,
        });
        firestoreSynced = true;
      } else if (settingId === 'subscription_billing') {
        const before = await getBillingConfigSnapshot(caller.idToken);
        const billingPatch: Record<string, unknown> = {};
        if (typeof sanitized.paymentSystemEnabled === 'boolean') {
          if (before.paymentSystemEnabled !== sanitized.paymentSystemEnabled) {
            changes.push({ key: 'paymentSystemEnabled', before: before.paymentSystemEnabled, after: sanitized.paymentSystemEnabled });
          }
          billingPatch.paymentSystemEnabled = sanitized.paymentSystemEnabled;
        }
        if (typeof sanitized.preparationNotice === 'string') {
          changes.push({ key: 'preparationNotice', before: before.preparationNotice, after: sanitized.preparationNotice });
          billingPatch.preparationNotice = sanitized.preparationNotice;
        }
        if (typeof sanitized.bkash_enabled === 'boolean') {
          changes.push({ key: 'bkash_enabled', before: before.bkash?.enabled, after: sanitized.bkash_enabled });
          billingPatch.bkash = { enabled: sanitized.bkash_enabled };
        }
        if (typeof sanitized.nagad_enabled === 'boolean') {
          changes.push({ key: 'nagad_enabled', before: before.nagad?.enabled, after: sanitized.nagad_enabled });
          billingPatch.nagad = { enabled: sanitized.nagad_enabled };
        }
        const planPatch: Record<string, Record<string, unknown>> = {};
        for (const pid of ['blue_badge', 'paid', 'vip'] as const) {
          const enKey = `${pid}_enabled`;
          const priceKey = `${pid}_monthly`;
          if (enKey in sanitized || priceKey in sanitized) {
            planPatch[pid] = {};
            if (enKey in sanitized) {
              changes.push({ key: enKey, before: before.plans[pid]?.enabled, after: sanitized[enKey] });
              planPatch[pid].enabled = sanitized[enKey];
            }
            if (priceKey in sanitized) {
              changes.push({ key: priceKey, before: before.plans[pid]?.monthlyPriceBdt, after: sanitized[priceKey] });
              planPatch[pid].monthlyPriceBdt = sanitized[priceKey];
            }
          }
        }
        if (Object.keys(planPatch).length > 0) billingPatch.plans = planPatch;
        const result = await updateBillingConfigDirect({
          patch: billingPatch,
          adminUid: caller.uid,
          adminEmail: caller.email,
          idToken: caller.idToken,
        });
        firestoreSynced = result.firestoreSynced;
        warning = result.warning;
      } else if (settingId === 'harassment_ai' || settingId === 'ai_modules') {
        const before = getAi360ConfigSnapshot();
        const modPatch: Record<string, boolean> = {};
        const topPatch: Record<string, unknown> = {};
        const moduleKeys = new Set([
          'antiHarassment',
          'linkGuard',
          'antiScam',
          'antiSpam',
          'smartAssistant',
          'translation',
          'smartReply',
          'voiceTranscription',
          'chatSummary',
          'mediaModeration',
          'fakeAccountDetection',
        ]);
        for (const [k, v] of Object.entries(sanitized)) {
          if (moduleKeys.has(k)) {
            const prevVal = before.modules[k as keyof typeof before.modules];
            if (prevVal !== v) changes.push({ key: k, before: prevVal, after: v });
            modPatch[k] = Boolean(v);
          } else {
            const prevVal = (before as unknown as Record<string, unknown>)[k];
            if (prevVal !== v) changes.push({ key: k, before: prevVal, after: v });
            topPatch[k] = v;
          }
        }
        if (Object.keys(modPatch).length > 0) topPatch.modules = modPatch;
        updateAi360ConfigDirect(topPatch, caller.email);
        firestoreSynced = false;
        warning = isServerlessRuntime()
          ? 'Saved to live serverless AI runtime cache (set FIREBASE_SERVICE_ACCOUNT_JSON for durable cross-instance storage).'
          : undefined;
      } else {
        res.status(400).json({
          ok: false,
          error: `${card.title} is stored in Firestore and should be saved directly by the Admin client.`,
        });
        return;
      }

      const [notif, billing] = await Promise.all([
        getGlobalNotificationConfig(caller.idToken),
        getBillingConfigSnapshot(caller.idToken),
      ]);
      const ai360 = getAi360ConfigSnapshot();

      const entry = appendActivity({
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorLevel: caller.level,
        action: 'setting_updated',
        settingId,
        summary: `Updated ${card.title} (${changes.length || Object.keys(sanitized).length} field${changes.length === 1 ? '' : 's'}).`,
        changes,
        status: warning ? 'warning' : 'ok',
        firestoreSynced,
      });

      res.json({
        ok: true,
        settingId,
        firestoreSynced,
        warning,
        serverValues: flattenServerValues({ notif, billing, ai360 }),
        historyEntry: entry,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to save changes.',
      });
    }
  });

  // 4. Activity History (GET + POST for client Firestore saves)
  app.get('/api/admin/ai-control/history', async (req, res) => {
    const caller = await authorizeAiAdmin(req, res);
    if (!caller) return;
    loadHistory();
    res.json({
      ok: true,
      history: activityHistory.slice(0, 100),
    });
  });

  app.post('/api/admin/ai-control/history', async (req, res) => {
    const caller = await authorizeAiAdmin(req, res);
    if (!caller) return;
    const settingId = String(req.body?.settingId || '').slice(0, 64);
    const summary = String(req.body?.summary || 'Updated setting from AI Admin Chat.').slice(0, 260);
    const changes = Array.isArray(req.body?.changes) ? req.body.changes.slice(0, 20) : [];
    const entry = appendActivity({
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorLevel: caller.level,
      action: 'setting_updated',
      settingId: settingId || undefined,
      summary,
      changes,
      status: 'ok',
      firestoreSynced: true,
    });
    res.json({ ok: true, entry });
  });

  // 5. Real Owner Access & Production Diagnostics
  app.get('/api/admin/ai-control/diagnostics', async (req, res) => {
    const caller = await authorizeAiAdmin(req, res);
    if (!caller) return;
    try {
      const report = await runLiveDiagnostics(caller);
      appendActivity({
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorLevel: caller.level,
        action: 'diagnostic_run',
        summary: `Ran Firebase & Production Diagnostics (Overall: ${report.overallStatus.toUpperCase()}).`,
        status: report.overallStatus === 'error' ? 'warning' : 'ok',
      });
      res.json({ ok: true, ...report });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Diagnostics check failed.',
      });
    }
  });

  // 6. Universal Admin + Main App AI Setting Finder (analyzes live Admin inventory + Main App settings)
  app.post('/api/admin/ai-control/find-setting', async (req, res) => {
    const caller = await authorizeAiAdmin(req, res);
    if (!caller) return;
    const startedAt = Date.now();
    const query = String(req.body?.query || '').trim().slice(0, 1500);
    if (!query) {
      res.status(400).json({ ok: false, error: 'Please describe the setting you are looking for.' });
      return;
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY is not configured on this server. Set it to enable AI Setting Finder.',
      });
      return;
    }

    const rawAdmin = Array.isArray(req.body?.adminInventory) ? req.body.adminInventory : [];
    const rawMain = Array.isArray(req.body?.mainAppSettings) ? req.body.mainAppSettings : [];
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];

    interface CompactAdminEntry {
      id: string;
      title: string;
      subtitle: string;
      categoryId: string;
      categoryTitle: string;
      targetSection: string;
      kind: string;
      status: string;
    }
    interface CompactMainEntry {
      id: string;
      title: string;
      description: string;
      category: string;
      categoryLabel: string;
      targetId: string;
      navTab?: string;
      pathLabel: string;
      keywords: string;
    }

    const adminInventory: CompactAdminEntry[] = rawAdmin
      .slice(0, 220)
      .filter((x: unknown): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x: Record<string, unknown>) => ({
        id: String(x.id || '').slice(0, 100),
        title: String(x.title || '').slice(0, 120),
        subtitle: String(x.subtitle || '').slice(0, 180),
        categoryId: String(x.categoryId || '').slice(0, 80),
        categoryTitle: String(x.categoryTitle || '').slice(0, 80),
        targetSection: String(x.targetSection || 'overview').slice(0, 80),
        kind: String(x.kind || 'option').slice(0, 32),
        status: String(x.status || 'active').slice(0, 32),
      }))
      .filter((x: CompactAdminEntry) => Boolean(x.id && x.title));

    const mainAppSettings: CompactMainEntry[] = rawMain
      .slice(0, 80)
      .filter((x: unknown): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x: Record<string, unknown>) => ({
        id: String(x.id || '').slice(0, 100),
        title: String(x.title || '').slice(0, 120),
        description: String(x.description || '').slice(0, 180),
        category: String(x.category || '').slice(0, 60),
        categoryLabel: String(x.categoryLabel || '').slice(0, 80),
        targetId: String(x.targetId || '').slice(0, 80),
        navTab: x.navTab ? String(x.navTab).slice(0, 40) : undefined,
        pathLabel: String(x.pathLabel || '').slice(0, 160),
        keywords: String(x.keywords || '').slice(0, 160),
      }))
      .filter((x: CompactMainEntry) => Boolean(x.id && x.title));

    const validAdminById = new Map<string, CompactAdminEntry>(adminInventory.map((x) => [x.id, x]));
    const validMainById = new Map<string, CompactMainEntry>(mainAppSettings.map((x) => [x.id, x]));

    const [notif, billing] = await Promise.all([
      getGlobalNotificationConfig(caller.idToken).catch(() => getGlobalNotificationConfig()),
      getBillingConfigSnapshot(caller.idToken),
    ]);
    const ai360 = getAi360ConfigSnapshot();
    const liveSummary = {
      globalNotificationsEnabled: Boolean(notif.enabled),
      paymentSystemEnabled: Boolean(billing.paymentSystemEnabled),
      bkashEnabled: Boolean(billing.bkash?.enabled),
      nagadEnabled: Boolean(billing.nagad?.enabled),
      ai360EmergencyShutdown: Boolean(ai360.emergencyAiShutdown),
    };

    const systemInstruction = [
      'You are NEXUS AI SETTING ANALYZER inside the NEXUS CHAT PRO Admin Panel.',
      'Your mission: analyze the complete LIVE ADMIN PANEL inventory AND the MAIN APP settings/screens inventory to help the Admin instantly locate ANY setting they cannot find.',
      'Understand Bangla, Banglish (e.g. "kothay", "bonho korbo", "blue tick", "taka add", "pet xp", "passkey"), and English naturally.',
      'Respond concisely in the SAME language/style as the Admin query (Banglish/Bangla if they wrote in Banglish/Bangla, English if in English).',
      'Rules:',
      '1. ONLY return items whose exact "id" exists in ADMIN_INVENTORY or MAIN_APP_SETTINGS.',
      '2. Rank the most relevant settings first (up to 8 matches). Include BOTH Admin Panel controls (to configure globally) AND Main App user settings (to preview/toggle personally) whenever relevant.',
      '3. Set surface="admin" ONLY for IDs from ADMIN_INVENTORY, and surface="main_app" ONLY for IDs from MAIN_APP_SETTINGS.',
      '4. Explain clearly in "reply" where the setting is located and how to reach it.',
      '5. Provide 3 short helpful followUpSuggestions in the Admin language.',
      '6. Never invent fake setting IDs, fake menu names, or mention API keys.',
    ].join('\n');

    const historyText = rawHistory
      .filter((h: unknown): h is { role?: string; text?: string } => Boolean(h && typeof h === 'object'))
      .map((h: { role?: string; text?: string }) => `${h.role === 'assistant' ? 'AI' : 'ADMIN'}: ${String(h.text || '').slice(0, 260)}`)
      .join('\n');

    const inputPayload = [
      historyText ? `RECENT CONVERSATION:\n${historyText}\n` : '',
      `ADMIN QUERY:\n${query}`,
      `\nLIVE SERVER SUMMARY:\n${JSON.stringify(liveSummary)}`,
      `\nADMIN_INVENTORY (${adminInventory.length} items):\n${JSON.stringify(adminInventory)}`,
      `\nMAIN_APP_SETTINGS (${mainAppSettings.length} items):\n${JSON.stringify(mainAppSettings)}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: inputPayload,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              analysisSummary: { type: 'string' },
              matches: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    surface: { type: 'string', enum: ['admin', 'main_app'] },
                    whyItMatches: { type: 'string' },
                    confidence: { type: 'string', enum: ['high', 'medium'] },
                  },
                  required: ['id', 'surface', 'whyItMatches', 'confidence'],
                },
              },
              followUpSuggestions: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['reply', 'analysisSummary', 'matches', 'followUpSuggestions'],
          },
        },
      });

      const rawText = (interaction.output_text || '')
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/, '')
        .trim();
      const parsed = JSON.parse(rawText || '{}') as {
        reply?: string;
        analysisSummary?: string;
        matches?: Array<{
          id?: string;
          surface?: 'admin' | 'main_app';
          whyItMatches?: string;
          confidence?: 'high' | 'medium';
        }>;
        followUpSuggestions?: string[];
      };

      const seen = new Set<string>();
      const verifiedMatches: Array<{
        id: string;
        surface: 'admin' | 'main_app';
        title: string;
        exactPath: string;
        categoryId: string;
        categoryTitle: string;
        targetSection: string;
        navTab?: string;
        status: string;
        whyItMatches: string;
        confidence: 'high' | 'medium';
      }> = [];

      for (const m of parsed.matches || []) {
        const id = String(m.id || '').trim();
        if (!id || seen.has(id)) continue;

        const adminItem = validAdminById.get(id);
        const mainItem = validMainById.get(id);
        if (m.surface === 'main_app' && mainItem) {
          seen.add(id);
          verifiedMatches.push({
            id: mainItem.id,
            surface: 'main_app',
            title: mainItem.title,
            exactPath: mainItem.pathLabel,
            categoryId: mainItem.category,
            categoryTitle: mainItem.categoryLabel,
            targetSection: mainItem.targetId,
            navTab: mainItem.navTab,
            status: 'active',
            whyItMatches: String(m.whyItMatches || mainItem.description).slice(0, 220),
            confidence: m.confidence === 'medium' ? 'medium' : 'high',
          });
        } else if (adminItem) {
          seen.add(id);
          verifiedMatches.push({
            id: adminItem.id,
            surface: 'admin',
            title: adminItem.title,
            exactPath: `Admin Panel → ${adminItem.categoryTitle} → ${adminItem.title}`,
            categoryId: adminItem.categoryId,
            categoryTitle: adminItem.categoryTitle,
            targetSection: adminItem.targetSection,
            status: adminItem.status,
            whyItMatches: String(m.whyItMatches || adminItem.subtitle).slice(0, 220),
            confidence: m.confidence === 'medium' ? 'medium' : 'high',
          });
        } else if (mainItem) {
          seen.add(id);
          verifiedMatches.push({
            id: mainItem.id,
            surface: 'main_app',
            title: mainItem.title,
            exactPath: mainItem.pathLabel,
            categoryId: mainItem.category,
            categoryTitle: mainItem.categoryLabel,
            targetSection: mainItem.targetId,
            navTab: mainItem.navTab,
            status: 'active',
            whyItMatches: String(m.whyItMatches || mainItem.description).slice(0, 220),
            confidence: m.confidence === 'medium' ? 'medium' : 'high',
          });
        }
        if (verifiedMatches.length >= 8) break;
      }

      appendActivity({
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorLevel: caller.level,
        action: 'chat_query',
        summary: `AI Setting Finder: "${query.slice(0, 80)}" → ${verifiedMatches.length} matches`,
        status: 'ok',
      });

      res.json({
        ok: true,
        reply: String(parsed.reply || 'Here are the matching settings found across your Admin Panel and Main App.').slice(0, 1000),
        analysisSummary: String(
          parsed.analysisSummary ||
            `Analyzed ${adminInventory.length} Admin controls and ${mainAppSettings.length} Main App settings.`
        ).slice(0, 200),
        matches: verifiedMatches,
        followUpSuggestions: Array.isArray(parsed.followUpSuggestions)
          ? parsed.followUpSuggestions.slice(0, 3).map((s) => String(s).slice(0, 80))
          : [],
        modelUsed: 'gemini-helium',
        latencyMs: Date.now() - startedAt,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'AI Setting Finder request failed.';
      res.status(502).json({
        ok: false,
        error: errMsg,
      });
    }
  });
}
