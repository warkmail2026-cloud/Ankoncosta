import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import { apiFetch, parseApiJson } from './apiClient';
import { detectClientPlatformLabel } from './apkInstallService';

// ============================================================
// TYPES
// ============================================================

export type SupportTicketStatus =
  | 'open'
  | 'pending'
  | 'in_progress'
  | 'waiting_for_user'
  | 'resolved'
  | 'closed';

export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export const SUPPORT_TICKET_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  open: 'Open',
  pending: 'Pending',
  in_progress: 'In Progress',
  waiting_for_user: 'Waiting for User',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const SUPPORT_FAQ_CATEGORIES = [
  { id: 'getting_started', label: 'Getting Started' },
  { id: 'account_login', label: 'Account & Login' },
  { id: 'chat_messaging', label: 'Chat & Messaging' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'updates_apk', label: 'App Updates & APK' },
  { id: 'privacy_security', label: 'Privacy & Security' },
  { id: 'subscriptions_payments', label: 'Subscriptions & Payments' },
  { id: 'pet_system', label: 'Pet System' },
  { id: 'games_xp', label: 'Games & XP' },
  { id: 'media_storage', label: 'Media & Storage' },
  { id: 'troubleshooting', label: 'Troubleshooting' },
  { id: 'policies_safety', label: 'Policies & Safety' },
] as const;

export type SupportFaqCategoryId = (typeof SUPPORT_FAQ_CATEGORIES)[number]['id'];

export interface SupportFaqItem {
  id: string;
  category: SupportFaqCategoryId;
  question: string;
  answer: string;
  keywords: string[];
  published: boolean;
  order: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export type SocialPlatformKey =
  | 'facebook'
  | 'whatsapp'
  | 'telegram'
  | 'instagram'
  | 'messenger'
  | 'youtube'
  | 'email'
  | 'phone'
  | 'website'
  | 'whatsapp_channel'
  | 'whatsapp_community'
  | 'facebook_page'
  | 'facebook_group'
  | 'twitter'
  | 'discord';

export type SupportCategoryDestination =
  | 'ai'
  | 'human'
  | 'my_tickets'
  | 'create_ticket'
  | 'bug_report'
  | 'help_center'
  | 'faq'
  | 'service_status'
  | 'feedback'
  | 'category_detail';

export interface SupportCategoryConfig {
  id: string;
  title: string;
  description: string;
  iconKey: string;
  accentColor: string;
  enabled: boolean;
  order: number;
  isCustom?: boolean;
  destination: SupportCategoryDestination;
  faqCategory?: SupportFaqCategoryId;
  ticketCategory?: string;
  subcategories: string[];
  actionLabel?: string;
  externalAction?: 'update_center' | 'ai_chat';
}

export interface SocialLinkConfig {
  id: SocialPlatformKey;
  title: string;
  description: string;
  url: string;
  deepLinkUrl?: string;
  enabled: boolean;
  brandColor: string;
}

export interface SupportCenterConfig {
  supportEnabled: boolean;
  aiSupportEnabled: boolean;
  humanSupportEnabled: boolean;
  humanOnlineStatus: 'auto' | 'online' | 'offline';
  supportHoursText: string;
  expectedReplyTimeText: string;
  supportEmail: string;
  supportPhone: string;
  supportWebsite: string;
  staffRoster: string[];
  categories: SupportCategoryConfig[];
  socialLinks: SocialLinkConfig[];
  updatedAtMs: number;
}

export const DEFAULT_SUPPORT_CATEGORIES: SupportCategoryConfig[] = [
  {
    id: 'cat_ai_support',
    title: 'NEXUS AI Support',
    description: 'Instant automated help in English, বাংলা & Banglish',
    iconKey: 'bot',
    accentColor: '#25D366',
    enabled: true,
    order: 1,
    destination: 'ai',
    subcategories: ['Quick Troubleshooting', 'Feature Guide', 'Escalate to Human'],
    externalAction: 'ai_chat',
  },
  {
    id: 'cat_human_support',
    title: 'Human Live Support',
    description: 'Reach our real support team during service hours',
    iconKey: 'headset',
    accentColor: '#38BDF8',
    enabled: true,
    order: 2,
    destination: 'human',
    subcategories: ['Live Queue Status', 'Support Hours', 'Priority Assistance'],
  },
  {
    id: 'cat_my_tickets',
    title: 'My Tickets',
    description: 'Track submitted tickets, replies & resolution ratings',
    iconKey: 'ticket',
    accentColor: '#818CF8',
    enabled: true,
    order: 3,
    destination: 'my_tickets',
    subcategories: ['Open Tickets', 'Pending Replies', 'Resolved History'],
  },
  {
    id: 'cat_chat_support',
    title: 'Chat Support',
    description: 'Start a structured support request for any issue',
    iconKey: 'message',
    accentColor: '#34D399',
    enabled: true,
    order: 4,
    destination: 'create_ticket',
    ticketCategory: 'chat_messaging',
    subcategories: ['General Inquiry', 'Direct Support Thread', 'Urgent Issue'],
  },
  {
    id: 'cat_bug_report',
    title: 'Bug Report',
    description: 'Report crashes or glitches with safe diagnostics',
    iconKey: 'bug',
    accentColor: '#FB7185',
    enabled: true,
    order: 5,
    destination: 'bug_report',
    ticketCategory: 'bug_report',
    subcategories: ['App Crash', 'UI Glitch', 'Download Failure', 'Performance'],
  },
  {
    id: 'cat_help_center',
    title: 'Help Center',
    description: 'Step-by-step guides & APK/PWA documentation',
    iconKey: 'book',
    accentColor: '#F59E0B',
    enabled: true,
    order: 6,
    destination: 'help_center',
    subcategories: ['Getting Started', 'APK & PWA Guides', 'Feature Manuals'],
  },
  {
    id: 'cat_faq',
    title: 'FAQ',
    description: 'Search verified answers across all 12 topics',
    iconKey: 'help_circle',
    accentColor: '#22D3EE',
    enabled: true,
    order: 7,
    destination: 'faq',
    subcategories: ['Top Questions', 'Search by Topic', 'Troubleshooting'],
  },
  {
    id: 'cat_account_login',
    title: 'Account & Login',
    description: 'Profile setup, sign-in recovery & verification',
    iconKey: 'user',
    accentColor: '#60A5FA',
    enabled: true,
    order: 8,
    destination: 'category_detail',
    faqCategory: 'account_login',
    ticketCategory: 'account_login',
    subcategories: ['Login Recovery', 'Profile & Username', 'Passkeys & 2FA', 'Account Deletion'],
  },
  {
    id: 'cat_chat_messages',
    title: 'Chat & Messages',
    description: 'Direct chats, groups, voice notes & reactions',
    iconKey: 'chat',
    accentColor: '#25D366',
    enabled: true,
    order: 9,
    destination: 'category_detail',
    faqCategory: 'chat_messaging',
    ticketCategory: 'chat_messaging',
    subcategories: ['Sending & Editing', 'Voice Notes', 'Media Sharing', 'Message Sync'],
  },
  {
    id: 'cat_security_privacy',
    title: 'Security & Privacy',
    description: 'Last seen controls, blocking & safe messaging',
    iconKey: 'shield',
    accentColor: '#10B981',
    enabled: true,
    order: 10,
    destination: 'category_detail',
    faqCategory: 'privacy_security',
    ticketCategory: 'privacy_security',
    subcategories: ['Privacy Controls', '2FA & Passkeys', 'Report Abuse', 'Active Sessions'],
  },
  {
    id: 'cat_payment_subscription',
    title: 'Payment & Subscription',
    description: 'Active plans, VIP badges, billing & renewals',
    iconKey: 'credit_card',
    accentColor: '#A78BFA',
    enabled: true,
    order: 11,
    destination: 'category_detail',
    faqCategory: 'subscriptions_payments',
    ticketCategory: 'subscriptions_payments',
    subcategories: ['Plan Expiry', 'Badge Activation', 'Payment Verification', 'Renewal Help'],
  },
  {
    id: 'cat_nexus_bank_card',
    title: 'NEXUS Bank Card',
    description: '16-digit virtual card ID, status & replacement',
    iconKey: 'bank_card',
    accentColor: '#EAB308',
    enabled: true,
    order: 12,
    destination: 'category_detail',
    faqCategory: 'subscriptions_payments',
    ticketCategory: 'nexus_bank_card',
    subcategories: ['Card Activation', 'Show / Hide Number', 'Lock & Unlock', 'Card Replacement'],
  },
  {
    id: 'cat_xp_rewards',
    title: 'XP & Rewards',
    description: 'XP balance, streaks, levels & reward claims',
    iconKey: 'trophy',
    accentColor: '#F59E0B',
    enabled: true,
    order: 13,
    destination: 'category_detail',
    faqCategory: 'games_xp',
    ticketCategory: 'games_xp',
    subcategories: ['Earning XP', 'Streak Bonuses', 'Reward Redemption', 'Balance Sync'],
  },
  {
    id: 'cat_pet_system',
    title: 'Pet System',
    description: 'Pet Store adoption, care missions & evolution',
    iconKey: 'paw',
    accentColor: '#F472B6',
    enabled: true,
    order: 14,
    destination: 'category_detail',
    faqCategory: 'pet_system',
    ticketCategory: 'pet_system',
    subcategories: ['Adopting Pets', 'Care & Feeding', 'Evolution & Stages', 'Pet Inventory'],
  },
  {
    id: 'cat_games_leaderboard',
    title: 'Games & Leaderboard',
    description: 'Rankings, match history, points & tournaments',
    iconKey: 'gamepad',
    accentColor: '#38BDF8',
    enabled: true,
    order: 15,
    destination: 'category_detail',
    faqCategory: 'games_xp',
    ticketCategory: 'games_xp',
    subcategories: ['Global Rankings', 'Per-Game Stats', 'Match Scoring', 'Fair Play Reports'],
  },
  {
    id: 'cat_notifications',
    title: 'Notifications',
    description: 'Push alerts, sounds, badges & quiet hours',
    iconKey: 'bell',
    accentColor: '#FBBF24',
    enabled: true,
    order: 16,
    destination: 'category_detail',
    faqCategory: 'notifications',
    ticketCategory: 'notifications',
    subcategories: ['Push Permissions', 'Android Battery Rules', 'Sound & Alerts', 'Missed Notices'],
  },
  {
    id: 'cat_app_update',
    title: 'App Update & Download',
    description: 'Latest APK releases, PWA refresh & version info',
    iconKey: 'download',
    accentColor: '#25D366',
    enabled: true,
    order: 17,
    destination: 'category_detail',
    faqCategory: 'updates_apk',
    ticketCategory: 'updates_apk',
    subcategories: ['Android APK Install', 'PWA Update', 'Release Notes', 'Install Troubleshooting'],
    externalAction: 'update_center',
  },
  {
    id: 'cat_service_status',
    title: 'Service Status',
    description: 'Live backend, database & core service probes',
    iconKey: 'activity',
    accentColor: '#4ADE80',
    enabled: true,
    order: 18,
    destination: 'service_status',
    subcategories: ['API Runtime', 'Firebase Auth', 'Firestore DB', 'Latency Probes'],
  },
  {
    id: 'cat_feedback_ratings',
    title: 'Feedback & Ratings',
    description: 'Rate your experience & suggest new features',
    iconKey: 'star',
    accentColor: '#FACC15',
    enabled: true,
    order: 19,
    destination: 'feedback',
    subcategories: ['1–5 Star Rating', 'Feature Requests', 'Experience Review'],
  },
  {
    id: 'cat_contact_support',
    title: 'Contact Support',
    description: 'Direct email, phone, official channels & hours',
    iconKey: 'contact',
    accentColor: '#2DD4BF',
    enabled: true,
    order: 20,
    destination: 'human',
    subcategories: ['Email Support', 'Phone Line', 'Official Socials', 'Escalations'],
  },
];

export const DEFAULT_SOCIAL_LINKS: SocialLinkConfig[] = [
  {
    id: 'facebook',
    title: 'Facebook',
    description: 'Official page, announcements & community updates',
    url: '',
    enabled: true,
    brandColor: '#1877F2',
  },
  {
    id: 'whatsapp',
    title: 'WhatsApp',
    description: 'Official WhatsApp channel & instant alerts',
    url: '',
    enabled: true,
    brandColor: '#25D366',
  },
  {
    id: 'telegram',
    title: 'Telegram',
    description: 'Official APK releases, updates & support group',
    url: '',
    enabled: true,
    brandColor: '#26A5E4',
  },
  {
    id: 'instagram',
    title: 'Instagram',
    description: 'Reels, feature spotlights & visual guides',
    url: '',
    enabled: true,
    brandColor: '#E1306C',
  },
  {
    id: 'messenger',
    title: 'Facebook Messenger',
    description: 'Direct support chat via Messenger',
    url: '',
    enabled: true,
    brandColor: '#0099FF',
  },
  {
    id: 'youtube',
    title: 'YouTube',
    description: 'Tutorials, changelogs & walkthrough videos',
    url: '',
    enabled: true,
    brandColor: '#FF0000',
  },
  {
    id: 'email',
    title: 'Email',
    description: 'Official email assistance for account & billing',
    url: 'mailto:support@chatwithfriend.app',
    enabled: true,
    brandColor: '#0EA5E9',
  },
  {
    id: 'phone',
    title: 'Phone Call',
    description: 'Direct phone support during service hours',
    url: '',
    enabled: true,
    brandColor: '#10B981',
  },
  {
    id: 'website',
    title: 'Official Website',
    description: 'Latest downloads, policies & product portal',
    url: '',
    enabled: true,
    brandColor: '#6366F1',
  },
];

export const DEFAULT_SUPPORT_CENTER_CONFIG: SupportCenterConfig = {
  supportEnabled: true,
  aiSupportEnabled: true,
  humanSupportEnabled: true,
  humanOnlineStatus: 'auto',
  supportHoursText: '9:00 AM – 11:00 PM (BST / GMT+6)',
  expectedReplyTimeText: 'Usually replies within a few hours',
  supportEmail: 'support@chatwithfriend.app',
  supportPhone: '',
  supportWebsite: '',
  staffRoster: [],
  categories: DEFAULT_SUPPORT_CATEGORIES,
  socialLinks: DEFAULT_SOCIAL_LINKS,
  updatedAtMs: 0,
};

export interface SupportTicketItem {
  id: string;
  uid: string;
  userName: string;
  userEmail: string;
  category: string;
  subject: string;
  description: string;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  assignedAdminName: string;
  diagnostics?: Record<string, string | number | boolean>;
  attachmentUrl?: string;
  attachmentType?: string;
  isBugReport?: boolean;
  stepsToReproduce?: string;
  expectedResult?: string;
  actualResult?: string;
  lastReplyText?: string;
  lastReplyRole?: 'user' | 'admin';
  rating?: number;
  ratingComment?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SupportTicketReply {
  id: string;
  senderRole: 'user' | 'admin';
  senderUid: string;
  senderName: string;
  text: string;
  createdAtMs: number;
}

export interface ServiceHealthItem {
  id: string;
  name: string;
  category: string;
  status: 'operational' | 'degraded' | 'unconfigured' | 'down' | 'unknown';
  latencyMs: number | null;
  detail: string;
  checkedAtMs: number;
}

export interface ServiceStatusResponse {
  ok: boolean;
  checkedAtMs: number;
  overallStatus: 'operational' | 'degraded' | 'unconfigured' | 'down' | 'unknown';
  services: ServiceHealthItem[];
}

export interface SupportAdminAnalyticsResponse {
  ok: boolean;
  socialClicks: Record<string, number>;
  totalSocialClicks: number;
  diagnosticsSubmittedCount: number;
  aiRuntimeTotals: {
    usageCount: number;
    successCount: number;
    errorCount: number;
  };
  aiSupportEnabled: boolean;
  overallServiceStatus: string;
  servicesCheckedAtMs: number;
  services: ServiceHealthItem[];
}

// ============================================================
// DEFAULT BUILT-IN FAQs (12 CATEGORIES)
// ============================================================

export const DEFAULT_SUPPORT_FAQS: Omit<SupportFaqItem, 'createdAtMs' | 'updatedAtMs'>[] = [
  {
    id: 'faq_start_1',
    category: 'getting_started',
    question: 'How do I set up my profile and start chatting?',
    answer:
      'Open Settings → Account to set your display name, username, avatar, and mood emoji. Then search any friend by username or scan their Nexus Connect QR code to start messaging.',
    keywords: ['start', 'profile', 'username', 'qr'],
    published: true,
    order: 1,
  },
  {
    id: 'faq_acc_1',
    category: 'account_login',
    question: 'How do I secure my login with passkeys or 2FA?',
    answer:
      'Go to Settings → Security Center to register a biometric Passkey (fingerprint/Face ID) or enable Authenticator App TOTP 2-step verification along with backup codes.',
    keywords: ['login', 'passkey', '2fa', 'password', 'security'],
    published: true,
    order: 2,
  },
  {
    id: 'faq_chat_1',
    category: 'chat_messaging',
    question: 'Can I edit, reply, react, or send voice messages?',
    answer:
      'Yes. Long-press (or hover on desktop) any message to react, reply, forward, edit, or delete. Hold the microphone icon in the composer to record and send voice messages.',
    keywords: ['chat', 'message', 'voice', 'edit', 'reaction'],
    published: true,
    order: 3,
  },
  {
    id: 'faq_notif_1',
    category: 'notifications',
    question: 'Why am I not receiving push notifications?',
    answer:
      'Check Settings → Notifications and confirm browser or OS notification permission is Allowed. On Android/iOS, disable battery optimization for the installed PWA or APK.',
    keywords: ['notification', 'push', 'alert', 'sound'],
    published: true,
    order: 4,
  },
  {
    id: 'faq_upd_1',
    category: 'updates_apk',
    question: 'How do I update the app using APK or PWA?',
    answer:
      'Open Settings → Update Center. On web/PWA, tap Refresh / Update to reload the latest bundle safely without clearing your account. On Android APK, download the signed release or use the Official Telegram Channel button, then confirm installation inside the Android Package Installer.',
    keywords: ['update', 'apk', 'pwa', 'telegram', 'install', 'version'],
    published: true,
    order: 5,
  },
  {
    id: 'faq_upd_2',
    category: 'updates_apk',
    question: 'Why does the browser ask me to confirm APK installation?',
    answer:
      'Android security never allows a website or PWA to silently install or replace an APK. After downloading the verified file, tap it and confirm via the Android Package Installer.',
    keywords: ['apk', 'silent', 'install', 'android', 'confirm', 'installer'],
    published: true,
    order: 6,
  },
  {
    id: 'faq_priv_1',
    category: 'privacy_security',
    question: 'Who can see my last seen, online status, and mood?',
    answer:
      'You control visibility for Last Seen, Profile Photo, About, and Read Receipts inside Settings → Privacy. Private chats are never shared with AI Support unless you paste details or send a support ticket.',
    keywords: ['privacy', 'last seen', 'read receipt', 'hidden'],
    published: true,
    order: 7,
  },
  {
    id: 'faq_sub_1',
    category: 'subscriptions_payments',
    question: 'How long do active subscription plans and badges last?',
    answer:
      'Your active plan (e.g., Blue Badge, Paid Plan, or VIP Plan) appears cleanly on your profile with its exact remaining time. Once expired, the plan tag and associated badges automatically deactivate.',
    keywords: ['subscription', 'plan', 'vip', 'badge', 'payment', 'bkash'],
    published: true,
    order: 8,
  },
  {
    id: 'faq_pet_1',
    category: 'pet_system',
    question: 'How do I adopt, care for, and level up my pet?',
    answer:
      'Open Settings → Pet Store to adopt unique pets, complete daily care missions, play mini-games, evolve stages, and decorate your pet house using your existing XP progress.',
    keywords: ['pet', 'store', 'xp', 'evolution', 'mini game'],
    published: true,
    order: 9,
  },
  {
    id: 'faq_game_1',
    category: 'games_xp',
    question: 'Where can I see the Games Leaderboard and my stats?',
    answer:
      'Open the Games Hub from the app menu and tap the Leaderboard tab to view global and per-game rankings, wins, points, and best streaks. Tap the Stats tab for your personal match history.',
    keywords: ['game', 'leaderboard', 'rank', 'score', 'stats'],
    published: true,
    order: 10,
  },
  {
    id: 'faq_media_1',
    category: 'media_storage',
    question: 'How do I reduce mobile data usage for photos and videos?',
    answer:
      'Enable Smart Data Saver under Settings → Storage & Data. You can also adjust auto-download rules separately for Mobile Data, Wi-Fi, and Roaming.',
    keywords: ['storage', 'data', 'media', 'download', 'compress'],
    published: true,
    order: 11,
  },
  {
    id: 'faq_trb_1',
    category: 'troubleshooting',
    question: 'What should I do if a download fails or the screen stays blank?',
    answer:
      'First check Service Status inside Support Center. Try Retry or the Official Telegram link for APK downloads. For persistent issues, use Report a Bug so app version and platform diagnostics attach automatically.',
    keywords: ['error', 'bug', 'blank', 'failed', 'retry', 'fix'],
    published: true,
    order: 12,
  },
  {
    id: 'faq_pol_1',
    category: 'policies_safety',
    question: 'What information should I never share in support tickets?',
    answer:
      'Never share your password, OTP codes, recovery keys, or payment PINs. Our team and NEXUS AI Support will never ask for them.',
    keywords: ['policy', 'safety', 'otp', 'password', 'scam'],
    published: true,
    order: 13,
  },
];

// ============================================================
// HELPERS & DIAGNOSTICS
// ============================================================

export function validateExternalSupportUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^mailto:/i.test(trimmed)) {
    const emailPart = trimmed.replace(/^mailto:/i, '').split('?')[0].trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailPart) ? `mailto:${emailPart}` : '';
  }
  if (/^tel:/i.test(trimmed)) {
    const digits = trimmed.replace(/^tel:/i, '').replace(/[^\d+]/g, '');
    return digits.length >= 5 ? `tel:${digits}` : '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function normalizeSocialChannelInput(platform: SocialPlatformKey, rawValue: string): string {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return '';
  if (platform === 'email') {
    const candidate = /^mailto:/i.test(trimmed) ? trimmed : `mailto:${trimmed}`;
    return validateExternalSupportUrl(candidate);
  }
  if (platform === 'phone') {
    const candidate = /^tel:/i.test(trimmed) ? trimmed : `tel:${trimmed}`;
    return validateExternalSupportUrl(candidate);
  }
  return validateExternalSupportUrl(trimmed);
}

export function collectClientDiagnostics(appVersion: string): Record<string, string | number | boolean> {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const win = typeof window !== 'undefined' ? window : undefined;
  return {
    appVersion: appVersion || 'unknown',
    platform: detectClientPlatformLabel(),
    language: nav?.language || 'en',
    online: nav?.onLine ?? true,
    screen: win ? `${win.innerWidth}x${win.innerHeight}` : 'unknown',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    userAgentShort: (nav?.userAgent || 'unknown').slice(0, 140),
    capturedAt: new Date().toISOString(),
  };
}

// ============================================================
// REAL SERVICE STATUS & ANALYTICS API
// ============================================================

export async function fetchServiceHealthStatus(fresh = false): Promise<ServiceStatusResponse> {
  const res = await apiFetch(`/api/support/service-status${fresh ? '?fresh=1' : ''}`, {
    withAuth: false,
    timeoutMs: 12_000,
  });
  return parseApiJson<ServiceStatusResponse>(res, 'Unable to check live service status.');
}

export async function trackSocialLinkClick(platform: SocialPlatformKey): Promise<void> {
  try {
    await apiFetch('/api/support/social-click', {
      method: 'POST',
      withAuth: false,
      timeoutMs: 5_000,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform }),
    });
  } catch {
    // Non-blocking tracking
  }
}

export async function fetchAdminSupportAnalytics(): Promise<SupportAdminAnalyticsResponse> {
  const res = await apiFetch('/api/support/admin/analytics', {
    withAuth: true,
    timeoutMs: 12_000,
  });
  return parseApiJson<SupportAdminAnalyticsResponse>(res, 'Unable to load support analytics.');
}

// ============================================================
// FIRESTORE CONFIG (app_config/support_center)
// ============================================================

function normalizeSupportCenterConfigData(
  data: Partial<SupportCenterConfig> | undefined
): SupportCenterConfig {
  if (!data) {
    return {
      ...DEFAULT_SUPPORT_CENTER_CONFIG,
      categories: DEFAULT_SUPPORT_CATEGORIES.map((c) => ({ ...c, subcategories: [...c.subcategories] })),
      socialLinks: DEFAULT_SOCIAL_LINKS.map((s) => ({ ...s })),
    };
  }

  const supportEmail = String(
    data.supportEmail || DEFAULT_SUPPORT_CENTER_CONFIG.supportEmail
  ).slice(0, 120);
  const supportPhone = String(data.supportPhone || '').slice(0, 40);
  const supportWebsite = validateExternalSupportUrl(String(data.supportWebsite || ''));

  const savedSocialMap = new Map<string, Partial<SocialLinkConfig>>();
  if (Array.isArray(data.socialLinks)) {
    for (const s of data.socialLinks) {
      if (s && s.id) savedSocialMap.set(s.id, s);
    }
  }

  const mergedLinks: SocialLinkConfig[] = DEFAULT_SOCIAL_LINKS.map((def) => {
    const ov =
      savedSocialMap.get(def.id) ||
      (def.id === 'facebook' ? savedSocialMap.get('facebook_page') : undefined) ||
      (def.id === 'whatsapp' ? savedSocialMap.get('whatsapp_channel') : undefined);

    let fallbackUrl = def.url;
    if (def.id === 'email') {
      fallbackUrl = supportEmail ? `mailto:${supportEmail}` : def.url;
    } else if (def.id === 'phone') {
      fallbackUrl = supportPhone ? normalizeSocialChannelInput('phone', supportPhone) : '';
    } else if (def.id === 'website') {
      fallbackUrl = supportWebsite;
    }

    if (!ov) {
      return { ...def, url: fallbackUrl };
    }
    const normalizedUrl = normalizeSocialChannelInput(def.id, String(ov.url || '')) || fallbackUrl;
    return {
      ...def,
      title: String(ov.title || def.title).slice(0, 60),
      description: String(ov.description || def.description).slice(0, 140),
      url: normalizedUrl,
      deepLinkUrl: String(ov.deepLinkUrl || '').slice(0, 300),
      enabled: ov.enabled !== false,
    };
  });

  const savedCatMap = new Map<string, Partial<SupportCategoryConfig>>();
  const customCategories: SupportCategoryConfig[] = [];
  const defaultIds = new Set(DEFAULT_SUPPORT_CATEGORIES.map((c) => c.id));

  if (Array.isArray(data.categories)) {
    for (const raw of data.categories) {
      if (!raw || typeof raw.id !== 'string' || !raw.id.trim()) continue;
      const cleanId = raw.id.trim().slice(0, 64);
      if (defaultIds.has(cleanId)) {
        savedCatMap.set(cleanId, raw);
      } else if (!savedCatMap.has(cleanId)) {
        savedCatMap.set(cleanId, raw);
        customCategories.push({
          id: cleanId,
          title: String(raw.title || 'Custom Category').trim().slice(0, 60),
          description: String(raw.description || 'Helpful support resources').trim().slice(0, 140),
          iconKey: String(raw.iconKey || 'sparkles').slice(0, 32),
          accentColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.accentColor || ''))
            ? String(raw.accentColor)
            : '#25D366',
          enabled: raw.enabled !== false,
          order: typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 100,
          isCustom: true,
          destination:
            raw.destination &&
            [
              'ai',
              'human',
              'my_tickets',
              'create_ticket',
              'bug_report',
              'help_center',
              'faq',
              'service_status',
              'feedback',
              'category_detail',
            ].includes(raw.destination)
              ? raw.destination
              : 'category_detail',
          faqCategory: raw.faqCategory,
          ticketCategory: typeof raw.ticketCategory === 'string' ? raw.ticketCategory.slice(0, 48) : cleanId,
          subcategories: Array.isArray(raw.subcategories)
            ? raw.subcategories.map((x) => String(x).trim()).filter(Boolean).slice(0, 12)
            : [],
          actionLabel: typeof raw.actionLabel === 'string' ? raw.actionLabel.slice(0, 40) : undefined,
        });
      }
    }
  }

  const mergedDefaults: SupportCategoryConfig[] = DEFAULT_SUPPORT_CATEGORIES.map((def) => {
    const ov = savedCatMap.get(def.id);
    if (!ov) return { ...def, subcategories: [...def.subcategories] };
    return {
      ...def,
      title: String(ov.title || def.title).trim().slice(0, 60),
      description: String(ov.description || def.description).trim().slice(0, 140),
      iconKey: String(ov.iconKey || def.iconKey).slice(0, 32),
      accentColor: /^#[0-9a-fA-F]{6}$/.test(String(ov.accentColor || ''))
        ? String(ov.accentColor)
        : def.accentColor,
      enabled: ov.enabled !== false,
      order: typeof ov.order === 'number' && Number.isFinite(ov.order) ? ov.order : def.order,
      subcategories: Array.isArray(ov.subcategories)
        ? ov.subcategories.map((x) => String(x).trim()).filter(Boolean).slice(0, 12)
        : [...def.subcategories],
    };
  });

  const mergedCategories = [...mergedDefaults, ...customCategories].sort((a, b) => a.order - b.order);

  return {
    supportEnabled: data.supportEnabled !== false,
    aiSupportEnabled: data.aiSupportEnabled !== false,
    humanSupportEnabled: data.humanSupportEnabled !== false,
    humanOnlineStatus:
      data.humanOnlineStatus === 'online' || data.humanOnlineStatus === 'offline'
        ? data.humanOnlineStatus
        : 'auto',
    supportHoursText: String(
      data.supportHoursText || DEFAULT_SUPPORT_CENTER_CONFIG.supportHoursText
    ).slice(0, 120),
    expectedReplyTimeText: String(
      data.expectedReplyTimeText || DEFAULT_SUPPORT_CENTER_CONFIG.expectedReplyTimeText
    ).slice(0, 120),
    supportEmail,
    supportPhone,
    supportWebsite,
    staffRoster: Array.isArray(data.staffRoster)
      ? data.staffRoster.map((x) => String(x).trim()).filter(Boolean).slice(0, 30)
      : [],
    categories: mergedCategories,
    socialLinks: mergedLinks,
    updatedAtMs: Number(data.updatedAtMs || 0),
  };
}

export async function fetchSupportCenterConfig(): Promise<SupportCenterConfig> {
  try {
    const snap = await getDoc(doc(db, 'app_config', 'support_center'));
    if (!snap.exists()) return normalizeSupportCenterConfigData(undefined);
    return normalizeSupportCenterConfigData(snap.data() as Partial<SupportCenterConfig>);
  } catch {
    return normalizeSupportCenterConfigData(undefined);
  }
}

export function subscribeSupportCenterConfig(
  onData: (cfg: SupportCenterConfig) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'app_config', 'support_center'),
    (snap) => {
      if (!snap.exists()) {
        onData(normalizeSupportCenterConfigData(undefined));
        return;
      }
      onData(normalizeSupportCenterConfigData(snap.data() as Partial<SupportCenterConfig>));
    },
    () => onData(normalizeSupportCenterConfigData(undefined))
  );
}

export async function saveSupportCenterConfig(cfg: SupportCenterConfig): Promise<void> {
  const cleanCategories = cfg.categories.map((cat, idx) => ({
    id: String(cat.id).trim().slice(0, 64),
    title: String(cat.title || 'Category').trim().slice(0, 60),
    description: String(cat.description || '').trim().slice(0, 140),
    iconKey: String(cat.iconKey || 'sparkles').slice(0, 32),
    accentColor: /^#[0-9a-fA-F]{6}$/.test(String(cat.accentColor || ''))
      ? String(cat.accentColor)
      : '#25D366',
    enabled: Boolean(cat.enabled),
    order: idx + 1,
    isCustom: Boolean(cat.isCustom),
    destination: cat.destination,
    ...(cat.faqCategory ? { faqCategory: cat.faqCategory } : {}),
    ...(cat.ticketCategory ? { ticketCategory: cat.ticketCategory.slice(0, 48) } : {}),
    ...(cat.externalAction ? { externalAction: cat.externalAction } : {}),
    subcategories: (Array.isArray(cat.subcategories) ? cat.subcategories : [])
      .map((s) => String(s).trim())
      .filter(Boolean)
      .slice(0, 12),
  }));

  await setDoc(
    doc(db, 'app_config', 'support_center'),
    {
      supportEnabled: Boolean(cfg.supportEnabled),
      aiSupportEnabled: Boolean(cfg.aiSupportEnabled),
      humanSupportEnabled: Boolean(cfg.humanSupportEnabled),
      humanOnlineStatus: cfg.humanOnlineStatus,
      supportHoursText: cfg.supportHoursText.trim().slice(0, 120),
      expectedReplyTimeText: cfg.expectedReplyTimeText.trim().slice(0, 120),
      supportEmail: cfg.supportEmail.trim().slice(0, 120),
      supportPhone: String(cfg.supportPhone || '').trim().slice(0, 40),
      supportWebsite: validateExternalSupportUrl(String(cfg.supportWebsite || '')),
      staffRoster: cfg.staffRoster.map((s) => s.trim()).filter(Boolean).slice(0, 30),
      categories: cleanCategories,
      socialLinks: cfg.socialLinks.map((s) => ({
        id: s.id,
        title: s.title.trim().slice(0, 60),
        description: s.description.trim().slice(0, 140),
        url: normalizeSocialChannelInput(s.id, s.url),
        deepLinkUrl: String(s.deepLinkUrl || '').trim().slice(0, 300),
        enabled: Boolean(s.enabled),
        brandColor: s.brandColor,
      })),
      updatedAtMs: Date.now(),
    },
    { merge: true }
  );
}

// ============================================================
// TICKETS (support_tickets + replies subcollection)
// ============================================================

export function subscribeMySupportTickets(
  uid: string,
  onData: (items: SupportTicketItem[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'support_tickets'),
    where('uid', '==', uid),
    orderBy('updatedAtMs', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: SupportTicketItem[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          uid: String(data.uid || ''),
          userName: String(data.userName || 'User'),
          userEmail: String(data.userEmail || ''),
          category: String(data.category || 'general'),
          subject: String(data.subject || 'Support Request'),
          description: String(data.description || ''),
          priority: (data.priority as SupportTicketPriority) || 'normal',
          status: (data.status as SupportTicketStatus) || 'open',
          assignedAdminName: String(data.assignedAdminName || ''),
          diagnostics:
            data.diagnostics && typeof data.diagnostics === 'object'
              ? (data.diagnostics as Record<string, string | number | boolean>)
              : undefined,
          attachmentUrl: typeof data.attachmentUrl === 'string' ? data.attachmentUrl : undefined,
          attachmentType: typeof data.attachmentType === 'string' ? data.attachmentType : undefined,
          isBugReport: Boolean(data.isBugReport),
          stepsToReproduce:
            typeof data.stepsToReproduce === 'string' ? data.stepsToReproduce : undefined,
          expectedResult: typeof data.expectedResult === 'string' ? data.expectedResult : undefined,
          actualResult: typeof data.actualResult === 'string' ? data.actualResult : undefined,
          lastReplyText: typeof data.lastReplyText === 'string' ? data.lastReplyText : undefined,
          lastReplyRole:
            data.lastReplyRole === 'admin' || data.lastReplyRole === 'user'
              ? data.lastReplyRole
              : undefined,
          rating: typeof data.rating === 'number' ? data.rating : undefined,
          ratingComment: typeof data.ratingComment === 'string' ? data.ratingComment : undefined,
          createdAtMs: Number(data.createdAtMs || 0),
          updatedAtMs: Number(data.updatedAtMs || 0),
        };
      });
      onData(rows);
    },
    () => onData([])
  );
}

export function subscribeAllSupportTicketsAdmin(
  onData: (items: SupportTicketItem[]) => void
): Unsubscribe {
  const q = query(collection(db, 'support_tickets'), orderBy('updatedAtMs', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const rows: SupportTicketItem[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          uid: String(data.uid || ''),
          userName: String(data.userName || 'User'),
          userEmail: String(data.userEmail || ''),
          category: String(data.category || 'general'),
          subject: String(data.subject || 'Support Request'),
          description: String(data.description || ''),
          priority: (data.priority as SupportTicketPriority) || 'normal',
          status: (data.status as SupportTicketStatus) || 'open',
          assignedAdminName: String(data.assignedAdminName || ''),
          diagnostics:
            data.diagnostics && typeof data.diagnostics === 'object'
              ? (data.diagnostics as Record<string, string | number | boolean>)
              : undefined,
          attachmentUrl: typeof data.attachmentUrl === 'string' ? data.attachmentUrl : undefined,
          attachmentType: typeof data.attachmentType === 'string' ? data.attachmentType : undefined,
          isBugReport: Boolean(data.isBugReport),
          stepsToReproduce:
            typeof data.stepsToReproduce === 'string' ? data.stepsToReproduce : undefined,
          expectedResult: typeof data.expectedResult === 'string' ? data.expectedResult : undefined,
          actualResult: typeof data.actualResult === 'string' ? data.actualResult : undefined,
          lastReplyText: typeof data.lastReplyText === 'string' ? data.lastReplyText : undefined,
          lastReplyRole:
            data.lastReplyRole === 'admin' || data.lastReplyRole === 'user'
              ? data.lastReplyRole
              : undefined,
          rating: typeof data.rating === 'number' ? data.rating : undefined,
          ratingComment: typeof data.ratingComment === 'string' ? data.ratingComment : undefined,
          createdAtMs: Number(data.createdAtMs || 0),
          updatedAtMs: Number(data.updatedAtMs || 0),
        };
      });
      onData(rows);
    },
    () => onData([])
  );
}

export async function createSupportTicket(params: {
  uid: string;
  userName: string;
  userEmail: string;
  category: string;
  subject: string;
  description: string;
  priority: SupportTicketPriority;
  isBugReport?: boolean;
  stepsToReproduce?: string;
  expectedResult?: string;
  actualResult?: string;
  diagnostics?: Record<string, string | number | boolean>;
  attachmentUrl?: string;
  attachmentType?: string;
}): Promise<string> {
  const now = Date.now();
  let safeDiagnostics: Record<string, string | number | boolean> = {};
  if (params.diagnostics) {
    try {
      const res = await apiFetch('/api/support/diagnostics-sanitize', {
        method: 'POST',
        withAuth: false,
        timeoutMs: 5_000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diagnostics: params.diagnostics }),
      });
      const json = await res.json();
      if (json && json.ok && json.diagnostics) {
        safeDiagnostics = json.diagnostics;
      }
    } catch {
      safeDiagnostics = {};
    }
  }

  const ref = await addDoc(collection(db, 'support_tickets'), {
    uid: params.uid,
    userName: params.userName.trim().slice(0, 80) || 'User',
    userEmail: params.userEmail.trim().slice(0, 120),
    category: params.category.trim().slice(0, 60) || 'general',
    subject: params.subject.trim().slice(0, 140),
    description: params.description.trim().slice(0, 3000),
    priority: params.priority,
    status: 'open' as SupportTicketStatus,
    assignedAdminName: '',
    isBugReport: Boolean(params.isBugReport),
    ...(params.stepsToReproduce ? { stepsToReproduce: params.stepsToReproduce.trim().slice(0, 1500) } : {}),
    ...(params.expectedResult ? { expectedResult: params.expectedResult.trim().slice(0, 800) } : {}),
    ...(params.actualResult ? { actualResult: params.actualResult.trim().slice(0, 800) } : {}),
    ...(Object.keys(safeDiagnostics).length > 0 ? { diagnostics: safeDiagnostics } : {}),
    ...(params.attachmentUrl ? { attachmentUrl: params.attachmentUrl.slice(0, 1200) } : {}),
    ...(params.attachmentType ? { attachmentType: params.attachmentType.slice(0, 80) } : {}),
    createdAtMs: now,
    updatedAtMs: now,
  });
  return ref.id;
}

export function subscribeTicketReplies(
  ticketId: string,
  onData: (replies: SupportTicketReply[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'support_tickets', ticketId, 'replies'),
    orderBy('createdAtMs', 'asc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const x = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            senderRole: x.senderRole === 'admin' ? 'admin' : 'user',
            senderUid: String(x.senderUid || ''),
            senderName: String(x.senderName || 'Support'),
            text: String(x.text || ''),
            createdAtMs: Number(x.createdAtMs || 0),
          };
        })
      );
    },
    () => onData([])
  );
}

export async function addTicketReply(params: {
  ticketId: string;
  senderRole: 'user' | 'admin';
  senderUid: string;
  senderName: string;
  text: string;
  nextStatus?: SupportTicketStatus;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, 2500);
  if (!cleanText) return;
  const now = Date.now();
  await addDoc(collection(db, 'support_tickets', params.ticketId, 'replies'), {
    senderRole: params.senderRole,
    senderUid: params.senderUid,
    senderName: params.senderName.trim().slice(0, 80),
    text: cleanText,
    createdAtMs: now,
  });
  await updateDoc(doc(db, 'support_tickets', params.ticketId), {
    lastReplyText: cleanText.slice(0, 240),
    lastReplyRole: params.senderRole,
    status: params.nextStatus || (params.senderRole === 'admin' ? 'waiting_for_user' : 'open'),
    updatedAtMs: now,
  });
}

export async function updateSupportTicketAdmin(params: {
  ticketId: string;
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
  assignedAdminName?: string;
}): Promise<void> {
  const patch: Record<string, unknown> = { updatedAtMs: Date.now() };
  if (params.status) patch.status = params.status;
  if (params.priority) patch.priority = params.priority;
  if (params.assignedAdminName !== undefined) {
    patch.assignedAdminName = params.assignedAdminName.trim().slice(0, 80);
  }
  await updateDoc(doc(db, 'support_tickets', params.ticketId), patch);
}

export async function rateSupportTicket(params: {
  ticketId: string;
  rating: number;
  comment?: string;
}): Promise<void> {
  await updateDoc(doc(db, 'support_tickets', params.ticketId), {
    rating: Math.max(1, Math.min(5, Math.round(params.rating))),
    ratingComment: String(params.comment || '').trim().slice(0, 500),
    updatedAtMs: Date.now(),
  });
}

// ============================================================
// 12-CATEGORY FAQ CRUD (support_faqs)
// ============================================================

export function subscribeSupportFaqs(
  onData: (items: SupportFaqItem[]) => void,
  includeUnpublished = false
): Unsubscribe {
  const q = includeUnpublished
    ? query(collection(db, 'support_faqs'), orderBy('order', 'asc'), limit(200))
    : query(
        collection(db, 'support_faqs'),
        where('published', '==', true),
        orderBy('order', 'asc'),
        limit(200)
      );
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        const now = Date.now();
        onData(DEFAULT_SUPPORT_FAQS.map((f) => ({ ...f, createdAtMs: now, updatedAtMs: now })));
        return;
      }
      onData(
        snap.docs.map((d) => {
          const x = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            category: (x.category as SupportFaqCategoryId) || 'getting_started',
            question: String(x.question || ''),
            answer: String(x.answer || ''),
            keywords: Array.isArray(x.keywords) ? x.keywords.map(String) : [],
            published: x.published !== false,
            order: Number(x.order || 99),
            createdAtMs: Number(x.createdAtMs || 0),
            updatedAtMs: Number(x.updatedAtMs || 0),
          };
        })
      );
    },
    () => {
      const now = Date.now();
      onData(DEFAULT_SUPPORT_FAQS.map((f) => ({ ...f, createdAtMs: now, updatedAtMs: now })));
    }
  );
}

export async function saveSupportFaqItem(
  item: Omit<SupportFaqItem, 'id' | 'createdAtMs' | 'updatedAtMs'> & { id?: string }
): Promise<void> {
  const now = Date.now();
  const payload = {
    category: item.category,
    question: item.question.trim().slice(0, 240),
    answer: item.answer.trim().slice(0, 2500),
    keywords: item.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean).slice(0, 15),
    published: Boolean(item.published),
    order: Math.max(0, Math.round(Number(item.order || 0))),
    updatedAtMs: now,
  };
  if (item.id) {
    await setDoc(doc(db, 'support_faqs', item.id), { ...payload, createdAtMs: now }, { merge: true });
  } else {
    await addDoc(collection(db, 'support_faqs'), { ...payload, createdAtMs: now });
  }
}

export async function deleteSupportFaqItem(id: string): Promise<void> {
  await deleteDoc(doc(db, 'support_faqs', id));
}
