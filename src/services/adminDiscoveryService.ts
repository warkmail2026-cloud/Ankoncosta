import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { apiFetch, parseApiJson } from './apiClient';
import { FEATURE_CATALOG_META } from './featureService';
import { GAMES_CATALOG } from '../data/gamesCatalog';
import {
  AdminCategoryDefinitionOverride,
  AdminCategoryHubConfig,
  AdminDiscoveryReport,
  AdminSectionId,
  AppAnimationConfig,
  AppBrandingConfig,
  CustomFeatureRecord,
  CustomPageRecord,
  DEFAULT_APP_ANIMATION_CONFIG,
  DEFAULT_APP_BRANDING,
  DEFAULT_CLIENT_STREAK_CONFIG,
  DEFAULT_DYNAMIC_UI_CONFIG,
  DEFAULT_EXPANSION_CONFIG,
  DEFAULT_EXPERIENCE_CENTER_CONFIG,
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_FREE_CHAT_CONFIG,
  DEFAULT_PET_SYSTEM_CONFIG,
  DEFAULT_SCREEN_TIME_GLOBAL_CONFIG,
  DEFAULT_SLEEP_MODE_GLOBAL_CONFIG,
  DEFAULT_WELCOME_NOTICE,
  DiscoverModuleConfig,
  DiscoveredCategoryGroup,
  DiscoveredOptionItem,
  DiscoveredOptionStatus,
  DuplicateOptionCluster,
  DynamicIconName,
  DynamicUiConfig,
  DynamicUiItem,
  EXPANSION_FEATURE_META,
  ExpansionConfig,
  ExperienceCenterConfig,
  FeatureCategoryKey,
  FeatureFlagsConfig,
  FreeChatGlobalConfig,
  GamesHubConfig,
  PetSystemConfig,
  PetXpConfig,
  ScreenTimeGlobalConfig,
  SleepModeGlobalConfig,
  StreakConfig,
  SystemConfig,
  WelcomeNoticeConfig,
} from '../types';
import type { Ai360ModuleFlags, Ai360SystemConfig } from './ai360Service';

export const DEFAULT_CLIENT_CATEGORY_HUB_CONFIG: AdminCategoryHubConfig = {
  categoryOverrides: {},
  customCategories: [],
  optionCategoryMap: {},
  updatedAtMs: 0,
  updatedByUid: '',
};

export interface AdminNavDescriptor {
  id: AdminSectionId;
  label: string;
  subtitle: string;
  category: string;
  badge?: number;
}

export interface DiscoveryScanInput {
  isSuperAdmin: boolean;
  adminSections: AdminNavDescriptor[];
  featureFlags?: FeatureFlagsConfig;
  customFeatures?: CustomFeatureRecord[];
  expansionConfig?: ExpansionConfig;
  systemConfig: SystemConfig;
  branding?: AppBrandingConfig;
  animationConfig?: AppAnimationConfig;
  discoverModuleConfig?: DiscoverModuleConfig;
  welcomeNotice?: WelcomeNoticeConfig;
  freeChatConfig?: FreeChatGlobalConfig;
  experienceCenterConfig?: ExperienceCenterConfig;
  dynamicUiConfig?: DynamicUiConfig;
  dynamicUiItems?: DynamicUiItem[];
  customPages?: CustomPageRecord[];
  streakConfig?: StreakConfig;
  gamesHubConfig?: GamesHubConfig;
  ai360Config?: Ai360SystemConfig | null;
  billingPaymentEnabled?: boolean;
  globalNotificationEnabled?: boolean;
  seasonalEnabled?: boolean;
  screenTimeConfig?: ScreenTimeGlobalConfig;
  sleepModeConfig?: SleepModeGlobalConfig;
  petSystemConfig?: PetSystemConfig | null;
  petXpConfig?: Partial<PetXpConfig> | null;
  hubConfig?: AdminCategoryHubConfig;
}

const RESTRICTED_SUPER_ADMIN_SECTIONS: Array<{
  id: AdminSectionId;
  label: string;
  subtitle: string;
  tokens: string[];
}> = [
  {
    id: 'unlimited_chat',
    label: '72h Unlimited Chat',
    subtitle: 'Temporary global & peer messaging pass',
    tokens: ['chat', 'messaging', 'unlimited', 'pass'],
  },
  {
    id: 'admin_management',
    label: 'Manage Admin',
    subtitle: 'Grant, invite or revoke admin accounts',
    tokens: ['admin', 'governance', 'roles', 'accounts'],
  },
  {
    id: 'roles_permissions',
    label: 'Roles & Permissions',
    subtitle: 'Configure RBAC permission matrix',
    tokens: ['admin', 'rbac', 'roles', 'security', 'permissions'],
  },
  {
    id: 'admin_visibility',
    label: 'Admin Visibility Manager',
    subtitle: 'Control Super Admin profile stealth mode',
    tokens: ['admin', 'visibility', 'privacy', 'stealth'],
  },
];

interface EmergentClusterSeed {
  id: string;
  defaultName: string;
  defaultDesc: string;
  defaultIcon: DynamicIconName;
  keywords: Record<string, number>;
}

/**
 * Semantic affinity seeds used only when matching discovered items actually carry
 * corresponding domain tokens; empty clusters are never materialized, and unknown
 * tokens self-group dynamically into emerging extension categories.
 */
const DOMAIN_CLUSTER_SIGNATURES: EmergentClusterSeed[] = [
  {
    id: 'messaging_communication',
    defaultName: 'Messaging & Calls',
    defaultDesc: 'Direct chats, groups, communities, voice/video calls & proximity chat',
    defaultIcon: 'MessageCircle',
    keywords: {
      chat: 4, messaging: 4, message: 3, group: 3, community: 3, communities: 3,
      call: 4, calls: 4, voice: 3, video: 2, offline: 2, freechat: 4, nearby: 3,
      typing: 3, receipt: 3, reaction: 2, forward: 2, story: 2, status: 2, stories: 2,
      presence: 2, vault: 2, schedule: 2, poll: 2,
    },
  },
  {
    id: 'ai_intelligence',
    defaultName: 'AI & Automation',
    defaultDesc: 'AI 360 modules, Admin AI copilot, Meta Friend, translators & smart bots',
    defaultIcon: 'Sparkles',
    keywords: {
      ai: 5, ai360: 5, companion: 4, bot: 4, assistant: 4, smart: 3, translate: 4,
      translator: 4, transcribe: 4, transcription: 4, summary: 3, harassment: 3,
      moderation: 2, friendship: 3, doctor: 3, mood: 2, copilot: 4, api: 2,
    },
  },
  {
    id: 'security_privacy_safety',
    defaultName: 'Security & Privacy',
    defaultDesc: 'Passkeys, firewall, moderation shield, legal docs & privacy controls',
    defaultIcon: 'Shield',
    keywords: {
      security: 5, privacy: 5, passkey: 5, webauthn: 5, auth: 4, firewall: 5,
      scam: 4, spam: 4, linkguard: 4, moderation: 3, legal: 4, terms: 4,
      report: 3, reports: 3, verification: 3, block: 3, session: 3, password: 4,
      qr: 3, lockdown: 4, shield: 4,
    },
  },
  {
    id: 'users_billing_bank',
    defaultName: 'Users, Plans & Bank',
    defaultDesc: 'User directory, verification badges, subscriptions, payments & NXC Bank',
    defaultIcon: 'Gift',
    keywords: {
      user: 4, users: 4, account: 4, billing: 5, payment: 5, subscription: 5,
      plan: 4, plans: 4, bank: 5, nxc: 5, xp: 3, bkash: 5, nagad: 5,
      badge: 4, badges: 4, verified: 3, registration: 4,
    },
  },
  {
    id: 'games_streaks_social',
    defaultName: 'Games, Streaks & Social',
    defaultDesc: 'Chat streaks, 22 catalog games, tournaments, Discover feed & TikTok reels',
    defaultIcon: 'Flame',
    keywords: {
      game: 5, games: 5, tournament: 4, streak: 5, streaks: 5, leaderboard: 4,
      discover: 4, tiktok: 4, reels: 4, social: 3, feed: 3, minigame: 5,
      pet: 3, garden: 3, quiz: 3, scrapbook: 3, gift: 2, bottle: 3, avatar: 3,
      challenge: 3, achievement: 3, music: 2,
    },
  },
  {
    id: 'branding_themes_motion',
    defaultName: 'Branding, UI & Motion',
    defaultDesc: 'Themes, animations, splash screen, custom pages, audio & branding identity',
    defaultIcon: 'Compass',
    keywords: {
      branding: 5, theme: 5, themes: 5, animation: 5, animations: 5, splash: 5,
      motion: 4, seasonal: 4, background: 4, dynamicui: 5, custompage: 4,
      sound: 4, audio: 4, welcomevoice: 4, email: 3, appearance: 4, sticker: 3,
      wallpaper: 4, hologram: 4, layout: 4,
    },
  },
  {
    id: 'notifications_notices',
    defaultName: 'Alerts & Notices',
    defaultDesc: 'Push notifications, global inbox, broadcasts, welcome popups & announcements',
    defaultIcon: 'Bell',
    keywords: {
      notification: 5, notifications: 5, push: 5, fcm: 5, alert: 4, alerts: 4,
      announcement: 4, notice: 4, welcome: 3, broadcast: 4, soundtone: 3,
    },
  },
  {
    id: 'system_cloud_ops',
    defaultName: 'Cloud, Storage & Ops',
    defaultDesc: 'Firebase control, storage quotas, analytics, maintenance, updates & admin RBAC',
    defaultIcon: 'Globe',
    keywords: {
      firebase: 5, storage: 5, maintenance: 5, backup: 5, export: 4,
      update: 4, updates: 4, analytics: 4, telemetry: 4, audit: 4, logs: 4,
      upload: 4, retention: 4, turn: 5, server: 4, system: 3, overview: 3,
      admin: 3, rbac: 3, roles: 3, support: 3, feedback: 3, help: 3, knowledge: 3,
    },
  },
];

function tokenizeText(parts: Array<string | undefined>): string[] {
  const joined = parts
    .filter(Boolean)
    .join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return joined
    .split(/[^a-z0-9]+/g)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function getFeatureStatusFromEntry(entry: {
  state?: string;
  visibility?: string;
  permission?: string;
  reason?: string;
}): { status: DiscoveredOptionStatus; reason?: string; enabledValue: boolean } {
  if (entry.state === 'disabled') {
    return { status: 'disabled', reason: entry.reason || 'Disabled globally', enabledValue: false };
  }
  if (entry.state === 'suspended') {
    return { status: 'inactive', reason: entry.reason || 'Temporarily suspended', enabledValue: false };
  }
  if (entry.visibility === 'hidden') {
    return { status: 'hidden', reason: 'Hidden from general UI', enabledValue: true };
  }
  if (entry.permission && entry.permission !== 'all') {
    return { status: 'restricted', reason: `Permission: ${entry.permission}`, enabledValue: true };
  }
  return { status: 'active', enabledValue: true };
}

function scoreClusterAffinity(tokens: string[], seed: EmergentClusterSeed): number {
  let score = 0;
  for (const tok of tokens) {
    if (seed.keywords[tok]) {
      score += seed.keywords[tok];
    }
  }
  return score;
}

const KNOWN_DUPLICATE_TOPIC_RULES: Array<{
  groupId: string;
  topic: string;
  matchKeys: string[];
  recommendation: string;
}> = [
  {
    groupId: 'dup_voice_transcription',
    topic: 'Voice Note Transcription',
    matchKeys: ['feature:nextgen.voiceToText', 'expansion:voiceTranscriber', 'ai360:voiceTranscription'],
    recommendation: 'Unified under Next-Gen, Expansion & AI 360. Keep AI 360 as master engine switch.',
  },
  {
    groupId: 'dup_message_translation',
    topic: 'Instant Message Translation',
    matchKeys: ['feature:nextgen.messageTranslator', 'expansion:smartTranslator', 'ai360:translation'],
    recommendation: '3 translation toggles share runtime state; sync through Feature Flags or AI 360.',
  },
  {
    groupId: 'dup_ai_assistant',
    topic: 'AI Companion & Smart Assistant',
    matchKeys: ['feature:nextgen.aiCompanion', 'expansion:aiVoiceAssistant', 'ai360:smartAssistant'],
    recommendation: 'Consolidated AI assistant controls across chat companion, voice helper, and AI 360.',
  },
  {
    groupId: 'dup_message_scheduler',
    topic: 'Scheduled Messages',
    matchKeys: ['feature:nextgen.scheduledMessages', 'expansion:messageScheduler'],
    recommendation: 'Both toggles govern scheduled message delivery.',
  },
  {
    groupId: 'dup_group_polls',
    topic: 'Interactive Polls',
    matchKeys: ['feature:nextgen.smartGroupPolls', 'expansion:pollCreator'],
    recommendation: 'Both switches expose live poll creation tools.',
  },
  {
    groupId: 'dup_mood_tracker',
    topic: 'Mood Tracking & Calendar',
    matchKeys: ['feature:friendship.moodCalendar', 'expansion:moodTracker'],
    recommendation: 'Overlapping mood tracking feature flags in Friendship and Expansion Studio.',
  },
  {
    groupId: 'dup_discover_module',
    topic: 'Nexus Discover Tab Controls',
    matchKeys: [
      'feature:social.discover',
      'system:enableDiscoverTab',
      'branding:module.discover',
      'section:discover_admin',
    ],
    recommendation: 'Discover visibility is controlled in 4 places (System Config, Branding, Feature Flags, Discover Panel).',
  },
  {
    groupId: 'dup_tiktok_module',
    topic: 'TikTok Short-Video Feed Controls',
    matchKeys: [
      'feature:social.tiktokFeed',
      'system:enableTikTokTab',
      'branding:module.tiktok',
      'section:videos',
    ],
    recommendation: 'Reels/TikTok tab toggle exists across System Config, Branding Modules, and Feature Management.',
  },
  {
    groupId: 'dup_communities_module',
    topic: 'Communities Hub Controls',
    matchKeys: [
      'feature:social.communities',
      'system:enableCommunitiesTab',
      'branding:module.communities',
      'section:communities',
    ],
    recommendation: 'Communities visibility can be switched in System, Branding, or Feature Flags.',
  },
  {
    groupId: 'dup_voice_video_calls',
    topic: 'Calling Controls',
    matchKeys: [
      'feature:calls.voiceCalls',
      'feature:calls.videoCalls',
      'branding:module.calls',
      'section:voice_calls',
      'section:video_calls',
    ],
    recommendation: 'Calls master tab lives in Branding Modules while Voice/Video toggles live in Feature Flags.',
  },
  {
    groupId: 'dup_welcome_voice',
    topic: 'Welcome Voice Greeting',
    matchKeys: ['system:welcomeVoiceEnabled', 'experience:welcomeVoiceEnabled'],
    recommendation: 'Welcome voice flag exists in both System Config and Experience Center.',
  },
  {
    groupId: 'dup_email_sender',
    topic: 'Email Sender Branding',
    matchKeys: ['section:email_branding', 'branding:emailSenderName'],
    recommendation: 'Configured in Email Branding panel and mirrored into Branding Identity.',
  },
];

export function scanEntireApplicationForAdmin(input: DiscoveryScanInput): {
  options: DiscoveredOptionItem[];
  categories: DiscoveredCategoryGroup[];
  report: AdminDiscoveryReport;
} {
  const options: DiscoveredOptionItem[] = [];
  const flags = input.featureFlags || DEFAULT_FEATURE_FLAGS;
  const expansion = input.expansionConfig || DEFAULT_EXPANSION_CONFIG;
  const branding = input.branding || DEFAULT_APP_BRANDING;
  const dynUi = input.dynamicUiConfig || DEFAULT_DYNAMIC_UI_CONFIG;
  const expCenter = input.experienceCenterConfig || DEFAULT_EXPERIENCE_CENTER_CONFIG;
  const freeChat = input.freeChatConfig || DEFAULT_FREE_CHAT_CONFIG;
  const welcomeNotice = input.welcomeNotice || DEFAULT_WELCOME_NOTICE;
  const streakCfg = input.streakConfig || DEFAULT_CLIENT_STREAK_CONFIG;

  // 1. Scan ALL Admin Dashboard Sections (including restricted Super Admin ones if hidden from navItems)
  const seenSectionIds = new Set<string>();
  for (const sec of input.adminSections) {
    seenSectionIds.add(sec.id);
    const isMaintenanceInactive = sec.id === 'maintenance' && !input.systemConfig.maintenanceMode;
    options.push({
      id: `section:${sec.id}`,
      key: sec.id,
      label: sec.label,
      description: sec.subtitle,
      source: 'admin_section',
      sourcePath: `AdminDashboardView -> section="${sec.id}"`,
      isFeature: false,
      domainTokens: tokenizeText([sec.id, sec.label, sec.subtitle, sec.category]),
      subcategory: 'Admin Panels',
      status: isMaintenanceInactive ? 'inactive' : 'active',
      statusReason: isMaintenanceInactive ? 'Maintenance banner is currently OFF' : undefined,
      toggleable: false,
      targetAdminSection: sec.id,
    });
  }
  for (const rSec of RESTRICTED_SUPER_ADMIN_SECTIONS) {
    if (seenSectionIds.has(rSec.id)) continue;
    options.push({
      id: `section:${rSec.id}`,
      key: rSec.id,
      label: rSec.label,
      description: rSec.subtitle,
      source: 'admin_section',
      sourcePath: `AdminDashboardView -> section="${rSec.id}"`,
      isFeature: false,
      domainTokens: rSec.tokens,
      subcategory: 'Restricted Admin Panels',
      status: 'restricted',
      statusReason: 'Requires Super Admin privileges',
      toggleable: false,
      targetAdminSection: rSec.id,
    });
  }

  // 2. Scan ALL 65 Built-in Feature Flags
  const FEATURE_CAT_SUBLABELS: Record<FeatureCategoryKey, string> = {
    chat: 'Chat Features',
    calls: 'Voice & Video Calls',
    status: 'Stories & Moments',
    social: 'Social & Discovery',
    offline: 'Offline Sync & Queue',
    nextgen: 'Next-Gen Capabilities',
    friendship: 'Friendship & Personal Spaces',
  };
  const FEATURE_PARENT_SECTION: Record<FeatureCategoryKey, AdminSectionId> = {
    chat: 'features',
    calls: 'voice_calls',
    status: 'stories',
    social: 'discover_admin',
    offline: 'free_chat_admin',
    nextgen: 'nextgen_admin',
    friendship: 'features',
  };

  for (const meta of FEATURE_CATALOG_META) {
    const catMap = (flags[meta.category] || {}) as Record<string, { state?: string; visibility?: string; permission?: string; reason?: string }>;
    const entry = catMap[meta.key] || { state: 'enabled', permission: 'all', visibility: 'visible' };
    const evaluated = getFeatureStatusFromEntry(entry);
    options.push({
      id: `feature:${meta.category}.${meta.key}`,
      key: `${meta.category}.${meta.key}`,
      label: meta.label,
      description: meta.description,
      source: 'feature_flag',
      sourcePath: `app_config/features -> ${meta.category}.${meta.key}`,
      isFeature: true,
      domainTokens: tokenizeText([meta.category, meta.key, meta.label, meta.description]),
      subcategory: FEATURE_CAT_SUBLABELS[meta.category],
      status: evaluated.status,
      statusReason: evaluated.reason,
      toggleable: true,
      enabledValue: evaluated.enabledValue,
      targetAdminSection: FEATURE_PARENT_SECTION[meta.category],
      metaPayload: { featureCategory: meta.category, featureKey: meta.key },
    });
  }

  // 3. Scan Custom Features (Firestore custom_features)
  for (const cf of input.customFeatures || []) {
    const evaluated = getFeatureStatusFromEntry(cf);
    options.push({
      id: `custom_feature:${cf.id}`,
      key: cf.key,
      label: cf.label,
      description: cf.description || 'Admin-created custom feature',
      source: 'custom_feature',
      sourcePath: `custom_features/${cf.id}`,
      isFeature: true,
      domainTokens: tokenizeText([cf.category, cf.key, cf.label, cf.description]),
      subcategory: 'Custom Features',
      status: evaluated.status,
      statusReason: evaluated.reason,
      toggleable: true,
      enabledValue: cf.state !== 'disabled' && cf.state !== 'suspended',
      targetAdminSection: 'features',
      metaPayload: { customFeatureId: cf.id },
    });
  }

  // 4. Scan 25 Expansion Studio Features + Master Switch + 4 Mini-Games
  options.push({
    id: 'expansion:masterEnabled',
    key: 'masterEnabled',
    label: 'Expansion Studio Master Switch',
    description: 'Master enable/disable switch for all 25 Expansion Studio features',
    source: 'expansion_feature',
    sourcePath: 'app_config/expansion_config -> masterEnabled',
    isFeature: true,
    domainTokens: ['expansion', 'studio', 'master', 'games', 'avatar', 'ai'],
    subcategory: 'Expansion Studio Controls',
    status: expansion.masterEnabled ? 'active' : 'disabled',
    statusReason: expansion.masterEnabled ? undefined : 'Expansion master switch turned OFF',
    toggleable: true,
    enabledValue: Boolean(expansion.masterEnabled),
    targetAdminSection: 'expansion_admin',
    metaPayload: { expansionMaster: true },
  });

  for (const expMeta of EXPANSION_FEATURE_META) {
    const itemEnabled = expansion.enabledFeatures?.[expMeta.key] !== false;
    const status: DiscoveredOptionStatus = !expansion.masterEnabled
      ? 'inactive'
      : itemEnabled
        ? 'active'
        : 'disabled';
    const statusReason = !expansion.masterEnabled
      ? 'Inactive (Expansion Master Switch is OFF)'
      : !itemEnabled
        ? 'Disabled individually in Expansion Studio'
        : undefined;
    options.push({
      id: `expansion:${expMeta.key}`,
      key: expMeta.key,
      label: expMeta.title,
      description: expMeta.shortDesc,
      source: 'expansion_feature',
      sourcePath: `app_config/expansion_config -> enabledFeatures.${expMeta.key}`,
      isFeature: true,
      domainTokens: tokenizeText([expMeta.category, expMeta.key, expMeta.title, expMeta.shortDesc]),
      subcategory: `Expansion (${expMeta.category})`,
      status,
      statusReason,
      toggleable: true,
      enabledValue: itemEnabled,
      targetAdminSection: 'expansion_admin',
      metaPayload: { expansionKey: expMeta.key },
    });
  }

  const miniGamesList: Array<{ key: keyof ExpansionConfig['enabledMiniGames']; label: string }> = [
    { key: 'tic_tac_toe', label: 'Expansion Mini-Game: Tic-Tac-Toe' },
    { key: 'quiz_battle', label: 'Expansion Mini-Game: Quiz Battle' },
    { key: 'word_chain', label: 'Expansion Mini-Game: Word Chain' },
    { key: 'memory_match', label: 'Expansion Mini-Game: Memory Match' },
  ];
  for (const mg of miniGamesList) {
    const on = expansion.enabledMiniGames?.[mg.key] !== false;
    options.push({
      id: `expansion_minigame:${mg.key}`,
      key: mg.key,
      label: mg.label,
      description: 'Friendship chat mini-game module',
      source: 'expansion_feature',
      sourcePath: `app_config/expansion_config -> enabledMiniGames.${mg.key}`,
      isFeature: true,
      domainTokens: ['game', 'minigame', 'social', 'friendship'],
      subcategory: 'Expansion Mini-Games',
      status: !expansion.masterEnabled ? 'inactive' : on ? 'active' : 'disabled',
      statusReason: !expansion.masterEnabled ? 'Inactive while Expansion Master is OFF' : undefined,
      toggleable: true,
      enabledValue: on,
      targetAdminSection: 'expansion_admin',
      metaPayload: { expansionMiniGameKey: mg.key },
    });
  }

  // 5. Scan SystemConfig Settings
  const sysBooleans: Array<{
    key: keyof SystemConfig;
    label: string;
    desc: string;
    tokens: string[];
    sub: string;
    target: AdminSectionId;
    inactiveWhenFalse?: boolean;
  }> = [
    {
      key: 'allowNewRegistrations',
      label: 'Allow New User Registrations',
      desc: 'Permit new users to sign up on web, PWA & Android',
      tokens: ['user', 'registration', 'auth', 'accounts'],
      sub: 'Registration & Access',
      target: 'users',
    },
    {
      key: 'enableDiscoverTab',
      label: 'Enable Discover Tab (System)',
      desc: 'Global system switch for Nexus Discover social feed',
      tokens: ['discover', 'social', 'feed'],
      sub: 'Navigation Tabs',
      target: 'discover_admin',
    },
    {
      key: 'enableTikTokTab',
      label: 'Enable TikTok Reels Tab (System)',
      desc: 'Global system switch for short-video feed tab',
      tokens: ['tiktok', 'reels', 'video', 'social'],
      sub: 'Navigation Tabs',
      target: 'videos',
    },
    {
      key: 'enableCommunitiesTab',
      label: 'Enable Communities Tab (System)',
      desc: 'Global system switch for topic communities & channels',
      tokens: ['communities', 'community', 'groups', 'chat'],
      sub: 'Navigation Tabs',
      target: 'communities',
    },
    {
      key: 'maintenanceMode',
      label: 'Global Maintenance Mode',
      desc: 'Show maintenance notice banner & restrict standard traffic',
      tokens: ['maintenance', 'system', 'lockdown', 'ops'],
      sub: 'Operations & Uptime',
      target: 'maintenance',
      inactiveWhenFalse: true,
    },
    {
      key: 'requireEmailVerification',
      label: 'Require Email Verification',
      desc: 'Enforce verified email before accessing messaging surfaces',
      tokens: ['auth', 'security', 'verification', 'email'],
      sub: 'Auth & Security Policies',
      target: 'auth_settings',
      inactiveWhenFalse: true,
    },
    {
      key: 'bgMusicAutoPlay',
      label: 'Background Music Auto-Play',
      desc: 'Automatically play configured ambient audio on startup',
      tokens: ['audio', 'music', 'sound', 'theme'],
      sub: 'Audio & Voice',
      target: 'audio_controls',
      inactiveWhenFalse: true,
    },
    {
      key: 'welcomeVoiceEnabled',
      label: 'Welcome Voice Greeting (System)',
      desc: 'Speak TTS or MP3 welcome greeting on app entry',
      tokens: ['welcomevoice', 'audio', 'voice', 'branding'],
      sub: 'Audio & Voice',
      target: 'audio_controls',
      inactiveWhenFalse: true,
    },
  ];

  for (const sb of sysBooleans) {
    const val = Boolean(input.systemConfig[sb.key]);
    const status: DiscoveredOptionStatus = val
      ? 'active'
      : sb.inactiveWhenFalse
        ? 'inactive'
        : 'disabled';
    options.push({
      id: `system:${sb.key}`,
      key: String(sb.key),
      label: sb.label,
      description: sb.desc,
      source: 'system_setting',
      sourcePath: `app_config/system -> ${String(sb.key)}`,
      isFeature: false,
      domainTokens: sb.tokens,
      subcategory: sb.sub,
      status,
      statusReason: !val ? (sb.inactiveWhenFalse ? 'Standby / OFF' : 'Turned OFF by Admin') : undefined,
      toggleable: true,
      enabledValue: val,
      targetAdminSection: sb.target,
      metaPayload: { systemKey: sb.key },
    });
  }

  // Numeric & Infra settings (detect broken/unconfigured TURN & publicBackendUrl)
  options.push(
    {
      id: 'system:maxUploadSizeMb',
      key: 'maxUploadSizeMb',
      label: `Max Upload File Limit (${input.systemConfig.maxUploadSizeMb ?? 25} MB)`,
      description: 'Maximum attachment upload ceiling per media file',
      source: 'system_setting',
      sourcePath: 'app_config/system -> maxUploadSizeMb',
      isFeature: false,
      domainTokens: ['storage', 'upload', 'media', 'system'],
      subcategory: 'Storage & Quotas',
      status: (input.systemConfig.maxUploadSizeMb || 0) > 0 ? 'active' : 'broken',
      statusReason: (input.systemConfig.maxUploadSizeMb || 0) > 0 ? undefined : 'Upload limit set to 0 MB',
      toggleable: false,
      targetAdminSection: 'storage_admin',
    },
    {
      id: 'system:messageRetentionDays',
      key: 'messageRetentionDays',
      label: `Message Retention (${input.systemConfig.messageRetentionDays ?? 365} days)`,
      description: 'Server retention policy window for stored messages',
      source: 'system_setting',
      sourcePath: 'app_config/system -> messageRetentionDays',
      isFeature: false,
      domainTokens: ['storage', 'retention', 'chat', 'privacy'],
      subcategory: 'Storage & Quotas',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'privacy_admin',
    },
    {
      id: 'system:adminSessionTimeoutMin',
      key: 'adminSessionTimeoutMin',
      label: `Admin Session Timeout (${input.systemConfig.adminSessionTimeoutMin ?? 60} min)`,
      description: 'Automatic admin dashboard lock after inactivity',
      source: 'system_setting',
      sourcePath: 'app_config/system -> adminSessionTimeoutMin',
      isFeature: false,
      domainTokens: ['auth', 'security', 'admin', 'session'],
      subcategory: 'Auth & Security Policies',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'auth_settings',
    },
    {
      id: 'system:turnServers',
      key: 'turnServers',
      label: 'WebRTC TURN Relay Server',
      description: 'ICE/TURN relay credentials for NAT-restricted voice & video calls',
      source: 'system_setting',
      sourcePath: 'app_config/system -> turnServers',
      isFeature: false,
      domainTokens: ['turn', 'call', 'calls', 'voice', 'video', 'server'],
      subcategory: 'Call Relay Infrastructure',
      status: (input.systemConfig.turnServers || '').trim() ? 'active' : 'broken',
      statusReason: (input.systemConfig.turnServers || '').trim()
        ? undefined
        : 'TURN URL not configured (calls rely on STUN fallback)',
      toggleable: false,
      targetAdminSection: 'video_calls',
    },
    {
      id: 'system:publicBackendUrl',
      key: 'publicBackendUrl',
      label: 'Public Backend API Origin',
      description: 'Canonical HTTPS origin used by Android APK & PWA clients',
      source: 'system_setting',
      sourcePath: 'app_config/system -> publicBackendUrl',
      isFeature: false,
      domainTokens: ['server', 'api', 'firebase', 'system'],
      subcategory: 'Cloud & Networking',
      status: (input.systemConfig.publicBackendUrl || branding.publicBackendUrl || '').trim()
        ? 'active'
        : 'broken',
      statusReason: (input.systemConfig.publicBackendUrl || branding.publicBackendUrl || '').trim()
        ? undefined
        : 'Custom Public Backend URL not set (using active origin)',
      toggleable: false,
      targetAdminSection: 'api_management',
    }
  );

  // 6. Scan Branding Modules & Legal URLs
  const moduleKeys: Array<{
    key: keyof AppBrandingConfig['enabledModules'];
    label: string;
    tokens: string[];
    target: AdminSectionId;
  }> = [
    { key: 'chats', label: 'Primary Module: Chats Tab', tokens: ['chat', 'messaging'], target: 'chats' },
    { key: 'updates', label: 'Primary Module: Stories / Updates Tab', tokens: ['story', 'stories', 'status'], target: 'stories' },
    { key: 'discover', label: 'Primary Module: Discover Tab', tokens: ['discover', 'social'], target: 'discover_admin' },
    { key: 'tiktok', label: 'Primary Module: Reels / TikTok Tab', tokens: ['tiktok', 'reels', 'social'], target: 'videos' },
    { key: 'communities', label: 'Primary Module: Communities Tab', tokens: ['communities', 'community'], target: 'communities' },
    { key: 'calls', label: 'Primary Module: Calls Tab', tokens: ['call', 'calls', 'voice', 'video'], target: 'voice_calls' },
  ];
  for (const mod of moduleKeys) {
    const val = branding.enabledModules?.[mod.key] !== false;
    options.push({
      id: `branding:module.${mod.key}`,
      key: `enabledModules.${mod.key}`,
      label: mod.label,
      description: 'App navigation shell visibility controlled via Branding',
      source: 'branding_module',
      sourcePath: `app_config/branding -> enabledModules.${mod.key}`,
      isFeature: true,
      domainTokens: mod.tokens,
      subcategory: 'Navigation Shell Modules',
      status: val ? 'active' : 'disabled',
      statusReason: val ? undefined : 'Module hidden from bottom/top navigation',
      toggleable: true,
      enabledValue: val,
      targetAdminSection: mod.target,
      metaPayload: { brandingModuleKey: mod.key },
    });
  }

  options.push(
    {
      id: 'branding:termsUrl',
      key: 'termsUrl',
      label: 'Terms of Service URL',
      description: 'External legal Terms link displayed in branding & legal footer',
      source: 'branding_module',
      sourcePath: 'app_config/branding -> termsUrl',
      isFeature: false,
      domainTokens: ['legal', 'terms', 'security', 'branding'],
      subcategory: 'Legal & Compliance Links',
      status: (branding.termsUrl || '').trim() ? 'active' : 'broken',
      statusReason: (branding.termsUrl || '').trim() ? undefined : 'External Terms URL is empty',
      toggleable: false,
      targetAdminSection: 'legal_security_center',
    },
    {
      id: 'branding:privacyUrl',
      key: 'privacyUrl',
      label: 'Privacy Policy URL',
      description: 'External Privacy Policy URL displayed in onboarding & About',
      source: 'branding_module',
      sourcePath: 'app_config/branding -> privacyUrl',
      isFeature: false,
      domainTokens: ['legal', 'privacy', 'security', 'branding'],
      subcategory: 'Legal & Compliance Links',
      status: (branding.privacyUrl || '').trim() ? 'active' : 'broken',
      statusReason: (branding.privacyUrl || '').trim() ? undefined : 'External Privacy URL is empty',
      toggleable: false,
      targetAdminSection: 'legal_security_center',
    },
    {
      id: 'branding:emailSenderName',
      key: 'emailSenderName',
      label: `Email Sender Identity (${branding.emailSenderName || branding.appName || 'NEXUS CHAT PRO'})`,
      description: 'Display sender name used for password reset & auth emails',
      source: 'branding_module',
      sourcePath: 'app_config/branding -> emailSenderName',
      isFeature: false,
      domainTokens: ['email', 'branding', 'auth'],
      subcategory: 'Identity & Mail',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'email_branding',
    }
  );

  // 7. Scan Games Hub Master & 22 Catalog Games
  const gamesHubMasterOn = input.gamesHubConfig ? input.gamesHubConfig.hubEnabled !== false : true;
  options.push({
    id: 'gamesHub:hubEnabled',
    key: 'hubEnabled',
    label: 'Games Hub Master Switch',
    description: 'Enable or disable the multiplayer Games Hub & tournaments',
    source: 'game_catalog',
    sourcePath: 'app_config/games_hub -> hubEnabled',
    isFeature: true,
    domainTokens: ['game', 'games', 'tournament', 'social'],
    subcategory: 'Games Hub Controls',
    status: gamesHubMasterOn ? 'active' : 'disabled',
    statusReason: gamesHubMasterOn ? undefined : 'Games Hub disabled globally',
    toggleable: Boolean(input.gamesHubConfig),
    enabledValue: gamesHubMasterOn,
    targetAdminSection: 'games_admin',
    metaPayload: { gamesHubMaster: true },
  });

  for (const game of GAMES_CATALOG) {
    const gameCfg = input.gamesHubConfig?.games?.[game.id];
    const gameEnabled = gameCfg ? gameCfg.enabled !== false : true;
    const gameMaintenance = gameCfg?.maintenanceMode === true;
    const effectiveStatus: DiscoveredOptionStatus = !gamesHubMasterOn
      ? 'inactive'
      : gameMaintenance
        ? 'inactive'
        : gameEnabled
          ? 'active'
          : 'disabled';
    options.push({
      id: `game:${game.id}`,
      key: String(game.id),
      label: `${game.emoji} ${game.name}`,
      description: game.tagline,
      source: 'game_catalog',
      sourcePath: `GAMES_CATALOG -> ${game.id}`,
      isFeature: true,
      domainTokens: ['game', 'games', game.category, 'leaderboard'],
      subcategory: `Games (${game.category})`,
      status: effectiveStatus,
      statusReason: !gamesHubMasterOn
        ? 'Inactive while Games Hub Master is OFF'
        : gameMaintenance
          ? 'Game is in maintenance mode'
          : !gameEnabled
            ? 'Game disabled by Admin'
            : undefined,
      toggleable: true,
      enabledValue: gameEnabled,
      targetAdminSection: 'games_admin',
      metaPayload: { gameId: game.id },
    });
  }

  // 8. Scan Streak System Settings
  options.push(
    {
      id: 'streak:enabled',
      key: 'streakEnabled',
      label: 'Daily Mutual Chat Streak System 🔥',
      description: 'Track consecutive Asia/Dhaka daily mutual message streaks & floating badge',
      source: 'streak_setting',
      sourcePath: 'app_config/streak_config -> enabled',
      isFeature: true,
      domainTokens: ['streak', 'streaks', 'chat', 'social', 'leaderboard'],
      subcategory: 'Streak Engine',
      status: streakCfg.enabled ? 'active' : 'disabled',
      statusReason: streakCfg.enabled ? undefined : 'Chat Streaks disabled by Admin',
      toggleable: true,
      enabledValue: streakCfg.enabled,
      targetAdminSection: 'streak_admin',
      metaPayload: { streakField: 'enabled' },
    },
    {
      id: 'streak:leaderboardEnabled',
      key: 'streakLeaderboardEnabled',
      label: 'Streak Friends & Global Leaderboard',
      description: 'Display ranked friends & global consecutive streak leaderboards',
      source: 'streak_setting',
      sourcePath: 'app_config/streak_config -> leaderboardEnabled',
      isFeature: true,
      domainTokens: ['streak', 'streaks', 'leaderboard', 'social'],
      subcategory: 'Streak Engine',
      status: !streakCfg.enabled
        ? 'inactive'
        : streakCfg.leaderboardEnabled
          ? 'active'
          : 'disabled',
      statusReason: !streakCfg.enabled
        ? 'Inactive while Streak System is OFF'
        : !streakCfg.leaderboardEnabled
          ? 'Leaderboard hidden by Admin'
          : undefined,
      toggleable: true,
      enabledValue: streakCfg.leaderboardEnabled,
      targetAdminSection: 'streak_admin',
      metaPayload: { streakField: 'leaderboardEnabled' },
    }
  );

  // 9. Scan Dynamic UI Controls, Experience Center, Free Chat, Welcome Notice, AI 360 & Billing
  const dynUiSwitches: Array<{ key: keyof DynamicUiConfig; label: string; desc: string }> = [
    { key: 'showSearchBar', label: 'Home Search Bar', desc: 'Show top search input in chats inbox' },
    { key: 'showFilterChips', label: 'Chat Filter Chips', desc: 'All / Unread / Favorites / Groups filter pills' },
    { key: 'showArchivedRow', label: 'Archived Chats Row', desc: 'Display archived threads shortcut row' },
    { key: 'showAnnouncementBanner', label: 'Home Announcement Banner', desc: 'Display active admin announcement banner' },
    { key: 'showMetaAiRow', label: 'Meta AI Companion Row', desc: 'Show pinned AI companion row in chats list' },
    { key: 'showCustomActions', label: 'Dynamic Custom Home Actions', desc: 'Render admin-configured shortcuts on home screen' },
  ];
  for (const ds of dynUiSwitches) {
    const on = Boolean(dynUi[ds.key]);
    options.push({
      id: `dynamicui:${ds.key}`,
      key: String(ds.key),
      label: ds.label,
      description: ds.desc,
      source: 'system_setting',
      sourcePath: `app_config/dynamic_ui -> ${String(ds.key)}`,
      isFeature: false,
      domainTokens: ['dynamicui', 'layout', 'branding', 'theme'],
      subcategory: 'Home Layout Switches',
      status: on ? 'active' : 'hidden',
      statusReason: on ? undefined : 'Hidden on Home screen',
      toggleable: true,
      enabledValue: on,
      targetAdminSection: 'dynamic_ui',
      metaPayload: { dynamicUiKey: ds.key },
    });
  }

  for (const dynItem of input.dynamicUiItems || []) {
    options.push({
      id: `dynamic_item:${dynItem.id}`,
      key: dynItem.id,
      label: `UI Item: ${dynItem.label}`,
      description: dynItem.subtitle || `${dynItem.kind} -> ${dynItem.actionType}`,
      source: 'custom_feature',
      sourcePath: `dynamic_ui_items/${dynItem.id}`,
      isFeature: true,
      domainTokens: ['dynamicui', 'layout', 'branding', ...tokenizeText([dynItem.label, dynItem.subtitle])],
      subcategory: 'Custom UI Actions',
      status: dynItem.permission === 'admins_only' ? 'restricted' : dynItem.visible ? 'active' : 'hidden',
      statusReason: dynItem.visible ? undefined : 'Visibility toggled OFF',
      toggleable: false,
      targetAdminSection: 'dynamic_ui',
    });
  }

  for (const page of input.customPages || []) {
    options.push({
      id: `custom_page:${page.id}`,
      key: page.slug,
      label: `Custom Page: ${page.title}`,
      description: page.subtitle || 'Admin-published in-app page',
      source: 'custom_feature',
      sourcePath: `custom_pages/${page.id}`,
      isFeature: true,
      domainTokens: ['custompage', 'dynamicui', 'branding', ...tokenizeText([page.title, page.subtitle])],
      subcategory: 'Custom Pages',
      status: page.published ? 'active' : 'hidden',
      statusReason: page.published ? undefined : 'Draft (unpublished)',
      toggleable: false,
      targetAdminSection: 'dynamic_ui',
    });
  }

  options.push(
    {
      id: 'freechat:freeChatEnabled',
      key: 'freeChatEnabled',
      label: 'NEXUS Free Chat Mode',
      description: 'Allow lightweight/zero-data & low-bandwidth chat transport',
      source: 'system_setting',
      sourcePath: 'app_config/free_chat -> freeChatEnabled',
      isFeature: true,
      domainTokens: ['freechat', 'chat', 'offline', 'nearby'],
      subcategory: 'Free & Nearby Messaging',
      status: freeChat.freeChatEnabled ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: freeChat.freeChatEnabled,
      targetAdminSection: 'free_chat_admin',
      metaPayload: { freeChatKey: 'freeChatEnabled' },
    },
    {
      id: 'freechat:offlineNearbyEnabled',
      key: 'offlineNearbyEnabled',
      label: 'Offline Nearby Bluetooth / Wi-Fi Direct',
      description: 'Enable peer-to-peer nearby transport without internet',
      source: 'system_setting',
      sourcePath: 'app_config/free_chat -> offlineNearbyEnabled',
      isFeature: true,
      domainTokens: ['offline', 'nearby', 'freechat', 'chat'],
      subcategory: 'Free & Nearby Messaging',
      status: !freeChat.freeChatEnabled
        ? 'inactive'
        : freeChat.offlineNearbyEnabled
          ? 'active'
          : 'disabled',
      toggleable: true,
      enabledValue: freeChat.offlineNearbyEnabled,
      targetAdminSection: 'free_chat_admin',
      metaPayload: { freeChatKey: 'offlineNearbyEnabled' },
    },
    {
      id: 'experience:welcomeVoiceEnabled',
      key: 'welcomeVoiceEnabled',
      label: 'Experience Center Welcome Voice',
      description: 'Interactive voice greeting in Experience Center defaults',
      source: 'system_setting',
      sourcePath: 'app_config/experience_center -> welcomeVoiceEnabled',
      isFeature: false,
      domainTokens: ['welcomevoice', 'audio', 'voice', 'sound'],
      subcategory: 'Experience Audio',
      status: expCenter.welcomeVoiceEnabled ? 'active' : 'inactive',
      toggleable: true,
      enabledValue: expCenter.welcomeVoiceEnabled,
      targetAdminSection: 'experience_center',
      metaPayload: { experienceKey: 'welcomeVoiceEnabled' },
    },
    {
      id: 'experience:soundStudioEnabled',
      key: 'soundStudioEnabled',
      label: 'Custom Notification Sound Studio',
      description: 'Allow users to pick custom incoming, call & group tones',
      source: 'system_setting',
      sourcePath: 'app_config/experience_center -> soundStudioEnabled',
      isFeature: true,
      domainTokens: ['sound', 'audio', 'notifications', 'theme'],
      subcategory: 'Experience Audio',
      status: expCenter.soundStudioEnabled ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: expCenter.soundStudioEnabled,
      targetAdminSection: 'experience_center',
      metaPayload: { experienceKey: 'soundStudioEnabled' },
    },
    {
      id: 'welcomeNotice:enabled',
      key: 'welcomeNoticeEnabled',
      label: 'Welcome Notice Popup Modal',
      description: 'First-visit announcement popup shown after login',
      source: 'system_setting',
      sourcePath: 'app_config/welcome_notice -> enabled',
      isFeature: false,
      domainTokens: ['notice', 'welcome', 'announcement', 'alerts'],
      subcategory: 'Notices & Popups',
      status: welcomeNotice.enabled ? 'active' : 'inactive',
      toggleable: true,
      enabledValue: welcomeNotice.enabled,
      targetAdminSection: 'welcome_notice',
      metaPayload: { welcomeNoticeToggle: true },
    },
    {
      id: 'animations:masterEnabled',
      key: 'animationsEnabled',
      label: 'Global UI & Motion Animations',
      description: 'Master toggle for splash, seasonal & micro-interaction animations',
      source: 'system_setting',
      sourcePath: 'app_config/branding_animations -> enabled',
      isFeature: false,
      domainTokens: ['animation', 'animations', 'motion', 'theme'],
      subcategory: 'Motion & Visual FX',
      status: (input.animationConfig || DEFAULT_APP_ANIMATION_CONFIG).enabled ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: (input.animationConfig || DEFAULT_APP_ANIMATION_CONFIG).enabled,
      targetAdminSection: 'background_animations',
      metaPayload: { globalAnimToggle: true },
    },
    {
      id: 'seasonal:enabled',
      key: 'seasonalAnimations',
      label: 'Seasonal Effects (Winter / Summer / Festival)',
      description: 'Automatic calendar-aware live particle & banner theme',
      source: 'system_setting',
      sourcePath: 'app_config/seasonal_animation -> enabled',
      isFeature: false,
      domainTokens: ['seasonal', 'animation', 'theme'],
      subcategory: 'Motion & Visual FX',
      status: input.seasonalEnabled !== false ? 'active' : 'inactive',
      toggleable: true,
      enabledValue: input.seasonalEnabled !== false,
      targetAdminSection: 'seasonal_animation',
      metaPayload: { seasonalToggle: true },
    },
    {
      id: 'billing:paymentSystemEnabled',
      key: 'paymentSystemEnabled',
      label: 'Subscription & bKash/Nagad Payment System',
      description: 'Enable paid tiers, Blue Badge purchases & checkout gateways',
      source: 'system_setting',
      sourcePath: 'billing_config -> paymentSystemEnabled',
      isFeature: true,
      domainTokens: ['billing', 'payment', 'subscription', 'plans', 'bkash', 'nagad'],
      subcategory: 'Monetization & Checkout',
      status: input.billingPaymentEnabled !== false ? 'active' : 'disabled',
      toggleable: Boolean(input.billingPaymentEnabled !== undefined),
      enabledValue: input.billingPaymentEnabled !== false,
      targetAdminSection: 'plan_payments',
    },
    {
      id: 'notifications:globalEnabled',
      key: 'globalNotificationsEnabled',
      label: 'Global Push & Inbox Delivery Engine',
      description: 'Master switch for FCM push & Global Inbox event dispatch',
      source: 'system_setting',
      sourcePath: 'global_notifications -> enabled',
      isFeature: true,
      domainTokens: ['notifications', 'push', 'fcm', 'alerts'],
      subcategory: 'Push Delivery Infrastructure',
      status: input.globalNotificationEnabled !== false ? 'active' : 'disabled',
      toggleable: false,
      enabledValue: input.globalNotificationEnabled !== false,
      targetAdminSection: 'notifications_admin',
    }
  );

  // 10. Scan AI 360 Modules (13 modules + Emergency Shutdown)
  const AI360_DESCRIPTIONS: Array<{ key: keyof Ai360ModuleFlags; label: string; tokens: string[]; sub: string }> = [
    { key: 'antiHarassment', label: 'AI 360: Anti-Harassment Shield', tokens: ['ai360', 'harassment', 'moderation', 'security'], sub: 'AI Safety Modules' },
    { key: 'linkGuard', label: 'AI 360: Malicious Link Guard', tokens: ['ai360', 'linkguard', 'security', 'scam'], sub: 'AI Safety Modules' },
    { key: 'antiScam', label: 'AI 360: Anti-Scam Protection', tokens: ['ai360', 'scam', 'security'], sub: 'AI Safety Modules' },
    { key: 'antiSpam', label: 'AI 360: Anti-Spam Flood Filter', tokens: ['ai360', 'spam', 'moderation'], sub: 'AI Safety Modules' },
    { key: 'fakeAccountDetection', label: 'AI 360: Fake Account Detector', tokens: ['ai360', 'security', 'verification'], sub: 'AI Safety Modules' },
    { key: 'mediaModeration', label: 'AI 360: Media Safety Moderation', tokens: ['ai360', 'moderation', 'security'], sub: 'AI Safety Modules' },
    { key: 'accountProtection', label: 'AI 360: Account Protection Sentinel', tokens: ['ai360', 'security', 'account'], sub: 'AI Safety Modules' },
    { key: 'smartAssistant', label: 'AI 360: Smart Assistant Engine', tokens: ['ai360', 'ai', 'assistant'], sub: 'AI Intelligence Modules' },
    { key: 'translation', label: 'AI 360: Live Translation Engine', tokens: ['ai360', 'ai', 'translate', 'translator'], sub: 'AI Intelligence Modules' },
    { key: 'smartReply', label: 'AI 360: Context Smart Replies', tokens: ['ai360', 'ai', 'chat'], sub: 'AI Intelligence Modules' },
    { key: 'voiceTranscription', label: 'AI 360: Voice Transcription Engine', tokens: ['ai360', 'ai', 'transcribe', 'voice'], sub: 'AI Intelligence Modules' },
    { key: 'chatSummary', label: 'AI 360: Chat Summary Engine', tokens: ['ai360', 'ai', 'summary'], sub: 'AI Intelligence Modules' },
    { key: 'appHealthMonitor', label: 'AI 360: App Health Monitor', tokens: ['ai360', 'doctor', 'telemetry', 'system'], sub: 'AI Safety Modules' },
  ];
  const emergencyShutdown = Boolean(input.ai360Config?.emergencyAiShutdown);
  for (const mod of AI360_DESCRIPTIONS) {
    const val = input.ai360Config ? Boolean(input.ai360Config.modules?.[mod.key]) : true;
    const status: DiscoveredOptionStatus = emergencyShutdown
      ? 'inactive'
      : val
        ? 'active'
        : 'disabled';
    options.push({
      id: `ai360:${mod.key}`,
      key: mod.key,
      label: mod.label,
      description: 'AI 360 autonomous server/client protection & intelligence capability',
      source: 'system_setting',
      sourcePath: `serverAi360 -> modules.${mod.key}`,
      isFeature: true,
      domainTokens: mod.tokens,
      subcategory: mod.sub,
      status,
      statusReason: emergencyShutdown ? 'Paused by AI 360 Emergency Shutdown' : !val ? 'Module disabled' : undefined,
      toggleable: Boolean(input.ai360Config && input.isSuperAdmin),
      enabledValue: val,
      targetAdminSection: mod.sub === 'AI Safety Modules' ? 'ai360_safety' : 'ai360_control',
      metaPayload: { ai360ModuleKey: mod.key },
    });
  }

  // 11. Scan User-Facing Settings Categories (from SettingsView.tsx)
  const USER_SETTINGS_LIST: Array<{ id: string; label: string; desc: string; tokens: string[] }> = [
    { id: 'subscription', label: 'User Setting: Plans & Subscription', desc: 'Free, Paid & VIP tier upgrades & AI quotas', tokens: ['subscription', 'billing', 'plans'] },
    { id: 'account', label: 'User Setting: Account & Devices', desc: 'Linked devices, active sessions & account actions', tokens: ['account', 'user', 'session'] },
    { id: 'privacy', label: 'User Setting: Privacy & Blocked Users', desc: 'Read receipts, last seen, profile visibility & blocks', tokens: ['privacy', 'block', 'security'] },
    { id: 'lists', label: 'User Setting: Contacts & Lists', desc: 'Saved contacts directory & blocked user lists', tokens: ['user', 'contacts', 'privacy'] },
    { id: 'chats', label: 'User Setting: Chats & Wallpapers', desc: 'Wallpaper themes, font size, backup & export', tokens: ['chat', 'wallpaper', 'theme'] },
    { id: 'appearance', label: 'User Setting: App Appearance & Language', desc: 'Dark/light mode, message density & English/Bangla UI', tokens: ['appearance', 'theme', 'layout'] },
    { id: 'notifications', label: 'User Setting: Notifications & Ringtones', desc: 'Message, group, call tones, vibrate & DND', tokens: ['notifications', 'sound', 'soundtone'] },
    { id: 'storage', label: 'User Setting: Storage & Data Saver', desc: 'Network usage stats, auto-download & data saver', tokens: ['storage', 'upload', 'offline'] },
    { id: 'security', label: 'User Setting: Passkeys, 2FA & Biometric Lock', desc: 'Google Password Manager FIDO2 Passkeys, PIN & TOTP', tokens: ['passkey', 'webauthn', 'security', 'auth'] },
    { id: 'wellbeing', label: 'User Setting: Screen Time & Sleep Mode', desc: 'Personal daily usage limit, auto-logout & bedtime schedule', tokens: ['screen', 'time', 'sleep', 'bedtime', 'wellbeing'] },
    { id: 'ai_friend', label: 'User Setting: NEXUS AI FRIEND', desc: 'Opt-in mood alerts, inactivity triggers & quiet hours', tokens: ['ai', 'friendship', 'mood'] },
    { id: 'help', label: 'User Setting: Help & Feedback Desk', desc: 'FAQ Help Center, AI Support chat & bug reports', tokens: ['help', 'support', 'feedback'] },
    { id: 'about', label: 'User Setting: About App & Updates', desc: 'App version, changelog, install prompt & legal links', tokens: ['updates', 'legal', 'system'] },
  ];
  for (const us of USER_SETTINGS_LIST) {
    options.push({
      id: `user_setting:${us.id}`,
      key: us.id,
      label: us.label,
      description: us.desc,
      source: 'user_setting',
      sourcePath: `SettingsView -> category="${us.id}"`,
      isFeature: false,
      domainTokens: us.tokens,
      subcategory: 'End-User Settings Screens',
      status: 'active',
      toggleable: false,
      targetAdminSection:
        us.id === 'security'
          ? 'security_center'
          : us.id === 'subscription'
            ? 'plan_payments'
            : us.id === 'wellbeing'
              ? 'screen_time_admin'
              : undefined,
    });
  }

  // 11b. Scan Screen Time Limit & Auto-Logout Global Controls (8 individual boxes)
  const stCfg = input.screenTimeConfig || DEFAULT_SCREEN_TIME_GLOBAL_CONFIG;
  options.push(
    {
      id: 'screen_time:enabled',
      key: 'screenTimeEnabled',
      label: 'Screen Time: Master Switch',
      description: 'Enable or pause daily active usage tracking globally',
      source: 'system_setting',
      sourcePath: 'app_config/screen_time_config -> enabled',
      isFeature: true,
      domainTokens: ['screen', 'time', 'limit', 'wellbeing', 'security'],
      subcategory: 'Screen Time Controls',
      status: stCfg.enabled ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: stCfg.enabled,
      targetAdminSection: 'screen_time_admin',
      metaPayload: { screenTimeKey: 'enabled' },
    },
    {
      id: 'screen_time:allowCustomDuration',
      key: 'allowCustomDuration',
      label: 'Screen Time: Allow Custom Duration',
      description: 'Let users enter a custom daily limit beyond preset chips',
      source: 'system_setting',
      sourcePath: 'app_config/screen_time_config -> allowCustomDuration',
      isFeature: false,
      domainTokens: ['screen', 'time', 'custom', 'limit'],
      subcategory: 'Screen Time Controls',
      status: stCfg.allowCustomDuration ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: stCfg.allowCustomDuration,
      targetAdminSection: 'screen_time_admin',
      metaPayload: { screenTimeKey: 'allowCustomDuration' },
    },
    {
      id: 'screen_time:autoLogoutEnabled',
      key: 'autoLogoutEnabled',
      label: 'Screen Time: Automatic Logout',
      description: 'Automatically sign users out via Firebase Auth when limit expires',
      source: 'system_setting',
      sourcePath: 'app_config/screen_time_config -> autoLogoutEnabled',
      isFeature: false,
      domainTokens: ['screen', 'time', 'logout', 'security', 'auth'],
      subcategory: 'Screen Time Controls',
      status: stCfg.autoLogoutEnabled ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: stCfg.autoLogoutEnabled,
      targetAdminSection: 'screen_time_admin',
      metaPayload: { screenTimeKey: 'autoLogoutEnabled' },
    },
    {
      id: 'screen_time:defaultDailyLimitMinutes',
      key: 'defaultDailyLimitMinutes',
      label: 'Screen Time: Default Daily Limit',
      description: `Default limit set to ${stCfg.defaultDailyLimitMinutes} minutes`,
      source: 'system_setting',
      sourcePath: 'app_config/screen_time_config -> defaultDailyLimitMinutes',
      isFeature: false,
      domainTokens: ['screen', 'time', 'default', 'minutes'],
      subcategory: 'Screen Time Controls',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'screen_time_admin',
    },
    {
      id: 'screen_time:minAllowedMinutes',
      key: 'minAllowedMinutes',
      label: 'Screen Time: Minimum Allowed Duration',
      description: `Minimum user-selectable cap: ${stCfg.minAllowedMinutes} min`,
      source: 'system_setting',
      sourcePath: 'app_config/screen_time_config -> minAllowedMinutes',
      isFeature: false,
      domainTokens: ['screen', 'time', 'min', 'minutes'],
      subcategory: 'Screen Time Controls',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'screen_time_admin',
    },
    {
      id: 'screen_time:maxAllowedMinutes',
      key: 'maxAllowedMinutes',
      label: 'Screen Time: Maximum Allowed Duration',
      description: `Maximum user-selectable cap: ${stCfg.maxAllowedMinutes} min`,
      source: 'system_setting',
      sourcePath: 'app_config/screen_time_config -> maxAllowedMinutes',
      isFeature: false,
      domainTokens: ['screen', 'time', 'max', 'minutes'],
      subcategory: 'Screen Time Controls',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'screen_time_admin',
    },
    {
      id: 'screen_time:warningBeforeMinutes',
      key: 'warningBeforeMinutes',
      label: 'Screen Time: Warning Notification Lead',
      description: `Shows warning banner ${stCfg.warningBeforeMinutes} min before expiry`,
      source: 'system_setting',
      sourcePath: 'app_config/screen_time_config -> warningBeforeMinutes',
      isFeature: false,
      domainTokens: ['screen', 'time', 'warning', 'notification'],
      subcategory: 'Screen Time Controls',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'screen_time_admin',
    },
    {
      id: 'screen_time:timezone',
      key: 'screenTimeTimezone',
      label: 'Screen Time: Daily Reset Timezone',
      description: `Active timezone: ${stCfg.timezone || 'Asia/Dhaka'}`,
      source: 'system_setting',
      sourcePath: 'app_config/screen_time_config -> timezone',
      isFeature: false,
      domainTokens: ['screen', 'time', 'timezone', 'reset'],
      subcategory: 'Screen Time Controls',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'screen_time_admin',
    }
  );

  // 11c. Scan Sleep Mode Global Controls (8 individual boxes)
  const slCfg = input.sleepModeConfig || DEFAULT_SLEEP_MODE_GLOBAL_CONFIG;
  options.push(
    {
      id: 'sleep_mode:enabled',
      key: 'sleepModeEnabled',
      label: 'Sleep Mode: Master Switch',
      description: 'Enable or pause automated bedtime schedules across the app',
      source: 'system_setting',
      sourcePath: 'app_config/sleep_mode_config -> enabled',
      isFeature: true,
      domainTokens: ['sleep', 'bedtime', 'night', 'wellbeing'],
      subcategory: 'Sleep Mode Controls',
      status: slCfg.enabled ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: slCfg.enabled,
      targetAdminSection: 'sleep_mode_admin',
      metaPayload: { sleepModeKey: 'enabled' },
    },
    {
      id: 'sleep_mode:allowUserOverride',
      key: 'allowUserOverride',
      label: 'Sleep Mode: Allow User Override',
      description: 'Allow users to adjust their own bedtime and wake-up hours',
      source: 'system_setting',
      sourcePath: 'app_config/sleep_mode_config -> allowUserOverride',
      isFeature: false,
      domainTokens: ['sleep', 'override', 'schedule'],
      subcategory: 'Sleep Mode Controls',
      status: slCfg.allowUserOverride ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: slCfg.allowUserOverride,
      targetAdminSection: 'sleep_mode_admin',
      metaPayload: { sleepModeKey: 'allowUserOverride' },
    },
    {
      id: 'sleep_mode:blockChatDuringSleep',
      key: 'blockChatDuringSleep',
      label: 'Sleep Mode: Block Chat UI During Sleep',
      description: 'Pause normal messaging UI during bedtime while keeping sign-in active',
      source: 'system_setting',
      sourcePath: 'app_config/sleep_mode_config -> blockChatDuringSleep',
      isFeature: false,
      domainTokens: ['sleep', 'block', 'chat', 'night'],
      subcategory: 'Sleep Mode Controls',
      status: slCfg.blockChatDuringSleep ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: slCfg.blockChatDuringSleep,
      targetAdminSection: 'sleep_mode_admin',
      metaPayload: { sleepModeKey: 'blockChatDuringSleep' },
    },
    {
      id: 'sleep_mode:notifyOnBedtime',
      key: 'notifyOnBedtime',
      label: 'Sleep Mode: Bedtime Notification',
      description: 'Show bedtime reminder alert when Sleep Mode starts',
      source: 'system_setting',
      sourcePath: 'app_config/sleep_mode_config -> notifyOnBedtime',
      isFeature: false,
      domainTokens: ['sleep', 'bedtime', 'notification'],
      subcategory: 'Sleep Mode Controls',
      status: slCfg.notifyOnBedtime ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: slCfg.notifyOnBedtime,
      targetAdminSection: 'sleep_mode_admin',
      metaPayload: { sleepModeKey: 'notifyOnBedtime' },
    },
    {
      id: 'sleep_mode:notifyOnWakeUp',
      key: 'notifyOnWakeUp',
      label: 'Sleep Mode: Wake-Up Welcome Banner',
      description: 'Display welcome-back notice when Sleep Mode ends in the morning',
      source: 'system_setting',
      sourcePath: 'app_config/sleep_mode_config -> notifyOnWakeUp',
      isFeature: false,
      domainTokens: ['sleep', 'wakeup', 'notification'],
      subcategory: 'Sleep Mode Controls',
      status: slCfg.notifyOnWakeUp ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: slCfg.notifyOnWakeUp,
      targetAdminSection: 'sleep_mode_admin',
      metaPayload: { sleepModeKey: 'notifyOnWakeUp' },
    },
    {
      id: 'sleep_mode:defaultBedtime',
      key: 'defaultBedtime',
      label: 'Sleep Mode: Default Bedtime',
      description: `Default bedtime window starts at ${slCfg.defaultBedtime}`,
      source: 'system_setting',
      sourcePath: 'app_config/sleep_mode_config -> defaultBedtime',
      isFeature: false,
      domainTokens: ['sleep', 'bedtime', 'schedule'],
      subcategory: 'Sleep Mode Controls',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'sleep_mode_admin',
    },
    {
      id: 'sleep_mode:defaultWakeTime',
      key: 'defaultWakeTime',
      label: 'Sleep Mode: Default Wake-Up Time',
      description: `Default wake-up restoration time: ${slCfg.defaultWakeTime}`,
      source: 'system_setting',
      sourcePath: 'app_config/sleep_mode_config -> defaultWakeTime',
      isFeature: false,
      domainTokens: ['sleep', 'wakeup', 'schedule'],
      subcategory: 'Sleep Mode Controls',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'sleep_mode_admin',
    },
    {
      id: 'sleep_mode:customMessages',
      key: 'sleepMessages',
      label: 'Sleep Mode: Good Night & Wake Messages',
      description: 'Customize Sleep Mode title, Good Night text and morning banner',
      source: 'system_setting',
      sourcePath: 'app_config/sleep_mode_config -> sleepTitle/goodNightMessage/wakeUpMessage',
      isFeature: false,
      domainTokens: ['sleep', 'message', 'goodnight'],
      subcategory: 'Sleep Mode Controls',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'sleep_mode_admin',
    }
  );

  // 11d. Scan Pet System & Pet XP, Level & Evolution Controls (24 individual boxes)
  const petSys = input.petSystemConfig || DEFAULT_PET_SYSTEM_CONFIG;
  const petToggles: Array<{ key: keyof PetSystemConfig; label: string; desc: string; sub: string }> = [
    { key: 'enabled', label: 'Pet System: Master Switch', desc: 'Enable or hide interactive draggable chat pets across conversations', sub: 'Pet System Controls' },
    { key: 'allowAdoption', label: 'Pet System: User Adoption', desc: 'Allow users to adopt and customize their own chat pet', sub: 'Pet System Controls' },
    { key: 'showInDirectChats', label: 'Pet Visibility: Direct Chats', desc: 'Render the floating draggable pet inside 1-on-1 conversations', sub: 'Pet System Controls' },
    { key: 'showInGroupChats', label: 'Pet Visibility: Group Chats', desc: 'Render the interactive pet inside group conversations', sub: 'Pet System Controls' },
    { key: 'allowUserHideLocally', label: 'Pet System: User Hide Toggle', desc: 'Allow users to temporarily hide the pet inside chat rooms', sub: 'Pet System Controls' },
    { key: 'allowUserSpeciesChoice', label: 'Pet Appearance: Species Picker', desc: 'Let users pick between supported pet species and colors', sub: 'Pet Appearance' },
    { key: 'glowEnabled', label: 'Pet Appearance: Aura Glow', desc: 'Subtle ambient glow effect around the chat pet sprite', sub: 'Pet Appearance' },
    { key: 'dragEnabled', label: 'Pet Movement: Finger Dragging', desc: 'Enable TikTok-style touch drag placement inside conversations', sub: 'Pet Movement & Physics' },
    { key: 'allowFreeMove', label: 'Pet Movement: Free Chat Placement', desc: 'Allow pet to rest anywhere inside safe chat bounds after drag', sub: 'Pet Movement & Physics' },
    { key: 'autonomousWanderEnabled', label: 'Pet Movement: Idle Wander', desc: 'Subtle gentle idle animations and light autonomous movement', sub: 'Pet Movement & Physics' },
    { key: 'touchReactionsEnabled', label: 'Pet Interaction: Touch Reactions', desc: 'React visually with hearts, bounce and mood feedback when tapped', sub: 'Pet Interactions' },
    { key: 'soundEnabled', label: 'Pet Audio: Sound Effects', desc: 'Play gentle pet sound effects on tap, feed and level-up', sub: 'Pet Interactions' },
    { key: 'hapticFeedbackEnabled', label: 'Pet Interaction: Haptic Feedback', desc: 'Trigger subtle mobile vibration feedback on drag & care', sub: 'Pet Interactions' },
    { key: 'particleBurstEnabled', label: 'Pet Effects: Heart & Spark Bursts', desc: 'Show lightweight confetti/spark particles on level-up or care', sub: 'Pet Interactions' },
  ];
  for (const pt of petToggles) {
    const val = Boolean(petSys[pt.key]);
    options.push({
      id: `pet:${String(pt.key)}`,
      key: String(pt.key),
      label: pt.label,
      description: pt.desc,
      source: 'system_setting',
      sourcePath: `app_config/pet_system_config -> ${String(pt.key)}`,
      isFeature: true,
      domainTokens: ['pet', 'chat', 'animation', 'touch'],
      subcategory: pt.sub,
      status: val ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: val,
      targetAdminSection: 'pet_admin',
      metaPayload: { petKey: pt.key },
    });
  }

  const pxp = input.petXpConfig || input.petSystemConfig?.xpConfig || {};
  const petXpToggles: Array<{
    key: 'xpEnabled' | 'chatXpEnabled' | 'levelProgressionEnabled' | 'levelRewardsEnabled' | 'specialEventActive';
    label: string;
    desc: string;
  }> = [
    { key: 'chatXpEnabled', label: 'Pet Chat XP: Messaging Rewards', desc: 'Enable server-verified Pet XP from genuine chat messages, replies & 2-way talks' },
    { key: 'levelRewardsEnabled', label: 'Pet Level: Evolution & Rewards', desc: 'Enable level-up celebrations, evolution aura rings & accessory unlocks' },
    { key: 'xpEnabled', label: 'Pet XP: Earning Master Switch', desc: 'Master switch controlling all Pet XP earning globally' },
    { key: 'levelProgressionEnabled', label: 'Pet XP: Level Progression Curve', desc: 'Control level-ups across Baby (Lv.1-10), Advanced (Lv.11-25) & Legendary (Lv.26-50) stages' },
    { key: 'specialEventActive', label: 'Pet XP: Special Event Bonus', desc: 'Activate limited-time bonus XP event rewards for active users' },
  ];
  for (const xt of petXpToggles) {
    const defaultVal = xt.key === 'specialEventActive' ? false : true;
    const val = pxp[xt.key] !== undefined ? Boolean(pxp[xt.key]) : defaultVal;
    options.push({
      id: `pet_xp:${xt.key}`,
      key: xt.key,
      label: xt.label,
      description: xt.desc,
      source: 'system_setting',
      sourcePath: `app_config/pet_system_config -> xpConfig.${xt.key}`,
      isFeature: true,
      domainTokens: ['pet', 'xp', 'chat', 'level', 'evolution', 'anti-spam'],
      subcategory: 'Pet XP & Evolution',
      status: val ? 'active' : 'disabled',
      toggleable: true,
      enabledValue: val,
      targetAdminSection: 'pet_admin',
      metaPayload: { petXpKey: xt.key },
    });
  }

  const petXpItems: Array<{ id: string; key: string; label: string; desc: string }> = [
    { id: 'pet_xp:messageXp', key: 'messageXp', label: 'Pet Chat XP: Eligible Message', desc: `Base XP earned for each eligible chat message (default +${pxp.messageXp ?? 2} XP)` },
    { id: 'pet_xp:replyBonusXp', key: 'replyBonusXp', label: 'Pet Chat XP: Meaningful Reply', desc: `Bonus XP when replying to a friend message (default +${pxp.replyBonusXp ?? 3} XP)` },
    { id: 'pet_xp:twoWayBonusXp', key: 'twoWayBonusXp', label: 'Pet Chat XP: Two-Way Conversation', desc: `Bonus XP for genuine back-and-forth exchange (default +${pxp.twoWayBonusXp ?? 5} XP)` },
    { id: 'pet_xp:firstFriendBonusXp', key: 'firstFriendBonusXp', label: 'Pet Chat XP: New Friend First Chat', desc: `One-time bonus for starting a chat with a new friend (default +${pxp.firstFriendBonusXp ?? 10} XP)` },
    { id: 'pet_xp:dailyChatBonusXp', key: 'dailyChatBonusXp', label: 'Pet Chat XP: Daily Chat Activity', desc: `Daily activity bonus on first eligible chat message (default +${pxp.dailyChatBonusXp ?? 10} XP)` },
    { id: 'pet_xp:minMessageLength', key: 'minMessageLength', label: 'Pet Anti-Spam: Min Message Length', desc: `Minimum character count for text messages to earn XP (${pxp.minMessageLength ?? 2} chars)` },
    { id: 'pet_xp:chatXpCooldownSec', key: 'chatXpCooldownSec', label: 'Pet Anti-Spam: Chat XP Cooldown', desc: `Minimum seconds between chat XP rewards (${pxp.chatXpCooldownSec ?? 12}s)` },
    { id: 'pet_xp:duplicateWindowSec', key: 'duplicateWindowSec', label: 'Pet Anti-Spam: Duplicate Text Window', desc: `Seconds during which identical repeated messages earn 0 XP (${pxp.duplicateWindowSec ?? 300}s)` },
    { id: 'pet_xp:burstWindowSec', key: 'burstWindowSec', label: 'Pet Anti-Spam: Burst Detection Window', desc: `Time window in seconds for detecting rapid spam bursts (${pxp.burstWindowSec ?? 25}s)` },
    { id: 'pet_xp:burstMaxMessages', key: 'burstMaxMessages', label: 'Pet Anti-Spam: Max Burst Messages', desc: `Maximum messages inside burst window before spam throttling (${pxp.burstMaxMessages ?? 6} msgs)` },
    { id: 'pet_xp:touchXp', key: 'touchXp', label: 'Pet XP: Normal Touch Reward', desc: `XP awarded per normal pet touch (default ${pxp.touchXp ?? 0} XP)` },
    { id: 'pet_xp:feedXp', key: 'feedXp', label: 'Pet XP: Daily Pet Care Reward', desc: `XP awarded for feeding/daily care (default ${pxp.feedXp ?? 0} XP)` },
    { id: 'pet_xp:dailyLoginXp', key: 'dailyLoginXp', label: 'Pet XP: Daily Login Reward', desc: `XP granted on daily login claim (default ${pxp.dailyLoginXp ?? 5} XP)` },
    { id: 'pet_xp:dailyMissionXp', key: 'dailyMissionXp', label: 'Pet XP: Daily Mission Reward', desc: `XP granted for daily pet missions (default ${pxp.dailyMissionXp ?? 15} XP)` },
    { id: 'pet_xp:achievementXp', key: 'achievementXp', label: 'Pet XP: Achievement Reward', desc: `XP granted for pet milestones (default ${pxp.achievementXp ?? 25} XP)` },
    { id: 'pet_xp:xpCooldownSec', key: 'xpCooldownSec', label: 'Pet Anti-Spam: Bonus Cooldown Timer', desc: `Minimum wait between care/bonus checks (${pxp.xpCooldownSec ?? 8}s)` },
    { id: 'pet_xp:dailyXpLimit', key: 'dailyXpLimit', label: 'Pet Anti-Spam: Daily XP Cap', desc: `Maximum XP per user each day (${pxp.dailyXpLimit ?? 120} XP)` },
  ];
  for (const item of petXpItems) {
    options.push({
      id: item.id,
      key: item.key,
      label: item.label,
      description: item.desc,
      source: 'system_setting',
      sourcePath: `app_config/pet_system_config -> xpConfig.${item.key}`,
      isFeature: false,
      domainTokens: ['pet', 'xp', 'chat', 'level', 'evolution', 'anti-spam'],
      subcategory: 'Pet XP & Evolution',
      status: 'active',
      toggleable: false,
      targetAdminSection: 'pet_admin',
    });
  }

  // 12. Detect Duplicate / Overlapping Option Clusters
  const byId = new Map<string, DiscoveredOptionItem>();
  for (const item of options) {
    byId.set(item.id, item);
  }

  const duplicateClusters: DuplicateOptionCluster[] = [];
  for (const rule of KNOWN_DUPLICATE_TOPIC_RULES) {
    const matched = rule.matchKeys.map((k) => byId.get(k)).filter(Boolean) as DiscoveredOptionItem[];
    if (matched.length >= 2) {
      const labels = matched.map((m) => m.label);
      const sources = Array.from(new Set(matched.map((m) => m.sourcePath.split(' -> ')[0])));
      duplicateClusters.push({
        groupId: rule.groupId,
        topic: rule.topic,
        optionIds: matched.map((m) => m.id),
        labels,
        sources,
        recommendation: rule.recommendation,
      });
      for (const item of matched) {
        item.duplicateGroupId = rule.groupId;
        item.duplicateOfLabels = labels.filter((l) => l !== item.label);
      }
    }
  }

  // Dynamic duplicate label scan (catches future duplicate custom features or items with identical normalized labels)
  const labelBucket = new Map<string, DiscoveredOptionItem[]>();
  for (const item of options) {
    if (item.duplicateGroupId) continue;
    const norm = item.label.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (norm.length < 4) continue;
    const arr = labelBucket.get(norm) || [];
    arr.push(item);
    labelBucket.set(norm, arr);
  }
  for (const [norm, arr] of labelBucket.entries()) {
    if (arr.length >= 2) {
      const gid = `dup_auto_${norm.replace(/\s+/g, '_').slice(0, 32)}`;
      const labels = arr.map((m) => m.label);
      duplicateClusters.push({
        groupId: gid,
        topic: arr[0].label,
        optionIds: arr.map((m) => m.id),
        labels,
        sources: Array.from(new Set(arr.map((m) => m.source))),
        recommendation: 'Matching labels detected across sources; review whether both controls are intentional.',
      });
      for (const m of arr) {
        m.duplicateGroupId = gid;
        m.duplicateOfLabels = labels.filter((l) => l !== m.label);
      }
    }
  }

  // 13. Dynamic Purpose-Based Category Clustering (emerges from actual options + honors Admin overrides & custom categories)
  const hubCfg = input.hubConfig || DEFAULT_CLIENT_CATEGORY_HUB_CONFIG;
  const customCategoriesById = new Map<string, AdminCategoryDefinitionOverride>();
  for (const cc of hubCfg.customCategories || []) {
    customCategoriesById.set(cc.id, cc);
  }

  const assignedByCategory = new Map<string, DiscoveredOptionItem[]>();
  const ensureCatBucket = (catId: string) => {
    if (!assignedByCategory.has(catId)) {
      assignedByCategory.set(catId, []);
    }
    return assignedByCategory.get(catId)!;
  };

  // Pre-seed custom categories so even newly created custom categories appear in the Box Grid
  for (const cc of customCategoriesById.values()) {
    ensureCatBucket(cc.id);
  }

  const seedById = new Map<string, EmergentClusterSeed>();
  for (const seed of DOMAIN_CLUSTER_SIGNATURES) {
    seedById.set(seed.id, seed);
  }

  const unorganizedItems: DiscoveredOptionItem[] = [];

  for (const item of options) {
    const manualCatId = hubCfg.optionCategoryMap?.[item.id];
    if (manualCatId && (seedById.has(manualCatId) || customCategoriesById.has(manualCatId) || hubCfg.categoryOverrides?.[manualCatId])) {
      ensureCatBucket(manualCatId).push(item);
      continue;
    }

    // Score against domain affinity centroids using the option's discovered tokens
    const tokenBag = Array.from(
      new Set([
        ...item.domainTokens,
        ...tokenizeText([item.label, item.description, item.subcategory]),
      ])
    );

    let bestSeed: EmergentClusterSeed | null = null;
    let bestScore = 0;
    for (const seed of DOMAIN_CLUSTER_SIGNATURES) {
      const score = scoreClusterAffinity(tokenBag, seed);
      if (score > bestScore) {
        bestScore = score;
        bestSeed = seed;
      }
    }

    if (bestSeed && bestScore > 0) {
      ensureCatBucket(bestSeed.id).push(item);
    } else {
      const fallbackId = 'custom_extensions';
      ensureCatBucket(fallbackId).push(item);
    }
  }

  // Materialize only populated auto categories + all custom categories
  const categories: DiscoveredCategoryGroup[] = [];
  for (const [catId, catOptions] of assignedByCategory.entries()) {
    const seed = seedById.get(catId);
    const customDef = customCategoriesById.get(catId);
    const override = hubCfg.categoryOverrides?.[catId];

    // Skip empty auto clusters unless Admin explicitly created it as a custom category
    if (!customDef && catOptions.length === 0) continue;

    const defaultName =
      seed?.defaultName ||
      customDef?.name ||
      (catId === 'custom_extensions' ? 'Custom & Extensions' : catId);
    const defaultDesc =
      seed?.defaultDesc ||
      customDef?.description ||
      'Automatically discovered custom modules and extension controls';
    const defaultIcon: DynamicIconName =
      seed?.defaultIcon || customDef?.iconName || 'Layers';

    // Build dynamic subcategories inside each category
    const subMap = new Map<string, DiscoveredOptionItem[]>();
    for (const opt of catOptions) {
      const subName = opt.subcategory || 'General';
      const arr = subMap.get(subName) || [];
      arr.push(opt);
      subMap.set(subName, arr);
    }

    const subcategories = Array.from(subMap.entries())
      .map(([name, opts]) => ({
        name,
        options: opts.sort((a, b) => a.label.localeCompare(b.label)),
      }))
      .sort((a, b) => b.options.length - a.options.length || a.name.localeCompare(b.name));

    categories.push({
      id: catId,
      name: override?.name || customDef?.name || defaultName,
      description: override?.description || customDef?.description || defaultDesc,
      iconName: override?.iconName || customDef?.iconName || defaultIcon,
      isCustom: Boolean(customDef),
      options: [...catOptions].sort((a, b) => a.label.localeCompare(b.label)),
      subcategories,
    });
  }

  // Order categories: largest/core auto categories first (respecting orderIndex if present), custom categories cleanly integrated
  const orderHint = new Map<string, number>();
  DOMAIN_CLUSTER_SIGNATURES.forEach((s, idx) => orderHint.set(s.id, idx));

  categories.sort((a, b) => {
    const ovA = hubCfg.categoryOverrides?.[a.id]?.orderIndex ?? (a.isCustom ? 100 : orderHint.get(a.id) ?? 50);
    const ovB = hubCfg.categoryOverrides?.[b.id]?.orderIndex ?? (b.isCustom ? 100 : orderHint.get(b.id) ?? 50);
    if (ovA !== ovB) return ovA - ovB;
    return b.options.length - a.options.length || a.name.localeCompare(b.name);
  });

  // Compute Verification Report
  let activeCount = 0;
  let inactiveCount = 0;
  let disabledCount = 0;
  let hiddenCount = 0;
  let restrictedCount = 0;
  let brokenCount = 0;
  let totalFeatures = 0;
  const brokenItems: DiscoveredOptionItem[] = [];

  for (const item of options) {
    if (item.isFeature) totalFeatures += 1;
    switch (item.status) {
      case 'active':
        activeCount += 1;
        break;
      case 'inactive':
        inactiveCount += 1;
        break;
      case 'disabled':
        disabledCount += 1;
        break;
      case 'hidden':
        hiddenCount += 1;
        break;
      case 'restricted':
        restrictedCount += 1;
        break;
      case 'broken':
        brokenCount += 1;
        brokenItems.push(item);
        break;
    }
  }

  const organizedOptions = categories.reduce((acc, c) => acc + c.options.length, 0);

  const report: AdminDiscoveryReport = {
    scannedAtMs: Date.now(),
    totalOptions: options.length,
    totalFeatures,
    totalCategories: categories.length,
    organizedOptions,
    unorganizedOptions: Math.max(0, options.length - organizedOptions),
    activeCount,
    inactiveCount,
    disabledCount,
    hiddenCount,
    restrictedCount,
    brokenCount,
    duplicateClusters,
    brokenItems,
    unorganizedItems,
  };

  return { options, categories, report };
}

export function subscribeAdminCategoryHubConfig(
  onData: (config: AdminCategoryHubConfig) => void
): () => void {
  let active = true;

  void (async () => {
    try {
      const res = await apiFetch('/api/admin/category-hub', {
        method: 'GET',
        withAuth: true,
        timeoutMs: 8000,
      });
      const json = await parseApiJson<{ ok?: boolean; config?: AdminCategoryHubConfig }>(res);
      if (active && json?.ok && json.config) {
        onData({
          ...DEFAULT_CLIENT_CATEGORY_HUB_CONFIG,
          ...json.config,
        });
      }
    } catch {
      // Fall back to Firestore snapshot
    }
  })();

  const unsub = onSnapshot(
    doc(db, 'app_config', 'admin_category_hub'),
    (snap) => {
      if (!active) return;
      if (!snap.exists()) return;
      const d = snap.data() as Partial<AdminCategoryHubConfig>;
      onData({
        categoryOverrides: d.categoryOverrides || {},
        customCategories: Array.isArray(d.customCategories) ? d.customCategories : [],
        optionCategoryMap: d.optionCategoryMap || {},
        updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : Date.now(),
        updatedByUid: String(d.updatedByUid || ''),
      });
    },
    () => {
      // Non-fatal
    }
  );

  return () => {
    active = false;
    unsub();
  };
}

export async function saveAdminCategoryHubConfig(
  next: AdminCategoryHubConfig
): Promise<AdminCategoryHubConfig> {
  try {
    const res = await apiFetch('/api/admin/category-hub', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify(next),
      timeoutMs: 10_000,
    });
    const json = await parseApiJson<{
      ok?: boolean;
      error?: string;
      config?: AdminCategoryHubConfig;
    }>(res);
    if (res.ok && json?.ok && json.config) {
      return json.config;
    }
    if (res.status === 403) {
      throw new Error(json?.error || 'Permission denied to update Admin Categories.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
      throw err;
    }
  }

  // Fallback direct Firestore persistence when running static/offline
  const payload: AdminCategoryHubConfig = {
    categoryOverrides: next.categoryOverrides || {},
    customCategories: next.customCategories || [],
    optionCategoryMap: next.optionCategoryMap || {},
    updatedAtMs: Date.now(),
    updatedByUid: next.updatedByUid || '',
  };
  await setDoc(doc(db, 'app_config', 'admin_category_hub'), {
    ...payload,
    updatedAt: serverTimestamp(),
  });
  return payload;
}
