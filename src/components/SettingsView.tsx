import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VipSettingRow } from './VipFeatureLock';
import {
  ArrowLeft,
  KeyRound,
  Lock,
  ShieldCheck,
  Bell,
  BellRing,
  BellOff,
  MessageSquare,
  MessagesSquare,
  MessageSquareText,
  HardDrive,
  Palette,
  Paintbrush,
  HelpCircle,
  LifeBuoy,
  ChevronRight,
  QrCode,
  Shield,
  ShieldAlert,
  Check,
  CheckCheck,
  ChevronDown,
  LogOut,
  Smartphone,
  Search,
  Pencil,
  Users,
  UserRound,
  UserCheck,
  Download,
  Copy,
  X,
  RefreshCw,
  AlertTriangle,
  Archive,
  Trash2,
  Eraser,
  Music,
  History,
  Info,
  Zap,
  Sparkles,
  Shuffle,
  Upload,
  RotateCcw,
  Image as ImageIcon,
  Languages,
  Tag,
  BookHeart,
  CreditCard,
  WalletCards,
  Gem,
  Headphones,
  Headset,
  Compass,
  Landmark,
  Share2,
  Gamepad2,
  Fingerprint,
  UserCircle2,
  Bot,
  Globe,
  Loader2,
  Volume2,
  Vibrate,
  PhoneCall,
  Eye,
  EyeOff,
  Clock,
  Footprints,
  CalendarHeart,
  Wand2,
  FileText,
  Send,
  Gauge,
  Minimize2,
  Wifi,
  Plane,
  Type,
  Rows3,
  Snowflake,
  Moon,
  Sun,
  Monitor,
  Smile,
  Layers,
  Wrench,
  SlidersHorizontal,
  HeartHandshake,
  CloudRain,
  Laugh,
  MessageCircleHeart,
  PauseCircle,
  Ban,
  Store,
  ShoppingBag,
} from 'lucide-react';
import { useAppGuide } from '../contexts/GuideContext';
const UpdateCenterView = lazy(() =>
  import('./UpdateCenterView').then((m) => ({ default: m.UpdateCenterView }))
);
const SupportCenterView = lazy(() =>
  import('./SupportCenterView').then((m) => ({ default: m.SupportCenterView }))
);
import {
  AppInfoConfig,
  AppSettings,
  BlockedUserRecord,
  ChatCustomizationPrefs,
  ChatThemeCategory,
  ChatWallpaperPatternId,
  CompanionPrivacyConfig,
  ContactRecord,
  DEFAULT_CHAT_CUSTOMIZATION,
  DEFAULT_COMPANION_PRIVACY,
  DEFAULT_PRIVATE_VAULT_CONFIG,
  ExperienceBubbleStyleId,
  ExperienceCornerStyleId,
  PasskeyCredentialRecord,
  PresenceStatusMode,
  PrivateVaultConfig,
  SecuritySessionRecord,
  SettingsCategoryId,
  TotpStatusRecord,
  UserDeviceRecord,
  UserFeedbackRecord,
  UserFeedbackType,
  UserProfile,
  SubscriptionPlanId,
  AiFriendshipFrequency,
  AiFriendshipUserSettings,
  AiMoodProfileRecord,
  DEFAULT_AI_FRIENDSHIP_USER_SETTINGS,
  AdminUserScreenTimeOverride,
  AdminUserSleepOverride,
  DEFAULT_SCREEN_TIME_GLOBAL_CONFIG,
  DEFAULT_SLEEP_MODE_GLOBAL_CONFIG,
  ScreenTimeGlobalConfig,
  ScreenTimeUsageRecord,
  SleepModeGlobalConfig,
  UserScreenTimePrefs,
  UserSleepSchedulePrefs,
  PetSystemConfig,
} from '../types';
const PetStoreSettingsView = lazy(() =>
  import('./pet/PetStoreSettingsView').then((m) => ({ default: m.PetStoreSettingsView }))
);
const WellbeingSettingsPanel = lazy(() =>
  import('./WellbeingSettingsPanel').then((m) => ({ default: m.WellbeingSettingsPanel }))
);
import {
  AiFriendshipAdminBounds,
  AuthorizedChatSummary,
  analyzeAuthorizedChatsMoodClient,
  deleteUserMoodProfileClient,
  fetchUserAiFriendshipState,
  fetchUserMoodProfileClient,
  saveUserAiFriendshipSettingsClient,
} from '../services/aiFriendshipService';
import {
  PRESENCE_MODES,
  TRANSLATION_LANGUAGES,
} from '../services/nextGenService';
import {
  buildWallpaperPatternDataUri,
  CHAT_THEME_CATEGORIES,
  CHAT_THEME_GALLERY,
  CHAT_WALLPAPER_GRADIENT_PRESETS,
  CHAT_WALLPAPER_PATTERNS,
  compressChatWallpaperFile,
  isSafeCustomImageUrl,
  pickRandomChatTheme,
  resolveChatThemeAppearance,
} from '../services/experienceCenterService';
import { subscribeMyFeedback, submitUserFeedback } from '../services/feedbackService';
import { APP_SHORT_BUILD_ID, APP_VERSION } from '../version';
import { useAppUpdate } from '../services/appUpdateService';
import { formatFileSize } from '../services/chatMediaService';
import { getOrCreateDeviceId, hashAppLockPin } from '../services/firebaseUserService';
import { getTranslations } from '../i18n/translations';
import {
  estimateLocalCacheBytes,
  formatBytes,
  getNetworkUsage,
  NetworkUsageStats,
  resetNetworkUsage,
} from '../services/networkUsageService';
import {
  disablePushNotificationsForUser,
  fetchRegisteredPushDevices,
  getNotificationCapabilities,
  getPushDiagnostics,
  NotificationCapabilities,
  playNotificationTone,
  playRingtonePreview,
  PushDiagnostics,
  RegisteredPushDevice,
  revokePushDevice,
  sendTestPushNotification,
  triggerDeviceVibration,
} from '../services/notificationService';
import {
  BiometricCapabilities,
  disableTotpForUser,
  generateQrDataUrl,
  getBiometricCapabilities,
  revokeAllOtherSessions,
  setPasskeyEnabledForUser,
  subscribeSecuritySessions,
  subscribeUserPasskeys,
  subscribeUserSecurity,
} from '../services/securityCenterService';
import { Avatar } from './Avatar';
const AboutAppView = lazy(() =>
  import('./AboutAppView').then((m) => ({ default: m.AboutAppView }))
);
const SecurityCenterView = lazy(() =>
  import('./SecurityCenterView').then((m) => ({ default: m.SecurityCenterView }))
);
import type { PersonalSanctuaryTab } from './PersonalSanctuaryModal';
import { VerifiedBadge, VipBadge } from './VerifiedBadge';
import { MarketplacePrivacySettingsCard } from './marketplace/MarketplacePrivacySettingsCard';
const SubscriptionDashboardView = lazy(() =>
  import('./SubscriptionDashboardView').then((m) => ({ default: m.SubscriptionDashboardView }))
);
import {
  BillingStatusResponse,
  isSubscriptionActive,
  isSubscriptionActiveWithBlueBadge,
  resolvePlanDisplayLabel,
} from '../services/planPaymentService';
import { setAiHarassmentShieldEnabled } from '../services/ai360Service';
import {
  OfficialAdminAvatarRing,
  OfficialAdminBadges,
  OfficialAdminOnlineDot,
  OfficialAdminSubtitle,
} from './OfficialAdminBadges';
const RainyWeatherProfileBackdrop = lazy(() =>
  import('./RainyWeatherProfileBackdrop').then((m) => ({ default: m.RainyWeatherProfileBackdrop }))
);
import {
  scrollContainerToTargetId,
  usePreservedScroll,
} from '../hooks/useScrollRestoration';
import {
  CollapsibleSection,
  FloatingBackToTop,
  StickySubNav,
} from './ScrollNavPrimitives';
import { useBackOverlay, useNavigation } from '../contexts/NavigationContext';
import {
  consumePendingSettingsTargetId,
  MAIN_APP_SETTINGS_CATALOG,
} from '../services/mainAppSettingsCatalog';

export interface RealStorageStats {
  totalBytes: number;
  imageBytes: number;
  videoBytes: number;
  audioBytes: number;
  docBytes: number;
  textBytes: number;
  messageCount: number;
}

interface SettingsViewProps {
  uid?: string;
  profile: UserProfile;
  isVerified?: boolean;
  settings: AppSettings;
  devices?: UserDeviceRecord[];
  blockedUsers?: BlockedUserRecord[];
  contacts?: ContactRecord[];
  realStorageStats?: RealStorageStats;
  installPromptAvailable?: boolean;
  isAppInstalled?: boolean;
  installSubtitle?: string;
  platformBadge?: string;
  onTriggerInstall?: () => Promise<void> | void;
  onExportBackup?: () => Promise<{ formattedLabel: string }> | { formattedLabel: string };
  onArchiveAllChats?: () => Promise<void>;
  onClearAllChats?: () => Promise<void>;
  onDeleteAllChats?: () => Promise<void>;
  nicknamesCount?: number;
  onClearAllLocalNicknames?: () => Promise<number | void>;
  onClearLocalCache?: () => Promise<void> | void;
  onUnlinkDevice?: (deviceId: string) => Promise<void>;
  onUpdateSettings: (updated: AppSettings) => Promise<void> | void;
  onUpdateEmojiStatus?: (emoji: string) => void;
  onUnblockUser?: (blockedUid: string) => Promise<void> | void;
  onRemoveContact?: (contactUid: string) => Promise<void> | void;
  onEnablePushNotifications?: () => Promise<{ message: string }>;
  discoverPrivacy?: 'public' | 'private';
  discoverable?: boolean;
  onUpdateDiscoverPrivacy?: (patch: {
    accountPrivacy?: 'public' | 'private';
    discoverable?: boolean;
  }) => Promise<void>;
  onOpenProfile: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
  onBack: () => void;
  initialCategory?: SettingsCategoryId | 'lists' | null;
  appInfo?: AppInfoConfig;
  appName?: string;
  appLogoUrl?: string;
  appTagline?: string;
  bgMusicConfigured?: boolean;
  bgMusicEnabled?: boolean;
  onToggleBgMusic?: (enabled: boolean) => void;
  onOpenUpdateHistory?: () => void;
  unreadUpdateCount?: number;
  onOpenNotifications?: () => void;
  unreadNotifCount?: number;
  isAdminUser?: boolean;
  isOfficialAdmin?: boolean;
  officialAdminTitle?: string;
  onOpenSupportAi?: () => void;
  supportAssistantName?: string;
  supportAssistantBadge?: string;
  aiSupportEnabled?: boolean;
  onOpenFreeChat?: () => void;
  freeChatEnabled?: boolean;
  dataSaverAllowed?: boolean;
  onOpenExperienceCenter?: () => void;
  experienceCenterEnabled?: boolean;
  chatCustomization?: ChatCustomizationPrefs;
  onUpdateChatCustomization?: (next: ChatCustomizationPrefs) => Promise<void> | void;
  presenceStatus?: PresenceStatusMode;
  onUpdatePresenceStatus?: (mode: PresenceStatusMode) => Promise<void> | void;
  companionPrivacy?: CompanionPrivacyConfig;
  onUpdateCompanionPrivacy?: (next: CompanionPrivacyConfig) => Promise<void> | void;
  translatorPrefs?: { preferredLanguage: string; autoShowOriginal?: boolean };
  onUpdateTranslatorPrefs?: (next: { preferredLanguage: string; autoShowOriginal?: boolean }) => Promise<void> | void;
  vaultConfig?: PrivateVaultConfig;
  onOpenVaultPinSetup?: () => void;
  onLockAllVaultChats?: () => void;
  livePresenceAllowed?: boolean;
  aiCompanionAllowed?: boolean;
  translatorAllowed?: boolean;
  vaultAllowed?: boolean;
  onOpenPersonalSanctuary?: (tab?: PersonalSanctuaryTab) => void;
  onOpenExpansionHub?: () => void;
  onOpenNexusBank?: () => void;
  onOpenMarketplace?: () => void;
  billingStatus?: BillingStatusResponse | null;
  billingLoading?: boolean;
  billingError?: string;
  onRefreshBilling?: () => Promise<void>;
  onOpenBlueBadgePurchase?: (initialPlan?: SubscriptionPlanId) => void;
  onOpenShareApp?: () => void;
  onOpenNameDrop?: () => void;
  onOpenGamesHub?: () => void;
  authorizedChatSummaries?: AuthorizedChatSummary[];
  screenTimeGlobal?: ScreenTimeGlobalConfig;
  screenTimePrefs?: UserScreenTimePrefs | null;
  screenTimeAdminOverride?: AdminUserScreenTimeOverride | null;
  screenTimeUsageRecord?: ScreenTimeUsageRecord | null;
  screenTimeUsedSeconds?: number;
  sleepGlobal?: SleepModeGlobalConfig;
  sleepPrefs?: UserSleepSchedulePrefs | null;
  sleepAdminOverride?: AdminUserSleepOverride | null;
  onToggleManualSleep?: (next: boolean) => Promise<void>;
  petConfig?: PetSystemConfig;
}

const WALLPAPER_OPTIONS: Array<{
  name: AppSettings['chats']['wallpaper'];
  cssClass: string;
  subtitle: string;
}> = [
  { name: 'Default Dark', cssClass: 'wa-chat-wallpaper', subtitle: 'Classic WhatsApp doodle' },
  { name: 'Emerald Night', cssClass: 'wa-wallpaper-emerald', subtitle: 'Deep emerald accent' },
  { name: 'Slate Minimal', cssClass: 'wa-wallpaper-slate', subtitle: 'Clean slate dots' },
  { name: 'Obsidian', cssClass: 'wa-wallpaper-obsidian', subtitle: 'OLED pure dark' },
];

const QUICK_STATUS_EMOJIS = ['😊', '🚀', '💻', '🎧', '☕', '🔥', '✨', '💚'];

interface SettingSearchEntry {
  id: string;
  title: string;
  description: string;
  category: SettingsCategoryId | 'lists';
  categoryLabel: string;
  targetId: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  emoji?: string;
}

const SETTING_ICON_BY_ID: Record<string, React.ComponentType<{ className?: string }>> = {
  'sec-2fa': ShieldCheck,
  'sec-acc-info': UserRound,
  'sec-devices': Smartphone,
  'sec-del-acc': Trash2,
  'priv-presence': UserCheck,
  'priv-lastseen': Eye,
  'priv-receipts': CheckCheck,
  'priv-disappear': Clock,
  'priv-visitors': Footprints,
  'priv-applock': Lock,
  'priv-vault': KeyRound,
  'priv-ai': Bot,
  'priv-ai-shield': ShieldAlert,
  'priv-blocked': Shield,
  'sec-passkeys': KeyRound,
  'notif-all': Bell,
  'notif-tones': Volume2,
  'notif-dnd': BellOff,
  'notif-push': BellRing,
  'chat-theme': Paintbrush,
  'chat-pattern': Sparkles,
  'chat-behavior': MessagesSquare,
  'chat-backup': Archive,
  'store-overview': HardDrive,
  'store-net': Gauge,
  'store-saver': Zap,
  'store-auto': Download,
  'app-theme': Palette,
  'app-lang': Languages,
  'sub-plans': Gem,
  'pet-store-shop': Store,
  'user-wellbeing': Moon,
  'user-lists': Users,
  'aif-master': HeartHandshake,
  'aif-mood': Smile,
  'aif-styles': Moon,
  'help-faq': LifeBuoy,
  'about-info': Info,
};

const SETTING_SEARCH_INDEX: ReadonlyArray<SettingSearchEntry> = MAIN_APP_SETTINGS_CATALOG.filter(
  (item): item is typeof item & { category: SettingsCategoryId | 'lists' } =>
    item.category !== 'app_hub'
).map((item) => ({
  id: item.id,
  title: item.title,
  description: item.description,
  category: item.category,
  categoryLabel: item.categoryLabel,
  targetId: item.targetId,
  keywords: item.keywords,
  icon: SETTING_ICON_BY_ID[item.id] || Sparkles,
  emoji: item.emoji,
}));

const SettingIconBadge: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  tone?: string;
  size?: 'sm' | 'md';
  title?: string;
}> = ({ icon: Icon, tone, size = 'sm', title }) => (
  <span
    aria-hidden="true"
    title={title}
    className={`${
      size === 'md' ? 'w-9 h-9 rounded-xl' : 'w-8 h-8 rounded-[10px]'
    } flex items-center justify-center shrink-0 ring-1 ring-inset ring-white/[0.06] transition-transform duration-150 ease-out group-hover:scale-105 group-active:scale-95 motion-reduce:transform-none ${
      tone || 'text-[#25D366] bg-[#25D366]/10'
    }`}
  >
    <Icon className={size === 'md' ? 'w-[18px] h-[18px]' : 'w-4 h-4'} />
  </span>
);

const SwitchRow: React.FC<{
  title: string;
  subtitle?: string;
  checked: boolean;
  onChange: (val: boolean) => void;
  disabled?: boolean;
  icon?: React.ComponentType<{ className?: string }>;
  iconTone?: string;
}> = ({ title, subtitle, checked, onChange, disabled = false, icon, iconTone }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className="group w-full min-h-[54px] flex items-center justify-between gap-3 px-3 sm:px-5 py-3.5 hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.035] active:bg-slate-900/[0.06] dark:active:bg-white/[0.06] text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#25D366] disabled:opacity-50"
  >
    <div className="flex items-center gap-3 min-w-0 flex-1">
      {icon && <SettingIconBadge icon={icon} tone={iconTone} title={title} />}
      <div className="min-w-0">
        <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF] leading-snug">{title}</p>
        {subtitle && (
          <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5 leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
    </div>
    <span
      className={`relative inline-flex items-center h-7 w-12 shrink-0 rounded-full p-0.5 transition-colors duration-200 ${
        checked
          ? 'bg-[#25D366]'
          : 'bg-slate-300 dark:bg-[#2A3942]'
      }`}
    >
      <span
        className={`block h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </span>
  </button>
);

const SelectRow: React.FC<{
  title: string;
  subtitle?: string;
  value: string;
  options: string[];
  onChange: (val: string) => void;
  icon?: React.ComponentType<{ className?: string }>;
  iconTone?: string;
}> = ({ title, subtitle, value, options, onChange, icon, iconTone }) => (
  <div className="group min-h-[54px] flex flex-wrap xs:flex-nowrap items-center justify-between gap-2.5 sm:gap-3.5 px-3 sm:px-5 py-3.5 hover:bg-slate-900/[0.02] dark:hover:bg-white/[0.02] transition-colors">
    <div className="flex items-center gap-3 min-w-0 flex-1">
      {icon && <SettingIconBadge icon={icon} tone={iconTone} title={title} />}
      <div className="min-w-0">
        <span className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">{title}</span>
        {subtitle && (
          <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">{subtitle}</p>
        )}
      </div>
    </div>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={title}
      className="h-10 min-w-0 max-w-full sm:max-w-[180px] shrink-0 px-3 rounded-xl bg-slate-100 dark:bg-[#1F2C33] border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
    >
      {options.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
    </select>
  </div>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  uid,
  profile,
  isVerified = false,
  settings,
  devices = [],
  blockedUsers = [],
  contacts = [],
  realStorageStats,
  installPromptAvailable = false,
  isAppInstalled = false,
  installSubtitle,
  platformBadge,
  onTriggerInstall,
  onExportBackup,
  onArchiveAllChats,
  onClearAllChats,
  onDeleteAllChats,
  nicknamesCount = 0,
  onClearAllLocalNicknames,
  onClearLocalCache,
  onUnlinkDevice,
  onUpdateSettings,
  onUpdateEmojiStatus,
  onUnblockUser,
  onRemoveContact,
  onEnablePushNotifications,
  discoverPrivacy = 'public',
  discoverable = true,
  onUpdateDiscoverPrivacy,
  onOpenProfile,
  onOpenAdmin,
  onLogout,
  onBack,
  initialCategory = null,
  appInfo,
  appName,
  appLogoUrl,
  appTagline,
  bgMusicConfigured = false,
  bgMusicEnabled = true,
  onToggleBgMusic,
  onOpenUpdateHistory,
  unreadUpdateCount = 0,
  onOpenNotifications,
  unreadNotifCount = 0,
  isAdminUser = false,
  isOfficialAdmin = false,
  officialAdminTitle = 'OFFICIAL NEXUS ADMIN',
  onOpenSupportAi,
  supportAssistantName = 'NEXUS AI SUPPORT',
  supportAssistantBadge = 'Verified AI Assistant',
  aiSupportEnabled = true,
  onOpenFreeChat,
  freeChatEnabled = false,
  dataSaverAllowed = true,
  onOpenExperienceCenter,
  experienceCenterEnabled = true,
  chatCustomization,
  onUpdateChatCustomization,
  presenceStatus = 'online',
  onUpdatePresenceStatus,
  companionPrivacy = DEFAULT_COMPANION_PRIVACY,
  onUpdateCompanionPrivacy,
  translatorPrefs = { preferredLanguage: 'en', autoShowOriginal: true },
  onUpdateTranslatorPrefs,
  vaultConfig = DEFAULT_PRIVATE_VAULT_CONFIG,
  onOpenVaultPinSetup,
  onLockAllVaultChats,
  livePresenceAllowed = true,
  aiCompanionAllowed = true,
  translatorAllowed = true,
  vaultAllowed = true,
  onOpenPersonalSanctuary,
  onOpenExpansionHub,
  onOpenNexusBank,
  onOpenMarketplace,
  billingStatus = null,
  billingLoading = false,
  billingError = '',
  onRefreshBilling,
  onOpenBlueBadgePurchase,
  onOpenShareApp,
  onOpenNameDrop,
  onOpenGamesHub,
  authorizedChatSummaries = [],
  screenTimeGlobal = DEFAULT_SCREEN_TIME_GLOBAL_CONFIG,
  screenTimePrefs = null,
  screenTimeAdminOverride = null,
  screenTimeUsageRecord = null,
  screenTimeUsedSeconds = 0,
  sleepGlobal = DEFAULT_SLEEP_MODE_GLOBAL_CONFIG,
  sleepPrefs = null,
  sleepAdminOverride = null,
  onToggleManualSleep,
  petConfig,
}) => {
  const { openDrawer: openAppGuideDrawer } = useAppGuide();
  const effectiveUid = uid || profile.uid || profile.id;
  const resolvedAppName = (appName || '').trim() || 'NEXUS CHAT PRO';
  const effectiveBgMusicEnabled = onToggleBgMusic
    ? bgMusicEnabled !== false
    : settings.notifications.bgMusicEnabled !== false;
  const t = getTranslations(settings.appearance.language);
  const nav = useNavigation();
  const activeCategory: SettingsCategoryId | 'lists' | null =
    nav.currentRoute.surface === 'settings'
      ? nav.currentRoute.settingsCategory ?? initialCategory ?? null
      : null;
  const setActiveCategory = useCallback(
    (nextCat: SettingsCategoryId | 'lists' | null) => {
      nav.navigate({ surface: 'settings', settingsCategory: nextCat });
    },
    [nav]
  );
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const homeSearchInputRef = useRef<HTMLInputElement>(null);
  const pendingTargetIdRef = useRef<string | null>(null);
  const [forcedOpenSectionId, setForcedOpenSectionId] = useState<string | null>(null);
  const [homeGroupTab, setHomeGroupTab] = useState<'all' | 'core' | 'tools' | 'apps'>('all');
  const [detailSubTab, setDetailSubTab] = useState<string>('all');

  usePreservedScroll(
    scrollBodyRef,
    activeCategory ? `settings:cat:${activeCategory}` : 'settings:home'
  );

  useEffect(() => {
    setDetailSubTab('all');
  }, [activeCategory]);

  useEffect(() => {
    if (!activeCategory) return;
    const externalTarget = consumePendingSettingsTargetId();
    if (externalTarget) {
      pendingTargetIdRef.current = externalTarget;
      setForcedOpenSectionId(externalTarget);
    }
    const targetId = externalTarget || pendingTargetIdRef.current;
    if (!targetId) return;
    const timer = window.setTimeout(() => {
      const ok = scrollContainerToTargetId(scrollBodyRef.current, targetId);
      if (ok) {
        pendingTargetIdRef.current = null;
      }
    }, 110);
    return () => window.clearTimeout(timer);
  }, [activeCategory, detailSubTab]);

  const handleJumpToSettingOption = (entry: SettingSearchEntry) => {
    pendingTargetIdRef.current = entry.targetId;
    setForcedOpenSectionId(entry.targetId);
    setDetailSubTab('all');
    if (activeCategory === entry.category) {
      window.setTimeout(() => {
        scrollContainerToTargetId(scrollBodyRef.current, entry.targetId);
        pendingTargetIdRef.current = null;
      }, 60);
    } else {
      setActiveCategory(entry.category);
    }
  };

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [profileQrUrl, setProfileQrUrl] = useState('');
  const [qrCopied, setQrCopied] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [selectedEmoji, setSelectedEmoji] = useState<string>('');
  const [backupToast, setBackupToast] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const appUpdate = useAppUpdate();
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);
  const [pushStatusErr, setPushStatusErr] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [testPushBusy, setTestPushBusy] = useState(false);
  const [pushCaps, setPushCaps] = useState<NotificationCapabilities>(() =>
    getNotificationCapabilities()
  );
  const [pushDevices, setPushDevices] = useState<RegisteredPushDevice[]>([]);
  const [pushDiagnostics, setPushDiagnostics] = useState<PushDiagnostics | null>(null);
  const [revokingPushId, setRevokingPushId] = useState<string | null>(null);
  const [notifGuideOpen, setNotifGuideOpen] = useState(false);
  const [feedbackType, setFeedbackType] = useState<UserFeedbackType>('feedback');
  const [feedbackSubject, setFeedbackSubject] = useState('');
  const [supportText, setSupportText] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackErr, setFeedbackErr] = useState('');
  const [supportSent, setSupportSent] = useState(false);
  const [myFeedbackList, setMyFeedbackList] = useState<UserFeedbackRecord[]>([]);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [updateCenterOpen, setUpdateCenterOpen] = useState(false);
  const [supportPrefill, setSupportPrefill] = useState<{ subject: string; description: string } | null>(null);

  // Real error & saving state
  const [settingsFeedback, setSettingsFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingSetting, setSavingSetting] = useState(false);
  const [nexusIdCopied, setNexusIdCopied] = useState(false);
  const [pinSetupOpen, setPinSetupOpen] = useState(false);
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [totpStatus, setTotpStatus] = useState<
    TotpStatusRecord & { minValidSessionMs: number; passkeyEnabled?: boolean }
  >({
    enabled: false,
    remainingBackupCodes: 0,
    minValidSessionMs: 0,
  });
  const [passkeys, setPasskeys] = useState<PasskeyCredentialRecord[]>([]);
  const [bioCaps, setBioCaps] = useState<BiometricCapabilities | null>(null);
  const [sessions, setSessions] = useState<SecuritySessionRecord[]>([]);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const [chatHistoryConfirm, setChatHistoryConfirm] = useState<'clear' | 'delete' | 'nicknames' | null>(null);
  const [chatHistoryBusy, setChatHistoryBusy] = useState(false);
  const [networkUsage, setNetworkUsage] = useState<NetworkUsageStats>(() => getNetworkUsage(effectiveUid));
  const [cacheBytes, setCacheBytes] = useState<number>(() => estimateLocalCacheBytes(effectiveUid));
  const [themeCategoryFilter, setThemeCategoryFilter] = useState<'All' | ChatThemeCategory>('All');
  const [draftTheme, setDraftTheme] = useState<ChatCustomizationPrefs>(
    () => chatCustomization || { ...DEFAULT_CHAT_CUSTOMIZATION }
  );
  const [customWallpaperUrlInput, setCustomWallpaperUrlInput] = useState(
    () => chatCustomization?.customWallpaperUrl || ''
  );
  const [themeBusy, setThemeBusy] = useState(false);

  // NEXUS AI FRIEND state (privacy-first: mood & chat context default OFF)
  const [aiFriendSettings, setAiFriendSettings] = useState<AiFriendshipUserSettings>(() => ({
    ...DEFAULT_AI_FRIENDSHIP_USER_SETTINGS,
    uid: effectiveUid || '',
  }));
  const [aiFriendBounds, setAiFriendBounds] = useState<AiFriendshipAdminBounds>({
    enabled: true,
    moodAnalysisAllowed: true,
    inactivityPresetsDays: [1, 2, 3, 5, 7],
    allowCustomInactivityDays: true,
    minCustomDays: 1,
    maxCustomDays: 30,
    allowedStyles: ['sad', 'happy', 'lonely', 'funny', 'friendly', 'unknown'],
  });
  const [aiMoodProfile, setAiMoodProfile] = useState<AiMoodProfileRecord | null>(null);
  const [aiFriendLoading, setAiFriendLoading] = useState(false);
  const [aiFriendBusy, setAiFriendBusy] = useState(false);
  const [aiMoodAnalyzeBusy, setAiMoodAnalyzeBusy] = useState(false);
  const [aiMoodDeleteConfirm, setAiMoodDeleteConfirm] = useState(false);
  const [aiFriendLastActiveMs, setAiFriendLastActiveMs] = useState<number>(0);

  useBackOverlay(
    searchOpen,
    () => {
      setSearchOpen(false);
      setSearchQuery('');
    },
    'settings-search'
  );
  useBackOverlay(qrModalOpen, () => setQrModalOpen(false), 'settings-qr-modal');
  useBackOverlay(emojiPickerOpen, () => setEmojiPickerOpen(false), 'settings-emoji-picker');
  useBackOverlay(
    notifGuideOpen && !pushBusy,
    () => setNotifGuideOpen(false),
    'settings-notif-guide'
  );
  useBackOverlay(pinSetupOpen, () => setPinSetupOpen(false), 'settings-pin-setup');
  useBackOverlay(
    chatHistoryConfirm !== null && !chatHistoryBusy,
    () => setChatHistoryConfirm(null),
    'settings-chat-history-confirm'
  );
  useBackOverlay(
    deleteConfirmOpen,
    () => setDeleteConfirmOpen(false),
    'settings-delete-confirm'
  );

  useEffect(() => {
    if (chatCustomization) {
      setDraftTheme(chatCustomization);
      setCustomWallpaperUrlInput(
        chatCustomization.customWallpaperUrl?.startsWith('data:image/')
          ? ''
          : chatCustomization.customWallpaperUrl || ''
      );
    }
  }, [chatCustomization]);

  const filteredGalleryThemes = useMemo(
    () =>
      themeCategoryFilter === 'All'
        ? CHAT_THEME_GALLERY
        : CHAT_THEME_GALLERY.filter((th) => th.category === themeCategoryFilter),
    [themeCategoryFilter]
  );

  const resolvedPreviewAppearance = useMemo(
    () => resolveChatThemeAppearance(draftTheme),
    [draftTheme]
  );

  const commitChatCustomization = async (next: ChatCustomizationPrefs) => {
    setDraftTheme(next);
    if (!onUpdateChatCustomization) return;
    setThemeBusy(true);
    try {
      await onUpdateChatCustomization(next);
      showFeedback('ok', 'Chat theme saved and synced.');
    } catch (err) {
      showFeedback(
        'err',
        err instanceof Error ? err.message : 'Unable to save custom chat theme.'
      );
    } finally {
      setThemeBusy(false);
    }
  };

  const [mechPulseSignal, setMechPulseSignal] = useState(0);
  const triggerMechPulse = () => setMechPulseSignal((n) => n + 1);
  const prevCategoryRef = React.useRef(activeCategory);

  useEffect(() => {
    if (prevCategoryRef.current !== activeCategory) {
      prevCategoryRef.current = activeCategory;
      triggerMechPulse();
    }
  }, [activeCategory]);

  const showFeedback = (type: 'ok' | 'err', text: string) => {
    setSettingsFeedback({ type, text });
    window.setTimeout(() => {
      setSettingsFeedback((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const applySettingsUpdate = async (updated: AppSettings): Promise<boolean> => {
    setSettingsFeedback(null);
    setSavingSetting(true);
    triggerMechPulse();
    try {
      await onUpdateSettings(updated);
      showFeedback('ok', 'Setting saved');
      return true;
    } catch (err) {
      showFeedback(
        'err',
        err instanceof Error ? err.message : 'Unable to save setting to Firebase. Check your connection.'
      );
      return false;
    } finally {
      setSavingSetting(false);
    }
  };

  const nexusIdValue = (profile.username || effectiveUid || '').trim();
  const handleCopyNexusId = async () => {
    if (!nexusIdValue) return;
    try {
      await navigator.clipboard.writeText(nexusIdValue);
      setNexusIdCopied(true);
      showFeedback('ok', 'NEXUS ID copied to clipboard');
      window.setTimeout(() => setNexusIdCopied(false), 1800);
    } catch {
      showFeedback('err', 'Could not copy NEXUS ID.');
    }
  };

  useEffect(() => {
    void getBiometricCapabilities().then(setBioCaps);
  }, [activeCategory, passkeys.length]);

  useEffect(() => {
    if (!effectiveUid) return;
    const unsubSec = subscribeUserSecurity(effectiveUid, setTotpStatus);
    const unsubPk = subscribeUserPasskeys(effectiveUid, setPasskeys);
    const unsubSess = subscribeSecuritySessions(effectiveUid, setSessions);
    const unsubFb = subscribeMyFeedback(effectiveUid, setMyFeedbackList);
    return () => {
      unsubSec();
      unsubPk();
      unsubSess();
      unsubFb();
    };
  }, [effectiveUid]);

  useEffect(() => {
    if (activeCategory === 'storage') {
      setNetworkUsage(getNetworkUsage(effectiveUid));
      setCacheBytes(estimateLocalCacheBytes(effectiveUid));
    }
    if (activeCategory === 'notifications') {
      setPushCaps(getNotificationCapabilities());
      void fetchRegisteredPushDevices(effectiveUid)
        .then(setPushDevices)
        .catch(() => setPushDevices([]));
      void getPushDiagnostics(effectiveUid)
        .then(setPushDiagnostics)
        .catch(() => setPushDiagnostics(null));
    }
    if (activeCategory === 'ai_friend' && effectiveUid) {
      setAiFriendLoading(true);
      void Promise.all([
        fetchUserAiFriendshipState(effectiveUid),
        fetchUserMoodProfileClient(effectiveUid),
      ])
        .then(([stateRes, moodRes]) => {
          setAiFriendSettings(stateRes.settings);
          setAiFriendBounds(stateRes.adminBounds);
          setAiFriendLastActiveMs(stateRes.activity?.lastActiveAtMs || 0);
          setAiMoodProfile(moodRes);
        })
        .catch((err) => {
          showFeedback(
            'err',
            err instanceof Error ? err.message : 'Unable to load AI Friend preferences.'
          );
        })
        .finally(() => setAiFriendLoading(false));
    }
  }, [activeCategory, effectiveUid]);

  const handleSaveAiFriendPatch = async (patch: Partial<AiFriendshipUserSettings>, okMessage?: string) => {
    if (!effectiveUid || aiFriendBusy) return;
    setAiFriendBusy(true);
    setSettingsFeedback(null);
    triggerMechPulse();
    try {
      const nextDraft: AiFriendshipUserSettings = {
        ...aiFriendSettings,
        ...patch,
        uid: effectiveUid,
        updatedAtMs: Date.now(),
      };
      setAiFriendSettings(nextDraft);
      const saved = await saveUserAiFriendshipSettingsClient(effectiveUid, patch);
      setAiFriendSettings(saved);
      showFeedback('ok', okMessage || 'NEXUS AI Friend preference saved.');
    } catch (err) {
      showFeedback(
        'err',
        err instanceof Error ? err.message : 'Unable to save AI Friend preference.'
      );
    } finally {
      setAiFriendBusy(false);
    }
  };

  const handleAnalyzeAuthorizedMood = async () => {
    if (!effectiveUid || aiMoodAnalyzeBusy) return;
    if (!aiFriendSettings.moodPersonalizationEnabled || !aiFriendSettings.chatContextConsent) {
      showFeedback('err', 'Enable both Mood Personalization and Chat Context Consent first.');
      return;
    }
    const allowedSet = new Set(aiFriendSettings.authorizedChatIds);
    const authorizedMessages: Array<{ chatId: string; text: string; createdAtMs: number }> = [];
    for (const chat of authorizedChatSummaries) {
      if (!allowedSet.has(chat.chatId)) continue;
      for (const m of chat.recentOwnMessages) {
        if (m.text.trim().length > 1) {
          authorizedMessages.push({
            chatId: chat.chatId,
            text: m.text,
            createdAtMs: m.createdAtMs,
          });
        }
      }
    }
    if (authorizedMessages.length === 0) {
      showFeedback('err', 'Select at least one conversation with your recent messages to analyze.');
      return;
    }
    setAiMoodAnalyzeBusy(true);
    try {
      const profileRes = await analyzeAuthorizedChatsMoodClient(
        effectiveUid,
        authorizedMessages.slice(-20)
      );
      setAiMoodProfile(profileRes);
      showFeedback('ok', `Authorized mood snapshot updated: ${profileRes.mood}`);
    } catch (err) {
      showFeedback(
        'err',
        err instanceof Error ? err.message : 'Mood analysis failed. Please try again.'
      );
    } finally {
      setAiMoodAnalyzeBusy(false);
    }
  };

  const handleDeleteAiMoodProfile = async () => {
    if (!effectiveUid || aiFriendBusy) return;
    setAiFriendBusy(true);
    try {
      await deleteUserMoodProfileClient(effectiveUid);
      setAiMoodProfile(null);
      setAiMoodDeleteConfirm(false);
      setAiFriendSettings((prev) => ({
        ...prev,
        moodPersonalizationEnabled: false,
        chatContextConsent: false,
        authorizedChatIds: [],
      }));
      showFeedback('ok', 'Your AI mood profile and chat consent were permanently deleted.');
    } catch (err) {
      showFeedback(
        'err',
        err instanceof Error ? err.message : 'Unable to delete AI mood profile.'
      );
    } finally {
      setAiFriendBusy(false);
    }
  };

  useEffect(() => {
    if (!qrModalOpen) return;
    const payload = `cwf://user/${encodeURIComponent(profile.username || effectiveUid || profile.name)}`;
    void generateQrDataUrl(payload).then(setProfileQrUrl).catch(() => setProfileQrUrl(''));
  }, [qrModalOpen, profile.username, profile.name, effectiveUid]);

  const [billingNowMs, setBillingNowMs] = useState(() => Date.now());
  useEffect(() => {
    setBillingNowMs(Date.now());
    const exp = Number(billingStatus?.subscription?.expiresAtMs || 0);
    if (!exp || exp <= 0) return;
    const remaining = exp - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(
      () => setBillingNowMs(Date.now()),
      Math.min(2_147_000_000, remaining + 40)
    );
    return () => window.clearTimeout(timer);
  }, [billingStatus?.subscription?.expiresAtMs, billingStatus?.subscription?.planId]);

  const hasActivePaidSub = isSubscriptionActive(billingStatus?.subscription, billingNowMs);
  const planLabel = hasActivePaidSub
    ? resolvePlanDisplayLabel(
        billingStatus?.subscription?.planId,
        billingStatus?.activePlanTier?.name
      ) || 'Free Plan'
    : 'Free Plan';

  const categories: Array<{
    id: SettingsCategoryId | 'lists';
    title: string;
    subtitle: string;
    keywords: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'subscription',
      title: 'Plans & Subscription',
      subtitle: billingStatus
        ? `${planLabel} · bKash & Nagad · AI quotas`
        : 'Free, Paid & VIP · bKash / Nagad · AI quotas',
      keywords: 'subscription plans free paid vip bkash nagad payment upgrade quota crown',
      icon: Gem,
    },
    {
      id: 'pet_store',
      title: 'Pet Store',
      subtitle: 'Buy unique animated companions, daily coins & collection',
      keywords: 'pet store unique shop buy adopt companion dragon fox bunny phoenix coins',
      icon: Store,
    },
    {
      id: 'account',
      title: t.account,
      subtitle: 'Security notifications, linked devices, active sessions',
      keywords: 'account security two step email devices sessions',
      icon: UserRound,
    },
    {
      id: 'privacy',
      title: t.privacy,
      subtitle: 'Blocked accounts, read receipts, groups, disappearing messages',
      keywords: 'privacy read receipts blue tick block last seen profile photo groups app lock',
      icon: ShieldCheck,
    },
    {
      id: 'lists',
      title: t.lists,
      subtitle: `Manage contacts (${contacts.length}) and blocked accounts (${blockedUsers.length})`,
      keywords: 'lists contacts friends blocked unblock',
      icon: Users,
    },
    {
      id: 'chats',
      title: t.chats,
      subtitle: 'Chat wallpaper, font size, chat history, backup',
      keywords: 'chats wallpaper emerald slate obsidian font backup export archive history',
      icon: MessagesSquare,
    },
    {
      id: 'appearance',
      title: t.appearance,
      subtitle: 'App theme, message density, app language',
      keywords: 'appearance dark light system theme language density',
      icon: Palette,
    },
    {
      id: 'notifications',
      title: t.notifications,
      subtitle: 'Message, group & call tones, vibrate, DND',
      keywords: 'notifications sound ringtone vibrate push dnd preview',
      icon: Bell,
    },
    {
      id: 'storage',
      title: t.storageAndData,
      subtitle: 'Network usage, auto-download, data saver, storage',
      keywords: 'storage data usage media wifi mobile network saver',
      icon: HardDrive,
    },
    {
      id: 'security',
      title: t.security,
      subtitle: '2FA, biometric lock, passkeys, sessions',
      keywords: 'security encryption passkeys biometric alerts 2fa',
      icon: KeyRound,
    },
    {
      id: 'ai_friend',
      title: 'NEXUS AI FRIEND',
      subtitle: 'Smart Miss You alerts, strict opt-in mood & quiet hours',
      keywords: 'ai friend mood miss you inactivity notifications quiet hours consent',
      icon: HeartHandshake,
    },
    {
      id: 'wellbeing',
      title: 'Screen Time & Sleep Mode',
      subtitle: 'Daily usage limits, auto-logout, bedtime & wake-up schedule',
      keywords: 'screen time limit auto logout sleep mode bedtime wake up schedule wellbeing',
      icon: Moon,
    },
    {
      id: 'help',
      title: 'Help and feedback',
      subtitle: 'Help Center, contact us, privacy policy',
      keywords: 'help support faq feedback privacy policy',
      icon: LifeBuoy,
    },
    {
      id: 'about',
      title: 'About App',
      subtitle:
        appInfo && appInfo.published !== false && appInfo.appName
          ? `${appInfo.appName} · v${appInfo.appVersion || APP_VERSION}`
          : installPromptAvailable
            ? 'Install app, version & app info'
            : `Version ${APP_VERSION}, what's new, policies & support`,
      keywords: 'about app info updates install pwa version privacy terms developer copyright',
      icon: Info,
    },
  ];

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.keywords.includes(q)
    );
  }, [
    searchQuery,
    contacts.length,
    blockedUsers.length,
    installPromptAvailable,
    appInfo?.appName,
    appInfo?.appVersion,
    appInfo?.published,
    planLabel,
  ]);

  const activeCategoryMeta = categories.find((c) => c.id === activeCategory);

  const matchingSettingOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTING_SEARCH_INDEX.filter(
      (entry) =>
        entry.title.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        entry.categoryLabel.toLowerCase().includes(q) ||
        entry.keywords.includes(q)
    );
  }, [searchQuery]);

  const storageSummary = realStorageStats || {
    totalBytes: 0,
    imageBytes: 0,
    videoBytes: 0,
    audioBytes: 0,
    docBytes: 0,
    textBytes: 0,
    messageCount: 0,
  };

  const totalSafe = Math.max(1, storageSummary.totalBytes);
  const videoPct = Math.round((storageSummary.videoBytes / totalSafe) * 100);
  const imagePct = Math.round((storageSummary.imageBytes / totalSafe) * 100);
  const audioPct = Math.round((storageSummary.audioBytes / totalSafe) * 100);
  const docPct = Math.max(0, 100 - videoPct - imagePct - audioPct);

  const handleRunBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      if (onExportBackup) {
        const res = await onExportBackup();
        const saved = await applySettingsUpdate({
          ...settings,
          chats: { ...settings.chats, lastBackup: res.formattedLabel },
        });
        if (saved) {
          setBackupToast(true);
          window.setTimeout(() => setBackupToast(false), 2400);
        }
      }
    } catch (err) {
      showFeedback('err', err instanceof Error ? err.message : 'Chat backup export failed.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleToggleBiometricOrPasskey = async (enable: boolean, target: 'biometric' | 'passkey') => {
    if (!enable) {
      const ok = await applySettingsUpdate({
        ...settings,
        privacy: {
          ...settings.privacy,
          biometricLock: target === 'biometric' ? false : settings.privacy.biometricLock,
        },
        security: {
          ...settings.security,
          passkeyEnabled: target === 'passkey' ? false : settings.security.passkeyEnabled,
          biometricLock: target === 'biometric' ? false : settings.security.biometricLock,
        },
      });
      if (target === 'passkey' && effectiveUid) {
        await setPasskeyEnabledForUser(effectiveUid, false).catch(() => {});
        if (ok) {
          showFeedback('ok', 'Passkey verification disabled. Email & password sign-in works directly.');
        }
      }
      return;
    }

    const caps = await getBiometricCapabilities();
    setBioCaps(caps);

    if (target === 'biometric' && !settings.privacy.appLock) {
      showFeedback('err', 'Enable App Lock with a PIN before turning on biometric unlock.');
      return;
    }

    if (target === 'passkey' && !caps.canUseGet && !caps.canUseCreate) {
      showFeedback(
        'err',
        caps.reasonIfUnavailable ||
          'Passkeys are not available in this browser or embedded preview.'
      );
      return;
    }

    if (target === 'biometric' && !caps.canUseGet) {
      showFeedback(
        'err',
        caps.reasonIfUnavailable ||
          'Biometric unlock is not available in this browser or embedded preview. Your App Lock PIN stays active.'
      );
      return;
    }

    // Never auto-trigger WebAuthn registration on switch toggle; require explicit "Add Passkey" action
    if (passkeys.length === 0) {
      showFeedback(
        'err',
        'No Passkey registered yet. Tap "Add Passkey" in Security > Passkeys below to register one manually.'
      );
      if (activeCategory !== 'security') {
        setActiveCategory('security');
      }
      return;
    }

    const ok = await applySettingsUpdate({
      ...settings,
      privacy: {
        ...settings.privacy,
        biometricLock: target === 'biometric' ? true : settings.privacy.biometricLock,
      },
      security: {
        ...settings.security,
        passkeyEnabled: target === 'passkey' ? true : settings.security.passkeyEnabled,
        biometricLock: target === 'biometric' ? true : settings.security.biometricLock,
      },
    });
    if (target === 'passkey' && effectiveUid) {
      await setPasskeyEnabledForUser(effectiveUid, true).catch(() => {});
    }
    if (ok) {
      showFeedback(
        'ok',
        target === 'biometric'
          ? 'Optional biometric unlock enabled for App Lock.'
          : 'Passkey verification enabled for account sign-in.'
      );
    }
  };

  const handleSaveAppLockPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    const clean = newPinInput.trim();
    if (!/^\d{4,6}$/.test(clean)) {
      setPinError('Enter a 4 to 6 digit numeric PIN.');
      return;
    }
    if (clean !== confirmPinInput.trim()) {
      setPinError('PIN codes do not match.');
      return;
    }
    const hash = await hashAppLockPin(clean, effectiveUid);
    const ok = await applySettingsUpdate({
      ...settings,
      privacy: {
        ...settings.privacy,
        appLock: true,
        appLockPinHash: hash,
      },
    });
    if (ok) {
      setPinSetupOpen(false);
      setNewPinInput('');
      setConfirmPinInput('');
      showFeedback('ok', 'App lock PIN saved.');
    }
  };

  const renderCategoryDetail = () => {
    if (!activeCategory) return null;

    switch (activeCategory) {
      case 'subscription':
        return (
          <div id="opt-sub-main" data-setting-target="opt-sub-main">
            <Suspense fallback={<div className="p-6 text-xs text-[#8696A0]">Loading subscription details...</div>}>
              <SubscriptionDashboardView
                billingStatus={billingStatus}
                loading={billingLoading}
                errorMsg={billingError}
                userName={profile.name}
                userHandle={profile.username}
                userAvatarUrl={profile.avatar}
                userAvatarColor={profile.avatarColor}
                onOpenPurchaseModal={onOpenBlueBadgePurchase}
                onRefresh={async () => {
                  await onRefreshBilling?.();
                }}
              />
            </Suspense>
          </div>
        );

      case 'pet_store':
        return (
          <div id="opt-pet-store-main" data-setting-target="opt-pet-store-main">
            <Suspense fallback={<div className="p-6 text-xs text-[#8696A0]">Loading Pet Store...</div>}>
              <PetStoreSettingsView
                uid={effectiveUid}
                userName={profile.name}
                petConfig={petConfig}
                onNotice={showFeedback}
              />
            </Suspense>
          </div>
        );

      case 'account':
        return (
          <div className="space-y-3 p-3 sm:p-4">
            <CollapsibleSection
              id="opt-account-security"
              title="Security Notifications & 2FA"
              subtitle="Login alerts & Two-step verification"
              icon={<KeyRound className="w-4 h-4 text-[#25D366]" />}
              defaultOpen={true}
              forceOpen={forcedOpenSectionId === 'opt-account-security'}
            >
              <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                <SwitchRow
                  icon={BellRing}
                  iconTone="text-[#25D366] bg-[#25D366]/10"
                  title="Security notifications"
                  subtitle="Receive alerts when security events or new logins occur"
                  checked={settings.account.securityNotifications}
                  onChange={(val) =>
                    void applySettingsUpdate({
                      ...settings,
                      account: { ...settings.account, securityNotifications: val },
                      security: { ...settings.security, showSecurityNotifications: val },
                    })
                  }
                />
                <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <SettingIconBadge icon={ShieldCheck} tone="text-emerald-400 bg-emerald-500/10" title="Two-step verification" />
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">
                        Two-step verification (TOTP 2FA)
                      </p>
                      <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5 leading-relaxed">
                        {totpStatus.enabled
                          ? `Active (${totpStatus.remainingBackupCodes} backup codes remaining)`
                          : 'Not configured — set up Authenticator App in Security Center'}
                      </p>
                    </div>
                  </div>
                  {totpStatus.enabled ? (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await disableTotpForUser(effectiveUid);
                          await applySettingsUpdate({
                            ...settings,
                            account: { ...settings.account, twoStepVerification: false },
                          });
                          showFeedback('ok', 'Two-step verification disabled.');
                        } catch (err) {
                          showFeedback('err', err instanceof Error ? err.message : 'Failed to disable 2FA.');
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-rose-500/15 text-rose-500 text-xs font-semibold shrink-0"
                    >
                      Disable
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveCategory('security')}
                      className="px-3.5 py-1.5 rounded-full bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-xs font-semibold shrink-0"
                    >
                      Set up
                    </button>
                  )}
                </div>
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              id="opt-account-info"
              title="Account Information"
              subtitle={`${profile.name} · ${profile.username}`}
              icon={<Users className="w-4 h-4 text-sky-400" />}
              defaultOpen={true}
              forceOpen={forcedOpenSectionId === 'opt-account-info'}
              headerAction={
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="text-xs font-semibold text-[#00A884] dark:text-[#25D366] hover:underline"
                >
                  Edit profile
                </button>
              }
            >
              <div className="p-4">
                <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/50 p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-[#8696A0]">Name</span>
                    <span className="font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">{profile.name}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-[#8696A0]">Username</span>
                    <span className="font-mono text-[#00A884] dark:text-[#25D366] truncate">{profile.username}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-[#8696A0]">Phone</span>
                    <span className="text-slate-900 dark:text-[#E9EDEF] tabular-nums">{profile.phone || 'Not linked'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-[#8696A0]">Email</span>
                    <span className="text-slate-900 dark:text-[#E9EDEF] truncate">{profile.email || 'Not set'}</span>
                  </div>
                  {profile.createdAt && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500 dark:text-[#8696A0]">Joined</span>
                      <span className="text-slate-900 dark:text-[#E9EDEF] tabular-nums">{profile.createdAt}</span>
                    </div>
                  )}
                </div>
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              id="opt-account-devices"
              title="Linked Devices & Active Sessions"
              subtitle="Manage devices signed in to your account"
              badge={`${devices.length} dev · ${sessions.filter((s) => !s.revoked).length} sess`}
              icon={<Smartphone className="w-4 h-4 text-[#25D366]" />}
              defaultOpen={true}
              forceOpen={forcedOpenSectionId === 'opt-account-devices'}
              headerAction={
                sessions.filter((s) => !s.revoked).length > 1 ? (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await revokeAllOtherSessions(effectiveUid);
                        showFeedback('ok', 'Signed out all other sessions.');
                      } catch (err) {
                        showFeedback('err', err instanceof Error ? err.message : 'Unable to revoke sessions.');
                      }
                    }}
                    className="text-xs font-semibold text-rose-500 hover:underline"
                  >
                    Log out others
                  </button>
                ) : undefined
              }
            >
              <div className="p-4">
                {devices.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">No linked devices recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {devices.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33]/60"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Smartphone className="w-4 h-4 text-[#25D366] shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                              {d.deviceName}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                              {d.platform} · Last active: {d.lastActiveText}
                            </p>
                          </div>
                        </div>
                        {onUnlinkDevice && (
                          <button
                            type="button"
                            disabled={unlinkingId === d.id}
                            onClick={async () => {
                              setUnlinkingId(d.id);
                              try {
                                await onUnlinkDevice(d.id);
                                showFeedback('ok', `Unlinked "${d.deviceName}".`);
                              } catch (err) {
                                showFeedback('err', err instanceof Error ? err.message : 'Failed to unlink device.');
                              } finally {
                                setUnlinkingId(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-500 text-[11px] font-semibold shrink-0 disabled:opacity-50"
                          >
                            {unlinkingId === d.id ? '...' : 'Unlink'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              id="opt-account-delete"
              title="Account Deletion"
              subtitle="Permanent account removal options"
              icon={<Trash2 className="w-4 h-4 text-rose-500" />}
              defaultOpen={false}
              forceOpen={forcedOpenSectionId === 'opt-account-delete'}
            >
              <div className="p-4">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmOpen(true)}
                  className="px-4 py-2.5 rounded-xl bg-rose-500/10 text-rose-500 text-sm font-semibold hover:bg-rose-500/20 transition-colors"
                >
                  Delete account
                </button>
                {deleteConfirmOpen && (
                  <div className="mt-3 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2">
                    <p className="text-xs text-rose-400 font-medium">
                      Account deletion permanently erases your profile and keys. Use the Help tab to submit a verified deletion request.
                    </p>
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmOpen(false)}
                      className="text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] underline"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            </CollapsibleSection>
          </div>
        );

      case 'privacy':
        return (
          <div className="space-y-3 pb-4">
            <StickySubNav
              tabs={[
                { id: 'all', label: 'All Privacy' },
                { id: 'visibility', label: 'Visibility & Receipts' },
                { id: 'applock', label: 'App Lock & Vault' },
                { id: 'ai', label: 'AI & Discover' },
                { id: 'blocked', label: 'Blocked', badge: blockedUsers.length },
              ]}
              activeId={detailSubTab}
              onSelect={setDetailSubTab}
            />
            <div className="px-3 sm:px-4 space-y-3">
              {(detailSubTab === 'all' || detailSubTab === 'visibility') && (
                <>
                <MarketplacePrivacySettingsCard />
                <CollapsibleSection
                  id="opt-privacy-visibility"
                  title="Presence, Visibility & Read Receipts"
                  subtitle="Online presence, profile visibility, timers & chat effects"
                  icon={<Lock className="w-4 h-4 text-[#25D366]" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-privacy-visibility'}
                >
                  <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                    {livePresenceAllowed && onUpdatePresenceStatus && (
                      <div className="p-5 space-y-2.5">
                        <div>
                          <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">
                            Live presence status
                          </p>
                          <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                            Choose how contacts see your availability. Invisible hides Online & Last Seen.
                          </p>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {PRESENCE_MODES.map((m) => {
                            const active = presenceStatus === m.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => void onUpdatePresenceStatus(m.id)}
                                className={`px-3 py-2 rounded-xl border text-left transition-colors ${
                                  active
                                    ? 'bg-[#25D366]/15 border-[#25D366] text-slate-900 dark:text-[#E9EDEF]'
                                    : 'bg-slate-50 dark:bg-[#202C33]/70 border-slate-200 dark:border-[#2A3942] text-slate-600 dark:text-[#8696A0]'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: m.dotColor }}
                                  />
                                  <span className="text-xs font-semibold">{m.label}</span>
                                </div>
                                <p className="text-[10px] opacity-80 mt-0.5 line-clamp-2">{m.description}</p>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <SelectRow
                      icon={Eye}
                      iconTone="text-emerald-400 bg-emerald-500/10"
                      title="Last seen & online"
                      value={settings.privacy.lastSeen}
                      options={['Everyone', 'My contacts', 'Nobody']}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          privacy: { ...settings.privacy, lastSeen: val as AppSettings['privacy']['lastSeen'] },
                        })
                      }
                    />
                    <SelectRow
                      icon={UserRound}
                      iconTone="text-teal-400 bg-teal-500/10"
                      title="Profile photo"
                      value={settings.privacy.profilePhoto}
                      options={['Everyone', 'My contacts', 'Nobody']}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          privacy: { ...settings.privacy, profilePhoto: val as AppSettings['privacy']['profilePhoto'] },
                        })
                      }
                    />
                    <SelectRow
                      icon={FileText}
                      iconTone="text-emerald-400 bg-emerald-500/10"
                      title="About"
                      value={settings.privacy.about}
                      options={['Everyone', 'My contacts', 'Nobody']}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          privacy: { ...settings.privacy, about: val as AppSettings['privacy']['about'] },
                        })
                      }
                    />
                    <SelectRow
                      icon={Users}
                      iconTone="text-teal-400 bg-teal-500/10"
                      title="Groups (who can add me)"
                      value={settings.privacy.groupPrivacy || 'Everyone'}
                      options={['Everyone', 'My contacts', 'Nobody']}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          privacy: {
                            ...settings.privacy,
                            groupPrivacy: val as AppSettings['privacy']['groupPrivacy'],
                          },
                        })
                      }
                    />
                    <SelectRow
                      icon={Clock}
                      iconTone="text-[#25D366] bg-[#25D366]/10"
                      title="Default message timer"
                      value={settings.privacy.disappearingTimer}
                      options={['Off', '24 hours', '7 days', '90 days']}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          privacy: {
                            ...settings.privacy,
                            disappearingTimer: val as AppSettings['privacy']['disappearingTimer'],
                          },
                        })
                      }
                    />
                    <VipSettingRow featureKey="read_receipt_control" className="px-2 py-1">
                      {({ disabled }) => (
                        <SwitchRow
                          icon={CheckCheck}
                          iconTone="text-sky-400 bg-sky-500/10"
                          title="Read Receipts"
                          subtitle="If turned off, you won't send or receive blue checkmarks in chats"
                          checked={settings.privacy.readReceipts}
                          onChange={(val) => {
                            if (disabled) return;
                            void applySettingsUpdate({
                              ...settings,
                              privacy: { ...settings.privacy, readReceipts: val },
                            });
                          }}
                        />
                      )}
                    </VipSettingRow>
                    <SwitchRow
                      icon={Footprints}
                      iconTone="text-emerald-400 bg-emerald-500/10"
                      title="Allow Profile Visitors"
                      subtitle="Track who viewed your profile and display Recent Visitors on your profile page"
                      checked={settings.privacy.allowProfileVisitors !== false}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          privacy: { ...settings.privacy, allowProfileVisitors: val },
                        })
                      }
                    />
                    <SwitchRow
                      icon={EyeOff}
                      iconTone="text-teal-400 bg-teal-500/10"
                      title="Share My Profile Visits"
                      subtitle="When off, your visits to other users' profiles stay private and unrecorded"
                      checked={settings.privacy.showMyVisitsToOthers !== false}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          privacy: { ...settings.privacy, showMyVisitsToOthers: val },
                        })
                      }
                    />
                    <SwitchRow
                      icon={CalendarHeart}
                      iconTone="text-[#25D366] bg-[#25D366]/10"
                      title="On This Day Memory Reminders"
                      subtitle="Show anniversary and past memory banners inside your friend chats"
                      checked={settings.privacy.memoryRemindersEnabled !== false}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          privacy: { ...settings.privacy, memoryRemindersEnabled: val },
                        })
                      }
                    />
                    <VipSettingRow featureKey="exclusive_chat_animations" className="px-2 py-1">
                      {({ disabled }) => (
                        <SwitchRow
                          icon={Sparkles}
                          iconTone="text-emerald-400 bg-emerald-500/10"
                          title="Chat Animations & Effects"
                          subtitle="Play interactive particle effects (confetti, hearts, fireworks) inside chats"
                          checked={settings.privacy.chatEffectsEnabled !== false}
                          onChange={(val) => {
                            if (disabled) return;
                            void applySettingsUpdate({
                              ...settings,
                              privacy: { ...settings.privacy, chatEffectsEnabled: val },
                            });
                          }}
                        />
                      )}
                    </VipSettingRow>
                  </div>
                </CollapsibleSection>
                </>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'applock') && (
                <CollapsibleSection
                  id="opt-privacy-applock"
                  title="App Lock PIN, Biometrics & Private Vault"
                  subtitle="Protect app launch and sensitive chats behind a PIN"
                  icon={<ShieldCheck className="w-4 h-4 text-sky-400" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-privacy-applock'}
                >
                  <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                    <div>
                      <SwitchRow
                        icon={Lock}
                        iconTone="text-[#25D366] bg-[#25D366]/10"
                        title="App lock"
                        subtitle={
                          settings.privacy.appLock
                            ? 'Protected by PIN & optional biometric unlock'
                            : 'Require a 4-6 digit PIN to open the app (with optional biometrics where supported)'
                        }
                        checked={settings.privacy.appLock}
                        onChange={(val) => {
                          if (!val) {
                            setPinSetupOpen(false);
                            void applySettingsUpdate({
                              ...settings,
                              privacy: { ...settings.privacy, appLock: false, biometricLock: false },
                              security: { ...settings.security, biometricLock: false },
                            });
                            return;
                          }
                          if (settings.privacy.appLockPinHash) {
                            void applySettingsUpdate({
                              ...settings,
                              privacy: { ...settings.privacy, appLock: true },
                            });
                          } else {
                            setPinSetupOpen(true);
                          }
                        }}
                      />
                      {settings.privacy.appLockPinHash && !pinSetupOpen && (
                        <div className="px-5 pb-3 -mt-1 flex items-center justify-between">
                          <span className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                            App Lock PIN configured
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setPinError(null);
                              setNewPinInput('');
                              setConfirmPinInput('');
                              setPinSetupOpen(true);
                            }}
                            className="text-xs font-semibold text-[#00A884] dark:text-[#25D366] hover:underline"
                          >
                            Change PIN
                          </button>
                        </div>
                      )}
                      {pinSetupOpen && (
                        <form
                          onSubmit={handleSaveAppLockPin}
                          className="mx-5 mb-4 p-3.5 rounded-2xl bg-slate-50 dark:bg-[#202C33]/70 border border-slate-200 dark:border-[#2A3942] space-y-2.5"
                        >
                          <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF]">
                            {settings.privacy.appLockPinHash
                              ? 'Update App Lock PIN (4-6 digits)'
                              : 'Set an App Lock PIN (4-6 digits)'}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              value={newPinInput}
                              onChange={(e) => setNewPinInput(e.target.value.replace(/[^\d]/g, ''))}
                              placeholder="Enter PIN"
                              className="h-9 px-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                            />
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              value={confirmPinInput}
                              onChange={(e) => setConfirmPinInput(e.target.value.replace(/[^\d]/g, ''))}
                              placeholder="Confirm PIN"
                              className="h-9 px-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                            />
                          </div>
                          {pinError && <p className="text-[11px] text-rose-500">{pinError}</p>}
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPinSetupOpen(false);
                                setPinError(null);
                              }}
                              className="px-3 py-1.5 rounded-lg text-xs text-slate-500 dark:text-[#8696A0]"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="px-4 py-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold"
                            >
                              {settings.privacy.appLockPinHash ? 'Save PIN' : 'Enable App Lock'}
                            </button>
                          </div>
                        </form>
                      )}
                      {settings.privacy.appLock && passkeys.length > 0 && bioCaps?.canUseGet && (
                        <SwitchRow
                          icon={Fingerprint}
                          iconTone="text-teal-400 bg-teal-500/10"
                          title="Unlock with biometrics / passkey"
                          subtitle="Optional fingerprint or Face ID prompt on App Lock screen"
                          checked={Boolean(settings.privacy.biometricLock)}
                          onChange={(val) => void handleToggleBiometricOrPasskey(val, 'biometric')}
                        />
                      )}
                    </div>
                    {vaultAllowed && onOpenVaultPinSetup && (
                      <div className="p-4 sm:p-5 space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <SettingIconBadge icon={KeyRound} tone="text-[#25D366] bg-[#25D366]/10" title="Private Chat Vault" />
                            <div className="min-w-0">
                              <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">
                                Private Chat Vault
                              </p>
                              <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                                {vaultConfig.pinHash
                                  ? `${vaultConfig.lockedChatIds.length} chat(s) locked · PIN configured`
                                  : 'Protect sensitive conversations behind a dedicated Vault PIN or biometric passkey'}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={onOpenVaultPinSetup}
                            className="px-3.5 py-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold shrink-0 inline-flex items-center gap-1.5 hover:bg-[#1fbe5d] transition-colors"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>{vaultConfig.pinHash ? 'Change PIN' : 'Set Vault PIN'}</span>
                          </button>
                        </div>
                        {vaultConfig.lockedChatIds.length > 0 && onLockAllVaultChats && (
                          <button
                            type="button"
                            onClick={() => {
                              onLockAllVaultChats();
                              showFeedback('ok', 'All Private Vault chats locked.');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-slate-700 dark:text-[#E9EDEF] inline-flex items-center gap-1.5"
                          >
                            <Lock className="w-3.5 h-3.5 text-[#25D366]" />
                            <span>Lock Vault Chats Now</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </CollapsibleSection>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'ai') && (
                <CollapsibleSection
                  id="opt-privacy-ai-shield"
                  title="AI Harassment & Toxicity Shield"
                  subtitle="Protect your chats from abusive, threatening & toxic messages"
                  icon={<ShieldAlert className="w-4 h-4 text-[#25D366]" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-privacy-ai-shield'}
                >
                  <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                    <SwitchRow
                      icon={ShieldAlert}
                      iconTone="text-[#25D366] bg-[#25D366]/10"
                      title="AI Harassment & Toxicity Shield"
                      subtitle="Automatically hide abusive, threatening or toxic incoming messages and check outgoing chats (English, বাংলা & Banglish). You can turn this off anytime."
                      checked={settings.privacy.aiHarassmentShieldEnabled !== false}
                      onChange={(val) => {
                        setAiHarassmentShieldEnabled(val);
                        void applySettingsUpdate({
                          ...settings,
                          privacy: { ...settings.privacy, aiHarassmentShieldEnabled: val },
                        });
                      }}
                    />
                  </div>
                </CollapsibleSection>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'ai') &&
                ((aiCompanionAllowed && onUpdateCompanionPrivacy) || onUpdateDiscoverPrivacy) && (
                  <CollapsibleSection
                    id="opt-privacy-ai"
                    title="AI Companion & Discover Privacy"
                    subtitle="Control smart replies, AI summaries and public Discover visibility"
                    icon={<Bot className="w-4 h-4 text-[#25D366]" />}
                    defaultOpen={true}
                    forceOpen={forcedOpenSectionId === 'opt-privacy-ai'}
                  >
                    <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                      {aiCompanionAllowed && onUpdateCompanionPrivacy && (
                        <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                          <VipSettingRow featureKey="ai_companion" className="px-2 py-1">
                            {({ disabled }) => (
                              <SwitchRow
                                icon={Bot}
                                iconTone="text-[#25D366] bg-[#25D366]/10"
                                title="AI Companion: read recent messages on tap"
                                subtitle="Off by default. When turned on, AI Companion can suggest replies only when you tap it."
                                checked={Boolean(companionPrivacy.allowChatReadOnInvoke)}
                                onChange={(val) => {
                                  if (disabled) return;
                                  void onUpdateCompanionPrivacy({
                                    ...companionPrivacy,
                                    allowChatReadOnInvoke: val,
                                    updatedAtMs: Date.now(),
                                  });
                                }}
                              />
                            )}
                          </VipSettingRow>
                          <VipSettingRow featureKey="smart_reply" className="px-2 py-1">
                            {({ disabled }) => (
                              <SwitchRow
                                icon={Wand2}
                                iconTone="text-emerald-400 bg-emerald-500/10"
                                title="AI Companion: contextual quick replies"
                                subtitle="Show 3 one-tap smart reply suggestions above the message bar based on the last received message"
                                checked={companionPrivacy.allowReplySuggestions !== false}
                                onChange={(val) => {
                                  if (disabled) return;
                                  void onUpdateCompanionPrivacy({
                                    ...companionPrivacy,
                                    allowReplySuggestions: val,
                                    updatedAtMs: Date.now(),
                                  });
                                }}
                              />
                            )}
                          </VipSettingRow>
                          <SwitchRow
                            icon={MessageSquareText}
                            iconTone="text-teal-400 bg-teal-500/10"
                            title="AI Companion: allow conversation summaries"
                            subtitle="Permit summarizing recent messages inside a chat when you request a summary"
                            checked={Boolean(companionPrivacy.allowConversationSummary)}
                            onChange={(val) =>
                              void onUpdateCompanionPrivacy({
                                ...companionPrivacy,
                                allowConversationSummary: val,
                                updatedAtMs: Date.now(),
                              })
                            }
                          />
                        </div>
                      )}
                      {onUpdateDiscoverPrivacy && (
                        <>
                          <SwitchRow
                            icon={Lock}
                            iconTone="text-emerald-400 bg-emerald-500/10"
                            title="Private account (Discover)"
                            subtitle="Require follow approval before users can see followers-only profile details and posts"
                            checked={discoverPrivacy === 'private'}
                            onChange={(val) =>
                              void onUpdateDiscoverPrivacy({
                                accountPrivacy: val ? 'private' : 'public',
                              }).catch((err) =>
                                showFeedback(
                                  'err',
                                  err instanceof Error ? err.message : 'Unable to update Discover privacy.'
                                )
                              )
                            }
                          />
                          <SwitchRow
                            icon={Compass}
                            iconTone="text-teal-400 bg-teal-500/10"
                            title="Show my profile in Discover"
                            subtitle="Allow other Nexus users to find your public profile in People and Suggested Friends"
                            checked={discoverable}
                            onChange={(val) =>
                              void onUpdateDiscoverPrivacy({ discoverable: val }).catch((err) =>
                                showFeedback(
                                  'err',
                                  err instanceof Error ? err.message : 'Unable to update visibility.'
                                )
                              )
                            }
                          />
                        </>
                      )}
                    </div>
                  </CollapsibleSection>
                )}

              {(detailSubTab === 'all' || detailSubTab === 'blocked') && (
                <CollapsibleSection
                  id="opt-privacy-blocked"
                  title="Blocked Contacts"
                  subtitle="Manage accounts restricted from contacting you"
                  badge={blockedUsers.length}
                  icon={<Shield className="w-4 h-4 text-rose-400" />}
                  defaultOpen={blockedUsers.length > 0 || detailSubTab === 'blocked'}
                  forceOpen={forcedOpenSectionId === 'opt-privacy-blocked' || detailSubTab === 'blocked'}
                >
                  <div className="p-4 space-y-2.5">
                    {blockedUsers.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                        You have not blocked any users. Blocked contacts cannot message you.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {blockedUsers.map((blk) => (
                          <div
                            key={blk.id}
                            className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33]"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                                {blk.blockedName}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                                {blk.blockedUsername}
                              </p>
                            </div>
                            {onUnblockUser && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await onUnblockUser(blk.blockedUid);
                                    showFeedback('ok', `Unblocked ${blk.blockedName}.`);
                                  } catch (err) {
                                    showFeedback('err', err instanceof Error ? err.message : 'Unable to unblock user.');
                                  }
                                }}
                                className="px-3 py-1 rounded-full bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-xs font-semibold"
                              >
                                Unblock
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </CollapsibleSection>
              )}
            </div>
          </div>
        );

      case 'lists':
        return (
          <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                  Saved contacts ({contacts.length})
                </p>
              </div>
              {contacts.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                  No saved contacts yet. Open any user profile or start a new chat to add contacts.
                </p>
              ) : (
                <div className="space-y-2">
                  {contacts.map((c) => (
                    <div
                      key={c.contactUid}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar name={c.fullName} src={c.avatarUrl} color={c.avatarColor} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                            {c.fullName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                            {c.username}
                          </p>
                        </div>
                      </div>
                      {onRemoveContact && (
                        <button
                          type="button"
                          onClick={() => void onRemoveContact(c.contactUid)}
                          className="px-3 py-1 rounded-full bg-rose-500/15 text-rose-500 text-xs font-semibold shrink-0"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 space-y-3">
              <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                Blocked accounts ({blockedUsers.length})
              </p>
              {blockedUsers.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                  No blocked accounts.
                </p>
              ) : (
                <div className="space-y-2">
                  {blockedUsers.map((blk) => (
                    <div
                      key={blk.id}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                          {blk.blockedName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                          {blk.blockedUsername}
                        </p>
                      </div>
                      {onUnblockUser && (
                        <button
                          type="button"
                          onClick={() => void onUnblockUser(blk.blockedUid)}
                          className="px-3 py-1 rounded-full bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-xs font-semibold"
                        >
                          Unblock
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );

      case 'security':
        return (
          <div className="p-3 sm:p-4 space-y-3">
            <div className="rounded-2xl bg-[#25D366]/10 border border-[#25D366]/25 p-4 flex items-start gap-3">
              <ShieldCheck className="w-6 h-6 text-[#25D366] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                  Your chats and calls are private
                </p>
                <p className="text-xs text-slate-600 dark:text-[#8696A0] mt-1 leading-relaxed">
                  Private messaging permissions, block enforcement, TOTP 2FA, WebAuthn passkeys, and device verification keep your account secure.
                </p>
              </div>
            </div>
            <CollapsibleSection
              id="opt-security-alerts"
              title="Security Alerts, Passkeys & Biometrics"
              subtitle="Login warnings & hardware unlock toggles"
              icon={<Shield className="w-4 h-4 text-[#25D366]" />}
              defaultOpen={true}
              forceOpen={forcedOpenSectionId === 'opt-security-alerts'}
            >
              <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                <SwitchRow
                  icon={BellRing}
                  iconTone="text-[#25D366] bg-[#25D366]/10"
                  title="Show security notifications on this device"
                  subtitle="Get notified on logins from unrecognized IPs or security changes"
                  checked={settings.security.showSecurityNotifications}
                  onChange={(val) =>
                    void applySettingsUpdate({
                      ...settings,
                      account: { ...settings.account, securityNotifications: val },
                      security: { ...settings.security, showSecurityNotifications: val },
                    })
                  }
                />
                <SwitchRow
                  icon={ShieldAlert}
                  iconTone="text-emerald-400 bg-emerald-500/10"
                  title="AI Harassment & Toxicity Shield"
                  subtitle="Auto-filter toxic, abusive & harassing messages (English, বাংলা & Banglish)"
                  checked={settings.privacy.aiHarassmentShieldEnabled !== false}
                  onChange={(val) => {
                    setAiHarassmentShieldEnabled(val);
                    void applySettingsUpdate({
                      ...settings,
                      privacy: { ...settings.privacy, aiHarassmentShieldEnabled: val },
                    });
                  }}
                />
                {(() => {
                  const effectivePasskeyEnabled =
                    passkeys.length > 0 &&
                    (typeof totpStatus.passkeyEnabled === 'boolean'
                      ? totpStatus.passkeyEnabled
                      : settings.security.passkeyEnabled !== false);
                  return (
                    <SwitchRow
                      icon={KeyRound}
                      iconTone="text-teal-400 bg-teal-500/10"
                      title="Passkeys"
                      subtitle={
                        passkeys.length > 0
                          ? effectivePasskeyEnabled
                            ? `${passkeys.length} registered passkey(s) — verified on login`
                            : `${passkeys.length} registered passkey(s) — currently paused`
                          : bioCaps && !bioCaps.canUseCreate
                            ? bioCaps.shortStatusLabel
                            : 'Optional — register manually in Passkeys section below'
                      }
                      checked={effectivePasskeyEnabled}
                      onChange={(val) => void handleToggleBiometricOrPasskey(val, 'passkey')}
                    />
                  );
                })()}
                {passkeys.length > 0 && bioCaps?.canUseGet && (
                  <SwitchRow
                    icon={Fingerprint}
                    iconTone="text-[#25D366] bg-[#25D366]/10"
                    title="Biometric lock"
                    subtitle="Optional fingerprint or Face ID button on App Lock screen"
                    checked={Boolean(settings.privacy.biometricLock || settings.security.biometricLock)}
                    onChange={(val) => void handleToggleBiometricOrPasskey(val, 'biometric')}
                  />
                )}
              </div>
            </CollapsibleSection>

            {effectiveUid && (
              <CollapsibleSection
                id="opt-security-center"
                title="Passkeys, 2FA & Session Security"
                subtitle="Configure TOTP, passkey credentials and active logins"
                icon={<KeyRound className="w-4 h-4 text-sky-400" />}
                defaultOpen={true}
                forceOpen={forcedOpenSectionId === 'opt-security-center'}
              >
                <div className="p-3 sm:p-4" data-guide-target="settings-passkeys-section">
                  <Suspense fallback={<div className="py-4 text-xs text-[#8696A0]">Loading Security Center...</div>}>
                    <SecurityCenterView
                      uid={effectiveUid}
                      email={profile.email}
                      displayName={profile.name}
                      title="Passkeys, 2FA & Session Security"
                      appLockPinHash={settings.privacy.appLockPinHash}
                      userPhone={profile.phone}
                      passkeyEnabled={
                        passkeys.length > 0 &&
                        (typeof totpStatus.passkeyEnabled === 'boolean'
                          ? totpStatus.passkeyEnabled
                          : settings.security.passkeyEnabled !== false)
                      }
                      onTogglePasskeyEnabled={(val) => handleToggleBiometricOrPasskey(val, 'passkey')}
                    />
                  </Suspense>
                </div>
              </CollapsibleSection>
            )}
          </div>
        );

      case 'notifications':
        return (
          <div className="space-y-3 pb-4">
            <StickySubNav
              tabs={[
                { id: 'all', label: 'All Alerts' },
                { id: 'alerts', label: 'Messages & Groups' },
                { id: 'tones', label: 'Sounds & Vibration' },
                { id: 'dnd', label: 'DND & Priority' },
                { id: 'push', label: 'Web Push Devices', badge: pushDevices.length },
              ]}
              activeId={detailSubTab}
              onSelect={setDetailSubTab}
            />
            <div className="px-3 sm:px-4 space-y-3">
              {(detailSubTab === 'all' || detailSubTab === 'alerts') && (
                <CollapsibleSection
                  id="opt-notif-alerts"
                  title="Master & Chat Notifications"
                  subtitle="Control all alerts, direct messages and group messages"
                  icon={<Bell className="w-4 h-4 text-[#25D366]" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-notif-alerts'}
                >
                  <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                    <SwitchRow
                      icon={Bell}
                      iconTone="text-[#25D366] bg-[#25D366]/10"
                      title="All notifications"
                      subtitle="Master switch to turn all message, group, and background push alerts ON or OFF"
                      checked={settings.notifications.allNotificationsEnabled !== false}
                      onChange={(val) => {
                        void applySettingsUpdate({
                          ...settings,
                          notifications: { ...settings.notifications, allNotificationsEnabled: val },
                        });
                        if (val) {
                          const caps = getNotificationCapabilities();
                          setPushCaps(caps);
                          if (caps.permission === 'default') {
                            setNotifGuideOpen(true);
                          } else if (
                            caps.permission === 'granted' &&
                            onEnablePushNotifications &&
                            !pushDevices.some((d) => d.deviceId === getOrCreateDeviceId(effectiveUid))
                          ) {
                            void onEnablePushNotifications().then((res) => {
                              setPushCaps(getNotificationCapabilities());
                              setPushStatusMsg(res.message);
                              void fetchRegisteredPushDevices(effectiveUid)
                                .then(setPushDevices)
                                .catch(() => {});
                            });
                          }
                        }
                      }}
                    />
                    <SwitchRow
                      icon={MessagesSquare}
                      iconTone="text-emerald-400 bg-emerald-500/10"
                      title="Message notifications"
                      subtitle="Receive visual & audio alerts for incoming direct messages"
                      checked={settings.notifications.messageNotifications !== false}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          notifications: { ...settings.notifications, messageNotifications: val },
                        })
                      }
                    />
                    <SwitchRow
                      icon={Users}
                      iconTone="text-teal-400 bg-teal-500/10"
                      title="Group notifications"
                      subtitle="Receive alerts for community and group messages"
                      checked={settings.notifications.groupNotifications}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          notifications: { ...settings.notifications, groupNotifications: val },
                        })
                      }
                    />
                  </div>
                </CollapsibleSection>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'tones') && (
                <CollapsibleSection
                  id="opt-notif-tones"
                  title="Tones, Ringtones, Vibration & Music"
                  subtitle="Conversation sounds, vibration mode & background soundtrack"
                  icon={<Volume2 className="w-4 h-4 text-[#25D366]" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-notif-tones'}
                >
                  <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                    <SwitchRow
                      icon={Volume2}
                      iconTone="text-[#25D366] bg-[#25D366]/10"
                      title="Conversation tones"
                      subtitle="Play sounds for incoming and outgoing messages"
                      checked={settings.notifications.conversationTones}
                      onChange={(val) => {
                        if (val) playNotificationTone(settings.notifications.messageTone);
                        void applySettingsUpdate({
                          ...settings,
                          notifications: { ...settings.notifications, conversationTones: val },
                        });
                      }}
                    />
                    <SelectRow
                      icon={BellRing}
                      iconTone="text-emerald-400 bg-emerald-500/10"
                      title="Message notification tone"
                      value={settings.notifications.messageTone}
                      options={['Chime (Default)', 'Emerald Drop', 'Soft Woodblock', 'Silent']}
                      onChange={(val) => {
                        playNotificationTone(val);
                        void applySettingsUpdate({
                          ...settings,
                          notifications: { ...settings.notifications, messageTone: val },
                        });
                      }}
                    />
                    <SelectRow
                      icon={PhoneCall}
                      iconTone="text-teal-400 bg-teal-500/10"
                      title="Call ringtone"
                      value={settings.notifications.callRingtone}
                      options={['Emerald Pulse', 'Classic Ring', 'Warm Marimba', 'Silent']}
                      onChange={(val) => {
                        playRingtonePreview(val);
                        void applySettingsUpdate({
                          ...settings,
                          notifications: { ...settings.notifications, callRingtone: val },
                        });
                      }}
                    />
                    <SelectRow
                      icon={Vibrate}
                      iconTone="text-emerald-400 bg-emerald-500/10"
                      title="Vibrate"
                      value={settings.notifications.vibrate}
                      options={['Default', 'Short', 'Long', 'Off']}
                      onChange={(val) => {
                        const mode = val as AppSettings['notifications']['vibrate'];
                        triggerDeviceVibration(mode);
                        void applySettingsUpdate({
                          ...settings,
                          notifications: { ...settings.notifications, vibrate: mode },
                        });
                      }}
                    />
                    <SwitchRow
                      icon={Music}
                      iconTone="text-teal-400 bg-teal-500/10"
                      title="Background music"
                      subtitle={
                        bgMusicConfigured
                          ? effectiveBgMusicEnabled
                            ? 'Playing admin background soundtrack while using the app'
                            : 'Muted by you — turn on anytime to listen again'
                          : 'No background soundtrack is currently active'
                      }
                      checked={effectiveBgMusicEnabled}
                      onChange={(val) => {
                        if (onToggleBgMusic) {
                          onToggleBgMusic(val);
                        } else {
                          void applySettingsUpdate({
                            ...settings,
                            notifications: { ...settings.notifications, bgMusicEnabled: val },
                          });
                        }
                      }}
                    />
                  </div>
                </CollapsibleSection>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'dnd') && (
                <CollapsibleSection
                  id="opt-notif-dnd"
                  title="Do Not Disturb (DND) & Priority Previews"
                  subtitle="Quiet hours schedule & heads-up notification display"
                  icon={<BellOff className="w-4 h-4 text-amber-400" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-notif-dnd'}
                >
                  <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                    <SwitchRow
                      icon={Zap}
                      iconTone="text-amber-400 bg-amber-500/10"
                      title="High priority notifications"
                      subtitle="Show floating heads-up banners at the top of the screen"
                      checked={settings.notifications.highPriorityNotifications}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          notifications: { ...settings.notifications, highPriorityNotifications: val },
                        })
                      }
                    />
                    <SwitchRow
                      icon={Eye}
                      iconTone="text-emerald-400 bg-emerald-500/10"
                      title="Show message previews"
                      subtitle="Display message text inside heads-up & system notifications"
                      checked={settings.notifications.showMessagePreview !== false}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          notifications: { ...settings.notifications, showMessagePreview: val },
                        })
                      }
                    />
                    <SwitchRow
                      icon={BellOff}
                      iconTone="text-teal-400 bg-teal-500/10"
                      title="Do Not Disturb (DND)"
                      subtitle="Silence pop-ups, chimes, and vibration during quiet hours"
                      checked={Boolean(settings.notifications.dndEnabled)}
                      onChange={(val) =>
                        void applySettingsUpdate({
                          ...settings,
                          notifications: {
                            ...settings.notifications,
                            dndEnabled: val,
                            dndStartHour: settings.notifications.dndStartHour ?? 22,
                            dndEndHour: settings.notifications.dndEndHour ?? 7,
                          },
                        })
                      }
                    />
                    {settings.notifications.dndEnabled && (
                      <div className="px-5 py-3.5 grid grid-cols-2 gap-3 bg-slate-50/70 dark:bg-[#202C33]/35">
                        <label className="text-xs text-slate-600 dark:text-[#8696A0]">
                          Quiet start hour
                          <select
                            value={settings.notifications.dndStartHour ?? 22}
                            onChange={(e) =>
                              void applySettingsUpdate({
                                ...settings,
                                notifications: { ...settings.notifications, dndStartHour: Number(e.target.value) },
                              })
                            }
                            className="mt-1 w-full h-9 px-2.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                          >
                            {Array.from({ length: 24 }, (_, h) => (
                              <option key={h} value={h}>
                                {String(h).padStart(2, '0')}:00
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-xs text-slate-600 dark:text-[#8696A0]">
                          Quiet end hour
                          <select
                            value={settings.notifications.dndEndHour ?? 7}
                            onChange={(e) =>
                              void applySettingsUpdate({
                                ...settings,
                                notifications: { ...settings.notifications, dndEndHour: Number(e.target.value) },
                              })
                            }
                            className="mt-1 w-full h-9 px-2.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                          >
                            {Array.from({ length: 24 }, (_, h) => (
                              <option key={h} value={h}>
                                {String(h).padStart(2, '0')}:00
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}
                  </div>
                </CollapsibleSection>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'push') && onEnablePushNotifications && (
                <CollapsibleSection
                  id="opt-notif-push"
                  title="Background Push & Registered Devices"
                  subtitle="Web Push status, Android FCM sync & test delivery"
                  badge={pushDevices.length > 0 ? `${pushDevices.length} active` : undefined}
                  icon={<Smartphone className="w-4 h-4 text-[#25D366]" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-notif-push'}
                >
                  <div className="p-5 space-y-3.5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">
                          Background push notifications
                        </p>
                        <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5 leading-relaxed">
                          {pushStatusMsg ||
                            (pushCaps.isIOS && !pushCaps.isStandalonePwa
                              ? 'On iPhone/iPad, tap Share → Add to Home Screen first to enable background Web Push.'
                              : pushCaps.permission === 'granted'
                                ? pushCaps.supportsInlineReply
                                  ? 'Enabled on this device with inline Quick Reply and Mark as Read actions.'
                                  : 'Enabled on this device. Tapping Reply opens this chat with the composer ready.'
                                : `Allow real-time Web Push alerts even when ${resolvedAppName} is in the background.`)}
                        </p>
                        {pushStatusErr && (
                          <p className="text-xs text-rose-400 mt-1 leading-relaxed">{pushStatusErr}</p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded-full font-medium ${
                              pushCaps.permission === 'granted'
                                ? 'bg-[#25D366]/15 text-[#25D366]'
                                : pushCaps.permission === 'denied'
                                  ? 'bg-rose-500/15 text-rose-400'
                                  : 'bg-slate-200 dark:bg-[#202C33] text-slate-600 dark:text-[#8696A0]'
                            }`}
                          >
                            {pushCaps.permission === 'granted'
                              ? 'Permission Granted'
                              : pushCaps.permission === 'denied'
                                ? 'Blocked in Browser'
                                : pushCaps.permission === 'unsupported'
                                  ? 'Unavailable Here'
                                  : 'Permission Not Requested'}
                          </span>
                          {pushCaps.permission === 'granted' && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-[#202C33] text-slate-600 dark:text-[#8696A0]">
                              {pushCaps.supportsInlineReply
                                ? 'Inline Reply Supported'
                                : 'Reply Opens Composer'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={async () => {
                          if (pushCaps.permission !== 'granted') {
                            setNotifGuideOpen(true);
                            return;
                          }
                          setPushBusy(true);
                          setPushStatusErr(null);
                          try {
                            const res = await onEnablePushNotifications();
                            setPushCaps(getNotificationCapabilities());
                            setPushStatusMsg(res.message);
                            const devs = await fetchRegisteredPushDevices(effectiveUid);
                            setPushDevices(devs);
                            void getPushDiagnostics(effectiveUid)
                              .then(setPushDiagnostics)
                              .catch(() => {});
                          } catch (err) {
                            setPushStatusErr(
                              err instanceof Error ? err.message : 'Unable to request push permission.'
                            );
                          } finally {
                            setPushBusy(false);
                          }
                        }}
                        className="px-4 py-2 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] disabled:opacity-50 shrink-0"
                      >
                        {pushBusy
                          ? 'Enabling...'
                          : pushDevices.some((d) => d.deviceId === getOrCreateDeviceId(effectiveUid))
                            ? 'Refresh Push'
                            : 'Enable Push'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setNotifGuideOpen(true)}
                        className="px-3.5 py-2 rounded-full bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs font-medium text-slate-700 dark:text-[#E9EDEF] shrink-0"
                      >
                        How notifications work
                      </button>

                      {pushDevices.some((d) => d.deviceId === getOrCreateDeviceId(effectiveUid)) && (
                        <>
                          <button
                            type="button"
                            disabled={testPushBusy}
                            onClick={async () => {
                              setTestPushBusy(true);
                              setPushStatusErr(null);
                              try {
                                const res = await sendTestPushNotification();
                                setPushStatusMsg(
                                  `Test push sent to ${res.delivered} device${res.delivered === 1 ? '' : 's'}.`
                                );
                              } catch (err) {
                                setPushStatusErr(
                                  err instanceof Error ? err.message : 'Failed to send test push.'
                                );
                              } finally {
                                setTestPushBusy(false);
                              }
                            }}
                            className="px-3.5 py-2 rounded-full bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs font-medium text-slate-800 dark:text-[#E9EDEF] disabled:opacity-50"
                          >
                            {testPushBusy ? 'Sending...' : 'Send Test Push'}
                          </button>

                          <button
                            type="button"
                            disabled={pushBusy}
                            onClick={async () => {
                              setPushBusy(true);
                              setPushStatusErr(null);
                              try {
                                const res = await disablePushNotificationsForUser(effectiveUid);
                                setPushStatusMsg(res.message);
                                setPushDevices(await fetchRegisteredPushDevices(effectiveUid));
                                void getPushDiagnostics(effectiveUid)
                                  .then(setPushDiagnostics)
                                  .catch(() => {});
                              } catch (err) {
                                setPushStatusErr(
                                  err instanceof Error ? err.message : 'Could not disable push.'
                                );
                              } finally {
                                setPushBusy(false);
                              }
                            }}
                            className="px-3.5 py-2 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-400 disabled:opacity-50"
                          >
                            Disable on This Device
                          </button>
                        </>
                      )}
                    </div>

                    {pushDiagnostics && (
                      <div className="rounded-xl bg-slate-50 dark:bg-[#182229] border border-slate-200/70 dark:border-[#2A3942] px-3.5 py-2.5 text-[11px] space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-700 dark:text-[#E9EDEF]">
                            Push Pipeline Status
                          </span>
                          <span
                            className={`font-medium ${
                              pushDiagnostics.webPushSubscribed && pushDiagnostics.serverWebPushReady
                                ? 'text-[#00A884] dark:text-[#25D366]'
                                : 'text-amber-500 dark:text-amber-300'
                            }`}
                          >
                            {pushDiagnostics.webPushSubscribed
                              ? 'Background Web Push Active'
                              : 'Web Push Not Subscribed Yet'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-600 dark:text-[#8696A0]">
                          <span>
                            Service Worker:{' '}
                            <strong className="text-slate-800 dark:text-[#E9EDEF]">
                              {pushDiagnostics.rootSwRegistered ? 'Ready' : 'Initializing'}
                            </strong>
                          </span>
                          <span>
                            VAPID Server:{' '}
                            <strong className="text-slate-800 dark:text-[#E9EDEF]">
                              {pushDiagnostics.serverWebPushReady ? 'Connected' : 'Pending'}
                            </strong>
                          </span>
                          <span>
                            FCM Registration:{' '}
                            <strong className="text-slate-800 dark:text-[#E9EDEF]">
                              {pushDiagnostics.fcmTokenPresent
                                ? 'Active'
                                : pushDiagnostics.fcmWebVapidConfigured
                                  ? 'Pending Grant'
                                  : 'Requires VAPID Env'}
                            </strong>
                          </span>
                          <span>
                            Environment:{' '}
                            <strong className="text-slate-800 dark:text-[#E9EDEF]">
                              {pushDiagnostics.capabilities.isStandalonePwa
                                ? 'Installed PWA'
                                : pushDiagnostics.capabilities.isAndroid
                                  ? 'Android Browser'
                                  : 'Web Browser'}
                            </strong>
                          </span>
                        </div>
                        {!pushDiagnostics.fcmWebVapidConfigured && (
                          <p className="text-[10.5px] text-amber-600 dark:text-amber-300/90 leading-snug pt-0.5">
                            Note: Web Push delivery works directly via your app server. To also mirror tokens via Firebase Cloud Messaging when app server is offline, set VITE_FIREBASE_VAPID_KEY and deploy Cloud Functions on Firebase Blaze.
                          </p>
                        )}
                      </div>
                    )}

                    {pushDevices.length > 0 && (
                      <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-[#202C33]">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#8696A0]">
                          Registered Push Devices ({pushDevices.length})
                        </p>
                        {pushDevices.map((dev) => {
                          const isCurrent = dev.deviceId === getOrCreateDeviceId(effectiveUid);
                          return (
                            <div
                              key={dev.deviceId}
                              className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#202C33]/65"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-slate-800 dark:text-[#E9EDEF] truncate">
                                  {dev.deviceName}
                                  {isCurrent ? ' (This device)' : ''}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                                  {dev.platform} ·{' '}
                                  {dev.supportsInlineReply ? 'Inline Quick Reply' : 'Composer Fallback'}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={revokingPushId === dev.deviceId}
                                onClick={async () => {
                                  setRevokingPushId(dev.deviceId);
                                  setPushStatusErr(null);
                                  try {
                                    await revokePushDevice(effectiveUid, dev.deviceId);
                                    setPushDevices(await fetchRegisteredPushDevices(effectiveUid));
                                  } catch (err) {
                                    setPushStatusErr(
                                      err instanceof Error ? err.message : 'Unable to remove device.'
                                    );
                                  } finally {
                                    setRevokingPushId(null);
                                  }
                                }}
                                className="text-[11px] font-medium text-rose-400 hover:underline shrink-0 disabled:opacity-50"
                              >
                                {revokingPushId === dev.deviceId ? 'Removing...' : 'Remove'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {onOpenUpdateHistory && (
                      <div className="pt-2 border-t border-slate-100 dark:border-[#202C33]">
                        <button
                          type="button"
                          onClick={onOpenUpdateHistory}
                          className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33]/65 hover:bg-slate-100 dark:hover:bg-[#202C33] text-left transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <History className="w-4 h-4 text-[#25D366] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] truncate">
                                App Update &amp; Notification History
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                                View past release announcements and update statuses
                              </p>
                            </div>
                          </div>
                          {unreadUpdateCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[#25D366] text-[#0B141A] text-[10px] font-bold shrink-0">
                              {unreadUpdateCount} new
                            </span>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </CollapsibleSection>
              )}
            </div>
          </div>
        );

      case 'chats':
        return (
          <div className="space-y-3 pb-4">
            <StickySubNav
              tabs={[
                { id: 'all', label: 'All Chat' },
                { id: 'studio', label: 'Theme Studio' },
                { id: 'behavior', label: 'Messaging' },
                { id: 'backup', label: 'Backup & History' },
              ]}
              activeId={detailSubTab}
              onSelect={setDetailSubTab}
            />
            <div className="px-2 sm:px-4 space-y-3">
              {(detailSubTab === 'all' || detailSubTab === 'studio') && (
                <CollapsibleSection
                  id="opt-chats-studio"
                  title="Chat Theme Studio & Custom Wallpaper"
                  subtitle="7 curated categories, custom wallpaper upload & bubble colors"
                  icon={<Palette className="w-4 h-4 text-[#25D366]" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-chats-studio'}
                >
                  <div className="p-0.5 sm:p-2 space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[15px] font-semibold text-slate-900 dark:text-[#E9EDEF]">
                    Chat Theme Studio
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                    7 curated categories, custom wallpaper upload, bubble styling, and live preview
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={themeBusy}
                    onClick={() => {
                      const pick = pickRandomChatTheme(draftTheme.presetThemeId);
                    void commitChatCustomization({
                      ...draftTheme,
                      presetThemeId: pick.id,
                      category: pick.category,
                      gradientPresetId: '',
                      customBgColor: '',
                      customWallpaperUrl: '',
                      sentBubbleColor: pick.sentBubbleColor,
                      receivedBubbleColor: pick.receivedBubbleColor,
                    });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Random Theme</span>
                  </button>
                  <button
                    type="button"
                    disabled={themeBusy}
                    onClick={() => {
                      setCustomWallpaperUrlInput('');
                      void commitChatCustomization({ ...DEFAULT_CHAT_CUSTOMIZATION });
                    }}
                    title="Reset to default theme"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2A3942] text-xs font-medium text-slate-600 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              {/* Live Chat Preview Window */}
              <div
                style={
                  resolvedPreviewAppearance.containerStyle.background ||
                  resolvedPreviewAppearance.containerStyle.backgroundImage ||
                  resolvedPreviewAppearance.containerStyle.backgroundColor
                    ? resolvedPreviewAppearance.containerStyle
                    : undefined
                }
                className={`rounded-2xl border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2 overflow-hidden ${
                  !resolvedPreviewAppearance.containerStyle.background &&
                  !resolvedPreviewAppearance.containerStyle.backgroundImage &&
                  !resolvedPreviewAppearance.containerStyle.backgroundColor
                    ? 'wa-chat-wallpaper'
                    : ''
                }`}
              >
                <div
                  className={`flex items-center justify-between text-[11px] pb-1 ${
                    resolvedPreviewAppearance.isLightTheme
                      ? 'text-slate-700'
                      : 'text-[#E9EDEF]/85'
                  }`}
                >
                  <span className="font-medium">
                    {resolvedPreviewAppearance.gradientPreset?.name ||
                      resolvedPreviewAppearance.preset?.name ||
                      (draftTheme.customWallpaperUrl
                        ? 'Custom Wallpaper'
                        : draftTheme.customBgColor
                          ? 'Custom Color Theme'
                          : 'Classic Dark')}
                    {draftTheme.patternId && draftTheme.patternId !== 'none'
                      ? ` + ${CHAT_WALLPAPER_PATTERNS.find((p) => p.id === draftTheme.patternId)?.label || draftTheme.patternId}`
                      : ''}
                  </span>
                  <span className="opacity-75">
                    {draftTheme.bubbleStyle} / {draftTheme.cornerStyle}
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  <div
                    style={
                      resolvedPreviewAppearance.receivedBubbleColor
                        ? { backgroundColor: resolvedPreviewAppearance.receivedBubbleColor }
                        : undefined
                    }
                    className={`self-start max-w-[78%] px-3 py-2 text-xs text-[#E9EDEF] ${
                      draftTheme.cornerStyle === 'sharp'
                        ? 'rounded-lg'
                        : draftTheme.cornerStyle === 'soft'
                          ? 'rounded-3xl'
                          : 'rounded-2xl'
                    } ${
                      draftTheme.bubbleStyle === 'glass'
                        ? 'backdrop-blur-md border border-white/15'
                        : draftTheme.bubbleStyle === 'minimal'
                          ? 'border border-white/10'
                          : 'shadow-xs'
                    } ${
                      !resolvedPreviewAppearance.receivedBubbleColor ? 'bg-[#202C33]' : ''
                    }`}
                  >
                    Hey! Checking out the new chat theme.
                  </div>
                  <div
                    style={
                      resolvedPreviewAppearance.sentBubbleColor
                        ? { backgroundColor: resolvedPreviewAppearance.sentBubbleColor }
                        : undefined
                    }
                    className={`self-end max-w-[78%] px-3 py-2 text-xs text-[#E9EDEF] ${
                      draftTheme.cornerStyle === 'sharp'
                        ? 'rounded-lg'
                        : draftTheme.cornerStyle === 'soft'
                          ? 'rounded-3xl'
                          : 'rounded-2xl'
                    } ${
                      draftTheme.bubbleStyle === 'glass'
                        ? 'backdrop-blur-md border border-white/15'
                        : draftTheme.bubbleStyle === 'minimal'
                          ? 'border border-white/10'
                          : 'shadow-xs'
                    } ${
                      !resolvedPreviewAppearance.sentBubbleColor ? 'bg-[#005C4B]' : ''
                    }`}
                  >
                    Looks sharp and instant across all chats!
                  </div>
                </div>
              </div>

              {/* 7 Category Filter Tabs — wraps cleanly across all mobile screen widths */}
              <div className="flex flex-wrap items-center gap-1.5 w-full">
                <button
                  type="button"
                  onClick={() => setThemeCategoryFilter('All')}
                  className={`px-3 py-1.5 min-h-[34px] rounded-xl text-xs font-semibold transition-colors ${
                    themeCategoryFilter === 'All'
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942]'
                  }`}
                >
                  All Themes
                </button>
                {CHAT_THEME_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setThemeCategoryFilter(cat)}
                    className={`px-3 py-1.5 min-h-[34px] rounded-xl text-xs font-semibold transition-colors ${
                      themeCategoryFilter === cat
                        ? 'bg-[#25D366] text-[#0B141A]'
                        : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Adaptive Theme Preview Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 w-full">
                {filteredGalleryThemes.map((preset) => {
                  const selected =
                    draftTheme.presetThemeId === preset.id &&
                    !draftTheme.gradientPresetId &&
                    !draftTheme.customWallpaperUrl;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        void commitChatCustomization({
                          ...draftTheme,
                          presetThemeId: preset.id,
                          category: preset.category,
                          gradientPresetId: '',
                          customBgColor: '',
                          customWallpaperUrl: '',
                          sentBubbleColor: preset.sentBubbleColor,
                          receivedBubbleColor: preset.receivedBubbleColor,
                        })
                      }
                      className={`w-full min-w-0 rounded-2xl overflow-hidden border-2 text-left transition-all ${
                        selected
                          ? 'border-[#25D366] shadow-md'
                          : 'border-slate-200 dark:border-[#2A3942] hover:border-slate-400 dark:hover:border-[#374248]'
                      }`}
                    >
                      <div
                        style={{ background: preset.backgroundCss || preset.backgroundColor }}
                        className="h-20 p-2 flex flex-col justify-end gap-1 relative"
                      >
                        <div
                          style={{ backgroundColor: preset.receivedBubbleColor }}
                          className="self-start px-2 py-0.5 rounded-md text-[9.5px] text-white/95"
                        >
                          Hi!
                        </div>
                        <div
                          style={{ backgroundColor: preset.sentBubbleColor }}
                          className="self-end px-2 py-0.5 rounded-md text-[9.5px] text-white/95"
                        >
                          Nice
                        </div>
                        {selected && (
                          <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        )}
                      </div>
                      <div className="px-2.5 py-2 bg-slate-50 dark:bg-[#202C33] min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                          {preset.name}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-[#8696A0] truncate">
                          {preset.category} · {preset.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Custom Wallpaper Upload & Colors */}
              <div className="rounded-2xl border border-slate-200 dark:border-[#2A3942] bg-slate-50 dark:bg-[#182229] p-3 sm:p-4 space-y-3.5 min-w-0">
                <p className="text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">
                  Custom Theme & Colors
                </p>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full min-w-0">
                  <label className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] cursor-pointer hover:bg-slate-100 dark:hover:bg-[#2A3942] shrink-0">
                    <Upload className="w-4 h-4 text-[#25D366] shrink-0" />
                    <span>Upload Image</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          setThemeBusy(true);
                          const compressedUrl = await compressChatWallpaperFile(file);
                          await commitChatCustomization({
                            ...draftTheme,
                            customWallpaperUrl: compressedUrl,
                          });
                        } catch (err) {
                          showFeedback(
                            'err',
                            err instanceof Error ? err.message : 'Unable to upload wallpaper.'
                          );
                          setThemeBusy(false);
                        }
                      }}
                    />
                  </label>

                  <div className="w-full flex-1 min-w-0 flex items-center gap-2">
                    <input
                      type="url"
                      value={customWallpaperUrlInput}
                      onChange={(e) => setCustomWallpaperUrlInput(e.target.value)}
                      placeholder="https://... wallpaper URL"
                      className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-1 focus:ring-[#25D366]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = customWallpaperUrlInput.trim();
                        if (trimmed && !isSafeCustomImageUrl(trimmed)) {
                          showFeedback('err', 'Please provide a valid HTTPS or image URL.');
                          return;
                        }
                        void commitChatCustomization({
                          ...draftTheme,
                          customWallpaperUrl: trimmed,
                        });
                      }}
                      className="h-10 px-3.5 rounded-xl bg-[#202C33] text-[#25D366] border border-[#25D366]/35 text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      Apply URL
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full">
                  <label className="flex items-center justify-between sm:flex-col sm:items-stretch gap-2 p-2.5 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-700 dark:text-[#E9EDEF] min-w-0 cursor-pointer">
                    <div className="min-w-0 flex items-center justify-between gap-1.5">
                      <span className="font-medium truncate">Background</span>
                      <span className="text-[10px] font-mono text-slate-400 dark:text-[#8696A0] uppercase sm:hidden">
                        {draftTheme.customBgColor || resolvedPreviewAppearance.preset?.backgroundColor || '#0B141A'}
                      </span>
                    </div>
                    <input
                      type="color"
                      value={
                        draftTheme.customBgColor ||
                        resolvedPreviewAppearance.preset?.backgroundColor ||
                        '#0B141A'
                      }
                      onChange={(e) =>
                        setDraftTheme((prev) => ({
                          ...prev,
                          customBgColor: e.target.value,
                          gradientPresetId: '',
                          customWallpaperUrl: '',
                        }))
                      }
                      className="w-12 sm:w-full h-9 rounded-lg cursor-pointer bg-transparent border border-slate-200 dark:border-[#2A3942] shrink-0"
                    />
                  </label>
                  <label className="flex items-center justify-between sm:flex-col sm:items-stretch gap-2 p-2.5 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-700 dark:text-[#E9EDEF] min-w-0 cursor-pointer">
                    <div className="min-w-0 flex items-center justify-between gap-1.5">
                      <span className="font-medium truncate">Sent Bubble</span>
                      <span className="text-[10px] font-mono text-slate-400 dark:text-[#8696A0] uppercase sm:hidden">
                        {draftTheme.sentBubbleColor || resolvedPreviewAppearance.sentBubbleColor || '#005C4B'}
                      </span>
                    </div>
                    <input
                      type="color"
                      value={
                        draftTheme.sentBubbleColor ||
                        resolvedPreviewAppearance.sentBubbleColor ||
                        '#005C4B'
                      }
                      onChange={(e) =>
                        setDraftTheme((prev) => ({
                          ...prev,
                          sentBubbleColor: e.target.value,
                        }))
                      }
                      className="w-12 sm:w-full h-9 rounded-lg cursor-pointer bg-transparent border border-slate-200 dark:border-[#2A3942] shrink-0"
                    />
                  </label>
                  <label className="flex items-center justify-between sm:flex-col sm:items-stretch gap-2 p-2.5 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-700 dark:text-[#E9EDEF] min-w-0 cursor-pointer">
                    <div className="min-w-0 flex items-center justify-between gap-1.5">
                      <span className="font-medium truncate">Received Bubble</span>
                      <span className="text-[10px] font-mono text-slate-400 dark:text-[#8696A0] uppercase sm:hidden">
                        {draftTheme.receivedBubbleColor || resolvedPreviewAppearance.receivedBubbleColor || '#202C33'}
                      </span>
                    </div>
                    <input
                      type="color"
                      value={
                        draftTheme.receivedBubbleColor ||
                        resolvedPreviewAppearance.receivedBubbleColor ||
                        '#202C33'
                      }
                      onChange={(e) =>
                        setDraftTheme((prev) => ({
                          ...prev,
                          receivedBubbleColor: e.target.value,
                        }))
                      }
                      className="w-12 sm:w-full h-9 rounded-lg cursor-pointer bg-transparent border border-slate-200 dark:border-[#2A3942] shrink-0"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 xs:grid-cols-2 gap-2.5 w-full">
                  <div className="min-w-0">
                    <label className="text-[11px] text-slate-600 dark:text-[#8696A0] block mb-1">
                      Bubble Style
                    </label>
                    <select
                      value={draftTheme.bubbleStyle}
                      onChange={(e) =>
                        setDraftTheme((prev) => ({
                          ...prev,
                          bubbleStyle: e.target.value as ExperienceBubbleStyleId,
                        }))
                      }
                      className="w-full min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-800 dark:text-[#E9EDEF]"
                    >
                      <option value="classic">Classic</option>
                      <option value="glass">Glass</option>
                      <option value="pill">Pill</option>
                      <option value="minimal">Minimal</option>
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="text-[11px] text-slate-600 dark:text-[#8696A0] block mb-1">
                      Corner Radius
                    </label>
                    <select
                      value={draftTheme.cornerStyle}
                      onChange={(e) =>
                        setDraftTheme((prev) => ({
                          ...prev,
                          cornerStyle: e.target.value as ExperienceCornerStyleId,
                        }))
                      }
                      className="w-full min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-800 dark:text-[#E9EDEF]"
                    >
                      <option value="rounded">Rounded</option>
                      <option value="soft">Extra Soft</option>
                      <option value="sharp">Sharp</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end pt-0.5">
                  <button
                    type="button"
                    disabled={themeBusy}
                    onClick={() => void commitChatCustomization(draftTheme)}
                    className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] disabled:opacity-50"
                  >
                    {themeBusy ? 'Saving...' : 'Save Custom Theme'}
                  </button>
                </div>
              </div>
                  </div>
                </CollapsibleSection>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'studio') && (
                <CollapsibleSection
                  id="opt-chats-gradients"
                  title="Gradient Presets & Wallpaper Patterns"
                  subtitle="Curated gradients, geometric overlays & classic fallback textures"
                  icon={<ImageIcon className="w-4 h-4 text-sky-400" />}
                  defaultOpen={false}
                  forceOpen={forcedOpenSectionId === 'opt-chats-gradients'}
                >
                  <div className="p-0.5 sm:p-2 space-y-4 min-w-0">
              {/* Wallpaper Gradient Presets & Custom Patterns */}
              <div className="rounded-2xl border border-slate-200 dark:border-[#2A3942] bg-slate-50 dark:bg-[#182229] p-3 sm:p-4 space-y-4">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF]">
                    Wallpaper Gradient Presets
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0] mt-0.5">
                    Choose a curated gradient wallpaper or combine it with a custom overlay pattern below.
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {CHAT_WALLPAPER_GRADIENT_PRESETS.map((grad) => {
                    const active =
                      draftTheme.gradientPresetId === grad.id && !draftTheme.customWallpaperUrl;
                    return (
                      <button
                        key={grad.id}
                        type="button"
                        disabled={themeBusy}
                        onClick={() =>
                          void commitChatCustomization({
                            ...draftTheme,
                            gradientPresetId: grad.id,
                            presetThemeId: '',
                            customBgColor: '',
                            customWallpaperUrl: '',
                            sentBubbleColor: grad.sentBubbleColor || draftTheme.sentBubbleColor || '',
                            receivedBubbleColor:
                              grad.receivedBubbleColor || draftTheme.receivedBubbleColor || '',
                          })
                        }
                        className={`rounded-xl overflow-hidden border text-left transition-all ${
                          active
                            ? 'border-[#25D366] ring-1 ring-[#25D366]/60'
                            : 'border-slate-200 dark:border-[#2A3942] hover:border-slate-400 dark:hover:border-[#374248]'
                        }`}
                      >
                        <div style={{ background: grad.backgroundCss }} className="h-12 relative">
                          {active && (
                            <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <div className="px-2 py-1.5 bg-white dark:bg-[#202C33]">
                          <p className="text-[11px] font-semibold text-slate-800 dark:text-[#E9EDEF] truncate">
                            {grad.name}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Custom Wallpaper Pattern Designer */}
                <div className="pt-2 border-t border-slate-200 dark:border-[#2A3942] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF]">
                        Custom Wallpaper Pattern
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        Layer subtle geometric motifs over any solid color or gradient wallpaper.
                      </p>
                    </div>
                    {draftTheme.patternId && draftTheme.patternId !== 'none' && (
                      <button
                        type="button"
                        onClick={() =>
                          void commitChatCustomization({
                            ...draftTheme,
                            patternId: 'none',
                          })
                        }
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A3942] text-[11px] font-medium text-slate-600 dark:text-[#8696A0] hover:bg-slate-200/50 dark:hover:bg-[#202C33]"
                      >
                        Clear Pattern
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-7 gap-2">
                    {CHAT_WALLPAPER_PATTERNS.map((pat) => {
                      const active = (draftTheme.patternId || 'none') === pat.id;
                      const previewUri =
                        pat.id !== 'none'
                          ? buildWallpaperPatternDataUri(
                              pat.id,
                              draftTheme.patternColor || '#25D366',
                              Math.max(24, draftTheme.patternOpacity || 20)
                            )
                          : '';
                      return (
                        <button
                          key={pat.id}
                          type="button"
                          onClick={() =>
                            void commitChatCustomization({
                              ...draftTheme,
                              customWallpaperUrl: '',
                              patternId: pat.id as ChatWallpaperPatternId,
                            })
                          }
                          className={`rounded-xl overflow-hidden border text-center transition-all ${
                            active
                              ? 'border-[#25D366] ring-1 ring-[#25D366]/60'
                              : 'border-slate-200 dark:border-[#2A3942] hover:border-slate-400 dark:hover:border-[#374248]'
                          }`}
                        >
                          <div
                            style={{
                              backgroundColor: '#0B141A',
                              ...(previewUri
                                ? {
                                    backgroundImage: previewUri,
                                    backgroundRepeat: 'repeat',
                                    backgroundSize: '26px 26px',
                                  }
                                : {}),
                            }}
                            className="h-10 relative flex items-center justify-center"
                          >
                            {pat.id === 'none' && (
                              <span className="text-[10px] text-slate-400">Plain</span>
                            )}
                            {active && (
                              <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center">
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              </span>
                            )}
                          </div>
                          <p className="px-1.5 py-1 text-[10.5px] font-medium text-slate-800 dark:text-[#E9EDEF] bg-white dark:bg-[#202C33] truncate">
                            {pat.label}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {draftTheme.patternId && draftTheme.patternId !== 'none' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-[#8696A0] block">
                          Pattern Color
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {['#25D366', '#1877F2', '#38BDF8', '#A855F7', '#F59E0B', '#F43F5E', '#FFFFFF'].map(
                            (hex) => (
                              <button
                                key={hex}
                                type="button"
                                aria-label={`Pattern color ${hex}`}
                                onClick={() =>
                                  setDraftTheme((prev) => ({ ...prev, patternColor: hex }))
                                }
                                style={{ backgroundColor: hex }}
                                className={`w-6 h-6 rounded-full border-2 transition-transform ${
                                  (draftTheme.patternColor || '#25D366').toUpperCase() === hex
                                    ? 'border-white scale-110 ring-2 ring-[#25D366]'
                                    : 'border-slate-500/40'
                                }`}
                              />
                            )
                          )}
                          <input
                            type="color"
                            aria-label="Custom pattern color"
                            value={draftTheme.patternColor || '#25D366'}
                            onChange={(e) =>
                              setDraftTheme((prev) => ({ ...prev, patternColor: e.target.value }))
                            }
                            className="w-7 h-6 rounded cursor-pointer bg-transparent border border-slate-300 dark:border-[#2A3942]"
                          />
                        </div>
                      </div>

                      <label className="space-y-1 text-[11px] text-slate-600 dark:text-[#8696A0]">
                        <div className="flex items-center justify-between">
                          <span className="font-medium">Pattern Opacity</span>
                          <span className="tabular-nums font-semibold text-slate-800 dark:text-[#E9EDEF]">
                            {draftTheme.patternOpacity ?? 14}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={50}
                          value={draftTheme.patternOpacity ?? 14}
                          onChange={(e) =>
                            setDraftTheme((prev) => ({
                              ...prev,
                              patternOpacity: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-[#25D366] cursor-pointer"
                        />
                      </label>

                      <label className="space-y-1 text-[11px] text-slate-600 dark:text-[#8696A0]">
                        <div className="flex items-center justify-between">
                          <span className="font-medium">Pattern Density</span>
                          <span className="tabular-nums font-semibold text-slate-800 dark:text-[#E9EDEF]">
                            {draftTheme.patternScale ?? 36}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={68}
                          step={2}
                          value={draftTheme.patternScale ?? 36}
                          onChange={(e) =>
                            setDraftTheme((prev) => ({
                              ...prev,
                              patternScale: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-[#25D366] cursor-pointer"
                        />
                      </label>
                    </div>
                  )}

                  {draftTheme.patternId && draftTheme.patternId !== 'none' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={themeBusy}
                        onClick={() => void commitChatCustomization(draftTheme)}
                        className="px-4 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] disabled:opacity-50"
                      >
                        {themeBusy ? 'Saving...' : 'Save Wallpaper & Pattern'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Legacy Built-In Pattern Selector */}
              <div className="pt-2">
                <p className="text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-2">
                  Classic Pattern Fallback
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {WALLPAPER_OPTIONS.map((wp) => {
                    const selected =
                      settings.chats.wallpaper === wp.name &&
                      !draftTheme.presetThemeId &&
                      !draftTheme.gradientPresetId &&
                      (!draftTheme.patternId || draftTheme.patternId === 'none') &&
                      !draftTheme.customWallpaperUrl &&
                      !draftTheme.customBgColor;
                    return (
                      <button
                        key={wp.name}
                        type="button"
                        onClick={() => {
                          void applySettingsUpdate({
                            ...settings,
                            chats: { ...settings.chats, wallpaper: wp.name },
                          });
                          void commitChatCustomization({
                            ...draftTheme,
                            presetThemeId: '',
                            gradientPresetId: '',
                            patternId: 'none',
                            customBgColor: '',
                            customWallpaperUrl: '',
                            sentBubbleColor: '',
                            receivedBubbleColor: '',
                          });
                        }}
                        className={`rounded-xl overflow-hidden border text-left transition-all ${
                          selected
                            ? 'border-[#25D366]'
                            : 'border-slate-200 dark:border-[#2A3942]'
                        }`}
                      >
                        <div className={`h-10 ${wp.cssClass} relative`}>
                          {selected && (
                            <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <p className="px-2 py-1 text-[11px] font-medium text-slate-800 dark:text-[#E9EDEF] truncate">
                          {wp.name}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
                  </div>
                </CollapsibleSection>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'behavior') && (
                <CollapsibleSection
                  id="opt-chats-behavior"
                  title="Messaging Behavior, Translator & Font Size"
                  subtitle="Enter to send, double-tap emoji, read receipts & typography"
                  icon={<MessageSquare className="w-4 h-4 text-[#25D366]" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-chats-behavior'}
                >
                  <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
            <SwitchRow
              icon={Send}
              iconTone="text-[#25D366] bg-[#25D366]/10"
              title="Enter is send"
              subtitle="Enter key will send your message"
              checked={settings.chats.enterIsSend}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  chats: { ...settings.chats, enterIsSend: val },
                })
              }
            />
            <div className="px-4 sm:px-5 py-4 space-y-2.5">
              <div className="flex items-center gap-3">
                <SettingIconBadge icon={Smile} tone="text-emerald-400 bg-emerald-500/10" title="Double-tap quick reaction" />
                <div>
                  <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">
                    Double-tap quick reaction
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                    Choose the emoji applied when double-tapping a message (or Star to bookmark).
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥', '★'].map((emojiOpt) => {
                  const activeEmoji = settings.chats.doubleTapReactionEmoji || '❤️';
                  const isActive = activeEmoji === emojiOpt;
                  return (
                    <button
                      key={emojiOpt}
                      type="button"
                      onClick={() =>
                        void applySettingsUpdate({
                          ...settings,
                          chats: { ...settings.chats, doubleTapReactionEmoji: emojiOpt },
                        })
                      }
                      aria-label={
                        emojiOpt === '★'
                          ? 'Double-tap toggles star message'
                          : `Double-tap reacts with ${emojiOpt}`
                      }
                      className={`min-w-[44px] h-10 px-2.5 rounded-xl border text-sm font-semibold flex items-center justify-center transition-colors ${
                        isActive
                          ? 'bg-[#25D366]/18 border-[#25D366] text-[#008069] dark:text-[#25D366]'
                          : 'bg-slate-100 dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#E9EDEF] hover:border-slate-400 dark:hover:border-[#374248]'
                      }`}
                    >
                      {emojiOpt === '★' ? '★ Star' : emojiOpt}
                    </button>
                  );
                })}
              </div>
            </div>
            <SwitchRow
              icon={ImageIcon}
              iconTone="text-teal-400 bg-teal-500/10"
              title="Media visibility"
              subtitle="Show inline downloaded media previews directly inside chats"
              checked={settings.chats.mediaVisibility}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  chats: { ...settings.chats, mediaVisibility: val },
                })
              }
            />
            <SwitchRow
              icon={Archive}
              iconTone="text-emerald-400 bg-emerald-500/10"
              title="Keep chats archived"
              subtitle="Archived chats stay archived even when new messages arrive"
              checked={settings.chats.keepChatsArchived}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  chats: { ...settings.chats, keepChatsArchived: val },
                })
              }
            />
            {translatorAllowed && onUpdateTranslatorPrefs && (
              <div className="px-4 sm:px-5 py-4 space-y-3">
                <div className="flex items-center justify-between gap-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <SettingIconBadge icon={Languages} tone="text-[#25D366] bg-[#25D366]/10" title="Translator language" />
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">
                        Instant message translator language
                      </p>
                      <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                        Default language used when translating incoming or outgoing messages. Originals stay intact.
                      </p>
                    </div>
                  </div>
                  <select
                    value={translatorPrefs.preferredLanguage || 'en'}
                    onChange={(e) =>
                      void onUpdateTranslatorPrefs({
                        ...translatorPrefs,
                        preferredLanguage: e.target.value,
                      })
                    }
                    aria-label="Preferred translation language"
                    className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs font-medium text-slate-800 dark:text-[#E9EDEF]"
                  >
                    {TRANSLATION_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label} ({l.nativeLabel})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            <SwitchRow
              icon={CheckCheck}
              iconTone="text-sky-400 bg-sky-500/10"
              title="Read receipts"
              subtitle="Show and send blue double-check read confirmations in chats (always active in groups)"
              checked={settings.privacy.readReceipts !== false}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  privacy: { ...settings.privacy, readReceipts: val },
                })
              }
            />
            {dataSaverAllowed && (
              <SwitchRow
                icon={Zap}
                iconTone="text-[#25D366] bg-[#25D366]/10"
                title="Smart Data Saver"
                subtitle="Compress uploaded photos, skip automatic media downloads, and load media only on tap"
                checked={Boolean(settings.storage.dataSaverEnabled)}
                onChange={(val) =>
                  void applySettingsUpdate({
                    ...settings,
                    storage: {
                      ...settings.storage,
                      dataSaverEnabled: val,
                      loadMediaOnTapOnly: val,
                      reduceBackgroundSync: val,
                      compressImagesAggressive: val,
                      autoDownloadMobile: val ? 'None' : 'Photos',
                      autoDownloadWifi: val ? 'None' : 'All media',
                    },
                  })
                }
              />
            )}
            <SelectRow
              icon={Type}
              iconTone="text-teal-400 bg-teal-500/10"
              title="Font size"
              value={settings.chats.fontSize}
              options={['Small', 'Medium', 'Large']}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  chats: {
                    ...settings.chats,
                    fontSize: val as AppSettings['chats']['fontSize'],
                  },
                })
              }
            />
                  </div>
                </CollapsibleSection>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'backup') && (
                <CollapsibleSection
                  id="opt-chats-backup"
                  title="Chat Backup & History Actions"
                  subtitle="Export backup JSON, archive all chats or clear chat history"
                  icon={<Archive className="w-4 h-4 text-amber-400" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-chats-backup'}
                >
                  <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">Chat backup</p>
                <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5 tabular-nums">
                  Last backup: {settings.chats.lastBackup}
                </p>
              </div>
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleRunBackup()}
                className="px-4 py-2 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] disabled:opacity-50"
              >
                {backupToast ? 'Exported' : backupBusy ? 'Exporting...' : 'Back up'}
              </button>
            </div>

            <div className="p-5 space-y-2.5">
              <p className="text-xs font-semibold text-slate-500 dark:text-[#8696A0]">
                Chat history
              </p>
              <div className="space-y-1.5">
                {onArchiveAllChats && (
                  <button
                    type="button"
                    disabled={chatHistoryBusy}
                    onClick={async () => {
                      setChatHistoryBusy(true);
                      try {
                        await onArchiveAllChats();
                        showFeedback('ok', 'All active chats archived.');
                      } catch (err) {
                        showFeedback('err', err instanceof Error ? err.message : 'Unable to archive chats.');
                      } finally {
                        setChatHistoryBusy(false);
                      }
                    }}
                    className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33]/60 hover:bg-slate-100 dark:hover:bg-[#202C33] text-xs font-medium text-slate-900 dark:text-[#E9EDEF] disabled:opacity-50"
                  >
                    <Archive className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                    <span>Archive all chats</span>
                  </button>
                )}
                {onClearAllLocalNicknames && (
                  <button
                    type="button"
                    disabled={chatHistoryBusy}
                    onClick={() => setChatHistoryConfirm('nicknames')}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33]/60 hover:bg-slate-100 dark:hover:bg-[#202C33] text-xs font-medium text-slate-900 dark:text-[#E9EDEF] disabled:opacity-50"
                  >
                    <span className="flex items-center gap-3">
                      <Tag className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                      <span>Clear All Local Nicknames</span>
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8696A0] tabular-nums">
                      {nicknamesCount > 0 ? `${nicknamesCount} saved` : 'None set'}
                    </span>
                  </button>
                )}
                {onClearAllChats && (
                  <button
                    type="button"
                    disabled={chatHistoryBusy}
                    onClick={() => setChatHistoryConfirm('clear')}
                    className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33]/60 hover:bg-slate-100 dark:hover:bg-[#202C33] text-xs font-medium text-amber-600 dark:text-amber-400 disabled:opacity-50"
                  >
                    <Eraser className="w-4 h-4" />
                    <span>Clear all chats</span>
                  </button>
                )}
                {onDeleteAllChats && (
                  <button
                    type="button"
                    disabled={chatHistoryBusy}
                    onClick={() => setChatHistoryConfirm('delete')}
                    className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-xs font-medium text-rose-500 disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete all chats from your list</span>
                  </button>
                )}
              </div>

              {chatHistoryConfirm && (
                <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2">
                  <p className="text-xs font-medium text-rose-500 dark:text-rose-300">
                    {chatHistoryConfirm === 'clear'
                      ? 'Clear message history in all chats for your account?'
                      : chatHistoryConfirm === 'nicknames'
                        ? 'Reset all custom local nicknames across all chats back to their original display names?'
                        : 'Remove all chats from your chat list? Other participants keep their copies.'}
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setChatHistoryConfirm(null)}
                      className="px-3 py-1 rounded-lg text-xs text-slate-500 dark:text-[#8696A0]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={chatHistoryBusy}
                      onClick={async () => {
                        setChatHistoryBusy(true);
                        try {
                          if (chatHistoryConfirm === 'clear' && onClearAllChats) {
                            await onClearAllChats();
                            showFeedback('ok', 'All chat histories cleared.');
                          } else if (chatHistoryConfirm === 'nicknames' && onClearAllLocalNicknames) {
                            const clearedCount = await onClearAllLocalNicknames();
                            showFeedback(
                              'ok',
                              typeof clearedCount === 'number' && clearedCount > 0
                                ? `Cleared ${clearedCount} local nickname${clearedCount === 1 ? '' : 's'}.`
                                : 'All local nicknames cleared.'
                            );
                          } else if (chatHistoryConfirm === 'delete' && onDeleteAllChats) {
                            await onDeleteAllChats();
                            showFeedback('ok', 'All chats removed from your list.');
                          }
                          setChatHistoryConfirm(null);
                        } catch (err) {
                          showFeedback('err', err instanceof Error ? err.message : 'Operation failed.');
                        } finally {
                          setChatHistoryBusy(false);
                        }
                      }}
                      className="px-3.5 py-1 rounded-full bg-rose-500 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              )}
            </div>
                  </div>
                </CollapsibleSection>
              )}
            </div>
          </div>
        );

      case 'storage':
        return (
          <div className="space-y-3 pb-4">
            <StickySubNav
              tabs={[
                { id: 'all', label: 'All Storage' },
                { id: 'overview', label: 'Storage & Network' },
                ...(dataSaverAllowed ? [{ id: 'datasaver', label: 'Data Saver' }] : []),
                { id: 'autodownload', label: 'Auto-Download' },
              ]}
              activeId={detailSubTab}
              onSelect={setDetailSubTab}
            />
            <div className="px-3 sm:px-4 space-y-3">
              {(detailSubTab === 'all' || detailSubTab === 'overview') && (
                <CollapsibleSection
                  id="opt-storage-overview"
                  title="Calculated Chat Storage Breakdown"
                  subtitle={`${formatFileSize(storageSummary.totalBytes)} across ${storageSummary.messageCount} messages`}
                  icon={<HardDrive className="w-4 h-4 text-[#25D366]" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-storage-overview'}
                >
            <div className="p-5 space-y-3">
              <div className="flex items-baseline justify-between">
                <div>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">Calculated chat storage</p>
                  <p className="text-2xl font-display font-bold text-slate-900 dark:text-[#E9EDEF] tabular-nums">
                    {formatFileSize(storageSummary.totalBytes)}
                  </p>
                </div>
                <span className="text-xs text-slate-500 dark:text-[#8696A0] tabular-nums">
                  {storageSummary.messageCount} messages synced
                </span>
              </div>
              <div className="h-3 rounded-full bg-slate-200 dark:bg-[#202C33] overflow-hidden flex">
                <div style={{ width: `${videoPct}%` }} className="bg-[#25D366]" title="Videos" />
                <div style={{ width: `${imagePct}%` }} className="bg-[#53BDEB]" title="Photos" />
                <div style={{ width: `${audioPct}%` }} className="bg-amber-400" title="Audio & Voice" />
                <div style={{ width: `${docPct}%` }} className="bg-purple-400" title="Docs & Text" />
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-[#8696A0] pt-1 tabular-nums">
                <span>Videos {formatFileSize(storageSummary.videoBytes)}</span>
                <span>·</span>
                <span>Photos {formatFileSize(storageSummary.imageBytes)}</span>
                <span>·</span>
                <span>Audio {formatFileSize(storageSummary.audioBytes)}</span>
                <span>·</span>
                <span>Docs & Text {formatFileSize(storageSummary.docBytes + storageSummary.textBytes)}</span>
              </div>
            </div>
                </CollapsibleSection>
              )}

              {(detailSubTab === 'all' || detailSubTab === 'overview') && (
                <CollapsibleSection
                  id="opt-storage-network"
                  title="Network Usage & Local Offline Cache"
                  subtitle="Data sent/received counters & local storage cleanup"
                  icon={<RefreshCw className="w-4 h-4 text-sky-400" />}
                  defaultOpen={true}
                  forceOpen={forcedOpenSectionId === 'opt-storage-network'}
                >
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">Network usage</p>
                <button
                  type="button"
                  onClick={() => {
                    const reset = resetNetworkUsage(effectiveUid);
                    setNetworkUsage(reset);
                    showFeedback('ok', 'Network usage statistics reset.');
                  }}
                  className="text-xs font-semibold text-[#00A884] dark:text-[#25D366] hover:underline"
                >
                  Reset statistics
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#202C33]/60">
                  <p className="text-slate-500 dark:text-[#8696A0]">Sent</p>
                  <p className="font-bold text-slate-900 dark:text-[#E9EDEF] tabular-nums mt-0.5">
                    {formatBytes(networkUsage.sentBytes + networkUsage.mediaUploadedBytes)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                    {networkUsage.sentMessages} msgs
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#202C33]/60">
                  <p className="text-slate-500 dark:text-[#8696A0]">Received</p>
                  <p className="font-bold text-slate-900 dark:text-[#E9EDEF] tabular-nums mt-0.5">
                    {formatBytes(networkUsage.receivedBytes + networkUsage.mediaDownloadedBytes)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                    {networkUsage.receivedMessages} msgs
                  </p>
                </div>
              </div>
              {onClearLocalCache && (
                <div className="flex items-center justify-between pt-1 text-xs">
                  <span className="text-slate-500 dark:text-[#8696A0] tabular-nums">
                    Local offline cache: {formatBytes(cacheBytes)}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearLocalCache();
                      setCacheBytes(estimateLocalCacheBytes(effectiveUid));
                      showFeedback('ok', 'Local offline cache cleared.');
                    }}
                    className="font-semibold text-rose-500 hover:underline"
                  >
                    Clear cache
                  </button>
                </div>
              )}
            </div>
                </CollapsibleSection>
              )}

            {(detailSubTab === 'all' || detailSubTab === 'datasaver') && dataSaverAllowed && (
              <CollapsibleSection
                id="opt-storage-datasaver"
                title="Smart Data Saver"
                subtitle={`Saved via compression: ${formatBytes(networkUsage.savedBytes || 0)}`}
                badge={settings.storage.dataSaverEnabled ? 'ON' : undefined}
                icon={<Zap className="w-4 h-4 text-[#25D366]" />}
                defaultOpen={true}
                forceOpen={forcedOpenSectionId === 'opt-storage-datasaver'}
                headerAction={
                  freeChatEnabled && onOpenFreeChat ? (
                    <button
                      type="button"
                      onClick={onOpenFreeChat}
                      className="min-h-[32px] px-2.5 rounded-xl bg-[#25D366]/15 border border-[#25D366]/40 text-[11px] font-semibold text-[#00A884] dark:text-[#25D366] inline-flex items-center gap-1"
                    >
                      <Zap className="w-3 h-3" />
                      <span>Free Chat</span>
                    </button>
                  ) : undefined
                }
              >
              <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                <SwitchRow
                  icon={Zap}
                  iconTone="text-[#25D366] bg-[#25D366]/10"
                  title="Enable Smart Data Saver"
                  subtitle="Pause media auto-download, compress images before upload, and cut background sync"
                  checked={Boolean(settings.storage.dataSaverEnabled)}
                  onChange={(val) =>
                    void applySettingsUpdate({
                      ...settings,
                      storage: {
                        ...settings.storage,
                        dataSaverEnabled: val,
                        compressImagesAggressive: val ? true : settings.storage.compressImagesAggressive,
                        loadMediaOnTapOnly: val ? true : settings.storage.loadMediaOnTapOnly,
                        reduceBackgroundSync: val ? true : settings.storage.reduceBackgroundSync,
                      },
                    })
                  }
                />
                <SwitchRow
                  icon={Download}
                  iconTone="text-emerald-400 bg-emerald-500/10"
                  title="Load media only when requested"
                  subtitle="Wait until you tap to load received photos, videos, and audio"
                  checked={Boolean(settings.storage.loadMediaOnTapOnly ?? settings.storage.dataSaverEnabled)}
                  onChange={(val) =>
                    void applySettingsUpdate({
                      ...settings,
                      storage: { ...settings.storage, loadMediaOnTapOnly: val },
                    })
                  }
                />
                <SwitchRow
                  icon={Minimize2}
                  iconTone="text-teal-400 bg-teal-500/10"
                  title="Compress images before uploading"
                  subtitle="Resize photos to compact JPEG payloads before sending"
                  checked={Boolean(settings.storage.compressImagesAggressive ?? settings.storage.dataSaverEnabled)}
                  onChange={(val) =>
                    void applySettingsUpdate({
                      ...settings,
                      storage: { ...settings.storage, compressImagesAggressive: val },
                    })
                  }
                />
                <SwitchRow
                  icon={RefreshCw}
                  iconTone="text-emerald-400 bg-emerald-500/10"
                  title="Reduce background sync"
                  subtitle="Skip non-essential typing heartbeats and background requests"
                  checked={Boolean(settings.storage.reduceBackgroundSync ?? settings.storage.dataSaverEnabled)}
                  onChange={(val) =>
                    void applySettingsUpdate({
                      ...settings,
                      storage: { ...settings.storage, reduceBackgroundSync: val },
                    })
                  }
                />
              </div>
              </CollapsibleSection>
            )}

            {(detailSubTab === 'all' || detailSubTab === 'autodownload') && (
              <CollapsibleSection
                id="opt-storage-autodownload"
                title="Media Auto-Download & Calls Data"
                subtitle="Configure rules for Mobile Data, Wi-Fi and Roaming"
                icon={<Download className="w-4 h-4 text-[#25D366]" />}
                defaultOpen={true}
                forceOpen={forcedOpenSectionId === 'opt-storage-autodownload'}
              >
                <div className="divide-y divide-slate-100 dark:divide-[#202C33]">

            <SwitchRow
              icon={PhoneCall}
              iconTone="text-[#25D366] bg-[#25D366]/10"
              title="Use less data for calls"
              subtitle="Limit call video resolution and bitrate to conserve mobile data"
              checked={settings.storage.useLessDataForCalls}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  storage: { ...settings.storage, useLessDataForCalls: val },
                })
              }
            />
            <SelectRow
              icon={Smartphone}
              iconTone="text-emerald-400 bg-emerald-500/10"
              title="When using mobile data"
              value={settings.storage.autoDownloadMobile}
              options={['Photos', 'All media', 'None']}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  storage: {
                    ...settings.storage,
                    autoDownloadMobile: val as AppSettings['storage']['autoDownloadMobile'],
                  },
                })
              }
            />
            <SelectRow
              icon={Wifi}
              iconTone="text-teal-400 bg-teal-500/10"
              title="When connected on Wi-Fi"
              value={settings.storage.autoDownloadWifi}
              options={['All media', 'Photos only', 'None']}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  storage: {
                    ...settings.storage,
                    autoDownloadWifi: val as AppSettings['storage']['autoDownloadWifi'],
                  },
                })
              }
            />
            <SelectRow
              icon={Plane}
              iconTone="text-emerald-400 bg-emerald-500/10"
              title="When roaming"
              value={settings.storage.autoDownloadRoaming}
              options={['None', 'Photos only']}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  storage: {
                    ...settings.storage,
                    autoDownloadRoaming: val as AppSettings['storage']['autoDownloadRoaming'],
                  },
                })
              }
            />
                </div>
              </CollapsibleSection>
            )}
            </div>
          </div>
        );

      case 'appearance':
        return (
          <div className="p-3 sm:p-4 space-y-3">
            <CollapsibleSection
              id="opt-appearance-main"
              title="App Theme, Density & Language"
              subtitle="Interface color mode, compact rows, snowfall & translations"
              icon={<Palette className="w-4 h-4 text-[#25D366]" />}
              defaultOpen={true}
              forceOpen={forcedOpenSectionId === 'opt-appearance-main'}
            >
              <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
            <div className="p-2.5 sm:p-5 space-y-3">
              <div className="flex items-center gap-3">
                <SettingIconBadge icon={Paintbrush} tone="text-[#25D366] bg-[#25D366]/10" title="Theme" />
                <p className="text-[15px] font-medium text-slate-900 dark:text-[#E9EDEF]">Theme</p>
              </div>
              <div className="grid grid-cols-1 xs:grid-cols-3 gap-2.5">
                {(['dark', 'light', 'system'] as const).map((themeOpt) => {
                  const active = settings.appearance.theme === themeOpt;
                  const ThemeIcon = themeOpt === 'dark' ? Moon : themeOpt === 'light' ? Sun : Monitor;
                  return (
                    <button
                      key={themeOpt}
                      type="button"
                      onClick={() =>
                        void applySettingsUpdate({
                          ...settings,
                          appearance: { ...settings.appearance, theme: themeOpt },
                        })
                      }
                      className={`py-3 px-3 rounded-2xl border text-xs font-semibold capitalize flex items-center justify-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                          : 'bg-slate-50 dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#8696A0]'
                      }`}
                    >
                      <ThemeIcon className="w-3.5 h-3.5" />
                      <span>{themeOpt}</span>
                      {active && <Check className="w-3.5 h-3.5" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <SwitchRow
              icon={Rows3}
              iconTone="text-emerald-400 bg-emerald-500/10"
              title="Compact message density"
              subtitle="Fit more conversation rows and messages on screen at once"
              checked={settings.appearance.compactDensity}
              onChange={(val) =>
                void applySettingsUpdate({
                  ...settings,
                  appearance: { ...settings.appearance, compactDensity: val },
                })
              }
            />
            <VipSettingRow featureKey="profile_animations" className="px-2 py-1">
              {({ disabled }) => (
                <SwitchRow
                  icon={Snowflake}
                  iconTone="text-teal-400 bg-teal-500/10"
                  title="Winter snowfall animation"
                  subtitle="Show gentle falling snow and winter frost atmosphere across the app"
                  checked={settings.appearance.winterAnimation !== false}
                  onChange={(val) => {
                    if (disabled) return;
                    void applySettingsUpdate({
                      ...settings,
                      appearance: { ...settings.appearance, winterAnimation: val },
                    });
                  }}
                />
              )}
            </VipSettingRow>
            <div id="opt-language-region" data-setting-target="opt-language-region">
              <SelectRow
                icon={Languages}
                iconTone="text-[#25D366] bg-[#25D366]/10"
                title="App language"
                subtitle="Applies across menus, chats and controls"
                value={settings.appearance.language}
                options={['English (US)', 'English (UK)', 'Español', 'Français', 'বাংলা', '日本語']}
                onChange={(val) =>
                  void applySettingsUpdate({
                    ...settings,
                    appearance: { ...settings.appearance, language: val },
                  })
                }
              />
            </div>
              </div>
            </CollapsibleSection>
          </div>
        );

      case 'help':
        return (
          <div className="space-y-3">
            <Suspense fallback={<div className="p-6 text-xs text-[#8696A0]">Loading Support Center...</div>}>
              <SupportCenterView
                currentUid={effectiveUid || ''}
                userName={profile.name || 'User'}
                userEmail={profile.email || ''}
                userHandle={profile.username || ''}
                prefillSubject={supportPrefill?.subject || ''}
                prefillDescription={supportPrefill?.description || ''}
                onOpenAiSupportChat={onOpenSupportAi}
                onOpenUpdateCenter={() => {
                  setUpdateCenterOpen(true);
                  setActiveCategory('about');
                }}
              />
            </Suspense>
            <div className="px-3 sm:px-4">
            <CollapsibleSection
              id="opt-help-faq"
              title="Legacy Quick Support & Submitted Feedback"
              subtitle="Instant AI troubleshooting and common answers"
              icon={<HelpCircle className="w-4 h-4 text-[#25D366]" />}
              defaultOpen={false}
              forceOpen={forcedOpenSectionId === 'opt-help-faq'}
            >
              <div className="p-4 sm:p-5 space-y-5">
            {onOpenSupportAi && aiSupportEnabled !== false && (
              <div className="rounded-2xl bg-gradient-to-br from-[#00A884]/15 via-[#0082FB]/10 to-transparent border border-[#00A884]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                      {supportAssistantName || 'NEXUS AI SUPPORT'}
                    </span>
                    <VerifiedBadge size="sm" />
                    <span className="px-2 py-0.5 rounded bg-[#00A884]/20 text-[#008069] dark:text-[#25D366] text-[10px] font-bold">
                      {supportAssistantBadge || 'Verified AI Assistant'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#AEBAC1]">
                    Get instant troubleshooting for Messaging, Discover, Spotify, Updates, Privacy & Account issues — or escalate to the Super Admin anytime.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenSupportAi}
                  className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#008F72] text-white text-xs font-semibold shrink-0 transition-colors"
                >
                  Open Support Chat
                </button>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-[#8696A0]">
                Frequently asked questions
              </h3>
              {[
                {
                  q: 'How do I upload a status update?',
                  a: 'Open the Updates tab and tap My Status or the camera/pencil floating buttons at the bottom right. You can publish image, video, audio, or text stories with 24h, 48h, or 72h expiration.',
                },
                {
                  q: 'How can I share a TikTok reel with a friend?',
                  a: 'While watching any reel in the TikTok tab, tap the Share button on the right rail and pick any friend or group.',
                },
                {
                  q: 'How do Read Receipts work?',
                  a: 'Enable or disable Read Receipts in Settings > Privacy to control blue double checkmarks on private chats.',
                },
              ].map((item, idx) => (
                <div
                  key={item.q}
                  className="rounded-2xl border border-slate-200 dark:border-[#2A3942] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                    className="w-full flex items-center justify-between px-4 py-3 text-left text-sm font-medium text-slate-900 dark:text-[#E9EDEF]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform ${
                        openFaq === idx ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openFaq === idx && (
                    <p className="px-4 pb-3.5 text-xs text-slate-600 dark:text-[#8696A0] leading-relaxed">
                      {item.a}
                    </p>
                  )}
                </div>
              ))}
            </div>
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              id="opt-help-ticket"
              title="Submit Support Ticket & My Tickets"
              subtitle="Send feedback or bug reports directly to admin team"
              badge={myFeedbackList.length > 0 ? `${myFeedbackList.length}` : undefined}
              icon={<MessageSquare className="w-4 h-4 text-sky-400" />}
              defaultOpen={true}
              forceOpen={forcedOpenSectionId === 'opt-help-ticket'}
            >
              <div className="p-4 sm:p-5 space-y-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!effectiveUid || !supportText.trim() || !feedbackSubject.trim() || feedbackBusy) {
                  return;
                }
                setFeedbackBusy(true);
                setFeedbackErr('');
                try {
                  await submitUserFeedback({
                    uid: effectiveUid,
                    userName: profile.name || 'User',
                    userHandle: profile.username || '',
                    userEmail: profile.email || undefined,
                    type: feedbackType,
                    subject: feedbackSubject.trim(),
                    message: supportText.trim(),
                  });
                  setFeedbackSubject('');
                  setSupportText('');
                  setSupportSent(true);
                  window.setTimeout(() => setSupportSent(false), 3000);
                } catch (err) {
                  setFeedbackErr(
                    err instanceof Error ? err.message : 'Unable to send feedback right now.'
                  );
                } finally {
                  setFeedbackBusy(false);
                }
              }}
              className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/60 border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                  Submit Feedback, Suggestion, or Bug Report
                </h3>
                <select
                  value={feedbackType}
                  onChange={(e) => setFeedbackType(e.target.value as UserFeedbackType)}
                  aria-label="Feedback category"
                  className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs font-medium text-slate-800 dark:text-[#E9EDEF]"
                >
                  <option value="feedback">General Feedback</option>
                  <option value="suggestion">Feature Suggestion</option>
                  <option value="bug">Bug Report</option>
                </select>
              </div>
              <input
                type="text"
                required
                maxLength={120}
                value={feedbackSubject}
                onChange={(e) => setFeedbackSubject(e.target.value)}
                placeholder="Short subject..."
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
              <textarea
                rows={3}
                required
                maxLength={2000}
                value={supportText}
                onChange={(e) => setSupportText(e.target.value)}
                placeholder="Describe details, steps to reproduce, or your feature idea..."
                className="w-full p-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
              />
              {feedbackErr && (
                <p className="text-xs text-rose-500">{feedbackErr}</p>
              )}
              <div className="flex items-center justify-between gap-2">
                {supportSent ? (
                  <span className="text-xs font-medium text-[#25D366]">
                    Submitted! Track replies below.
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    Sent directly to the admin team
                  </span>
                )}
                <button
                  type="submit"
                  disabled={feedbackBusy}
                  className="px-5 py-2 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] disabled:opacity-50"
                >
                  {feedbackBusy ? 'Sending...' : 'Submit Ticket'}
                </button>
              </div>
            </form>

            {myFeedbackList.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                  My Submitted Tickets ({myFeedbackList.length})
                </h3>
                {myFeedbackList.map((fb) => (
                  <div
                    key={fb.id}
                    className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/50 border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {fb.subject}
                      </p>
                      <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] text-[10px] font-bold uppercase shrink-0">
                        {fb.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-[#8696A0] whitespace-pre-line">
                      {fb.message}
                    </p>
                    {fb.adminReply && (
                      <div className="mt-2 rounded-xl bg-white dark:bg-[#111B21] border border-[#25D366]/30 p-2.5 text-xs">
                        <span className="font-semibold text-[#00A884] dark:text-[#25D366] block mb-0.5">
                          Official Team Reply
                        </span>
                        <p className="text-slate-700 dark:text-[#E9EDEF] whitespace-pre-line">
                          {fb.adminReply}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
              </div>
            </CollapsibleSection>
            </div>
          </div>
        );

      case 'ai_friend': {
        const moodEmojiMap: Record<string, string> = {
          Happy: '😊',
          Sad: '😢',
          Lonely: '💙',
          Stressed: '😟',
          Excited: '🤩',
          Normal: '🙂',
          Unknown: '✨',
        };
        const toggleChatAuth = (chatId: string) => {
          const current = aiFriendSettings.authorizedChatIds || [];
          const next = current.includes(chatId)
            ? current.filter((id) => id !== chatId)
            : [...current, chatId];
          void handleSaveAiFriendPatch(
            { authorizedChatIds: next },
            next.length > 0 ? 'Authorized chat selection updated.' : 'All chats de-authorized.'
          );
        };

        return (
          <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {!aiFriendBounds.enabled && (
              <div className="px-4 sm:px-5 py-3 bg-amber-500/10 border-b border-amber-500/20 text-xs text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>AI Friendship notifications are currently paused globally by administrator policy.</span>
              </div>
            )}

            {/* Master Control & Status */}
            <div id="opt-aif-master" data-setting-target="opt-aif-master" className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              <div className="px-4 sm:px-5 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <SettingIconBadge
                    icon={HeartHandshake}
                    size="md"
                    tone="text-[#25D366] bg-[#25D366]/10"
                    title="NEXUS AI FRIEND"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                      🤝 NEXUS AI FRIEND
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                      Warm check-ins when you stay away for a few days · Never guilt-tripping
                    </p>
                  </div>
                </div>
                {aiFriendLoading && <Loader2 className="w-4 h-4 animate-spin text-[#25D366] shrink-0" />}
              </div>

              <SwitchRow
                icon={BellRing}
                iconTone="text-[#25D366] bg-[#25D366]/10"
                title="🔔 Enable AI Friendship Notifications"
                subtitle={
                  aiFriendSettings.stoppedAllPersonalized
                    ? 'All personalized AI notifications are currently stopped.'
                    : aiFriendLastActiveMs
                      ? `Last active recorded: ${new Date(aiFriendLastActiveMs).toLocaleDateString()}`
                      : 'Receive at most one gentle check-in if you have not opened the app.'
                }
                checked={aiFriendSettings.aiFriendshipEnabled && !aiFriendSettings.stoppedAllPersonalized}
                disabled={aiFriendBusy || !aiFriendBounds.enabled}
                onChange={(v) =>
                  void handleSaveAiFriendPatch({
                    aiFriendshipEnabled: v,
                    stoppedAllPersonalized: v ? false : aiFriendSettings.stoppedAllPersonalized,
                  })
                }
              />

              <SwitchRow
                icon={PauseCircle}
                iconTone="text-amber-400 bg-amber-500/10"
                title="⏸️ Pause AI Friend Notifications"
                subtitle="Temporarily pause inactivity check-ins without erasing your settings"
                checked={aiFriendSettings.paused}
                disabled={aiFriendBusy || !aiFriendSettings.aiFriendshipEnabled}
                onChange={(v) => void handleSaveAiFriendPatch({ paused: v })}
              />
            </div>

            {/* Strict Opt-In Mood Personalization & Authorized Chat Consent */}
            <div id="opt-aif-mood" data-setting-target="opt-aif-mood" className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              <div className="px-4 sm:px-5 py-3 bg-emerald-500/[0.05] text-xs text-slate-600 dark:text-[#AEBAC1] flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-800 dark:text-[#E9EDEF]">Privacy Guarantee:</strong>{' '}
                  Mood personalization is <strong>strictly OFF by default</strong>. NEXUS never reads private chats
                  without explicit opt-in consent, never exposes your chats or mood to Admin, and never makes
                  medical or psychological diagnoses.
                </span>
              </div>

              <SwitchRow
                icon={Smile}
                iconTone="text-emerald-400 bg-emerald-500/10"
                title="💙 Mood-Based Personalization (Opt-in)"
                subtitle={
                  aiFriendBounds.moodAnalysisAllowed
                    ? 'Allow gentle tone personalization based on your authorized mood snapshot'
                    : 'Mood personalization is disabled by administrator policy'
                }
                checked={aiFriendSettings.moodPersonalizationEnabled}
                disabled={aiFriendBusy || !aiFriendBounds.moodAnalysisAllowed}
                onChange={(v) =>
                  void handleSaveAiFriendPatch({
                    moodPersonalizationEnabled: v,
                    chatContextConsent: v ? aiFriendSettings.chatContextConsent : false,
                  })
                }
              />

              <SwitchRow
                icon={MessagesSquare}
                iconTone="text-teal-400 bg-teal-500/10"
                title="🔐 Authorized Chat Context Consent"
                subtitle="Only analyze your own recent messages inside chats you explicitly check below"
                checked={aiFriendSettings.chatContextConsent}
                disabled={
                  aiFriendBusy ||
                  !aiFriendBounds.moodAnalysisAllowed ||
                  !aiFriendSettings.moodPersonalizationEnabled
                }
                onChange={(v) => void handleSaveAiFriendPatch({ chatContextConsent: v })}
              />

              {aiFriendSettings.moodPersonalizationEnabled && aiFriendSettings.chatContextConsent && (
                <div className="px-4 sm:px-5 py-4 space-y-3 bg-slate-50/70 dark:bg-[#0B141A]/50">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">
                      Select Conversations to Authorize ({aiFriendSettings.authorizedChatIds.length})
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleAnalyzeAuthorizedMood()}
                      disabled={aiMoodAnalyzeBusy || aiFriendSettings.authorizedChatIds.length === 0}
                      className="px-3 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1fbe5d] disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
                    >
                      {aiMoodAnalyzeBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>Analyze Authorized Context</span>
                    </button>
                  </div>

                  {authorizedChatSummaries.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                      No eligible chats with your messages found yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1 custom-scrollbar">
                      {authorizedChatSummaries.map((c) => {
                        const checked = aiFriendSettings.authorizedChatIds.includes(c.chatId);
                        return (
                          <label
                            key={c.chatId}
                            className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] cursor-pointer hover:border-[#25D366]/40 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-900 dark:text-[#E9EDEF] truncate">
                                {c.title}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                                {c.recentOwnMessages.length} recent own message(s)
                              </p>
                            </div>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={aiFriendBusy}
                              onChange={() => toggleChatAuth(c.chatId)}
                              className="w-4 h-4 accent-[#25D366] shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {aiMoodProfile && (
                    <div className="rounded-xl bg-white dark:bg-[#111B21] border border-[#25D366]/25 p-3 flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF]">
                          Your Private Mood Profile:{' '}
                          <span className="text-[#00A884] dark:text-[#25D366]">
                            {moodEmojiMap[aiMoodProfile.mood] || '✨'} {aiMoodProfile.mood}
                          </span>
                          <span className="ml-1.5 text-[10px] text-slate-500 dark:text-[#8696A0]">
                            ({aiMoodProfile.confidence} confidence · {aiMoodProfile.analyzedMessageCount} msgs)
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-[#AEBAC1]">
                          {aiMoodProfile.signalSummary}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Message Style Preferences */}
            <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              <SwitchRow
                icon={CloudRain}
                iconTone="text-sky-400 bg-sky-500/10"
                title="🕊️ Gentle Supportive (Sad / Lonely Check-ins)"
                subtitle="Allow caring, calm support check-ins when opted-in mood suggests low energy"
                checked={aiFriendSettings.allowSadMessages}
                disabled={aiFriendBusy}
                onChange={(v) => void handleSaveAiFriendPatch({ allowSadMessages: v })}
              />
              <SwitchRow
                icon={Laugh}
                iconTone="text-amber-400 bg-amber-500/10"
                title="😄 Light & Funny Messages"
                subtitle="Allow playful jokes and upbeat humor in friendly check-ins"
                checked={aiFriendSettings.allowFunnyMessages}
                disabled={aiFriendBusy}
                onChange={(v) => void handleSaveAiFriendPatch({ allowFunnyMessages: v })}
              />
              <SwitchRow
                icon={MessageCircleHeart}
                iconTone="text-[#25D366] bg-[#25D366]/10"
                title="💬 Friendly Miss You Messages"
                subtitle="Allow warm conversational check-ins asking how your day is going"
                checked={aiFriendSettings.allowFriendlyMessages}
                disabled={aiFriendBusy}
                onChange={(v) => void handleSaveAiFriendPatch({ allowFriendlyMessages: v })}
              />
              <SwitchRow
                icon={Shuffle}
                iconTone="text-teal-400 bg-teal-500/10"
                title="🎲 Random AI Check-in Style"
                subtitle="Vary between enabled friendly, funny, or upbeat styles without repeating"
                checked={aiFriendSettings.allowRandomAiMessages}
                disabled={aiFriendBusy}
                onChange={(v) => void handleSaveAiFriendPatch({ allowRandomAiMessages: v })}
              />
            </div>

            {/* Frequency, Inactivity Days & Language */}
            <div id="opt-aif-timing" data-setting-target="opt-aif-timing" className="px-4 sm:px-5 py-4 space-y-4">
              <div className="flex items-center gap-3">
                <SettingIconBadge icon={Clock} tone="text-[#25D366] bg-[#25D366]/10" title="Timing & Duration" />
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF]">
                    ⏱️ Inactivity Trigger & Frequency
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                    Choose how many inactive days trigger a gentle check-in
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {aiFriendBounds.inactivityPresetsDays.map((d) => {
                  const selected = aiFriendSettings.inactivityDays === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      disabled={aiFriendBusy}
                      onClick={() => void handleSaveAiFriendPatch({ inactivityDays: d })}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        selected
                          ? 'bg-[#25D366] text-[#0B141A] border-[#25D366]'
                          : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF] border-transparent hover:border-[#25D366]/40'
                      }`}
                    >
                      {d} {d === 1 ? 'Day' : 'Days'}
                    </button>
                  );
                })}
                {aiFriendBounds.allowCustomInactivityDays && (
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-xs text-slate-500 dark:text-[#8696A0]">Custom:</span>
                    <input
                      type="number"
                      min={aiFriendBounds.minCustomDays}
                      max={aiFriendBounds.maxCustomDays}
                      value={aiFriendSettings.inactivityDays}
                      disabled={aiFriendBusy}
                      onChange={(e) => {
                        const val = Math.max(
                          aiFriendBounds.minCustomDays,
                          Math.min(aiFriendBounds.maxCustomDays, Number(e.target.value) || 1)
                        );
                        setAiFriendSettings((prev) => ({ ...prev, inactivityDays: val }));
                      }}
                      onBlur={() =>
                        void handleSaveAiFriendPatch({ inactivityDays: aiFriendSettings.inactivityDays })
                      }
                      aria-label="Custom inactivity days"
                      className="w-16 h-9 px-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-[#E9EDEF] text-center focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-[#AEBAC1] mb-1.5">
                    Notification Frequency
                  </label>
                  <select
                    value={aiFriendSettings.frequency}
                    disabled={aiFriendBusy}
                    onChange={(e) =>
                      void handleSaveAiFriendPatch({
                        frequency: e.target.value as AiFriendshipFrequency,
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-[#E9EDEF]"
                  >
                    <option value="daily_if_inactive">Daily check-in (when inactive)</option>
                    <option value="every_2_days">Every 2 days (Gentle pace)</option>
                    <option value="every_3_days">Every 3 days (Low frequency)</option>
                    <option value="once_per_inactivity">Once per absence streak</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-[#AEBAC1] mb-1.5">
                    Preferred Notification Language
                  </label>
                  <select
                    value={aiFriendSettings.preferredLanguage}
                    disabled={aiFriendBusy}
                    onChange={(e) =>
                      void handleSaveAiFriendPatch({
                        preferredLanguage: e.target.value as 'auto' | 'bn' | 'en',
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-[#E9EDEF]"
                  >
                    <option value="auto">Auto (Match my chat language)</option>
                    <option value="bn">বাংলা (Bengali)</option>
                    <option value="en">English</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Quiet Hours */}
            <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              <SwitchRow
                icon={Moon}
                iconTone="text-indigo-400 bg-indigo-500/10"
                title="🌙 Quiet Hours"
                subtitle={`Silence AI Friend alerts between ${aiFriendSettings.quietStartHour}:00 and ${aiFriendSettings.quietEndHour}:00`}
                checked={aiFriendSettings.quietHoursEnabled}
                disabled={aiFriendBusy}
                onChange={(v) => void handleSaveAiFriendPatch({ quietHoursEnabled: v })}
              />
              {aiFriendSettings.quietHoursEnabled && (
                <div className="px-4 sm:px-5 py-3 flex flex-wrap items-center gap-4 bg-slate-50/70 dark:bg-[#0B141A]/40">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-[#E9EDEF]">
                    <span>Start hour:</span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={aiFriendSettings.quietStartHour}
                      onChange={(e) =>
                        setAiFriendSettings((prev) => ({
                          ...prev,
                          quietStartHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)),
                        }))
                      }
                      onBlur={() =>
                        void handleSaveAiFriendPatch({ quietStartHour: aiFriendSettings.quietStartHour })
                      }
                      className="w-16 h-8 px-2 rounded-lg bg-white dark:bg-[#202C33] border border-slate-200 dark:border-white/[0.08] text-xs text-center"
                    />
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-[#E9EDEF]">
                    <span>End hour:</span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={aiFriendSettings.quietEndHour}
                      onChange={(e) =>
                        setAiFriendSettings((prev) => ({
                          ...prev,
                          quietEndHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)),
                        }))
                      }
                      onBlur={() =>
                        void handleSaveAiFriendPatch({ quietEndHour: aiFriendSettings.quietEndHour })
                      }
                      className="w-16 h-8 px-2 rounded-lg bg-white dark:bg-[#202C33] border border-slate-200 dark:border-white/[0.08] text-xs text-center"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Data Control Actions: Delete AI Mood Profile & Stop All Personalized Notifications */}
            <div className="px-4 sm:px-5 py-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <SettingIconBadge
                    icon={Trash2}
                    tone="text-rose-400 bg-rose-500/10"
                    title="Delete AI Mood Profile"
                  />
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF]">
                      🗑️ Delete AI Mood Profile
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                      Erase stored mood profile & revoke all chat context consent immediately
                    </p>
                  </div>
                </div>
                {aiMoodDeleteConfirm ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={aiFriendBusy}
                      onClick={() => void handleDeleteAiMoodProfile()}
                      className="px-3.5 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold hover:bg-rose-600 transition-colors"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiMoodDeleteConfirm(false)}
                      className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-[#202C33] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={aiFriendBusy}
                    onClick={() => setAiMoodDeleteConfirm(true)}
                    className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-500 dark:text-rose-400 text-xs font-semibold transition-colors"
                  >
                    Delete Mood Data
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <SettingIconBadge
                    icon={Ban}
                    tone="text-rose-400 bg-rose-500/10"
                    title="Stop All Personalized Notifications"
                  />
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF]">
                      🚫 Stop All Personalized Notifications
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                      Immediately opt out of all AI re-engagement & mood-based pushes
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={aiFriendBusy}
                  onClick={() =>
                    void handleSaveAiFriendPatch(
                      {
                        aiFriendshipEnabled: false,
                        moodPersonalizationEnabled: false,
                        chatContextConsent: false,
                        authorizedChatIds: [],
                        stoppedAllPersonalized: true,
                      },
                      'All personalized AI Friend notifications have been stopped.'
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 text-xs font-bold transition-colors"
                >
                  Stop All Alerts
                </button>
              </div>
            </div>
          </div>
        );
      }

      case 'wellbeing':
        return (
          <Suspense fallback={<div className="p-6 text-xs text-[#8696A0]">Loading Digital Wellbeing...</div>}>
            <WellbeingSettingsPanel
              uid={effectiveUid || ''}
              screenTimeGlobal={screenTimeGlobal}
              screenTimePrefs={screenTimePrefs}
              screenTimeAdminOverride={screenTimeAdminOverride}
              screenTimeUsageRecord={screenTimeUsageRecord}
              usedSecondsToday={screenTimeUsedSeconds}
              sleepGlobal={sleepGlobal}
              sleepPrefs={sleepPrefs}
              sleepAdminOverride={sleepAdminOverride}
              emergencyCandidates={contacts
                .filter((c) => Boolean(c.uid && c.uid !== effectiveUid))
                .map((c: any) => ({
                  uid: c.uid!,
                  name: c.displayName || c.username || c.name || 'Friend',
                  avatar: c.photoURL || c.avatarUrl || c.avatar || '',
                }))}
              onToggleManualSleep={onToggleManualSleep}
            />
          </Suspense>
        );

      case 'about':
        if (updateCenterOpen) {
          return (
            <Suspense fallback={<div className="p-6 text-xs text-[#8696A0]">Loading Update Center...</div>}>
              <UpdateCenterView
                onBack={() => setUpdateCenterOpen(false)}
                onContactSupport={(prefill) => {
                  setSupportPrefill(prefill);
                  setUpdateCenterOpen(false);
                  setActiveCategory('help');
                }}
              />
            </Suspense>
          );
        }
        return (
          <div id="opt-about-main" data-setting-target="opt-about-main" className="space-y-4">
            <div className="mx-3 sm:mx-4 mt-3 rounded-2xl bg-gradient-to-br from-[#25D366]/15 via-[#111B21] to-[#111B21] border border-[#25D366]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#25D366]" />
                  NEXUS Update Center Pro
                </h3>
                <p className="text-xs text-[#AEBAC1] mt-0.5">
                  Check latest APK/PWA updates, verify SHA-256, open official Telegram channel, or report update issues.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUpdateCenterOpen(true)}
                className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold shrink-0"
              >
                Open Update Center
              </button>
            </div>
            <Suspense fallback={<div className="p-6 text-xs text-[#8696A0]">Loading App Info...</div>}>
              <AboutAppView
                appInfo={appInfo}
                fallbackAppName={resolvedAppName}
                fallbackLogoUrl={appLogoUrl}
                fallbackTagline={appTagline}
                isAppInstalled={isAppInstalled}
                installPromptAvailable={installPromptAvailable}
                platformBadge={platformBadge}
                onTriggerInstall={onTriggerInstall}
                updateState={appUpdate}
                onOpenUpdateHistory={onOpenUpdateHistory}
                unreadUpdateCount={unreadUpdateCount}
                onOpenShareApp={onOpenShareApp}
              />
            </Suspense>
          </div>
        );
    }
  };

  const isVerifiedAccount = Boolean(
    isOfficialAdmin ||
      profile.verified ||
      isVerified ||
      isSubscriptionActiveWithBlueBadge(billingStatus?.subscription, billingNowMs)
  );
  const activeSessionsCount = sessions.filter((s) => !s.revoked).length;

  type SettingsRowItem = {
    key: string;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    iconTone?: string;
    keywords: string;
    active?: boolean;
    meta?: string;
    destructive?: boolean;
    onClick: () => void;
    trailing?: React.ReactNode;
  };

  type SettingsGroupSection = {
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    items: SettingsRowItem[];
  };

  const settingsGroups: SettingsGroupSection[] = [
    {
      id: 'account-security',
      label: 'Account & Safety',
      icon: ShieldCheck,
      items: [
        {
          key: 'account',
          title: 'Account & Profile',
          subtitle: 'Profile details, 2FA notifications, linked devices & deletion',
          icon: UserRound,
          iconTone: 'text-[#25D366] bg-[#25D366]/10',
          keywords: 'account profile username email phone edit two step 2fa delete',
          active: activeCategory === 'account',
          onClick: () => setActiveCategory('account'),
        },
        {
          key: 'privacy',
          title: 'Privacy & Security',
          subtitle: 'Last seen, read receipts, App Lock, Vault, AI Shield & blocked list',
          icon: ShieldCheck,
          iconTone: 'text-emerald-400 bg-emerald-500/10',
          keywords: 'privacy security read receipts last seen disappearing app lock vault block harassment shield',
          active: activeCategory === 'privacy',
          onClick: () => setActiveCategory('privacy'),
        },
        {
          key: 'security',
          title: 'Passkey & Active Sessions',
          subtitle: passkeys.length > 0
            ? `${passkeys.length} passkey · ${activeSessionsCount} active session`
            : `WebAuthn passkeys, 2FA & ${activeSessionsCount} active session`,
          icon: KeyRound,
          iconTone: 'text-teal-400 bg-teal-500/10',
          keywords: 'passkey webauthn biometric fingerprint active sessions security center login',
          active: activeCategory === 'security',
          meta: `${activeSessionsCount} active`,
          onClick: () => setActiveCategory('security'),
        },
      ],
    },
    {
      id: 'preferences',
      label: 'Preferences',
      icon: SlidersHorizontal,
      items: [
        {
          key: 'notifications',
          title: 'Notifications & Sounds',
          subtitle: 'Message tones, call ringtone, vibrate, DND & background push',
          icon: Bell,
          iconTone: 'text-emerald-400 bg-emerald-500/10',
          keywords: 'notifications sounds tone ringtone vibrate dnd quiet hours push fcm',
          active: activeCategory === 'notifications',
          meta: unreadNotifCount > 0 ? `${unreadNotifCount} new` : undefined,
          onClick: () => setActiveCategory('notifications'),
        },
        {
          key: 'appearance',
          title: 'Appearance & Themes',
          subtitle: `${settings.appearance.theme === 'dark' ? 'Dark' : settings.appearance.theme === 'light' ? 'Light' : 'System'} mode · Density & snowfall effects`,
          icon: Palette,
          iconTone: 'text-teal-400 bg-teal-500/10',
          keywords: 'appearance theme dark light system compact density snowfall',
          active: activeCategory === 'appearance',
          onClick: () => setActiveCategory('appearance'),
        },
        {
          key: 'chats',
          title: 'Chat & Messaging',
          subtitle: 'Theme studio, wallpapers, bubbles, Enter is send & chat backup',
          icon: MessagesSquare,
          iconTone: 'text-[#25D366] bg-[#25D366]/10',
          keywords: 'chat messaging wallpaper bubble studio backup export archive clear history',
          active: activeCategory === 'chats',
          onClick: () => setActiveCategory('chats'),
        },
        {
          key: 'storage',
          title: 'Storage & Data Usage',
          subtitle: `${formatFileSize(storageSummary.totalBytes)} used · Smart Data Saver & auto-download`,
          icon: HardDrive,
          iconTone: 'text-emerald-400 bg-emerald-500/10',
          keywords: 'storage data usage network cache data saver auto download wifi mobile',
          active: activeCategory === 'storage',
          meta: settings.storage.dataSaverEnabled ? 'Saver on' : undefined,
          onClick: () => setActiveCategory('storage'),
        },
        {
          key: 'language',
          title: 'Language & Region',
          subtitle: `${settings.appearance.language} · Translator preferences`,
          icon: Languages,
          iconTone: 'text-teal-400 bg-teal-500/10',
          keywords: 'language region bangla english spanish french japanese translator',
          onClick: () =>
            handleJumpToSettingOption({
              id: 'lang-jump',
              title: 'App language',
              description: 'Language & Region',
              category: 'appearance',
              categoryLabel: 'Appearance',
              targetId: 'opt-language-region',
              keywords: 'language region',
              icon: Languages,
              emoji: '🌐',
            }),
        },
        {
          key: 'ai-companion',
          title: 'AI & Companion Settings',
          subtitle: settings.privacy.aiHarassmentShieldEnabled !== false
            ? 'Toxicity Shield active · Smart replies & companion privacy'
            : 'Toxicity Shield off for incoming · Companion privacy',
          icon: Bot,
          iconTone: 'text-[#25D366] bg-[#25D366]/10',
          keywords: 'ai companion harassment toxicity shield smart reply summary support assistant',
          onClick: () =>
            handleJumpToSettingOption({
              id: 'ai-shield-jump',
              title: 'AI Harassment & Toxicity Shield',
              description: 'AI & Companion Settings',
              category: 'privacy',
              categoryLabel: 'Privacy',
              targetId: 'opt-privacy-ai-shield',
              keywords: 'ai shield companion',
              icon: Bot,
              emoji: '🤖',
            }),
        },
        {
          key: 'ai_friend',
          title: 'NEXUS AI FRIEND',
          subtitle: 'Smart Miss You alerts, opt-in mood personalization & quiet hours',
          icon: HeartHandshake,
          iconTone: 'text-[#25D366] bg-[#25D366]/10',
          keywords: 'ai friend miss you mood personalization quiet hours consent inactivity',
          active: activeCategory === 'ai_friend',
          meta: aiFriendSettings.aiFriendshipEnabled && !aiFriendSettings.stoppedAllPersonalized && !aiFriendSettings.paused
            ? 'Active'
            : 'Paused',
          onClick: () => setActiveCategory('ai_friend'),
        },
        {
          key: 'wellbeing',
          title: 'Screen Time & Sleep Mode',
          subtitle: 'Daily usage limits, auto-logout, bedtime & wake-up schedule',
          icon: Moon,
          iconTone: 'text-indigo-400 bg-indigo-500/10',
          keywords: 'screen time limit auto logout sleep mode bedtime wake up schedule digital wellbeing',
          active: activeCategory === 'wellbeing',
          onClick: () => setActiveCategory('wellbeing'),
        },
        {
          key: 'lists',
          title: 'Contacts & Blocked Lists',
          subtitle: `${contacts.length} saved contacts · ${blockedUsers.length} blocked`,
          icon: Users,
          iconTone: 'text-emerald-300 bg-emerald-500/10',
          keywords: 'lists contacts friends blocked unblock',
          active: activeCategory === 'lists',
          onClick: () => setActiveCategory('lists'),
        },
      ],
    },
    {
      id: 'nexus-services',
      label: 'NEXUS Services',
      icon: Layers,
      items: [
        {
          key: 'subscription',
          title: 'Subscription & Payments',
          subtitle: `${planLabel} · bKash, Nagad & payment verification`,
          icon: Gem,
          iconTone: 'text-[#25D366] bg-[#25D366]/10',
          keywords: 'subscription payments plans free paid vip bkash nagad card upgrade badge',
          active: activeCategory === 'subscription',
          meta: billingStatus?.subscription?.planId && billingStatus.subscription.planId !== 'free'
            ? billingStatus.subscription.planId.toUpperCase()
            : undefined,
          onClick: () => setActiveCategory('subscription'),
        },
        ...(onOpenMarketplace
          ? [
              {
                key: 'nexus-marketplace',
                title: 'NEXUS Marketplace Pro',
                subtitle: 'Shop multi-vendor stores, flash sales, vouchers, orders & seller center',
                icon: ShoppingBag,
                iconTone: 'text-[#F85606] bg-[#F85606]/10',
                keywords: 'nexus marketplace shop store cart checkout vouchers orders bkash nagad cod seller',
                meta: 'Shop',
                onClick: onOpenMarketplace,
              },
            ]
          : []),
        {
          key: 'pet_store',
          title: 'Pet Store',
          subtitle: 'Buy unique animated pets, claim daily coins & manage companions',
          icon: Store,
          iconTone: 'text-amber-400 bg-amber-500/10',
          keywords: 'pet store unique shop buy adopt companion dragon fox bunny phoenix coins',
          active: activeCategory === 'pet_store',
          meta: 'Unique',
          onClick: () => setActiveCategory('pet_store'),
        },
        ...(onOpenNexusBank
          ? [
              {
                key: 'bank-card',
                title: 'NEXUS Bank Card',
                subtitle: 'Silver, Gold & Black virtual cards, XP wallet & ledger',
                icon: WalletCards,
                iconTone: 'text-amber-400 bg-amber-500/10',
                keywords: 'nexus bank card virtual wallet xp silver gold black ledger',
                onClick: onOpenNexusBank,
              },
            ]
          : []),
        ...(onTriggerInstall
          ? [
              {
                key: 'download-center',
                title: 'Download Center',
                subtitle: isAppInstalled
                  ? 'Installed on this device · APK & platform options'
                  : installSubtitle || 'Install Web App, Desktop App, or Android APK',
                icon: Download,
                iconTone: 'text-emerald-400 bg-emerald-500/10',
                keywords: 'download center install app pwa apk android desktop ios',
                meta: !isAppInstalled ? platformBadge || (installPromptAvailable ? 'Ready' : undefined) : 'Installed',
                onClick: () => void onTriggerInstall(),
              },
            ]
          : []),
        ...(onOpenGamesHub
          ? [
              {
                key: 'game-zone',
                title: 'Game Zone',
                subtitle: 'Multiplayer rooms, leaderboards, invites & tournaments',
                icon: Gamepad2,
                iconTone: 'text-teal-400 bg-teal-500/10',
                keywords: 'game zone games hub multiplayer play tournament leaderboard',
                onClick: onOpenGamesHub,
              },
            ]
          : []),
      ],
    },
    {
      id: 'studios',
      label: 'More Tools & Studios',
      icon: Wrench,
      items: [
        ...(onOpenSupportAi && aiSupportEnabled
          ? [
              {
                key: 'support-ai',
                title: supportAssistantName || 'NEXUS AI Support',
                subtitle: `Live troubleshooting · ${supportAssistantBadge || 'AI Assistant'}`,
                icon: Headset,
                iconTone: 'text-[#25D366] bg-[#25D366]/10',
                keywords: 'support ai assistant help chat',
                onClick: onOpenSupportAi,
              },
            ]
          : []),
        ...(onOpenFreeChat && freeChatEnabled
          ? [
              {
                key: 'free-chat',
                title: 'NEXUS Free Chat',
                subtitle: settings.storage.dataSaverEnabled
                  ? 'Data Saver active · Nearby P2P offline chat'
                  : 'Low-data messaging & offline nearby chat',
                icon: Zap,
                iconTone: 'text-emerald-400 bg-emerald-500/10',
                keywords: 'free chat offline nearby p2p low data saver',
                onClick: onOpenFreeChat,
              },
            ]
          : []),
        ...(experienceCenterEnabled && onOpenExperienceCenter
          ? [
              {
                key: 'experience-center',
                title: 'Experience Center',
                subtitle: 'Welcome voice, Sound Studio, Identity Card & chat themes',
                icon: Sparkles,
                iconTone: 'text-teal-400 bg-teal-500/10',
                keywords: 'experience center welcome voice audio sound studio identity card',
                onClick: onOpenExperienceCenter,
              },
            ]
          : []),
        ...(onOpenPersonalSanctuary
          ? [
              {
                key: 'sanctuary',
                title: 'Personal Sanctuary & Diaries',
                subtitle: 'Memory scrapbook, mood calendar, secret & voice diary',
                icon: BookHeart,
                iconTone: 'text-emerald-400 bg-emerald-500/10',
                keywords: 'personal sanctuary diary mood scrapbook memory voice',
                onClick: () => onOpenPersonalSanctuary('scrapbook'),
              },
            ]
          : []),
        ...(onOpenExpansionHub
          ? [
              {
                key: 'expansion-hub',
                title: 'Expansion Studio',
                subtitle: '3D avatar, memory map, sticker maker & creative tools',
                icon: Shuffle,
                iconTone: 'text-teal-400 bg-teal-500/10',
                keywords: 'expansion studio 3d avatar memory map hologram sticker maker',
                onClick: onOpenExpansionHub,
              },
            ]
          : []),
        ...(onOpenNotifications
          ? [
              {
                key: 'notif-inbox',
                title: 'Notification Inbox',
                subtitle: 'Announcements & platform alerts',
                icon: History,
                iconTone: 'text-emerald-300 bg-emerald-500/10',
                keywords: 'notification inbox announcements alerts notices',
                meta: unreadNotifCount > 0 ? `${unreadNotifCount} unread` : undefined,
                onClick: onOpenNotifications,
              },
            ]
          : []),
        ...(onOpenShareApp
          ? [
              {
                key: 'share-app',
                title: 'Share & Invite Friends',
                subtitle: 'Copy invite link or share via QR code',
                icon: Share2,
                iconTone: 'text-[#25D366] bg-[#25D366]/10',
                keywords: 'share app invite friends link qr',
                onClick: onOpenShareApp,
              },
            ]
          : []),
        ...(onOpenNameDrop
          ? [
              {
                key: 'namedrop-pro',
                title: 'NEXUS NameDrop Pro',
                subtitle: 'Phone-to-phone NFC, BLE & QR contact exchange',
                icon: Wifi,
                iconTone: 'text-[#25D366] bg-gradient-to-br from-[#25D366]/15 to-[#F59E0B]/15',
                keywords: 'namedrop name drop nfc bluetooth nearby contact share card',
                onClick: onOpenNameDrop,
              },
            ]
          : []),
        {
          key: 'app-guide',
          title: 'Interactive App Guide',
          subtitle: 'Step-by-step walkthroughs in English & বাংলা',
          icon: Compass,
          iconTone: 'text-emerald-400 bg-emerald-500/10',
          keywords: 'guide walkthrough tutorial screenshots bangla help',
          onClick: () => openAppGuideDrawer('guides'),
        },
        ...(bgMusicConfigured
          ? [
              {
                key: 'bg-music',
                title: 'Background Music',
                subtitle: effectiveBgMusicEnabled ? 'Playing · Tap to mute' : 'Muted · Tap to enable',
                icon: Music,
                iconTone: 'text-teal-400 bg-teal-500/10',
                keywords: 'background music audio sound mute',
                onClick: () => {
                  const nextVal = !effectiveBgMusicEnabled;
                  if (onToggleBgMusic) {
                    onToggleBgMusic(nextVal);
                  } else {
                    void applySettingsUpdate({
                      ...settings,
                      notifications: { ...settings.notifications, bgMusicEnabled: nextVal },
                    });
                  }
                },
                trailing: (
                  <span
                    className={`relative inline-flex items-center h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors ${
                      effectiveBgMusicEnabled ? 'bg-[#25D366]' : 'bg-slate-300 dark:bg-[#2A3942]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                        effectiveBgMusicEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </span>
                ),
              },
            ]
          : []),
      ],
    },
    {
      id: 'support-about',
      label: 'Support & System',
      icon: LifeBuoy,
      items: [
        {
          key: 'help',
          title: 'Help Center & Support',
          subtitle: 'FAQ, live support assistant & feedback tickets',
          icon: LifeBuoy,
          iconTone: 'text-emerald-400 bg-emerald-500/10',
          keywords: 'help center support faq feedback bug report ticket',
          active: activeCategory === 'help',
          onClick: () => setActiveCategory('help'),
        },
        {
          key: 'about',
          title: 'About NEXUS',
          subtitle:
            appInfo && appInfo.published !== false && appInfo.appName
              ? `${appInfo.appName} · Version ${appInfo.appVersion || APP_VERSION}`
              : `Version ${APP_VERSION} · Build ${APP_SHORT_BUILD_ID}`,
          icon: Info,
          iconTone: 'text-teal-400 bg-teal-500/10',
          keywords: 'about nexus version build changelog terms privacy policy',
          active: activeCategory === 'about',
          onClick: () => setActiveCategory('about'),
        },
        ...(isAdminUser
          ? [
              {
                key: 'admin-panel',
                title: 'Admin Panel',
                subtitle: 'Manage users, moderation, payments & system config',
                icon: Shield,
                iconTone: 'text-[#25D366] bg-[#25D366]/10',
                keywords: 'admin panel dashboard users moderation',
                onClick: onOpenAdmin,
              },
            ]
          : []),
        {
          key: 'logout',
          title: 'Logout',
          subtitle: `Sign out of ${profile.phone || profile.email || profile.username || 'this account'}`,
          icon: LogOut,
          iconTone: 'text-rose-400 bg-rose-500/10',
          keywords: 'logout sign out exit account',
          destructive: true,
          onClick: onLogout,
        },
      ],
    },
  ];

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const filteredGroups = trimmedQuery
    ? settingsGroups
        .map((group) => ({
          ...group,
          items: group.items.filter(
            (item) =>
              item.title.toLowerCase().includes(trimmedQuery) ||
              item.subtitle.toLowerCase().includes(trimmedQuery) ||
              item.keywords.includes(trimmedQuery)
          ),
        }))
        .filter((group) => group.items.length > 0)
    : settingsGroups;

  const renderSettingsListContent = () => (
    <div className="space-y-5 pb-6">
      {/* Profile Header Card — Realistic Rainy Weather Glass Environment */}
      {!trimmedQuery && (
        <div
          className="relative rounded-2xl overflow-hidden border border-white/[0.16] shadow-[0_14px_38px_-14px_rgba(3,9,16,0.75)] backdrop-blur-md transition-colors"
        >
          <Suspense fallback={null}>
            <RainyWeatherProfileBackdrop />
          </Suspense>
          <div className="relative z-10 p-4 sm:p-5 text-white">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={onOpenProfile}
                aria-label="Open profile"
                className={`relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] ${
                  isOfficialAdmin ? '' : 'ring-2 ring-[#25D366]/50'
                }`}
              >
                {isOfficialAdmin ? (
                  <OfficialAdminAvatarRing size="lg">
                    <Avatar name={profile.name} src={profile.avatar} color={profile.avatarColor} size="lg" />
                  </OfficialAdminAvatarRing>
                ) : (
                  <Avatar name={profile.name} src={profile.avatar} color={profile.avatarColor} size="lg" />
                )}
              </button>

              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="inline-flex items-center gap-1.5 max-w-full text-left group focus-visible:outline-none"
                >
                  <span className="text-[18px] font-display font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] truncate group-hover:text-[#6EE7B7] transition-colors">
                    {profile.name || 'NEXUS Member'}
                  </span>
                  {isOfficialAdmin ? (
                    <OfficialAdminBadges size="sm" />
                  ) : (
                    isVerifiedAccount && <VerifiedBadge size="sm" />
                  )}
                  {billingStatus?.subscription?.vipBadge && <VipBadge size="sm" />}
                  {selectedEmoji && <span className="text-base shrink-0 drop-shadow-sm">{selectedEmoji}</span>}
                </button>

                <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-200/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]">
                  <span className="font-mono truncate">{nexusIdValue || 'NEXUS User'}</span>
                  {nexusIdValue && (
                    <button
                      type="button"
                      onClick={() => void handleCopyNexusId()}
                      aria-label="Copy NEXUS ID"
                      className="inline-flex items-center justify-center p-1 rounded-md hover:bg-white/[0.14] text-slate-200 hover:text-[#25D366] transition-colors shrink-0"
                    >
                      {nexusIdCopied ? <Check className="w-3.5 h-3.5 text-[#25D366]" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 mt-1 text-xs text-slate-200/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)] flex-wrap">
                  <button
                    type="button"
                    onClick={() => setActiveCategory('subscription')}
                    className="font-semibold text-[#4ADE80] hover:underline focus-visible:outline-none"
                  >
                    {planLabel}
                  </button>
                  {isVerifiedAccount && (
                    <>
                      <span aria-hidden="true" className="text-white/50">·</span>
                      <span className="text-slate-100">Verified</span>
                    </>
                  )}
                  {isOfficialAdmin && (
                    <>
                      <span aria-hidden="true" className="text-white/50">·</span>
                      <span className="text-[#25D366] font-semibold">{officialAdminTitle}</span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setQrModalOpen(true)}
                aria-label="Show QR code"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-black/25 border border-white/15 backdrop-blur-sm text-[#25D366] hover:bg-[#25D366]/20 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
              >
                <QrCode className="w-5 h-5" />
              </button>
            </div>

            {profile.about && (
              <p className="mt-3 pt-3 border-t border-white/[0.14] text-xs text-slate-100/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)] line-clamp-2">
                {profile.about}
              </p>
            )}

            <div className="mt-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setEmojiPickerOpen((prev) => !prev)}
                className="text-xs font-medium text-slate-100/90 hover:text-[#4ADE80] drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)] transition-colors inline-flex items-center gap-1.5"
              >
                {selectedEmoji ? (
                  <span className="text-sm leading-none">{selectedEmoji}</span>
                ) : (
                  <Smile className="w-3.5 h-3.5 text-[#25D366]" />
                )}
                <span>{selectedEmoji ? 'Change mood' : 'Set quick mood emoji'}</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenProfile}
                className="text-xs font-semibold text-[#25D366] hover:text-[#4ADE80] drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] hover:underline inline-flex items-center gap-1"
              >
                <Pencil className="w-3 h-3" />
                <span>Edit profile</span>
              </button>
            </div>

            {emojiPickerOpen && (
              <div className="mt-2.5 flex items-center gap-1 flex-wrap pt-2.5 border-t border-white/[0.14] bg-black/20 rounded-xl px-2 pb-2 backdrop-blur-sm">
                {QUICK_STATUS_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      setSelectedEmoji(em);
                      setEmojiPickerOpen(false);
                      onUpdateEmojiStatus?.(em);
                    }}
                    className="w-9 h-9 rounded-lg hover:bg-white/[0.14] text-lg flex items-center justify-center transition-colors"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Deep Direct Setting Matches when Searching */}
      {trimmedQuery && matchingSettingOptions.length > 0 && (
        <section className="space-y-1.5">
          <p className="px-2 text-xs font-semibold text-[#008069] dark:text-[#25D366] inline-flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5" />
            <span>Direct settings ({matchingSettingOptions.length})</span>
          </p>
          <div className="rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
            {matchingSettingOptions.slice(0, 10).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleJumpToSettingOption(item)}
                className="group w-full min-h-[56px] flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.035] text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#25D366]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <SettingIconBadge
                    icon={item.icon}
                    size="md"
                    tone="text-[#25D366] bg-[#25D366]/10"
                    title={item.title}
                  />
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-medium text-slate-900 dark:text-[#E9EDEF] truncate">
                      {item.emoji ? `${item.emoji} ` : ''}
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate mt-0.5">
                      {item.categoryLabel} · {item.description}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#25D366] shrink-0" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Categorized Settings Groups */}
      {filteredGroups.map((group) => {
        const GroupIcon = group.icon;
        return (
          <section key={group.id} className="space-y-1.5">
            <p className="px-2 text-xs font-semibold text-slate-500 dark:text-[#8696A0] inline-flex items-center gap-1.5">
              <GroupIcon className="w-3.5 h-3.5 text-[#25D366]/80" />
              <span>{group.label}</span>
            </p>
            <div className="rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
              {group.items.map((item) => {
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-guide-target={`settings-cat-${item.key}`}
                    onClick={item.onClick}
                    className={`group w-full min-h-[56px] flex items-center gap-3.5 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#25D366] ${
                      item.active
                        ? 'bg-[#25D366]/[0.09] dark:bg-[#25D366]/[0.12]'
                        : item.destructive
                          ? 'hover:bg-rose-500/[0.06]'
                          : 'hover:bg-slate-50 dark:hover:bg-white/[0.035]'
                    }`}
                  >
                    <SettingIconBadge
                      icon={item.icon}
                      size="md"
                      tone={item.iconTone || 'text-[#25D366] bg-[#25D366]/10'}
                      title={item.title}
                    />
                    <div className="flex-1 min-w-0">
                      <p
                        className={`text-[15px] font-medium truncate leading-snug ${
                          item.destructive
                            ? 'text-rose-500 dark:text-rose-400'
                            : 'text-slate-900 dark:text-[#E9EDEF]'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate mt-0.5">
                        {item.subtitle}
                      </p>
                    </div>
                    {item.meta && (
                      <span className="text-[11px] font-medium text-[#008069] dark:text-[#25D366] shrink-0">
                        {item.meta}
                      </span>
                    )}
                    {item.trailing ?? (
                      !item.destructive && (
                        <ChevronRight
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            item.active
                              ? 'text-[#25D366]'
                              : 'text-slate-400 dark:text-[#8696A0]/70 group-hover:text-[#25D366]'
                          }`}
                        />
                      )
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      {trimmedQuery && filteredGroups.length === 0 && matchingSettingOptions.length === 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] px-5 py-8 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/10 text-[#25D366] mx-auto flex items-center justify-center">
            <Search className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
            No settings matched &ldquo;{searchQuery.trim()}&rdquo;
          </p>
          <p className="text-xs text-slate-500 dark:text-[#8696A0]">
            Try searching for privacy, passkey, theme, notifications, storage, or bank card.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSearchOpen(false);
            }}
            className="mt-1 px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1fbe5d] transition-colors inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Clear search</span>
          </button>
        </div>
      )}

      {!trimmedQuery && (
        <p className="text-center text-[11px] text-slate-400 dark:text-[#8696A0]/70 pt-1">
          {resolvedAppName} · Version {APP_VERSION}
        </p>
      )}
    </div>
  );

  const renderDesktopWelcome = () => (
    <div className="h-full flex flex-col items-center justify-center px-8 py-12 text-center">
      <div className="w-16 h-16 rounded-2xl bg-[#25D366]/10 ring-1 ring-[#25D366]/20 flex items-center justify-center text-[#25D366] mb-5">
        <ShieldCheck className="w-8 h-8" />
      </div>
      <h2 className="text-xl font-display font-bold text-slate-900 dark:text-[#E9EDEF] text-balance">
        {resolvedAppName} Settings
      </h2>
      <p className="text-sm text-slate-500 dark:text-[#8696A0] max-w-sm mt-2 leading-relaxed">
        Select any category on the left to manage your account, privacy, passkeys, appearance, notifications, storage, and connected NEXUS services.
      </p>
      <div className="mt-8 grid grid-cols-2 gap-3 w-full max-w-md text-left">
        <button
          type="button"
          onClick={() => setActiveCategory('privacy')}
          className="group p-4 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] hover:border-[#25D366]/40 transition-colors"
        >
          <SettingIconBadge icon={ShieldCheck} size="md" tone="text-[#25D366] bg-[#25D366]/10" title="Privacy & Shield" />
          <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] mt-2.5">Privacy & Shield</p>
          <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
            {settings.privacy.aiHarassmentShieldEnabled !== false ? 'AI Shield active' : 'Manage controls'}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setActiveCategory('subscription')}
          className="group p-4 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] hover:border-[#25D366]/40 transition-colors"
        >
          <SettingIconBadge icon={Gem} size="md" tone="text-emerald-400 bg-emerald-500/10" title="Subscription" />
          <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] mt-2.5">Subscription</p>
          <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">{planLabel}</p>
        </button>
        <button
          type="button"
          onClick={() => setActiveCategory('chats')}
          className="group p-4 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] hover:border-[#25D366]/40 transition-colors"
        >
          <SettingIconBadge icon={MessagesSquare} size="md" tone="text-teal-400 bg-teal-500/10" title="Chat Themes" />
          <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] mt-2.5">Chat Themes</p>
          <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">Wallpapers & backup</p>
        </button>
        <button
          type="button"
          onClick={() => setActiveCategory('security')}
          className="group p-4 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] hover:border-[#25D366]/40 transition-colors"
        >
          <SettingIconBadge icon={KeyRound} size="md" tone="text-[#25D366] bg-[#25D366]/10" title="Passkeys" />
          <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] mt-2.5">Passkeys</p>
          <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
            {activeSessionsCount} active session{activeSessionsCount === 1 ? '' : 's'}
          </p>
        </button>
      </div>
    </div>
  );

  return (
    <div className="cwf-slot-target-settings flex flex-col h-full w-full max-w-full overflow-x-hidden bg-[#F0F2F5] dark:bg-[#0B141A]">
      {/* Top Bar */}
      <header className="safe-header flex items-center justify-between gap-2 px-3 sm:px-4 min-h-[58px] shrink-0 z-20 bg-white dark:bg-[#111B21] border-b border-slate-200/80 dark:border-white/[0.06]">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              if (searchOpen && !activeCategory) {
                setSearchOpen(false);
                setSearchQuery('');
              } else {
                nav.goBack();
              }
            }}
            aria-label="Back"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <h1 className="text-[18px] font-display font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
              <span className="lg:hidden">
                {activeCategoryMeta ? activeCategoryMeta.title : 'Settings'}
              </span>
              <span className="hidden lg:inline">
                {activeCategoryMeta ? `Settings · ${activeCategoryMeta.title}` : 'Settings'}
              </span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {savingSetting && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-[#8696A0] mr-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25D366]" />
              <span className="hidden sm:inline">Saving…</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => setQrModalOpen(true)}
            aria-label="My QR code"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-600 dark:text-[#AEBAC1] hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
          >
            <QrCode className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onOpenProfile}
            aria-label="Edit profile"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-600 dark:text-[#AEBAC1] hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
          >
            <Pencil className="w-[18px] h-[18px]" />
          </button>
        </div>
      </header>

      {/* Feedback Banner */}
      {settingsFeedback && (
        <div className="px-3 sm:px-4 pt-2.5 shrink-0 z-10 max-w-2xl lg:max-w-none mx-auto w-full">
          <div
            role="status"
            className={`rounded-xl px-4 py-2.5 text-xs font-medium flex items-center gap-2 border ${
              settingsFeedback.type === 'ok'
                ? 'bg-[#25D366]/10 border-[#25D366]/30 text-[#008069] dark:text-[#25D366]'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
            }`}
          >
            {settingsFeedback.type === 'ok' ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">{settingsFeedback.text}</span>
          </div>
        </div>
      )}

      {/* Responsive Master-Detail Body */}
      <div className="flex-1 min-h-0 flex w-full overflow-hidden">
        {/* Left Sidebar (Always visible on desktop/tablet lg+, shown on mobile when no category is open) */}
        <aside
          className={`${
            activeCategory ? 'hidden lg:flex' : 'flex'
          } flex-col w-full lg:w-[370px] xl:w-[400px] lg:shrink-0 lg:border-r lg:border-slate-200/80 lg:dark:border-white/[0.06] h-full min-h-0 bg-[#F0F2F5] dark:bg-[#0B141A]`}
        >
          {/* Sticky Search Box */}
          <div className="px-3 sm:px-4 pt-3 pb-2.5 shrink-0">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 dark:text-[#8696A0] absolute left-3.5 pointer-events-none" />
              <input
                ref={homeSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  if (val && !searchOpen) setSearchOpen(true);
                }}
                placeholder="Search settings…"
                aria-label="Search settings"
                className="w-full h-10 pl-10 pr-9 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] text-sm text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchOpen(false);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-[#E9EDEF]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Settings List */}
          <div
            ref={!activeCategory ? scrollBodyRef : undefined}
            className="flex-1 min-h-0 overflow-y-auto ios-scroll custom-scrollbar px-3 sm:px-4 pb-[max(5.5rem,calc(4.75rem+env(safe-area-inset-bottom,0px)))]"
          >
            {renderSettingsListContent()}
          </div>
        </aside>

        {/* Right Detail Panel (Shown on desktop always, on mobile only when a category is selected) */}
        <main
          ref={activeCategory ? scrollBodyRef : undefined}
          className={`${
            activeCategory ? 'block' : 'hidden lg:block'
          } flex-1 min-w-0 min-h-0 overflow-y-auto ios-scroll custom-scrollbar pb-[max(5.5rem,calc(4.75rem+env(safe-area-inset-bottom,0px)))] bg-[#F0F2F5] dark:bg-[#0B141A]`}
        >
          {activeCategory ? (
            <div key={activeCategory} className="max-w-3xl mx-auto px-2 sm:px-5 py-2.5 sm:py-4">
              <div
                data-guide-target="settings-detail-panel"
                className="rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-white/[0.06] overflow-x-clip"
              >
                {renderCategoryDetail()}
              </div>
            </div>
          ) : (
            renderDesktopWelcome()
          )}
        </main>
      </div>

      <FloatingBackToTop
        scrollContainerRef={scrollBodyRef}
        watchKey={activeCategory || homeGroupTab}
        bottomOffsetClass="bottom-[max(5.5rem,calc(4.75rem+env(safe-area-inset-bottom,0px)))] right-4"
      />

      {/* QR Code Modal */}
      {qrModalOpen && (
        <div
          onClick={() => setQrModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-install-pop w-full max-w-xs max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#111B21] rounded-3xl border border-slate-200 dark:border-[#2A3942] p-6 text-center space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                My Profile QR Code
              </h3>
              <button
                type="button"
                onClick={() => setQrModalOpen(false)}
                aria-label="Close QR modal"
                className="p-1.5 rounded-full text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mx-auto w-44 h-44 rounded-2xl bg-white p-3 flex flex-col items-center justify-center border border-slate-200 overflow-hidden">
              {profileQrUrl ? (
                <img src={profileQrUrl} alt="Profile QR Code" className="w-full h-full object-contain" />
              ) : (
                <QrCode className="w-32 h-32 text-[#0B141A]" />
              )}
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">{profile.name}</p>
              <p className="text-xs text-[#25D366] font-mono mt-0.5">{profile.username}</p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(profile.username || profile.name);
                  setQrCopied(true);
                  window.setTimeout(() => setQrCopied(false), 1800);
                } catch {
                  // ignore clipboard failure
                }
              }}
              className="w-full py-2.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold flex items-center justify-center gap-2"
            >
              {qrCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{qrCopied ? 'Copied username!' : 'Copy username'}</span>
            </button>
          </div>
        </div>
      )}
      {/* Enable Notifications Guide Modal */}
      {notifGuideOpen && onEnablePushNotifications && (
        <div
          onClick={() => !pushBusy && setNotifGuideOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-install-pop w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] flex items-center justify-center shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                    Stay connected with real-time alerts
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                    Why browser notification permission is helpful
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => setNotifGuideOpen(false)}
                aria-label="Close notifications guide"
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-left">
              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-[#1F2C33]/80 border border-slate-100 dark:border-[#2A3942]">
                <MessageSquare className="w-4 h-4 text-[#00A884] dark:text-[#25D366] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF]">
                    Instant lock-screen &amp; background delivery
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-[#8696A0] mt-0.5 leading-relaxed">
                    Receive new chat messages and incoming call alerts immediately even when the app tab is closed or your screen is locked.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-[#1F2C33]/80 border border-slate-100 dark:border-[#2A3942]">
                <Check className="w-4 h-4 text-[#00A884] dark:text-[#25D366] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF]">
                    Quick Reply &amp; Mark as Read
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-[#8696A0] mt-0.5 leading-relaxed">
                    Preview sender names and messages directly in your notification shade and reply or jump straight into the conversation.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-[#1F2C33]/80 border border-slate-100 dark:border-[#2A3942]">
                <Lock className="w-4 h-4 text-[#00A884] dark:text-[#25D366] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF]">
                    Full privacy &amp; mute control
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-[#8696A0] mt-0.5 leading-relaxed">
                    You can mute individual chats, enable Do Not Disturb, or disable push notifications on any device at any time.
                  </p>
                </div>
              </div>

              {pushCaps.isIOS && !pushCaps.isStandalonePwa && (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                  <strong>iPhone / iPad tip:</strong> Tap Safari&apos;s Share button and select{' '}
                  <strong>Add to Home Screen</strong> first, then open the installed app to grant notification permission.
                </div>
              )}

              {pushCaps.permission === 'denied' && (
                <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-600 dark:text-rose-300 leading-relaxed">
                  Notifications are currently blocked by your browser site settings. Tap the lock/site icon in your address bar to allow notifications, then try again.
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => setNotifGuideOpen(false)}
                className="flex-1 py-2.5 px-4 rounded-full bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] transition-colors"
              >
                Not Now
              </button>
              <button
                type="button"
                disabled={pushBusy}
                onClick={async () => {
                  setPushBusy(true);
                  setPushStatusErr(null);
                  try {
                    const res = await onEnablePushNotifications();
                    setPushCaps(getNotificationCapabilities());
                    setPushStatusMsg(res.message);
                    const devs = await fetchRegisteredPushDevices(effectiveUid);
                    setPushDevices(devs);
                    setNotifGuideOpen(false);
                  } catch (err) {
                    setPushStatusErr(
                      err instanceof Error ? err.message : 'Unable to request push permission.'
                    );
                    setNotifGuideOpen(false);
                  } finally {
                    setPushBusy(false);
                  }
                }}
                className="flex-1 py-2.5 px-4 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {pushBusy
                  ? 'Requesting...'
                  : pushCaps.permission === 'granted'
                    ? 'Sync Device Token'
                    : 'Allow Notifications'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

