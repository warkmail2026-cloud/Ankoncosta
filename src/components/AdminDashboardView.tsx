import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRightLeft,
  AudioLines,
  BadgeCheck,
  Ban,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Bot,
  BotMessageSquare,
  Boxes,
  BrainCircuit,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Clapperboard,
  Clock,
  Compass,
  Cpu,
  CreditCard,
  Database,
  Download,
  Eye,
  EyeOff,
  Film,
  Flag,
  Flame,
  Gamepad2,
  Globe,
  HardDrive,
  Headphones,
  HeartHandshake,
  Info,
  KeyRound,
  Landmark,
  Layers,
  Layout,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  MessageSquare,
  MessageSquarePlus,
  MessagesSquare,
  Moon,
  Music,
  Palette,
  PawPrint,
  Pencil,
  Phone,
  Play,
  Plus,
  Power,
  QrCode,
  Radio,
  RefreshCw,
  Rocket,
  RotateCcw,
  Save,
  Scale,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Snowflake,
  Sparkles,
  Square,
  Stethoscope,
  Sun,
  Timer,
  Terminal,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  Users,
  Video,
  Volume2,
  Wand2,
  Wifi,
  Wrench,
  X,
  Zap,
  Crown,
  ShoppingBag,
} from 'lucide-react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from 'firebase/auth';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { ANIMATION_SYSTEM_CONTROL } from '../config/animationControl';
import { ChatThemesAdminPanel } from '../admin/ChatThemesAdminPanel';
import { NexusMusicAdminPanel } from '../admin/NexusMusicAdminPanel';
import { NexusQuotaGuardPanel } from '../admin/NexusQuotaGuardPanel';
import { NexusMotionStudioPanel } from '../admin/NexusMotionStudioPanel';
import { NameDropAdminPanel } from '../admin/NameDropAdminPanel';
import { MarketplaceAdminPanel } from '../admin/MarketplaceAdminPanel';
import { AppOwnershipTransferPanel } from '../admin/AppOwnershipTransferPanel';
import { NexusUniversalAdminSearch } from '../admin/NexusUniversalAdminSearch';
import { AdminAiSettingFinderModal } from '../admin/AdminAiSettingFinderModal';
import { setPendingSettingsTargetId } from '../services/mainAppSettingsCatalog';
import {
  NexusAdminNotificationCenter,
  RedNotificationBadge,
  type AdminNotificationEntry,
} from '../admin/NexusAdminNotificationCenter';
import { apiFetch } from '../services/apiClient';
import { triggerDrawWinToast } from '../motion/MotionContext';
import { RollingNumber } from '../motion/motionPrimitives';
import {
  ActivityLogRecord,
  AdminAiControlAction,
  AdminEmailGrantRecord,
  AdminInviteRecord,
  AdminLiveStats,
  AdminLoginAttemptRecord,
  AdminMemberRecord,
  AdminRoleId,
  AdminRoleMatrix,
  AdminSectionId,
  AdminUser,
  AdminVisibilityConfig,
  AiSupportAssistantConfig,
  Announcement,
  AppAnimationConfig,
  AppBrandingConfig,
  AppInfoConfig,
  Community,
  ContentReport,
  CustomBadgeDefinition,
  CustomFeatureRecord,
  CustomPageRecord,
  DEFAULT_ADMIN_ROLES,
  DEFAULT_ADMIN_VISIBILITY_CONFIG,
  DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG,
  DEFAULT_APP_ANIMATION_CONFIG,
  DEFAULT_APP_BRANDING,
  DEFAULT_APP_INFO_CONFIG,
  DEFAULT_DISCOVER_MODULE_CONFIG,
  DEFAULT_DYNAMIC_UI_CONFIG,
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_FREE_CHAT_CONFIG,
  DEFAULT_GLOBAL_ANIMATION_SLOTS,
  DEFAULT_SPLASH_SCREEN_CONFIG,
  DEFAULT_WELCOME_NOTICE,
  DiscoverModuleConfig,
  DynamicUiConfig,
  DynamicUiItem,
  FeatureFlagsConfig,
  FreeChatGlobalConfig,
  GlobalAnimationSlotKey,
  MainTab,
  SecurityEventRecord,
  SecuritySessionRecord,
  SettingsCategoryId,
  SmartNotificationRecord,
  SplashAnimationType,
  SupportRequestRecord,
  SystemConfig,
  TikTokVideo,
  UserDeviceRecord,
  UserFeatureOverrideRecord,
  UserFeedbackRecord,
  WelcomeNoticeConfig,
  WelcomeVoiceMode,
} from '../types';
import {
  buildTikTokVideoFromMetadata,
  fetchTikTokMetadata,
  getOfficialTikTokPlayerSrc,
  isDirectVideoFileUrl,
  ParsedTikTokInfo,
} from '../services/tiktokService';
import {
  FEATURE_CATALOG_META,
  saveAdminRoleMatrixToFirestore,
  saveAppBrandingToFirestore,
  saveCustomFeature,
  saveFeatureFlagsToFirestore,
  saveUserFeatureOverride,
  subscribeAllUserFeatureOverrides,
  subscribeCustomFeatures,
} from '../services/featureService';
import {
  saveDynamicUiConfig,
  subscribeCustomPages,
  subscribeDynamicUiConfig,
  subscribeDynamicUiItems,
} from '../services/dynamicUiService';
import {
  sendSmartAdminNotification,
  subscribeUserSmartNotifications,
} from '../services/smartNotificationService';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  DEFAULT_MAINTENANCE_TITLE,
  buildMaintenanceCompleteMessage,
  formatCountdownCompact,
  formatCountdownParts,
  mergeMaintenanceChanges,
  toDatetimeLocalValue,
} from '../utils/maintenanceHelpers';
import { subscribeAllFeedbackForAdmin } from '../services/feedbackService';
import { VerifiedBadge } from './VerifiedBadge';
import {
  resetScrollPosition,
  smoothScrollContainerToTop,
} from '../hooks/useScrollRestoration';
import {
  CollapsibleSection,
  FloatingBackToTop,
  SimplePaginationBar,
} from './ScrollNavPrimitives';
import {
  checkSuperAdminStatus,
  createAdminInvite,
  deleteAdminInvite,
  deleteAdminMember,
  getCurrentAdminRecord,
  grantAdminAccessByEmail,
  isPrimarySuperAdminEmail,
  logAdminActivity,
  revokeAdminEmailGrant,
  subscribeAdminActivityLogs,
  subscribeAdminEmailGrants,
  subscribeAdminInvites,
  subscribeAdminLoginAttempts,
  subscribeAdminMembers,
  SuperAdminStatus,
  updateAdminEmailGrant,
  updateAdminMember,
} from '../services/adminGovernanceService';
import {
  normalizeGlobalAnimationSlots,
  saveBrandingAnimationsConfig,
} from '../services/brandingAnimationService';
import {
  previewWelcomeVoice,
  stopWelcomeVoicePreview,
} from '../services/welcomeVoiceService';
import { FeatureManagementPanel } from '../admin/FeatureManagementPanel';
import { DynamicUiManagementPanel } from '../admin/DynamicUiManagementPanel';
import { SmartNotificationPanel } from '../admin/SmartNotificationPanel';
import { AnalyticsDashboardPanel } from '../admin/AnalyticsDashboardPanel';
import { FeedbackCenterPanel } from '../admin/FeedbackCenterPanel';
import { AdminGovernancePanels } from '../admin/AdminGovernancePanels';
import { AdminSecurityFirewallPanel } from '../admin/AdminSecurityFirewallPanel';
import { Ai360SafetyModerationPanel } from '../admin/Ai360SafetyModerationPanel';
import { Ai360ControlCenterPanel } from '../admin/Ai360ControlCenterPanel';
import { PlatformOpsPanels } from '../admin/PlatformOpsPanels';
import { WelcomeNoticePanel } from '../admin/WelcomeNoticePanel';
import { DiscoverAdminPanel } from '../admin/DiscoverAdminPanel';
import { QrAdminPanel } from '../admin/QrAdminPanel';
import { SplashScreenControlsPanel } from '../admin/SplashScreenControlsPanel';
import { AppBrandingManagementPanel } from '../admin/AppBrandingManagementPanel';
import { BackgroundAnimationPanel } from '../admin/BackgroundAnimationPanel';
import { ChatListAnimationPanel } from '../admin/ChatListAnimationPanel';
import { AppInfoAdminPanel } from '../admin/AppInfoAdminPanel';
import { EmailBrandingPanel } from '../admin/EmailBrandingPanel';
import { AppUpdateControlsPanel } from '../admin/AppUpdateControlsPanel';
import { NexusUpdateManagementAddon } from '../admin/NexusUpdateManagementAddon';
import { NexusSupportManagementPanel } from '../admin/NexusSupportManagementPanel';
import { AiApiManagementPanel } from '../admin/AiApiManagementPanel';
import { MetaAiFriendAdminPanel } from '../admin/MetaAiFriendAdminPanel';
import { NextGenAdminPanel } from '../admin/NextGenAdminPanel';
import { ExpansionAdminPanel } from '../admin/ExpansionAdminPanel';
import { PlanPaymentAdminPanel } from '../admin/PlanPaymentAdminPanel';
import { NexusBankAdminPanel } from '../admin/NexusBankAdminPanel';
import { NexusAiDoctorPanel } from '../admin/NexusAiDoctorPanel';
import { NexusFirebaseControlCenterPanel } from '../admin/NexusFirebaseControlCenterPanel';
import { DualBackendAdminPanel } from '../admin/DualBackendAdminPanel';
import { MultiBackendManagerPanel } from '../admin/MultiBackendManagerPanel';
import { AdminHierarchyPanel } from '../admin/AdminHierarchyPanel';
import { NexusAiAdminPanel } from '../admin/NexusAiAdminPanel';
import { fetchDoctorAlerts } from '../services/appDoctorService';
import { LegalSecurityCenterPanel } from '../admin/LegalSecurityCenterPanel';
import { StreakAdminPanel } from '../admin/StreakAdminPanel';
import { PetManagementAdminPanel } from '../admin/PetManagementAdminPanel';
import { ScreenTimeAdminPanel } from '../admin/ScreenTimeAdminPanel';
import { SleepModeAdminPanel } from '../admin/SleepModeAdminPanel';
import {
  SeasonalAnimationAdminPanel,
  SeasonalAnimationConfig,
  getCalendarSeason,
  getCurrentSeason,
  getSummerSeasonNotificationState,
  loadSeasonalConfigLocal,
  saveSeasonalConfigToFirestore,
  subscribeSeasonalConfig,
  writeLocalSummerAckYear,
} from './SeasonalAnimationSystem';
import {
  adminAssignBadgesToUser,
  adminDeleteCustomBadge,
  adminSaveCustomBadge,
  subscribeCustomBadges,
  subscribeUserAssignedBadges,
} from '../services/personalSpacesService';
import {
  AdminVisibilityManagerPanel,
  KnowledgeBaseAdminPanel,
  SupportInboxAdminPanel,
} from '../admin/SupportAndVisibilityPanels';
import {
  ensureSuperAdminVisibilityBootstrapped,
  saveAiSupportConfig,
  subscribeAdminVisibilityConfig,
  subscribeAiSupportConfig,
  subscribeAllSupportRequests,
} from '../services/supportKnowledgeService';
import { FreeChatAdminPanel } from '../admin/FreeChatAdminPanel';
import { ExperienceCenterAdminPanel } from '../admin/ExperienceCenterAdminPanel';
import { UnlimitedChatAdminPanel } from '../admin/UnlimitedChatAdminPanel';
import { GamesAdminPanel } from '../admin/GamesAdminPanel';
import { GameLeaderboardControlPanel } from '../admin/GameLeaderboardControlPanel';
import { OfficialAdminAiPanel } from '../admin/OfficialAdminAiPanel';
import { AiFriendshipAdminPanel } from '../admin/AiFriendshipAdminPanel';
import { saveFreeChatConfig, subscribeFreeChatConfig } from '../services/freeChatService';
import {
  saveExperienceCenterConfig,
  subscribeExperienceCenterConfig,
  subscribeExperienceSounds,
} from '../services/experienceCenterService';
import {
  AdminLivePreviewPane,
  LivePreviewDraftBundle,
  PreviewScreenId,
} from '../admin/AdminLivePreviewPane';
import { subscribeGlobalUnlimitedConfig } from '../services/unlimitedChatService';
import {
  ConnectivityMode,
  DEFAULT_EXPERIENCE_CENTER_CONFIG,
  DEFAULT_GLOBAL_UNLIMITED_CHAT_CONFIG,
  ExperienceCenterConfig,
  ExperienceSoundItem,
  GlobalUnlimitedChatConfig,
} from '../types';
import { subscribeToAppInfo } from '../services/appInfoService';
import {
  AdminCategoryBoxDashboard,
  buildMergedAdminCategories,
} from '../admin/AdminCategoryBoxDashboard';
import { AdminIndividualOptionGrid } from '../admin/AdminIndividualOptionGrid';
import { AdminOptionPreviewPage } from '../admin/AdminOptionPreviewPage';
import { getCategoryDefById, getCategoryIdForSection } from '../admin/adminCategoryRegistry';
import {
  expandSmartSearchTokens,
  loadSavedGuideLang,
  saveGuideLang,
  type AdminGuideLang,
} from '../admin/adminGuideKnowledge';
import {
  AdminSensitiveActionModal,
  type SensitiveActionRequest,
} from '../admin/AdminSmartGuideModal';
import {
  DEFAULT_CLIENT_CATEGORY_HUB_CONFIG,
  saveAdminCategoryHubConfig,
  scanEntireApplicationForAdmin,
  subscribeAdminCategoryHubConfig,
} from '../services/adminDiscoveryService';
import {
  saveScreenTimeGlobalConfigAdmin,
  subscribeScreenTimeGlobalConfig,
} from '../services/screenTimeService';
import {
  saveSleepModeGlobalConfigAdmin,
  subscribeSleepModeGlobalConfig,
} from '../services/sleepModeService';
import {
  savePetSystemConfigAdmin,
  subscribePetSystemConfig,
} from '../services/petSystemService';
import { getEffectiveXpConfig } from '../services/petProgressionService';
import { saveExpansionConfig, subscribeExpansionConfig } from '../services/expansionService';
import { saveGamesHubConfig, subscribeGamesHubConfig } from '../services/gamesMultiplayerService';
import { DEFAULT_GAMES_HUB_CONFIG } from '../data/gamesCatalog';
import { saveStreakAdminConfig, subscribeStreakConfig } from '../services/streakService';
import {
  Ai360ModuleFlags,
  Ai360SystemConfig,
  fetchAdminAi360Overview,
  updateAdminAi360Config,
} from '../services/ai360Service';
import { fetchAdminBillingOverview, saveAdminBillingConfig } from '../services/planPaymentService';
import type {
  AdminCategoryHubConfig,
  DiscoveredOptionItem,
  ExpansionConfig,
  FeatureCategoryKey,
  GamesHubConfig,
  PetSystemConfig,
  PetXpConfig,
  PlanPaymentGlobalConfig,
  ScreenTimeGlobalConfig,
  SleepModeGlobalConfig,
  StreakConfig,
} from '../types';
import {
  DEFAULT_CLIENT_STREAK_CONFIG,
  DEFAULT_EXPANSION_CONFIG,
  DEFAULT_PET_SYSTEM_CONFIG,
  DEFAULT_SCREEN_TIME_GLOBAL_CONFIG,
  DEFAULT_SLEEP_MODE_GLOBAL_CONFIG,
} from '../types';
import {
  deletePostComment,
  setDiscoverPostModerationStatus,
} from '../services/discoverService';
import {
  deleteVideoComment,
  updateDiscoverVideoAdmin,
} from '../services/discoverVideoService';
import { setCommunitySuspendedInFirestore } from '../services/chatService';
import { upsertUserModeration } from '../services/firebaseUserService';
import { saveWelcomeNoticeToFirestore } from '../services/welcomeNoticeService';
import { AnimatedAppName } from './AnimatedAppName';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { AdminConfirmDialog } from './AdminConfirmDialog';
import { useBackOverlay, useNavigation } from '../contexts/NavigationContext';

interface AdminDashboardViewProps {
  users: AdminUser[];
  videos: TikTokVideo[];
  communities?: Community[];
  reports: ContentReport[];
  announcements: Announcement[];
  systemConfig: SystemConfig;
  featureFlags?: FeatureFlagsConfig;
  branding?: AppBrandingConfig;
  appInfo?: AppInfoConfig;
  animationConfig?: AppAnimationConfig;
  onSaveAnimationConfig?: (nextConfig: AppAnimationConfig) => Promise<void>;
  discoverModuleConfig?: DiscoverModuleConfig;
  onSaveDiscoverModuleConfig?: (next: DiscoverModuleConfig) => Promise<void>;
  roleMatrix?: AdminRoleMatrix;
  welcomeNotice?: WelcomeNoticeConfig;
  totalGroupsCount: number;
  liveStats?: AdminLiveStats | null;
  storiesCount?: number;
  adminEmail?: string;
  adminUid?: string;
  hasMoreUsers?: boolean;
  loadingMoreUsers?: boolean;
  onLoadMoreUsers?: () => Promise<void> | void;
  onRefreshStats?: () => Promise<void> | void;
  onUpdateUsers: (users: AdminUser[]) => void;
  onUpdateUserModeration?: (user: AdminUser) => Promise<void>;
  onUpdateVideos: (videos: TikTokVideo[]) => void;
  onAddTikTokVideo?: (video: TikTokVideo) => Promise<void>;
  onEditTikTokVideo?: (video: TikTokVideo) => Promise<void>;
  onSetTikTokVideoStatus?: (videoId: string, status: TikTokVideo['status']) => Promise<void>;
  onDeleteTikTokVideo?: (videoId: string) => Promise<void>;
  onUpdateReports: (reports: ContentReport[]) => void;
  onResolveReport?: (id: string, status: 'Resolved' | 'Dismissed') => Promise<void> | void;
  onUpdateAnnouncements: (announcements: Announcement[]) => void;
  onCreateAnnouncement?: (ann: Announcement) => Promise<void>;
  onToggleAnnouncement?: (id: string, active: boolean) => Promise<void>;
  onDeleteAnnouncement?: (id: string) => Promise<void>;
  onUpdateSystemConfig: (config: SystemConfig, persistNow?: boolean) => void;
  onSaveSystemConfig?: (config: SystemConfig) => Promise<void>;
  onBackToApp: () => void;
  onLogout: () => void;
  connectivityMode?: ConnectivityMode;
  pendingLocalQueueCount?: number;
  lastSyncAtMs?: number;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  users,
  videos,
  communities = [],
  reports,
  announcements,
  systemConfig,
  featureFlags = DEFAULT_FEATURE_FLAGS,
  branding = DEFAULT_APP_BRANDING,
  appInfo,
  animationConfig,
  onSaveAnimationConfig,
  discoverModuleConfig,
  onSaveDiscoverModuleConfig,
  roleMatrix = DEFAULT_ADMIN_ROLES,
  welcomeNotice = DEFAULT_WELCOME_NOTICE,
  totalGroupsCount,
  liveStats,
  storiesCount = 0,
  adminEmail,
  adminUid,
  hasMoreUsers = false,
  loadingMoreUsers = false,
  onLoadMoreUsers,
  onRefreshStats,
  onUpdateUsers,
  onUpdateUserModeration,
  onUpdateVideos,
  onAddTikTokVideo,
  onEditTikTokVideo,
  onSetTikTokVideoStatus,
  onDeleteTikTokVideo,
  onUpdateReports,
  onResolveReport,
  onUpdateAnnouncements,
  onCreateAnnouncement,
  onToggleAnnouncement,
  onDeleteAnnouncement,
  onUpdateSystemConfig,
  onSaveSystemConfig,
  onBackToApp,
  onLogout,
  connectivityMode = 'online',
  pendingLocalQueueCount = 0,
  lastSyncAtMs = 0,
}) => {
  const effectiveAdminUid = adminUid || auth.currentUser?.uid || '';
  const effectiveAdminEmail = adminEmail || auth.currentUser?.email || '';

  const nav = useNavigation();
  const section: AdminSectionId =
    nav.currentRoute.surface === 'admin-dashboard'
      ? nav.currentRoute.adminSection || 'overview'
      : 'overview';
  const setSection = useCallback(
    (nextSection: AdminSectionId) => {
      nav.navigate({ surface: 'admin-dashboard', adminSection: nextSection });
    },
    [nav]
  );
  const mainScrollRef = useRef<HTMLElement>(null);
  const sectionScrollTopsRef = useRef<Record<string, number>>({});
  const prevSectionRef = useRef<AdminSectionId>(section);
  const [selectedBoxCategoryId, setSelectedBoxCategoryId] = useState<string | null>(null);
  const [dashboardHubMode, setDashboardHubMode] = useState<'individual' | 'categories'>('individual');
  const [adminOptionFocusActive, setAdminOptionFocusActive] = useState(false);
  const [aiFinderOpen, setAiFinderOpen] = useState(false);
  const [aiFinderSeedQuery, setAiFinderSeedQuery] = useState('');

  // Preserve exact scrollTop per admin section instead of forcing scroll-to-top on re-renders,
  // category changes, hub switches, or Firebase listener updates.
  useEffect(() => {
    const el = mainScrollRef.current;
    if (!el) return;
    const onScroll = () => {
      sectionScrollTopsRef.current[prevSectionRef.current] = el.scrollTop;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    const prev = prevSectionRef.current;
    if (prev === section) return;
    prevSectionRef.current = section;
    const el = mainScrollRef.current;
    if (!el) return;
    const targetTop = sectionScrollTopsRef.current[section] ?? 0;
    const rafId = window.requestAnimationFrame(() => {
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTop = targetTop;
      }
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [section]);

  const scrollAdminToTop = useCallback((smooth = true) => {
    if (smooth) {
      smoothScrollContainerToTop(mainScrollRef);
    } else {
      resetScrollPosition(mainScrollRef);
    }
  }, []);

  const handleScrollAdminToTop = useCallback(() => {
    scrollAdminToTop(true);
  }, [scrollAdminToTop]);

  const handleOpenCategoryManager = useCallback(() => {
    setDashboardHubMode('categories');
  }, []);

  const handleBackToIndividualBoxes = useCallback(() => {
    setDashboardHubMode('individual');
  }, []);

  const [adminNavSearch, setAdminNavSearch] = useState('');
  const [mobileNavSearchOpen, setMobileNavSearchOpen] = useState(false);
  const [collapsedAdminCats, setCollapsedAdminCats] = useState<Record<string, boolean>>({});
  const [clickPulse, setClickPulse] = useState<{ key: string; seq: number }>({ key: '', seq: 0 });
  const [sidebarCatQuery, setSidebarCatQuery] = useState('');
  const [mobileSuperGroup, setMobileSuperGroup] = useState<'ops' | 'users' | 'chats' | 'design_ai' | 'system'>('ops');

  const triggerClickAnim = useCallback((key: string) => {
    setClickPulse((prev) => ({ key, seq: prev.seq + 1 }));
  }, []);

  const handleSelectAdminSection = useCallback(
    (nextSection: AdminSectionId, fromCategoryId?: string) => {
      const el = mainScrollRef.current;
      if (el) {
        sectionScrollTopsRef.current[prevSectionRef.current] = el.scrollTop;
      }
      if (fromCategoryId) {
        setSelectedBoxCategoryId(fromCategoryId);
      } else if (nextSection !== 'overview') {
        setSelectedBoxCategoryId(getCategoryIdForSection(nextSection));
      }
      setAdminOptionFocusActive(false);
      setSection(nextSection);
    },
    [setSection]
  );

  const handleToggleSidebarCategory = useCallback(
    (category: string) => {
      triggerClickAnim(`cat:${category}`);
      setCollapsedAdminCats((prev) => ({
        ...prev,
        [category]: !prev[category],
      }));
    },
    [triggerClickAnim]
  );
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'All' | AdminUser['status']>('All');
  const [userPage, setUserPage] = useState(1);
  const USER_PAGE_SIZE = 20;
  const [badgeSearch, setBadgeSearch] = useState('');
  const [badgeFilter, setBadgeFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [badgePage, setBadgePage] = useState(1);
  const BADGE_PAGE_SIZE = 16;
  const [inspectedUser, setInspectedUser] = useState<AdminUser | null>(null);
  const [refreshingStats, setRefreshingStats] = useState(false);
  const [livePreviewOverride, setLivePreviewOverride] = useState<boolean | null>(null);
  const [sectionPreviewModalOpen, setSectionPreviewModalOpen] = useState(false);
  const [pendingModerationConfirm, setPendingModerationConfirm] = useState<
    | { kind: 'user_status'; user: AdminUser; nextStatus: AdminUser['status'] }
    | { kind: 'user_verify'; user: AdminUser; nextVerified: boolean }
    | { kind: 'delete_announcement'; announcement: Announcement }
    | null
  >(null);
  const [moderationBusy, setModerationBusy] = useState(false);

  // Admin Governance State
  const [currentAdmin, setCurrentAdmin] = useState<AdminMemberRecord | null>(null);
  const [superAdminStatus, setSuperAdminStatus] = useState<SuperAdminStatus | null>(null);
  const [adminMembers, setAdminMembers] = useState<AdminMemberRecord[]>([]);
  const [adminInvites, setAdminInvites] = useState<AdminInviteRecord[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogRecord[]>([]);
  const [loginAttempts, setLoginAttempts] = useState<AdminLoginAttemptRecord[]>([]);

  // Critical operation reauthentication modal
  const [reauthAction, setReauthAction] = useState<{
    label: string;
    run: () => Promise<void>;
    onCancel?: () => void;
  } | null>(null);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthError, setReauthError] = useState('');
  const [reauthBusy, setReauthBusy] = useState(false);
  const [lastReauthMs, setLastReauthMs] = useState(0);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [guideLang, setGuideLang] = useState<AdminGuideLang>(() => loadSavedGuideLang());
  const [topSensitiveAction, setTopSensitiveAction] = useState<SensitiveActionRequest | null>(null);
  const handleChangeGuideLang = useCallback((next: AdminGuideLang) => {
    setGuideLang(next);
    saveGuideLang(next);
  }, []);

  // Custom Profile Badges Admin State
  const [customBadges, setCustomBadges] = useState<CustomBadgeDefinition[]>([]);
  const [newBadgeEmoji, setNewBadgeEmoji] = useState('🌟');
  const [newBadgeLabel, setNewBadgeLabel] = useState('');
  const [newBadgeColor, setNewBadgeColor] = useState('#25D366');
  const [newBadgeDesc, setNewBadgeDesc] = useState('');
  const [customBadgeBusy, setCustomBadgeBusy] = useState(false);
  const [customBadgeNotice, setCustomBadgeNotice] = useState<string | null>(null);
  const [assignBadgeTargetUid, setAssignBadgeTargetUid] = useState<string>('');
  const [assignUserBadgeIds, setAssignUserBadgeIds] = useState<string[]>([]);
  const [assignBadgeSaving, setAssignBadgeSaving] = useState(false);

  const dismissReauthModal = useCallback(() => {
    setReauthAction((prev) => {
      prev?.onCancel?.();
      return null;
    });
    setReauthPassword('');
    setReauthError('');
  }, []);

  useBackOverlay(
    Boolean(inspectedUser),
    () => setInspectedUser(null),
    'admin-inspected-user'
  );
  useBackOverlay(
    Boolean(reauthAction) && !reauthBusy,
    dismissReauthModal,
    'admin-reauth-modal'
  );

  // Admin idle timeout tracking — keep exact seconds in a ref so the 6,900-line Admin Panel
  // only re-renders when the displayed minute actually changes (prevents 1Hz re-render storms
  // and scroll jumps during user interaction/touch).
  const timeoutMinutes = systemConfig.adminSessionTimeoutMin ?? 60;
  const [idleRemainingMin, setIdleRemainingMin] = useState(timeoutMinutes);
  const idleRemainingSecRef = useRef(timeoutMinutes * 60);
  const onLogoutRef = useRef(onLogout);
  useEffect(() => {
    onLogoutRef.current = onLogout;
  }, [onLogout]);

  useEffect(() => {
    const totalSec = timeoutMinutes * 60;
    idleRemainingSecRef.current = totalSec;
    setIdleRemainingMin(timeoutMinutes);
    const reset = () => {
      idleRemainingSecRef.current = totalSec;
      setIdleRemainingMin((prev) => (prev === timeoutMinutes ? prev : timeoutMinutes));
    };
    window.addEventListener('pointerdown', reset, { passive: true });
    window.addEventListener('keydown', reset, { passive: true });
    const iv = window.setInterval(() => {
      const nextSec = idleRemainingSecRef.current - 1;
      idleRemainingSecRef.current = nextSec;
      if (nextSec <= 0) {
        window.clearInterval(iv);
        onLogoutRef.current();
        return;
      }
      const nextMin = Math.floor(nextSec / 60);
      setIdleRemainingMin((prev) => (prev === nextMin ? prev : nextMin));
    }, 1000);
    return () => {
      window.clearInterval(iv);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [timeoutMinutes]);

  // Dynamic Features, UI, Notifications & Feedback Admin State
  const [customFeatures, setCustomFeatures] = useState<CustomFeatureRecord[]>([]);
  const [allUserOverrides, setAllUserOverrides] = useState<
    Record<string, UserFeatureOverrideRecord>
  >({});
  const [dynamicUiConfig, setDynamicUiConfig] = useState<DynamicUiConfig>(DEFAULT_DYNAMIC_UI_CONFIG);
  const [dynamicUiItems, setDynamicUiItems] = useState<DynamicUiItem[]>([]);
  const [customPages, setCustomPages] = useState<CustomPageRecord[]>([]);
  const [smartNotifications, setSmartNotifications] = useState<SmartNotificationRecord[]>([]);
  const [feedbackList, setFeedbackList] = useState<UserFeedbackRecord[]>([]);
  const [liveAppInfo, setLiveAppInfo] = useState<AppInfoConfig>(appInfo || DEFAULT_APP_INFO_CONFIG);
  const [aiSupportConfig, setAiSupportConfig] = useState<AiSupportAssistantConfig>(
    DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG
  );
  const [adminVisibilityConfig, setAdminVisibilityConfig] = useState<AdminVisibilityConfig>(
    DEFAULT_ADMIN_VISIBILITY_CONFIG
  );
  const [supportRequests, setSupportRequests] = useState<SupportRequestRecord[]>([]);
  const [freeChatConfig, setFreeChatConfig] = useState<FreeChatGlobalConfig>(
    DEFAULT_FREE_CHAT_CONFIG
  );
  const [globalUnlimitedConfig, setGlobalUnlimitedConfig] = useState<GlobalUnlimitedChatConfig>(
    DEFAULT_GLOBAL_UNLIMITED_CHAT_CONFIG
  );
  const [experienceCenterConfig, setExperienceCenterConfig] = useState<ExperienceCenterConfig>(
    DEFAULT_EXPERIENCE_CENTER_CONFIG
  );
  const [experienceSounds, setExperienceSounds] = useState<ExperienceSoundItem[]>([]);
  const [seasonalConfig, setSeasonalConfig] = useState<SeasonalAnimationConfig>(() =>
    loadSeasonalConfigLocal()
  );
  const [expansionConfigState, setExpansionConfigState] = useState<ExpansionConfig>(
    DEFAULT_EXPANSION_CONFIG
  );
  const [gamesHubConfigState, setGamesHubConfigState] = useState<GamesHubConfig>(
    DEFAULT_GAMES_HUB_CONFIG
  );
  const [streakConfigState, setStreakConfigState] = useState<StreakConfig>(
    DEFAULT_CLIENT_STREAK_CONFIG
  );
  const [ai360ConfigState, setAi360ConfigState] = useState<Ai360SystemConfig | null>(null);
  const [billingConfigState, setBillingConfigState] = useState<PlanPaymentGlobalConfig | null>(
    null
  );
  const [categoryHubConfig, setCategoryHubConfig] = useState<AdminCategoryHubConfig>(
    DEFAULT_CLIENT_CATEGORY_HUB_CONFIG
  );
  const [screenTimeConfigState, setScreenTimeConfigState] = useState<ScreenTimeGlobalConfig>(
    DEFAULT_SCREEN_TIME_GLOBAL_CONFIG
  );
  const [sleepModeConfigState, setSleepModeConfigState] = useState<SleepModeGlobalConfig>(
    DEFAULT_SLEEP_MODE_GLOBAL_CONFIG
  );
  const [petSystemConfigState, setPetSystemConfigState] = useState<PetSystemConfig>(
    DEFAULT_PET_SYSTEM_CONFIG
  );
  const [openDoctorAlertsCount, setOpenDoctorAlertsCount] = useState(0);
  const [serverPendingItems, setServerPendingItems] = useState<AdminNotificationEntry[]>([]);
  const [serverPendingCounts, setServerPendingCounts] = useState<{
    bankDepositsPending: number;
    bankTransfersPending: number;
    bankCardRequestsPending: number;
    subscriptionPaymentsPending: number;
    aiReportsPending: number;
    aiAppealsPending: number;
  }>({
    bankDepositsPending: 0,
    bankTransfersPending: 0,
    bankCardRequestsPending: 0,
    subscriptionPaymentsPending: 0,
    aiReportsPending: 0,
    aiAppealsPending: 0,
  });
  const [pendingHubLoading, setPendingHubLoading] = useState(false);
  const [supportBannerToast, setSupportBannerToast] = useState<{
    msg: string;
    isError?: boolean;
  } | null>(null);

  // User Profile Inspector live activity & override state
  const [inspectedDevices, setInspectedDevices] = useState<UserDeviceRecord[]>([]);
  const [inspectedSessions, setInspectedSessions] = useState<SecuritySessionRecord[]>([]);
  const [inspectedEvents, setInspectedEvents] = useState<SecurityEventRecord[]>([]);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [overrideSavingKey, setOverrideSavingKey] = useState<string | null>(null);
  const [adminEmailGrants, setAdminEmailGrants] = useState<AdminEmailGrantRecord[]>([]);
  const [inspectGrantEmail, setInspectGrantEmail] = useState('');
  const [inspectGrantRole, setInspectGrantRole] =
    useState<Exclude<AdminRoleId, 'super_admin'>>('moderator');
  const [inspectGrantBusy, setInspectGrantBusy] = useState(false);
  const [inspectGrantMsg, setInspectGrantMsg] = useState('');

  const isSuperAdmin =
    (isPrimarySuperAdminEmail(effectiveAdminEmail) &&
      Boolean(auth.currentUser?.emailVerified)) ||
    Boolean(currentAdmin?.active && currentAdmin?.role === 'super_admin');

  const aiSupportConfigRef = useRef(aiSupportConfig);
  const systemConfigRef = useRef(systemConfig);
  const animationConfigRef = useRef(animationConfig || DEFAULT_APP_ANIMATION_CONFIG);
  const freeChatConfigRef = useRef(freeChatConfig);
  const experienceCenterConfigRef = useRef(experienceCenterConfig);

  useEffect(() => {
    aiSupportConfigRef.current = aiSupportConfig;
  }, [aiSupportConfig]);
  useEffect(() => {
    systemConfigRef.current = systemConfig;
  }, [systemConfig]);
  useEffect(() => {
    animationConfigRef.current = animationConfig || DEFAULT_APP_ANIMATION_CONFIG;
  }, [animationConfig]);
  useEffect(() => {
    freeChatConfigRef.current = freeChatConfig;
  }, [freeChatConfig]);
  useEffect(() => {
    experienceCenterConfigRef.current = experienceCenterConfig;
  }, [experienceCenterConfig]);

  useEffect(() => {
    if (!effectiveAdminUid) return;
    void getCurrentAdminRecord(effectiveAdminUid).then(setCurrentAdmin);
    void checkSuperAdminStatus().then(setSuperAdminStatus);
    if (isSuperAdmin) {
      void ensureSuperAdminVisibilityBootstrapped({
        uid: effectiveAdminUid,
        email: effectiveAdminEmail,
        displayName: auth.currentUser?.displayName || 'Super Admin',
      }).catch((err) => {
        showSupportToast(
          err instanceof Error ? err.message : 'Unable to sync Super Admin visibility defaults.',
          true
        );
      });
    }
    const unsubM = subscribeAdminMembers(setAdminMembers);
    const unsubG = isSuperAdmin ? subscribeAdminEmailGrants(setAdminEmailGrants) : () => {};
    const unsubI = isSuperAdmin ? subscribeAdminInvites(setAdminInvites) : () => {};
    const unsubL = subscribeAdminActivityLogs(setActivityLogs);
    const unsubA = subscribeAdminLoginAttempts(setLoginAttempts);
    const unsubCF = subscribeCustomFeatures(setCustomFeatures);
    const unsubOvr = subscribeAllUserFeatureOverrides(setAllUserOverrides);
    const unsubDuiCfg = subscribeDynamicUiConfig(setDynamicUiConfig);
    const unsubDuiItems = subscribeDynamicUiItems(setDynamicUiItems);
    const unsubPages = subscribeCustomPages(setCustomPages);
    const unsubNotifs = subscribeUserSmartNotifications(
      effectiveAdminUid,
      true,
      setSmartNotifications
    );
    const unsubFb = subscribeAllFeedbackForAdmin(setFeedbackList);
    const unsubAppInfo = appInfo ? () => {} : subscribeToAppInfo(setLiveAppInfo);
    const unsubAiSupp = subscribeAiSupportConfig(setAiSupportConfig);
    const unsubAdminVis = isSuperAdmin ? subscribeAdminVisibilityConfig(setAdminVisibilityConfig) : () => {};
    const unsubSuppReqs = subscribeAllSupportRequests(setSupportRequests);
    const unsubFreeChat = subscribeFreeChatConfig(setFreeChatConfig);
    const unsubUnlim = isSuperAdmin ? subscribeGlobalUnlimitedConfig(setGlobalUnlimitedConfig) : () => {};
    const unsubExpCfg = subscribeExperienceCenterConfig(setExperienceCenterConfig);
    const unsubExpSnd = subscribeExperienceSounds(setExperienceSounds);
    const unsubCustomBadges = subscribeCustomBadges(setCustomBadges);
    const unsubSeasonal = subscribeSeasonalConfig(setSeasonalConfig, true);
    const unsubExpansion = subscribeExpansionConfig(setExpansionConfigState);
    const unsubGamesHub = subscribeGamesHubConfig(setGamesHubConfigState);
    const unsubStreak = subscribeStreakConfig(setStreakConfigState);
    const unsubCatHub = subscribeAdminCategoryHubConfig(setCategoryHubConfig);
    const unsubScreenTime = subscribeScreenTimeGlobalConfig(setScreenTimeConfigState);
    const unsubSleepMode = subscribeSleepModeGlobalConfig(setSleepModeConfigState);
    const unsubPetSys = subscribePetSystemConfig(setPetSystemConfigState);
    if (isSuperAdmin) {
      void fetchAdminAi360Overview()
        .then((ov) => setAi360ConfigState(ov.config))
        .catch(() => {});
    }
    void fetchAdminBillingOverview()
      .then((ov) => setBillingConfigState(ov.config))
      .catch(() => {});
    let doctorCancelled = false;
    void fetchDoctorAlerts()
      .then((list) => {
        if (!doctorCancelled) {
          setOpenDoctorAlertsCount(list.filter((a) => a.status === 'open').length);
        }
      })
      .catch(() => {});
    return () => {
      doctorCancelled = true;
      unsubM();
      unsubG();
      unsubI();
      unsubL();
      unsubA();
      unsubCF();
      unsubOvr();
      unsubDuiCfg();
      unsubDuiItems();
      unsubPages();
      unsubNotifs();
      unsubFb();
      unsubAppInfo();
      unsubAiSupp();
      unsubAdminVis();
      unsubSuppReqs();
      unsubFreeChat();
      unsubUnlim();
      unsubExpCfg();
      unsubExpSnd();
      unsubCustomBadges();
      unsubSeasonal();
      unsubExpansion();
      unsubGamesHub();
      unsubStreak();
      unsubCatHub();
      unsubScreenTime();
      unsubSleepMode();
      unsubPetSys();
    };
  }, [effectiveAdminUid, effectiveAdminEmail, isSuperAdmin, Boolean(appInfo)]);

  useEffect(() => {
    if (!assignBadgeTargetUid) {
      setAssignUserBadgeIds([]);
      return;
    }
    return subscribeUserAssignedBadges(assignBadgeTargetUid, setAssignUserBadgeIds);
  }, [assignBadgeTargetUid]);

  const resolvedAppInfo = appInfo || liveAppInfo;

  useEffect(() => {
    const uid = inspectedUser?.id;
    if (!uid) {
      setInspectedDevices([]);
      setInspectedSessions([]);
      setInspectedEvents([]);
      return;
    }
    let cancelled = false;
    setInspectLoading(true);
    void Promise.all([
      getDocs(query(collection(db, 'user_devices'), where('uid', '==', uid), limit(10))).catch(
        () => null
      ),
      getDocs(query(collection(db, 'security_sessions'), where('uid', '==', uid), limit(10))).catch(
        () => null
      ),
      getDocs(query(collection(db, 'security_events'), where('uid', '==', uid), limit(10))).catch(
        () => null
      ),
    ])
      .then(([devSnap, sesSnap, evtSnap]) => {
        if (cancelled) return;
        setInspectedDevices(
          devSnap ? devSnap.docs.map((d) => d.data() as UserDeviceRecord) : []
        );
        setInspectedSessions(
          sesSnap
            ? sesSnap.docs
                .map((d) => d.data() as SecuritySessionRecord)
                .sort((a, b) => (b.lastActiveMs || 0) - (a.lastActiveMs || 0))
            : []
        );
        setInspectedEvents(
          evtSnap
            ? evtSnap.docs
                .map((d) => d.data() as SecurityEventRecord)
                .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
            : []
        );
      })
      .finally(() => {
        if (!cancelled) setInspectLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inspectedUser?.id]);

  const currentRole: AdminRoleId = isSuperAdmin
    ? 'super_admin'
    : currentAdmin?.role || 'moderator';
  const currentPerms = roleMatrix[currentRole] || DEFAULT_ADMIN_ROLES.moderator;
  const canManageAnimations = Boolean(
    currentPerms.manageAnimations ??
      currentPerms.manageSystemConfig ??
      (currentRole === 'super_admin' || currentRole === 'moderator')
  );
  const [summerNoticeAckTick, setSummerNoticeAckTick] = useState(0);
  const [togglingGlobalAnim, setTogglingGlobalAnim] = useState(false);

  const summerSeasonNotice = useMemo(
    () => getSummerSeasonNotificationState(seasonalConfig),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seasonalConfig, summerNoticeAckTick]
  );

  const handleToggleAllAppAnimations = useCallback(
    async (enabled: boolean) => {
      if (!canManageAnimations) {
        showSupportToast('You do not have permission to change animation controls.', true);
        return;
      }
      setTogglingGlobalAnim(true);
      try {
        const nextSeasonal: SeasonalAnimationConfig = {
          ...seasonalConfig,
          enabled,
        };
        setSeasonalConfig(nextSeasonal);
        await saveSeasonalConfigToFirestore(nextSeasonal);

        const baseAnim = animationConfigRef.current || DEFAULT_APP_ANIMATION_CONFIG;
        const nextAnim: AppAnimationConfig = {
          ...baseAnim,
          enabled,
          motionSystem: baseAnim.motionSystem
            ? { ...baseAnim.motionSystem, masterEnabled: enabled }
            : undefined,
          updatedAtMs: Date.now(),
        };
        animationConfigRef.current = nextAnim;
        if (onSaveAnimationConfig) {
          await onSaveAnimationConfig(nextAnim);
        } else {
          await saveBrandingAnimationsConfig(nextAnim);
        }
        await logAdminActivity({
          actorUid: effectiveAdminUid || 'admin',
          actorEmail: effectiveAdminEmail || 'admin',
          action: enabled ? 'animations_enabled_all' : 'animations_disabled_all',
          target: 'animation_system',
          details: enabled
            ? 'Admin turned ON seasonal, freeze, and UI animations.'
            : 'Admin turned OFF all seasonal, winter freeze, logo, and UI animations.',
        });
        showSupportToast(
          enabled
            ? 'All seasonal, winter freeze, and UI animations turned ON.'
            : 'All seasonal, winter freeze, and UI animations turned OFF.',
          false
        );
      } catch (err) {
        showSupportToast(
          err instanceof Error ? err.message : 'Unable to update global animation state.',
          true
        );
      } finally {
        setTogglingGlobalAnim(false);
      }
    },
    [
      canManageAnimations,
      effectiveAdminEmail,
      effectiveAdminUid,
      onSaveAnimationConfig,
      seasonalConfig,
    ]
  );

  const handleQuickSummerAction = useCallback(
    async (action: 'summer' | 'auto' | 'off' | 'dismiss') => {
      if (!canManageAnimations) {
        showSupportToast('You do not have animation management permission.', true);
        return;
      }
      writeLocalSummerAckYear(summerSeasonNotice.year);
      setSummerNoticeAckTick((t) => t + 1);
      const next: SeasonalAnimationConfig =
        action === 'summer'
          ? {
              ...seasonalConfig,
              enabled: true,
              mode: 'summer',
              summerNoticeAckYear: summerSeasonNotice.year,
            }
          : action === 'auto'
            ? {
                ...seasonalConfig,
                enabled: true,
                mode: 'auto',
                summerNoticeAckYear: summerSeasonNotice.year,
              }
            : action === 'off'
              ? {
                  ...seasonalConfig,
                  enabled: false,
                  summerNoticeAckYear: summerSeasonNotice.year,
                }
              : {
                  ...seasonalConfig,
                  summerNoticeAckYear: summerSeasonNotice.year,
                };
      setSeasonalConfig(next);
      await saveSeasonalConfigToFirestore(next);
      showSupportToast(
        action === 'summer'
          ? 'Switched to Summer seasonal animations!'
          : action === 'auto'
            ? 'Confirmed Auto Season mode.'
            : action === 'off'
              ? 'Turned off seasonal & winter freeze animations.'
              : 'Summer season alert dismissed.',
        false
      );
    },
    [canManageAnimations, seasonalConfig, summerSeasonNotice.year]
  );

  const auditLog = async (action: string, target: string, details: string) => {
    if (!effectiveAdminUid) return;
    await logAdminActivity({
      actorUid: effectiveAdminUid,
      actorEmail: effectiveAdminEmail || effectiveAdminUid,
      action,
      target,
      details,
    });
  };

  const requireRecentReauth = (
    label: string,
    run: () => Promise<void>,
    onCancel?: () => void
  ) => {
    const lastSignInMs = auth.currentUser?.metadata?.lastSignInTime
      ? Date.parse(auth.currentUser.metadata.lastSignInTime)
      : 0;
    const recentAuthAt = Math.max(
      lastReauthMs,
      Number.isFinite(lastSignInMs) ? lastSignInMs : 0
    );
    // Valid for 5 minutes once confirmed or freshly authenticated
    if (Date.now() - recentAuthAt < 5 * 60_000) {
      void run();
      return;
    }
    setReauthPassword('');
    setReauthError('');
    setReauthAction({ label, run, onCancel });
  };

  // TikTok URL-Only Video Manager State
  const [tikTokUrlInput, setTikTokUrlInput] = useState('');
  const [tikTokPreview, setTikTokPreview] = useState<ParsedTikTokInfo | null>(null);
  const [tikTokFetching, setTikTokFetching] = useState(false);
  const [tikTokPublishing, setTikTokPublishing] = useState(false);
  const [tikTokError, setTikTokError] = useState('');
  const [tikTokSuccess, setTikTokSuccess] = useState('');
  const [previewVideoId, setPreviewVideoId] = useState<string | null>(null);
  const [confirmDeleteVideoId, setConfirmDeleteVideoId] = useState<string | null>(null);
  const [editingVideo, setEditingVideo] = useState<{
    original: TikTokVideo;
    videoUrl: string;
    caption: string;
    creatorName: string;
    creatorHandle: string;
    hashtagsText: string;
    musicTitle: string;
    posterUrl: string;
    status: TikTokVideo['status'];
    saving: boolean;
    refetching: boolean;
    error: string;
  } | null>(null);

  const [newAnnTitle, setNewAnnTitle] = useState('');
  const [newAnnMsg, setNewAnnMsg] = useState('');
  const [newAnnType, setNewAnnType] = useState<Announcement['type']>('info');
  const [savedMaintToast, setSavedMaintToast] = useState(false);
  const [maintCustomMinutes, setMaintCustomMinutes] = useState('15');
  const [maintNewChangeText, setMaintNewChangeText] = useState('');
  const [maintNowTick, setMaintNowTick] = useState(() => Date.now());

  useEffect(() => {
    if (!systemConfig.maintenanceMode || !systemConfig.maintenanceTimerEnabled) return;
    setMaintNowTick(Date.now());
    const id = window.setInterval(() => setMaintNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [systemConfig.maintenanceMode, systemConfig.maintenanceTimerEnabled, systemConfig.maintenanceEndTimeMs]);

  // App Audio & Welcome Voice Controls State
  const [audioUrlDraft, setAudioUrlDraft] = useState(systemConfig.bgMusicUrl || '');
  const [audioAutoPlayDraft, setAudioAutoPlayDraft] = useState(Boolean(systemConfig.bgMusicAutoPlay));
  const [audioVolumeDraft, setAudioVolumeDraft] = useState(
    typeof systemConfig.bgMusicVolume === 'number' ? systemConfig.bgMusicVolume : 0.4
  );
  const [welcomeVoiceEnabledDraft, setWelcomeVoiceEnabledDraft] = useState(
    Boolean(systemConfig.welcomeVoiceEnabled)
  );
  const [welcomeVoiceModeDraft, setWelcomeVoiceModeDraft] = useState<WelcomeVoiceMode>(
    systemConfig.welcomeVoiceMode === 'url' ? 'url' : 'tts'
  );
  const [welcomeVoiceTextDraft, setWelcomeVoiceTextDraft] = useState(
    systemConfig.welcomeVoiceText || 'Welcome back to NEXUS CHAT PRO!'
  );
  const [welcomeVoiceUrlDraft, setWelcomeVoiceUrlDraft] = useState(
    systemConfig.welcomeVoiceUrl || ''
  );
  const [welcomeVoiceLangDraft, setWelcomeVoiceLangDraft] = useState(
    systemConfig.welcomeVoiceLang || 'en-US'
  );
  const [welcomeVoiceRateDraft, setWelcomeVoiceRateDraft] = useState(
    typeof systemConfig.welcomeVoiceRate === 'number' ? systemConfig.welcomeVoiceRate : 1
  );
  const [welcomeVoicePitchDraft, setWelcomeVoicePitchDraft] = useState(
    typeof systemConfig.welcomeVoicePitch === 'number' ? systemConfig.welcomeVoicePitch : 1
  );
  const [welcomeVoiceVolumeDraft, setWelcomeVoiceVolumeDraft] = useState(
    typeof systemConfig.welcomeVoiceVolume === 'number' ? systemConfig.welcomeVoiceVolume : 0.85
  );
  const [welcomeVoiceTesting, setWelcomeVoiceTesting] = useState(false);
  const [audioSaving, setAudioSaving] = useState(false);
  const [audioSavedToast, setAudioSavedToast] = useState('');

  useEffect(() => {
    setAudioUrlDraft(systemConfig.bgMusicUrl || '');
    setAudioAutoPlayDraft(Boolean(systemConfig.bgMusicAutoPlay));
    setAudioVolumeDraft(
      typeof systemConfig.bgMusicVolume === 'number' ? systemConfig.bgMusicVolume : 0.4
    );
    setWelcomeVoiceEnabledDraft(Boolean(systemConfig.welcomeVoiceEnabled));
    setWelcomeVoiceModeDraft(systemConfig.welcomeVoiceMode === 'url' ? 'url' : 'tts');
    setWelcomeVoiceTextDraft(
      systemConfig.welcomeVoiceText || 'Welcome back to NEXUS CHAT PRO!'
    );
    setWelcomeVoiceUrlDraft(systemConfig.welcomeVoiceUrl || '');
    setWelcomeVoiceLangDraft(systemConfig.welcomeVoiceLang || 'en-US');
    setWelcomeVoiceRateDraft(
      typeof systemConfig.welcomeVoiceRate === 'number' ? systemConfig.welcomeVoiceRate : 1
    );
    setWelcomeVoicePitchDraft(
      typeof systemConfig.welcomeVoicePitch === 'number' ? systemConfig.welcomeVoicePitch : 1
    );
    setWelcomeVoiceVolumeDraft(
      typeof systemConfig.welcomeVoiceVolume === 'number' ? systemConfig.welcomeVoiceVolume : 0.85
    );
  }, [
    systemConfig.bgMusicUrl,
    systemConfig.bgMusicAutoPlay,
    systemConfig.bgMusicVolume,
    systemConfig.welcomeVoiceEnabled,
    systemConfig.welcomeVoiceMode,
    systemConfig.welcomeVoiceText,
    systemConfig.welcomeVoiceUrl,
    systemConfig.welcomeVoiceLang,
    systemConfig.welcomeVoiceRate,
    systemConfig.welcomeVoicePitch,
    systemConfig.welcomeVoiceVolume,
  ]);

  const activeUsersCount = useMemo(
    () => users.filter((u) => u.status === 'Active').length,
    [users]
  );
  const pendingReportsCount = useMemo(
    () => reports.filter((r) => r.status === 'Pending').length,
    [reports]
  );
  const openFeedbackCount = useMemo(
    () => feedbackList.filter((f) => f.status === 'pending' || f.status === 'in_review').length,
    [feedbackList]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userStatusFilter !== 'All' && u.status !== userStatusFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.handle.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, userStatusFilter]);

  useEffect(() => {
    setUserPage(1);
  }, [userSearch, userStatusFilter]);

  useEffect(() => {
    setBadgePage(1);
  }, [badgeSearch, badgeFilter]);

  const pendingSupportCount = useMemo(
    () =>
      supportRequests.filter((r) => r.status === 'pending' || r.status === 'in_progress').length,
    [supportRequests]
  );

  const refreshPendingHub = useCallback(async (forceFresh = false) => {
    setPendingHubLoading(true);
    try {
      const res = await apiFetch(
        forceFresh ? '/api/admin/pending-hub?refresh=1' : '/api/admin/pending-hub',
        { withAuth: true, silent: true }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data?.ok && data.counts) {
        setServerPendingCounts({
          bankDepositsPending: Number(data.counts.bankDepositsPending || 0),
          bankTransfersPending: Number(data.counts.bankTransfersPending || 0),
          bankCardRequestsPending: Number(data.counts.bankCardRequestsPending || 0),
          subscriptionPaymentsPending: Number(data.counts.subscriptionPaymentsPending || 0),
          aiReportsPending: Number(data.counts.aiReportsPending || 0),
          aiAppealsPending: Number(data.counts.aiAppealsPending || 0),
        });
        setServerPendingItems(Array.isArray(data.items) ? data.items : []);
      }
    } catch {
      // Keep last known pending counts silently
    } finally {
      setPendingHubLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshPendingHub(false);
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshPendingHub(false);
      }
    }, 45_000);
    return () => window.clearInterval(id);
  }, [refreshPendingHub]);

  const pendingBySectionMap = useMemo<Partial<Record<AdminSectionId, number>>>(
    () => ({
      plan_payments: serverPendingCounts.subscriptionPaymentsPending,
      nexus_bank_admin:
        serverPendingCounts.bankDepositsPending +
        serverPendingCounts.bankTransfersPending +
        serverPendingCounts.bankCardRequestsPending,
      ai360_safety: serverPendingCounts.aiReportsPending + serverPendingCounts.aiAppealsPending,
      reports: pendingReportsCount,
      support_inbox: pendingSupportCount,
      feedback_center: openFeedbackCount,
      nexus_ai_doctor: openDoctorAlertsCount,
    }),
    [
      serverPendingCounts,
      pendingReportsCount,
      pendingSupportCount,
      openFeedbackCount,
      openDoctorAlertsCount,
    ]
  );

  const allAdminNotifications = useMemo<AdminNotificationEntry[]>(() => {
    const liveEntries: AdminNotificationEntry[] = [...serverPendingItems];
    for (const r of reports) {
      if (r.status !== 'Pending') continue;
      liveEntries.push({
        id: `rep_${r.id}`,
        title: `${r.targetType} Report`,
        subtitle: String(r.reason || r.targetName || 'Review flagged item'),
        userLabel: String(r.reporterHandle || r.targetName || 'Reporter'),
        priority: r.severity === 'High' ? 'urgent' : r.severity === 'Medium' ? 'high' : 'normal',
        status: 'pending',
        createdAtMs: Number((r as unknown as { createdAtMs?: number }).createdAtMs || Date.now()),
        targetSection: 'reports',
        categoryId: 'user_management',
        source: 'report',
      });
    }
    for (const sr of supportRequests) {
      if (sr.status !== 'pending' && sr.status !== 'in_progress') continue;
      liveEntries.push({
        id: `sup_${sr.id}`,
        title: sr.status === 'pending' ? 'New Support Ticket' : 'Active Support Ticket',
        subtitle: String(sr.subject || sr.summary || sr.lastMessageText || 'User needs assistance').slice(0, 96),
        userLabel: String(sr.userName || sr.userEmail || 'User'),
        priority:
          sr.priority === 'urgent'
            ? 'urgent'
            : sr.priority === 'high' || sr.status === 'pending'
              ? 'high'
              : 'normal',
        status: sr.status,
        createdAtMs: Number(sr.createdAtMs || Date.now()),
        targetSection: 'support_inbox',
        categoryId: 'support_content',
        source: 'support',
      });
    }
    for (const fb of feedbackList) {
      if (fb.status !== 'pending' && fb.status !== 'in_review') continue;
      liveEntries.push({
        id: `fb_${fb.id}`,
        title: 'User Feedback / Bug Report',
        subtitle: String(fb.message || fb.type || 'Feedback submission').slice(0, 96),
        userLabel: String(fb.userName || fb.userEmail || 'User'),
        priority: 'normal',
        status: fb.status,
        createdAtMs: Number(fb.createdAtMs || Date.now()),
        targetSection: 'feedback_center',
        categoryId: 'support_content',
        source: 'feedback',
      });
    }
    if (openDoctorAlertsCount > 0) {
      liveEntries.push({
        id: 'doc_alerts_summary',
        title: `${openDoctorAlertsCount} Open AI Doctor Alert${openDoctorAlertsCount === 1 ? '' : 's'}`,
        subtitle: 'Inspect diagnostics and automated health alerts.',
        userLabel: 'System Health',
        priority: 'urgent',
        status: 'open',
        createdAtMs: Date.now(),
        targetSection: 'nexus_ai_doctor',
        categoryId: 'system_deployment',
        source: 'doctor',
      });
    }
    const rank = { urgent: 0, high: 1, normal: 2 };
    return liveEntries
      .sort((a, b) => rank[a.priority] - rank[b.priority] || b.createdAtMs - a.createdAtMs)
      .slice(0, 80);
  }, [serverPendingItems, reports, supportRequests, feedbackList, openDoctorAlertsCount]);

  const totalAdminPendingCount = useMemo(
    () =>
      pendingReportsCount +
      pendingSupportCount +
      openFeedbackCount +
      openDoctorAlertsCount +
      serverPendingCounts.bankDepositsPending +
      serverPendingCounts.bankTransfersPending +
      serverPendingCounts.bankCardRequestsPending +
      serverPendingCounts.subscriptionPaymentsPending +
      serverPendingCounts.aiReportsPending +
      serverPendingCounts.aiAppealsPending,
    [
      pendingReportsCount,
      pendingSupportCount,
      openFeedbackCount,
      openDoctorAlertsCount,
      serverPendingCounts,
    ]
  );

  const supportToastTimerRef = useRef<number | null>(null);
  const showSupportToast = useCallback((msg: string, isError?: boolean) => {
    if (supportToastTimerRef.current !== null) {
      window.clearTimeout(supportToastTimerRef.current);
    }
    setSupportBannerToast({ msg, isError });
    if (!isError && msg) {
      triggerDrawWinToast(msg);
    }
    supportToastTimerRef.current = window.setTimeout(() => {
      supportToastTimerRef.current = null;
      setSupportBannerToast(null);
    }, 4500);
  }, []);

  const ADMIN_CATEGORY_META: Record<
    string,
    {
      icon: React.ComponentType<{ className?: string }>;
      tone: string;
      subtitle: string;
    }
  > = {
    'Overview & Monitoring': {
      icon: LayoutDashboard,
      tone: 'text-[#25D366] bg-[#25D366]/12',
      subtitle: 'Live stats, analytics, AI Doctor diagnostics & audit trail',
    },
    'Users, Badges & Billing': {
      icon: Users,
      tone: 'text-sky-400 bg-sky-500/12',
      subtitle: 'Accounts, verified badges, bKash/Nagad plans & NEXUS Bank',
    },
    'Chats & Communities': {
      icon: MessagesSquare,
      tone: 'text-teal-400 bg-teal-500/12',
      subtitle: '1-on-1 chats, groups, communities, 72h & free chat',
    },
    'AI & Automation': {
      icon: Cpu,
      tone: 'text-violet-400 bg-violet-500/12',
      subtitle: 'AI 360 hub, harassment shield, Admin AI, Meta friend & APIs',
    },
    'Themes, Audio & Motion': {
      icon: Palette,
      tone: 'text-amber-400 bg-amber-500/12',
      subtitle: 'Themes, audio & voice, background, chat list & seasonal FX',
    },
    'Branding & Interface': {
      icon: Building2,
      tone: 'text-indigo-400 bg-indigo-500/12',
      subtitle: 'App branding, splash screen, dynamic pages, email & info',
    },
    'Features & Entertainment': {
      icon: Boxes,
      tone: 'text-purple-400 bg-purple-500/12',
      subtitle: 'Feature toggles, Games Hub, Next-Gen, Expansion, Discover & calls',
    },
    'Notifications & Notices': {
      icon: BellRing,
      tone: 'text-[#25D366] bg-[#25D366]/12',
      subtitle: 'Push broadcasts, announcements & welcome popup',
    },
    'Security, Privacy & Legal': {
      icon: ShieldCheck,
      tone: 'text-emerald-400 bg-emerald-500/12',
      subtitle: 'Firewall, authentication, privacy policies & compliance center',
    },
    'Reports & QR Moderation': {
      icon: Flag,
      tone: 'text-rose-400 bg-rose-500/12',
      subtitle: 'User reports, moderation actions & QR connect management',
    },
    'Cloud, Storage & Ops': {
      icon: Database,
      tone: 'text-orange-400 bg-orange-500/12',
      subtitle: 'Firebase health, media storage, updates, maintenance & backups',
    },
    'Support & Permissions': {
      icon: Headphones,
      tone: 'text-teal-300 bg-teal-500/12',
      subtitle: 'AI support desk, knowledge base, feedback & admin roles',
    },
  };

  const navItems: Array<{
    id: AdminSectionId;
    label: string;
    subtitle: string;
    category: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    // Overview & Monitoring
    { id: 'overview', label: 'Dashboard Overview', subtitle: 'Live telemetry, master controls & quick launch', category: 'Overview & Monitoring', icon: LayoutDashboard },
    { id: 'analytics', label: 'Analytics Dashboard', subtitle: 'Engagement, growth & user activity charts', category: 'Overview & Monitoring', icon: BarChart3 },
    { id: 'nexus_ai_doctor', label: 'NEXUS AI Doctor', subtitle: 'Automated app health & repair alerts', category: 'Overview & Monitoring', icon: Stethoscope, badge: openDoctorAlertsCount },
    { id: 'activity_logs', label: 'Activity Logs', subtitle: 'Full admin action & security audit trail', category: 'Overview & Monitoring', icon: Activity },

    // Users, Badges & Billing
    { id: 'users', label: 'User Management', subtitle: 'Search, inspect, role & account status', category: 'Users, Badges & Billing', icon: Users },
    { id: 'verification_badges', label: 'Verification & Badges', subtitle: 'Blue Verified & custom profile badges', category: 'Users, Badges & Billing', icon: BadgeCheck },
    { id: 'plan_payments', label: 'Plans & Payments (bKash/Nagad)', subtitle: 'Manual review, auto-checkout & tiers', category: 'Users, Badges & Billing', icon: CreditCard, badge: serverPendingCounts.subscriptionPaymentsPending },
    { id: 'nexus_bank_admin', label: 'NEXUS BANK Management', subtitle: 'Virtual cards, NXC/XP balances & ledger', category: 'Users, Badges & Billing', icon: Landmark, badge: serverPendingCounts.bankDepositsPending + serverPendingCounts.bankTransfersPending + serverPendingCounts.bankCardRequestsPending },

    // Chats & Communities
    { id: 'chats', label: 'Chat Management', subtitle: 'Private thread controls & limits', category: 'Chats & Communities', icon: MessageSquare },
    { id: 'groups', label: 'Group Management', subtitle: 'Group creation & messaging rules', category: 'Chats & Communities', icon: MessagesSquare },
    { id: 'communities', label: 'Community Management', subtitle: 'Public hubs, channels & moderation', category: 'Chats & Communities', icon: Globe },
    ...(isSuperAdmin
      ? [
          {
            id: 'unlimited_chat' as AdminSectionId,
            label: '72h Unlimited Chat',
            subtitle: 'Temporary global & peer messaging pass',
            category: 'Chats & Communities',
            icon: Clock,
          },
        ]
      : []),
    { id: 'free_chat_admin', label: 'NEXUS Free Chat', subtitle: 'Offline & proximity chat controls', category: 'Chats & Communities', icon: Wifi },

    // AI & Automation
    { id: 'nexus_ai_admin', label: 'NEXUS AI ADMIN', subtitle: 'Chat-based smart control, live preview & diagnostics', category: 'AI & Automation', icon: BotMessageSquare },
    { id: 'ai360_control', label: 'AI 360 Control Center', subtitle: 'Smart AI assistant modes & capabilities', category: 'AI & Automation', icon: Cpu },
    { id: 'ai360_safety', label: 'AI Safety & Moderation', subtitle: 'Harassment shield & auto-suspension rules', category: 'AI & Automation', icon: ShieldAlert, badge: serverPendingCounts.aiReportsPending + serverPendingCounts.aiAppealsPending },
    { id: 'admin_ai_auto_reply', label: 'Official Admin AI & Guide', subtitle: 'Official admin auto-reply & onboarding bot', category: 'AI & Automation', icon: BotMessageSquare },
    { id: 'meta_ai_admin', label: 'Meta AI Friend', subtitle: 'AI companion personality & prompts', category: 'AI & Automation', icon: BrainCircuit },
    { id: 'ai_friendship', label: 'AI Friendship & Mood', subtitle: 'Inactivity re-engagement, templates & telemetry', category: 'AI & Automation', icon: HeartHandshake },
    { id: 'ai_api', label: 'AI API Management', subtitle: 'Model keys, quotas & AI provider routing', category: 'AI & Automation', icon: Terminal },
    { id: 'api_management', label: 'API Management', subtitle: 'Backend endpoints, webhooks & integrations', category: 'AI & Automation', icon: Link2 },

    // Themes, Audio & Motion
    { id: 'customization', label: 'App Customization & Themes', subtitle: 'Dark/light defaults & palette controls', category: 'Themes, Audio & Motion', icon: Palette },
    { id: 'chat_themes_admin', label: 'Chat Themes & Personalization', subtitle: '15-box control center, VIP themes & wallpapers', category: 'Themes, Audio & Motion', icon: Palette },
    { id: 'experience_center', label: 'Experience Center & Sound', subtitle: 'Interactive sound packs & UI polish', category: 'Themes, Audio & Motion', icon: AudioLines },
    { id: 'audio_controls', label: 'App Audio Controls', subtitle: 'Background music & launch welcome voice', category: 'Themes, Audio & Motion', icon: Music },
    { id: 'background_animations', label: 'Loading & UI Animations', subtitle: 'Global transitions & motion presets', category: 'Themes, Audio & Motion', icon: Layers },
    { id: 'chat_list_animations', label: 'Chat List Animations', subtitle: 'Row entry, badges & typing dot motion', category: 'Themes, Audio & Motion', icon: Film },
    { id: 'seasonal_animation', label: 'Seasonal Live Animations', subtitle: 'Winter freeze, summer & festival effects', category: 'Themes, Audio & Motion', icon: Snowflake, badge: summerSeasonNotice.shouldNotify ? 1 : undefined },
    { id: 'motion_studio', label: 'AI Motion Studio Pro', subtitle: 'Prompt generator, live preview, publish & rollback', category: 'Themes, Audio & Motion', icon: Sparkles },

    // Branding & Interface
    { id: 'branding_identity', label: 'App Branding Management', subtitle: 'App name, logo, colors & identity', category: 'Branding & Interface', icon: Building2 },
    { id: 'splash_controls', label: 'App Splash Screen Controls', subtitle: 'Startup animation, duration & taglines', category: 'Branding & Interface', icon: Wand2 },
    { id: 'dynamic_ui', label: 'Dynamic UI & Pages', subtitle: 'Custom shortcuts, banners & pages', category: 'Branding & Interface', icon: Layout },
    { id: 'email_branding', label: 'Email Branding Settings', subtitle: 'Verification & alert email templates', category: 'Branding & Interface', icon: Mail },
    { id: 'app_info', label: 'App Info', subtitle: 'Version metadata, build notes & links', category: 'Branding & Interface', icon: Info },

    // Features & Entertainment
    { id: 'features', label: 'Feature Management (65)', subtitle: 'Enable, restrict or customize app features', category: 'Features & Entertainment', icon: Sliders },
    { id: 'streak_admin', label: 'Chat Streak System 🔥', subtitle: 'Daily mutual rules, rewards & leaderboard', category: 'Features & Entertainment', icon: Flame },
    { id: 'pet_admin', label: 'Pet Management & Control Center', subtitle: 'Live animated chat pet, packs, bounds & assets', category: 'Features & Entertainment', icon: PawPrint },
    { id: 'music_admin', label: 'NEXUS Music Pro', subtitle: 'Songs, uploads, artist approvals, copyright & analytics', category: 'Features & Entertainment', icon: Music },
    { id: 'screen_time_admin', label: 'Screen Time & Daily Limits', subtitle: 'Daily usage goals, break reminders & usage charts', category: 'Security, Privacy & Legal', icon: Timer },
    { id: 'sleep_mode_admin', label: 'Sleep Mode Control Center', subtitle: 'Bedtime/wake-up schedules, messages & stats', category: 'Security, Privacy & Legal', icon: Moon },
    { id: 'games_admin', label: 'Games Hub & Tournaments (22)', subtitle: 'Manage games, rewards & brackets', category: 'Features & Entertainment', icon: Gamepad2 },
    { id: 'leaderboard_control', label: 'GAME LEADERBOARD CONTROL', subtitle: 'Seasons, XP rewards, disputes & anti-cheat', category: 'Features & Entertainment', icon: Crown },
    { id: 'nextgen_admin', label: 'Next-Gen Experience (10)', subtitle: 'Private vault & experimental tools', category: 'Features & Entertainment', icon: Zap },
    { id: 'expansion_admin', label: 'Expansion Studio (25)', subtitle: '3D avatars, kudos, achievements & hubs', category: 'Features & Entertainment', icon: Boxes },
    { id: 'discover_admin', label: 'Nexus Discover', subtitle: 'Social feed, posts & visibility controls', category: 'Features & Entertainment', icon: Compass },
    { id: 'stories', label: 'Status / Story Management', subtitle: '24h stories, privacy & media moderation', category: 'Features & Entertainment', icon: CircleDot },
    { id: 'videos', label: 'TikTok Video Management', subtitle: 'Short-video feed & embed publishing', category: 'Features & Entertainment', icon: Clapperboard },
    { id: 'voice_calls', label: 'Voice Calls', subtitle: 'Voice call availability & permissions', category: 'Features & Entertainment', icon: Phone },
    { id: 'video_calls', label: 'Video Calls', subtitle: 'HD video calling controls & quality', category: 'Features & Entertainment', icon: Video },

    // Notifications & Notices
    { id: 'notifications_admin', label: 'Notifications & Broadcasts', subtitle: 'Send real-time FCM push & announcements', category: 'Notifications & Notices', icon: Bell },
    { id: 'welcome_notice', label: 'Welcome Notice Popup', subtitle: 'First-visit greeting modal & voice cue', category: 'Notifications & Notices', icon: Megaphone },

    // Security, Privacy & Legal
    { id: 'security_center', label: 'Security Center', subtitle: 'Firewall, threat alerts & passkey policy', category: 'Security, Privacy & Legal', icon: ShieldCheck },
    { id: 'auth_settings', label: 'Authentication Settings', subtitle: 'Idle timeout, reauth & login policies', category: 'Security, Privacy & Legal', icon: KeyRound },
    { id: 'privacy_admin', label: 'Privacy Controls', subtitle: 'Global privacy defaults & visibility', category: 'Security, Privacy & Legal', icon: Lock },
    { id: 'legal_security_center', label: 'Legal & Security Center', subtitle: 'Terms, privacy policy & compliance docs', category: 'Security, Privacy & Legal', icon: Scale },

    // Reports & QR Moderation
    { id: 'reports', label: 'Reports & Moderation', subtitle: 'Review flagged posts, reels & users', category: 'Reports & QR Moderation', icon: Flag, badge: pendingReportsCount },
    { id: 'qr_admin', label: 'QR Connect & Codes', subtitle: 'QR invite limits & scanner controls', category: 'Reports & QR Moderation', icon: QrCode },

    // NEXUS NAME DROP PRO
    { id: 'namedrop_admin', label: 'NEXUS NameDrop Pro', subtitle: 'NFC/BLE/QR sharing, consent, TTL & abuse logs', category: 'NEXUS NAME DROP PRO', icon: Radio },

    // NEXUS MARKETPLACE PRO
    { id: 'marketplace_admin', label: 'NEXUS Marketplace Pro', subtitle: 'Multi-vendor stores, products, bKash/Nagad/COD & commissions', category: 'NEXUS MARKETPLACE PRO', icon: ShoppingBag },

    // Cloud, Storage & Ops
    { id: 'quota_guard_control', label: 'NEXUS App Control Center', subtitle: 'Independent Quota Guard, Alerts & 7-Check Restore', category: 'Cloud, Storage & Ops', icon: ShieldCheck },
    { id: 'firebase_status', label: 'Firebase Services Status', subtitle: 'Firestore, Auth & Storage health checks', category: 'Cloud, Storage & Ops', icon: Database },
    { id: 'firebase_control_center', label: 'NEXUS Firebase Control Center', subtitle: 'Multi-project connections & workload routing', category: 'Cloud, Storage & Ops', icon: Server },
    { id: 'dual_backend', label: 'Dual Backend & Failover', subtitle: 'Automatic failover, backup endpoint & sync queue', category: 'Cloud, Storage & Ops', icon: Zap },
    { id: 'multi_backend', label: 'NEXUS Multi-Backend Manager', subtitle: 'Firebase, Supabase, Cloudflare, Cloudinary, Redis & OneSignal', category: 'Cloud, Storage & Ops', icon: Server },
    { id: 'storage_admin', label: 'NEXUS Smart Storage Control Center', subtitle: 'Dual Cloud Storage (Firebase + Cloudflare R2 failover)', category: 'Cloud, Storage & Ops', icon: HardDrive },
    { id: 'app_updates', label: 'App Update Manager', subtitle: 'APK & PWA releases & force-update prompts', category: 'Cloud, Storage & Ops', icon: Rocket },
    { id: 'maintenance', label: 'Maintenance Mode', subtitle: 'Global banner & downtime schedule', category: 'Cloud, Storage & Ops', icon: Wrench },
    { id: 'backups', label: 'Backup & Export', subtitle: 'Export config snapshots & app backups', category: 'Cloud, Storage & Ops', icon: Download },

    // Support & Permissions
    { id: 'support_inbox', label: 'AI Support & Copilot', subtitle: 'User tickets & support desk replies', category: 'Support & Permissions', icon: Headphones, badge: pendingSupportCount },
    { id: 'knowledge_base', label: 'App Knowledge Base', subtitle: 'FAQ articles & AI support training docs', category: 'Support & Permissions', icon: BookOpen },
    { id: 'feedback_center', label: 'Feedback Center', subtitle: 'User bug reports & feature suggestions', category: 'Support & Permissions', icon: MessageSquarePlus, badge: openFeedbackCount },
    { id: 'admin_hierarchy', label: '3-Level Admin Authority', subtitle: 'Main Super Admin, Vice Admin & RBAC', category: 'Support & Permissions', icon: Crown },
    ...(isSuperAdmin
      ? [
          { id: 'admin_management' as AdminSectionId, label: 'Manage Admin', subtitle: 'Grant, invite or revoke admin accounts', category: 'Support & Permissions', icon: UserCog },
          { id: 'roles_permissions' as AdminSectionId, label: 'Roles & Permissions', subtitle: 'Configure RBAC permission matrix', category: 'Support & Permissions', icon: Shield },
          { id: 'admin_visibility' as AdminSectionId, label: 'Admin Visibility Manager', subtitle: 'Control Super Admin profile stealth mode', category: 'Support & Permissions', icon: Eye },
          { id: 'app_transfer' as AdminSectionId, label: 'App Ownership Transfer', subtitle: 'Transfer app & let new owner connect Firebase', category: 'Support & Permissions', icon: ArrowRightLeft },
        ]
      : []),
  ];

  const ADMIN_SUPER_GROUPS: ReadonlyArray<{
    id: 'ops' | 'users' | 'chats' | 'design_ai' | 'system';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    categories: ReadonlyArray<string>;
  }> = [
    {
      id: 'ops',
      label: 'Overview & Ops',
      icon: LayoutGrid,
      categories: ['Overview & Monitoring', 'Reports & QR Moderation', 'Cloud, Storage & Ops'],
    },
    {
      id: 'users',
      label: 'Users & Billing',
      icon: Users,
      categories: ['Users, Badges & Billing', 'Support & Permissions'],
    },
    {
      id: 'chats',
      label: 'Chats & Features',
      icon: MessagesSquare,
      categories: ['Chats & Communities', 'Notifications & Notices', 'Features & Entertainment', 'NEXUS NAME DROP PRO', 'NEXUS MARKETPLACE PRO'],
    },
    {
      id: 'design_ai',
      label: 'Theme & AI',
      icon: Palette,
      categories: ['Themes, Audio & Motion', 'Branding & Interface', 'AI & Automation'],
    },
    {
      id: 'system',
      label: 'Security & Legal',
      icon: ShieldCheck,
      categories: ['Security, Privacy & Legal'],
    },
  ];

  useEffect(() => {
    const activeItem = navItems.find((n) => n.id === section);
    if (!activeItem) return;
    const matchGroup = ADMIN_SUPER_GROUPS.find((g) => g.categories.includes(activeItem.category));
    if (matchGroup) {
      setMobileSuperGroup(matchGroup.id);
    }
    setCollapsedAdminCats((prev) =>
      prev[activeItem.category] ? { ...prev, [activeItem.category]: false } : prev
    );
  }, [section]);

  const discoveryScan = useMemo(
    () =>
      scanEntireApplicationForAdmin({
        isSuperAdmin,
        adminSections: navItems.map((n) => ({
          id: n.id,
          label: n.label,
          subtitle: n.subtitle,
          category: n.category,
          badge: n.badge,
        })),
        featureFlags,
        customFeatures,
        expansionConfig: expansionConfigState,
        systemConfig,
        branding,
        animationConfig,
        discoverModuleConfig,
        welcomeNotice,
        freeChatConfig,
        experienceCenterConfig,
        dynamicUiConfig,
        dynamicUiItems,
        customPages,
        streakConfig: streakConfigState,
        gamesHubConfig: gamesHubConfigState,
        ai360Config: ai360ConfigState,
        billingPaymentEnabled: billingConfigState?.paymentSystemEnabled,
        seasonalEnabled: seasonalConfig.enabled,
        screenTimeConfig: screenTimeConfigState,
        sleepModeConfig: sleepModeConfigState,
        petSystemConfig: petSystemConfigState,
        petXpConfig: petSystemConfigState.xpConfig,
        hubConfig: categoryHubConfig,
      }),
    [
      isSuperAdmin,
      pendingReportsCount,
      pendingSupportCount,
      openFeedbackCount,
      openDoctorAlertsCount,
      serverPendingCounts,
      summerSeasonNotice.shouldNotify,
      featureFlags,
      customFeatures,
      expansionConfigState,
      systemConfig,
      branding,
      animationConfig,
      discoverModuleConfig,
      welcomeNotice,
      freeChatConfig,
      experienceCenterConfig,
      dynamicUiConfig,
      dynamicUiItems,
      customPages,
      streakConfigState,
      gamesHubConfigState,
      ai360ConfigState,
      billingConfigState?.paymentSystemEnabled,
      seasonalConfig.enabled,
      screenTimeConfigState,
      sleepModeConfigState,
      petSystemConfigState,
      categoryHubConfig,
    ]
  );

  const mergedBoxCategories = useMemo(
    () => buildMergedAdminCategories(navItems, discoveryScan.options, categoryHubConfig),
    [navItems, discoveryScan.options, categoryHubConfig]
  );

  const activeBoxCategoryId =
    section !== 'overview'
      ? selectedBoxCategoryId || getCategoryIdForSection(section)
      : selectedBoxCategoryId;

  const activeBoxCategory = activeBoxCategoryId
    ? mergedBoxCategories.find((c) => c.id === activeBoxCategoryId) || null
    : null;

  const sidebarCatNorm = sidebarCatQuery.trim().toLowerCase();
  const filteredSidebarCategories = useMemo(() => {
    if (!sidebarCatNorm) return mergedBoxCategories;
    const tokens = expandSmartSearchTokens(sidebarCatQuery);
    return mergedBoxCategories.filter((c) => {
      const catDef = getCategoryDefById(c.id);
      const hay = [
        c.title,
        c.shortTitle,
        c.description,
        catDef?.titleBn || '',
        catDef?.shortTitleBn || '',
        catDef?.descriptionBn || '',
        ...(catDef?.highlightsEn || []),
        ...(catDef?.highlightsBn || []),
        ...(catDef?.keywords || []),
        ...c.panels.map((p) => `${p.label} ${p.subtitle} ${p.id}`),
        ...c.settings.map((s) => `${s.label} ${s.subcategory || ''}`),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(sidebarCatNorm) || tokens.some((tok) => hay.includes(tok));
    });
  }, [mergedBoxCategories, sidebarCatNorm, sidebarCatQuery]);

  const handleOpenCategoryFromRail = useCallback(
    (catId: string | null) => {
      setSelectedBoxCategoryId(catId);
      if (section !== 'overview') {
        setSection('overview');
      }
    },
    [section, setSection]
  );

  const handleBackFromHeader = useCallback(() => {
    if (section !== 'overview') {
      const targetCat = selectedBoxCategoryId || getCategoryIdForSection(section);
      setSelectedBoxCategoryId(targetCat || null);
      setSection('overview');
      return;
    }
    if (selectedBoxCategoryId) {
      setSelectedBoxCategoryId(null);
      return;
    }
    nav.goBack();
  }, [nav, section, selectedBoxCategoryId, setSection]);

  const handleSaveCategoryHub = useCallback(
    async (nextHub: AdminCategoryHubConfig) => {
      const saved = await saveAdminCategoryHubConfig(nextHub);
      setCategoryHubConfig(saved);
      await logAdminActivity({
        actorUid: effectiveAdminUid || 'admin',
        actorEmail: effectiveAdminEmail || 'admin',
        action: 'update_admin_category_hub',
        target: 'app_config/admin_category_hub',
        details: `Categories=${saved.customCategories.length} custom, Overrides=${Object.keys(saved.categoryOverrides).length}, Mapped=${Object.keys(saved.optionCategoryMap).length}`,
      });
    },
    [effectiveAdminEmail, effectiveAdminUid]
  );

  const handleToggleDiscoveredOption = useCallback(
    async (option: DiscoveredOptionItem, nextEnabled: boolean) => {
      const payload = option.metaPayload || {};

      // 1. Built-in 65 Feature Flags
      if (payload.featureCategory && payload.featureKey) {
        const catKey = payload.featureCategory as FeatureCategoryKey;
        const fKey = String(payload.featureKey);
        const catMap = (featureFlags[catKey] || {}) as Record<string, any>;
        const existingEntry = catMap[fKey] || { state: 'enabled', permission: 'all', visibility: 'visible' };
        const nextFlags: FeatureFlagsConfig = {
          ...featureFlags,
          [catKey]: {
            ...catMap,
            [fKey]: {
              ...existingEntry,
              state: nextEnabled ? 'enabled' : 'disabled',
            },
          },
          updatedAtMs: Date.now(),
        };
        await saveFeatureFlagsToFirestore(nextFlags);
        await logAdminActivity({
          actorUid: effectiveAdminUid || 'admin',
          actorEmail: effectiveAdminEmail || 'admin',
          action: 'toggle_feature_flag',
          target: `${catKey}.${fKey}`,
          details: `Set ${option.label} -> ${nextEnabled ? 'enabled' : 'disabled'}`,
        });
        return;
      }

      // 2. Custom Features
      if (payload.customFeatureId) {
        const cf = customFeatures.find((c) => c.id === payload.customFeatureId);
        if (!cf) throw new Error('Custom feature no longer exists.');
        await saveCustomFeature({
          ...cf,
          state: nextEnabled ? 'enabled' : 'disabled',
        });
        return;
      }

      // 3. Expansion Studio Master, 25 Features & Mini-Games
      if (payload.expansionMaster) {
        const nextExp: ExpansionConfig = { ...expansionConfigState, masterEnabled: nextEnabled };
        setExpansionConfigState(nextExp);
        await saveExpansionConfig(nextExp, effectiveAdminUid);
        return;
      }
      if (payload.expansionKey) {
        const k = payload.expansionKey as keyof ExpansionConfig['enabledFeatures'];
        const nextExp: ExpansionConfig = {
          ...expansionConfigState,
          enabledFeatures: {
            ...expansionConfigState.enabledFeatures,
            [k]: nextEnabled,
          },
        };
        setExpansionConfigState(nextExp);
        await saveExpansionConfig(nextExp, effectiveAdminUid);
        return;
      }
      if (payload.expansionMiniGameKey) {
        const k = payload.expansionMiniGameKey as keyof ExpansionConfig['enabledMiniGames'];
        const nextExp: ExpansionConfig = {
          ...expansionConfigState,
          enabledMiniGames: {
            ...expansionConfigState.enabledMiniGames,
            [k]: nextEnabled,
          },
        };
        setExpansionConfigState(nextExp);
        await saveExpansionConfig(nextExp, effectiveAdminUid);
        return;
      }

      // 4. System Config Booleans
      if (payload.systemKey) {
        const sKey = payload.systemKey as keyof SystemConfig;
        const nextSys: SystemConfig = { ...systemConfig, [sKey]: nextEnabled };
        onUpdateSystemConfig(nextSys, !onSaveSystemConfig);
        if (onSaveSystemConfig) {
          await onSaveSystemConfig(nextSys);
        }
        return;
      }

      // 5. Branding Primary Modules
      if (payload.brandingModuleKey) {
        const mKey = payload.brandingModuleKey as keyof AppBrandingConfig['enabledModules'];
        const nextBranding: AppBrandingConfig = {
          ...branding,
          enabledModules: {
            ...branding.enabledModules,
            [mKey]: nextEnabled,
          },
        };
        await saveAppBrandingToFirestore(nextBranding);
        return;
      }

      // 6. Games Hub Master & 22 Catalog Games
      if (payload.gamesHubMaster) {
        const nextGames: GamesHubConfig = { ...gamesHubConfigState, hubEnabled: nextEnabled };
        setGamesHubConfigState(nextGames);
        await saveGamesHubConfig(nextGames, effectiveAdminUid);
        return;
      }
      if (payload.gameId) {
        const gId = String(payload.gameId);
        const currentGame = gamesHubConfigState.games?.[gId] || {
          id: gId,
          enabled: true,
          hidden: false,
          maintenance: false,
          featured: false,
          displayOrder: 0,
        };
        const nextGames: GamesHubConfig = {
          ...gamesHubConfigState,
          games: {
            ...gamesHubConfigState.games,
            [gId]: { ...currentGame, enabled: nextEnabled },
          },
        };
        setGamesHubConfigState(nextGames);
        await saveGamesHubConfig(nextGames, effectiveAdminUid);
        return;
      }

      // 7. Chat Streak Engine
      if (payload.streakField === 'enabled' || payload.streakField === 'leaderboardEnabled') {
        const saved = await saveStreakAdminConfig({ [payload.streakField]: nextEnabled });
        setStreakConfigState(saved);
        return;
      }

      // 8. Dynamic UI Home Toggles
      if (payload.dynamicUiKey) {
        const dKey = payload.dynamicUiKey as keyof DynamicUiConfig;
        const nextDyn: DynamicUiConfig = { ...dynamicUiConfig, [dKey]: nextEnabled };
        setDynamicUiConfig(nextDyn);
        await saveDynamicUiConfig(nextDyn);
        return;
      }

      // 9. Free Chat Toggles
      if (payload.freeChatKey === 'freeChatEnabled' || payload.freeChatKey === 'offlineNearbyEnabled') {
        const nextFree = await saveFreeChatConfig({
          ...freeChatConfig,
          [payload.freeChatKey]: nextEnabled,
        });
        setFreeChatConfig(nextFree);
        return;
      }

      // 10. Experience Center Toggles
      if (payload.experienceKey === 'welcomeVoiceEnabled' || payload.experienceKey === 'soundStudioEnabled') {
        const nextExpCenter = await saveExperienceCenterConfig(
          {
            ...experienceCenterConfig,
            [payload.experienceKey]: nextEnabled,
          },
          effectiveAdminUid
        );
        setExperienceCenterConfig(nextExpCenter);
        return;
      }

      // 11. Welcome Notice Toggle
      if (payload.welcomeNoticeToggle) {
        await saveWelcomeNoticeToFirestore(
          { ...welcomeNotice, enabled: nextEnabled },
          effectiveAdminEmail
        );
        return;
      }

      // 12. Global UI Animations Toggle & Seasonal Animations Toggle
      if (payload.globalAnimToggle) {
        const baseAnim = animationConfigRef.current || DEFAULT_APP_ANIMATION_CONFIG;
        const nextAnim: AppAnimationConfig = {
          ...baseAnim,
          enabled: nextEnabled,
          updatedAtMs: Date.now(),
        };
        if (onSaveAnimationConfig) await onSaveAnimationConfig(nextAnim);
        else await saveBrandingAnimationsConfig(nextAnim);
        return;
      }
      if (payload.seasonalToggle) {
        const nextSeasonal: SeasonalAnimationConfig = { ...seasonalConfig, enabled: nextEnabled };
        setSeasonalConfig(nextSeasonal);
        await saveSeasonalConfigToFirestore(nextSeasonal);
        return;
      }

      // 13. AI 360 Modules (Super Admin)
      if (payload.ai360ModuleKey && ai360ConfigState) {
        const mKey = payload.ai360ModuleKey as keyof Ai360ModuleFlags;
        const updated = await updateAdminAi360Config({
          modules: {
            ...ai360ConfigState.modules,
            [mKey]: nextEnabled,
          },
        });
        setAi360ConfigState(updated);
        return;
      }

      // 14. Billing Payment Master Switch
      if (option.id === 'billing:paymentSystemEnabled' && billingConfigState) {
        const savedBilling = await saveAdminBillingConfig({
          ...billingConfigState,
          paymentSystemEnabled: nextEnabled,
        });
        setBillingConfigState(savedBilling);
        return;
      }

      // 15. Screen Time Global Toggles
      if (payload.screenTimeKey) {
        const sKey = payload.screenTimeKey as keyof ScreenTimeGlobalConfig;
        const saved = await saveScreenTimeGlobalConfigAdmin({
          ...screenTimeConfigState,
          [sKey]: nextEnabled,
        });
        setScreenTimeConfigState(saved);
        await logAdminActivity({
          actorUid: effectiveAdminUid || 'admin',
          actorEmail: effectiveAdminEmail || 'admin',
          action: 'toggle_screen_time_setting',
          target: `screen_time.${String(sKey)}`,
          details: `${option.label} -> ${nextEnabled ? 'ON' : 'OFF'}`,
        });
        return;
      }

      // 16. Sleep Mode Global Toggles
      if (payload.sleepModeKey) {
        const slKey = payload.sleepModeKey as keyof SleepModeGlobalConfig;
        const saved = await saveSleepModeGlobalConfigAdmin({
          ...sleepModeConfigState,
          [slKey]: nextEnabled,
        });
        setSleepModeConfigState(saved);
        await logAdminActivity({
          actorUid: effectiveAdminUid || 'admin',
          actorEmail: effectiveAdminEmail || 'admin',
          action: 'toggle_sleep_mode_setting',
          target: `sleep_mode.${String(slKey)}`,
          details: `${option.label} -> ${nextEnabled ? 'ON' : 'OFF'}`,
        });
        return;
      }

      // 17. Pet System & Pet XP Toggles
      if (payload.petKey) {
        const pKey = payload.petKey as keyof PetSystemConfig;
        const saved = await savePetSystemConfigAdmin({
          ...petSystemConfigState,
          [pKey]: nextEnabled,
        });
        setPetSystemConfigState(saved);
        await logAdminActivity({
          actorUid: effectiveAdminUid || 'admin',
          actorEmail: effectiveAdminEmail || 'admin',
          action: 'toggle_pet_setting',
          target: `pet_system.${String(pKey)}`,
          details: `${option.label} -> ${nextEnabled ? 'ON' : 'OFF'}`,
        });
        return;
      }

      if (payload.petXpKey) {
        const xKey = payload.petXpKey as keyof PetXpConfig;
        const curXp = getEffectiveXpConfig(petSystemConfigState);
        const saved = await savePetSystemConfigAdmin({
          ...petSystemConfigState,
          xpConfig: { ...curXp, [xKey]: nextEnabled },
        });
        setPetSystemConfigState(saved);
        await logAdminActivity({
          actorUid: effectiveAdminUid || 'admin',
          actorEmail: effectiveAdminEmail || 'admin',
          action: 'toggle_pet_xp_setting',
          target: `pet_xp.${String(xKey)}`,
          details: `${option.label} -> ${nextEnabled ? 'ON' : 'OFF'}`,
        });
        return;
      }
    },
    [
      ai360ConfigState,
      billingConfigState,
      branding,
      customFeatures,
      dynamicUiConfig,
      effectiveAdminEmail,
      effectiveAdminUid,
      expansionConfigState,
      experienceCenterConfig,
      featureFlags,
      freeChatConfig,
      gamesHubConfigState,
      onSaveAnimationConfig,
      onSaveSystemConfig,
      onUpdateSystemConfig,
      petSystemConfigState,
      screenTimeConfigState,
      seasonalConfig,
      sleepModeConfigState,
      systemConfig,
      welcomeNotice,
    ]
  );

  const defaultVisualPreviewSection =
    section === 'branding_identity' ||
    section === 'splash_controls' ||
    section === 'background_animations' ||
    section === 'customization' ||
    section === 'experience_center' ||
    section === 'welcome_notice' ||
    section === 'notifications_admin' ||
    section === 'maintenance' ||
    section === 'features' ||
    section === 'dynamic_ui' ||
    section === 'discover_admin' ||
    section === 'free_chat_admin' ||
    section === 'audio_controls';

  const isVisualPreviewSection =
    livePreviewOverride !== null ? livePreviewOverride : defaultVisualPreviewSection;

  const previewScreenForSection: PreviewScreenId =
    section === 'users' || section === 'verification_badges'
      ? 'users'
      : section === 'games_admin' || section === 'leaderboard_control'
        ? 'games'
        : section === 'plan_payments' || section === 'nexus_bank_admin'
          ? 'payment'
          : section === 'ai_api' ||
              section === 'admin_ai_auto_reply' ||
              section === 'meta_ai_admin' ||
              section === 'support_inbox'
            ? 'ai_support'
            : section === 'branding_identity'
              ? 'branding'
              : section === 'splash_controls'
                ? 'splash'
                : section === 'audio_controls' || section === 'music_admin'
                  ? 'audio'
                  : section === 'customization' || section === 'experience_center'
                    ? 'theme'
                    : section === 'auth_settings' || section === 'security_center' || section === 'privacy_admin'
                      ? 'auth'
                      : section === 'background_animations' || section === 'chat_list_animations' || section === 'motion_studio'
                        ? 'animations'
                        : section === 'features' || section === 'dynamic_ui'
                          ? 'tabs'
                          : section === 'welcome_notice' || section === 'notifications_admin' || section === 'ai_friendship'
                            ? 'notifications'
                            : section === 'maintenance' ||
                                section === 'quota_guard_control' ||
                                section === 'api_management' ||
                                section === 'nexus_ai_doctor' ||
                                section === 'legal_security_center' ||
                                section === 'seasonal_animation' ||
                                section === 'firebase_status' ||
                                section === 'storage_admin' ||
                                section === 'app_updates' ||
                                section === 'app_info'
                              ? 'system'
                              : section === 'chats' || section === 'free_chat_admin' || section === 'unlimited_chat'
                                ? 'thread'
                                : 'inbox';

  const handlePublishLivePreviewDraft = async (draftBundle: LivePreviewDraftBundle) => {
    await saveAppBrandingToFirestore(draftBundle.branding);
    const nextSys: SystemConfig = {
      ...draftBundle.systemConfig,
      appName: draftBundle.branding.appName.trim().slice(0, 60) || draftBundle.systemConfig.appName,
      splashConfig: {
        ...draftBundle.splashConfig,
        updatedAtMs: Date.now(),
      },
    };
    onUpdateSystemConfig(nextSys, true);
    if (onSaveSystemConfig) {
      await onSaveSystemConfig(nextSys);
    }
    const nextAnim: AppAnimationConfig = {
      ...draftBundle.animationConfig,
      updatedAtMs: Date.now(),
    };
    if (onSaveAnimationConfig) {
      await onSaveAnimationConfig(nextAnim);
    } else {
      await saveBrandingAnimationsConfig(nextAnim);
    }
    if (JSON.stringify(draftBundle.featureFlags) !== JSON.stringify(featureFlags)) {
      await saveFeatureFlagsToFirestore(draftBundle.featureFlags);
    }
    if (JSON.stringify(draftBundle.freeChatConfig) !== JSON.stringify(freeChatConfig)) {
      const savedFree = await saveFreeChatConfig(draftBundle.freeChatConfig);
      setFreeChatConfig(savedFree);
    }
    const welcomeVoiceChanged =
      draftBundle.systemConfig.welcomeVoiceEnabled !== experienceCenterConfig.welcomeVoiceEnabled;
    if (
      welcomeVoiceChanged ||
      JSON.stringify(draftBundle.chatCustomization) !==
        JSON.stringify(experienceCenterConfig.defaultChatCustomization)
    ) {
      const savedExp = await saveExperienceCenterConfig(
        {
          ...experienceCenterConfig,
          welcomeVoiceEnabled:
            draftBundle.systemConfig.welcomeVoiceEnabled !== false,
          defaultChatCustomization: draftBundle.chatCustomization,
        },
        effectiveAdminUid
      );
      setExperienceCenterConfig(savedExp);
    }
    await auditLog(
      'publish_live_preview_draft',
      'app_config/*',
      `Published full draft from Live Preview (${draftBundle.branding.appName}, splash=${draftBundle.splashConfig.animation}/${draftBundle.splashConfig.durationMs}ms, bg=${draftBundle.animationConfig.globalBackground.effect})`
    );
  };

  const handleToggleUserStatus = async (id: string, nextStatus: AdminUser['status']) => {
    const nextUsers = users.map((u) => (u.id === id ? { ...u, status: nextStatus } : u));
    onUpdateUsers(nextUsers);
    const target = nextUsers.find((u) => u.id === id);
    if (inspectedUser?.id === id && target) {
      setInspectedUser(target);
    }
    if (target && onUpdateUserModeration) {
      await onUpdateUserModeration(target);
    }
    if (target) {
      await auditLog(
        `user_status_${nextStatus.toLowerCase()}`,
        `users/${target.id}`,
        `Set ${target.name} (${target.handle}) status to ${nextStatus}`
      );
    }
  };

  const handleToggleVerifyUser = async (id: string) => {
    const nextUsers = users.map((u) => (u.id === id ? { ...u, verified: !u.verified } : u));
    onUpdateUsers(nextUsers);
    const target = nextUsers.find((u) => u.id === id);
    if (inspectedUser?.id === id && target) {
      setInspectedUser(target);
    }
    if (target && onUpdateUserModeration) {
      await onUpdateUserModeration(target);
    }
    if (target) {
      await auditLog(
        target.verified ? 'verify_user_badge' : 'revoke_user_badge',
        `users/${target.id}`,
        `${target.verified ? 'Granted' : 'Revoked'} verified badge for ${target.name} (${target.handle})`
      );
    }
  };

  const handleChangeUserRole = async (id: string, role: AdminUser['role']) => {
    const prevUsers = users;
    const nextUsers = users.map((u) => (u.id === id ? { ...u, role } : u));
    onUpdateUsers(nextUsers);
    const target = nextUsers.find((u) => u.id === id);
    if (inspectedUser?.id === id && target) {
      setInspectedUser(target);
    }
    if (target && onUpdateUserModeration) {
      try {
        await onUpdateUserModeration(target);
        await auditLog('change_user_role', `users/${target.id}`, `Changed role to ${role}`);
        showSupportToast(`Updated role for ${target.name} to ${role}.`, false);
      } catch (err) {
        onUpdateUsers(prevUsers);
        const prevTarget = prevUsers.find((u) => u.id === id) || null;
        if (inspectedUser?.id === id) setInspectedUser(prevTarget);
        showSupportToast(err instanceof Error ? err.message : 'Failed to update user role.', true);
      }
    }
  };

  const handleSetVideoStatus = async (id: string, status: TikTokVideo['status']) => {
    const prevVideos = videos;
    onUpdateVideos(videos.map((v) => (v.id === id ? { ...v, status } : v)));
    if (onSetTikTokVideoStatus) {
      try {
        await onSetTikTokVideoStatus(id, status);
        await auditLog('set_video_status', `tiktok_videos/${id}`, `Changed status to ${status}`);
        showSupportToast(`Video marked as ${status}.`, false);
      } catch (err) {
        onUpdateVideos(prevVideos);
        showSupportToast(
          err instanceof Error ? err.message : 'Failed to update video visibility.',
          true
        );
      }
    }
  };

  const handleFetchTikTokPreview = async (rawUrl?: string) => {
    const targetUrl = (rawUrl ?? tikTokUrlInput).trim();
    if (!targetUrl) {
      setTikTokPreview(null);
      setTikTokError('');
      return null;
    }
    setTikTokFetching(true);
    setTikTokError('');
    try {
      const info = await fetchTikTokMetadata(targetUrl);
      setTikTokPreview(info);
      return info;
    } catch (err) {
      setTikTokPreview(null);
      setTikTokError(err instanceof Error ? err.message : 'Unable to parse TikTok URL.');
      return null;
    } finally {
      setTikTokFetching(false);
    }
  };

  const handlePublishTikTokUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tikTokUrlInput.trim();
    if (!trimmed) {
      setTikTokError('Paste a TikTok video link first.');
      return;
    }
    setTikTokPublishing(true);
    setTikTokError('');
    setTikTokSuccess('');
    try {
      const info =
        tikTokPreview && tikTokPreview.videoUrl === trimmed
          ? tikTokPreview
          : await fetchTikTokMetadata(trimmed);
      const created = buildTikTokVideoFromMetadata(info, 'published');
      if (onAddTikTokVideo) {
        await onAddTikTokVideo(created);
      } else {
        onUpdateVideos([created, ...videos]);
      }
      setTikTokUrlInput('');
      setTikTokPreview(null);
      setTikTokSuccess('TikTok video published to Firebase feed.');
      window.setTimeout(() => setTikTokSuccess(''), 3000);
    } catch (err) {
      setTikTokError(err instanceof Error ? err.message : 'Failed to publish TikTok video.');
    } finally {
      setTikTokPublishing(false);
    }
  };

  const handleDeleteVideo = async (id: string) => {
    const prevVideos = videos;
    if (previewVideoId === id) setPreviewVideoId(null);
    setConfirmDeleteVideoId(null);
    onUpdateVideos(videos.filter((v) => v.id !== id));
    if (onDeleteTikTokVideo) {
      try {
        await onDeleteTikTokVideo(id);
        await auditLog('delete_video', `tiktok_videos/${id}`, 'Deleted TikTok video from feed');
        showSupportToast('Video deleted permanently.', false);
      } catch (err) {
        onUpdateVideos(prevVideos);
        showSupportToast(
          err instanceof Error ? err.message : 'Failed to delete video.',
          true
        );
      }
    }
  };

  const openEditVideoModal = (video: TikTokVideo) => {
    setEditingVideo({
      original: video,
      videoUrl: video.videoUrl || '',
      caption: video.caption,
      creatorName: video.creatorName,
      creatorHandle: video.creatorHandle,
      hashtagsText: video.hashtags.join(' '),
      musicTitle: video.musicTitle,
      posterUrl: video.posterUrl || '',
      status: video.status,
      saving: false,
      refetching: false,
      error: '',
    });
  };

  const handleRefetchEditingVideo = async () => {
    if (!editingVideo || !editingVideo.videoUrl.trim()) return;
    setEditingVideo((prev) => (prev ? { ...prev, refetching: true, error: '' } : null));
    try {
      const info = await fetchTikTokMetadata(editingVideo.videoUrl.trim());
      setEditingVideo((prev) =>
        prev
          ? {
              ...prev,
              videoUrl: info.videoUrl,
              caption: info.caption || prev.caption,
              creatorName: info.creatorName || prev.creatorName,
              creatorHandle: info.creatorHandle || prev.creatorHandle,
              hashtagsText: info.hashtags.join(' ') || prev.hashtagsText,
              musicTitle: info.musicTitle || prev.musicTitle,
              posterUrl: info.posterUrl || prev.posterUrl,
              refetching: false,
            }
          : null
      );
    } catch (err) {
      setEditingVideo((prev) =>
        prev
          ? {
              ...prev,
              refetching: false,
              error: err instanceof Error ? err.message : 'Unable to fetch video metadata.',
            }
          : null
      );
    }
  };

  const handleSaveEditedVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVideo) return;
    setEditingVideo((prev) => (prev ? { ...prev, saving: true, error: '' } : null));

    try {
      let nextUrl = editingVideo.videoUrl.trim();
      let nextEmbedUrl = editingVideo.original.embedUrl;
      let nextTikTokId = editingVideo.original.tikTokVideoId;
      let nextEmbeddable = editingVideo.original.embeddable;

      if (nextUrl && nextUrl !== (editingVideo.original.videoUrl || '')) {
        const info = await fetchTikTokMetadata(nextUrl);
        nextUrl = info.videoUrl;
        nextEmbedUrl = info.embedUrl || undefined;
        nextTikTokId = info.tikTokVideoId || undefined;
        nextEmbeddable = info.embeddable;
      }

      const parsedTags = editingVideo.hashtagsText
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t.startsWith('#') ? t : `#${t}`))
        .slice(0, 15);

      const cleanHandle = editingVideo.creatorHandle.trim() || '@tiktok.creator';
      const updated: TikTokVideo = {
        ...editingVideo.original,
        videoUrl: nextUrl || undefined,
        embedUrl: nextEmbedUrl,
        tikTokVideoId: nextTikTokId,
        embeddable: nextEmbeddable,
        caption: editingVideo.caption.trim() || 'TikTok video',
        creatorName: editingVideo.creatorName.trim() || 'TikTok Creator',
        creatorHandle: cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`,
        hashtags: parsedTags,
        musicTitle: editingVideo.musicTitle.trim() || 'Original sound',
        posterUrl: editingVideo.posterUrl.trim() || undefined,
        status: editingVideo.status,
      };

      onUpdateVideos(videos.map((v) => (v.id === updated.id ? updated : v)));
      if (onEditTikTokVideo) {
        await onEditTikTokVideo(updated);
      }
      setEditingVideo(null);
    } catch (err) {
      setEditingVideo((prev) =>
        prev
          ? {
              ...prev,
              saving: false,
              error: err instanceof Error ? err.message : 'Failed to update video.',
            }
          : null
      );
    }
  };

  const handleReportAction = async (id: string, status: 'Resolved' | 'Dismissed') => {
    if (busyReportId === id) return;
    const prevReports = reports;
    setBusyReportId(id);
    onUpdateReports(reports.map((r) => (r.id === id ? { ...r, status } : r)));
    try {
      if (onResolveReport) {
        await onResolveReport(id, status);
      }
      await auditLog('resolve_report', `reports/${id}`, `Marked report ${status}`);
      showSupportToast(`Report marked as ${status}.`, false);
    } catch (err) {
      onUpdateReports(prevReports);
      showSupportToast(err instanceof Error ? err.message : 'Failed to update report status.', true);
    } finally {
      setBusyReportId((cur) => (cur === id ? null : cur));
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAnnTitle.trim() || !newAnnMsg.trim()) return;
    const created: Announcement = {
      id: `ann_${Date.now()}`,
      title: newAnnTitle.trim(),
      message: newAnnMsg.trim(),
      type: newAnnType,
      active: true,
      createdAt: 'Just now',
    };
    const prevAnnouncements = announcements;
    onUpdateAnnouncements([created, ...announcements]);
    try {
      if (onCreateAnnouncement) {
        await onCreateAnnouncement(created);
      }
      await auditLog('create_announcement', `announcements/${created.id}`, `Published "${created.title}"`);
      if (effectiveAdminUid) {
        void sendSmartAdminNotification({
          title: created.title.slice(0, 120),
          message: created.message.slice(0, 600),
          priority: created.type === 'maintenance' ? 'high' : 'normal',
          targetMode: 'all',
          targetUids: [],
          adminUid: effectiveAdminUid,
          adminEmail: effectiveAdminEmail,
          dispatchPush: true,
          category: 'admin',
          destination: { kind: 'admin_announcement' },
        }).catch(() => {});
      }
      setNewAnnTitle('');
      setNewAnnMsg('');
      showSupportToast('Announcement published live.', false);
    } catch (err) {
      onUpdateAnnouncements(prevAnnouncements);
      showSupportToast(err instanceof Error ? err.message : 'Failed to publish announcement.', true);
    }
  };

  const realOnlineUsers = liveStats ? liveStats.onlineUsers : users.filter((u) => u.online).length;
  const realTotalUsers = liveStats ? Math.max(liveStats.totalUsers, users.length) : users.length;
  const realOfflineUsers = Math.max(0, realTotalUsers - realOnlineUsers);
  const realChatsCount = liveStats?.totalPrivateChats || 0;
  const realGroupsCount = liveStats ? liveStats.totalGroups : totalGroupsCount;
  const realMessagesCount = liveStats?.totalMessages || 0;
  const realStoriesCount = liveStats ? liveStats.totalStories : storiesCount;
  const realVideosCount = liveStats ? Math.max(liveStats.totalVideos, videos.length) : videos.length;
  const realPendingReports = liveStats ? liveStats.pendingReports : pendingReportsCount;

  const kpiCards = [
    {
      label: 'Total Registered Users',
      numericValue: realTotalUsers,
      value: realTotalUsers.toLocaleString(),
      sub: `${activeUsersCount} active · ${users.filter((u) => u.status !== 'Active').length} restricted`,
      accent: 'text-[#25D366]',
    },
    {
      label: 'Online Now',
      numericValue: realOnlineUsers,
      value: realOnlineUsers.toLocaleString(),
      sub: `${realOfflineUsers.toLocaleString()} offline right now`,
      accent: 'text-[#53BDEB]',
    },
    {
      label: 'Chats & Groups',
      numericValue: realChatsCount + realGroupsCount,
      value: (realChatsCount + realGroupsCount).toLocaleString(),
      sub: `${realChatsCount} private · ${realGroupsCount} groups · ${realMessagesCount.toLocaleString()} msgs`,
      accent: 'text-amber-400',
    },
    {
      label: 'Videos & Active Stories',
      numericValue: realVideosCount + realStoriesCount,
      value: (realVideosCount + realStoriesCount).toLocaleString(),
      sub: `${videos.filter((v) => v.status === 'published').length} published videos · ${realStoriesCount} active stories`,
      accent: 'text-purple-400',
    },
  ];

  const breakdownRows = [
    { label: 'Online Users', count: realOnlineUsers, color: 'bg-[#25D366]' },
    { label: 'Offline Users', count: realOfflineUsers, color: 'bg-[#8696A0]' },
    { label: 'Private Chats', count: realChatsCount, color: 'bg-[#53BDEB]' },
    { label: 'Group Chats', count: realGroupsCount, color: 'bg-amber-400' },
    { label: 'Active Stories', count: realStoriesCount, color: 'bg-purple-400' },
    { label: 'Pending Reports', count: realPendingReports, color: 'bg-rose-400' },
  ];
  const maxBreakdown = Math.max(1, ...breakdownRows.map((r) => r.count));

  return (
    <div className="h-full w-full max-w-full bg-[#0B141A] text-[#E9EDEF] flex flex-col md:flex-row overflow-hidden">
      {/* Desktop Category Navigation Rail (Facebook-style dark with subtle green accents) */}
      <aside className="hidden md:flex md:w-[248px] md:h-full md:min-h-0 md:overflow-hidden safe-top safe-bottom shrink-0 flex-col bg-[#111B21] border-r border-[#222E35]">
        <div className="h-[56px] px-4 flex items-center gap-2.5 border-b border-[#222E35] shrink-0">
          <BrandLogo size={24} src={branding.logoUrl} alt={branding.appName} />
          <div className="min-w-0">
            <AnimatedAppName
              name={branding.appName}
              as="p"
              className="text-sm font-display font-bold truncate text-[#E9EDEF]"
            />
            <p className="text-[11px] text-[#8696A0] truncate">
              {isSuperAdmin ? 'Super Admin' : currentRole.replace('_', ' ')}
            </p>
          </div>
        </div>

        <div className="p-3 border-b border-[#222E35] shrink-0">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={sidebarCatQuery}
              onChange={(e) => setSidebarCatQuery(e.target.value)}
              placeholder="Find category..."
              aria-label="Search admin categories"
              className="w-full h-8 pl-8 pr-7 rounded-lg bg-[#0B141A] border border-[#222E35] text-xs text-[#E9EDEF] placeholder:text-[#667781] focus:outline-none focus:border-[#25D366]"
            />
            {sidebarCatQuery && (
              <button
                type="button"
                onClick={() => setSidebarCatQuery('')}
                aria-label="Clear search"
                className="absolute right-1.5 p-1 text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <nav className="flex-1 min-h-0 p-2 space-y-0.5 overflow-y-auto ios-scroll overscroll-contain custom-scrollbar">
          <button
            type="button"
            onClick={() => handleOpenCategoryFromRail(null)}
            className={`w-full h-9 px-2.5 rounded-lg flex items-center justify-between gap-2 text-[13px] font-medium transition-colors ${
              section === 'overview' && !selectedBoxCategoryId
                ? 'bg-[#25D366]/12 text-[#25D366] font-semibold'
                : 'text-[#AEBAC1] hover:bg-[#19262E] hover:text-[#E9EDEF]'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {guideLang === 'bn' ? 'সব ক্যাটাগরি' : 'All Option Boxes'}
              </span>
            </span>
            <span className="text-[11px] tabular-nums opacity-75">
              {mergedBoxCategories.length}
            </span>
          </button>

          <div className="my-2 border-t border-[#222E35]" />

          {filteredSidebarCategories.length === 0 ? (
            <p className="px-2.5 py-4 text-xs text-[#667781] text-center">
              {guideLang === 'bn' ? 'কোনো ক্যাটাগরি পাওয়া যায়নি' : 'No matching category'}
            </p>
          ) : (
            filteredSidebarCategories.map((cat) => {
              const isActive = activeBoxCategoryId === cat.id;
              const CatIcon = cat.icon;
              const catDef = getCategoryDefById(cat.id);
              const hasOverrideName = Boolean(categoryHubConfig.categoryOverrides?.[cat.id]?.name);
              const sidebarTitle =
                guideLang === 'bn' && catDef && !hasOverrideName ? catDef.titleBn : cat.title;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleOpenCategoryFromRail(cat.id)}
                  title={catDef ? (guideLang === 'bn' ? catDef.descriptionBn : catDef.description) : cat.description}
                  className={`w-full h-9 px-2.5 rounded-lg flex items-center justify-between gap-2 text-[12.5px] transition-colors ${
                    isActive
                      ? 'bg-[#25D366]/12 text-[#25D366] font-semibold'
                      : 'text-[#AEBAC1] hover:bg-[#19262E] hover:text-[#E9EDEF] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {CatIcon ? (
                      <CatIcon className="w-4 h-4 shrink-0" />
                    ) : (
                      <LayoutGrid className="w-4 h-4 shrink-0" />
                    )}
                    <span className="truncate">{sidebarTitle}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0 tabular-nums text-[11px]">
                    {cat.alertCount > 0 && (
                      <RedNotificationBadge count={cat.alertCount} />
                    )}
                    <span className="text-[#667781]">{cat.totalOptionCount}</span>
                  </span>
                </button>
              );
            })
          )}
        </nav>

        <div className="p-2.5 border-t border-[#222E35] space-y-1 shrink-0">
          <button
            type="button"
            onClick={onBackToApp}
            className="w-full h-9 px-3 rounded-lg flex items-center gap-2.5 text-xs font-medium text-[#E9EDEF] bg-[#19252C] hover:bg-[#22323B] transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-[#25D366]" />
            <span>Back to App</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full h-9 px-3 rounded-lg flex items-center gap-2.5 text-xs font-medium text-rose-400 hover:bg-rose-500/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="relative flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden">
        {/* Clean Single-Row Top Bar (no 2-row sticky mobile tabs) */}
        <header className="safe-header-60 px-3 sm:px-6 bg-[#111B21] border-b border-[#222E35] flex items-center justify-between gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {(section !== 'overview' || selectedBoxCategoryId) ? (
              <button
                type="button"
                onClick={handleBackFromHeader}
                aria-label={section !== 'overview' ? 'Back to category' : 'Back to all categories'}
                className="w-9 h-9 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-[#E9EDEF] flex items-center justify-center shrink-0 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onBackToApp}
                aria-label="Back to app"
                className="md:hidden w-9 h-9 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-[#E9EDEF] flex items-center justify-center shrink-0 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            {(() => {
              const activeItem = navItems.find((i) => i.id === section);
              const heading =
                section !== 'overview'
                  ? activeItem?.label || 'Admin Panel'
                  : activeBoxCategory
                    ? activeBoxCategory.title
                    : 'Admin Panel';
              const subLine =
                section !== 'overview' && activeBoxCategory
                  ? `${activeBoxCategory.title} · Lock in ${idleRemainingMin}m`
                  : `${isSuperAdmin ? 'Super Admin' : currentRole.replace('_', ' ')} · Lock in ${idleRemainingMin}m`;
              return (
                <div className="min-w-0">
                  <h1 className="text-[15px] sm:text-base font-display font-bold text-[#E9EDEF] truncate leading-tight">
                    {heading}
                  </h1>
                  <p className="text-[11px] text-[#8696A0] truncate tabular-nums">
                    {subLine}
                  </p>
                </div>
              );
            })()}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <NexusAdminNotificationCenter
              items={allAdminNotifications}
              totalCount={totalAdminPendingCount}
              loading={pendingHubLoading}
              onRefresh={() => void refreshPendingHub(true)}
              onOpenTarget={(secId, catId) => handleSelectAdminSection(secId, catId)}
            />
            {section !== 'overview' && (
              <button
                type="button"
                onClick={() => {
                  setLivePreviewOverride((prev) => !(prev !== null ? prev : defaultVisualPreviewSection));
                }}
                aria-pressed={isVisualPreviewSection}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  isVisualPreviewSection
                    ? 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/35'
                    : 'bg-[#19252C] text-[#AEBAC1] hover:text-[#E9EDEF]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Preview</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const enabling = !systemConfig.maintenanceMode;
                setTopSensitiveAction({
                  titleBn: enabling
                    ? 'মেইনটেন্যান্স মোড চালু করবেন?'
                    : 'মেইনটেন্যান্স মোড বন্ধ করবেন?',
                  titleEn: enabling ? 'Enable Maintenance Mode?' : 'Disable Maintenance Mode?',
                  targetLabel: enabling ? 'Maintenance Mode → ON' : 'Maintenance Mode → OFF',
                  descriptionBn: enabling
                    ? 'ON করলে সব সাধারণ ইউজার চ্যাট স্ক্রিনের উপরে জরুরি মেইনটেন্যান্স নোটিশ ব্যানার দেখতে পাবে এবং সবাইকে পুশ নোটিফিকেশন যাবে।'
                    : 'OFF করলে মেইনটেন্যান্স ব্যানার সরে যাবে এবং সবাইকে সিস্টেম আবার অনলাইন হওয়ার বার্তা যাবে।',
                  descriptionEn: enabling
                    ? 'Turning ON displays the maintenance notice banner to all users and sends a push announcement.'
                    : 'Turning OFF removes the maintenance banner and notifies users that the app is back online.',
                  warningBn: enabling
                    ? 'জরুরি কাজ বা আপডেট শেষ হলে অবশ্যই Maintenance OFF করতে ভুলবেন না।'
                    : undefined,
                  warningEn: enabling
                    ? 'Remember to turn Maintenance Mode OFF after finishing maintenance.'
                    : undefined,
                  sourcePath: 'app_config/system.maintenanceMode',
                  confirmLabelBn: enabling ? 'হ্যাঁ, চালু করুন' : 'হ্যাঁ, বন্ধ করুন',
                  confirmLabelEn: enabling ? 'Yes, enable' : 'Yes, disable',
                  severity: enabling ? 'high' : 'medium',
                  onConfirm: () => {
                    requireRecentReauth(
                      `${systemConfig.maintenanceMode ? 'Disable' : 'Enable'} Maintenance Mode`,
                      async () => {
                        const nowMs = Date.now();
                        const enabling = !systemConfig.maintenanceMode;
                        const changesToAnnounce = (systemConfig.maintenanceChangesSummary || []).filter(Boolean);
                        const notifId = `maint_${nowMs.toString(36)}`;
                        const nextCfg: SystemConfig = enabling
                          ? {
                              ...systemConfig,
                              maintenanceMode: true,
                              maintenanceTitle:
                                systemConfig.maintenanceTitle?.trim() || DEFAULT_MAINTENANCE_TITLE,
                              maintenanceMessage:
                                systemConfig.maintenanceMessage?.trim() || DEFAULT_MAINTENANCE_MESSAGE,
                              maintenanceStartedAtMs: nowMs,
                              maintenanceChangesSummary: systemConfig.maintenanceChangesSummary || [],
                            }
                          : {
                              ...systemConfig,
                              maintenanceMode: false,
                              maintenanceTimerEnabled: false,
                              maintenanceStartedAtMs: null,
                              maintenanceEndTimeMs: null,
                              maintenanceCompletedAtMs: nowMs,
                              maintenanceLastCompletedChanges: changesToAnnounce,
                              maintenanceChangesSummary: [],
                              maintenanceCompletionNotifId: notifId,
                            };
                        try {
                          onUpdateSystemConfig(nextCfg, !onSaveSystemConfig);
                          if (onSaveSystemConfig) {
                            await onSaveSystemConfig(nextCfg);
                          }
                          await auditLog(
                            'toggle_maintenance',
                            'system_config',
                            `Set maintenanceMode=${nextCfg.maintenanceMode}${
                              !enabling && changesToAnnounce.length
                                ? ` (${changesToAnnounce.length} changes notified)`
                                : ''
                            }`
                          );
                          if (effectiveAdminUid) {
                            void sendSmartAdminNotification({
                              title: nextCfg.maintenanceMode
                                ? 'App Closed for Maintenance'
                                : 'App Back Online — Updates Complete',
                              message: nextCfg.maintenanceMode
                                ? nextCfg.maintenanceMessage || DEFAULT_MAINTENANCE_MESSAGE
                                : buildMaintenanceCompleteMessage(changesToAnnounce),
                              priority: nextCfg.maintenanceMode ? 'urgent' : 'high',
                              targetMode: 'all',
                              targetUids: [],
                              adminUid: effectiveAdminUid,
                              adminEmail: effectiveAdminEmail,
                              dispatchPush: true,
                              category: 'admin',
                              destination: { kind: 'admin_announcement' },
                            }).catch(() => {});
                          }
                          showSupportToast(
                            nextCfg.maintenanceMode
                              ? 'Maintenance Mode enabled. Only Admins can access the app.'
                              : `Maintenance Mode disabled.${
                                  changesToAnnounce.length
                                    ? ` Users notified of ${changesToAnnounce.length} update(s).`
                                    : ''
                                }`,
                            false
                          );
                        } catch (err) {
                          onUpdateSystemConfig(systemConfig, false);
                          showSupportToast(
                            err instanceof Error
                              ? err.message
                              : 'Failed to update Maintenance Mode.',
                            true
                          );
                        }
                      }
                    );
                  },
                });
              }}
              aria-label={`Maintenance Mode: ${systemConfig.maintenanceMode ? 'ON' : 'OFF'}`}
              className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                systemConfig.maintenanceMode
                  ? 'bg-amber-500/15 text-amber-400 border border-amber-500/35'
                  : 'bg-[#19252C] text-[#AEBAC1] hover:text-[#E9EDEF]'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                Maintenance: {systemConfig.maintenanceMode ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              className="md:hidden h-8 px-2.5 rounded-lg bg-rose-500/12 text-rose-400 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Sign out</span>
            </button>
          </div>
        </header>

        {/* Universal Admin Search Bar + Breadcrumb Navigation */}
        <div className="border-b border-[#222E35] bg-[#111B21]/95 px-3 py-2 sm:px-6 flex flex-col gap-1.5 shrink-0">
          <div className="flex items-center gap-2">
            <NexusUniversalAdminSearch
              categories={mergedBoxCategories}
              navItems={navItems}
              allOptions={discoveryScan.options}
              pendingBySection={pendingBySectionMap}
              onOpenSection={(secId, catId) => handleSelectAdminSection(secId, catId)}
              onOpenCategory={(catId) => handleOpenCategoryFromRail(catId)}
              onAskAi={(q) => {
                setAiFinderSeedQuery(q);
                setAiFinderOpen(true);
              }}
            />
            <button
              type="button"
              onClick={() => {
                setAiFinderSeedQuery('');
                setAiFinderOpen(true);
              }}
              aria-label="Open AI Setting Finder"
              className="h-9 px-3 rounded-xl bg-gradient-to-r from-[#25D366] to-emerald-400 hover:brightness-105 text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 shadow-sm shadow-[#25D366]/20 transition-all"
            >
              <Bot className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">AI Finder</span>
              <span className="sm:hidden">AI</span>
            </button>
            {totalAdminPendingCount > 0 && (
              <span className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 shrink-0 tabular-nums">
                <RedNotificationBadge count={totalAdminPendingCount} />
                <span>Pending</span>
              </span>
            )}
          </div>
          {(section !== 'overview' || selectedBoxCategoryId) && (
            <div className="flex items-center justify-between gap-2">
              <nav aria-label="Admin breadcrumb" className="flex items-center gap-1 text-[11px] text-[#8696A0] truncate min-w-0">
                <button
                  type="button"
                  onClick={() => handleOpenCategoryFromRail(null)}
                  className="hover:text-[#25D366] transition-colors shrink-0"
                >
                  Dashboard
                </button>
                {activeBoxCategory && (
                  <>
                    <span>/</span>
                    <button
                      type="button"
                      onClick={() => handleOpenCategoryFromRail(activeBoxCategory.id)}
                      className={`hover:text-[#25D366] transition-colors truncate ${section === 'overview' ? 'text-[#E9EDEF] font-semibold' : ''}`}
                    >
                      {activeBoxCategory.title}
                    </button>
                  </>
                )}
                {section !== 'overview' && (
                  <>
                    <span>/</span>
                    <span className="text-[#E9EDEF] font-semibold truncate">
                      {navItems.find((i) => i.id === section)?.label || section}
                    </span>
                  </>
                )}
              </nav>
              {section !== 'overview' && (
                <button
                  type="button"
                  onClick={() => setSectionPreviewModalOpen(true)}
                  className="h-7 px-2.5 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-[#25D366] text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{guideLang === 'bn' ? 'প্রিভিউ পেজ' : 'Preview Page'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Scrollable Section Body */}
        <main
          ref={mainScrollRef}
          data-admin-scroll-container="true"
          className="flex-1 min-h-0 overflow-y-auto ios-scroll scroll-gpu-list overflow-x-hidden overscroll-y-contain touch-pan-y p-3 sm:p-6 pb-[max(3.5rem,calc(2rem+env(safe-area-inset-bottom,0px)))] space-y-6 custom-scrollbar"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <div
            key={section}
            className={`${
              ANIMATION_SYSTEM_CONTROL.animationsEnabled &&
              ANIMATION_SYSTEM_CONTROL.adminTransitionsEnabled
                ? 'animate-tab-enter '
                : ''
            }${
              isVisualPreviewSection
                ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_410px] gap-6 items-start'
                : ''
            }`}
          >
            <div
              key={`slot-${section}`}
              className={`cwf-slot-target-admindashboard ${
                isVisualPreviewSection ? 'min-w-0 space-y-6' : 'space-y-6'
              }`}
            >
              {supportBannerToast &&
                ![
                  'app_updates',
                  'knowledge_base',
                  'admin_visibility',
                  'free_chat_admin',
                  'unlimited_chat',
                  'experience_center',
                  'chat_themes_admin',
                  'nextgen_admin',
                ].includes(section) && (
                  <div
                    className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                      supportBannerToast.isError
                        ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                        : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                    }`}
                  >
                    {supportBannerToast.msg}
                  </div>
                )}
          {/* OVERVIEW / BOX CATEGORY DASHBOARD */}
          {section === 'overview' && (
            <div className="space-y-5 max-w-6xl scroll-mt-4">
              {!selectedBoxCategoryId &&
                !adminOptionFocusActive &&
                isPrimarySuperAdminEmail(effectiveAdminEmail) &&
                !auth.currentUser?.emailVerified && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="min-w-0 text-xs text-amber-100 leading-relaxed">
                      <span className="font-semibold">Email verification required for Super Admin controls:</span>{' '}
                      Verify <span className="font-mono">{effectiveAdminEmail}</span> to unlock owner-only panels
                      (Manage Admin, Roles &amp; Permissions, Admin Visibility, 72h Unlimited Chat &amp; App Ownership Transfer).
                    </div>
                  </div>
                )}
              {/* Alert banners ONLY when genuine action is needed and no single box focus is active */}
              {!selectedBoxCategoryId && !adminOptionFocusActive && openDoctorAlertsCount > 0 && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Stethoscope className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-amber-200">
                        AI Doctor: {openDoctorAlertsCount} open issue{openDoctorAlertsCount === 1 ? '' : 's'} detected
                      </p>
                      <p className="text-[11px] text-[#AEBAC1] mt-0.5">
                        Review diagnosis and repair steps in AI Doctor.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectAdminSection('nexus_ai_doctor', 'reports_analytics')}
                    className="h-8 px-3 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-[#0B141A] text-xs font-bold shrink-0 self-start sm:self-center whitespace-nowrap"
                  >
                    Open AI Doctor
                  </button>
                </div>
              )}

              {!selectedBoxCategoryId && !adminOptionFocusActive && summerSeasonNotice.shouldNotify && (
                <div className="rounded-xl bg-[#111B21] border border-amber-500/30 px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Sun className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-amber-200">
                        Summer Season Notice ({summerSeasonNotice.year})
                      </p>
                      <p className="text-[11px] text-[#AEBAC1] mt-0.5">
                        {summerSeasonNotice.lockedOnWinter
                          ? 'Winter Freeze is still active manually.'
                          : 'Switch seasonal animations to Summer or turn them off.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!canManageAnimations}
                      onClick={() => void handleQuickSummerAction('summer')}
                      className="h-8 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold disabled:opacity-50"
                    >
                      Switch to Summer
                    </button>
                    <button
                      type="button"
                      disabled={!canManageAnimations}
                      onClick={() => void handleQuickSummerAction('off')}
                      className="h-8 px-3 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-rose-300 text-xs font-medium disabled:opacity-50"
                    >
                      Turn Off
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleQuickSummerAction('dismiss')}
                      aria-label="Dismiss Summer alert"
                      className="p-1.5 rounded-lg text-[#AEBAC1] hover:bg-white/10"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Primary Individual Option Box Dashboard (1 Admin Option = 1 Separate Box) */}
              {dashboardHubMode === 'individual' ? (
                <AdminIndividualOptionGrid
                  navItems={navItems}
                  allOptions={discoveryScan.options}
                  report={discoveryScan.report}
                  hubConfig={categoryHubConfig}
                  systemConfig={systemConfig}
                  branding={branding}
                  splashConfig={systemConfig.splashConfig}
                  animationConfig={animationConfig}
                  featureFlags={featureFlags}
                  freeChatConfig={freeChatConfig}
                  screenTimeConfig={screenTimeConfigState}
                  sleepModeConfig={sleepModeConfigState}
                  petSystemConfig={petSystemConfigState}
                  externalCategoryId={selectedBoxCategoryId}
                  onExternalCategoryChange={setSelectedBoxCategoryId}
                  canManageSettings={Boolean(currentPerms.manageSystemConfig ?? isSuperAdmin)}
                  canManageFeatures={Boolean(currentPerms.manageFeatures ?? isSuperAdmin)}
                  lang={guideLang}
                  onChangeLang={handleChangeGuideLang}
                  onToggleOption={handleToggleDiscoveredOption}
                  onSaveSystemConfig={onSaveSystemConfig}
                  onUpdateSystemConfigLocal={(nextSys) => onUpdateSystemConfig(nextSys, !onSaveSystemConfig)}
                  onSaveScreenTimeConfig={async (patch) => {
                    const saved = await saveScreenTimeGlobalConfigAdmin({
                      ...screenTimeConfigState,
                      ...patch,
                    });
                    setScreenTimeConfigState(saved);
                  }}
                  onSaveSleepModeConfig={async (patch) => {
                    const saved = await saveSleepModeGlobalConfigAdmin({
                      ...sleepModeConfigState,
                      ...patch,
                    });
                    setSleepModeConfigState(saved);
                  }}
                  onSavePetSystemConfig={async (nextPet) => {
                    const saved = await savePetSystemConfigAdmin(nextPet);
                    setPetSystemConfigState(saved);
                  }}
                  onOpenAdminSection={handleSelectAdminSection}
                  onOpenCategoryManager={handleOpenCategoryManager}
                  onScrollToTop={handleScrollAdminToTop}
                  onFocusModeChange={setAdminOptionFocusActive}
                />
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[#111B21] border border-[#22303A] px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-[#AEBAC1]">
                      {guideLang === 'bn'
                        ? 'ক্যাটাগরি অর্গানাইজার মোড (এক ক্লিকে সব আলাদা বক্সে ফিরুন)'
                        : 'Category Manager Mode'}
                    </span>
                    <button
                      type="button"
                      onClick={handleBackToIndividualBoxes}
                      className="h-8 px-3 rounded-lg bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold"
                    >
                      {guideLang === 'bn' ? 'সব আলাদা বক্স দেখুন' : 'Back to Individual Boxes'}
                    </button>
                  </div>
                  <AdminCategoryBoxDashboard
                    navItems={navItems}
                    allOptions={discoveryScan.options}
                    report={discoveryScan.report}
                    hubConfig={categoryHubConfig}
                    selectedCategoryId={selectedBoxCategoryId}
                    onSelectCategoryId={setSelectedBoxCategoryId}
                    canManageSettings={Boolean(currentPerms.manageSystemConfig ?? isSuperAdmin)}
                    canManageFeatures={Boolean(currentPerms.manageFeatures ?? isSuperAdmin)}
                    adminUid={effectiveAdminUid}
                    onSaveHubConfig={handleSaveCategoryHub}
                    onToggleOption={handleToggleDiscoveredOption}
                    onOpenAdminSection={handleSelectAdminSection}
                    lang={guideLang}
                    onChangeLang={handleChangeGuideLang}
                    onScrollToTop={handleScrollAdminToTop}
                    systemConfig={systemConfig}
                    branding={branding}
                    splashConfig={systemConfig.splashConfig}
                    animationConfig={animationConfig}
                    freeChatConfig={freeChatConfig}
                    screenTimeConfig={screenTimeConfigState}
                    sleepModeConfig={sleepModeConfigState}
                    petSystemConfig={petSystemConfigState}
                  />
                </div>
              )}

              {/* Secondary Live Snapshot (shown only on the main dashboard below the Box Grid) */}
              {!selectedBoxCategoryId && !adminOptionFocusActive && (
                <div className="space-y-4 pt-3 border-t border-[#222E35]">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#8696A0]">
                      Live Platform Snapshot
                    </h3>
                    {onRefreshStats && (
                      <button
                        type="button"
                        disabled={refreshingStats}
                        onClick={async () => {
                          setRefreshingStats(true);
                          try {
                            await onRefreshStats();
                          } finally {
                            setRefreshingStats(false);
                          }
                        }}
                        className="h-8 px-3 rounded-lg bg-[#111B21] border border-[#222E35] hover:bg-[#19262E] text-xs font-medium text-[#25D366] inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshingStats ? 'animate-spin' : ''}`} />
                        <span>{refreshingStats ? 'Refreshing...' : 'Refresh'}</span>
                      </button>
                    )}
                  </div>

                  {/* 4 Compact Real KPI Stats */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {kpiCards.map((card) => (
                      <div
                        key={card.label}
                        className="rounded-xl bg-[#111B21] border border-[#222E35] p-3.5"
                      >
                        <p className="text-[11px] font-medium text-[#8696A0]">{card.label}</p>
                        <p className={`text-2xl font-display font-bold mt-1 tabular-nums ${card.accent}`}>
                          {card.value}
                        </p>
                        <p className="text-[11px] text-[#667781] mt-1 line-clamp-1">{card.sub}</p>
                      </div>
                    ))}
                  </div>

                  {/* Quick Animation Control Strip */}
                  <div className="rounded-xl bg-[#111B21] border border-[#222E35] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Snowflake className="w-4 h-4 text-[#25D366] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                          App Animations ({seasonalConfig.enabled && (animationConfig?.enabled ?? true) ? `Active: ${getCurrentSeason(seasonalConfig).toUpperCase()}` : 'OFF'})
                        </p>
                        <p className="text-[11px] text-[#8696A0] truncate">
                          Calendar: {getCalendarSeason(seasonalConfig)} · Seasonal FX, logo & UI motion
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {canManageAnimations ? (
                        <button
                          type="button"
                          disabled={togglingGlobalAnim}
                          onClick={() => {
                            void handleToggleAllAppAnimations(
                              !(seasonalConfig.enabled && (animationConfig?.enabled ?? true))
                            );
                          }}
                          className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                            seasonalConfig.enabled && (animationConfig?.enabled ?? true)
                              ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300'
                              : 'bg-[#25D366] hover:bg-[#1fb858] text-[#0B141A]'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>
                            {seasonalConfig.enabled && (animationConfig?.enabled ?? true)
                              ? 'Turn Off All'
                              : 'Turn On'}
                          </span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#8696A0]">
                          Permission required
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSelectAdminSection('seasonal_animation', 'app_appearance')}
                        className="h-8 px-3 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-xs font-medium text-[#E9EDEF]"
                      >
                        Manage
                      </button>
                    </div>
                  </div>

                  {/* Real Platform Breakdown & Moderation Queue */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                    <div className="lg:col-span-2 rounded-xl bg-[#111B21] border border-[#222E35] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-[#E9EDEF]">Platform Breakdown</h4>
                        <span className="text-xs font-mono text-[#25D366] tabular-nums">
                          {realMessagesCount.toLocaleString()} msgs
                        </span>
                      </div>
                      <div className="space-y-2.5">
                        {breakdownRows.map((row) => {
                          const pct = Math.max(4, Math.round((row.count / maxBreakdown) * 100));
                          return (
                            <div key={row.label} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-[#AEBAC1]">{row.label}</span>
                                <span className="text-[#8696A0] tabular-nums font-mono">
                                  {row.count.toLocaleString()}
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-[#19252C] overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${row.color}`}
                                  style={{ width: `${row.count === 0 ? 0 : pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col justify-between space-y-3">
                      <div>
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-semibold text-[#E9EDEF]">Moderation Queue</h4>
                          <span className="text-xs text-[#8696A0] tabular-nums">
                            {pendingReportsCount} pending
                          </span>
                        </div>
                        <div className="mt-3 divide-y divide-[#222E35]">
                          {reports.length === 0 ? (
                            <p className="text-xs text-[#8696A0] py-4">
                              No user reports filed yet.
                            </p>
                          ) : (
                            reports.slice(0, 3).map((rep) => (
                              <div key={rep.id} className="py-2.5">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-medium text-[#E9EDEF] truncate">
                                    {rep.targetType}: {rep.targetName}
                                  </span>
                                  <span
                                    className={`text-[11px] font-medium shrink-0 ${
                                      rep.status === 'Pending' ? 'text-amber-400' : 'text-[#25D366]'
                                    }`}
                                  >
                                    {rep.status}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#8696A0] truncate mt-0.5">
                                  {rep.reason}
                                </p>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectAdminSection('reports', 'reports_analytics')}
                        className="w-full h-9 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-xs font-semibold text-[#25D366] inline-flex items-center justify-center gap-1.5"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span>Open Reports</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* USER MANAGEMENT */}
          {section === 'users' && (
            <div className="space-y-4 max-w-6xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search real registered users..."
                      className="h-10 pl-10 pr-4 rounded-xl bg-[#111B21] border border-[#222E35] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                  </div>
                  {(['All', 'Active', 'Suspended', 'Banned'] as const).map((status) => {
                    const StatusIcon =
                      status === 'All'
                        ? Users
                        : status === 'Active'
                          ? UserCheck
                          : status === 'Suspended'
                            ? ShieldAlert
                            : Ban;
                    return (
                      <button
                        key={status}
                        type="button"
                        onClick={() => {
                          triggerClickAnim(`usr-flt:${status}`);
                          setUserStatusFilter(status);
                        }}
                        className={`nx-admin-press px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 ${
                          userStatusFilter === status
                            ? 'bg-[#25D366] text-[#0B141A] font-semibold'
                            : 'bg-[#111B21] border border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
                        } ${clickPulse.key === `usr-flt:${status}` ? 'nx-admin-click-pulse' : ''}`}
                      >
                        <StatusIcon className="w-3.5 h-3.5" />
                        <span>{status}</span>
                      </button>
                    );
                  })}
                </div>

                <span className="text-xs text-[#8696A0] tabular-nums">
                  {realOnlineUsers} online · {filteredUsers.length} shown
                </span>
              </div>

              <div className="rounded-2xl bg-[#111B21] border border-[#222E35] overflow-x-auto touch-pan-x overscroll-x-contain">
                <table className="w-full text-left border-collapse min-w-[680px]">
                  <thead>
                    <tr className="border-b border-[#222E35] text-xs text-[#8696A0]">
                      <th className="py-3.5 px-4 font-medium">User</th>
                      <th className="py-3.5 px-4 font-medium">Presence</th>
                      <th className="py-3.5 px-4 font-medium">Role</th>
                      <th className="py-3.5 px-4 font-medium">Status</th>
                      <th className="py-3.5 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#222E35]/70 text-sm">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-xs text-[#8696A0]">
                          No registered Firebase users match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers
                        .slice((userPage - 1) * USER_PAGE_SIZE, userPage * USER_PAGE_SIZE)
                        .map((u) => (
                        <tr
                          key={u.id}
                          onClick={() => setInspectedUser(u)}
                          className="hover:bg-[#202C33]/40 transition-colors cursor-pointer"
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <Avatar
                                name={u.name}
                                src={u.avatar}
                                color={u.avatarColor}
                                isOnline={Boolean(u.online)}
                                size="sm"
                              />
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-[#E9EDEF]">{u.name}</span>
                                  {u.verified && <VerifiedBadge size="xs" />}
                                </div>
                                <p className="text-xs text-[#8696A0]">
                                  {u.handle} · {u.joinedAt}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  u.online ? 'bg-[#25D366]' : 'bg-[#8696A0]'
                                }`}
                              />
                              <span className={u.online ? 'text-[#25D366] font-medium' : 'text-[#8696A0]'}>
                                {u.online ? 'Online' : u.lastActive}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-[#E9EDEF]">{u.role}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                                u.status === 'Active'
                                  ? 'text-[#25D366]'
                                  : u.status === 'Suspended'
                                    ? 'text-amber-400'
                                    : 'text-rose-400'
                              }`}
                            >
                              {u.status === 'Active' ? (
                                <UserCheck className="w-3.5 h-3.5" />
                              ) : u.status === 'Suspended' ? (
                                <ShieldAlert className="w-3.5 h-3.5" />
                              ) : (
                                <Ban className="w-3.5 h-3.5" />
                              )}
                              <span>{u.status}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setInspectedUser(u)}
                                className="nx-admin-press px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-medium text-[#53BDEB] inline-flex items-center gap-1"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Inspect</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingModerationConfirm({
                                    kind: 'user_verify',
                                    user: u,
                                    nextVerified: !u.verified,
                                  })
                                }
                                className="nx-admin-press px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-medium text-[#E9EDEF] inline-flex items-center gap-1"
                              >
                                <BadgeCheck className="w-3.5 h-3.5 text-[#25D366]" />
                                <span>{u.verified ? 'Unverify' : 'Verify'}</span>
                              </button>
                              {u.status === 'Active' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingModerationConfirm({
                                      kind: 'user_status',
                                      user: u,
                                      nextStatus: 'Suspended',
                                    })
                                  }
                                  className="nx-admin-press px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-xs font-medium text-amber-400 inline-flex items-center gap-1"
                                >
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  <span>Suspend</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleUserStatus(u.id, 'Active')}
                                  className="nx-admin-press px-2.5 py-1.5 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366]/25 text-xs font-medium text-[#25D366] inline-flex items-center gap-1"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Activate</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <SimplePaginationBar
                page={userPage}
                pageSize={USER_PAGE_SIZE}
                totalItems={filteredUsers.length}
                onPageChange={(nextPage) => {
                  setUserPage(nextPage);
                  mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                itemLabel="users"
              />
              {hasMoreUsers && onLoadMoreUsers && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingMoreUsers}
                    onClick={() => void onLoadMoreUsers()}
                    className="nx-admin-press px-5 py-2.5 rounded-full bg-[#111B21] hover:bg-[#202C33] border border-[#222E35] text-xs font-semibold text-[#E9EDEF] disabled:opacity-50 transition-colors inline-flex items-center gap-1.5"
                  >
                    {loadingMoreUsers ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25D366]" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-[#25D366]" />
                    )}
                    <span>{loadingMoreUsers ? 'Loading more users...' : `Load more users (showing ${users.length})`}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* VERIFICATION & BADGES */}
          {section === 'verification_badges' && (() => {
            const verifiedCount = users.filter((u) => u.verified).length;
            const unverifiedCount = users.length - verifiedCount;
            const q = badgeSearch.trim().toLowerCase();
            const badgeUsers = users.filter((u) => {
              if (badgeFilter === 'verified' && !u.verified) return false;
              if (badgeFilter === 'unverified' && u.verified) return false;
              if (!q) return true;
              return (
                u.name.toLowerCase().includes(q) ||
                u.handle.toLowerCase().includes(q) ||
                u.email.toLowerCase().includes(q) ||
                u.id.toLowerCase().includes(q)
              );
            });
            return (
              <div className="space-y-5 max-w-6xl">
                <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                        Verification &amp; Official Badges
                      </h2>
                      <p className="text-xs text-[#8696A0] mt-0.5">
                        Grant or revoke official verified account badges across profiles, search, chats, and Discover feeds.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#0B141A] border border-[#222E35] shrink-0">
                    <span className="text-xs font-semibold text-[#E9EDEF]">Badge Preview</span>
                    <VerifiedBadge size="sm" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
                    <p className="text-xs text-[#8696A0]">Verified Accounts</p>
                    <p className="text-2xl font-display font-bold text-[#25D366] mt-1 tabular-nums">
                      {verifiedCount}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
                    <p className="text-xs text-[#8696A0]">Standard / Unverified</p>
                    <p className="text-2xl font-display font-bold text-[#E9EDEF] mt-1 tabular-nums">
                      {unverifiedCount}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
                    <p className="text-xs text-[#8696A0]">Verification Rate</p>
                    <p className="text-2xl font-display font-bold text-[#53BDEB] mt-1 tabular-nums">
                      {users.length > 0 ? Math.round((verifiedCount / users.length) * 100) : 0}%
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={badgeSearch}
                        onChange={(e) => setBadgeSearch(e.target.value)}
                        placeholder="Search by name, @handle, or email..."
                        className="h-10 pl-10 pr-4 rounded-xl bg-[#111B21] border border-[#222E35] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                      />
                    </div>
                    {(['all', 'verified', 'unverified'] as const).map((mode) => {
                      const ModeIcon =
                        mode === 'all' ? Users : mode === 'verified' ? BadgeCheck : Shield;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            triggerClickAnim(`bdg-flt:${mode}`);
                            setBadgeFilter(mode);
                          }}
                          className={`nx-admin-press px-3 py-2 rounded-xl text-xs font-semibold capitalize inline-flex items-center gap-1.5 ${
                            badgeFilter === mode
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#111B21] border border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
                          } ${clickPulse.key === `bdg-flt:${mode}` ? 'nx-admin-click-pulse' : ''}`}
                        >
                          <ModeIcon className="w-3.5 h-3.5" />
                          <span>{mode}</span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-xs text-[#8696A0] tabular-nums">
                    {badgeUsers.length} matching accounts
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {badgeUsers.length === 0 ? (
                    <div className="md:col-span-2 rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
                      No accounts match the current verification filter.
                    </div>
                  ) : (
                    badgeUsers
                      .slice((badgePage - 1) * BADGE_PAGE_SIZE, badgePage * BADGE_PAGE_SIZE)
                      .map((u) => (
                      <div
                        key={u.id}
                        className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            name={u.name}
                            src={u.avatar}
                            color={u.avatarColor}
                            isOnline={Boolean(u.online)}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-sm font-semibold text-[#E9EDEF] truncate">{u.name}</p>
                              {u.verified && <VerifiedBadge size="xs" />}
                            </div>
                            <p className="text-xs text-[#8696A0] truncate">
                              {u.handle} · {u.role} · {u.status}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setInspectedUser(u)}
                            className="nx-admin-press px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-medium text-[#53BDEB] inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Inspect</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingModerationConfirm({
                                kind: 'user_verify',
                                user: u,
                                nextVerified: !u.verified,
                              })
                            }
                            className={`nx-admin-press px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                              u.verified
                                ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300'
                                : 'bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#25D366]'
                            }`}
                          >
                            {u.verified ? <Ban className="w-3.5 h-3.5" /> : <BadgeCheck className="w-3.5 h-3.5" />}
                            <span>{u.verified ? 'Revoke Badge' : 'Verify'}</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <SimplePaginationBar
                  page={badgePage}
                  pageSize={BADGE_PAGE_SIZE}
                  totalItems={badgeUsers.length}
                  onPageChange={(nextPage) => {
                    setBadgePage(nextPage);
                    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  itemLabel="accounts"
                />

                {/* Custom Profile Badges Manager */}
                <CollapsibleSection
                  id="admin-custom-badges"
                  variant="admin"
                  title="Custom Profile Badges Manager"
                  subtitle="Create custom role/achievement badges and assign them to any user's profile."
                  badge={`${customBadges.length} Badges`}
                  icon={<Sparkles className="w-4 h-4 text-[#25D366]" />}
                  defaultOpen={true}
                >
                  <div className="p-5 space-y-4">

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newBadgeLabel.trim() || customBadgeBusy) return;
                      setCustomBadgeBusy(true);
                      setCustomBadgeNotice(null);
                      try {
                        const id = `badge_${Date.now().toString(36)}`;
                        await adminSaveCustomBadge({
                          id,
                          emoji: newBadgeEmoji.trim() || '🌟',
                          label: newBadgeLabel.trim().slice(0, 28),
                          color: newBadgeColor || '#25D366',
                          description: newBadgeDesc.trim().slice(0, 120),
                          active: true,
                        });
                        setNewBadgeLabel('');
                        setNewBadgeDesc('');
                        setCustomBadgeNotice('Custom badge created.');
                      } catch (err) {
                        setCustomBadgeNotice(
                          err instanceof Error ? err.message : 'Failed to create badge.'
                        );
                      } finally {
                        setCustomBadgeBusy(false);
                      }
                    }}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
                  >
                    <input
                      type="text"
                      maxLength={4}
                      value={newBadgeEmoji}
                      onChange={(e) => setNewBadgeEmoji(e.target.value)}
                      placeholder="Emoji"
                      aria-label="Badge emoji"
                      className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-center text-[#E9EDEF]"
                    />
                    <input
                      type="text"
                      maxLength={28}
                      required
                      value={newBadgeLabel}
                      onChange={(e) => setNewBadgeLabel(e.target.value)}
                      placeholder="Badge title (e.g. Early Supporter)"
                      className="sm:col-span-4 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                    />
                    <input
                      type="text"
                      maxLength={100}
                      value={newBadgeDesc}
                      onChange={(e) => setNewBadgeDesc(e.target.value)}
                      placeholder="Short description..."
                      className="sm:col-span-3 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                    />
                    <input
                      type="color"
                      value={newBadgeColor}
                      onChange={(e) => setNewBadgeColor(e.target.value)}
                      aria-label="Badge color"
                      className="sm:col-span-1 h-10 w-full p-1 rounded-xl bg-[#202C33] border border-[#2A3942]"
                    />
                    <button
                      type="submit"
                      disabled={customBadgeBusy || !newBadgeLabel.trim()}
                      className="nx-admin-press sm:col-span-2 h-10 px-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      {customBadgeBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>{customBadgeBusy ? 'Adding...' : 'Create'}</span>
                    </button>
                  </form>

                  {customBadges.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {customBadges.map((b) => (
                        <div
                          key={b.id}
                          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold"
                          style={{
                            backgroundColor: `${b.color || '#25D366'}18`,
                            borderColor: `${b.color || '#25D366'}45`,
                            color: b.color || '#25D366',
                          }}
                        >
                          <span>{b.emoji}</span>
                          <span>{b.label}</span>
                          <button
                            type="button"
                            onClick={() => void adminDeleteCustomBadge(b.id)}
                            aria-label={`Delete badge ${b.label}`}
                            className="p-0.5 rounded-full hover:bg-black/20 text-rose-400"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {customBadges.length > 0 && users.length > 0 && (
                    <div className="pt-3 border-t border-[#222E35] space-y-2.5">
                      <p className="text-xs font-semibold text-[#E9EDEF]">
                        Assign Badges to User
                      </p>
                      <select
                        value={assignBadgeTargetUid}
                        onChange={(e) => setAssignBadgeTargetUid(e.target.value)}
                        className="w-full sm:max-w-sm h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                      >
                        <option value="">Select user account...</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.handle})
                          </option>
                        ))}
                      </select>

                      {assignBadgeTargetUid && (
                        <div className="flex flex-wrap items-center gap-2">
                          {customBadges.map((b) => {
                            const active = assignUserBadgeIds.includes(b.id);
                            return (
                              <button
                                key={b.id}
                                type="button"
                                disabled={assignBadgeSaving}
                                onClick={async () => {
                                  if (!effectiveAdminUid) return;
                                  setAssignBadgeSaving(true);
                                  const nextIds = active
                                    ? assignUserBadgeIds.filter((id) => id !== b.id)
                                    : [...assignUserBadgeIds, b.id];
                                  try {
                                    await adminAssignBadgesToUser(
                                      assignBadgeTargetUid,
                                      nextIds,
                                      effectiveAdminUid
                                    );
                                    setAssignUserBadgeIds(nextIds);
                                    setCustomBadgeNotice('User badges updated.');
                                  } finally {
                                    setAssignBadgeSaving(false);
                                  }
                                }}
                                className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                                  active
                                    ? 'bg-[#25D366]/20 border-[#25D366] text-[#25D366]'
                                    : 'bg-[#0B141A] border-[#222E35] text-[#8696A0]'
                                }`}
                              >
                                <span>{b.emoji}</span>
                                <span>{b.label}</span>
                                {active && <Check className="w-3.5 h-3.5" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {customBadgeNotice && (
                    <p className="text-xs text-[#25D366]">{customBadgeNotice}</p>
                  )}
                  </div>
                </CollapsibleSection>
              </div>
            );
          })()}

          {/* VIDEO MANAGEMENT */}
          {section === 'videos' && (
            <div className="space-y-5 max-w-6xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-display font-bold">TikTok Video Management</h2>
                  <p className="text-xs text-[#8696A0]">
                    Paste any TikTok video URL to automatically fetch details and publish directly to the live feed.
                  </p>
                </div>
                <span className="text-xs font-mono text-[#25D366] tabular-nums shrink-0">
                  {videos.filter((v) => v.status === 'published').length} Published ·{' '}
                  {videos.filter((v) => v.status === 'hidden').length} Hidden · {videos.length} Total
                </span>
              </div>

              {/* URL-Only Quick Add & Publish Form */}
              <form
                onSubmit={handlePublishTikTokUrl}
                className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-[#E9EDEF]">
                  <Link2 className="w-4 h-4 text-[#25D366]" />
                  <span>Add TikTok Video via URL</span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <input
                      type="url"
                      value={tikTokUrlInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTikTokUrlInput(val);
                        setTikTokError('');
                        if (!val.trim()) setTikTokPreview(null);
                      }}
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData('text').trim();
                        if (pasted) {
                          window.setTimeout(() => {
                            void handleFetchTikTokPreview(pasted);
                          }, 80);
                        }
                      }}
                      placeholder="https://www.tiktok.com/@username/video/73..."
                      className="w-full h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleFetchTikTokPreview()}
                    disabled={tikTokFetching || !tikTokUrlInput.trim()}
                    className="h-11 px-4 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    {tikTokFetching ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
                    ) : (
                      <RefreshCw className="w-4 h-4 text-[#25D366]" />
                    )}
                    <span>Fetch Video</span>
                  </button>
                  <button
                    type="submit"
                    disabled={tikTokPublishing || !tikTokUrlInput.trim()}
                    className="h-11 px-5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0 transition-colors"
                  >
                    {tikTokPublishing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Publishing...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4" />
                        <span>Publish</span>
                      </>
                    )}
                  </button>
                </div>

                {tikTokError && (
                  <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3.5 py-2.5">
                    {tikTokError}
                  </p>
                )}

                {tikTokSuccess && (
                  <p className="text-xs text-[#25D366] bg-[#25D366]/10 border border-[#25D366]/20 rounded-xl px-3.5 py-2.5 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{tikTokSuccess}</span>
                  </p>
                )}

                {tikTokPreview && (
                  <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3.5 flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                    <div className="w-24 h-32 rounded-xl overflow-hidden bg-[#202C33] shrink-0 flex items-center justify-center relative">
                      {tikTokPreview.posterUrl ? (
                        <img
                          src={tikTokPreview.posterUrl}
                          alt={tikTokPreview.caption}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Clapperboard className="w-7 h-7 text-[#25D366]" />
                      )}
                      <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[10px] text-center font-semibold px-1.5 py-0.5 rounded bg-black/75 text-[#25D366]">
                        {tikTokPreview.embeddable ? 'Embed Ready' : 'External Link'}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#25D366]">
                          {tikTokPreview.creatorHandle}
                        </span>
                        <span className="text-xs text-[#8696A0]">· {tikTokPreview.creatorName}</span>
                      </div>
                      <p className="text-sm text-[#E9EDEF] line-clamp-2">{tikTokPreview.caption}</p>
                      <p className="text-xs text-[#8696A0] truncate">
                        {tikTokPreview.embeddable
                          ? `Official TikTok Player ID: ${tikTokPreview.tikTokVideoId || 'Direct Stream'}`
                          : 'Could not extract a playable video ID — feed will display an inline playback error.'}
                      </p>
                    </div>
                  </div>
                )}
              </form>

              {/* Video Grid */}
              {videos.length === 0 ? (
                <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-10 text-center space-y-2">
                  <Clapperboard className="w-9 h-9 text-[#25D366] mx-auto" />
                  <p className="text-sm font-semibold text-[#E9EDEF]">No videos added yet</p>
                  <p className="text-xs text-[#8696A0]">
                    Paste a TikTok video link above and click Publish to add it to Firebase.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {videos.map((video) => {
                    const isPreviewOpen = previewVideoId === video.id;
                    const isDirect = Boolean(video.embedUrl && isDirectVideoFileUrl(video.embedUrl));
                    const officialSrc = isDirect
                      ? ''
                      : getOfficialTikTokPlayerSrc(video, { autoplay: true, muted: false });
                    const canPreview = Boolean(isDirect ? video.embedUrl : officialSrc);
                    return (
                      <div
                        key={video.id}
                        className="rounded-2xl bg-[#111B21] border border-[#222E35] overflow-hidden flex flex-col"
                      >
                        <div className="relative h-64 bg-black overflow-hidden">
                          {isPreviewOpen && canPreview ? (
                            isDirect && video.embedUrl ? (
                              <video
                                src={video.embedUrl}
                                poster={video.posterUrl}
                                controls
                                autoPlay
                                playsInline
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <iframe
                                src={officialSrc}
                                title={video.caption}
                                allow="autoplay; encrypted-media; picture-in-picture"
                                sandbox="allow-scripts allow-same-origin allow-presentation"
                                referrerPolicy="strict-origin-when-cross-origin"
                                className="w-full h-full border-0"
                              />
                            )
                          ) : (
                            <>
                              {video.posterUrl ? (
                                <img
                                  src={video.posterUrl}
                                  alt={video.caption}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover opacity-85"
                                />
                              ) : (
                                <div
                                  className={`w-full h-full bg-gradient-to-br ${video.accentGradient} flex items-center justify-center`}
                                >
                                  <Clapperboard className="w-10 h-10 text-white/30" />
                                </div>
                              )}
                              <div className="absolute inset-0 bg-gradient-to-t from-[#111B21] via-transparent to-black/45" />
                            </>
                          )}

                          <div className="absolute top-3 left-3 flex items-center gap-1.5">
                            {canPreview && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewVideoId(isPreviewOpen ? null : video.id)
                                }
                                className="px-2.5 py-1 rounded-full bg-black/75 hover:bg-black text-white text-[11px] font-semibold flex items-center gap-1"
                              >
                                <Play className="w-3 h-3 text-[#25D366] fill-current" />
                                <span>{isPreviewOpen ? 'Close Preview' : 'Play Preview'}</span>
                              </button>
                            )}
                          </div>

                          <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/70 text-xs font-medium flex items-center gap-1.5">
                            <Eye className="w-3.5 h-3.5 text-[#25D366]" />
                            <span className="tabular-nums">{video.views}</span>
                          </div>
                        </div>

                        <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#25D366] truncate">
                                {video.creatorHandle}
                              </span>
                              <span
                                className={`text-xs font-semibold capitalize shrink-0 ${
                                  video.status === 'published'
                                    ? 'text-[#25D366]'
                                    : video.status === 'hidden'
                                      ? 'text-[#8696A0]'
                                      : video.status === 'flagged'
                                        ? 'text-amber-400'
                                        : 'text-rose-400'
                                }`}
                              >
                                {video.status}
                              </span>
                            </div>
                            <p className="text-sm font-medium text-[#E9EDEF] line-clamp-2 mt-1">
                              {video.caption}
                            </p>
                            {video.videoUrl && (
                              <p className="text-[11px] text-[#8696A0] truncate mt-1 font-mono">
                                {video.videoUrl}
                              </p>
                            )}
                            <p className="text-xs text-[#8696A0] mt-1 tabular-nums">
                              {video.likes.toLocaleString()} likes · {video.comments.length} comments
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#222E35]">
                            {video.status !== 'published' ? (
                              <button
                                type="button"
                                onClick={() => void handleSetVideoStatus(video.id, 'published')}
                                className="py-2 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#25D366] text-xs font-semibold flex items-center justify-center gap-1"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Publish</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleSetVideoStatus(video.id, 'hidden')}
                                className="py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 text-xs font-semibold flex items-center justify-center gap-1"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Hide</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => openEditVideoModal(video)}
                              className="py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-1"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>

                            {confirmDeleteVideoId === video.id ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteVideo(video.id)}
                                  className="py-2 rounded-xl bg-rose-500 text-white text-xs font-semibold"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteVideoId(null)}
                                  className="py-2 rounded-xl bg-[#202C33] text-[#8696A0] text-xs font-semibold"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteVideoId(video.id)}
                                className="col-span-2 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-semibold flex items-center justify-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete Video</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* REPORTS */}
          {section === 'reports' && (
            <div className="space-y-3 max-w-5xl">
              {reports.length === 0 ? (
                <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-10 text-center space-y-2">
                  <Flag className="w-9 h-9 text-[#25D366] mx-auto" />
                  <p className="text-sm font-semibold text-[#E9EDEF]">No reports in queue</p>
                  <p className="text-xs text-[#8696A0]">
                    User-submitted reports for chats, stories, or profiles will appear here in real time.
                  </p>
                </div>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        <span
                          className={`font-semibold ${
                            rep.severity === 'High'
                              ? 'text-rose-400'
                              : rep.severity === 'Medium'
                                ? 'text-amber-400'
                                : 'text-[#53BDEB]'
                          }`}
                        >
                          {rep.severity} Priority
                        </span>
                        <span className="text-[#8696A0]">·</span>
                        <span className="text-[#E9EDEF] font-medium">
                          {rep.targetType}: {rep.targetName}
                        </span>
                        <span className="text-[#8696A0]">·</span>
                        <span className="text-[#8696A0]">{rep.createdAt}</span>
                      </div>
                      <p className="text-sm text-[#E9EDEF]">{rep.reason}</p>
                      {rep.targetPreview && (
                        <div className="rounded-lg bg-[#0B141A] border border-[#222E35] px-3 py-1.5 text-xs text-[#8696A0] line-clamp-2">
                          “{rep.targetPreview}”
                        </div>
                      )}
                      <p className="text-xs text-[#8696A0]">Reported by {rep.reporterHandle}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {rep.status === 'Pending' ? (
                        <>
                          {rep.targetType === 'Post' && rep.targetId && (
                            <button
                              type="button"
                              disabled={busyReportId === rep.id}
                              onClick={async () => {
                                setBusyReportId(rep.id);
                                try {
                                  await setDiscoverPostModerationStatus(rep.targetId!, 'hidden');
                                  await handleReportAction(rep.id, 'Resolved');
                                  void auditLog(
                                    'DISCOVER_REPORT_POST_HIDDEN',
                                    rep.targetId!,
                                    `Hidden reported post "${rep.targetName}"`
                                  );
                                } catch (err) {
                                  showSupportToast(
                                    err instanceof Error ? err.message : 'Unable to hide reported post.',
                                    true
                                  );
                                } finally {
                                  setBusyReportId(null);
                                }
                              }}
                              className="nx-admin-press px-3 py-2 rounded-xl bg-amber-500/20 text-amber-300 text-xs font-semibold hover:bg-amber-500/30 disabled:opacity-50 inline-flex items-center gap-1.5"
                            >
                              <EyeOff className="w-3.5 h-3.5" />
                              <span>{busyReportId === rep.id ? 'Processing...' : 'Hide Post & Resolve'}</span>
                            </button>
                          )}
                          {(rep.targetType === 'Reel' || rep.targetType === 'Video') && rep.targetId && (
                            <button
                              type="button"
                              disabled={busyReportId === rep.id}
                              onClick={async () => {
                                setBusyReportId(rep.id);
                                try {
                                  await updateDiscoverVideoAdmin(rep.targetId!, { status: 'hidden' });
                                  await handleReportAction(rep.id, 'Resolved');
                                  void auditLog(
                                    'DISCOVER_REPORT_REEL_HIDDEN',
                                    rep.targetId!,
                                    `Hidden reported reel "${rep.targetName}"`
                                  );
                                } catch (err) {
                                  showSupportToast(
                                    err instanceof Error ? err.message : 'Unable to hide reported reel.',
                                    true
                                  );
                                } finally {
                                  setBusyReportId(null);
                                }
                              }}
                              className="nx-admin-press px-3 py-2 rounded-xl bg-amber-500/20 text-amber-300 text-xs font-semibold hover:bg-amber-500/30 disabled:opacity-50 inline-flex items-center gap-1.5"
                            >
                              <EyeOff className="w-3.5 h-3.5" />
                              <span>{busyReportId === rep.id ? 'Processing...' : 'Hide Reel & Resolve'}</span>
                            </button>
                          )}
                          {rep.targetType === 'Comment' && rep.targetId && rep.targetParentId && (
                            <button
                              type="button"
                              disabled={busyReportId === rep.id}
                              onClick={async () => {
                                setBusyReportId(rep.id);
                                try {
                                  if (rep.targetKind === 'video') {
                                    await deleteVideoComment(rep.targetParentId!, rep.targetId!);
                                  } else {
                                    await deletePostComment(rep.targetParentId!, rep.targetId!);
                                  }
                                  await handleReportAction(rep.id, 'Resolved');
                                  void auditLog(
                                    'DISCOVER_REPORT_COMMENT_DELETED',
                                    `${rep.targetParentId}/${rep.targetId}`,
                                    `Deleted reported comment "${rep.targetName}"`
                                  );
                                } catch (err) {
                                  showSupportToast(
                                    err instanceof Error ? err.message : 'Unable to delete reported comment.',
                                    true
                                  );
                                } finally {
                                  setBusyReportId(null);
                                }
                              }}
                              className="nx-admin-press px-3 py-2 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-semibold hover:bg-rose-500/30 disabled:opacity-50 inline-flex items-center gap-1.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{busyReportId === rep.id ? 'Processing...' : 'Delete Comment & Resolve'}</span>
                            </button>
                          )}
                          {rep.targetType === 'Community' && rep.targetId && (
                            <button
                              type="button"
                              disabled={busyReportId === rep.id}
                              onClick={async () => {
                                setBusyReportId(rep.id);
                                try {
                                  await setCommunitySuspendedInFirestore(rep.targetId!, true);
                                  await handleReportAction(rep.id, 'Resolved');
                                  void auditLog(
                                    'DISCOVER_REPORT_COMMUNITY_SUSPENDED',
                                    rep.targetId!,
                                    `Suspended reported community "${rep.targetName}"`
                                  );
                                } catch (err) {
                                  showSupportToast(
                                    err instanceof Error ? err.message : 'Unable to suspend community.',
                                    true
                                  );
                                } finally {
                                  setBusyReportId(null);
                                }
                              }}
                              className="nx-admin-press px-3 py-2 rounded-xl bg-amber-500/20 text-amber-300 text-xs font-semibold hover:bg-amber-500/30 disabled:opacity-50 inline-flex items-center gap-1.5"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>{busyReportId === rep.id ? 'Processing...' : 'Suspend Community & Resolve'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyReportId === rep.id}
                            onClick={() => void handleReportAction(rep.id, 'Resolved')}
                            className="nx-admin-press px-3.5 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] disabled:opacity-50 inline-flex items-center gap-1.5"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{busyReportId === rep.id ? 'Saving...' : 'Resolve'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyReportId === rep.id}
                            onClick={() => void handleReportAction(rep.id, 'Dismissed')}
                            className="nx-admin-press px-3.5 py-2 rounded-xl bg-[#202C33] text-[#E9EDEF] text-xs font-medium hover:bg-[#2A3942] disabled:opacity-50 inline-flex items-center gap-1.5"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>{busyReportId === rep.id ? 'Saving...' : 'Dismiss'}</span>
                          </button>
                        </>
                      ) : (
                        <span className="text-xs font-semibold text-[#25D366] px-3 py-1.5 rounded-xl bg-[#25D366]/10">
                          {rep.status}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* WELCOME NOTICE POPUP */}
          {section === 'welcome_notice' && (
            <WelcomeNoticePanel
              notice={welcomeNotice}
              appName={branding.appName}
              logoUrl={branding.logoUrl}
              currentUid={effectiveAdminUid}
              onSaveNotice={async (next) => {
                await saveWelcomeNoticeToFirestore(next, effectiveAdminEmail);
                void auditLog(
                  'save_welcome_notice',
                  'app_config/welcome_notice',
                  `enabled=${next.enabled}, v${next.version}, title="${next.title.slice(0, 40)}"`
                ).catch(() => {});
              }}
            />
          )}

          {/* NOTIFICATIONS & ANNOUNCEMENTS */}
          {section === 'notifications_admin' && (
            <div className="space-y-6 max-w-6xl">
              <div className="rounded-2xl bg-[#111B21] border border-[#25D366]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#E9EDEF]">Animated Welcome Notice Popup</p>
                    <p className="text-xs text-[#8696A0]">
                      Configure an animated popup modal shown to users when opening the app.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('welcome_notice')}
                  className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold shrink-0"
                >
                  Open Welcome Notice Popup
                </button>
              </div>

              <SmartNotificationPanel
                users={users}
                notifications={smartNotifications}
                adminUid={effectiveAdminUid}
                adminEmail={effectiveAdminEmail}
                onAuditLog={auditLog}
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleCreateAnnouncement}
                className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4 h-fit"
              >
                <h2 className="text-base font-display font-bold">Broadcast Global Notification</h2>
                <p className="text-xs text-[#8696A0]">
                  Active announcements display inside the Chats tab banner when Maintenance Mode is off.
                </p>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1.5">Title</label>
                  <input
                    type="text"
                    required
                    value={newAnnTitle}
                    onChange={(e) => setNewAnnTitle(e.target.value)}
                    placeholder="e.g. Community Polls Released"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1.5">Message</label>
                  <textarea
                    rows={3}
                    required
                    value={newAnnMsg}
                    onChange={(e) => setNewAnnMsg(e.target.value)}
                    placeholder="Write announcement details..."
                    className="w-full p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1.5">Type</label>
                  <select
                    value={newAnnType}
                    onChange={(e) => setNewAnnType(e.target.value as Announcement['type'])}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                  >
                    <option value="info">Information</option>
                    <option value="update">Feature Update</option>
                    <option value="maintenance">Maintenance Notice</option>
                  </select>
                </div>

                <button
                  type="submit"
                  className="w-full h-11 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-semibold transition-colors"
                >
                  Publish Announcement
                </button>
              </form>

              <div className="space-y-3">
                {announcements.map((ann) => (
                  <div
                    key={ann.id}
                    className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#E9EDEF]">{ann.title}</p>
                        <p className="text-xs text-[#8696A0] mt-0.5">{ann.createdAt}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const prevAnnouncements = announcements;
                            const nextActive = !ann.active;
                            onUpdateAnnouncements(
                              announcements.map((a) =>
                                a.id === ann.id ? { ...a, active: nextActive } : a
                              )
                            );
                            if (onToggleAnnouncement) {
                              try {
                                await onToggleAnnouncement(ann.id, nextActive);
                                showSupportToast(
                                  `Announcement ${nextActive ? 'activated' : 'deactivated'}.`,
                                  false
                                );
                              } catch (err) {
                                onUpdateAnnouncements(prevAnnouncements);
                                showSupportToast(
                                  err instanceof Error ? err.message : 'Failed to toggle announcement.',
                                  true
                                );
                              }
                            }
                          }}
                          className={`px-3 py-1 rounded-full text-xs font-semibold ${
                            ann.active
                              ? 'bg-[#25D366]/15 text-[#25D366]'
                              : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {ann.active ? 'Active' : 'Inactive'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingModerationConfirm({
                              kind: 'delete_announcement',
                              announcement: ann,
                            })
                          }
                          aria-label="Delete announcement"
                          className="p-1.5 rounded-lg text-[#8696A0] hover:text-rose-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-[#E9EDEF]/85 leading-relaxed">{ann.message}</p>
                  </div>
                ))}
              </div>
              </div>
            </div>
          )}

          {/* NEXUS DISCOVER MODERATION */}
          {section === 'discover_admin' && (
            <DiscoverAdminPanel
              discoverEnabled={
                systemConfig.enableDiscoverTab !== false &&
                featureFlags.social.discover?.state !== 'disabled' &&
                branding.enabledModules.discover !== false
              }
              moduleConfig={discoverModuleConfig}
              onSaveModuleConfig={onSaveDiscoverModuleConfig}
              onToggleDiscoverGlobal={async (enabled) => {
                const nextConfig: SystemConfig = {
                  ...systemConfig,
                  enableDiscoverTab: enabled,
                };
                onUpdateSystemConfig(nextConfig, !onSaveSystemConfig);
                if (onSaveSystemConfig) await onSaveSystemConfig(nextConfig);
                const nextFlags: FeatureFlagsConfig = {
                  ...featureFlags,
                  social: {
                    ...featureFlags.social,
                    discover: {
                      ...featureFlags.social.discover,
                      state: enabled ? 'enabled' : 'disabled',
                      visibility: enabled ? 'visible' : 'hidden',
                    },
                  },
                };
                await saveFeatureFlagsToFirestore(nextFlags);
                const nextBranding: AppBrandingConfig = {
                  ...branding,
                  enabledModules: {
                    ...branding.enabledModules,
                    discover: enabled,
                  },
                };
                await saveAppBrandingToFirestore(nextBranding);
              }}
              communities={communities}
              reports={reports}
              onResolveReport={handleReportAction}
              onUpdateUserModeration={async (uid, patch) => {
                await upsertUserModeration(uid, patch);
                const nextUsers = users.map((u) =>
                  u.id === uid
                    ? { ...u, status: patch.status, verified: patch.verified, role: patch.role }
                    : u
                );
                onUpdateUsers(nextUsers);
              }}
              onAuditLog={(action, target, details) => {
                void auditLog(action, target, details).catch(() => {});
              }}
            />
          )}

          {/* ANALYTICS DASHBOARD */}
          {section === 'analytics' && (
            <AnalyticsDashboardPanel
              users={users}
              liveStats={liveStats}
              communities={communities}
              videos={videos}
              reports={reports}
              feedbackList={feedbackList}
              onRefreshStats={onRefreshStats}
            />
          )}

          {/* GRANULAR 35-FEATURE & CUSTOM FEATURE MANAGEMENT */}
          {section === 'features' && (
            <FeatureManagementPanel
              flags={featureFlags}
              customFeatures={customFeatures}
              customPages={customPages}
              users={users}
              adminUid={effectiveAdminUid}
              canManageFeatures={currentPerms.manageFeatures}
              onAuditLog={auditLog}
              onSaveFlags={async (next) => {
                await new Promise<void>((resolve, reject) => {
                  requireRecentReauth(
                    'Update Global 35-Feature Controls',
                    async () => {
                      try {
                        await saveFeatureFlagsToFirestore(next);
                        await auditLog('update_features', 'app_config/features', 'Saved updated 35-feature flags & limits');
                        resolve();
                      } catch (err) {
                        reject(err);
                      }
                    },
                    () => reject(new Error('Reauthentication cancelled.'))
                  );
                });
              }}
            />
          )}

          {/* DYNAMIC UI & CUSTOM PAGES */}
          {section === 'dynamic_ui' && (
            <DynamicUiManagementPanel
              config={dynamicUiConfig}
              items={dynamicUiItems}
              customPages={customPages}
              adminUid={effectiveAdminUid}
              canManage={currentPerms.manageFeatures || currentRole === 'super_admin'}
              onAuditLog={auditLog}
            />
          )}

          {/* USER FEEDBACK, BUG REPORTS & SUGGESTIONS */}
          {section === 'feedback_center' && (
            <FeedbackCenterPanel
              feedbackList={feedbackList}
              adminUid={effectiveAdminUid}
              adminEmail={effectiveAdminEmail}
              onAuditLog={auditLog}
            />
          )}

          {/* GOVERNANCE MODULES */}
          {(section === 'security_center' ||
            section === 'admin_management' ||
            section === 'roles_permissions' ||
            section === 'activity_logs' ||
            section === 'auth_settings' ||
            section === 'customization') && (
            <AdminGovernancePanels
              mode={section}
              currentUid={effectiveAdminUid}
              currentEmail={effectiveAdminEmail}
              currentDisplayName={currentAdmin?.displayName || 'Administrator'}
              currentRole={currentRole}
              superAdminUid={superAdminStatus?.superAdminUid}
              superAdminEmail={superAdminStatus?.superAdminEmail}
              adminMembers={adminMembers}
              adminInvites={adminInvites}
              roleMatrix={roleMatrix}
              activityLogs={activityLogs}
              loginAttempts={loginAttempts}
              systemConfig={systemConfig}
              branding={branding}
              onCreateInvite={async (targetEmail, role) => {
                const inv = await createAdminInvite({
                  targetEmail,
                  role,
                  createdByUid: effectiveAdminUid,
                });
                await auditLog('create_admin_invite', targetEmail, `Issued ${role} invite ${inv.id}`);
                return inv;
              }}
              onDeleteInvite={async (id) => {
                await deleteAdminInvite(id);
                await auditLog('delete_admin_invite', id, 'Revoked admin invite token');
              }}
              onUpdateAdminMember={async (uid, patch) => {
                await new Promise<void>((resolve, reject) => {
                  requireRecentReauth(
                    `Update Admin Role/Status for ${uid.slice(0, 8)}`,
                    async () => {
                      try {
                        await updateAdminMember(uid, patch);
                        await auditLog('update_admin_member', uid, JSON.stringify(patch));
                        resolve();
                      } catch (err) {
                        reject(err);
                      }
                    },
                    () => reject(new Error('Reauthentication cancelled.'))
                  );
                });
              }}
              onDeleteAdminMember={async (uid) => {
                await new Promise<void>((resolve, reject) => {
                  requireRecentReauth(
                    `Remove Admin ${uid.slice(0, 8)}`,
                    async () => {
                      try {
                        await deleteAdminMember(uid);
                        await auditLog('remove_admin_member', uid, 'Revoked admin access permanently');
                        resolve();
                      } catch (err) {
                        reject(err);
                      }
                    },
                    () => reject(new Error('Reauthentication cancelled.'))
                  );
                });
              }}
              onSaveRoleMatrix={async (next) => {
                await saveAdminRoleMatrixToFirestore(next);
                await auditLog('save_role_matrix', 'app_config/roles', 'Updated RBAC permissions matrix');
              }}
              onSaveSystemConfig={async (next) => {
                onUpdateSystemConfig(next, !onSaveSystemConfig);
                if (onSaveSystemConfig) await onSaveSystemConfig(next);
                await auditLog('save_auth_settings', 'app_config/system', 'Updated authentication & timeout policies');
              }}
              onSaveBranding={async (next) => {
                await saveAppBrandingToFirestore(next);
                if (next.appName && next.appName.trim() !== systemConfig.appName) {
                  const nextSys: SystemConfig = {
                    ...systemConfig,
                    appName: next.appName.trim().slice(0, 60),
                  };
                  onUpdateSystemConfig(nextSys, true);
                  if (onSaveSystemConfig) await onSaveSystemConfig(nextSys);
                }
                await auditLog('save_branding', 'app_config/branding', `Updated branding (${next.appName})`);
              }}
            />
          )}

          {section === 'security_center' && (
            <AdminSecurityFirewallPanel
              isSuperAdmin={isSuperAdmin}
              onAuditLog={auditLog}
            />
          )}

          {section === 'ai360_safety' && (
            <Ai360SafetyModerationPanel
              isSuperAdmin={isSuperAdmin}
              onAuditLog={auditLog}
            />
          )}

          {section === 'ai360_control' && (
            <Ai360ControlCenterPanel
              isSuperAdmin={isSuperAdmin}
              onAuditLog={auditLog}
            />
          )}

          {/* QR CONNECT & OFFICIAL QR CODES */}
          {section === 'qr_admin' && (
            <QrAdminPanel
              adminUid={effectiveAdminUid}
              users={users}
              communities={communities}
              onAuditLog={auditLog}
            />
          )}

          {/* NEXUS NAME DROP PRO */}
          {section === 'namedrop_admin' && (
            <NameDropAdminPanel
              onAuditLog={(action, target, meta) => {
                void auditLog(action, target, meta || '');
              }}
            />
          )}

          {/* NEXUS MARKETPLACE PRO */}
          {section === 'marketplace_admin' && (
            <MarketplaceAdminPanel
              onAuditLog={(action, target, meta) => {
                void auditLog(action, target, meta || '');
              }}
            />
          )}

          {/* APP SPLASH SCREEN CONTROLS */}
          {section === 'splash_controls' && (
            <SplashScreenControlsPanel
              systemConfig={systemConfig}
              onSaveSystemConfig={async (nextConfig) => {
                onUpdateSystemConfig(nextConfig, false);
                if (onSaveSystemConfig) {
                  await onSaveSystemConfig(nextConfig);
                } else {
                  onUpdateSystemConfig(nextConfig, true);
                }
              }}
              onAuditLog={auditLog}
            />
          )}

          {/* APP BRANDING MANAGEMENT */}
          {section === 'branding_identity' && (
            <AppBrandingManagementPanel
              branding={branding}
              systemConfig={systemConfig}
              animationConfig={animationConfig || DEFAULT_APP_ANIMATION_CONFIG}
              onSaveAnimationConfig={onSaveAnimationConfig}
              onSaveSystemConfig={async (nextConfig) => {
                onUpdateSystemConfig(nextConfig, false);
                if (onSaveSystemConfig) {
                  await onSaveSystemConfig(nextConfig);
                } else {
                  onUpdateSystemConfig(nextConfig, true);
                }
              }}
              onAuditLog={auditLog}
            />
          )}

          {/* DEDICATED LOADING & ANYTHING ANIMATION CONTROL PANEL */}
          {section === 'background_animations' && (
            <BackgroundAnimationPanel
              animationConfig={animationConfig || DEFAULT_APP_ANIMATION_CONFIG}
              branding={branding}
              systemConfig={systemConfig}
              onSaveSystemConfig={async (nextConfig) => {
                if (!canManageAnimations) {
                  showSupportToast('You do not have animation management permission.', true);
                  return;
                }
                onUpdateSystemConfig(nextConfig, false);
                if (onSaveSystemConfig) {
                  await onSaveSystemConfig(nextConfig);
                } else {
                  onUpdateSystemConfig(nextConfig, true);
                }
              }}
              onSaveAnimationConfig={async (nextAnim) => {
                if (!canManageAnimations) {
                  showSupportToast('You do not have animation management permission.', true);
                  return;
                }
                if (onSaveAnimationConfig) {
                  await onSaveAnimationConfig(nextAnim);
                } else {
                  await saveBrandingAnimationsConfig(nextAnim);
                }
              }}
              onAuditLog={auditLog}
            />
          )}

          {/* DEDICATED WHATSAPP-STYLE CHAT LIST ANIMATION CONTROL PANEL */}
          {section === 'chat_list_animations' && (
            <ChatListAnimationPanel
              chatListConfig={animationConfig?.chatListAnimations}
              onSave={async (nextChatAnim) => {
                if (!canManageAnimations) {
                  showSupportToast('You do not have animation management permission.', true);
                  return;
                }
                const nextAnim: AppAnimationConfig = {
                  ...(animationConfig || DEFAULT_APP_ANIMATION_CONFIG),
                  chatListAnimations: nextChatAnim,
                };
                if (onSaveAnimationConfig) {
                  await onSaveAnimationConfig(nextAnim);
                } else {
                  await saveBrandingAnimationsConfig(nextAnim);
                }
              }}
              onAuditLog={auditLog}
            />
          )}

          {/* APP AUDIO CONTROLS */}
          {section === 'audio_controls' && (
            <div className="max-w-3xl space-y-5">
              <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                      <Music className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-display font-bold">App Audio Controls</h2>
                      <p className="text-xs text-[#8696A0]">
                        Configure background music URL, auto-play on user app session start, and global playback volume.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audioAutoPlayDraft}
                    onClick={() => {
                      triggerClickAnim('aud:autoplay');
                      setAudioAutoPlayDraft((prev) => !prev);
                    }}
                    className={`nx-admin-press px-4 py-2 rounded-full text-xs font-semibold transition-colors shrink-0 inline-flex items-center gap-1.5 ${
                      audioAutoPlayDraft
                        ? 'bg-[#25D366] text-[#0B141A]'
                        : 'bg-[#202C33] text-[#E9EDEF] border border-[#2A3942]'
                    } ${clickPulse.key === 'aud:autoplay' ? 'nx-admin-click-pulse' : ''}`}
                  >
                    <Music className={`w-3.5 h-3.5 ${clickPulse.key === 'aud:autoplay' ? 'nx-admin-logo-pop' : ''}`} />
                    <span>{audioAutoPlayDraft ? 'Auto-play: ON' : 'Auto-play: OFF'}</span>
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                    Background Audio Track URL (MP3 / WAV / OGG)
                  </label>
                  <input
                    type="url"
                    value={audioUrlDraft}
                    onChange={(e) => setAudioUrlDraft(e.target.value)}
                    placeholder="https://example.com/ambient-track.mp3"
                    className="w-full h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
                  />
                </div>

                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-[#E9EDEF]">
                      Enable Auto-play Background Music
                    </p>
                    <p className="text-xs text-[#8696A0] mt-0.5">
                      Automatically begins playing the configured track when a user opens the app session.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audioAutoPlayDraft}
                    onClick={() => setAudioAutoPlayDraft((prev) => !prev)}
                    className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${
                      audioAutoPlayDraft ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                        audioAutoPlayDraft ? 'translate-x-6' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="admin-audio-volume-slider"
                      className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
                    >
                      <Volume2 className="w-4 h-4 text-[#25D366]" />
                      <span>Playback Volume</span>
                    </label>
                    <span className="text-xs font-mono font-bold text-[#25D366] tabular-nums">
                      {Math.round(audioVolumeDraft * 100)}%
                    </span>
                  </div>
                  <input
                    id="admin-audio-volume-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(audioVolumeDraft * 100)}
                    onChange={(e) => setAudioVolumeDraft(Number(e.target.value) / 100)}
                    className="w-full accent-[#25D366] cursor-pointer"
                  />
                </div>

                {audioUrlDraft.trim() && (
                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8696A0]">
                      Admin Audio Preview
                    </p>
                    <audio
                      key={audioUrlDraft.trim()}
                      controls
                      src={audioUrlDraft.trim()}
                      ref={(el) => {
                        if (el) el.volume = Math.min(1, Math.max(0, audioVolumeDraft));
                      }}
                      className="w-full h-10"
                    />
                  </div>
                )}

                {/* Welcome Voice (Plays Once on App Launch) */}
                <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-display font-bold text-[#E9EDEF]">
                        Welcome Voice (Plays Once on App Launch)
                      </p>
                      <p className="text-xs text-[#8696A0] mt-0.5">
                        Greets users exactly once per app launch using typed Text-to-Speech or a custom voice audio URL.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={welcomeVoiceEnabledDraft}
                      onClick={() => {
                        triggerClickAnim('aud:wvoice');
                        setWelcomeVoiceEnabledDraft((p) => !p);
                      }}
                      className={`nx-admin-press px-4 py-2 rounded-full text-xs font-semibold transition-colors shrink-0 inline-flex items-center gap-1.5 ${
                        welcomeVoiceEnabledDraft
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#E9EDEF] border border-[#2A3942]'
                      } ${clickPulse.key === 'aud:wvoice' ? 'nx-admin-click-pulse' : ''}`}
                    >
                      <AudioLines className={`w-3.5 h-3.5 ${clickPulse.key === 'aud:wvoice' ? 'nx-admin-logo-pop' : ''}`} />
                      <span>{welcomeVoiceEnabledDraft ? 'Welcome Voice: ON' : 'Welcome Voice: OFF'}</span>
                    </button>
                  </div>

                  {/* Mode Switch: TTS vs Audio URL */}
                  <div className="flex items-center gap-2 bg-[#111B21] p-1 rounded-xl border border-[#222E35] w-fit">
                    <button
                      type="button"
                      onClick={() => setWelcomeVoiceModeDraft('tts')}
                      className={`nx-admin-press px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                        welcomeVoiceModeDraft === 'tts'
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'text-[#8696A0] hover:text-[#E9EDEF]'
                      }`}
                    >
                      <BotMessageSquare className="w-3.5 h-3.5" />
                      <span>Text-to-Speech (Admin Text)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWelcomeVoiceModeDraft('url')}
                      className={`nx-admin-press px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                        welcomeVoiceModeDraft === 'url'
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'text-[#8696A0] hover:text-[#E9EDEF]'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Custom Voice Audio URL</span>
                    </button>
                  </div>

                  {welcomeVoiceModeDraft === 'tts' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-[#8696A0] mb-1">
                          Welcome Message Text (Converted to Voice Automatically)
                        </label>
                        <textarea
                          rows={2}
                          maxLength={320}
                          value={welcomeVoiceTextDraft}
                          onChange={(e) => setWelcomeVoiceTextDraft(e.target.value)}
                          placeholder="Welcome back to NEXUS CHAT PRO!"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] text-[#8696A0] mb-1">Voice Language</label>
                          <select
                            value={welcomeVoiceLangDraft}
                            onChange={(e) => setWelcomeVoiceLangDraft(e.target.value)}
                            className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                          >
                            <option value="en-US">English (US)</option>
                            <option value="en-GB">English (UK)</option>
                            <option value="bn-BD">Bangla (Bangladesh)</option>
                            <option value="bn-IN">Bangla (India)</option>
                            <option value="hi-IN">Hindi (India)</option>
                            <option value="ar-SA">Arabic</option>
                            <option value="es-ES">Spanish</option>
                            <option value="fr-FR">French</option>
                          </select>
                        </div>

                        <div>
                          <div className="flex justify-between text-[11px] text-[#8696A0] mb-1">
                            <span>Speech Rate</span>
                            <span className="font-mono text-[#25D366]">{welcomeVoiceRateDraft.toFixed(2)}x</span>
                          </div>
                          <input
                            type="range"
                            min={0.6}
                            max={1.6}
                            step={0.05}
                            value={welcomeVoiceRateDraft}
                            onChange={(e) => setWelcomeVoiceRateDraft(Number(e.target.value))}
                            className="w-full accent-[#25D366]"
                          />
                        </div>

                        <div>
                          <div className="flex justify-between text-[11px] text-[#8696A0] mb-1">
                            <span>Voice Pitch</span>
                            <span className="font-mono text-[#25D366]">{welcomeVoicePitchDraft.toFixed(2)}</span>
                          </div>
                          <input
                            type="range"
                            min={0.6}
                            max={1.5}
                            step={0.05}
                            value={welcomeVoicePitchDraft}
                            onChange={(e) => setWelcomeVoicePitchDraft(Number(e.target.value))}
                            className="w-full accent-[#25D366]"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-[#8696A0] mb-1">
                        Custom Welcome Voice Audio URL (MP3 / WAV / OGG / M4A)
                      </label>
                      <input
                        type="url"
                        value={welcomeVoiceUrlDraft}
                        onChange={(e) => setWelcomeVoiceUrlDraft(e.target.value)}
                        placeholder="https://example.com/welcome-voice.mp3"
                        className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex-1 min-w-[180px] space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                        <span>Welcome Voice Volume</span>
                        <span className="font-mono text-[#25D366] font-bold">
                          {Math.round(welcomeVoiceVolumeDraft * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={Math.round(welcomeVoiceVolumeDraft * 100)}
                        onChange={(e) => setWelcomeVoiceVolumeDraft(Number(e.target.value) / 100)}
                        className="w-full accent-[#25D366]"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          setWelcomeVoiceTesting(true);
                          await previewWelcomeVoice({
                            ...systemConfig,
                            welcomeVoiceEnabled: true,
                            welcomeVoiceMode: welcomeVoiceModeDraft,
                            welcomeVoiceText: welcomeVoiceTextDraft.trim(),
                            welcomeVoiceUrl: welcomeVoiceUrlDraft.trim(),
                            welcomeVoiceLang: welcomeVoiceLangDraft,
                            welcomeVoiceRate: welcomeVoiceRateDraft,
                            welcomeVoicePitch: welcomeVoicePitchDraft,
                            welcomeVoiceVolume: welcomeVoiceVolumeDraft,
                          });
                          setWelcomeVoiceTesting(false);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#25D366] flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>{welcomeVoiceTesting ? 'Playing...' : 'Test Voice'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          stopWelcomeVoicePreview();
                          setWelcomeVoiceTesting(false);
                        }}
                        className="nx-admin-press px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#8696A0] inline-flex items-center gap-1.5"
                      >
                        <Square className="w-3 h-3" />
                        <span>Stop</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#222E35]">
                  {audioSavedToast ? (
                    <span className="text-xs font-medium text-[#25D366] flex items-center gap-1.5">
                      <Check className="w-4 h-4" />
                      {audioSavedToast}
                    </span>
                  ) : (
                    <span className="text-xs text-[#8696A0]">
                      Saved to Firestore app_config/system
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={audioSaving}
                    onClick={async () => {
                      setAudioSaving(true);
                      try {
                        const nextConfig: SystemConfig = {
                          ...systemConfig,
                          bgMusicUrl: audioUrlDraft.trim(),
                          bgMusicAutoPlay: audioAutoPlayDraft,
                          bgMusicVolume: Math.round(Math.min(1, Math.max(0, audioVolumeDraft)) * 100) / 100,
                          welcomeVoiceEnabled: welcomeVoiceEnabledDraft,
                          welcomeVoiceMode: welcomeVoiceModeDraft,
                          welcomeVoiceText: welcomeVoiceTextDraft.trim().slice(0, 320),
                          welcomeVoiceUrl: welcomeVoiceUrlDraft.trim(),
                          welcomeVoiceLang: welcomeVoiceLangDraft || 'en-US',
                          welcomeVoiceRate: welcomeVoiceRateDraft,
                          welcomeVoicePitch: welcomeVoicePitchDraft,
                          welcomeVoiceVolume:
                            Math.round(Math.min(1, Math.max(0, welcomeVoiceVolumeDraft)) * 100) / 100,
                        };
                        onUpdateSystemConfig(nextConfig, !onSaveSystemConfig);
                        if (onSaveSystemConfig) {
                          await onSaveSystemConfig(nextConfig);
                        }
                        const savedExp = await saveExperienceCenterConfig(
                          {
                            ...experienceCenterConfig,
                            welcomeVoiceEnabled: Boolean(nextConfig.welcomeVoiceEnabled),
                            welcomeVoiceMode: nextConfig.welcomeVoiceMode === 'url' ? 'url' : 'tts',
                            welcomeVoiceText: nextConfig.welcomeVoiceText || experienceCenterConfig.welcomeVoiceText,
                            welcomeVoiceUrl: nextConfig.welcomeVoiceUrl || '',
                            welcomeVoiceLang: nextConfig.welcomeVoiceLang === 'bn-BD' ? 'bn-BD' : 'en-US',
                            welcomeVoiceVolume: nextConfig.welcomeVoiceVolume ?? 0.88,
                          },
                          effectiveAdminUid
                        );
                        setExperienceCenterConfig(savedExp);
                        await auditLog(
                          'save_audio_controls',
                          'app_config/system',
                          `bgAutoPlay=${nextConfig.bgMusicAutoPlay}, welcomeVoice=${nextConfig.welcomeVoiceEnabled} (${nextConfig.welcomeVoiceMode})`
                        );
                        setAudioSavedToast('Audio & Welcome Voice settings saved & synced!');
                        window.setTimeout(() => setAudioSavedToast(''), 2500);
                      } catch (err) {
                        showSupportToast(
                          err instanceof Error ? err.message : 'Failed to save Audio & Welcome Voice settings.',
                          true
                        );
                      } finally {
                        setAudioSaving(false);
                      }
                    }}
                    className="nx-admin-press px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {audioSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>{audioSaving ? 'Saving...' : 'Save Audio Settings'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* APP UPDATE MANAGER */}
          {section === 'app_updates' && (
            <div className="space-y-5">
              <NexusUpdateManagementAddon
                adminEmail={effectiveAdminEmail}
                onAuditLog={auditLog}
              />
              <AppUpdateControlsPanel
                systemConfig={systemConfig}
                totalRegisteredUsers={users.length}
                onSaveSystemConfig={async (nextConfig) => {
                  onUpdateSystemConfig(nextConfig, true);
                  if (onSaveSystemConfig) {
                    await onSaveSystemConfig(nextConfig);
                  }
                }}
                onAuditLog={auditLog}
              />
            </div>
          )}

          {/* DYNAMIC APP INFORMATION */}
          {section === 'app_info' && (
            <AppInfoAdminPanel
              appInfo={resolvedAppInfo}
              adminUid={effectiveAdminUid}
              adminEmail={effectiveAdminEmail}
              canManage={currentPerms.manageSystemConfig || currentRole === 'super_admin'}
              onAuditLog={auditLog}
            />
          )}

          {/* PLATFORM OPS & INFRASTRUCTURE MODULES */}
          {(section === 'chats' ||
            section === 'groups' ||
            section === 'communities' ||
            section === 'stories' ||
            section === 'voice_calls' ||
            section === 'video_calls' ||
            section === 'privacy_admin' ||
            section === 'firebase_status' ||
            section === 'storage_admin' ||
            section === 'api_management' ||
            section === 'backups') && (
            <PlatformOpsPanels
              mode={section}
              systemConfig={systemConfig}
              branding={branding}
              liveStats={liveStats}
              onSaveSystemConfig={async (next) => {
                onUpdateSystemConfig(next, true);
                if (onSaveSystemConfig) await onSaveSystemConfig(next);
                await auditLog('save_system_config', 'app_config/system', 'Updated system / WebRTC / privacy parameters');
              }}
              onAuditLog={auditLog}
            />
          )}

          {/* EMAIL BRANDING SETTINGS */}
          {section === 'email_branding' && (
            <EmailBrandingPanel
              systemConfig={systemConfig}
              branding={branding}
              canManageConfig={currentPerms.manageSystemConfig || currentRole === 'super_admin'}
              onSaveSystemConfig={async (nextConfig) => {
                onUpdateSystemConfig(nextConfig, true);
                if (onSaveSystemConfig) {
                  await onSaveSystemConfig(nextConfig);
                }
              }}
              onAuditLog={auditLog}
            />
          )}

          {/* NEXUS AI DOCTOR — CENTRALIZED DIAGNOSTICS */}
          {section === 'nexus_ai_doctor' && (
            <NexusAiDoctorPanel
              canManageConfig={currentPerms.manageSystemConfig || currentRole === 'super_admin'}
              onAuditLog={auditLog}
              onOpenAlertsCountChange={setOpenDoctorAlertsCount}
            />
          )}

          {/* LEGAL & SECURITY CENTER */}
          {section === 'legal_security_center' && (
            <LegalSecurityCenterPanel
              currentAdminEmail={effectiveAdminEmail}
              onNotifyToast={showSupportToast}
            />
          )}

          {/* SEASONAL LIVE ANIMATION MANAGEMENT */}
          {section === 'seasonal_animation' && (
            <SeasonalAnimationAdminPanel
              config={seasonalConfig}
              canManage={canManageAnimations}
              globalAnimationsEnabled={Boolean(animationConfig?.enabled ?? true)}
              onToggleGlobalAnimations={async (enabled) => {
                await handleToggleAllAppAnimations(enabled);
              }}
              onSave={async (next) => {
                if (!canManageAnimations) {
                  showSupportToast('You do not have animation management permission.', true);
                  return;
                }
                setSeasonalConfig(next);
                await saveSeasonalConfigToFirestore(next);
                showSupportToast('Seasonal animation config saved successfully.', false);
              }}
              onNotifyToast={showSupportToast}
            />
          )}

          {/* NEXUS APP CONTROL CENTER (QUOTA GUARD PRO) */}
          {section === 'quota_guard_control' && (
            <NexusQuotaGuardPanel onNotifyToast={showSupportToast} />
          )}

          {/* NEXUS AI MOTION STUDIO PRO */}
          {section === 'motion_studio' && (
            <NexusMotionStudioPanel
              canManage={canManageAnimations}
              onNotifyToast={showSupportToast}
            />
          )}

          {/* NEXUS FIREBASE CONTROL CENTER */}
          {section === 'firebase_control_center' && <NexusFirebaseControlCenterPanel />}

          {/* DUAL BACKEND & AUTOMATIC FAILOVER SYSTEM */}
          {section === 'dual_backend' && <DualBackendAdminPanel />}
          {section === 'multi_backend' && <MultiBackendManagerPanel />}

          {/* 3-LEVEL ADMIN AUTHORITY HIERARCHY */}
          {section === 'admin_hierarchy' && <AdminHierarchyPanel />}

          {/* APP OWNERSHIP TRANSFER & FRESH FIREBASE */}
          {section === 'app_transfer' &&
            (isSuperAdmin ? (
              <AppOwnershipTransferPanel />
            ) : (
              <div className="rounded-2xl bg-[#111B21] border border-amber-500/35 p-6 text-center space-y-2 max-w-xl">
                <ShieldAlert className="w-8 h-8 text-amber-400 mx-auto" />
                <h3 className="text-sm font-bold text-[#E9EDEF]">Super Admin Access Required</h3>
                <p className="text-xs text-[#8696A0]">
                  App Ownership Transfer is restricted to verified Super Admin accounts.
                </p>
              </div>
            ))}

          {/* NEXUS AI ADMIN – CHAT-BASED SMART CONTROL CENTER */}
          {section === 'nexus_ai_admin' && (
            <NexusAiAdminPanel
              systemConfig={systemConfig}
              welcomeNotice={welcomeNotice}
              adminUid={effectiveAdminUid}
              adminEmail={effectiveAdminEmail}
              onSaveSystemConfig={async (nextCfg) => {
                onUpdateSystemConfig(nextCfg, !onSaveSystemConfig);
                if (onSaveSystemConfig) {
                  await onSaveSystemConfig(nextCfg);
                }
              }}
              onNavigateSection={(secId) => setSection(secId)}
              onAuditLog={auditLog}
              onOpenFullAiFinder={(q) => {
                setAiFinderSeedQuery(q || '');
                setAiFinderOpen(true);
              }}
            />
          )}

          {/* AI API MANAGEMENT SYSTEM */}
          {section === 'ai_api' && (
            <AiApiManagementPanel
              canManageConfig={currentPerms.manageSystemConfig || currentRole === 'super_admin'}
              onAuditLog={auditLog}
            />
          )}

          {/* META AI FRIEND MANAGEMENT */}
          {section === 'meta_ai_admin' && <MetaAiFriendAdminPanel />}

          {/* NEXUS AI FRIENDSHIP & SMART MISS YOU */}
          {section === 'ai_friendship' && <AiFriendshipAdminPanel />}

          {/* CHAT STREAK MANAGEMENT */}
          {section === 'streak_admin' && (
            <StreakAdminPanel
              onAuditLog={(action, target, summary) => {
                void auditLog(action, target, summary);
              }}
            />
          )}

          {/* LIVE ANIMATED PET MANAGEMENT & CONTROL CENTER */}
          {section === 'pet_admin' && (
            <PetManagementAdminPanel
              onAuditLog={(action, target, summary) => {
                void auditLog(action, target, summary);
              }}
            />
          )}

          {/* SCREEN TIME LIMIT & AUTO-LOGOUT CONTROL */}
          {section === 'screen_time_admin' && (
            <ScreenTimeAdminPanel
              onAuditLog={(action, target, summary) => {
                void auditLog(action, target, summary);
              }}
            />
          )}

          {/* SLEEP MODE & WAKE-UP CONTROL CENTER */}
          {section === 'sleep_mode_admin' && (
            <SleepModeAdminPanel
              onAuditLog={(action, target, summary) => {
                void auditLog(action, target, summary);
              }}
            />
          )}

          {/* EXPANSION STUDIO (25 FEATURES) MANAGEMENT */}
          {section === 'expansion_admin' && (
            <ExpansionAdminPanel
              currentAdminUid={effectiveAdminUid}
              canManageConfig={currentPerms.manageSystemConfig || currentRole === 'super_admin'}
              onAuditLog={auditLog}
            />
          )}

          {/* PLANS & MANUAL PAYMENTS (bKash / NAGAD) */}
          {section === 'plan_payments' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <PlanPaymentAdminPanel
                users={users}
                isSuperAdmin={isSuperAdmin}
                onNotifyToast={showSupportToast}
                requireSensitiveConfirm={(label, run) => requireRecentReauth(label, run)}
              />
            </div>
          )}

          {/* NEXUS BANK MANAGEMENT */}
          {section === 'nexus_bank_admin' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <NexusBankAdminPanel
                isSuperAdmin={isSuperAdmin}
                onNotifyToast={showSupportToast}
                requireSensitiveConfirm={(label, run) => requireRecentReauth(label, run)}
              />
            </div>
          )}

          {/* SMART AI SUPPORT INBOX & ADMIN COPILOT */}
          {section === 'support_inbox' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <NexusSupportManagementPanel
                adminUid={effectiveAdminUid}
                adminName={
                  adminVisibilityConfig.superAdminDisplayName ||
                  currentAdmin?.displayName ||
                  'Super Admin'
                }
                onAuditLog={auditLog}
              />
              <SupportInboxAdminPanel
                currentUid={effectiveAdminUid}
                currentEmail={effectiveAdminEmail}
                currentDisplayName={
                  adminVisibilityConfig.superAdminDisplayName ||
                  currentAdmin?.displayName ||
                  'Super Admin'
                }
                isSuperAdmin={isSuperAdmin}
                aiSupportConfig={aiSupportConfig}
                appControlState={{
                  backgroundEffect: (animationConfig || DEFAULT_APP_ANIMATION_CONFIG).globalBackground.effect,
                  backgroundSpeed: (animationConfig || DEFAULT_APP_ANIMATION_CONFIG).globalBackground.speed,
                  welcomeVoiceEnabled: Boolean(systemConfig.welcomeVoiceEnabled),
                  welcomeVoiceText: systemConfig.welcomeVoiceText || '',
                  maintenanceMode: Boolean(systemConfig.maintenanceMode),
                  freeChatEnabled: freeChatConfig.freeChatEnabled,
                  aiPersonality: aiSupportConfig.aiPersonality || 'professional',
                }}
                onApplyAiAdminActions={async (actions: AdminAiControlAction[]) => {
                  const applied: string[] = [];
                  let latestSys = systemConfigRef.current;
                  let latestFree = freeChatConfigRef.current;
                  let latestAnim = animationConfigRef.current;
                  let latestAiSupp = aiSupportConfigRef.current;
                  let latestExp = experienceCenterConfigRef.current;

                  for (const act of actions) {
                    if (act.type === 'set_background_animation') {
                      const nextAnim: AppAnimationConfig = {
                        ...latestAnim,
                        enabled: act.effect === 'none' ? latestAnim.enabled : true,
                        globalBackground: {
                          ...latestAnim.globalBackground,
                          effect: act.effect,
                          speed: act.speed,
                          opacity: act.opacity,
                          intensity: act.intensity,
                        },
                        updatedAtMs: Date.now(),
                      };
                      latestAnim = nextAnim;
                      animationConfigRef.current = nextAnim;
                      if (onSaveAnimationConfig) {
                        await onSaveAnimationConfig(nextAnim);
                      } else {
                        await saveBrandingAnimationsConfig(nextAnim);
                      }
                      await auditLog('ai_control_background', 'app_config/animations', act.summary);
                      applied.push(act.summary);
                    } else if (act.type === 'set_welcome_voice') {
                      const nextSys: SystemConfig = {
                        ...latestSys,
                        welcomeVoiceEnabled: act.enabled,
                        welcomeVoiceMode: act.mode || latestSys.welcomeVoiceMode || 'tts',
                        welcomeVoiceText:
                          act.text !== undefined ? act.text : latestSys.welcomeVoiceText || '',
                      };
                      latestSys = nextSys;
                      systemConfigRef.current = nextSys;
                      onUpdateSystemConfig(nextSys, true);
                      if (onSaveSystemConfig) await onSaveSystemConfig(nextSys);
                      const nextExp = await saveExperienceCenterConfig(
                        {
                          ...latestExp,
                          welcomeVoiceEnabled: act.enabled,
                          welcomeVoiceMode: act.mode || latestExp.welcomeVoiceMode || 'tts',
                          welcomeVoiceText:
                            act.text !== undefined ? act.text : latestExp.welcomeVoiceText,
                        },
                        effectiveAdminUid
                      );
                      latestExp = nextExp;
                      experienceCenterConfigRef.current = nextExp;
                      setExperienceCenterConfig(nextExp);
                      await auditLog('ai_control_welcome_voice', 'system_config', act.summary);
                      applied.push(act.summary);
                    } else if (act.type === 'set_goodbye_voice') {
                      const nextExp = await saveExperienceCenterConfig(
                        {
                          ...latestExp,
                          goodbyeVoiceEnabled: act.enabled,
                          goodbyeVoiceMode: act.mode || latestExp.goodbyeVoiceMode || 'tts',
                          goodbyeVoiceText:
                            act.text !== undefined ? act.text : latestExp.goodbyeVoiceText,
                        },
                        effectiveAdminUid
                      );
                      latestExp = nextExp;
                      experienceCenterConfigRef.current = nextExp;
                      setExperienceCenterConfig(nextExp);
                      await auditLog('ai_control_goodbye_voice', 'app_config/experience_center', act.summary);
                      applied.push(act.summary);
                    } else if (act.type === 'set_app_animation') {
                      const baseSlots = normalizeGlobalAnimationSlots(
                        latestAnim.globalAnimations || DEFAULT_GLOBAL_ANIMATION_SLOTS
                      );
                      const nextSlots = { ...baseSlots };
                      (Object.keys(nextSlots) as GlobalAnimationSlotKey[]).forEach((slotKey) => {
                        if (act.preset === 'bouncy-funny') {
                          nextSlots[slotKey] = {
                            enabled: true,
                            style: 'bounce-funny',
                            speed: 1.15,
                            durationMs: 320,
                          };
                        } else if (act.preset === 'cyber-fast') {
                          nextSlots[slotKey] = {
                            enabled: true,
                            style: 'spring-pop',
                            speed: 1.35,
                            durationMs: 180,
                          };
                        } else if (act.preset === 'minimal') {
                          nextSlots[slotKey] = {
                            enabled: true,
                            style: 'fade',
                            speed: 0.85,
                            durationMs: 240,
                          };
                        } else if (act.preset === 'smooth') {
                          nextSlots[slotKey] = { ...DEFAULT_GLOBAL_ANIMATION_SLOTS[slotKey] };
                        }
                      });
                      const nextAnim: AppAnimationConfig = {
                        ...latestAnim,
                        enabled:
                          typeof act.masterEnabled === 'boolean'
                            ? act.masterEnabled
                            : latestAnim.enabled,
                        lightweightMode:
                          typeof act.lightweightMode === 'boolean'
                            ? act.lightweightMode
                            : latestAnim.lightweightMode,
                        globalAnimations: nextSlots,
                        buttons: {
                          ...latestAnim.buttons,
                          enabled: act.preset !== 'minimal',
                          style: act.preset === 'bouncy-funny' ? 'spring' : latestAnim.buttons.style,
                        },
                        pageTransition: {
                          ...latestAnim.pageTransition,
                          enabled: true,
                        },
                        updatedAtMs: Date.now(),
                      };
                      latestAnim = nextAnim;
                      animationConfigRef.current = nextAnim;
                      if (onSaveAnimationConfig) {
                        await onSaveAnimationConfig(nextAnim);
                      } else {
                        await saveBrandingAnimationsConfig(nextAnim);
                      }
                      await auditLog('ai_control_app_animation', 'app_config/branding_animations', act.summary);
                      applied.push(act.summary);
                    } else if (act.type === 'set_splash_style') {
                      const validSplashAnims: SplashAnimationType[] = [
                        'fade-in',
                        'zoom-in',
                        'bounce',
                        'slide-up',
                        'rotate',
                        'pulse',
                        'glow',
                        '3d',
                      ];
                      const curSplash = latestSys.splashConfig || DEFAULT_SPLASH_SCREEN_CONFIG;
                      const nextAnimStyle =
                        act.animationStyle &&
                        validSplashAnims.includes(act.animationStyle as SplashAnimationType)
                          ? (act.animationStyle as SplashAnimationType)
                          : curSplash.animation;
                      const nextSys: SystemConfig = {
                        ...latestSys,
                        splashConfig: {
                          ...curSplash,
                          enabled: typeof act.enabled === 'boolean' ? act.enabled : curSplash.enabled,
                          brandName: act.title ? act.title.slice(0, 40) : curSplash.brandName,
                          animation: nextAnimStyle,
                          updatedAtMs: Date.now(),
                        },
                      };
                      latestSys = nextSys;
                      systemConfigRef.current = nextSys;
                      onUpdateSystemConfig(nextSys, true);
                      if (onSaveSystemConfig) await onSaveSystemConfig(nextSys);
                      await auditLog('ai_control_splash', 'app_config/system', act.summary);
                      applied.push(act.summary);
                    } else if (act.type === 'set_maintenance') {
                      const nextSys: SystemConfig = {
                        ...latestSys,
                        maintenanceMode: act.enabled,
                        maintenanceMessage:
                          act.message !== undefined ? act.message : latestSys.maintenanceMessage,
                      };
                      latestSys = nextSys;
                      systemConfigRef.current = nextSys;
                      onUpdateSystemConfig(nextSys, true);
                      if (onSaveSystemConfig) await onSaveSystemConfig(nextSys);
                      await auditLog('ai_control_maintenance', 'system_config', act.summary);
                      applied.push(act.summary);
                    } else if (act.type === 'create_announcement') {
                      const created: Announcement = {
                        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                        title: act.title,
                        message: act.message,
                        type:
                          act.level === 'warning'
                            ? 'maintenance'
                            : act.level === 'success'
                              ? 'update'
                              : 'info',
                        active: true,
                        createdAt: 'Just now',
                      };
                      onUpdateAnnouncements([created, ...announcements]);
                      if (onCreateAnnouncement) await onCreateAnnouncement(created);
                      await auditLog('ai_control_announcement', created.id, act.summary);
                      applied.push(act.summary);
                    } else if (act.type === 'set_free_chat') {
                      const nextFree: FreeChatGlobalConfig = {
                        ...latestFree,
                        freeChatEnabled:
                          typeof act.freeChatEnabled === 'boolean'
                            ? act.freeChatEnabled
                            : latestFree.freeChatEnabled,
                        offlineNearbyEnabled:
                          typeof act.offlineNearbyEnabled === 'boolean'
                            ? act.offlineNearbyEnabled
                            : latestFree.offlineNearbyEnabled,
                        forceDataSaverDefault:
                          typeof act.forceDataSaverDefault === 'boolean'
                            ? act.forceDataSaverDefault
                            : latestFree.forceDataSaverDefault,
                      };
                      latestFree = await saveFreeChatConfig(nextFree);
                      freeChatConfigRef.current = latestFree;
                      setFreeChatConfig(latestFree);
                      await auditLog('ai_control_free_chat', 'app_config/free_chat', act.summary);
                      applied.push(act.summary);
                    } else if (act.type === 'set_ai_personality') {
                      const nextAiCfg = {
                        ...latestAiSupp,
                        aiPersonality: act.personality,
                      };
                      await saveAiSupportConfig({
                        aiSupportEnabled: nextAiCfg.aiSupportEnabled,
                        autoReplyEnabled: nextAiCfg.autoReplyEnabled,
                        escalationEnabled: nextAiCfg.escalationEnabled,
                        assistantName: nextAiCfg.assistantName,
                        assistantBadge: nextAiCfg.assistantBadge,
                        welcomeMessage: nextAiCfg.welcomeMessage,
                        aiPersonality: act.personality,
                      });
                      latestAiSupp = nextAiCfg;
                      aiSupportConfigRef.current = nextAiCfg;
                      setAiSupportConfig(nextAiCfg);
                      await auditLog('ai_control_personality', 'app_config/ai_support_config', act.summary);
                      applied.push(act.summary);
                    }
                  }
                  return applied;
                }}
                onOpenAiApiManagement={() => setSection('ai_api')}
                onStatusToast={showSupportToast}
              />
            </div>
          )}

          {/* CENTRALIZED APP KNOWLEDGE BASE */}
          {section === 'knowledge_base' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <KnowledgeBaseAdminPanel
                systemConfig={systemConfig}
                branding={branding}
                featureFlags={featureFlags}
                discoverConfig={discoverModuleConfig || DEFAULT_DISCOVER_MODULE_CONFIG}
                appInfo={resolvedAppInfo}
                onStatusToast={showSupportToast}
              />
            </div>
          )}

          {/* SUPER ADMIN VISIBILITY MANAGER (EXCLUSIVE TO ankoncosta65@gmail.com) */}
          {section === 'admin_visibility' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <AdminVisibilityManagerPanel
                currentUid={effectiveAdminUid}
                currentEmail={effectiveAdminEmail}
                isSuperAdmin={isSuperAdmin}
                visibilityConfig={adminVisibilityConfig}
                onNavigateToRoles={() => setSection('admin_management')}
                onStatusToast={showSupportToast}
              />
            </div>
          )}

          {/* NEXUS FREE CHAT, DATA SAVER & ZERO-RATED ADMIN */}
          {section === 'free_chat_admin' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <FreeChatAdminPanel
                config={freeChatConfig}
                onConfigSaved={setFreeChatConfig}
                onStatusToast={showSupportToast}
              />
            </div>
          )}

          {/* 72-HOUR UNLIMITED CHAT & MONITORING (SUPER ADMIN EXCLUSIVE) */}
          {section === 'unlimited_chat' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <UnlimitedChatAdminPanel
                isPermanentSuperAdmin={isSuperAdmin}
                globalConfig={globalUnlimitedConfig}
                connectivityMode={connectivityMode}
                pendingLocalQueueCount={pendingLocalQueueCount}
                lastSyncAtMs={lastSyncAtMs}
                onNotify={(msg, isErr) => showSupportToast(msg, Boolean(isErr))}
              />
            </div>
          )}

          {/* GAMES HUB & TOURNAMENTS MANAGEMENT */}
          {section === 'games_admin' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <GamesAdminPanel
                adminUid={effectiveAdminUid}
                onNotify={(msg, isErr) => showSupportToast(msg, Boolean(isErr))}
              />
            </div>
          )}

          {/* DEDICATED GAME LEADERBOARD CONTROL */}
          {section === 'leaderboard_control' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <GameLeaderboardControlPanel
                onNotifyToast={(msg, isErr) => showSupportToast(msg, Boolean(isErr))}
              />
            </div>
          )}

          {/* NEXUS MUSIC PRO ADMIN CONTROL CENTER */}
          {section === 'music_admin' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <NexusMusicAdminPanel
                adminUid={effectiveAdminUid}
                onNotify={(msg, isErr) => showSupportToast(msg, Boolean(isErr))}
              />
            </div>
          )}

          {/* OFFICIAL ADMIN AI AUTO-REPLY & APP GUIDE MANAGEMENT */}
          {section === 'admin_ai_auto_reply' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <OfficialAdminAiPanel
                adminUid={effectiveAdminUid}
                onNotify={(msg, isErr) => showSupportToast(msg, Boolean(isErr))}
              />
            </div>
          )}

          {/* NEXUS CHAT THEMES & PERSONALIZATION (15 Separate Control Boxes) */}
          {section === 'chat_themes_admin' && (
            <ChatThemesAdminPanel
              adminUid={effectiveAdminUid}
              hasAdminPermission={true}
              onNotify={(msg, isErr) => showSupportToast(msg, Boolean(isErr))}
            />
          )}

          {/* NEXUS EXPERIENCE CENTER ADMIN */}
          {section === 'experience_center' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <ExperienceCenterAdminPanel
                adminUid={effectiveAdminUid}
                config={experienceCenterConfig}
                customSounds={experienceSounds}
                onNotify={(msg, isErr) => showSupportToast(msg, Boolean(isErr))}
                onConfigSaved={(saved) => {
                  setExperienceCenterConfig(saved);
                  const syncedSys: SystemConfig = {
                    ...systemConfig,
                    welcomeVoiceEnabled: saved.welcomeVoiceEnabled,
                    welcomeVoiceMode: saved.welcomeVoiceMode,
                    welcomeVoiceText: saved.welcomeVoiceText,
                    welcomeVoiceUrl: saved.welcomeVoiceUrl,
                    welcomeVoiceLang: saved.welcomeVoiceLang,
                    welcomeVoiceVolume: saved.welcomeVoiceVolume,
                  };
                  onUpdateSystemConfig(syncedSys, !onSaveSystemConfig);
                  if (onSaveSystemConfig) {
                    void onSaveSystemConfig(syncedSys).catch((err) => {
                      showSupportToast(
                        err instanceof Error
                          ? err.message
                          : 'Saved Experience Center, but failed to sync Welcome Voice to system config.',
                        true
                      );
                    });
                  }
                }}
              />
            </div>
          )}

          {/* NEXUS NEXT-GEN EXPERIENCE GOVERNANCE */}
          {section === 'nextgen_admin' && (
            <div className="space-y-4">
              {supportBannerToast && (
                <div
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                    supportBannerToast.isError
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {supportBannerToast.msg}
                </div>
              )}
              <NextGenAdminPanel
                users={users}
                onAuditLog={auditLog}
                onStatusToast={showSupportToast}
              />
            </div>
          )}

          {/* MAINTENANCE MODE */}
          {section === 'maintenance' && (
            <div className="max-w-3xl space-y-5">
              <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[#25D366]">NEXUS QUOTA GUARD PRO</div>
                  <p className="text-xs text-[#8696A0] mt-0.5">
                    Manage independent quota monitoring, emergency shutdowns, recovery checks, and full restoration from NEXUS APP CONTROL CENTER.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('quota_guard_control')}
                  className="min-h-[40px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold shrink-0"
                >
                  Open App Control Center
                </button>
              </div>
              {(() => {
                const timerOn = Boolean(systemConfig.maintenanceTimerEnabled);
                const endMs = Number(systemConfig.maintenanceEndTimeMs || 0);
                const remainingMs = timerOn && endMs > 0 ? endMs - maintNowTick : 0;
                const liveCountdown = timerOn && endMs > 0 ? formatCountdownParts(remainingMs) : null;
                const changesList = systemConfig.maintenanceChangesSummary || [];

                const applyDurationMinutes = (mins: number) => {
                  const safeMins = Math.max(1, Math.min(10080, Math.round(mins)));
                  const now = Date.now();
                  onUpdateSystemConfig({
                    ...systemConfig,
                    maintenanceTimerEnabled: true,
                    maintenanceStartedAtMs: now,
                    maintenanceEndTimeMs: now + safeMins * 60 * 1000,
                    maintenanceAutoResume: systemConfig.maintenanceAutoResume !== false,
                    maintenanceWindow: `${safeMins} min countdown`,
                  });
                };

                const addCustomChange = () => {
                  const clean = maintNewChangeText.trim();
                  if (!clean) return;
                  onUpdateSystemConfig({
                    ...systemConfig,
                    maintenanceChangesSummary: mergeMaintenanceChanges(changesList, [clean]),
                  });
                  setMaintNewChangeText('');
                };

                const persistToggleMaintenance = async () => {
                  triggerClickAnim('maint:toggle');
                  const nowMs = Date.now();
                  const enabling = !systemConfig.maintenanceMode;
                  const changesToAnnounce = (systemConfig.maintenanceChangesSummary || []).filter(Boolean);
                  const notifId = `maint_${nowMs.toString(36)}`;
                  const nextCfg: SystemConfig = enabling
                    ? {
                        ...systemConfig,
                        maintenanceMode: true,
                        maintenanceTitle:
                          systemConfig.maintenanceTitle?.trim() || DEFAULT_MAINTENANCE_TITLE,
                        maintenanceMessage:
                          systemConfig.maintenanceMessage?.trim() || DEFAULT_MAINTENANCE_MESSAGE,
                        maintenanceStartedAtMs: systemConfig.maintenanceStartedAtMs || nowMs,
                        maintenanceAutoResume: systemConfig.maintenanceAutoResume !== false,
                        maintenanceChangesSummary: changesToAnnounce,
                      }
                    : {
                        ...systemConfig,
                        maintenanceMode: false,
                        maintenanceTimerEnabled: false,
                        maintenanceStartedAtMs: null,
                        maintenanceEndTimeMs: null,
                        maintenanceCompletedAtMs: nowMs,
                        maintenanceLastCompletedChanges: changesToAnnounce,
                        maintenanceChangesSummary: [],
                        maintenanceCompletionNotifId: notifId,
                      };
                  try {
                    onUpdateSystemConfig(nextCfg, !onSaveSystemConfig);
                    if (onSaveSystemConfig) {
                      await onSaveSystemConfig(nextCfg);
                    }
                    await auditLog(
                      'toggle_maintenance',
                      'app_config/system',
                      `maintenanceMode=${nextCfg.maintenanceMode}${
                        !enabling && changesToAnnounce.length
                          ? ` (${changesToAnnounce.length} changes notified)`
                          : ''
                      }`
                    );
                    if (effectiveAdminUid) {
                      void sendSmartAdminNotification({
                        title: nextCfg.maintenanceMode
                          ? 'App Closed for Maintenance'
                          : 'App Back Online — Updates Complete',
                        message: nextCfg.maintenanceMode
                          ? nextCfg.maintenanceMessage || DEFAULT_MAINTENANCE_MESSAGE
                          : buildMaintenanceCompleteMessage(changesToAnnounce),
                        priority: nextCfg.maintenanceMode ? 'urgent' : 'high',
                        targetMode: 'all',
                        targetUids: [],
                        adminUid: effectiveAdminUid,
                        adminEmail: effectiveAdminEmail,
                        dispatchPush: true,
                        category: 'admin',
                        destination: { kind: 'admin_announcement' },
                      }).catch(() => {});
                    }
                    showSupportToast(
                      nextCfg.maintenanceMode
                        ? 'Maintenance Mode ON — non-admin users are now locked out.'
                        : `Maintenance Mode OFF — app is open for all users.${
                            changesToAnnounce.length
                              ? ` Notified ${changesToAnnounce.length} change(s).`
                              : ''
                          }`,
                      false
                    );
                  } catch (err) {
                    onUpdateSystemConfig(systemConfig, false);
                    showSupportToast(
                      err instanceof Error ? err.message : 'Failed to toggle Maintenance Mode.',
                      true
                    );
                  }
                };

                return (
                  <>
                    {/* Main Toggle + Status Card */}
                    <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                              systemConfig.maintenanceMode
                                ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                : 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/25'
                            }`}
                          >
                            <Wrench className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h2 className="text-base font-display font-bold">Maintenance Mode</h2>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                                  systemConfig.maintenanceMode
                                    ? 'bg-amber-500/20 text-amber-400'
                                    : 'bg-[#25D366]/15 text-[#25D366]'
                                }`}
                              >
                                {systemConfig.maintenanceMode ? 'Locked (Admins Only)' : 'App Online'}
                              </span>
                            </div>
                            <p className="text-xs text-[#8696A0] mt-0.5">
                              When ON, only Admins can enter the app. Everyone else sees the full-screen maintenance lock & countdown timer.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={persistToggleMaintenance}
                          className={`nx-admin-press px-4 py-2.5 rounded-xl text-xs font-bold transition-colors inline-flex items-center gap-1.5 shrink-0 ${
                            systemConfig.maintenanceMode
                              ? 'bg-amber-500 hover:bg-amber-400 text-[#0B141A]'
                              : 'bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A]'
                          } ${clickPulse.key === 'maint:toggle' ? 'nx-admin-click-pulse' : ''}`}
                        >
                          <Power
                            className={`w-3.5 h-3.5 ${
                              clickPulse.key === 'maint:toggle' ? 'nx-admin-logo-pop' : ''
                            }`}
                          />
                          <span>
                            {systemConfig.maintenanceMode ? 'Turn OFF & Notify' : 'Turn ON Maintenance'}
                          </span>
                        </button>
                      </div>

                      {systemConfig.maintenanceMode && timerOn && liveCountdown && (
                        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 text-xs text-amber-300 font-medium">
                            <Timer className="w-4 h-4 shrink-0" />
                            <span>
                              {liveCountdown.expired
                                ? 'Timer finished — users are auto-reopening the app!'
                                : 'Live countdown active for all locked-out users'}
                            </span>
                          </div>
                          <span className="font-mono text-sm font-bold text-amber-400 tabular-nums shrink-0">
                            {formatCountdownCompact(remainingMs)}
                          </span>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                          Maintenance Screen Title
                        </label>
                        <input
                          type="text"
                          value={systemConfig.maintenanceTitle}
                          onChange={(e) =>
                            onUpdateSystemConfig({
                              ...systemConfig,
                              maintenanceTitle: e.target.value,
                            })
                          }
                          placeholder={DEFAULT_MAINTENANCE_TITLE}
                          className="w-full h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-xs font-medium text-[#8696A0]">
                            Message Shown to Users (English)
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSystemConfig({
                                ...systemConfig,
                                maintenanceMessage: DEFAULT_MAINTENANCE_MESSAGE,
                              })
                            }
                            className="text-[11px] font-medium text-[#25D366] hover:underline"
                          >
                            Use Default Message
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          value={systemConfig.maintenanceMessage}
                          onChange={(e) =>
                            onUpdateSystemConfig({
                              ...systemConfig,
                              maintenanceMessage: e.target.value,
                            })
                          }
                          placeholder={DEFAULT_MAINTENANCE_MESSAGE}
                          className="w-full p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] resize-none"
                        />
                      </div>

                      {/* Countdown Timer Controls */}
                      <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                              <Clock className="w-4 h-4" />
                            </div>
                            <div>
                              <h3 className="text-sm font-semibold text-[#E9EDEF]">
                                Countdown Timer
                              </h3>
                              <p className="text-[11px] text-[#8696A0]">
                                Show a live countdown and automatically restart & reopen when time runs out.
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={timerOn}
                            onClick={() => {
                              const nextOn = !timerOn;
                              const now = Date.now();
                              onUpdateSystemConfig({
                                ...systemConfig,
                                maintenanceTimerEnabled: nextOn,
                                maintenanceStartedAtMs: nextOn
                                  ? systemConfig.maintenanceStartedAtMs || now
                                  : null,
                                maintenanceEndTimeMs: nextOn
                                  ? systemConfig.maintenanceEndTimeMs &&
                                    systemConfig.maintenanceEndTimeMs > now
                                    ? systemConfig.maintenanceEndTimeMs
                                    : now + 15 * 60 * 1000
                                  : null,
                                maintenanceAutoResume: systemConfig.maintenanceAutoResume !== false,
                              });
                            }}
                            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                              timerOn ? 'bg-amber-500' : 'bg-[#2A3942]'
                            }`}
                          >
                            <span
                              className={`block w-4.5 h-4.5 rounded-full bg-white transition-transform mx-[3px] ${
                                timerOn ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>

                        {timerOn && (
                          <div className="space-y-3 pt-2 border-t border-[#1F2C34]">
                            <div>
                              <p className="text-[11px] font-medium text-[#8696A0] mb-2">
                                Quick Duration Presets
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {[
                                  { label: '5 min', mins: 5 },
                                  { label: '10 min', mins: 10 },
                                  { label: '15 min', mins: 15 },
                                  { label: '30 min', mins: 30 },
                                  { label: '1 hour', mins: 60 },
                                  { label: '2 hours', mins: 120 },
                                ].map((preset) => (
                                  <button
                                    key={preset.mins}
                                    type="button"
                                    onClick={() => applyDurationMinutes(preset.mins)}
                                    className="px-3 py-1.5 rounded-lg bg-[#182229] hover:bg-amber-500/20 hover:text-amber-300 border border-[#2A3942] text-xs font-medium text-[#E9EDEF] transition-colors"
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
                                  Custom Minutes
                                </label>
                                <div className="flex gap-2">
                                  <input
                                    type="number"
                                    min={1}
                                    max={10080}
                                    value={maintCustomMinutes}
                                    onChange={(e) => setMaintCustomMinutes(e.target.value)}
                                    className="flex-1 h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      applyDurationMinutes(Number(maintCustomMinutes) || 15)
                                    }
                                    className="px-3.5 h-10 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/35 text-xs font-semibold text-amber-300 shrink-0"
                                  >
                                    Set Timer
                                  </button>
                                </div>
                              </div>

                              <div>
                                <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
                                  Or Exact Reopen Date & Time
                                </label>
                                <input
                                  type="datetime-local"
                                  value={toDatetimeLocalValue(systemConfig.maintenanceEndTimeMs)}
                                  onChange={(e) => {
                                    const parsed = new Date(e.target.value).getTime();
                                    if (!Number.isFinite(parsed) || parsed <= 0) return;
                                    onUpdateSystemConfig({
                                      ...systemConfig,
                                      maintenanceTimerEnabled: true,
                                      maintenanceStartedAtMs:
                                        systemConfig.maintenanceStartedAtMs || Date.now(),
                                      maintenanceEndTimeMs: parsed,
                                      maintenanceWindow: new Date(parsed).toLocaleString([], {
                                        month: 'short',
                                        day: 'numeric',
                                        hour: 'numeric',
                                        minute: '2-digit',
                                      }),
                                    });
                                  }}
                                  className="w-full h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <label className="inline-flex items-center gap-2 text-xs text-[#D1D7DB] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={systemConfig.maintenanceAutoResume !== false}
                                  onChange={(e) =>
                                    onUpdateSystemConfig({
                                      ...systemConfig,
                                      maintenanceAutoResume: e.target.checked,
                                    })
                                  }
                                  className="rounded border-[#2A3942] bg-[#182229] text-[#25D366] focus:ring-[#25D366]"
                                />
                                <span>Auto-restart & open app when timer reaches 00:00:00</span>
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateSystemConfig({
                                    ...systemConfig,
                                    maintenanceTimerEnabled: false,
                                    maintenanceStartedAtMs: null,
                                    maintenanceEndTimeMs: null,
                                  })
                                }
                                className="text-[11px] font-medium text-rose-400 hover:underline"
                              >
                                Clear Timer
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Changed Settings / Notification Changelog */}
                      <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-[#E9EDEF] flex items-center gap-2">
                              <Bell className="w-4 h-4 text-[#25D366]" />
                              <span>Changes to Show Users After Reopen</span>
                            </h3>
                            <p className="text-[11px] text-[#8696A0] mt-0.5">
                              System settings saved during maintenance are added automatically. You can also list custom updates below.
                            </p>
                          </div>
                          {changesList.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSystemConfig({
                                  ...systemConfig,
                                  maintenanceChangesSummary: [],
                                })
                              }
                              className="text-[11px] text-rose-400 hover:underline shrink-0"
                            >
                              Clear All
                            </button>
                          )}
                        </div>

                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={maintNewChangeText}
                            onChange={(e) => setMaintNewChangeText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addCustomChange();
                              }
                            }}
                            placeholder="e.g. Updated Marketplace seller dashboard & security"
                            className="flex-1 h-10 px-3.5 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
                          />
                          <button
                            type="button"
                            onClick={addCustomChange}
                            className="px-3.5 h-10 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/35 text-xs font-semibold text-[#25D366] inline-flex items-center gap-1 shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add</span>
                          </button>
                        </div>

                        {changesList.length > 0 ? (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {changesList.map((item, idx) => (
                              <span
                                key={`${item}-${idx}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-[11px] text-[#D1D7DB]"
                              >
                                <span>• {item}</span>
                                <button
                                  type="button"
                                  aria-label={`Remove ${item}`}
                                  onClick={() =>
                                    onUpdateSystemConfig({
                                      ...systemConfig,
                                      maintenanceChangesSummary: changesList.filter(
                                        (_, i) => i !== idx
                                      ),
                                    })
                                  }
                                  className="text-[#8696A0] hover:text-rose-400"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-[#667781] italic">
                            No updates logged yet — save any Admin setting while maintenance is ON or add notes above.
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                          Fallback Window Label (shown if timer is OFF)
                        </label>
                        <input
                          type="text"
                          value={systemConfig.maintenanceWindow}
                          onChange={(e) =>
                            onUpdateSystemConfig({
                              ...systemConfig,
                              maintenanceWindow: e.target.value,
                            })
                          }
                          placeholder="e.g. Today 3:00 PM – 3:30 PM"
                          className="w-full h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1F2C34]">
                        {savedMaintToast ? (
                          <span className="text-xs font-medium text-[#25D366] flex items-center gap-1.5">
                            <Check className="w-4 h-4" />
                            Maintenance settings synced live to all users
                          </span>
                        ) : (
                          <span className="text-xs text-[#8696A0]">
                            Save message, countdown timer, and update notes
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              if (onSaveSystemConfig) {
                                await onSaveSystemConfig({
                                  ...systemConfig,
                                  maintenanceMessage:
                                    systemConfig.maintenanceMessage?.trim() ||
                                    DEFAULT_MAINTENANCE_MESSAGE,
                                  maintenanceTitle:
                                    systemConfig.maintenanceTitle?.trim() ||
                                    DEFAULT_MAINTENANCE_TITLE,
                                });
                              }
                              await auditLog(
                                'save_maintenance_settings',
                                'app_config/system',
                                `Updated maintenance settings (timer=${Boolean(
                                  systemConfig.maintenanceTimerEnabled
                                )}, changes=${changesList.length})`
                              );
                              setSavedMaintToast(true);
                              window.setTimeout(() => setSavedMaintToast(false), 2400);
                            } catch (err) {
                              showSupportToast(
                                err instanceof Error
                                  ? err.message
                                  : 'Failed to save maintenance settings.',
                                true
                              );
                            }
                          }}
                          className="nx-admin-press px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] inline-flex items-center gap-1.5"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Save Maintenance Settings</span>
                        </button>
                      </div>
                    </div>

                    {/* Live Preview */}
                    <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
                      <p className="text-xs font-semibold text-[#8696A0]">
                        User Lock Screen Preview
                      </p>
                      <div className="rounded-2xl bg-[#0B141A] border border-amber-500/25 p-5 text-center space-y-2.5">
                        <div className="w-10 h-10 mx-auto rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
                          {timerOn ? <Timer className="w-5 h-5" /> : <Wrench className="w-5 h-5" />}
                        </div>
                        <p className="text-sm font-display font-bold text-[#E9EDEF]">
                          {systemConfig.maintenanceTitle?.trim() || DEFAULT_MAINTENANCE_TITLE}
                        </p>
                        <p className="text-xs text-[#D1D7DB] leading-relaxed max-w-md mx-auto">
                          {systemConfig.maintenanceMessage?.trim() || DEFAULT_MAINTENANCE_MESSAGE}
                        </p>
                        {timerOn && liveCountdown && (
                          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#111B21] border border-amber-500/30 font-mono text-base font-bold text-amber-400 tabular-nums mt-1">
                            <Clock className="w-4 h-4" />
                            <span>{formatCountdownCompact(remainingMs)}</span>
                          </div>
                        )}
                        {!timerOn && systemConfig.maintenanceWindow && (
                          <p className="text-[11px] font-mono text-amber-400">
                            Estimated Window: {systemConfig.maintenanceWindow}
                          </p>
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          )}
            </div>
            {isVisualPreviewSection && (
              <div className="xl:sticky xl:top-0 min-w-0">
                <AdminLivePreviewPane
                  branding={branding}
                  splashConfig={systemConfig.splashConfig || DEFAULT_SPLASH_SCREEN_CONFIG}
                  animationConfig={animationConfig || DEFAULT_APP_ANIMATION_CONFIG}
                  systemConfig={systemConfig}
                  featureFlags={featureFlags}
                  freeChatConfig={freeChatConfig}
                  aiSupportConfig={aiSupportConfig}
                  dynamicUiConfig={dynamicUiConfig}
                  dynamicUiItems={dynamicUiItems}
                  customFeatures={customFeatures}
                  announcements={announcements}
                  experienceConfig={experienceCenterConfig}
                  welcomeNotice={welcomeNotice}
                  initialScreen={previewScreenForSection}
                  canPublish={currentPerms.manageSystemConfig || currentRole === 'super_admin'}
                  onPublishDraft={handlePublishLivePreviewDraft}
                  onToast={showSupportToast}
                />
              </div>
            )}
          </div>
        </main>
        <FloatingBackToTop
          scrollContainerRef={mainScrollRef}
          watchKey={section}
          bottomOffsetClass="bottom-[max(1.25rem,env(safe-area-inset-bottom,0px))] right-4"
        />
      </div>

      {/* User Profile Inspector Modal */}
      {inspectedUser && (
        <div
          onClick={() => setInspectedUser(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-xl max-h-[90dvh] overflow-y-auto custom-scrollbar rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 sm:p-6 space-y-4 ${
              ANIMATION_SYSTEM_CONTROL.animationsEnabled &&
              ANIMATION_SYSTEM_CONTROL.adminTransitionsEnabled
                ? 'animate-sheet-up'
                : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold">User Profile & Feature Inspector</h3>
              <button
                type="button"
                onClick={() => setInspectedUser(null)}
                aria-label="Close inspector"
                className="p-2 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-3.5">
              <Avatar
                name={inspectedUser.name}
                src={inspectedUser.avatar}
                color={inspectedUser.avatarColor}
                isOnline={Boolean(inspectedUser.online)}
                size="lg"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-base font-display font-bold text-[#E9EDEF] truncate">
                    {inspectedUser.name}
                  </p>
                  {inspectedUser.verified && <VerifiedBadge size="sm" />}
                </div>
                <p className="text-xs text-[#25D366]">{inspectedUser.handle}</p>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  {inspectedUser.online ? 'Online now' : `Last active: ${inspectedUser.lastActive}`}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#8696A0]">UID</span>
                <span className="font-mono text-[#E9EDEF] truncate">{inspectedUser.id}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#8696A0]">Joined</span>
                <span className="text-[#E9EDEF]">{inspectedUser.joinedAt}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#8696A0]">Status</span>
                <span className="text-[#E9EDEF] font-semibold">{inspectedUser.status}</span>
              </div>
              {inspectedUser.about && (
                <div className="pt-1 border-t border-[#222E35]">
                  <span className="text-[#8696A0] block mb-0.5">About</span>
                  <p className="text-[#E9EDEF]">{inspectedUser.about}</p>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1">Role</label>
              <select
                value={inspectedUser.role}
                onChange={(e) =>
                  handleChangeUserRole(inspectedUser.id, e.target.value as AdminUser['role'])
                }
                className="w-full h-10 px-3 rounded-xl bg-[#202C33] text-sm text-[#E9EDEF]"
              >
                <option value="User">User</option>
                <option value="Creator">Creator</option>
                <option value="Moderator">Moderator</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  setPendingModerationConfirm({
                    kind: 'user_verify',
                    user: inspectedUser,
                    nextVerified: !inspectedUser.verified,
                  })
                }
                className="py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF]"
              >
                {inspectedUser.verified ? 'Remove Verified' : 'Verify Account'}
              </button>
              {inspectedUser.status !== 'Active' ? (
                <button
                  type="button"
                  onClick={() => void handleToggleUserStatus(inspectedUser.id, 'Active')}
                  className="py-2.5 rounded-xl bg-[#25D366]/20 text-xs font-semibold text-[#25D366]"
                >
                  Activate Account
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setPendingModerationConfirm({
                      kind: 'user_status',
                      user: inspectedUser,
                      nextStatus: 'Suspended',
                    })
                  }
                  className="py-2.5 rounded-xl bg-amber-500/20 text-xs font-semibold text-amber-400"
                >
                  Suspend Account
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setPendingModerationConfirm({
                    kind: 'user_status',
                    user: inspectedUser,
                    nextStatus: 'Banned',
                  })
                }
                className="col-span-2 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-xs font-semibold text-rose-400"
              >
                Ban Account Permanently
              </button>
            </div>

            {/* Real Activity, Devices & Sessions */}
            <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#E9EDEF]">
                  Real Devices &amp; Recent Sessions
                </p>
                {inspectLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25D366]" />}
              </div>
              {!inspectLoading &&
              inspectedDevices.length === 0 &&
              inspectedSessions.length === 0 &&
              inspectedEvents.length === 0 ? (
                <p className="text-[11px] text-[#8696A0]">
                  No recorded sessions or devices for this user yet.
                </p>
              ) : (
                <div className="space-y-1.5 text-[11px]">
                  {inspectedDevices.slice(0, 3).map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#111B21]"
                    >
                      <span className="text-[#E9EDEF] truncate">
                        {d.deviceName} ({d.platform})
                      </span>
                      <span className="text-[#8696A0] shrink-0">Device</span>
                    </div>
                  ))}
                  {inspectedSessions.slice(0, 3).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#111B21]"
                    >
                      <span className="text-[#E9EDEF] truncate">
                        {s.deviceName} &bull; {s.ipAddress}
                      </span>
                      <span
                        className={`shrink-0 font-semibold ${
                          s.revoked ? 'text-rose-400' : 'text-[#25D366]'
                        }`}
                      >
                        {s.revoked ? 'Revoked' : 'Active'}
                      </span>
                    </div>
                  ))}
                  {inspectedEvents.slice(0, 2).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#111B21] text-[#8696A0]"
                    >
                      <span className="truncate">{ev.summary}</span>
                      <span className="shrink-0">
                        {new Date(ev.createdAtMs || Date.now()).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Per-User Feature Access Overrides */}
            <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
              <div>
                <p className="text-xs font-semibold text-[#E9EDEF]">
                  Per-User Feature Permissions &amp; Visibility
                </p>
                <p className="text-[11px] text-[#8696A0]">
                  Override global feature flags specifically for this account.
                </p>
              </div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar pr-1">
                {[
                  ...FEATURE_CATALOG_META.map((m) => ({
                    key: `${m.category}.${m.key}`,
                    label: m.label,
                  })),
                  ...customFeatures.map((cf) => ({
                    key: `custom.${cf.key}`,
                    label: `${cf.label} (Custom)`,
                  })),
                ].map((entry) => {
                  const ovr = allUserOverrides[inspectedUser.id];
                  const mode: 'default' | 'allow' | 'block' | 'hide' =
                    ovr?.hiddenFeatures?.includes(entry.key)
                      ? 'hide'
                      : ovr?.blockedFeatures?.includes(entry.key)
                        ? 'block'
                        : ovr?.allowedFeatures?.includes(entry.key)
                          ? 'allow'
                          : 'default';

                  const handleSetMode = async (nextMode: 'default' | 'allow' | 'block' | 'hide') => {
                    if (!effectiveAdminUid) return;
                    setOverrideSavingKey(entry.key);
                    const cur = allUserOverrides[inspectedUser.id] || {
                      uid: inspectedUser.id,
                      allowedFeatures: [],
                      blockedFeatures: [],
                      hiddenFeatures: [],
                      updatedByUid: effectiveAdminUid,
                      updatedAtMs: Date.now(),
                    };
                    const allowed = cur.allowedFeatures.filter((k) => k !== entry.key);
                    const blocked = cur.blockedFeatures.filter((k) => k !== entry.key);
                    const hidden = cur.hiddenFeatures.filter((k) => k !== entry.key);
                    if (nextMode === 'allow') allowed.push(entry.key);
                    if (nextMode === 'block') blocked.push(entry.key);
                    if (nextMode === 'hide') hidden.push(entry.key);
                    try {
                      await saveUserFeatureOverride({
                        uid: inspectedUser.id,
                        allowedFeatures: allowed,
                        blockedFeatures: blocked,
                        hiddenFeatures: hidden,
                        updatedByUid: effectiveAdminUid,
                      });
                      await auditLog(
                        'user_feature_override',
                        inspectedUser.id,
                        `${entry.key} -> ${nextMode}`
                      );
                    } finally {
                      setOverrideSavingKey(null);
                    }
                  };

                  return (
                    <div
                      key={entry.key}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#111B21]"
                    >
                      <span className="text-[11px] text-[#E9EDEF] truncate">{entry.label}</span>
                      <select
                        value={mode}
                        disabled={overrideSavingKey === entry.key}
                        onChange={(e) =>
                          void handleSetMode(
                            e.target.value as 'default' | 'allow' | 'block' | 'hide'
                          )
                        }
                        className="h-7 px-2 rounded-lg bg-[#202C33] border border-[#2A3942] text-[11px] text-[#E9EDEF] shrink-0"
                      >
                        <option value="default">Default</option>
                        <option value="allow">Allow</option>
                        <option value="block">Block</option>
                        <option value="hide">Hide</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 1-Click Gmail Admin Panel Access Delegation */}
            {(currentRole === 'super_admin' || isPrimarySuperAdminEmail(effectiveAdminEmail)) && (
              <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#E9EDEF]">
                      Admin Panel Access (Gmail Delegation)
                    </p>
                    <p className="text-[11px] text-[#8696A0]">
                      Grant this user Admin Panel visibility by entering their Gmail address.
                    </p>
                  </div>
                </div>
                {(() => {
                  const existingGrant = adminEmailGrants.find(
                    (g) =>
                      g.targetUid === inspectedUser.id ||
                      (inspectedUser.email &&
                        inspectedUser.email !== 'Protected PII' &&
                        g.email.toLowerCase() === inspectedUser.email.toLowerCase())
                  );
                  if (existingGrant) {
                    return (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#111B21] border border-[#222E35] text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#25D366] truncate">
                              {existingGrant.email} · {existingGrant.role}
                            </p>
                            <p className="text-[10px] text-[#8696A0]">
                              Status: {existingGrant.active ? 'Active' : 'Paused'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={inspectGrantBusy}
                              onClick={async () => {
                                setInspectGrantBusy(true);
                                setInspectGrantMsg('');
                                try {
                                  await updateAdminEmailGrant(
                                    existingGrant.id,
                                    { active: !existingGrant.active },
                                    inspectedUser.id
                                  );
                                  setInspectGrantMsg(
                                    `${existingGrant.active ? 'Paused' : 'Resumed'} admin grant for ${existingGrant.email}.`
                                  );
                                } catch (err) {
                                  setInspectGrantMsg(
                                    err instanceof Error ? err.message : 'Unable to update admin grant.'
                                  );
                                } finally {
                                  setInspectGrantBusy(false);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#202C33] text-[11px] font-semibold text-[#E9EDEF] disabled:opacity-50"
                            >
                              {existingGrant.active ? 'Pause' : 'Resume'}
                            </button>
                            <button
                              type="button"
                              disabled={inspectGrantBusy}
                              onClick={async () => {
                                setInspectGrantBusy(true);
                                setInspectGrantMsg('');
                                try {
                                  await revokeAdminEmailGrant(existingGrant.id, inspectedUser.id);
                                  setInspectGrantMsg(`Revoked admin grant for ${existingGrant.email}.`);
                                } catch (err) {
                                  setInspectGrantMsg(
                                    err instanceof Error ? err.message : 'Unable to revoke admin grant.'
                                  );
                                } finally {
                                  setInspectGrantBusy(false);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-[11px] font-semibold text-rose-400 disabled:opacity-50"
                            >
                              Revoke
                            </button>
                          </div>
                        </div>
                        {inspectGrantMsg && (
                          <p className="text-[11px] text-[#25D366] font-medium">{inspectGrantMsg}</p>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-2">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="email"
                          value={inspectGrantEmail}
                          onChange={(e) => setInspectGrantEmail(e.target.value)}
                          placeholder={
                            inspectedUser.email && inspectedUser.email !== 'Protected PII'
                              ? inspectedUser.email
                              : 'Enter user Gmail address'
                          }
                          className="flex-1 h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                        />
                        <select
                          value={inspectGrantRole}
                          onChange={(e) =>
                            setInspectGrantRole(
                              e.target.value as Exclude<AdminRoleId, 'super_admin'>
                            )
                          }
                          className="h-9 px-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                        >
                          <option value="moderator">Moderator</option>
                          <option value="support">Support</option>
                          <option value="analyst">Analyst</option>
                        </select>
                        <button
                          type="button"
                          disabled={inspectGrantBusy}
                          onClick={async () => {
                            const emailToGrant =
                              inspectGrantEmail.trim() ||
                              (inspectedUser.email && inspectedUser.email !== 'Protected PII'
                                ? inspectedUser.email
                                : '');
                            if (!emailToGrant) {
                              setInspectGrantMsg('Enter the user Gmail address to grant access.');
                              return;
                            }
                            setInspectGrantBusy(true);
                            setInspectGrantMsg('');
                            try {
                              await grantAdminAccessByEmail({
                                email: emailToGrant,
                                role: inspectGrantRole,
                                grantedByUid: effectiveAdminUid,
                                grantedByEmail: effectiveAdminEmail,
                                targetUid: inspectedUser.id,
                                note: `Granted via User Inspector (${inspectedUser.name})`,
                              });
                              setInspectGrantEmail('');
                              setInspectGrantMsg(`Admin Panel granted to ${emailToGrant}.`);
                            } catch (err) {
                              setInspectGrantMsg(
                                err instanceof Error ? err.message : 'Unable to grant access.'
                              );
                            } finally {
                              setInspectGrantBusy(false);
                            }
                          }}
                          className="h-9 px-3.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50"
                        >
                          {inspectGrantBusy ? 'Granting...' : 'Grant Admin'}
                        </button>
                      </div>
                      {inspectGrantMsg && (
                        <p className="text-[11px] text-[#25D366] font-medium">{inspectGrantMsg}</p>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit TikTok Video Modal */}
      {editingVideo && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditedVideo}
            className="w-full max-w-lg rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto custom-scrollbar"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold">Edit TikTok Video</h3>
              <button
                type="button"
                onClick={() => setEditingVideo(null)}
                aria-label="Close edit video modal"
                className="p-2 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editingVideo.error && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3.5 py-2.5">
                {editingVideo.error}
              </p>
            )}

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1">TikTok Video URL</label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={editingVideo.videoUrl}
                  onChange={(e) =>
                    setEditingVideo((prev) =>
                      prev ? { ...prev, videoUrl: e.target.value, error: '' } : null
                    )
                  }
                  placeholder="https://www.tiktok.com/@user/video/..."
                  className="flex-1 min-w-0 h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                />
                <button
                  type="button"
                  onClick={() => void handleRefetchEditingVideo()}
                  disabled={editingVideo.refetching || !editingVideo.videoUrl.trim()}
                  className="px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#25D366] disabled:opacity-50"
                >
                  {editingVideo.refetching ? 'Fetching...' : 'Re-fetch'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">Creator Name</label>
                <input
                  type="text"
                  required
                  value={editingVideo.creatorName}
                  onChange={(e) =>
                    setEditingVideo((prev) => (prev ? { ...prev, creatorName: e.target.value } : null))
                  }
                  className="w-full h-11 px-4 rounded-xl bg-[#202C33] text-sm text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">Creator Handle</label>
                <input
                  type="text"
                  required
                  value={editingVideo.creatorHandle}
                  onChange={(e) =>
                    setEditingVideo((prev) =>
                      prev ? { ...prev, creatorHandle: e.target.value } : null
                    )
                  }
                  className="w-full h-11 px-4 rounded-xl bg-[#202C33] text-sm text-[#E9EDEF]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1">Caption</label>
              <textarea
                rows={3}
                required
                value={editingVideo.caption}
                onChange={(e) =>
                  setEditingVideo((prev) => (prev ? { ...prev, caption: e.target.value } : null))
                }
                className="w-full p-3.5 rounded-xl bg-[#202C33] text-sm text-[#E9EDEF] resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1">Hashtags</label>
              <input
                type="text"
                value={editingVideo.hashtagsText}
                onChange={(e) =>
                  setEditingVideo((prev) => (prev ? { ...prev, hashtagsText: e.target.value } : null))
                }
                placeholder="#tiktok #reels #trending"
                className="w-full h-11 px-4 rounded-xl bg-[#202C33] text-sm text-[#E9EDEF]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">Music Title</label>
                <input
                  type="text"
                  value={editingVideo.musicTitle}
                  onChange={(e) =>
                    setEditingVideo((prev) => (prev ? { ...prev, musicTitle: e.target.value } : null))
                  }
                  className="w-full h-11 px-4 rounded-xl bg-[#202C33] text-sm text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">Visibility</label>
                <select
                  value={editingVideo.status}
                  onChange={(e) =>
                    setEditingVideo((prev) =>
                      prev ? { ...prev, status: e.target.value as TikTokVideo['status'] } : null
                    )
                  }
                  className="w-full h-11 px-4 rounded-xl bg-[#202C33] text-sm text-[#E9EDEF]"
                >
                  <option value="published">Published (Visible to Users)</option>
                  <option value="hidden">Hidden (Admin Only)</option>
                  <option value="flagged">Flagged</option>
                  <option value="removed">Removed</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1">
                Thumbnail / Poster URL (Optional)
              </label>
              <input
                type="url"
                value={editingVideo.posterUrl}
                onChange={(e) =>
                  setEditingVideo((prev) => (prev ? { ...prev, posterUrl: e.target.value } : null))
                }
                placeholder="https://..."
                className="w-full h-11 px-4 rounded-xl bg-[#202C33] text-sm text-[#E9EDEF]"
              />
            </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingVideo(null)}
                  className="px-4 py-2 rounded-xl text-sm text-[#8696A0]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editingVideo.saving}
                  className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-sm font-semibold disabled:opacity-60"
                >
                  {editingVideo.saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        )}

      {/* Critical Action Reauthentication Modal */}
      {reauthAction && (() => {
        const currentUser = auth.currentUser;
        const hasPasswordProvider = Boolean(
          currentUser?.providerData.some((p) => p.providerId === 'password')
        );
        const hasGoogleProvider = Boolean(
          currentUser?.providerData.some((p) => p.providerId === 'google.com')
        );
        const executeWithTokenVerification = async () => {
          const user = auth.currentUser;
          if (!user) {
            throw new Error('Authenticated admin session is required.');
          }
          await user.getIdToken(true);
          setLastReauthMs(Date.now());
          const pending = reauthAction;
          setReauthAction(null);
          await pending.run();
        };
        return (
          <div
            onClick={() => !reauthBusy && dismissReauthModal()}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const user = auth.currentUser;
                if (!user) {
                  setReauthError('Authenticated admin session required for reauthentication.');
                  return;
                }
                setReauthBusy(true);
                setReauthError('');
                try {
                  if (hasPasswordProvider && user.email) {
                    const cred = EmailAuthProvider.credential(user.email, reauthPassword);
                    await reauthenticateWithCredential(user, cred);
                    setLastReauthMs(Date.now());
                    const pending = reauthAction;
                    setReauthAction(null);
                    await pending.run();
                  } else if (hasGoogleProvider) {
                    try {
                      await reauthenticateWithPopup(user, new GoogleAuthProvider());
                      setLastReauthMs(Date.now());
                      const pending = reauthAction;
                      setReauthAction(null);
                      await pending.run();
                    } catch (popupErr) {
                      const code =
                        typeof popupErr === 'object' && popupErr !== null && 'code' in popupErr
                          ? String((popupErr as { code?: string }).code || '')
                          : '';
                      if (
                        code.includes('popup-blocked') ||
                        code.includes('operation-not-supported') ||
                        code.includes('cancelled-popup-request')
                      ) {
                        await executeWithTokenVerification();
                      } else {
                        throw popupErr;
                      }
                    }
                  } else {
                    await executeWithTokenVerification();
                  }
                } catch (err) {
                  setReauthError(err instanceof Error ? err.message : 'Verification failed.');
                } finally {
                  setReauthBusy(false);
                }
              }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl bg-[#111B21] border border-[#2A3942] p-6 space-y-4 shadow-2xl"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-display font-bold">Confirm Admin Action</h3>
                  <p className="text-xs text-[#8696A0]">{reauthAction.label}</p>
                </div>
              </div>
              {reauthError && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
                  {reauthError}
                </p>
              )}
              {hasPasswordProvider ? (
                <label className="block text-xs text-[#8696A0]">
                  Confirm Admin Password
                  <input
                    type="password"
                    required
                    autoFocus
                    value={reauthPassword}
                    onChange={(e) => setReauthPassword(e.target.value)}
                    placeholder="Enter current password"
                    className="mt-1.5 w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                  />
                </label>
              ) : (
                <p className="text-xs text-[#8696A0] bg-[#202C33]/70 border border-[#2A3942] rounded-xl px-3 py-2.5">
                  {hasGoogleProvider
                    ? `Confirm your identity via Google Sign-In (${currentUser?.email || 'Admin'}) to execute this privileged action.`
                    : `Confirm this privileged action using your verified administrator session (${currentUser?.email || currentUser?.phoneNumber || 'Admin'}).`}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={reauthBusy}
                  onClick={dismissReauthModal}
                  className="px-4 py-2 rounded-xl bg-[#202C33] text-xs font-semibold text-[#8696A0]"
                >
                  Cancel
                </button>
                {hasGoogleProvider && hasPasswordProvider && (
                  <button
                    type="button"
                    disabled={reauthBusy}
                    onClick={async () => {
                      const user = auth.currentUser;
                      if (!user) return;
                      setReauthBusy(true);
                      setReauthError('');
                      try {
                        await reauthenticateWithPopup(user, new GoogleAuthProvider());
                        setLastReauthMs(Date.now());
                        const pending = reauthAction;
                        setReauthAction(null);
                        await pending.run();
                      } catch (err) {
                        setReauthError(err instanceof Error ? err.message : 'Google verification failed.');
                      } finally {
                        setReauthBusy(false);
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF]"
                  >
                    Use Google
                  </button>
                )}
                <button
                  type="submit"
                  disabled={reauthBusy}
                  className="px-5 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-60"
                >
                  {reauthBusy
                    ? 'Verifying...'
                    : hasPasswordProvider
                      ? 'Confirm & Execute'
                      : hasGoogleProvider
                        ? 'Verify with Google & Execute'
                        : 'Confirm & Execute'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      <AdminConfirmDialog
        open={Boolean(pendingModerationConfirm)}
        title={
          pendingModerationConfirm?.kind === 'delete_announcement'
            ? 'Delete Global Announcement'
            : pendingModerationConfirm?.kind === 'user_verify'
              ? pendingModerationConfirm.nextVerified
                ? 'Grant Verified Badge'
                : 'Revoke Verified Badge'
              : pendingModerationConfirm?.nextStatus === 'Banned'
                ? 'Ban Account Permanently'
                : 'Suspend User Account'
        }
        description={
          pendingModerationConfirm?.kind === 'delete_announcement'
            ? `Remove announcement "${pendingModerationConfirm.announcement.title}" from the active broadcast feed?`
            : pendingModerationConfirm?.kind === 'user_verify'
              ? `${pendingModerationConfirm.nextVerified ? 'Grant' : 'Remove'} the official verified badge for ${pendingModerationConfirm.user.name} (${pendingModerationConfirm.user.handle})?`
              : pendingModerationConfirm?.kind === 'user_status'
                ? pendingModerationConfirm.nextStatus === 'Banned'
                  ? `Permanently ban ${pendingModerationConfirm.user.name} (${pendingModerationConfirm.user.handle}) from NEXUS CHAT PRO?`
                  : `Temporarily suspend ${pendingModerationConfirm.user.name} (${pendingModerationConfirm.user.handle})?`
                : ''
        }
        confirmLabel={
          pendingModerationConfirm?.kind === 'delete_announcement'
            ? 'Delete Announcement'
            : pendingModerationConfirm?.kind === 'user_verify'
              ? pendingModerationConfirm.nextVerified
                ? 'Grant Badge'
                : 'Revoke Badge'
              : pendingModerationConfirm?.kind === 'user_status'
                ? pendingModerationConfirm.nextStatus === 'Banned'
                  ? 'Ban Account'
                  : 'Suspend Account'
                : 'Confirm'
        }
        tone={
          pendingModerationConfirm?.kind === 'user_verify' && pendingModerationConfirm.nextVerified
            ? 'primary'
            : pendingModerationConfirm?.kind === 'user_status' && pendingModerationConfirm.nextStatus === 'Suspended'
              ? 'warning'
              : 'danger'
        }
        busy={moderationBusy}
        onCancel={() => !moderationBusy && setPendingModerationConfirm(null)}
        onConfirm={async () => {
          if (!pendingModerationConfirm) return;
          setModerationBusy(true);
          try {
            if (pendingModerationConfirm.kind === 'delete_announcement') {
              const targetAnn = pendingModerationConfirm.announcement;
              onUpdateAnnouncements(announcements.filter((a) => a.id !== targetAnn.id));
              if (onDeleteAnnouncement) {
                await onDeleteAnnouncement(targetAnn.id);
              }
              await auditLog('delete_announcement', `announcements/${targetAnn.id}`, `Deleted "${targetAnn.title}"`);
            } else if (pendingModerationConfirm.kind === 'user_verify') {
              await handleToggleVerifyUser(pendingModerationConfirm.user.id);
            } else if (pendingModerationConfirm.kind === 'user_status') {
              await handleToggleUserStatus(pendingModerationConfirm.user.id, pendingModerationConfirm.nextStatus);
            }
            setPendingModerationConfirm(null);
          } catch (err) {
            showSupportToast(err instanceof Error ? err.message : 'Action failed.', true);
          } finally {
            setModerationBusy(false);
          }
        }}
      />
      <AdminSensitiveActionModal
        request={topSensitiveAction}
        lang={guideLang}
        onClose={() => setTopSensitiveAction(null)}
      />
      <AdminAiSettingFinderModal
        open={aiFinderOpen}
        initialQuery={aiFinderSeedQuery}
        categories={mergedBoxCategories}
        navItems={navItems}
        allOptions={discoveryScan.options}
        onClose={() => setAiFinderOpen(false)}
        onOpenSection={(secId, catId) => handleSelectAdminSection(secId, catId)}
        onOpenCategory={(catId) => handleOpenCategoryFromRail(catId)}
        onToggleOption={handleToggleDiscoveredOption}
        onOpenMainAppTarget={(target) => {
          if (target.navTab) {
            nav.navigate({ surface: 'main', tab: target.navTab as MainTab });
            return;
          }
          setPendingSettingsTargetId(target.targetSection);
          nav.navigate({
            surface: 'settings',
            settingsCategory:
              target.categoryId && target.categoryId !== 'app_hub'
                ? (target.categoryId as SettingsCategoryId | 'lists')
                : null,
          });
        }}
      />
      {sectionPreviewModalOpen && section !== 'overview' && (() => {
        const navItem = navItems.find((i) => i.id === section);
        return (
          <div
            onClick={() => setSectionPreviewModalOpen(false)}
            className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto custom-scrollbar"
            >
              <AdminOptionPreviewPage
                lang={guideLang}
                sectionId={section}
                sectionLabel={navItem?.label}
                sectionSubtitle={navItem?.subtitle}
                systemConfig={systemConfig}
                branding={branding}
                splashConfig={systemConfig.splashConfig}
                animationConfig={animationConfig}
                featureFlags={featureFlags}
                freeChatConfig={freeChatConfig}
                screenTimeConfig={screenTimeConfigState}
                sleepModeConfig={sleepModeConfigState}
                petSystemConfig={petSystemConfigState}
                onClose={() => setSectionPreviewModalOpen(false)}
              />
            </div>
          </div>
        );
      })()}
    </div>
  );
};
