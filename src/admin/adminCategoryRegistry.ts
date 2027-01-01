import {
  Boxes,
  Cpu,
  Gamepad2,
  Headphones,
  MessageSquare,
  Palette,
  Radio,
  Server,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react';
import type React from 'react';
import type {
  AdminCategoryHubConfig,
  AdminSectionId,
  DiscoveredOptionItem,
  DynamicIconName,
} from '../types';

export interface AdminCategoryBoxDef {
  id: string;
  /** Full descriptive title used on the category detail page header and desktop sidebar */
  title: string;
  /** Clear Bangla category title when Bangla guide mode is selected */
  titleBn: string;
  /** Concise label guaranteed to stay clean inside compact tiles */
  shortTitle: string;
  shortTitleBn: string;
  description: string;
  descriptionBn: string;
  /** 3–4 short topic highlights so admin instantly knows what's inside */
  highlightsEn: string[];
  highlightsBn: string[];
  /** Search keywords (English + Bangla + Banglish) */
  keywords: string[];
  icon: React.ComponentType<{ className?: string }>;
  iconName: DynamicIconName;
  /** Ordered list of real AdminSectionId panels belonging to this category */
  sectionIds: AdminSectionId[];
}

/**
 * Legacy category ID aliases so existing Firestore hubConfig.optionCategoryMap
 * records seamlessly resolve to the reorganized canonical parent categories
 * without losing any customization or creating duplicate controls.
 */
export const LEGACY_CATEGORY_ID_ALIASES: Record<string, string> = {
  user_management: 'user_management',
  verified_badges: 'user_management',
  messages_chats: 'communication',
  calls_media_feed: 'communication',
  notifications_cat: 'communication',
  ai_management: 'ai_automation',
  billing_plans: 'finance_payments',
  games_streaks: 'games_arcade',
  games_entertainment: 'games_arcade',
  game_leaderboard_control: 'games_arcade',
  pet_control: 'pet_music',
  nexus_music_control: 'pet_music',
  general_features: 'app_features_modules',
  app_appearance: 'appearance_customization',
  security_passkeys: 'security_permissions',
  admin_permissions: 'security_permissions',
  nexus_app_control: 'system_deployment',
  firebase_database: 'system_deployment',
  media_storage: 'system_deployment',
  updates_downloads: 'system_deployment',
  reports_analytics: 'system_deployment',
  support_feedback: 'support_content',
};

/**
 * SMART ADMIN CATEGORY REGISTRY — 13 clear canonical parent groups
 * ordered by daily operational frequency (Users & Marketplace & System first).
 * Zero duplicate category titles or duplicate section placements.
 */
export const ADMIN_BOX_CATEGORIES: AdminCategoryBoxDef[] = [
  {
    id: 'user_management',
    title: 'Users, Badges & Reports',
    titleBn: 'ইউজার, ব্লু টিক ও রিপোর্ট',
    shortTitle: 'Users',
    shortTitleBn: 'ইউজার',
    description: 'Search accounts, block/suspend users, Blue Verified badges & user moderation reports.',
    descriptionBn: 'ইউজার খোঁজা, ব্লক/সাসপেন্ড, ব্লু টিক ব্যাজ ও রিপোর্ট যাচাই',
    highlightsEn: ['Users', 'Blue Tick', 'Block/Ban', 'Reports'],
    highlightsBn: ['ইউজার', 'ব্লু টিক', 'ব্লক', 'রিপোর্ট'],
    keywords: ['user', 'users', 'block', 'ban', 'suspend', 'badge', 'verified', 'blue tick', 'report', 'ইউজার', 'ব্লক', 'ব্লু টিক', 'রিপোর্ট', 'ভেরিফাই'],
    icon: Users,
    iconName: 'Star',
    sectionIds: ['users', 'verification_badges', 'reports'],
  },
  {
    id: 'marketplace_pro',
    title: 'Marketplace & Sellers',
    titleBn: 'মার্কেটপ্লেস ও সেলার',
    shortTitle: 'Marketplace',
    shortTitleBn: 'মার্কেটপ্লেস',
    description: 'Seller approvals, products, orders, Daraz-style returns, vouchers, COD & commissions.',
    descriptionBn: 'সেলার রিকোয়েস্ট, প্রোডাক্ট, অর্ডার, রিটার্ন, ভাউচার ও কমিশন',
    highlightsEn: ['Seller Requests', 'Products', 'Orders', 'Vouchers'],
    highlightsBn: ['সেলার', 'প্রোডাক্ট', 'অর্ডার', 'ভাউচার'],
    keywords: ['marketplace', 'seller', 'vendor', 'shop', 'store', 'product', 'order', 'return', 'voucher', 'coupon', 'cod', 'dokan', 'সেলার', 'দোকান', 'মার্কেটপ্লেস', 'প্রোডাক্ট', 'অর্ডার', 'ভাউচার', 'রিটার্ন'],
    icon: ShoppingBag,
    iconName: 'Gift',
    sectionIds: ['marketplace_admin'],
  },
  {
    id: 'system_deployment',
    title: 'System, Maintenance & Updates',
    titleBn: 'সিস্টেম, মেইনটেন্যান্স ও আপডেট',
    shortTitle: 'System & Ops',
    shortTitleBn: 'সিস্টেম',
    description: 'Maintenance mode & timer, APK/PWA updates, Firebase control, backups, storage & Doctor.',
    descriptionBn: 'মেইনটেন্যান্স মোড ও টাইমার, APK আপডেট, Firebase, ব্যাকআপ ও ডক্টর',
    highlightsEn: ['Maintenance', 'Timer', 'APK Update', 'Backup'],
    highlightsBn: ['মেইনটেন্যান্স', 'টাইমার', 'আপডেট', 'ব্যাকআপ'],
    keywords: ['maintenance', 'timer', 'countdown', 'bondho', 'restart', 'update', 'apk', 'pwa', 'firebase', 'storage', 'backup', 'analytics', 'logs', 'doctor', 'quota', 'api', 'মেইনটেন্যান্স', 'টাইমার', 'আপডেট', 'ব্যাকআপ', 'ফায়ারবেস'],
    icon: Server,
    iconName: 'Globe',
    sectionIds: [
      'maintenance',
      'app_updates',
      'quota_guard_control',
      'firebase_control_center',
      'firebase_status',
      'dual_backend',
      'multi_backend',
      'storage_admin',
      'api_management',
      'app_info',
      'backups',
      'nexus_ai_doctor',
      'analytics',
      'activity_logs',
    ],
  },
  {
    id: 'finance_payments',
    title: 'Payments & NEXUS Bank',
    titleBn: 'পেমেন্ট, বিকাশ/নগদ ও ব্যাংক',
    shortTitle: 'Finance',
    shortTitleBn: 'পেমেন্ট',
    description: 'bKash/Nagad plan approvals, subscriptions, virtual bank cards, deposits & XP wallet.',
    descriptionBn: 'বিকাশ/নগদ পেমেন্ট অ্যাপ্রুভাল, প্ল্যান, ব্যাংক কার্ড ও ডিপোজিট',
    highlightsEn: ['bKash/Nagad', 'Plans', 'Bank Cards', 'Deposits'],
    highlightsBn: ['বিকাশ/নগদ', 'প্ল্যান', 'ব্যাংক কার্ড', 'ডিপোজিট'],
    keywords: ['payment', 'pay', 'bkash', 'nagad', 'rocket', 'bank', 'card', 'deposit', 'plan', 'subscription', 'taka', 'xp', 'পেমেন্ট', 'বিকাশ', 'নগদ', 'ব্যাংক', 'টাকা'],
    icon: Wallet,
    iconName: 'Gift',
    sectionIds: ['plan_payments', 'nexus_bank_admin'],
  },
  {
    id: 'security_permissions',
    title: 'Security, Roles & Wellbeing',
    titleBn: 'সিকিউরিটি, অ্যাডমিন রোল ও সময়সীমা',
    shortTitle: 'Security',
    shortTitleBn: 'সিকিউরিটি',
    description: 'Admin roles & invites, app transfer, login passkeys, privacy, Screen Time & Sleep Mode.',
    descriptionBn: 'অ্যাডমিন রোল, পারমিশন, লগইন নিরাপত্তা, স্ক্রিন টাইম ও স্লিপ মোড',
    highlightsEn: ['Admin Roles', 'Login Auth', 'Screen Time', 'Sleep Mode'],
    highlightsBn: ['অ্যাডমিন রোল', 'লগইন নিরাপত্তা', 'স্ক্রিন টাইম', 'স্লিপ মোড'],
    keywords: ['security', 'admin', 'role', 'permission', 'rbac', 'transfer', 'owner', 'auth', 'login', 'passkey', 'privacy', 'legal', 'screen time', 'sleep', 'bedtime', 'সিকিউরিটি', 'রোল', 'পারমিশন', 'লগইন', 'স্ক্রিন টাইম', 'স্লিপ'],
    icon: ShieldCheck,
    iconName: 'Shield',
    sectionIds: [
      'admin_hierarchy',
      'admin_management',
      'roles_permissions',
      'admin_visibility',
      'app_transfer',
      'security_center',
      'auth_settings',
      'privacy_admin',
      'legal_security_center',
      'screen_time_admin',
      'sleep_mode_admin',
    ],
  },
  {
    id: 'communication',
    title: 'Chats, Alerts & Email',
    titleBn: 'চ্যাট, নোটিফিকেশন ও ইমেইল',
    shortTitle: 'Chats & Alerts',
    shortTitleBn: 'চ্যাট ও অ্যালার্ট',
    description: 'Chats, groups, calls, push broadcasts, Welcome Notice popup, Gmail/email branding & feeds.',
    descriptionBn: 'চ্যাট, গ্রুপ, কল, পুশ নোটিফিকেশন, ওয়েলকাম পপআপ ও ইমেইল সেটিংস',
    highlightsEn: ['Push Alerts', 'Welcome Popup', 'Email/Gmail', 'Chats & Calls'],
    highlightsBn: ['নোটিফিকেশন', 'ওয়েলকাম মেসেজ', 'ইমেইল', 'চ্যাট ও কল'],
    keywords: ['chat', 'group', 'community', 'voice', 'video', 'call', 'story', 'stories', 'discover', 'notification', 'push', 'alert', 'welcome', 'popup', 'email', 'gmail', 'চ্যাট', 'গ্রুপ', 'কল', 'নোটিফিকেশন', 'ইমেইল', 'জিমেইল'],
    icon: MessageSquare,
    iconName: 'MessageCircle',
    sectionIds: [
      'notifications_admin',
      'welcome_notice',
      'email_branding',
      'chats',
      'groups',
      'communities',
      'free_chat_admin',
      'unlimited_chat',
      'voice_calls',
      'video_calls',
      'stories',
      'videos',
      'discover_admin',
    ],
  },
  {
    id: 'ai_automation',
    title: 'AI Studio & Safety Shield',
    titleBn: 'AI স্টুডিও ও সেফটি শিল্ড',
    shortTitle: 'AI Studio',
    shortTitleBn: 'AI স্টুডিও',
    description: 'NEXUS AI Admin, AI 360 hub, auto-harassment shield, Meta AI friend, auto-reply & AI keys.',
    descriptionBn: 'AI অ্যাডমিন, AI 360 কন্ট্রোল, সেফটি শিল্ড, অটো-রিপ্লাই ও API কী',
    highlightsEn: ['AI Admin', 'Safety Shield', 'Auto-Reply', 'API Keys'],
    highlightsBn: ['AI অ্যাডমিন', 'সেফটি শিল্ড', 'অটো-রিপ্লাই', 'API কী'],
    keywords: ['ai', 'nexus ai', 'ai360', 'meta ai', 'companion', 'auto reply', 'bot', 'safety', 'harassment', 'gemini', 'openai', 'api key', 'এআই', 'বট', 'অটো রিপ্লাই'],
    icon: Cpu,
    iconName: 'Sparkles',
    sectionIds: [
      'nexus_ai_admin',
      'ai360_control',
      'ai360_safety',
      'admin_ai_auto_reply',
      'meta_ai_admin',
      'ai_friendship',
      'ai_api',
    ],
  },
  {
    id: 'appearance_customization',
    title: 'Themes, Logo & Animations',
    titleBn: 'থিম, লোগো ও অ্যানিমেশন',
    shortTitle: 'Appearance',
    shortTitleBn: 'ডিজাইন ও থিম',
    description: 'App branding & logo, chat themes, splash screen, seasonal snowfall, sound & Motion Studio.',
    descriptionBn: 'অ্যাপ নাম ও লোগো, থিম, স্প্ল্যাশ স্ক্রিন, সাউন্ড ও অ্যানিমেশন',
    highlightsEn: ['Branding/Logo', 'Themes', 'Splash', 'Animations'],
    highlightsBn: ['নাম/লোগো', 'থিম', 'স্প্ল্যাশ', 'অ্যানিমেশন'],
    keywords: ['theme', 'branding', 'logo', 'splash', 'animation', 'motion', 'seasonal', 'snow', 'sound', 'audio', 'wallpaper', 'ui', 'থিম', 'লোগো', 'স্প্ল্যাশ', 'অ্যানিমেশন', 'সাউন্ড'],
    icon: Palette,
    iconName: 'Sparkles',
    sectionIds: [
      'branding_identity',
      'customization',
      'chat_themes_admin',
      'splash_controls',
      'experience_center',
      'background_animations',
      'chat_list_animations',
      'seasonal_animation',
      'motion_studio',
      'dynamic_ui',
      'audio_controls',
    ],
  },
  {
    id: 'app_features_modules',
    title: 'App Features & Modules',
    titleBn: 'অ্যাপ ফিচার সুইচ ও মডিউল',
    shortTitle: 'Modules',
    shortTitleBn: 'ফিচার সুইচ',
    description: '65 built-in feature ON/OFF flags, Expansion Studio tools, Next-Gen tools & QR Connect.',
    descriptionBn: '৬৫টি অ্যাপ ফিচার চালু/বন্ধ সুইচ, এক্সপানশন স্টুডিও ও QR কোড',
    highlightsEn: ['65 Features', 'Expansion Studio', 'Next-Gen', 'QR Connect'],
    highlightsBn: ['৬৫ ফিচার', 'এক্সপানশন', 'নেক্সট-জেন', 'QR কোড'],
    keywords: ['feature', 'features', 'flag', 'toggle', 'switch', 'expansion', 'nextgen', 'qr', 'qr code', 'ফিচার', 'সুইচ', 'চালু', 'বন্ধ'],
    icon: Boxes,
    iconName: 'Layers',
    sectionIds: ['features', 'expansion_admin', 'nextgen_admin', 'qr_admin'],
  },
  {
    id: 'games_arcade',
    title: 'Games, Streaks & Ranks',
    titleBn: 'গেমস, স্ট্রিক ও লিডারবোর্ড',
    shortTitle: 'Games',
    shortTitleBn: 'গেমস',
    description: 'All 22+ games, tournaments, mini-games, seasonal leaderboards, XP rewards & daily streaks.',
    descriptionBn: 'সব ২২+ গেম, টুর্নামেন্ট, লিডারবোর্ড সিজন ও চ্যাট স্ট্রিক 🔥',
    highlightsEn: ['22 Games', 'Leaderboard', 'Streaks', 'Rewards'],
    highlightsBn: ['২২ গেম', 'লিডারবোর্ড', 'স্ট্রিক', 'রিওয়ার্ড'],
    keywords: ['game', 'games', 'arcade', 'tournament', 'leaderboard', 'streak', 'xp', 'rank', 'খেলা', 'গেম', 'স্ট্রিক', 'লিডারবোর্ড'],
    icon: Gamepad2,
    iconName: 'Flame',
    sectionIds: [
      'games_admin',
      'leaderboard_control',
      'streak_admin',
    ],
  },
  {
    id: 'pet_music',
    title: 'Virtual Pets & Music Pro',
    titleBn: 'ভার্চুয়াল পেট ও মিউজিক',
    shortTitle: 'Pet & Music',
    shortTitleBn: 'পেট ও মিউজিক',
    description: '16 live chat pets, Pet XP & anti-spam rules, songs library, artist approvals & Music Pro.',
    descriptionBn: '১৬টি লাইভ চ্যাট পেট, পেট XP নিয়ম এবং মিউজিক ও গান স্টুডিও',
    highlightsEn: ['Live Pets', 'Pet XP', 'Music Library', 'Artists'],
    highlightsBn: ['লাইভ পেট', 'পেট XP', 'মিউজিক', 'গান'],
    keywords: ['pet', 'cat', 'paw', 'xp', 'music', 'song', 'audio', 'artist', 'gaan', 'পেট', 'বিড়াল', 'মিউজিক', 'গান'],
    icon: Palette,
    iconName: 'Heart',
    sectionIds: ['pet_admin', 'music_admin'],
  },
  {
    id: 'support_content',
    title: 'Support, FAQ & Feedback',
    titleBn: 'সাপোর্ট, FAQ ও ফিডব্যাক',
    shortTitle: 'Support',
    shortTitleBn: 'সাপোর্ট',
    description: 'User support inbox & tickets, FAQ knowledge base articles & user bug/feature feedback.',
    descriptionBn: 'ইউজারের সাপোর্ট টিকিট, হেল্প FAQ গাইড ও বাগ ফিডব্যাক',
    highlightsEn: ['Support Inbox', 'Knowledge FAQ', 'Feedback'],
    highlightsBn: ['সাপোর্ট টিকিট', 'FAQ গাইড', 'ফিডব্যাক'],
    keywords: ['support', 'help', 'ticket', 'faq', 'knowledge', 'feedback', 'bug', 'সাপোর্ট', 'হেল্প', 'টিকিট', 'ফিডব্যাক'],
    icon: Headphones,
    iconName: 'Headphones',
    sectionIds: ['support_inbox', 'knowledge_base', 'feedback_center'],
  },
  {
    id: 'nexus_namedrop_pro',
    title: 'NEXUS NameDrop Pro',
    titleBn: 'নেমড্রপ প্রো (NFC/QR)',
    shortTitle: 'NameDrop Pro',
    shortTitleBn: 'নেমড্রপ প্রো',
    description: 'Phone-to-phone NFC/BLE/QR contact sharing, mutual consent, TTL & abuse logs.',
    descriptionBn: 'ফোন থেকে ফোনে NFC/QR কন্টাক্ট শেয়ারিং ও নিরাপত্তা নিয়ন্ত্রণ',
    highlightsEn: ['NFC/BLE Share', 'Consent', 'Abuse Logs'],
    highlightsBn: ['NFC/QR শেয়ার', 'কনসেন্ট', 'লগ'],
    keywords: ['namedrop', 'nfc', 'ble', 'proximity', 'share', 'নেমড্রপ'],
    icon: Radio,
    iconName: 'Zap',
    sectionIds: ['namedrop_admin'],
  },
];

const SECTION_TO_CATEGORY_ID = new Map<AdminSectionId, string>();
for (const cat of ADMIN_BOX_CATEGORIES) {
  for (const sid of cat.sectionIds) {
    SECTION_TO_CATEGORY_ID.set(sid, cat.id);
  }
}

export const FALLBACK_CATEGORY_ID = 'app_features_modules';

export function normalizeLegacyCategoryId(catId: string): string {
  return LEGACY_CATEGORY_ID_ALIASES[catId] || catId;
}

/**
 * Deterministic lookup from any AdminSectionId to its owning canonical category.
 */
export function getCategoryIdForSection(sectionId: AdminSectionId): string {
  if (sectionId === 'overview') return '';
  return SECTION_TO_CATEGORY_ID.get(sectionId) || FALLBACK_CATEGORY_ID;
}

export function getCategoryDefById(categoryId: string): AdminCategoryBoxDef | undefined {
  const canonical = normalizeLegacyCategoryId(categoryId);
  return ADMIN_BOX_CATEGORIES.find((c) => c.id === canonical);
}

/**
 * Resolves the owning canonical category ID for any discovered live option/setting.
 */
export function resolveCategoryIdForLiveOption(
  option: DiscoveredOptionItem,
  hubConfig: AdminCategoryHubConfig,
  validCategoryIds: Set<string>
): string {
  const mappedRaw = hubConfig.optionCategoryMap?.[option.id];
  if (mappedRaw) {
    const normalized = normalizeLegacyCategoryId(mappedRaw);
    if (validCategoryIds.has(normalized)) {
      return normalized;
    }
    if (validCategoryIds.has(mappedRaw)) {
      return mappedRaw;
    }
  }

  if (option.id === 'system:allowNewRegistrations') return 'user_management';
  if (option.id === 'system:requireEmailVerification') return 'security_permissions';
  if (option.id === 'system:adminSessionTimeoutMin') return 'security_permissions';
  if (option.id === 'system:maxUploadSizeMb') return 'system_deployment';
  if (option.id === 'system:messageRetentionDays') return 'communication';
  if (option.id === 'system:turnServers') return 'communication';
  if (option.id === 'system:publicBackendUrl') return 'system_deployment';
  if (option.id === 'system:bgMusicAutoPlay' || option.id === 'system:welcomeVoiceEnabled') {
    return 'appearance_customization';
  }
  if (option.id === 'system:maintenanceMode') return 'system_deployment';
  if (option.id === 'branding:termsUrl' || option.id === 'branding:privacyUrl') {
    return 'security_permissions';
  }
  if (option.id === 'branding:emailSenderName') return 'communication';
  if (option.id.startsWith('ai360:')) return 'ai_automation';
  if (
    option.id.startsWith('game:') ||
    option.id.startsWith('gamesHub:') ||
    option.id.startsWith('expansion_minigame:') ||
    option.id.startsWith('streak:')
  ) {
    return 'games_arcade';
  }
  if (option.id.startsWith('expansion:')) {
    return 'app_features_modules';
  }
  if (
    option.id.startsWith('dynamicui:') ||
    option.id.startsWith('dynamic_item:') ||
    option.id.startsWith('custom_page:') ||
    option.id.startsWith('experience:') ||
    option.id.startsWith('animations:') ||
    option.id.startsWith('seasonal:')
  ) {
    return 'appearance_customization';
  }
  if (
    option.id.startsWith('freechat:') ||
    option.id.startsWith('welcomeNotice:') ||
    option.id.startsWith('notifications:')
  ) {
    return 'communication';
  }
  if (option.id.startsWith('billing:')) return 'finance_payments';
  if (
    option.id.startsWith('screen_time:') ||
    option.id.startsWith('sleep_mode:') ||
    option.id === 'user_setting:wellbeing'
  ) {
    return 'security_permissions';
  }
  if (
    option.id.startsWith('feature:friendship.virtualPet') ||
    option.id.startsWith('pet:') ||
    option.id.startsWith('pet_xp:')
  ) {
    return 'pet_music';
  }

  if (option.targetAdminSection && option.targetAdminSection !== 'overview') {
    return getCategoryIdForSection(option.targetAdminSection);
  }
  return FALLBACK_CATEGORY_ID;
}
