import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  onIdTokenChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { collection, doc, DocumentData, limit, onSnapshot, query, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Clapperboard,
  Download,
  Fingerprint,
  Gamepad2,
  Lock,
  Settings as SettingsIcon,
  Shield,
  UserCircle2,
  X,
} from 'lucide-react';
import { isChunkLoadError, recoverFromChunkError } from './components/ErrorBoundary';
import { UpdateNotificationBanner } from './components/UpdateNotificationBanner';
import { MaintenanceOverlay } from './components/MaintenanceOverlay';
import { MaintenanceCompleteModal } from './components/MaintenanceCompleteModal';
import { ForceUpdateOverlay } from './components/ForceUpdateOverlay';
import { UserUpdateHistoryModal } from './components/UserUpdateHistoryModal';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINT_JUST_RESTARTED_KEY,
  MAINT_SEEN_COMPLETED_KEY,
  buildMaintenanceCompleteMessage,
  diffSystemConfigChanges,
  formatCountdownCompact,
  isMaintenanceEffectivelyActive,
  isMaintenanceTimerExpired,
  mergeMaintenanceChanges,
} from './utils/maintenanceHelpers';
import { sendSmartAdminNotification } from './services/smartNotificationService';
import { ScreenTimeWarningBanner } from './components/ScreenTimeOverlays';
import { WakeUpWelcomeBanner } from './components/SleepModeOverlay';
import { useDigitalWellbeing } from './hooks/useDigitalWellbeing';
import { ANIMATION_SYSTEM_CONTROL } from './config/animationControl';
import {
  getLatestQuotaGuardStatus,
  refreshQuotaGuardStatus,
  subscribeQuotaGuardStatus,
  type PublicQuotaGuardPayload,
} from './services/quotaGuardService';
import {
  auth,
  authPersistenceReady,
  db,
  hasPersistedFirebaseAuthSession,
  isOfflineFirestoreError,
  waitForAuthSettlement,
} from './firebase';
import { setDiscoveredPublicBackendUrl } from './services/apiClient';
import {
  addContactToFirestore,
  cacheAppearanceLocally,
  cacheUserProfileLocally,
  createAnnouncementInFirestore,
  deleteAnnouncementInFirestore,
  deleteTikTokVideoFromFirestore,
  deleteUserDevice,
  fetchAdminLiveMetrics,
  fetchManagedUsersPageForAdmin,
  fetchMyModerationStatus,
  fetchPeersVerifiedMap,
  fetchPublicUserProfile,
  fetchSystemConfigAndAnnouncements,
  getCachedAppearanceLocally,
  getCachedUserProfileLocally,
  getCachedUserSettings,
  getPendingRegistrationPhone,
  hashAppLockPin,
  loadUserBundle,
  PeerVisibilityPermissions,
  RecoveredProfileDraft,
  removeContactFromFirestore,
  resolvePeerPrivacyPolicy,
  resolveReportInFirestore,
  saveSystemConfigToFirestore,
  saveTikTokVideoToFirestore,
  searchUserByUsernameOrPhone,
  submitReportToFirestore,
  subscribeContacts,
  subscribeReportsForAdmin,
  subscribeSystemConfig,
  subscribeTikTokVideos,
  syncUserSettings,
  toggleAnnouncementInFirestore,
  updateOwnProfile,
  updatePresence,
  updateTikTokVideoEngagementInFirestore,
  updateTikTokVideoInFirestore,
  updateTikTokVideoStatusInFirestore,
  upsertUserModeration,
  verifyAdminAccess,
} from './services/firebaseUserService';
import {
  adminAccessCache,
  clearAllFirestoreCaches,
  subscribeFirestoreQuotaWarning,
} from './services/firestoreCache';
import {
  subscribeFirebaseResilience,
  subscribeResilienceRecovery,
  triggerFirebaseRecoveryProbe,
} from './services/firebaseResilienceService';
import {
  fetchMySuspensionStatus,
  MessageGuardResult,
  setAiHarassmentShieldEnabled,
  setLocalAccountSuspended,
  UserSuspensionAppeal,
  UserSuspensionRestriction,
} from './services/ai360Service';
import {
  clearMetaAiHistory,
  clearMetaAiMessagesInFirestore,
  isMetaAiDeletedLocally,
  loadMetaAiHistory,
  META_AI_CONTACT_ID,
  MetaAiMessage,
  saveMetaAiHistory,
  saveMetaAiMessageToFirestore,
  setMetaAiDeletedLocally,
  subscribeMetaAiFriendConfig,
  subscribeMetaAiMessages,
} from './services/metaAiService';
import {
  AuthorizedChatSummary,
  recordUserAppActivityClient,
  trackAiFriendNotificationClick,
} from './services/aiFriendshipService';
import {
  SUPPORT_AI_CONTACT_ID,
  ensureSuperAdminVisibilityBootstrapped,
  markSupportThreadReadByUser,
  subscribeAdminVisibilityConfig,
  subscribeAiSupportConfig,
  subscribeMyAdminVisibilityAccess,
  subscribeMySupportRequests,
  subscribeSupportConversation,
  subscribeSupportMessages,
} from './services/supportKnowledgeService';
import {
  addMemberToGroupInFirestore,
  archiveAllChatsForUser,
  attachRtdbPresenceListener,
  blockUserInFirestore,
  buildRealChatBackupPayload,
  clearAllChatsForUser,
  clearCallLogsInFirestore,
  createCommunityInFirestore,
  createGroupChatInFirestore,
  deleteAllChatsForUser,
  deleteChatForUser,
  deleteMessageForEveryone,
  deleteMessageForSelf,
  editOwnMessage,
  ensurePrivateChat,
  fetchOlderMessagesPage,
  GroupChatDoc,
  markPrivateChatDeliveredFromSummary,
  markPrivateMessagesStatus,
  mergeConversationsFromFirestore,
  PeerPresenceDoc,
  PrivateChatDoc,
  removeMemberFromGroupInFirestore,
  rsvpGroupEventInFirestore,
  saveCallLogToFirestore,
  sendChatMessage,
  setRealtimePresence,
  setTypingState,
  subscribeBlockedByOthers,
  subscribeBlockedUsers,
  subscribeCallLogs,
  subscribeCommunities,
  subscribeGroupChats,
  subscribeLatestMessages,
  subscribePeerPresence,
  subscribePrivateChats,
  subscribeTypingState,
  subscribeUserChatEntries,
  toggleGroupAdminRoleInFirestore,
  toggleJoinCommunityInFirestore,
  toggleMessageReaction,
  toggleMessageStarred,
  togglePinMessageInFirestore,
  unblockUserInFirestore,
  updateChatDisappearingTimer,
  updateGroupMetadataInFirestore,
  upsertUserChatPreferences,
  UserChatEntryDoc,
  voteOnPollInFirestore,
} from './services/chatService';
import { uploadChatMediaFile } from './services/chatMediaService';
import {
  cleanupExpiredStoriesForUser,
  deleteStory,
  FirestoreStoryRecord,
  groupStoriesIntoContacts,
  incrementStoryReplyCount,
  publishStory,
  recordStoryView,
  saveUserStoryPrefs,
  subscribeActiveStories,
  subscribeUserStoryPrefs,
  toggleStoryReaction,
} from './services/storyService';
import {
  broadcastClearChatNotification,
  claimIncomingMessageNotificationSlot,
  clearSwAuthContext,
  closeLocalChatNotifications,
  disablePushNotificationsForUser,
  isWithinDndWindow,
  playNotificationTone,
  setupPushNotificationsForUser,
  subscribePushLifecycleListeners,
  syncAppUnreadBadge,
  syncExistingPushSubscription,
  syncPushPreferences,
  syncSwActiveChatState,
  syncSwAuthContext,
  syncSwBrandingContext,
  triggerDeviceVibration,
  triggerIncomingMessageNotification,
} from './services/notificationService';
import {
  getOfficialAdminDisplayMeta,
  isOfficialAdminAccount,
} from './services/officialAdminService';
import {
  setOfficialAdminChatAiPaused,
  submitBackgroundAiJob,
} from './services/aiJobService';
import {
  canUseFeature,
  getCachedAppBranding,
  invalidateBrandingBrowserCaches,
  recordRealFeatureUsage,
  setActiveFeatureEvalContext,
  subscribeAdminRoleMatrix,
  subscribeAppBranding,
  subscribeCustomFeatures,
  subscribeFeatureFlags,
  subscribeUserFeatureOverride,
} from './services/featureService';
import {
  sanitizeExternalActionUrl,
  subscribeCustomPages,
  subscribeDynamicUiConfig,
  subscribeDynamicUiItems,
} from './services/dynamicUiService';
import {
  dismissSmartNotifications,
  markSmartNotificationsRead,
  markSmartNotificationsUnread,
  subscribeUserNotificationReads,
  subscribeUserSmartNotifications,
} from './services/smartNotificationService';
import {
  clearAllInboxNotifications,
  deleteInboxNotification,
  emitClientGlobalNotificationEvent,
  fetchOlderInboxNotifications,
  markAllInboxNotificationsRead,
  setInboxNotificationReadState,
  subscribeGlobalNotificationConfig,
  subscribeUserInboxNotifications,
} from './services/globalNotificationService';
import {
  getWelcomeNoticeToken,
  markWelcomeNoticeSeen,
  shouldShowWelcomeNotice,
  subscribeWelcomeNotice,
} from './services/welcomeNoticeService';
import {
  cacheConversationsLocally,
  enqueuePendingMessage,
  flushPendingQueue,
  getPendingQueue,
  hydrateCachedConversationsFromIndexedDB,
  hydrateOfflineQueueFromIndexedDB,
  isPermanentQueueError,
  loadCachedConversations,
  MAX_AUTO_QUEUE_RETRIES,
  removePendingMessage,
  updatePendingMessageStatus,
  updatePendingMessageText,
} from './services/offlineQueueService';
import {
  getTrustedServerNowMs,
  setConnectivitySyncing,
  subscribeConnectivity,
} from './services/connectivityService';
import {
  evaluateUnlimitedChatStatus,
  recordPendingSyncSuccess,
  subscribeGlobalUnlimitedConfig,
  subscribeMyUserChatAccess,
} from './services/unlimitedChatService';
import {
  playExperienceSound,
  resolveSelectedSoundItem,
  saveUserExperiencePrefs,
  subscribeExperienceCenterConfig,
  subscribeExperienceSounds,
  subscribeUserExperiencePrefs,
} from './services/experienceCenterService';
import {
  getCachedChatThemesConfig,
  getCachedCustomChatThemes,
  mergeThemeCatalog,
  subscribeChatThemesCatalog,
  subscribeChatThemesConfig,
  type ChatThemesAdminConfig,
  type NexusChatThemeItem,
} from './services/chatThemesService';
import {
  BiometricCapabilities,
  clearPendingPasskeyGate,
  getBiometricCapabilities,
  getLocalSessionStartedMs,
  getPendingPasskeyGate,
  markCurrentDeviceTrusted,
  recordCurrentSecuritySession,
  recordTrustedLoginSession,
  subscribeUserPasskeys,
  subscribeUserSecurity,
  usePendingPasskeyGate,
  verifyPasskeyAssertion,
  verifySensitiveActionAuth,
} from './services/securityCenterService';
import {
  SeasonalAnimationProvider,
  SeasonalOverlayLayer,
  SeasonalAnimationConfig,
  loadSeasonalConfigLocal,
  subscribeSeasonalConfig,
} from './components/SeasonalAnimationSystem';
import {
  formatCheckoutMoney,
  NexusCheckoutTransactionRecord,
  verifyHostedCheckoutSession,
} from './services/nexusCheckoutService';
import { recordBytesSaved, recordNetworkUsage } from './services/networkUsageService';
import { deliverDueScheduledMessages } from './services/nextGenService';
import { useScrollRestoration } from './hooks/useScrollRestoration';
import { useBackOverlay, useNavigation } from './contexts/NavigationContext';
import { AppSurface, HOME_ROUTE } from './services/navigationHistory';
import {
  clearAllLocalNicknames,
  NicknameMap,
  setUserNickname,
  subscribeUserNicknames,
} from './services/nicknameService';
import {
  computeOnThisDayFromConversations,
  deleteProfileVisitor,
  fetchFriendLatestSharedMoods,
  recordProfileVisit,
  subscribeCustomBadges,
  subscribeProfileVisitors,
  subscribeUserAssignedBadges,
} from './services/personalSpacesService';
import type { FriendshipSpaceTab } from './components/FriendshipHubView';
import type { PersonalSanctuaryTab } from './components/PersonalSanctuaryModal';
import {
  DEFAULT_EXPANSION_CONFIG,
  ExpansionConfig,
  ExpansionTabId,
  ExpansionThemeStoreItem,
} from './types';
import { subscribeExpansionConfig } from './services/expansionService';
import {
  flushFreeChatPending,
  FREE_CHAT_EXPIRED_MESSAGE,
  getFreeChatPending,
  subscribeFreeChatConfig,
} from './services/freeChatService';
import { getHtmlLangCode, getTranslations } from './i18n/translations';
import {
  answerIncomingWebRtcCall,
  initiateOutgoingWebRtcCall,
  ManagedCallSession,
  rejectOrBusyIncomingCall,
  requestCallMediaStream,
  startRingToneLoop,
  subscribeIncomingCalls,
} from './services/webrtcCallService';
import {
  fetchMyFollowEdges,
  reconcileOwnDiscoverCounts,
  subscribeIncomingFollowRequests,
  syncOwnDiscoverProfile,
  updateDiscoverPrivacySettings,
} from './services/discoverService';
import {
  getCachedSplashConfig,
  subscribePublicSplashConfig,
} from './services/splashService';
import {
  saveBrandingAnimationsConfig,
  subscribeToBrandingAnimationsConfig,
} from './services/brandingAnimationService';
import {
  ensurePrimarySuperAdminRecord,
  isPrimarySuperAdminEmail,
} from './services/adminGovernanceService';
import { triggerGoodbyeVoice, triggerWelcomeVoiceOnce } from './services/welcomeVoiceService';
import { subscribeToAppInfo } from './services/appInfoService';
import { AnimatedAppName } from './components/AnimatedAppName';
import {
  saveDiscoverModuleConfig,
  subscribeToDiscoverModuleConfig,
} from './services/discoverSocialExtrasService';
import {
  PRIMARY_APP_ID,
  subscribeManagedApps,
} from './services/managedAppsService';
import {
  BillingStatusResponse,
  fetchBillingStatus,
  fetchPublicPlanBadges,
  isSubscriptionActive,
  isSubscriptionActiveWithBlueBadge,
  PublicPlanBadgeEntry,
} from './services/planPaymentService';
import {
  INITIAL_ANNOUNCEMENTS,
  INITIAL_PROFILE,
  INITIAL_SETTINGS,
  INITIAL_SYSTEM_CONFIG,
} from './data/appDefaults';
import {
  AdminLiveStats,
  AdminRoleMatrix,
  AdminUser,
  AdminVisibilityConfig,
  AiSupportAssistantConfig,
  AnimationPageScope,
  Announcement,
  AppAnimationConfig,
  AppBrandingConfig,
  AppInfoConfig,
  AppSettings,
  BlockedUserRecord,
  CallRecord,
  Community,
  ConnectivityMode,
  ContactRecord,
  ContentReport,
  Conversation,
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
  DEFAULT_EXPERIENCE_CENTER_CONFIG,
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_GLOBAL_UNLIMITED_CHAT_CONFIG,
  DEFAULT_USER_EXPERIENCE_PREFS,
  DEFAULT_WELCOME_NOTICE,
  DisappearingTimerOption,
  DiscoverFollowRecord,
  DiscoverModuleConfig,
  DiscoverPost,
  DiscoverProfile,
  DiscoverVideo,
  DynamicDestinationType,
  DynamicUiConfig,
  DynamicUiItem,
  ExperienceCenterConfig,
  ExperienceSoundItem,
  FeatureFlagsConfig,
  FreeChatGlobalConfig,
  DEFAULT_FREE_CHAT_CONFIG,
  GlobalUnlimitedChatConfig,
  HeadsUpNotificationItem,
  LocationData,
  UserChatAccessRecord,
  UserExperiencePrefs,
  MainTab,
  ManagedAppRecord,
  Message,
  MessageType,
  MetaAiFriendConfig,
  DEFAULT_META_AI_FRIEND_CONFIG,
  PasskeyCredentialRecord,
  PendingQueuedMessage,
  PinnedMessageInfo,
  PollData,
  PublicUserRecord,
  ReplyReference,
  SettingsCategoryId,
  SmartNotificationRecord,
  SplashScreenConfig,
  SpotifyTrackAttachment,
  SubscriptionPlanId,
  SupportConversationDoc,
  SupportMessageRecord,
  SupportRequestRecord,
  SystemConfig,
  TikTokVideo,
  UserDeviceRecord,
  UserFeatureOverrideRecord,
  UserNotificationReadsRecord,
  UserProfile,
  UserStoryPrefs,
  UserUpdateReceiptRecord,
  WebRtcCallSignal,
  WelcomeNoticeConfig,
  WelcomeNoticeCtaAction,
  AppUpdateReleaseRecord,
  CompanionPrivacyConfig,
  CustomBadgeDefinition,
  DEFAULT_COMPANION_PRIVACY,
  DEFAULT_PRIVATE_VAULT_CONFIG,
  GroupEventData,
  MemoryBookmarkRecord,
  MoodCalendarEntry,
  OnThisDayMemoryItem,
  PerChatUniversePrefs,
  PresenceStatusMode,
  PrivateVaultConfig,
  ProfileVisitorRecord,
  GameInviteRecord,
  GameRoomState,
  GlobalInboxNotification,
  GlobalNotificationControlConfig,
  NexusNotificationCategory,
  NexusNotificationDestination,
  ChatStreakRecord,
  DEFAULT_CLIENT_STREAK_CONFIG,
  StreakConfig,
  UserStreakPrefs,
} from './types';
import {
  getDhakaDateKeyClient,
  loadLocalStreakPrefs,
  subscribeStreakConfig,
  subscribeUserChatStreaks,
  subscribeUserStreakPrefs,
} from './services/streakService';
import type { UnifiedNotificationItem } from './components/UserNotificationsModal';
import { BottomNav } from './components/BottomNav';
import { ChatsView } from './components/ChatsView';
import { BrandLogo } from './components/BrandLogo';
import { SplashScreen } from './components/SplashScreen';
import { DynamicAnimationLayer } from './components/DynamicAnimationLayer';
import { BackgroundLoadingBadge, NexusLoader } from './components/NexusLoader';
import type { PublishStoryInput, StoryAudiencePerson } from './components/UpdatesView';
import type { RealStorageStats } from './components/SettingsView';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const mod = await factory();
        if (!mod || !mod.default) {
          throw new Error('Failed to fetch dynamically imported module: missing default export');
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err)) throw err;
        await new Promise<void>((resolve) => window.setTimeout(resolve, 900));
      }
    }
    if (isChunkLoadError(lastError)) {
      await recoverFromChunkError();
    }
    throw lastError;
  });
}

const ChatThreadView = lazyWithRetry(() =>
  import('./components/ChatThreadView').then((m) => ({ default: m.ChatThreadView }))
);
const MetaAiThreadView = lazyWithRetry(() =>
  import('./components/MetaAiThreadView').then((m) => ({ default: m.MetaAiThreadView }))
);
const SupportAiThreadView = lazyWithRetry(() =>
  import('./components/SupportAiThreadView').then((m) => ({ default: m.SupportAiThreadView }))
);
const UpdatesView = lazyWithRetry(() =>
  import('./components/UpdatesView').then((m) => ({ default: m.UpdatesView }))
);
const TikTokView = lazyWithRetry(() =>
  import('./components/TikTokView').then((m) => ({ default: m.TikTokView }))
);
const DiscoverView = lazyWithRetry(() =>
  import('./components/DiscoverView').then((m) => ({ default: m.DiscoverView }))
);
const PublicProfileModal = lazyWithRetry(() =>
  import('./components/PublicProfileModal').then((m) => ({ default: m.PublicProfileModal }))
);
const CommunitiesView = lazyWithRetry(() =>
  import('./components/CommunitiesView').then((m) => ({ default: m.CommunitiesView }))
);
const CallsView = lazyWithRetry(() =>
  import('./components/CallsView').then((m) => ({ default: m.CallsView }))
);
const ProfileView = lazyWithRetry(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const AdminLoginView = lazyWithRetry(() =>
  import('./components/AdminLoginView').then((m) => ({ default: m.AdminLoginView }))
);
const AdminDashboardView = lazyWithRetry(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const NexusFreeChatView = lazyWithRetry(() =>
  import('./components/NexusFreeChatView').then((m) => ({ default: m.NexusFreeChatView }))
);
const NexusExperienceCenterModal = lazyWithRetry(() =>
  import('./components/NexusExperienceCenterModal').then((m) => ({
    default: m.NexusExperienceCenterModal,
  }))
);
const PrivateVaultPinModal = lazyWithRetry(() =>
  import('./components/NextGenModals').then((m) => ({
    default: m.PrivateVaultPinModal,
  }))
);
const ScheduledMessagesModal = lazyWithRetry(() =>
  import('./components/NextGenModals').then((m) => ({
    default: m.ScheduledMessagesModal,
  }))
);
const CameraModal = lazyWithRetry(() =>
  import('./components/CameraModal').then((m) => ({ default: m.CameraModal }))
);
const ActiveCallOverlay = lazyWithRetry(() =>
  import('./components/ActiveCallOverlay').then((m) => ({ default: m.ActiveCallOverlay }))
);
const IncomingCallModal = lazyWithRetry(() =>
  import('./components/ActiveCallOverlay').then((m) => ({ default: m.IncomingCallModal }))
);
const HeadsUpNotificationBanner = lazyWithRetry(() =>
  import('./components/HeadsUpNotificationBanner').then((m) => ({
    default: m.HeadsUpNotificationBanner,
  }))
);
const NewChatModal = lazyWithRetry(() =>
  import('./components/QuickModals').then((m) => ({ default: m.NewChatModal }))
);
const ReportModal = lazyWithRetry(() =>
  import('./components/QuickModals').then((m) => ({ default: m.ReportModal }))
);
const StarredModal = lazyWithRetry(() =>
  import('./components/QuickModals').then((m) => ({ default: m.StarredModal }))
);
const ProfileSetupView = lazyWithRetry(() =>
  import('./components/ProfileSetupView').then((m) => ({ default: m.ProfileSetupView }))
);
const UserProfileModal = lazyWithRetry(() =>
  import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal }))
);
const GroupInfoModal = lazyWithRetry(() =>
  import('./components/GroupInfoModal').then((m) => ({ default: m.GroupInfoModal }))
);
const VerifyEmailView = lazyWithRetry(() =>
  import('./components/VerifyEmailView').then((m) => ({ default: m.VerifyEmailView }))
);
const WelcomeNoticeModal = lazyWithRetry(() =>
  import('./components/WelcomeNoticeModal').then((m) => ({ default: m.WelcomeNoticeModal }))
);
const PWAInstallModal = lazyWithRetry(() =>
  import('./components/PWAInstallModal').then((m) => ({ default: m.PWAInstallModal }))
);
const DeviceVerificationView = lazyWithRetry(() =>
  import('./components/DeviceVerificationView').then((m) => ({
    default: m.DeviceVerificationView,
  }))
);
const QrConnectModal = lazyWithRetry(() =>
  import('./components/QrConnectModal').then((m) => ({ default: m.QrConnectModal }))
);
const AppShareModal = lazyWithRetry(() =>
  import('./components/AppShareModal').then((m) => ({ default: m.AppShareModal }))
);
const PasswordResetPage = lazyWithRetry(() =>
  import('./components/PasswordResetPage').then((m) => ({ default: m.PasswordResetPage }))
);
const FriendshipHubView = lazyWithRetry(() =>
  import('./components/FriendshipHubView').then((m) => ({ default: m.FriendshipHubView }))
);
const PersonalSanctuaryModal = lazyWithRetry(() =>
  import('./components/PersonalSanctuaryModal').then((m) => ({
    default: m.PersonalSanctuaryModal,
  }))
);
const ExpansionHubModal = lazyWithRetry(() =>
  import('./components/expansion/ExpansionHubModal').then((m) => ({
    default: m.ExpansionHubModal,
  }))
);
const CustomPageModal = lazyWithRetry(() =>
  import('./components/CustomPageModal').then((m) => ({ default: m.CustomPageModal }))
);
const UserNotificationsModal = lazyWithRetry(() =>
  import('./components/UserNotificationsModal').then((m) => ({
    default: m.UserNotificationsModal,
  }))
);
const GamesHubView = lazyWithRetry(() =>
  import('./components/games/GamesHubView').then((m) => ({
    default: m.GamesHubView,
  }))
);
const NexusBankView = lazyWithRetry(() =>
  import('./components/bank/NexusBankView').then((m) => ({
    default: m.NexusBankView,
  }))
);
const MotionStudioRuntime = lazyWithRetry(() =>
  import('./components/MotionStudioRuntime').then((m) => ({
    default: m.MotionStudioRuntime,
  }))
);
const NexusUnifiedMailView = lazyWithRetry(() =>
  import('./components/mail/NexusUnifiedMailView').then((m) => ({
    default: m.NexusUnifiedMailView,
  }))
);
const NexusSuperAppHub = lazyWithRetry(() =>
  import('./components/superapp/NexusSuperAppHub').then((m) => ({
    default: m.NexusSuperAppHub,
  }))
);
const SmartMatchStudioModal = lazyWithRetry(() =>
  import('./components/SmartMatchStudioModal').then((m) => ({
    default: m.SmartMatchStudioModal,
  }))
);
const Nexus3DStudioModal = lazyWithRetry(() =>
  import('./components/Nexus3DStudioModal').then((m) => ({
    default: m.Nexus3DStudioModal,
  }))
);
const NameDropProModal = lazyWithRetry(() =>
  import('./components/NameDropProModal').then((m) => ({
    default: m.NameDropProModal,
  }))
);
const NexusMarketplaceProModal = lazyWithRetry(() =>
  import('./components/marketplace/NexusMarketplaceProModal').then((m) => ({
    default: m.NexusMarketplaceProModal,
  }))
);
const PublicBuyerProfileModal = lazyWithRetry(() =>
  import('./components/marketplace/PublicBuyerProfileModal').then((m) => ({
    default: m.PublicBuyerProfileModal,
  }))
);
import {
  MarketplaceIdentityActionProvider,
  type MarketplaceOpenTarget,
} from './services/marketplaceIdentityService';
const BlueBadgePurchaseModal = lazyWithRetry(() =>
  import('./components/BlueBadgePurchaseModal').then((m) => ({
    default: m.BlueBadgePurchaseModal,
  }))
);
const StreakModal = lazyWithRetry(() =>
  import('./components/StreakModal').then((m) => ({
    default: m.StreakModal,
  }))
);
const PhoneLoginView = lazyWithRetry(() =>
  import('./components/PhoneLoginView').then((m) => ({
    default: m.PhoneLoginView,
  }))
);
const SettingsView = lazyWithRetry(() =>
  import('./components/SettingsView').then((m) => ({
    default: m.SettingsView,
  }))
);
const GlobalNexusMusicHost = lazyWithRetry(() =>
  import('./components/music/GlobalNexusMusicHost').then((m) => ({
    default: m.GlobalNexusMusicHost,
  }))
);
const GlobalGameInvitesModal = lazyWithRetry(() =>
  import('./components/games/GlobalGameInvitesModal').then((m) => ({
    default: m.GlobalGameInvitesModal,
  }))
);
const AccountSuspendedScreen = lazyWithRetry(() =>
  import('./components/AccountSuspendedScreen').then((m) => ({
    default: m.AccountSuspendedScreen,
  }))
);
const ScreenTimeExpiredOverlay = lazyWithRetry(() =>
  import('./components/ScreenTimeOverlays').then((m) => ({
    default: m.ScreenTimeExpiredOverlay,
  }))
);
const SleepModeOverlay = lazyWithRetry(() =>
  import('./components/SleepModeOverlay').then((m) => ({
    default: m.SleepModeOverlay,
  }))
);
const FloatingStreakButton = lazyWithRetry(() =>
  import('./components/FloatingStreakButton').then((m) => ({
    default: m.FloatingStreakButton,
  }))
);
const AppGuideOverlay = lazyWithRetry(() =>
  import('./components/AppGuideOverlay').then((m) => ({
    default: m.AppGuideOverlay,
  }))
);
import { subscribeMyGameInvites, subscribeSentGameInvites } from './services/gamesMultiplayerService';
import { playGameSfx } from './utils/gameAudio';
import { useAppGuide } from './contexts/GuideContext';
import { rememberProfileForEmail } from './utils/authProfileCache';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  setBeforeApplyUpdateHook,
  setUpdateCallActivityGuard,
  syncRemoteUpdatePolicy,
  useAppUpdate,
} from './services/appUpdateService';
import {
  recordUserUpdateReceipt,
  subscribeAppUpdateReleases,
  subscribeUserUpdateReceipts,
} from './services/appUpdateHistoryService';

type AuthStatus =
  | 'loading'
  | 'unauthenticated'
  | 'auth-error'
  | 'verify-email'
  | 'incomplete-profile'
  | 'authenticated';

function hasActiveDynamicBackground(
  animConfig: AppAnimationConfig,
  scope: AnimationPageScope
): boolean {
  const pageBg = scope !== 'global' ? animConfig.pageBackgrounds?.[scope] : undefined;
  const bg =
    pageBg && (pageBg.effect !== 'none' || pageBg.imageUrl || pageBg.gradientCss)
      ? pageBg
      : animConfig.globalBackground;
  if (!bg) return false;
  const hasImage = Boolean(bg.imageUrl && bg.imageUrl.trim());
  const hasGradient = Boolean(bg.gradientCss && bg.gradientCss.trim());
  const hasEffect = Boolean(animConfig.enabled && bg.effect && bg.effect !== 'none');
  return hasImage || hasGradient || hasEffect;
}

export default function App() {
  const nav = useNavigation();
  const surface = nav.currentRoute.surface;
  const activeTab = nav.currentRoute.tab;
  const activeChatId = nav.currentRoute.chatId;
  const settingsInitialCategory =
    nav.currentRoute.surface === 'settings'
      ? nav.currentRoute.settingsCategory ?? null
      : null;

  const setSurface = useCallback(
    (next: AppSurface | ((prev: AppSurface) => AppSurface)) => {
      nav.navigate((prev) => ({
        ...prev,
        surface: typeof next === 'function' ? next(prev.surface) : next,
      }));
    },
    [nav]
  );

  const setActiveTab = useCallback(
    (next: MainTab | ((prev: MainTab) => MainTab)) => {
      nav.navigate((prev) => ({
        ...prev,
        surface: 'main',
        tab: typeof next === 'function' ? next(prev.tab) : next,
      }));
    },
    [nav]
  );

  const setActiveChatId = useCallback(
    (next: string | null | ((prev: string | null) => string | null)) => {
      nav.navigate((prev) => ({
        ...prev,
        chatId: typeof next === 'function' ? next(prev.chatId) : next,
      }));
    },
    [nav]
  );

  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [authErrorMsg, setAuthErrorMsg] = useState<string | null>(null);
  const [authRetrying, setAuthRetrying] = useState(false);
  const [recoveredProfileDraft, setRecoveredProfileDraft] = useState<RecoveredProfileDraft | null>(null);
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [backgroundPriorityReady, setBackgroundPriorityReady] = useState(false);
  const [gamesHubState, setGamesHubState] = useState<{
    open: boolean;
    roomCode?: string;
    initialRoom?: GameRoomState;
  }>(() => {
    try {
      const code = new URLSearchParams(window.location.search).get('gameRoom');
      return code ? { open: true, roomCode: code } : { open: false };
    } catch {
      return { open: false };
    }
  });
  const [nexusBankOpen, setNexusBankOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [superAppOpen, setSuperAppOpen] = useState(false);
  const [marketplaceOpen, setMarketplaceOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      const qs = new URLSearchParams(window.location.search);
      return qs.get('marketplace') === '1' || window.location.hash.toLowerCase().includes('marketplace');
    } catch {
      return false;
    }
  });
  const [marketplaceLaunchTarget, setMarketplaceLaunchTarget] =
    useState<MarketplaceOpenTarget | null>(null);
  const [buyerProfileModalState, setBuyerProfileModalState] = useState<{
    open: boolean;
    target: { uid: string; name: string; avatar?: string; username?: string } | null;
  }>({ open: false, target: null });
  const [smartMatchOpen, setSmartMatchOpen] = useState(false);
  const [studio3DOpen, setStudio3DOpen] = useState(false);
  const [seasonalConfig, setSeasonalConfig] = useState<SeasonalAnimationConfig>(() =>
    loadSeasonalConfigLocal()
  );
  const [streakConfig, setStreakConfig] = useState<StreakConfig>(DEFAULT_CLIENT_STREAK_CONFIG);
  const [chatStreaks, setChatStreaks] = useState<ChatStreakRecord[]>([]);
  const [streakPrefs, setStreakPrefs] = useState<UserStreakPrefs>(() =>
    loadLocalStreakPrefs(authUser?.uid || '')
  );
  const [streakModalState, setStreakModalState] = useState<{ open: boolean; chatId?: string }>({
    open: false,
  });

  useEffect(() => {
    const listenRemote = authStatus === 'authenticated';
    return subscribeSeasonalConfig(setSeasonalConfig, listenRemote);
  }, [authStatus]);

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    return subscribeStreakConfig(setStreakConfig);
  }, [authStatus]);

  const streakGraceMinutes = streakConfig.gracePeriodMinutes;
  useEffect(() => {
    if (authStatus !== 'authenticated' || !authUser?.uid || adminAuthenticated) {
      setChatStreaks([]);
      return;
    }
    const effectiveCfg: StreakConfig = {
      ...DEFAULT_CLIENT_STREAK_CONFIG,
      gracePeriodMinutes: streakGraceMinutes,
    };
    const unsubPrefs = subscribeUserStreakPrefs(authUser.uid, setStreakPrefs);
    const unsubStreaks = subscribeUserChatStreaks(authUser.uid, effectiveCfg, setChatStreaks);
    return () => {
      unsubPrefs();
      unsubStreaks();
    };
  }, [adminAuthenticated, authStatus, authUser?.uid, streakGraceMinutes]);
  const [checkoutReturnBanner, setCheckoutReturnBanner] = useState<{
    status: 'verifying' | 'success' | 'pending' | 'cancelled' | 'error';
    message: string;
    tx?: NexusCheckoutTransactionRecord;
  } | null>(null);
  const checkoutReturnHandledRef = useRef<string | null>(null);
  const [incomingGameInvites, setIncomingGameInvites] = useState<GameInviteRecord[]>([]);
  const [gameInviteSenderToast, setGameInviteSenderToast] = useState<{ message: string; type: 'success' | 'info' } | null>(null);
  const prevSentStatusesRef = useRef<Record<string, string>>({});

  useEffect(() => {
    if (!authUser?.uid) {
      setIncomingGameInvites([]);
      return;
    }
    return subscribeMyGameInvites(authUser.uid, setIncomingGameInvites);
  }, [authUser?.uid]);

  useEffect(() => {
    if (!authUser?.uid) return;
    return subscribeSentGameInvites(authUser.uid, (list) => {
      for (const inv of list) {
        const prev = prevSentStatusesRef.current[inv.inviteId];
        if (prev && prev !== inv.status) {
          if (inv.status === 'accepted') {
            playGameSfx('score');
            setGameInviteSenderToast({
              message: `🎉 ${inv.toName || 'Your friend'} accepted your ${inv.gameName || 'Carrom Board'} invite!`,
              type: 'success',
            });
            setGamesHubState({ open: true, roomCode: inv.roomCode || inv.roomId });
          } else if (inv.status === 'declined') {
            setGameInviteSenderToast({
              message: `ℹ️ ${inv.toName || 'Your friend'} declined your ${inv.gameName || 'game'} invitation.`,
              type: 'info',
            });
          }
        }
        prevSentStatusesRef.current[inv.inviteId] = inv.status;
      }
    });
  }, [authUser?.uid]);

  useEffect(() => {
    if (!gameInviteSenderToast) return;
    const t = window.setTimeout(() => setGameInviteSenderToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [gameInviteSenderToast]);
  const { registerNavigationHandlers } = useAppGuide();
  const surfaceRef = useRef<AppSurface>(surface);
  const authStatusRef = useRef<AuthStatus>(authStatus);
  const hydrationEpochRef = useRef<number>(0);
  const inFlightHydrationRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);
  useEffect(() => {
    authStatusRef.current = authStatus;
  }, [authStatus]);

  useEffect(() => {
    registerNavigationHandlers({
      onNavigateTab: (tab) => {
        setGamesHubState({ open: false });
        setNexusBankOpen(false);
        nav.navigate({ surface: 'main', tab, chatId: null });
      },
      onOpenSettings: (category) => {
        setGamesHubState({ open: false });
        setNexusBankOpen(false);
        nav.navigate({
          surface: 'settings',
          settingsCategory: category ?? null,
        });
      },
      onOpenGamesHub: () => {
        setNexusBankOpen(false);
        setGamesHubState({ open: true });
      },
    });
  }, [nav, registerNavigationHandlers]);

  const [emailActionRoute, setEmailActionRoute] = useState<{
    mode: 'resetPassword' | 'verifyEmail';
    oobCode: string;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const mode = params.get('mode');
      const oobCode = params.get('oobCode') || '';
      if ((mode === 'resetPassword' || mode === 'verifyEmail') && oobCode) {
        return { mode, oobCode };
      }
      if (mode === 'resetPassword') {
        return { mode: 'resetPassword', oobCode: '' };
      }
    } catch {
      // ignore URL parsing errors
    }
    return null;
  });
  const [initialDiscoverDeepLink, setInitialDiscoverDeepLink] = useState<{
    type: 'post' | 'reel';
    id: string;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const reelId = params.get('reel')?.trim() || '';
      const postId = params.get('post')?.trim() || '';
      if (reelId) return { type: 'reel', id: reelId };
      if (postId) return { type: 'post', id: postId };
    } catch {
      // ignore URL parsing errors
    }
    return null;
  });

  useEffect(() => {
    surfaceRef.current = surface;
  }, [surface]);

  // Core User & App State
  const [profile, setProfile] = useState<UserProfile>(INITIAL_PROFILE);
  const [settings, setSettings] = useState<AppSettings>(() => {
    const cached = getCachedAppearanceLocally();
    if (!cached) return INITIAL_SETTINGS;
    return {
      ...INITIAL_SETTINGS,
      appearance: {
        ...INITIAL_SETTINGS.appearance,
        ...cached,
      },
    };
  });
  const [devices, setDevices] = useState<UserDeviceRecord[]>([]);
  const [userPasskeys, setUserPasskeys] = useState<PasskeyCredentialRecord[]>([]);
  const [peerPrivacyMap, setPeerPrivacyMap] = useState<Record<string, PeerVisibilityPermissions>>({});
  const [peerVerifiedMap, setPeerVerifiedMap] = useState<Record<string, boolean>>({});

  const [billingStatus, setBillingStatus] = useState<BillingStatusResponse | null>(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState('');
  const [publicPlanBadges, setPublicPlanBadges] = useState<Record<string, PublicPlanBadgeEntry>>({});
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [quotaGuardStatus, setQuotaGuardStatus] = useState<PublicQuotaGuardPayload>(() =>
    getLatestQuotaGuardStatus()
  );
  const [checkingMaintenanceStatus, setCheckingMaintenanceStatus] = useState(false);
  const [adminMaintenanceBypassed, setAdminMaintenanceBypassed] = useState(false);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const prevAnyMaintActiveRef = useRef(false);

  useEffect(() => {
    const unsub = subscribeQuotaGuardStatus(setQuotaGuardStatus);
    return () => unsub();
  }, []);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const activePublicPlanBadges = useMemo(() => {
    const out: Record<string, PublicPlanBadgeEntry> = {};
    Object.entries(publicPlanBadges).forEach(([uid, entry]) => {
      if (!entry) return;
      if (entry.expiresAtMs && entry.expiresAtMs > 0 && entry.expiresAtMs <= nowTickMs) {
        return;
      }
      out[uid] = entry;
    });
    return out;
  }, [publicPlanBadges, nowTickMs]);

  const effectivePeerVerifiedMap = useMemo(() => {
    const merged: Record<string, boolean> = { ...peerVerifiedMap };
    Object.entries(activePublicPlanBadges).forEach(([uid, entry]) => {
      if (entry.blueVerified) {
        merged[uid] = true;
      }
    });
    return merged;
  }, [peerVerifiedMap, activePublicPlanBadges]);

  const peerVerifiedMapRef = useRef<Record<string, boolean>>({});
  useEffect(() => {
    peerVerifiedMapRef.current = effectivePeerVerifiedMap;
  }, [effectivePeerVerifiedMap]);

  const billingRefreshInFlightRef = useRef<Promise<void> | null>(null);
  const lastBillingRefreshAtRef = useRef<number>(0);

  const refreshBillingStatus = useCallback(async (opts?: { silent?: boolean }) => {
    if (!auth.currentUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (billingRefreshInFlightRef.current) {
      return billingRefreshInFlightRef.current;
    }
    if (Date.now() - lastBillingRefreshAtRef.current < 12_000) {
      return;
    }
    const task = (async () => {
      setBillingLoading(true);
      setBillingError('');
      try {
        const [statusRes, badgesRes] = await Promise.all([
          fetchBillingStatus({ silent: opts?.silent }),
          fetchPublicPlanBadges().catch(() => ({} as Record<string, PublicPlanBadgeEntry>)),
        ]);
        setBillingStatus(statusRes);
        if (badgesRes) {
          setPublicPlanBadges((prev) => {
            const next = { ...badgesRes };
            Object.entries(prev).forEach(([uid, entry]) => {
              if (!next[uid] && entry && !(entry.expiresAtMs && entry.expiresAtMs > 0 && entry.expiresAtMs <= Date.now())) {
                // Keep snapshot-only active entries only if still valid; HTTP /api/billing/badges is authoritative for known users
              }
            });
            return next;
          });
        }
        lastBillingRefreshAtRef.current = Date.now();
      } catch (err) {
        setBillingError(err instanceof Error ? err.message : 'Unable to refresh subscription.');
      } finally {
        setBillingLoading(false);
        billingRefreshInFlightRef.current = null;
      }
    })();
    billingRefreshInFlightRef.current = task;
    return task;
  }, []);

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    const id = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 30_000);

    // Schedule exact tick right at the earliest upcoming subscription expiry timestamp
    const now = Date.now();
    const candidateExpiries: number[] = [];
    const ownExp = Number(billingStatus?.subscription?.expiresAtMs || 0);
    if (ownExp > now) candidateExpiries.push(ownExp);
    Object.values(publicPlanBadges).forEach((entry) => {
      const exp = Number(entry?.expiresAtMs || 0);
      if (exp > now) candidateExpiries.push(exp);
    });
    let exactTimer: number | undefined;
    if (candidateExpiries.length > 0) {
      const earliest = Math.min(...candidateExpiries);
      exactTimer = window.setTimeout(
        () => setNowTickMs(Date.now()),
        Math.min(2_147_000_000, Math.max(50, earliest - now + 40))
      );
    }

    return () => {
      window.clearInterval(id);
      if (exactTimer !== undefined) window.clearTimeout(exactTimer);
    };
  }, [authStatus, billingStatus?.subscription?.expiresAtMs, publicPlanBadges]);

  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated) return;
    void refreshBillingStatus({ silent: true });

    try {
      const url = new URL(window.location.href);
      const txId = (url.searchParams.get('checkout_tx') || '').trim();
      const statusParam = (url.searchParams.get('checkout_status') || '').trim().toLowerCase();
      if (txId && checkoutReturnHandledRef.current !== txId) {
        checkoutReturnHandledRef.current = txId;
        url.searchParams.delete('checkout_tx');
        url.searchParams.delete('checkout_status');
        url.searchParams.delete('session_id');
        url.searchParams.delete('paymentID');
        url.searchParams.delete('token');
        url.searchParams.delete('PayerID');
        const cleaned = `${url.pathname}${url.search ? url.search : ''}${url.hash ? url.hash : ''}`;
        window.history.replaceState({}, '', cleaned || '/');

        if (statusParam === 'cancelled' || statusParam === 'cancel') {
          setCheckoutReturnBanner({
            status: 'cancelled',
            message: 'Checkout was cancelled before completion. No charge was finalized.',
          });
        } else {
          setCheckoutReturnBanner({
            status: 'verifying',
            message: 'Verifying your NEXUS PREMIUM CHECKOUT transaction with the server...',
          });
          void verifyHostedCheckoutSession(txId)
            .then((res) => {
              const tx = res.transaction;
              if (res.ok && tx && tx.status === 'verified' && tx.approvalStatus !== 'pending') {
                lastBillingRefreshAtRef.current = 0;
                void refreshBillingStatus();
                setCheckoutReturnBanner({
                  status: 'success',
                  tx,
                  message: tx.issuedCardIdCode
                    ? `Payment verified! Card ${tx.issuedCardIdCode} is now active.`
                    : `Payment verified (${formatCheckoutMoney(tx.totalAmount, tx.currency)}). Your purchase is active.`,
                });
              } else if (res.pendingAdminReview || tx?.approvalStatus === 'pending') {
                setCheckoutReturnBanner({
                  status: 'pending',
                  tx,
                  message:
                    'Payment verified and submitted for Admin approval. Your Card ID will activate once approved.',
                });
              } else if (res.pending) {
                setCheckoutReturnBanner({
                  status: 'pending',
                  tx,
                  message:
                    res.error ||
                    'Payment confirmation is still processing with the provider. Please refresh shortly.',
                });
              } else {
                setCheckoutReturnBanner({
                  status: 'error',
                  tx,
                  message: res.error || 'Unable to confirm checkout payment.',
                });
              }
            })
            .catch((err) => {
              setCheckoutReturnBanner({
                status: 'error',
                message:
                  err instanceof Error ? err.message : 'Unable to verify checkout payment.',
              });
            });
        }
      }
    } catch {
      // Ignore invalid URL contexts
    }

    const unsubPublicBadges = onSnapshot(
      query(collection(db, 'public_plan_badges'), limit(200)),
      (snap) => {
        const next: Record<string, PublicPlanBadgeEntry> = {};
        const now = Date.now();
        snap.docs.forEach((docSnap) => {
          const data = docSnap.data() as Partial<PublicPlanBadgeEntry> & {
            planId?: SubscriptionPlanId;
            planName?: string;
          };
          const planId: SubscriptionPlanId =
            data.planId === 'vip'
              ? 'vip'
              : data.planId === 'blue_badge'
                ? 'blue_badge'
                : data.planId === 'paid'
                  ? 'paid'
                  : 'free';
          const expiresAtMs = Number(data.expiresAtMs || 0);
          if (planId === 'free' || (expiresAtMs > 0 && expiresAtMs <= now)) {
            return;
          }
          const isPaidOrVip =
            planId === 'blue_badge' || planId === 'paid' || planId === 'vip';
          const vipBadge = Boolean(data.vipBadge && planId === 'vip');
          const blueVerified =
            typeof data.blueVerified === 'boolean' ? data.blueVerified : isPaidOrVip;
          if (blueVerified || vipBadge) {
            next[docSnap.id] = {
              planId,
              planName:
                typeof data.planName === 'string' && data.planName.trim()
                  ? data.planName.trim()
                  : undefined,
              vipBadge,
              blueVerified,
              expiresAtMs,
            };
          }
        });
        setPublicPlanBadges(next);
      },
      () => {
        // Fallback silently to HTTP /api/billing/badges
      }
    );

    let skipInitialSubSnapshot = true;
    const unsubMySub = onSnapshot(
      doc(db, 'user_subscriptions', authUser.uid),
      () => {
        if (skipInitialSubSnapshot) {
          skipInitialSubSnapshot = false;
          return;
        }
        lastBillingRefreshAtRef.current = 0;
        void refreshBillingStatus({ silent: true });
      },
      () => {
        // Ignore transient permission error while rules/claims sync
      }
    );

    return () => {
      unsubPublicBadges();
      unsubMySub();
    };
  }, [authUser, authStatus, adminAuthenticated, refreshBillingStatus]);

  useEffect(() => {
    if (
      authStatus === 'authenticated' &&
      ((nav.currentRoute.surface === 'settings' &&
        nav.currentRoute.settingsCategory === 'subscription') ||
        nexusBankOpen)
    ) {
      void refreshBillingStatus();
    }
  }, [authStatus, nav.currentRoute.surface, nav.currentRoute.settingsCategory, nexusBankOpen, refreshBillingStatus]);

  // Real-Time Firebase Chat State
  const [privateChats, setPrivateChats] = useState<PrivateChatDoc[]>([]);
  const [groupChats, setGroupChats] = useState<GroupChatDoc[]>([]);
  const [userChatEntries, setUserChatEntries] = useState<Record<string, UserChatEntryDoc>>({});
  const [presenceMap, setPresenceMap] = useState<Record<string, PeerPresenceDoc>>({});
  const [typingMap, setTypingMap] = useState<Record<string, string[]>>({});
  const [messagesMap, setMessagesMap] = useState<Record<string, Message[]>>({});
  const [olderMessagesMap, setOlderMessagesMap] = useState<Record<string, Message[]>>({});
  const [hasMoreMap, setHasMoreMap] = useState<Record<string, boolean>>({});
  const oldestDocMapRef = useRef<Record<string, QueryDocumentSnapshot<DocumentData> | null>>({});
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserRecord[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [isOnlineNetwork, setIsOnlineNetwork] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const lastNotifiedAtRef = useRef<Record<string, number>>({});
  const lastNotifiedMsgIdRef = useRef<Record<string, string>>({});
  const privateInitialSeenRef = useRef(false);
  const groupInitialSeenRef = useRef(false);
  const deliveredWatermarkRef = useRef<Record<string, number>>({});
  const lastReadSyncedAtRef = useRef<Record<string, number>>({});
  const chatsHydratedRef = useRef(false);

  const [metaAiMessages, setMetaAiMessages] = useState<MetaAiMessage[]>([]);
  const [metaAiFriendConfig, setMetaAiFriendConfig] = useState<MetaAiFriendConfig>(
    DEFAULT_META_AI_FRIEND_CONFIG
  );
  const [quotaWarningMsg, setQuotaWarningMsg] = useState<string | null>(null);
  const [focusComposerSignal, setFocusComposerSignal] = useState(0);
  const [vvHeight, setVvHeight] = useState<number | null>(null);
  const pendingDeepLinkRef = useRef<{ chatId: string; quickReply: boolean } | null>(null);
  const [savedContacts, setSavedContacts] = useState<ContactRecord[]>([]);
  const [nicknamesMap, setNicknamesMap] = useState<NicknameMap>({});
  const [blockedByPeerUids, setBlockedByPeerUids] = useState<Set<string>>(() => new Set());
  const [rawStories, setRawStories] = useState<FirestoreStoryRecord[]>([]);
  const [userStoryPrefs, setUserStoryPrefs] = useState<UserStoryPrefs>({
    uid: '',
    closeFriendIds: [],
    mutedStoryUids: [],
  });
  const [followingUids, setFollowingUids] = useState<Set<string>>(() => new Set());
  const [viewedStoryContactIds, setViewedStoryContactIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('cwf_viewed_statuses');
      return raw ? new Set<string>(JSON.parse(raw)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });
  const [videos, setVideos] = useState<TikTokVideo[]>([]);
  const firebaseVideoIdsRef = useRef<Set<string>>(new Set());
  const localVideoPrefsRef = useRef<{
    liked: Set<string>;
    saved: Set<string>;
    following: Set<string>;
  }>({
    liked: new Set(),
    saved: new Set(),
    following: new Set(),
  });
  const persistLocalVideoPrefs = useCallback((uid?: string) => {
    if (!uid) return;
    try {
      const prefs = localVideoPrefsRef.current;
      localStorage.setItem(
        `cwf_tiktok_prefs_${uid}`,
        JSON.stringify({
          liked: Array.from(prefs.liked),
          saved: Array.from(prefs.saved),
          following: Array.from(prefs.following),
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, []);

  useEffect(() => {
    const uid = authUser?.uid;
    if (!uid) {
      localVideoPrefsRef.current = {
        liked: new Set(),
        saved: new Set(),
        following: new Set(),
      };
      return;
    }
    try {
      const raw = localStorage.getItem(`cwf_tiktok_prefs_${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          liked?: unknown;
          saved?: unknown;
          following?: unknown;
        };
        localVideoPrefsRef.current = {
          liked: new Set(Array.isArray(parsed.liked) ? parsed.liked.map(String) : []),
          saved: new Set(Array.isArray(parsed.saved) ? parsed.saved.map(String) : []),
          following: new Set(Array.isArray(parsed.following) ? parsed.following.map(String) : []),
        };
      }
    } catch {
      // ignore invalid stored prefs
    }
    const prefs = localVideoPrefsRef.current;
    setVideos((prev) =>
      prev.map((v) => ({
        ...v,
        isLiked: prefs.liked.has(v.id),
        isSaved: prefs.saved.has(v.id),
        isFollowing: prefs.following.has(v.id),
      }))
    );
  }, [authUser?.uid]);

  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated) {
      setBackgroundPriorityReady(false);
      return;
    }
    if (activeTab !== 'chats' || surface !== 'main') {
      setBackgroundPriorityReady(true);
      return;
    }
    let cancelled = false;
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(
        () => {
          if (!cancelled) setBackgroundPriorityReady(true);
        },
        { timeout: 350 }
      );
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(idleId);
      };
    }
    const timer = window.setTimeout(() => {
      if (!cancelled) setBackgroundPriorityReady(true);
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authUser, authStatus, adminAuthenticated, activeTab, surface]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [appLocked, setAppLocked] = useState(false);
  const [activeSuspension, setActiveSuspension] = useState<{
    restriction: UserSuspensionRestriction;
    appeals: UserSuspensionAppeal[];
  } | null>(null);
  useEffect(() => {
    const onSuspended = (ev: Event) => {
      const detail = (ev as CustomEvent<MessageGuardResult>).detail;
      if (!detail || !detail.suspended) return;
      setActiveSuspension({
        restriction: {
          uid: auth.currentUser?.uid || '',
          userEmail: auth.currentUser?.email || undefined,
          active: true,
          permanent: Boolean(detail.permanent),
          allowAppeal: detail.allowAppeal !== false,
          triggerType: detail.triggerType || 'banned_phrase',
          matchedPhrase: detail.matchedPhrase,
          offendingMessage: detail.offendingMessage,
          reason:
            detail.reasons?.[0] ||
            detail.userNotice ||
            'Your account was suspended for violating community safety rules.',
          incidentId: detail.incidentId,
          violationCount: 1,
          restrictedUntilMs: detail.restrictedUntilMs || 0,
        },
        appeals: [],
      });
    };
    window.addEventListener('nexus:account-suspended', onSuspended);
    return () => window.removeEventListener('nexus:account-suspended', onSuspended);
  }, []);
  useEffect(() => {
    setLocalAccountSuspended(Boolean(activeSuspension));
  }, [activeSuspension]);
  const [harassmentWarningToast, setHarassmentWarningToast] = useState<string | null>(null);
  useEffect(() => {
    let timer: number | null = null;
    const onWarning = (ev: Event) => {
      const detail = (ev as CustomEvent<MessageGuardResult>).detail;
      const msg =
        detail?.userNotice ||
        'Safety warning: Please keep messages respectful. Your message was flagged for review.';
      setHarassmentWarningToast(msg);
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => setHarassmentWarningToast(null), 9000);
    };
    window.addEventListener('nexus:harassment-warning', onWarning);
    return () => {
      window.removeEventListener('nexus:harassment-warning', onWarning);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);
  useScrollRestoration([surface, activeTab, authStatus, appLocked, activeChatId]);
  const [appLockPinInput, setAppLockPinInput] = useState('');
  const [appLockPasswordInput, setAppLockPasswordInput] = useState('');
  const [appLockPhoneInput, setAppLockPhoneInput] = useState('');
  const [showAppLockPassword, setShowAppLockPassword] = useState(false);
  const [appLockError, setAppLockError] = useState<string | null>(null);
  const [appLockBusy, setAppLockBusy] = useState(false);
  const [bioCaps, setBioCaps] = useState<BiometricCapabilities | null>(null);
  const [deviceVerificationState, setDeviceVerificationState] = useState<{
    required: boolean;
    deviceName: string;
    ipAddress: string;
    isSuspiciousIp: boolean;
    hasTotp: boolean;
  } | null>(null);

  // Admin & System State (100% real Firebase data — zero fake seeds)
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [adminUsersNextCursor, setAdminUsersNextCursor] = useState<
    QueryDocumentSnapshot<DocumentData> | null
  >(null);
  const [adminUsersHasMore, setAdminUsersHasMore] = useState(false);
  const [loadingMoreAdminUsers, setLoadingMoreAdminUsers] = useState(false);
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [adminLiveStats, setAdminLiveStats] = useState<AdminLiveStats | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>(INITIAL_ANNOUNCEMENTS);
  const [systemConfig, setSystemConfig] = useState<SystemConfig>(() => ({
    ...INITIAL_SYSTEM_CONFIG,
    splashConfig: getCachedSplashConfig(),
  }));
  const systemConfigRef = useRef<SystemConfig>(systemConfig);
  useEffect(() => {
    systemConfigRef.current = systemConfig;
  }, [systemConfig]);
  const [maintNowMs, setMaintNowMs] = useState(() => Date.now());
  const [maintCompleteModal, setMaintCompleteModal] = useState<{
    open: boolean;
    completedAtMs: number | null;
    changes: string[];
  }>({ open: false, completedAtMs: null, changes: [] });
  const maintAutoFinalizeRef = useRef(false);
  const prevEffectiveMaintRef = useRef(false);
  const [splashConfig, setSplashConfig] = useState<SplashScreenConfig>(() =>
    getCachedSplashConfig()
  );
  const [splashMinElapsed, setSplashMinElapsed] = useState<boolean>(
    () => !getCachedSplashConfig().enabled
  );
  const [splashFadingOut, setSplashFadingOut] = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [backgroundSyncCount, setBackgroundSyncCount] = useState(0);
  const beginBackgroundSync = useCallback(() => {
    setBackgroundSyncCount((c) => c + 1);
  }, []);
  const endBackgroundSync = useCallback(() => {
    setBackgroundSyncCount((c) => Math.max(0, c - 1));
  }, []);
  const [featureFlags, setFeatureFlags] = useState<FeatureFlagsConfig>(DEFAULT_FEATURE_FLAGS);
  const [branding, setBranding] = useState<AppBrandingConfig>(() => getCachedAppBranding());
  const [animationConfig, setAnimationConfig] = useState<AppAnimationConfig>(
    DEFAULT_APP_ANIMATION_CONFIG
  );
  const effectiveSeasonalConfig = useMemo<SeasonalAnimationConfig>(() => {
    const masterEnabled =
      ANIMATION_SYSTEM_CONTROL.animationsEnabled &&
      animationConfig.enabled &&
      (animationConfig.motionSystem ? animationConfig.motionSystem.masterEnabled : true);
    const userWinterEnabled = settings.appearance.winterAnimation !== false;
    return {
      ...seasonalConfig,
      enabled: Boolean(seasonalConfig.enabled && masterEnabled && userWinterEnabled),
    };
  }, [seasonalConfig, animationConfig, settings.appearance.winterAnimation]);
  const [appInfo, setAppInfo] = useState<AppInfoConfig>(DEFAULT_APP_INFO_CONFIG);
  const [discoverModuleConfig, setDiscoverModuleConfig] = useState<DiscoverModuleConfig>(
    DEFAULT_DISCOVER_MODULE_CONFIG
  );
  const [managedApps, setManagedApps] = useState<ManagedAppRecord[]>([]);
  const [metaAiDeletedLocal, setMetaAiDeletedLocal] = useState(false);
  const [roleMatrix, setRoleMatrix] = useState<AdminRoleMatrix>(DEFAULT_ADMIN_ROLES);
  const [welcomeNotice, setWelcomeNotice] = useState<WelcomeNoticeConfig>(DEFAULT_WELCOME_NOTICE);
  const [welcomeModalOpen, setWelcomeModalOpen] = useState(false);
  const welcomeShownTokenRef = useRef<string | null>(null);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [manualVerifiedUser, setManualVerifiedUser] = useState(false);
  const isVerifiedUser = useMemo(
    () =>
      Boolean(
        manualVerifiedUser ||
          isSubscriptionActiveWithBlueBadge(billingStatus?.subscription, nowTickMs)
      ),
    [manualVerifiedUser, billingStatus?.subscription, nowTickMs]
  );
  const [aiSupportConfig, setAiSupportConfig] = useState<AiSupportAssistantConfig>(
    DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG
  );
  const [adminVisibilityConfig, setAdminVisibilityConfig] = useState<AdminVisibilityConfig>(
    DEFAULT_ADMIN_VISIBILITY_CONFIG
  );
  const officialAdminMeta = useMemo(
    () => getOfficialAdminDisplayMeta(adminVisibilityConfig),
    [adminVisibilityConfig]
  );
  const [freeChatConfig, setFreeChatConfig] = useState<FreeChatGlobalConfig>(
    DEFAULT_FREE_CHAT_CONFIG
  );
  const [freeChatPendingCount, setFreeChatPendingCount] = useState(0);
  const [myAdminVisibility, setMyAdminVisibility] = useState<{
    adminProfileVisible: boolean;
    adminChatVisible: boolean;
    isSuperAdmin: boolean;
  }>({
    adminProfileVisible: false,
    adminChatVisible: false,
    isSuperAdmin: false,
  });
  const [supportConversation, setSupportConversation] = useState<SupportConversationDoc | null>(null);
  const [supportMessages, setSupportMessages] = useState<SupportMessageRecord[]>([]);
  const [mySupportRequests, setMySupportRequests] = useState<SupportRequestRecord[]>([]);
  const [superAdminPresence, setSuperAdminPresence] = useState<PeerPresenceDoc | null>(null);
  const isOfficialAdminUid = useCallback(
    (targetUid?: string | null) =>
      isOfficialAdminAccount(targetUid, adminVisibilityConfig, authUser?.uid, authUser?.email),
    [adminVisibilityConfig, authUser?.uid, authUser?.email]
  );
  const [qrModalState, setQrModalState] = useState<{
    open: boolean;
    tab: 'my' | 'scan';
    rawQr: string | null;
  }>({ open: false, tab: 'my', rawQr: null });
  const pendingQrDeepLinkRef = useRef<string | null>(null);
  const [nameDropModalState, setNameDropModalState] = useState<{
    open: boolean;
    token: string | null;
  }>({ open: false, token: null });
  const pendingNameDropDeepLinkRef = useRef<string | null>(null);
  const pendingInviteHandleRef = useRef<string | null>(null);
  const [shareAppModalOpen, setShareAppModalOpen] = useState(false);
  const bgAudioRef = useRef<HTMLAudioElement | null>(null);
  const [userBgMusicEnabled, setUserBgMusicEnabled] = useState<boolean>(true);

  // Offline Queue, Connectivity, 72h Unlimited Chat & Experience Center State
  const [connectivityMode, setConnectivityMode] = useState<ConnectivityMode>(
    typeof navigator !== 'undefined' && navigator.onLine ? 'online' : 'offline'
  );
  const [lastSyncAtMs, setLastSyncAtMs] = useState<number>(0);
  const [pendingQueue, setPendingQueue] = useState<PendingQueuedMessage[]>([]);
  const [inFlightOptimisticMsgs, setInFlightOptimisticMsgs] = useState<PendingQueuedMessage[]>([]);
  const [failedLocalIds, setFailedLocalIds] = useState<Set<string>>(() => new Set());
  const [cachedConversations, setCachedConversations] = useState<Conversation[]>([]);
  const [headsUpItem, setHeadsUpItem] = useState<HeadsUpNotificationItem | null>(null);
  const [globalUnlimitedConfig, setGlobalUnlimitedConfig] = useState<GlobalUnlimitedChatConfig>(
    DEFAULT_GLOBAL_UNLIMITED_CHAT_CONFIG
  );
  const [myUserChatAccess, setMyUserChatAccess] = useState<UserChatAccessRecord | null>(null);
  const [unlimitedNowTick, setUnlimitedNowTick] = useState<number>(() => getTrustedServerNowMs());
  const [unlimitedExpiredToast, setUnlimitedExpiredToast] = useState(false);
  const prevUnlimitedStatusRef = useRef<string | null>(null);
  const [experienceCenterConfig, setExperienceCenterConfig] = useState<ExperienceCenterConfig>(
    DEFAULT_EXPERIENCE_CENTER_CONFIG
  );
  const [experienceSounds, setExperienceSounds] = useState<ExperienceSoundItem[]>([]);
  const [chatThemesConfig, setChatThemesConfig] = useState<ChatThemesAdminConfig>(() =>
    getCachedChatThemesConfig()
  );
  const [customChatThemes, setCustomChatThemes] = useState<NexusChatThemeItem[]>(() =>
    getCachedCustomChatThemes()
  );
  const chatThemesCatalog = useMemo(
    () => mergeThemeCatalog(customChatThemes),
    [customChatThemes]
  );
  const [userExperiencePrefs, setUserExperiencePrefs] = useState<UserExperiencePrefs>(
    DEFAULT_USER_EXPERIENCE_PREFS
  );
  const [experienceHydrated, setExperienceHydrated] = useState(false);
  const [experienceCenterOpen, setExperienceCenterOpen] = useState(false);
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatusMode>(() => {
    try {
      const saved = localStorage.getItem('cwf_presence_status_mode');
      return saved === 'busy' || saved === 'away' || saved === 'invisible' ? saved : 'online';
    } catch {
      return 'online';
    }
  });
  const [unlockedVaultChatIds, setUnlockedVaultChatIds] = useState<Set<string>>(() => new Set());
  const [vaultModalState, setVaultModalState] = useState<{
    open: boolean;
    mode: 'unlock' | 'setup';
    targetChatId?: string;
    lockAfterSetup?: boolean;
    chatName?: string;
  }>({ open: false, mode: 'unlock' });
  const [globalScheduledModalOpen, setGlobalScheduledModalOpen] = useState(false);

  // Overlays & Cross-Platform PWA Install State
  const [cameraOpen, setCameraOpen] = useState(false);
  const [newChatModal, setNewChatModal] = useState<{ open: boolean; mode: 'chat' | 'group' }>({
    open: false,
    mode: 'chat',
  });
  const [starredOpen, setStarredOpen] = useState(false);
  const [viewedUserProfile, setViewedUserProfile] = useState<PublicUserRecord | null>(null);
  const [groupInfoModalChatId, setGroupInfoModalChatId] = useState<string | null>(null);
  const [openAudiusHub, setOpenAudiusHub] = useState(false);
  const [reportModalTarget, setReportModalTarget] = useState<{
    targetType: ContentReport['targetType'];
    targetId: string;
    targetName: string;
    targetParentId?: string;
    targetKind?: ContentReport['targetKind'];
    targetAuthorUid?: string;
    targetPreview?: string;
  } | null>(null);
  const [discoverProfile, setDiscoverProfile] = useState<DiscoverProfile | null>(null);
  const [incomingFollowRequests, setIncomingFollowRequests] = useState<DiscoverFollowRecord[]>([]);
  const [publicProfileModalTarget, setPublicProfileModalTarget] = useState<{
    uid: string;
    initial?: DiscoverProfile | null;
  } | null>(null);
  const [customBadges, setCustomBadges] = useState<CustomBadgeDefinition[]>([]);
  const [myBadgeIds, setMyBadgeIds] = useState<string[]>([]);
  const [viewedUserBadgeIds, setViewedUserBadgeIds] = useState<string[]>([]);
  const [profileVisitors, setProfileVisitors] = useState<ProfileVisitorRecord[]>([]);
  const [friendMoods, setFriendMoods] = useState<Array<MoodCalendarEntry & { friendUid: string }>>([]);
  const [friendshipHubTarget, setFriendshipHubTarget] = useState<{
    peerUid: string;
    peerName: string;
    peerAvatarUrl?: string;
    peerAvatarColor?: string;
    peerOnline?: boolean;
    tab?: FriendshipSpaceTab;
  } | null>(null);
  const [sanctuaryModal, setSanctuaryModal] = useState<{
    open: boolean;
    tab?: PersonalSanctuaryTab;
  }>({ open: false, tab: 'scrapbook' });
  const [expansionConfig, setExpansionConfig] = useState<ExpansionConfig>(DEFAULT_EXPANSION_CONFIG);
  const [expansionModal, setExpansionModal] = useState<{
    open: boolean;
    tab?: ExpansionTabId;
  }>({ open: false, tab: 'hub' });
  const [blueBadgePurchaseModal, setBlueBadgePurchaseModal] = useState<{
    open: boolean;
    initialPlan: Exclude<SubscriptionPlanId, 'free'>;
  }>({ open: false, initialPlan: 'blue_badge' });
  useBackOverlay(Boolean(friendshipHubTarget), () => setFriendshipHubTarget(null), 'app_friendship_hub');
  useBackOverlay(sanctuaryModal.open, () => setSanctuaryModal((p) => ({ ...p, open: false })), 'app_sanctuary_modal');
  useBackOverlay(expansionModal.open, () => setExpansionModal((p) => ({ ...p, open: false })), 'app_expansion_modal');
  useBackOverlay(
    blueBadgePurchaseModal.open,
    () => setBlueBadgePurchaseModal((p) => ({ ...p, open: false })),
    'app_blue_badge_purchase'
  );
  useEffect(() => {
    const onOpenUpgrade = (ev: Event) => {
      const detail = (ev as CustomEvent<{ planId?: string }>).detail;
      const requested = detail?.planId;
      const initialPlan: Exclude<SubscriptionPlanId, 'free'> =
        requested && requested !== 'free'
          ? (requested as Exclude<SubscriptionPlanId, 'free'>)
          : 'vip';
      setBlueBadgePurchaseModal({ open: true, initialPlan });
    };
    window.addEventListener('nexus:open-upgrade-modal', onOpenUpgrade);
    return () => window.removeEventListener('nexus:open-upgrade-modal', onOpenUpgrade);
  }, []);
  const pwa = usePWAInstall();
  const appUpdate = useAppUpdate();
  const pendingPasskeyGate = usePendingPasskeyGate();
  const resolveUserAuthRef = useRef<((user: FirebaseUser) => Promise<void>) | null>(null);
  const [appUpdateReleases, setAppUpdateReleases] = useState<AppUpdateReleaseRecord[]>([]);
  const [userUpdateReceipts, setUserUpdateReceipts] = useState<
    Record<string, UserUpdateReceiptRecord>
  >({});
  const [updateHistoryOpen, setUpdateHistoryOpen] = useState(false);

  // Dynamic Features, UI, Custom Pages, Smart Notifications & Settings Routing
  const [customFeatures, setCustomFeatures] = useState<CustomFeatureRecord[]>([]);
  const [myFeatureOverride, setMyFeatureOverride] = useState<UserFeatureOverrideRecord | null>(null);
  const [dynamicUiConfig, setDynamicUiConfig] = useState<DynamicUiConfig>(DEFAULT_DYNAMIC_UI_CONFIG);
  const [dynamicUiItems, setDynamicUiItems] = useState<DynamicUiItem[]>([]);
  const [customPages, setCustomPages] = useState<CustomPageRecord[]>([]);
  const [activeCustomPage, setActiveCustomPage] = useState<CustomPageRecord | null>(null);
  const [smartNotifications, setSmartNotifications] = useState<SmartNotificationRecord[]>([]);
  const [inboxNotifications, setInboxNotifications] = useState<GlobalInboxNotification[]>([]);
  const [olderInboxNotifications, setOlderInboxNotifications] = useState<GlobalInboxNotification[]>([]);
  const [hasMoreOlderNotifs, setHasMoreOlderNotifs] = useState(false);
  const [loadingOlderNotifs, setLoadingOlderNotifs] = useState(false);
  const [globalNotifConfig, setGlobalNotifConfig] = useState<GlobalNotificationControlConfig | null>(null);
  const [userNotifReads, setUserNotifReads] = useState<UserNotificationReadsRecord>({
    uid: '',
    readIds: [],
    dismissedIds: [],
    updatedAtMs: 0,
  });
  const [notificationsModalOpen, setNotificationsModalOpen] = useState(false);
  const [highlightNotifId, setHighlightNotifId] = useState<string | null>(null);

  const combinedInboxNotifications = useMemo(() => {
    const byId = new Map<string, GlobalInboxNotification>();
    for (const item of inboxNotifications) byId.set(item.id, item);
    for (const item of olderInboxNotifications) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    return Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [inboxNotifications, olderInboxNotifications]);


  // Cleanup Admin authentication whenever leaving admin-dashboard via Back / Android Back / popstate
  const prevSurfaceForAdminCleanupRef = useRef(surface);
  useEffect(() => {
    const prev = prevSurfaceForAdminCleanupRef.current;
    prevSurfaceForAdminCleanupRef.current = surface;
    if (prev === 'admin-dashboard' && surface !== 'admin-dashboard' && surface !== 'admin-login') {
      try {
        sessionStorage.removeItem('cwf_admin_surface');
      } catch {
        // ignore
      }
      setAdminAuthenticated(false);
      welcomeShownTokenRef.current = null;
      if (authUser && (authUser.phoneNumber || authUser.emailVerified)) {
        void hydrateAuthenticatedUser(authUser);
      }
    }
  }, [surface, authUser]);

  // Guard direct deep-links into #/admin/* when not admin-authenticated
  useEffect(() => {
    if (authStatus === 'loading' || surface !== 'admin-dashboard' || adminAuthenticated) return;
    if (authStatus === 'unauthenticated' || !authUser) {
      nav.navigate(HOME_ROUTE, { replace: true });
      return;
    }
    try {
      if (sessionStorage.getItem('cwf_admin_surface') === '1') {
        return;
      }
    } catch {
      // ignore
    }
    nav.navigate(isAdminUser ? { surface: 'admin-login' } : HOME_ROUTE, { replace: true });
  }, [authStatus, surface, adminAuthenticated, authUser, isAdminUser, nav]);

  // Real WebRTC Call State
  const [incomingCallSignal, setIncomingCallSignal] = useState<WebRtcCallSignal | null>(null);
  const [activeCall, setActiveCall] = useState<{
    contactName: string;
    callType: 'audio' | 'video';
    avatar?: string;
    color?: string;
    isGroupCall?: boolean;
    statusText?: string;
    connected: boolean;
    errorMessage?: string | null;
    localStream?: MediaStream | null;
    remoteStream?: MediaStream | null;
    facingMode: 'user' | 'environment';
    startedAtMs?: number;
    direction: 'outgoing' | 'incoming';
    lowDataMode?: boolean;
  } | null>(null);

  // Register global modals & overlays with unified Smart Back Navigation
  useBackOverlay(welcomeModalOpen && !appLocked && !incomingCallSignal && !activeCall, () => {
    if (authUser) markWelcomeNoticeSeen(welcomeNotice, authUser.uid);
    setWelcomeModalOpen(false);
  }, 'app_welcome_notice');
  useBackOverlay(pwa.guideModalOpen, pwa.closeInstallGuide, 'app_pwa_install');
  useBackOverlay(cameraOpen, () => setCameraOpen(false), 'app_camera');
  useBackOverlay(newChatModal.open, () => setNewChatModal({ open: false, mode: 'chat' }), 'app_new_chat');
  useBackOverlay(starredOpen, () => setStarredOpen(false), 'app_starred');
  useBackOverlay(Boolean(viewedUserProfile), () => setViewedUserProfile(null), 'app_user_profile');
  useBackOverlay(Boolean(groupInfoModalChatId), () => setGroupInfoModalChatId(null), 'app_group_info');
  useBackOverlay(Boolean(reportModalTarget), () => setReportModalTarget(null), 'app_report');
  useBackOverlay(Boolean(publicProfileModalTarget), () => setPublicProfileModalTarget(null), 'app_public_profile');
  useBackOverlay(qrModalState.open, () => setQrModalState({ open: false, tab: 'my', rawQr: null }), 'app_qr_connect');
  useBackOverlay(shareAppModalOpen, () => setShareAppModalOpen(false), 'app_share_modal');
  useBackOverlay(updateHistoryOpen, () => setUpdateHistoryOpen(false), 'app_update_history');
  useBackOverlay(Boolean(activeCustomPage), () => setActiveCustomPage(null), 'app_custom_page');
  useBackOverlay(notificationsModalOpen, () => {
    setNotificationsModalOpen(false);
    setHighlightNotifId(null);
  }, 'app_notifications');
  useBackOverlay(experienceCenterOpen, () => setExperienceCenterOpen(false), 'app_experience_center');
  useBackOverlay(vaultModalState.open, () => setVaultModalState((prev) => ({ ...prev, open: false })), 'app_vault_modal');
  useBackOverlay(globalScheduledModalOpen, () => setGlobalScheduledModalOpen(false), 'app_scheduled_modal');
  const activeCallRef = useRef(activeCall);
  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);
  const managedCallRef = useRef<ManagedCallSession | null>(null);
  const ringtoneStopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const primaryApp = managedApps.find(
      (a) => a.appId === PRIMARY_APP_ID || a.isPrimary
    );
    const sysPolicy = systemConfig.appUpdateConfig || {};
    const activePublishedRelease =
      (sysPolicy.activeReleaseId
        ? appUpdateReleases.find(
            (r) => r.id === sysPolicy.activeReleaseId && r.status === 'published'
          )
        : undefined) || appUpdateReleases.find((r) => r.status === 'published');
    const effectiveReleaseId =
      activePublishedRelease?.id ||
      (typeof sysPolicy.activeReleaseId === 'string' ? sysPolicy.activeReleaseId.trim() : '');
    const receipt = effectiveReleaseId ? userUpdateReceipts[effectiveReleaseId] : undefined;
    const hasPublishedRelease = Boolean(activePublishedRelease || sysPolicy.activeReleaseId);

    syncRemoteUpdatePolicy({
      ...sysPolicy,
      appId:
        activePublishedRelease?.appId ||
        primaryApp?.appId ||
        sysPolicy.appId ||
        PRIMARY_APP_ID,
      appName:
        activePublishedRelease?.appName ||
        primaryApp?.appName ||
        sysPolicy.appName ||
        branding.appName ||
        systemConfig.appName,
      activeReleaseId: effectiveReleaseId,
      hasPublishedRelease,
      isReceiptUpdated: receipt?.status === 'updated',
      isReceiptRead: receipt?.status === 'read',
      releaseVersion:
        activePublishedRelease?.version ||
        sysPolicy.releaseVersion ||
        primaryApp?.latestVersion,
      minRequiredVersion:
        activePublishedRelease?.minRequiredVersion ||
        sysPolicy.minRequiredVersion ||
        primaryApp?.minRequiredVersion,
      updateUrl:
        activePublishedRelease?.updateUrl ??
        sysPolicy.updateUrl ??
        primaryApp?.updateUrl,
      fcmTopic:
        activePublishedRelease?.fcmTopic ||
        sysPolicy.fcmTopic ||
        primaryApp?.fcmTopic,
      latestTitle:
        activePublishedRelease?.title ||
        sysPolicy.latestTitle ||
        primaryApp?.latestTitle,
      description:
        activePublishedRelease?.description ||
        sysPolicy.description ||
        primaryApp?.description,
      releaseNotes:
        activePublishedRelease?.releaseNotes ||
        sysPolicy.releaseNotes ||
        primaryApp?.releaseNotes,
      releaseDate:
        activePublishedRelease?.releaseDate ||
        sysPolicy.releaseDate ||
        primaryApp?.releaseDate,
      mandatory:
        typeof activePublishedRelease?.forceUpdate === 'boolean'
          ? activePublishedRelease.forceUpdate
          : typeof sysPolicy.mandatory === 'boolean'
            ? sysPolicy.mandatory
            : primaryApp?.mandatory,
      notificationsEnabled:
        typeof activePublishedRelease?.notificationsEnabled === 'boolean'
          ? activePublishedRelease.notificationsEnabled
          : typeof sysPolicy.notificationsEnabled === 'boolean'
            ? sysPolicy.notificationsEnabled
            : primaryApp?.notificationsEnabled,
      autoApplyWhenIdle:
        typeof activePublishedRelease?.autoApplyWhenIdle === 'boolean'
          ? activePublishedRelease.autoApplyWhenIdle
          : typeof sysPolicy.autoApplyWhenIdle === 'boolean'
            ? sysPolicy.autoApplyWhenIdle
            : primaryApp?.autoApplyWhenIdle,
    });
  }, [
    systemConfig.appUpdateConfig,
    systemConfig.appName,
    branding.appName,
    managedApps,
    appUpdateReleases,
    userUpdateReceipts,
  ]);

  // Global branding animations, App Info, & Discover module settings listeners
  useEffect(() => {
    const unsubAnim = subscribeToBrandingAnimationsConfig(setAnimationConfig);
    const unsubInfo = subscribeToAppInfo(setAppInfo);
    const unsubDiscoverCfg = subscribeToDiscoverModuleConfig(setDiscoverModuleConfig);
    return () => {
      unsubAnim();
      unsubInfo();
      unsubDiscoverCfg();
    };
  }, []);

  useEffect(() => {
    setUpdateCallActivityGuard(() => Boolean(activeCallRef.current));
    return () => setUpdateCallActivityGuard(null);
  }, []);

  // Subscribe to managed apps, published release history, and user read/update receipts once background priority unlocks
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated') {
      setManagedApps([]);
      setAppUpdateReleases([]);
      setUserUpdateReceipts({});
      return;
    }
    if (!backgroundPriorityReady) return;
    const unsubApps = subscribeManagedApps(setManagedApps);
    const unsubReleases = subscribeAppUpdateReleases((items) => {
      setAppUpdateReleases(items.filter((rel) => rel.status === 'published'));
    }, 25, PRIMARY_APP_ID);
    const unsubReceipts = subscribeUserUpdateReceipts(authUser.uid, (map) => {
      setUserUpdateReceipts(map);
    });
    return () => {
      unsubApps();
      unsubReleases();
      unsubReceipts();
    };
  }, [authUser, authStatus, backgroundPriorityReady]);

  // Synchronize active user context for per-user overrides & selected-user visibility in feature gates
  useEffect(() => {
    setActiveFeatureEvalContext({
      uid: authUser?.uid || undefined,
      isAdmin: isAdminUser,
      isVerified: isVerifiedUser,
      override: myFeatureOverride,
    });
  }, [authUser?.uid, isAdminUser, isVerifiedUser, myFeatureOverride]);

  // Subscribe to Dynamic Features, Per-User Overrides, Dynamic UI, Custom Pages & Smart Notifications (deferred behind priority flag)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated') {
      setCustomFeatures([]);
      setMyFeatureOverride(null);
      setDynamicUiItems([]);
      setCustomPages([]);
      setSmartNotifications([]);
      setInboxNotifications([]);
      setOlderInboxNotifications([]);
      setHasMoreOlderNotifs(false);
      return;
    }
    if (!backgroundPriorityReady) return;
    const unsubCF = subscribeCustomFeatures(setCustomFeatures);
    const unsubOvr = subscribeUserFeatureOverride(authUser.uid, setMyFeatureOverride);
    const unsubDuiCfg = subscribeDynamicUiConfig(setDynamicUiConfig);
    const unsubDuiItems = subscribeDynamicUiItems(setDynamicUiItems);
    const unsubPages = subscribeCustomPages(setCustomPages);
    const unsubNotifs = subscribeUserSmartNotifications(
      authUser.uid,
      isAdminUser,
      setSmartNotifications
    );
    const unsubInbox = subscribeUserInboxNotifications(authUser.uid, (items, hasMoreServer) => {
      setInboxNotifications(items);
      if (typeof hasMoreServer === 'boolean') {
        setHasMoreOlderNotifs((prev) => prev || hasMoreServer);
      }
    });
    const unsubNotifCfg = subscribeGlobalNotificationConfig(setGlobalNotifConfig);
    const unsubReads = subscribeUserNotificationReads(authUser.uid, setUserNotifReads);
    return () => {
      unsubCF();
      unsubOvr();
      unsubDuiCfg();
      unsubDuiItems();
      unsubPages();
      unsubNotifs();
      unsubInbox();
      unsubNotifCfg();
      unsubReads();
    };
  }, [authUser, authStatus, isAdminUser, backgroundPriorityReady]);

  // Record real tab usage for Admin Analytics Dashboard
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated || surface !== 'main') {
      return;
    }
    const keyMap: Record<MainTab, string> = {
      chats: 'textMessaging',
      updates: 'statusPosting',
      discover: 'discover',
      tiktok: 'tiktokReels',
      communities: 'communitiesTab',
      calls: 'voiceCalls',
    };
    const metricKey = keyMap[activeTab];
    if (metricKey) recordRealFeatureUsage(metricKey);
  }, [activeTab, authUser, authStatus, adminAuthenticated, surface]);

  // Automatically record 'delivered' receipt when user receives the newest release announcement
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || appUpdateReleases.length === 0) return;
    const latest = appUpdateReleases[0];
    if (latest && !userUpdateReceipts[latest.id]) {
      void recordUserUpdateReceipt({
        uid: authUser.uid,
        release: latest,
        status: 'delivered',
      });
    }
  }, [authUser, authStatus, appUpdateReleases, userUpdateReceipts]);

  // Mark release receipt as 'updated' right before SW reload runs
  useEffect(() => {
    if (!authUser) {
      setBeforeApplyUpdateHook(null);
      return;
    }
    setBeforeApplyUpdateHook(async (snap) => {
      const target =
        appUpdateReleases.find((r) => r.id === snap.activeReleaseId) || appUpdateReleases[0];
      if (target) {
        await recordUserUpdateReceipt({
          uid: authUser.uid,
          release: target,
          status: 'updated',
        });
      }
    });
    return () => setBeforeApplyUpdateHook(null);
  }, [authUser, appUpdateReleases]);

  // Handle ?appUpdate=1 notification deep link on launch
  useEffect(() => {
    if (authStatus !== 'authenticated' || typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('appUpdate') === '1') {
        const view = params.get('view');
        const url = new URL(window.location.href);
        url.searchParams.delete('appUpdate');
        url.searchParams.delete('releaseId');
        url.searchParams.delete('version');
        url.searchParams.delete('view');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        if (view === 'history') {
          setUpdateHistoryOpen(true);
        } else {
          void appUpdate.checkForUpdates().then((res) => {
            if (res.updateAvailable) {
              void appUpdate.applyUpdate();
            } else {
              setUpdateHistoryOpen(true);
            }
          });
        }
      }
      if (initialDiscoverDeepLink && !adminAuthenticated && surface !== 'admin-dashboard' && !appLocked) {
        const url = new URL(window.location.href);
        url.searchParams.delete('post');
        url.searchParams.delete('reel');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        nav.navigate({
          surface: 'main',
          tab: 'discover',
          discoverTab: initialDiscoverDeepLink.type === 'reel' ? 'videos' : 'trending',
          chatId: null,
        });
      }
    } catch {
      // Ignore malformed search params
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authStatus, initialDiscoverDeepLink]);

  // Subscribe to quota exhaustion warnings, global Firebase resilience status, and auto-recovery
  useEffect(() => {
    const unsubQuota = subscribeFirestoreQuotaWarning((msg) => setQuotaWarningMsg(msg));
    const unsubResilience = subscribeFirebaseResilience((snap) => {
      if (snap.userNotice) {
        setQuotaWarningMsg(snap.userNotice);
      } else if (isAdminUser && snap.adminAlertTitle && snap.quotaSeverity !== 'normal') {
        setQuotaWarningMsg(
          `Admin Firebase Alert: ${snap.adminAlertTitle}. Open AI Doctor to inspect quota details.`
        );
      }
    });
    const unsubRecovery = subscribeResilienceRecovery(() => {
      if (auth.currentUser) {
        void syncExistingPushSubscription(auth.currentUser.uid, { force: true }).catch(() => {});
      }
    });
    return () => {
      unsubQuota();
      unsubResilience();
      unsubRecovery();
    };
  }, [isAdminUser]);

  useEffect(() => {
    if (!authUser) {
      setMetaAiMessages([]);
      setMetaAiDeletedLocal(false);
      return;
    }
    setMetaAiMessages(loadMetaAiHistory(authUser.uid));
    setMetaAiDeletedLocal(isMetaAiDeletedLocally(authUser.uid));

    const unsubCfg = subscribeMetaAiFriendConfig((cfg) => {
      setMetaAiFriendConfig(cfg);
    });
    const unsubMsgs = subscribeMetaAiMessages(
      authUser.uid,
      (remoteMsgs) => {
        if (remoteMsgs.length > 0) {
          setMetaAiMessages(remoteMsgs);
          saveMetaAiHistory(authUser.uid, remoteMsgs);
        }
      },
      () => {
        // Keep localStorage cache silently if offline or rule wait occurs
      }
    );
    return () => {
      unsubCfg();
      unsubMsgs();
    };
  }, [authUser]);

  useEffect(() => {
    if (!authUser || metaAiMessages.length === 0) return;
    const timer = window.setTimeout(() => {
      saveMetaAiHistory(authUser.uid, metaAiMessages);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [authUser, metaAiMessages]);

  const isMetaAiDeleted =
    metaAiDeletedLocal || Boolean(userChatEntries[META_AI_CONTACT_ID]?.deletedAtMs);

  const handleUpdateMetaAiMessages = useCallback(
    (updater: (prev: MetaAiMessage[]) => MetaAiMessage[]) => {
      setMetaAiMessages((prev) => {
        const next = updater(prev);
        if (authUser && next.length > 0) {
          const prevIds = new Set(prev.map((m) => m.id));
          next.forEach((m) => {
            if (!m.error && !prevIds.has(m.id)) {
              void saveMetaAiMessageToFirestore(authUser.uid, m).catch(() => {});
            }
          });
          if (isMetaAiDeleted) {
            setMetaAiDeletedLocally(authUser.uid, false);
            setMetaAiDeletedLocal(false);
            void upsertUserChatPreferences(
              authUser.uid,
              META_AI_CONTACT_ID,
              false,
              { deletedAtMs: 0 },
              userChatEntries[META_AI_CONTACT_ID]
            );
          }
        }
        return next;
      });
    },
    [authUser, isMetaAiDeleted, userChatEntries]
  );

  const handleClearMetaAiHistory = useCallback(() => {
    const idsToDelete = metaAiMessages.map((m) => m.id);
    setMetaAiMessages([]);
    if (authUser) {
      clearMetaAiHistory(authUser.uid);
      if (idsToDelete.length > 0) {
        void clearMetaAiMessagesInFirestore(authUser.uid, idsToDelete).catch(() => {});
      }
    }
  }, [authUser, metaAiMessages]);

  const handleDeleteMetaAiChat = useCallback(async () => {
    const idsToDelete = metaAiMessages.map((m) => m.id);
    setMetaAiMessages([]);
    if (authUser) {
      clearMetaAiHistory(authUser.uid);
      setMetaAiDeletedLocally(authUser.uid, true);
      setMetaAiDeletedLocal(true);
      if (idsToDelete.length > 0) {
        await clearMetaAiMessagesInFirestore(authUser.uid, idsToDelete).catch(() => {});
      }
      await deleteChatForUser(
        authUser.uid,
        META_AI_CONTACT_ID,
        false,
        userChatEntries[META_AI_CONTACT_ID]
      ).catch(() => {});
    }
    if (activeChatId === META_AI_CONTACT_ID) {
      setActiveChatId(null);
    }
  }, [authUser, metaAiMessages, userChatEntries, activeChatId]);

  const loadRemoteAdminAndAppConfig = useCallback(
    async (includeUsers: boolean, forceRefresh = false) => {
      beginBackgroundSync();
      try {
        const [{ systemConfig: remoteCfg, announcements: remoteAnns }, usersPage, liveMetrics] =
          await Promise.all([
            fetchSystemConfigAndAnnouncements(),
            includeUsers
              ? fetchManagedUsersPageForAdmin({ pageSize: 60, forceRefresh }).catch(() => null)
              : Promise.resolve(null),
            includeUsers
              ? fetchAdminLiveMetrics({ forceRefresh }).catch(() => null)
              : Promise.resolve(null),
          ]);
        if (remoteCfg) {
          setSystemConfig(remoteCfg);
        }
        if (remoteAnns && remoteAnns.length > 0) {
          setAnnouncements(remoteAnns);
        }
        if (includeUsers) {
          if (usersPage) {
            setAdminUsers(usersPage.users);
            setAdminUsersNextCursor(usersPage.nextCursor);
            setAdminUsersHasMore(usersPage.hasMore);
          }
          if (liveMetrics) setAdminLiveStats(liveMetrics);
        }
      } catch {
        // Fallback safely to local default config
      } finally {
        endBackgroundSync();
      }
    },
    [beginBackgroundSync, endBackgroundSync]
  );

  const handleLoadMoreAdminUsers = useCallback(async () => {
    if (!adminUsersHasMore || !adminUsersNextCursor || loadingMoreAdminUsers) return;
    setLoadingMoreAdminUsers(true);
    try {
      const page = await fetchManagedUsersPageForAdmin({
        pageSize: 60,
        cursor: adminUsersNextCursor,
      });
      setAdminUsers((prev) => {
        const seen = new Set(prev.map((u) => u.id));
        const extra = page.users.filter((u) => !seen.has(u.id));
        return [...prev, ...extra];
      });
      setAdminUsersNextCursor(page.nextCursor);
      setAdminUsersHasMore(page.hasMore);
    } catch {
      // Ignore transient pagination failure
    } finally {
      setLoadingMoreAdminUsers(false);
    }
  }, [adminUsersHasMore, adminUsersNextCursor, loadingMoreAdminUsers]);

  const profileNameRef = useRef(profile.name);
  useEffect(() => {
    profileNameRef.current = profile.name;
  }, [profile.name]);
  const lastInvalidatedBrandingTsRef = useRef<number>(getCachedAppBranding().updatedAtMs || 0);
  const swAuthSignatureRef = useRef<string>('');

  const hydrateAuthenticatedUser = useCallback(
    async (user: FirebaseUser) => {
      if (inFlightHydrationRef.current && inFlightHydrationRef.current.uid === user.uid) {
        return inFlightHydrationRef.current.promise;
      }
      const myEpoch = ++hydrationEpochRef.current;

      const runHydration = (async () => {
        setAuthErrorMsg(null);
        beginBackgroundSync();
        try {
          const adminBootstrapPromise = isPrimarySuperAdminEmail(user.email)
            ? ensurePrimarySuperAdminRecord(user).catch(() => null)
            : Promise.resolve(null);

          // Run bootstrap/bundle/moderation/admin checks in parallel so first render never waits serially
          const [bundle, modStatus, suspStatus] = await Promise.all([
            loadUserBundle(user.uid),
            fetchMyModerationStatus(user.uid).catch(() => null),
            fetchMySuspensionStatus().catch(() => null),
            adminBootstrapPromise.then(() => {
              adminAccessCache.delete(user.uid);
            }),
          ]);

          if (hydrationEpochRef.current !== myEpoch || auth.currentUser?.uid !== user.uid) {
            return;
          }

          if (suspStatus?.suspended && suspStatus.restriction) {
            setActiveSuspension({
              restriction: suspStatus.restriction,
              appeals: suspStatus.appeals || [],
            });
            setAuthStatus('authenticated');
            return;
          }

          if (modStatus && (modStatus.status === 'Suspended' || modStatus.status === 'Banned')) {
            const isPerm = modStatus.status === 'Banned';
            setActiveSuspension({
              restriction: {
                uid: user.uid,
                userEmail: user.email || undefined,
                active: true,
                permanent: isPerm,
                allowAppeal: !isPerm,
                triggerType: 'admin_manual',
                reason: isPerm
                  ? 'Your account has been permanently banned by the administrator.'
                  : 'Your account has been temporarily suspended by the administrator.',
                violationCount: 1,
                restrictedUntilMs: 0,
              },
              appeals: suspStatus?.appeals || [],
            });
            setAuthStatus('authenticated');
            return;
          }
          setActiveSuspension(null);

          const verifiedFlag = Boolean(modStatus?.verified || bundle.profile?.verified);
          setManualVerifiedUser(verifiedFlag);
          void verifyAdminAccess(user.uid)
            .then(setIsAdminUser)
            .catch(() => {});

          setCachedConversations((prev) =>
            prev.length > 0 ? prev : loadCachedConversations(user.uid)
          );
          setPendingQueue((prev) => (prev.length > 0 ? prev : getPendingQueue(user.uid)));

          void hydrateCachedConversationsFromIndexedDB(user.uid).then((list) => {
            if (list.length > 0) setCachedConversations(list);
          });
          void hydrateOfflineQueueFromIndexedDB(user.uid).then((qList) => {
            setPendingQueue(qList);
            setFailedLocalIds(
              new Set(qList.filter((q) => q.syncStatus === 'failed').map((q) => q.localId))
            );
          });

          if (!bundle.profile || !bundle.profile.profileComplete) {
            const cached = getCachedUserProfileLocally(user.uid);
            if (cached && cached.profileComplete) {
              setProfile({ ...cached, verified: verifiedFlag });
              setAuthStatus('authenticated');
              return;
            }
            // Only enter Profile Setup when Firestore server explicitly confirmed the account has no completed profile
            if (bundle.serverConfirmedMissing) {
              setRecoveredProfileDraft(bundle.recoveredDraft || null);
              setAuthStatus((prev) =>
                prev === 'authenticated' ? 'authenticated' : 'incomplete-profile'
              );
              return;
            }
            setAuthErrorMsg(
              'Unable to confirm your profile from the server right now. Please tap Retry.'
            );
            setAuthStatus((prev) => (prev === 'authenticated' ? 'authenticated' : 'auth-error'));
            return;
          }

          let restoredEmoji = '';
          try {
            restoredEmoji = localStorage.getItem(`cwf_emoji_status_${user.uid}`) || '';
          } catch {
            // ignore
          }

          const hydratedProfile: UserProfile = {
            ...bundle.profile,
            verified: verifiedFlag,
            emojiStatus: restoredEmoji || bundle.profile.emojiStatus,
          };
          setRecoveredProfileDraft(null);
          setProfile(hydratedProfile);
          cacheUserProfileLocally(user.uid, hydratedProfile);
          rememberProfileForEmail(user.email || bundle.profile.email, {
            name: bundle.profile.name,
            avatar: bundle.profile.avatar,
            avatarColor: bundle.profile.avatarColor,
          });
          if (bundle.settings) {
            setSettings(bundle.settings);
            cacheAppearanceLocally(bundle.settings.appearance);
            setAiHarassmentShieldEnabled(bundle.settings.privacy?.aiHarassmentShieldEnabled !== false);
            if (bundle.settings.privacy?.appLock) {
              setAppLocked(true);
            }
          }
          setDevices(bundle.devices);

          // Unlock interactive UI immediately; run security session & presence checks asynchronously in background
          setAuthStatus('authenticated');

          void recordCurrentSecuritySession(user.uid, {
            hasAppLockPin: Boolean(bundle.settings?.privacy?.appLockPinHash),
          })
            .then((sessionTrust) => {
              if (auth.currentUser?.uid !== user.uid) return;
              if (sessionTrust.needsDeviceVerification) {
                setDeviceVerificationState({
                  required: true,
                  deviceName: sessionTrust.deviceName,
                  ipAddress: sessionTrust.ipAddress,
                  isSuspiciousIp: sessionTrust.isSuspiciousIp,
                  hasTotp: sessionTrust.hasTotp,
                });
              } else {
                setDeviceVerificationState(null);
              }
            })
            .catch(() => {});

          void recordTrustedLoginSession();

          void Promise.all([
            updatePresence(user.uid, presenceStatus !== 'invisible').catch(() => {}),
            setRealtimePresence(user.uid, true, presenceStatus).catch(() => {}),
          ]);
        } catch (err) {
          console.error('Failed to load user bundle:', err);
          if (hydrationEpochRef.current !== myEpoch) return;
          const cached = getCachedUserProfileLocally(user.uid);
          if (cached && cached.profileComplete) {
            setProfile(cached);
            setAuthStatus('authenticated');
            return;
          }
          const errText =
            err instanceof Error ? err.message : 'Unable to reach your profile right now.';
          setAuthErrorMsg(errText);
          // Never mistakenly drop existing users into Profile Setup on transient Firestore read/timeout errors
          setAuthStatus((prev) => (prev === 'authenticated' ? 'authenticated' : 'auth-error'));
        } finally {
          if (inFlightHydrationRef.current?.uid === user.uid) {
            inFlightHydrationRef.current = null;
          }
          endBackgroundSync();
        }
      })();

      inFlightHydrationRef.current = { uid: user.uid, promise: runHydration };
      return runHydration;
    },
    [beginBackgroundSync, endBackgroundSync]
  );

  // Public Branding & Splash Subscriptions (safe unauthenticated reads per firestore.rules)
  useEffect(() => {
    const unsubBranding = subscribeAppBranding((b) => {
      setBranding(b);
      if (b.publicBackendUrl) {
        setDiscoveredPublicBackendUrl(b.publicBackendUrl);
      }
    });
    const unsubPublicSplash = subscribePublicSplashConfig((cfg) => {
      setSplashConfig(cfg);
      setSystemConfig((prev) => ({ ...prev, splashConfig: cfg }));
      if (!cfg.enabled) {
        setSplashMinElapsed(true);
      }
    });
    return () => {
      unsubBranding();
      unsubPublicSplash();
    };
  }, []);

  // Real-time Feature Flags, Role Matrix, SystemConfig, AI Support & Admin Visibility sync when authenticated
  useEffect(() => {
    if (!authUser) {
      setFeatureFlags(DEFAULT_FEATURE_FLAGS);
      setRoleMatrix(DEFAULT_ADMIN_ROLES);
      return;
    }
    const unsubFeatures = subscribeFeatureFlags(setFeatureFlags);
    const unsubRoles = subscribeAdminRoleMatrix(setRoleMatrix);
    void loadRemoteAdminAndAppConfig(false);
    const unsubSys = subscribeSystemConfig((cfg) => {
      setSystemConfig(cfg);
      if (cfg.publicBackendUrl) {
        setDiscoveredPublicBackendUrl(cfg.publicBackendUrl);
      }
      if (cfg.splashConfig) {
        setSplashConfig(cfg.splashConfig);
        if (!cfg.splashConfig.enabled) {
          setSplashMinElapsed(true);
        }
      }
    });
    const unsubAiSupport = subscribeAiSupportConfig(setAiSupportConfig);
    const unsubAdminVis = subscribeAdminVisibilityConfig(setAdminVisibilityConfig);
    const unsubFreeChat = subscribeFreeChatConfig(setFreeChatConfig);
    const unsubUnlimGlobal = subscribeGlobalUnlimitedConfig(setGlobalUnlimitedConfig);
    const unsubMyUnlim = subscribeMyUserChatAccess(authUser.uid, setMyUserChatAccess);
    let gotExpCfg = false;
    let gotUserExp = false;
    setExperienceHydrated(false);
    const markHydratedIfReady = () => {
      if (gotExpCfg && gotUserExp) {
        setExperienceHydrated(true);
      }
    };
    const fallbackHydrateTimer = window.setTimeout(() => {
      setExperienceHydrated(true);
    }, 2500);
    const unsubExpCfg = subscribeExperienceCenterConfig((cfg) => {
      setExperienceCenterConfig(cfg);
      gotExpCfg = true;
      markHydratedIfReady();
    });
    const unsubExpSnd = subscribeExperienceSounds(setExperienceSounds);
    const unsubThemesCfg = subscribeChatThemesConfig(setChatThemesConfig);
    const unsubThemesCat = subscribeChatThemesCatalog(setCustomChatThemes);
    const unsubUserExp = subscribeUserExperiencePrefs(authUser.uid, (prefs) => {
      setUserExperiencePrefs(prefs);
      gotUserExp = true;
      markHydratedIfReady();
    });
    const unsubExpansionGlobal = subscribeExpansionConfig((cfg) => {
      setExpansionConfig(cfg);
    });
    setFreeChatPendingCount(getFreeChatPending(authUser.uid).length);
    const unsubMyVis = subscribeMyAdminVisibilityAccess(
      authUser.uid,
      authUser.email,
      setMyAdminVisibility
    );
    if (isPrimarySuperAdminEmail(authUser.email) && authUser.emailVerified) {
      void ensureSuperAdminVisibilityBootstrapped({
        uid: authUser.uid,
        email: authUser.email || '',
        displayName: authUser.displayName || profileNameRef.current,
      }).catch(() => {});
    }
    return () => {
      window.clearTimeout(fallbackHydrateTimer);
      unsubFeatures();
      unsubRoles();
      unsubSys();
      unsubAiSupport();
      unsubAdminVis();
      unsubFreeChat();
      unsubUnlimGlobal();
      unsubMyUnlim();
      unsubExpCfg();
      unsubThemesCfg();
      unsubThemesCat();
      unsubExpSnd();
      unsubUserExp();
      unsubExpansionGlobal();
      unsubMyVis();
    };
  }, [authUser, loadRemoteAdminAndAppConfig]);

  // Real-time owner-scoped local custom nicknames (/users/{uid}/nicknames/{targetUid})
  useEffect(() => {
    if (!authUser?.uid || authStatus !== 'authenticated') {
      setNicknamesMap({});
      return;
    }
    const unsubNicknames = subscribeUserNicknames(authUser.uid, setNicknamesMap);
    return () => unsubNicknames();
  }, [authUser?.uid, authStatus]);

  // Custom badges, own assigned badges, and profile visitors
  useEffect(() => {
    if (!authUser?.uid || authStatus !== 'authenticated') {
      setCustomBadges([]);
      setMyBadgeIds([]);
      setProfileVisitors([]);
      return;
    }
    const unsubBadges = subscribeCustomBadges(setCustomBadges);
    const unsubMyBadges = subscribeUserAssignedBadges(authUser.uid, setMyBadgeIds);
    const allowVisitors = settings.privacy.allowProfileVisitors !== false;
    const unsubVisitors = allowVisitors
      ? subscribeProfileVisitors(authUser.uid, setProfileVisitors)
      : () => {};
    if (!allowVisitors) setProfileVisitors([]);
    return () => {
      unsubBadges();
      unsubMyBadges();
      unsubVisitors();
    };
  }, [authUser?.uid, authStatus, settings.privacy.allowProfileVisitors]);

  // Viewed profile badges + privacy-respecting visit recording
  useEffect(() => {
    const targetUid = viewedUserProfile?.uid || publicProfileModalTarget?.uid || '';
    if (!authUser?.uid || authStatus !== 'authenticated' || !targetUid) {
      setViewedUserBadgeIds([]);
      return;
    }
    const unsubPeerBadges = subscribeUserAssignedBadges(targetUid, setViewedUserBadgeIds);
    const visitorsGate = canUseFeature(featureFlags, 'friendship', 'profileVisitors', {
      isAdmin: isAdminUser,
      isVerified: isVerifiedUser,
    });
    if (
      targetUid !== authUser.uid &&
      visitorsGate.allowed &&
      settings.privacy.showMyVisitsToOthers !== false
    ) {
      void recordProfileVisit({
        targetUid,
        visitorUid: authUser.uid,
        visitorName: profile.name || 'Friend',
        visitorUsername: profile.username || '@user',
        visitorAvatarUrl: profile.avatar,
        visitorAvatarColor: profile.avatarColor || '#25D366',
        visitorShowsVisits: true,
        targetAllowsVisitors: true,
      }).catch(() => {});
    }
    return () => unsubPeerBadges();
  }, [
    authUser?.uid,
    authStatus,
    viewedUserProfile?.uid,
    publicProfileModalTarget?.uid,
    featureFlags,
    isAdminUser,
    isVerifiedUser,
    settings.privacy.showMyVisitsToOthers,
    profile.name,
    profile.username,
    profile.avatar,
    profile.avatarColor,
  ]);

  // Friend shared moods & On This Day memories are computed below conversations declaration.

  // Automatic flush of NEXUS FREE CHAT offline queue when internet returns
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || !isOnlineNetwork || !freeChatConfig.freeChatEnabled) {
      return;
    }
    const queued = getFreeChatPending(authUser.uid);
    setFreeChatPendingCount(queued.length);
    if (queued.length === 0) return;

    let cancelled = false;
    void flushFreeChatPending({
      selfUid: authUser.uid,
      selfName: profile.name || 'Nexus User',
      selfColor: profile.avatarColor || '#25D366',
      maxChars: freeChatConfig.maxFreeMessageChars || 500,
    })
      .then((res) => {
        if (!cancelled) {
          setFreeChatPendingCount(res.remaining.length);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    authUser,
    authStatus,
    isOnlineNetwork,
    freeChatConfig.freeChatEnabled,
    freeChatConfig.maxFreeMessageChars,
    profile.name,
    profile.avatarColor,
  ]);

  // Startup Splash Screen Duration Timer (honors Admin Splash Duration setting with fast default & tap-to-skip)
  useEffect(() => {
    const initialCfg = getCachedSplashConfig();
    if (!initialCfg.enabled) {
      setSplashMinElapsed(true);
      return;
    }
    const targetMs = Math.min(900, Math.max(220, Number(initialCfg.durationMs) || 350));
    const timer = window.setTimeout(() => {
      setSplashMinElapsed(true);
    }, targetMs);
    return () => window.clearTimeout(timer);
  }, []);

  // Dismiss Splash smoothly once BOTH auth resolved and configured splash duration elapsed
  useEffect(() => {
    if (splashDismissed) return;
    if (surface !== 'main' || adminAuthenticated) {
      setSplashDismissed(true);
      return;
    }
    if (!splashConfig.enabled && authStatus !== 'loading') {
      setSplashDismissed(true);
      return;
    }
    if (authStatus !== 'loading' && splashMinElapsed) {
      setSplashFadingOut(true);
      const fadeTimer = window.setTimeout(() => {
        setSplashDismissed(true);
      }, 140);
      return () => window.clearTimeout(fadeTimer);
    }
  }, [
    splashDismissed,
    surface,
    adminAuthenticated,
    splashConfig.enabled,
    authStatus,
    splashMinElapsed,
  ]);

  useEffect(() => {
    if (!authUser) {
      setWelcomeNotice(DEFAULT_WELCOME_NOTICE);
      setWelcomeModalOpen(false);
      welcomeShownTokenRef.current = null;
      return;
    }
    const unsubWelcome = subscribeWelcomeNotice(setWelcomeNotice);
    return () => unsubWelcome();
  }, [authUser]);

  useEffect(() => {
    void getBiometricCapabilities().then(setBioCaps);
  }, [appLocked, deviceVerificationState?.required, userPasskeys.length]);

  useEffect(() => {
    const splashActive =
      surface === 'main' &&
      !adminAuthenticated &&
      !splashDismissed &&
      splashConfig.enabled;
    if (
      !authUser ||
      authStatus !== 'authenticated' ||
      adminAuthenticated ||
      surface !== 'main' ||
      appLocked ||
      deviceVerificationState?.required ||
      splashActive
    ) {
      return;
    }
    if (!shouldShowWelcomeNotice(welcomeNotice, authUser.uid, welcomeShownTokenRef.current)) {
      return;
    }
    const nextToken = getWelcomeNoticeToken(welcomeNotice);
    const timer = window.setTimeout(() => {
      welcomeShownTokenRef.current = nextToken;
      setWelcomeModalOpen(true);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [
    authUser,
    authStatus,
    adminAuthenticated,
    surface,
    appLocked,
    deviceVerificationState?.required,
    welcomeNotice,
    splashDismissed,
    splashConfig.enabled,
  ]);

  useEffect(() => {
    if (!authUser) {
      setUserBgMusicEnabled(true);
      return;
    }
    let storedPref: boolean | null = null;
    try {
      const raw = localStorage.getItem(`cwf_user_bg_music_${authUser.uid}`);
      if (raw === '0') storedPref = false;
      else if (raw === '1') storedPref = true;
    } catch {
      // ignore storage errors
    }
    if (typeof settings.notifications.bgMusicEnabled === 'boolean') {
      setUserBgMusicEnabled(settings.notifications.bgMusicEnabled);
      try {
        localStorage.setItem(
          `cwf_user_bg_music_${authUser.uid}`,
          settings.notifications.bgMusicEnabled ? '1' : '0'
        );
      } catch {
        // ignore storage errors
      }
    } else if (storedPref !== null) {
      setUserBgMusicEnabled(storedPref);
    } else {
      setUserBgMusicEnabled(true);
    }
  }, [authUser, settings.notifications.bgMusicEnabled]);

  useEffect(() => {
    const resolvedName =
      (branding.appName || systemConfig.appName || 'NEXUS CHAT PRO').trim() || 'NEXUS CHAT PRO';
    const resolvedShortName =
      resolvedName.length <= 16
        ? resolvedName
        : resolvedName.split(/\s+/).slice(0, 2).join(' ').slice(0, 16) || 'NEXUS CHAT';
    const resolvedDesc =
      (branding.tagline || '').trim() ||
      'A modern mobile-first messaging, status updates, vertical video, communities, and calls application.';
    const hasCustomAppLogo = Boolean(
      branding.logoUrl &&
        branding.logoUrl.trim() &&
        branding.logoUrl !== '/cwf-logo.svg' &&
        branding.logoUrl !== '/pwa-192x192.png'
    );
    const launcherIcon = (branding.androidIconUrl || branding.logoUrl || '').trim();
    const hasCustomLauncher = Boolean(
      launcherIcon &&
        launcherIcon !== '/cwf-logo.svg' &&
        launcherIcon !== '/pwa-192x192.png' &&
        launcherIcon !== '/pwa-512x512.png'
    );
    const cacheVersion = branding.updatedAtMs || 2;
    const icon192App = hasCustomAppLogo
      ? `/api/app-icon/192.png?kind=app&v=${cacheVersion}`
      : `/pwa-192x192.png?v=${cacheVersion}`;
    const icon192Launcher = hasCustomLauncher
      ? `/api/app-icon/192.png?v=${cacheVersion}`
      : `/pwa-192x192.png?v=${cacheVersion}`;
    const apple180 = hasCustomLauncher
      ? `/api/app-icon/180.png?v=${cacheVersion}`
      : `/apple-touch-icon.png?v=${cacheVersion}`;

    document.title = resolvedName;
    document.documentElement.style.setProperty('--cwf-accent', branding.accentColor || '#25D366');

    const updateMeta = (selector: string, content: string) => {
      const el = document.querySelector<HTMLMetaElement>(selector);
      if (el) el.setAttribute('content', content);
    };
    updateMeta('meta[name="apple-mobile-web-app-title"]', resolvedShortName);
    updateMeta('meta[property="og:title"]', resolvedName);
    updateMeta('meta[name="description"]', resolvedDesc);
    updateMeta('meta[property="og:description"]', resolvedDesc);

    const iconPng = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/png"]');
    if (iconPng) iconPng.setAttribute('href', icon192App);
    const iconSvg = document.querySelector<HTMLLinkElement>('link[rel="icon"]:not([sizes])');
    if (iconSvg) {
      iconSvg.setAttribute('href', icon192App);
      iconSvg.setAttribute('type', 'image/png');
    }
    const appleTouch = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleTouch) appleTouch.setAttribute('href', apple180);

    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink && branding.updatedAtMs) {
      manifestLink.setAttribute('href', `/manifest.webmanifest?v=${branding.updatedAtMs}`);
    }
    if (branding.updatedAtMs && branding.updatedAtMs !== lastInvalidatedBrandingTsRef.current) {
      lastInvalidatedBrandingTsRef.current = branding.updatedAtMs;
      void invalidateBrandingBrowserCaches();
    }
    void syncSwBrandingContext({ appName: resolvedName, badgeLogo: icon192Launcher });
  }, [
    branding.appName,
    branding.logoUrl,
    branding.androidIconUrl,
    branding.tagline,
    branding.accentColor,
    branding.updatedAtMs,
    systemConfig.appName,
  ]);

  // Capture ?nxqr= QR connect token, ?nxnd= NameDrop token, and ?ref=/?user= invite handles on initial load
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      let dirty = false;
      const token = params.get('nxqr');
      if (token) {
        pendingQrDeepLinkRef.current = token;
        params.delete('nxqr');
        dirty = true;
      }
      const ndToken = params.get('nxnd');
      if (ndToken) {
        pendingNameDropDeepLinkRef.current = ndToken;
        params.delete('nxnd');
        dirty = true;
      }
      const rawInviteHandle = (params.get('ref') || params.get('user') || '').trim();
      if (rawInviteHandle) {
        pendingInviteHandleRef.current = rawInviteHandle.replace(/^@+/, '');
        params.delete('ref');
        params.delete('user');
        params.delete('invite');
        dirty = true;
      } else if (params.has('invite')) {
        params.delete('invite');
        dirty = true;
      }
      if (dirty) {
        const nextQuery = params.toString();
        const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {
      // ignore URL parsing errors
    }
  }, []);

  useEffect(() => {
    if (
      !authUser ||
      authStatus !== 'authenticated' ||
      adminAuthenticated ||
      surface === 'admin-dashboard' ||
      appLocked ||
      deviceVerificationState?.required
    ) {
      return;
    }
    if (pendingNameDropDeepLinkRef.current) {
      const ndToken = pendingNameDropDeepLinkRef.current;
      pendingNameDropDeepLinkRef.current = null;
      setNameDropModalState({ open: true, token: ndToken });
      return;
    }
    if (pendingQrDeepLinkRef.current) {
      const token = pendingQrDeepLinkRef.current;
      pendingQrDeepLinkRef.current = null;
      setQrModalState({ open: true, tab: 'scan', rawQr: token });
      return;
    }
    if (pendingInviteHandleRef.current) {
      const inviteHandle = pendingInviteHandleRef.current;
      pendingInviteHandleRef.current = null;
      void searchUserByUsernameOrPhone(inviteHandle)
        .then((found) => {
          if (!found || found.uid === authUser.uid) return;
          setPublicProfileModalTarget({ uid: found.uid });
        })
        .catch(() => {});
    }
  }, [
    authUser,
    authStatus,
    adminAuthenticated,
    surface,
    appLocked,
    deviceVerificationState?.required,
  ]);

  // Auto-open NameDrop Pro if a native Android/iOS NFC tap fires while logged in
  useEffect(() => {
    const onNativeNfcToken = (ev: Event) => {
      const detail = (ev as CustomEvent<{ token?: string }>).detail;
      const tok = detail?.token?.trim();
      if (!tok) return;
      if (!authUser || authStatus !== 'authenticated' || appLocked) {
        pendingNameDropDeepLinkRef.current = tok;
        return;
      }
      setNameDropModalState({ open: true, token: tok });
    };
    window.addEventListener('nexus-namedrop-nfc-token', onNativeNfcToken);
    return () => window.removeEventListener('nexus-namedrop-nfc-token', onNativeNfcToken);
  }, [authUser, authStatus, appLocked]);

  // Global Admin-Controlled Background Music Audio Engine
  useEffect(() => {
    const audioEl = bgAudioRef.current;
    if (!audioEl) return;

    const musicUrl = (systemConfig.bgMusicUrl || '').trim();
    const shouldPlay =
      Boolean(authUser) &&
      authStatus === 'authenticated' &&
      !adminAuthenticated &&
      surface !== 'admin-dashboard' &&
      surface !== 'admin-login' &&
      !appLocked &&
      !deviceVerificationState?.required &&
      !activeCall &&
      !incomingCallSignal &&
      userBgMusicEnabled &&
      Boolean(systemConfig.bgMusicAutoPlay) &&
      Boolean(musicUrl);

    const targetVol =
      typeof systemConfig.bgMusicVolume === 'number'
        ? Math.min(1, Math.max(0, systemConfig.bgMusicVolume))
        : 0.4;
    audioEl.volume = targetVol;

    if (!shouldPlay) {
      if (!audioEl.paused) {
        audioEl.pause();
      }
      return;
    }

    if (audioEl.getAttribute('data-track-url') !== musicUrl) {
      audioEl.setAttribute('data-track-url', musicUrl);
      audioEl.src = musicUrl;
      audioEl.load();
    }

    let cleanupUnlock: (() => void) | null = null;
    const tryPlay = () => {
      audioEl.volume = targetVol;
      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Browser blocked unmuted autoplay until first user gesture
          const unlock = () => {
            window.removeEventListener('pointerdown', unlock, true);
            window.removeEventListener('keydown', unlock, true);
            if (bgAudioRef.current) {
              bgAudioRef.current.volume = targetVol;
              void bgAudioRef.current.play().catch(() => {});
            }
          };
          window.addEventListener('pointerdown', unlock, { once: true, capture: true });
          window.addEventListener('keydown', unlock, { once: true, capture: true });
          cleanupUnlock = () => {
            window.removeEventListener('pointerdown', unlock, true);
            window.removeEventListener('keydown', unlock, true);
          };
        });
      }
    };

    tryPlay();
    return () => {
      cleanupUnlock?.();
    };
  }, [
    authUser,
    authStatus,
    adminAuthenticated,
    surface,
    appLocked,
    deviceVerificationState?.required,
    activeCall,
    incomingCallSignal,
    userBgMusicEnabled,
    systemConfig.bgMusicUrl,
    systemConfig.bgMusicAutoPlay,
    systemConfig.bgMusicVolume,
  ]);

  // Real-time Admin Sync (supports Main Super Admin, Vice Super Admin & delegated Admins; zero overhead for regular users)
  useEffect(() => {
    if (!authUser || !authUser.emailVerified) {
      setIsAdminUser(false);
      return;
    }

    const refreshAdminFlag = () => {
      adminAccessCache.delete(authUser.uid);
      void verifyAdminAccess(authUser.uid)
        .then(setIsAdminUser)
        .catch(() => setIsAdminUser(false));
    };

    refreshAdminFlag();

    // Subscribe to own admin record only if primary super admin or already verified admin
    if (!isPrimarySuperAdminEmail(authUser.email)) {
      return;
    }

    const unsubAdminDoc = onSnapshot(
      doc(db, 'admins', authUser.uid),
      () => {
        refreshAdminFlag();
      },
      () => {
        // Ignore transient permission errors during auth settlement
      }
    );

    return () => {
      unsubAdminDoc();
    };
  }, [authUser]);

  // Welcome Voice Playback (Strict Once-Per-App-Launch, after hydration & bgAudio paused check)
  useEffect(() => {
    if (
      !authUser ||
      authStatus !== 'authenticated' ||
      adminAuthenticated ||
      surface !== 'main' ||
      !splashDismissed ||
      !experienceHydrated ||
      appLocked ||
      deviceVerificationState?.required ||
      activeCall ||
      incomingCallSignal
    ) {
      return;
    }
    // Explicitly check bgAudioRef.current?.paused so welcome voice does not override active background music
    if (bgAudioRef.current && !bgAudioRef.current.paused) {
      return;
    }
    triggerWelcomeVoiceOnce(systemConfig, {
      displayName: profile.name,
      experienceConfig: experienceCenterConfig,
      userPrefs: userExperiencePrefs,
      bgAudioEl: bgAudioRef.current,
    });
  }, [
    authUser,
    authStatus,
    adminAuthenticated,
    surface,
    splashDismissed,
    experienceHydrated,
    appLocked,
    deviceVerificationState?.required,
    activeCall,
    incomingCallSignal,
    systemConfig,
    profile.name,
    experienceCenterConfig,
    userExperiencePrefs,
  ]);

  // Centralized Firebase Auth Session Listener (never flickers to Login before persistence/redirect settles)
  const adminAuthenticatedRef = useRef(adminAuthenticated);
  useEffect(() => {
    adminAuthenticatedRef.current = adminAuthenticated;
  }, [adminAuthenticated]);
  const appLockPrivacyRef = useRef(settings.privacy.appLock);
  useEffect(() => {
    appLockPrivacyRef.current = settings.privacy.appLock;
  }, [settings.privacy.appLock]);

  useEffect(() => {
    let cancelled = false;
    let authSettled = false;

    const applyAuthenticatedFastPathOrHydrate = async (user: FirebaseUser) => {
      try {
        if (!user.phoneNumber && !user.emailVerified) {
          if (!cancelled) setAuthStatus('verify-email');
          return;
        }
        const cachedProf = getCachedUserProfileLocally(user.uid);
        if (cachedProf && cachedProf.profileComplete) {
          if (!cancelled) {
            setProfile(cachedProf);
            const cachedSet = getCachedUserSettings(user.uid);
            if (cachedSet) {
              setSettings(cachedSet);
              cacheAppearanceLocally(cachedSet.appearance);
              setAiHarassmentShieldEnabled(cachedSet.privacy?.aiHarassmentShieldEnabled !== false);
              if (cachedSet.privacy?.appLock) {
                setAppLocked(true);
              }
            }
            setCachedConversations(loadCachedConversations(user.uid));
            setPendingQueue(getPendingQueue(user.uid));
            setAuthStatus('authenticated');
          }
          void hydrateAuthenticatedUser(user);
          return;
        }
        await hydrateAuthenticatedUser(user);
      } catch (err) {
        console.error('Auth session resolution failed:', err);
        if (!cancelled) {
          const cachedProf = getCachedUserProfileLocally(user.uid);
          if (cachedProf && cachedProf.profileComplete) {
            setProfile(cachedProf);
            setAuthStatus('authenticated');
            return;
          }
          setAuthErrorMsg(
            isOfflineFirestoreError(err)
              ? 'Connection interrupted while restoring your session. Please check your internet and tap Retry.'
              : 'Unable to confirm your profile right now. Please tap Retry.'
          );
          setAuthStatus((prev) => (prev === 'authenticated' ? 'authenticated' : 'auth-error'));
        }
      }
    };
    resolveUserAuthRef.current = applyAuthenticatedFastPathOrHydrate;

    // Resolve pending mobile/APK OAuth redirect BEFORE treating a null auth emission as logged out
    const hasPendingRedirect = (() => {
      try {
        if (sessionStorage.getItem('cwf_pending_oauth_redirect') === '1') {
          sessionStorage.removeItem('cwf_pending_oauth_redirect');
          return true;
        }
        const search = window.location.search || '';
        return search.includes('state=') && search.includes('code=');
      } catch {
        return false;
      }
    })();

    const redirectSettledPromise: Promise<void> = authPersistenceReady
      .catch(() => {})
      .then(() => {
        if (!hasPendingRedirect) return null;
        return getRedirectResult(auth).catch((err) => {
          if (!cancelled && err) {
            const msg = err instanceof Error ? err.message : 'Unable to complete sign-in redirect.';
            setAuthErrorMsg(msg);
          }
          return null;
        });
      })
      .then(() => waitForAuthSettlement(hasPendingRedirect ? 8000 : 3500));

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (cancelled) return;
      try {
        // Wait for browserLocalPersistence and any active OAuth redirect handshake to settle
        await redirectSettledPromise;
        if (cancelled) return;
        const resolvedUser = user || auth.currentUser;
        authSettled = true;
        setAuthUser(resolvedUser);
        if (!resolvedUser) {
          // If a persisted session exists in local storage while offline, avoid kicking user to Login prematurely
          if (
            typeof navigator !== 'undefined' &&
            navigator.onLine === false &&
            hasPersistedFirebaseAuthSession()
          ) {
            setAuthErrorMsg(
              'You appear to be offline. Reconnect to restore your active session.'
            );
            setAuthStatus((prev) => (prev === 'authenticated' ? 'authenticated' : 'auth-error'));
            return;
          }
          setIsAdminUser(false);
          setAdminAuthenticated(false);
          setAuthErrorMsg(null);
          setAuthStatus('unauthenticated');
          return;
        }

        // Hold workspace hydration if post-password conditional Passkey verification is active
        const passkeyGate = getPendingPasskeyGate();
        if (passkeyGate.active && (!passkeyGate.uid || passkeyGate.uid === resolvedUser.uid)) {
          setAuthStatus('unauthenticated');
          return;
        }

        // Still resolve auth state silently if landing on admin-login/admin-dashboard so navigating back never gets stuck on loading
        if (surfaceRef.current === 'admin-login' || surfaceRef.current === 'admin-dashboard') {
          void applyAuthenticatedFastPathOrHydrate(resolvedUser);
          return;
        }

        // Restore admin dashboard if user refreshed while in Admin Console
        try {
          if (sessionStorage.getItem('cwf_admin_surface') === '1') {
            const isAdmin = await Promise.race([
              verifyAdminAccess(resolvedUser.uid).catch(() => false),
              new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 3200)),
            ]);
            if (cancelled) return;
            if (isAdmin) {
              setAdminAuthenticated(true);
              nav.navigate(
                {
                  surface: 'admin-dashboard',
                  adminSection:
                    nav.currentRoute.surface === 'admin-dashboard'
                      ? nav.currentRoute.adminSection || 'overview'
                      : 'overview',
                },
                { replace: true }
              );
              setAuthStatus('authenticated');
              void loadRemoteAdminAndAppConfig(true);
              return;
            }
            sessionStorage.removeItem('cwf_admin_surface');
          }
        } catch {
          // Ignore sessionStorage errors
        }

        await applyAuthenticatedFastPathOrHydrate(resolvedUser);
      } catch (err) {
        console.error('onAuthStateChanged failure:', err);
        if (!cancelled) {
          const current = auth.currentUser;
          if (current) {
            const cachedProf = getCachedUserProfileLocally(current.uid);
            if (cachedProf && cachedProf.profileComplete) {
              setProfile(cachedProf);
              setAuthStatus('authenticated');
              return;
            }
          }
          setAuthErrorMsg('Connection interrupted while checking your session. Please tap Retry.');
          setAuthStatus((prev) =>
            prev === 'authenticated'
              ? 'authenticated'
              : hasPersistedFirebaseAuthSession() || current
                ? 'auth-error'
                : 'unauthenticated'
          );
        }
      }
    });

    // Long-timeout safety net (10s) ONLY when Firebase Auth fails to respond at all.
    // Never redirects a user with an existing persisted session to the Login Page.
    const startupFailsafeTimer = window.setTimeout(() => {
      if (cancelled || authSettled) return;
      const current = auth.currentUser;
      if (current) {
        authSettled = true;
        setAuthUser(current);
        const passkeyGate = getPendingPasskeyGate();
        if (passkeyGate.active && (!passkeyGate.uid || passkeyGate.uid === current.uid)) {
          setAuthStatus('unauthenticated');
          return;
        }
        void applyAuthenticatedFastPathOrHydrate(current);
        return;
      }
      if (hasPersistedFirebaseAuthSession()) {
        setAuthErrorMsg(
          'Taking longer than usual to restore your session. Check your connection and tap Retry.'
        );
        setAuthStatus((prev) => (prev === 'loading' ? 'auth-error' : prev));
        return;
      }
      authSettled = true;
      setAuthUser(null);
      setAuthStatus((prev) => (prev === 'loading' ? 'unauthenticated' : prev));
    }, 10_000);

    return () => {
      cancelled = true;
      resolveUserAuthRef.current = null;
      window.clearTimeout(startupFailsafeTimer);
      unsubscribe();
    };
  }, [hydrateAuthenticatedUser, loadRemoteAdminAndAppConfig]);

  // Capture initial notification deep-link parameters (?chatId=...&quickReply=1)
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const deepChatId = url.searchParams.get('chatId') || url.searchParams.get('chat');
      const quickReply = url.searchParams.get('quickReply') === '1';
      if (deepChatId) {
        pendingDeepLinkRef.current = { chatId: deepChatId, quickReply };
        url.searchParams.delete('chatId');
        url.searchParams.delete('chat');
        url.searchParams.delete('quickReply');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // Ignore URL parsing errors
    }
  }, []);

  // Single mount-once ID token listener for automatic refresh syncing to Service Worker
  useEffect(() => {
    const unsubToken = onIdTokenChanged(auth, (user) => {
      if (!user) {
        if (authStatusRef.current === 'unauthenticated') {
          swAuthSignatureRef.current = '';
          void clearSwAuthContext();
        }
        return;
      }
      if (authStatusRef.current !== 'authenticated' || adminAuthenticatedRef.current) return;
      if (!user.refreshToken) return;
      const sig = `${user.uid}|${user.refreshToken}|${profileNameRef.current || ''}|${appLockPrivacyRef.current}`;
      if (swAuthSignatureRef.current === sig) return;
      swAuthSignatureRef.current = sig;
      void syncSwAuthContext({
        uid: user.uid,
        senderName: profileNameRef.current || user.displayName || 'Friend',
        refreshToken: user.refreshToken,
        appLockEnabled: appLockPrivacyRef.current,
      });
    });

    return () => {
      unsubToken();
    };
  }, []);

  // Keep Service Worker auth context & active Web Push subscription synchronized on state changes
  useEffect(() => {
    if (authUser && authStatus === 'authenticated' && !adminAuthenticated && authUser.refreshToken) {
      const sig = `${authUser.uid}|${authUser.refreshToken}|${profile.name || ''}|${settings.privacy.appLock}`;
      if (swAuthSignatureRef.current !== sig) {
        swAuthSignatureRef.current = sig;
        void syncSwAuthContext({
          uid: authUser.uid,
          senderName: profile.name || authUser.displayName || 'Friend',
          refreshToken: authUser.refreshToken,
          appLockEnabled: settings.privacy.appLock,
        });
      }
    }

    const pushSyncTimer =
      authUser && authStatus === 'authenticated' && !adminAuthenticated
        ? window.setTimeout(() => {
            void syncExistingPushSubscription(authUser.uid);
          }, 1500)
        : null;

    const onResumeRefreshPush = () => {
      if (authUser && document.visibilityState === 'visible') {
        void syncExistingPushSubscription(authUser.uid);
      }
    };
    const onOnlineRefreshPush = () => {
      if (authUser) {
        void syncExistingPushSubscription(authUser.uid, { force: true });
      }
    };
    document.addEventListener('visibilitychange', onResumeRefreshPush);
    window.addEventListener('online', onOnlineRefreshPush);
    const unsubSwLifecycle =
      authUser && authStatus === 'authenticated' && !adminAuthenticated
        ? subscribePushLifecycleListeners(authUser.uid)
        : () => {};

    return () => {
      unsubSwLifecycle();
      if (pushSyncTimer !== null) window.clearTimeout(pushSyncTimer);
      document.removeEventListener('visibilitychange', onResumeRefreshPush);
      window.removeEventListener('online', onOnlineRefreshPush);
    };
  }, [authUser, authStatus, adminAuthenticated, profile.name, settings.privacy.appLock]);

  // Prevent unintended long-press text selection or context menus without blocking native passive touch scrolling
  useEffect(() => {
    const handleGestureStart = (e: Event) => {
      e.preventDefault();
    };
    const handleDragStart = (e: DragEvent) => {
      e.preventDefault();
    };
    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const isAllowed = Boolean(
        target?.closest(
          'input, textarea, select, [contenteditable="true"], .chat-message-bubble, .chat-selectable'
        )
      );
      if (!isAllowed) {
        e.preventDefault();
      }
    };

    document.addEventListener('gesturestart', handleGestureStart);
    document.addEventListener('dragstart', handleDragStart);
    document.addEventListener('contextmenu', handleContextMenu);

    return () => {
      document.removeEventListener('gesturestart', handleGestureStart);
      document.removeEventListener('dragstart', handleDragStart);
      document.removeEventListener('contextmenu', handleContextMenu);
    };
  }, []);

  // Multi-Signal Real Connectivity Monitoring (Firestore manages stream reconnects natively)
  useEffect(() => {
    const unsub = subscribeConnectivity((snapshot) => {
      setConnectivityMode(snapshot.mode);
      setIsOnlineNetwork(snapshot.mode !== 'offline');
    });
    return () => {
      unsub();
    };
  }, []);

  // Trusted Server-Clock Countdown Ticker for 72-Hour Unlimited Chat
  useEffect(() => {
    const id = window.setInterval(() => {
      setUnlimitedNowTick(getTrustedServerNowMs());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const unlimitedChatEval = useMemo(
    () => evaluateUnlimitedChatStatus(globalUnlimitedConfig, myUserChatAccess, unlimitedNowTick),
    [globalUnlimitedConfig, myUserChatAccess, unlimitedNowTick]
  );

  useEffect(() => {
    const prev = prevUnlimitedStatusRef.current;
    prevUnlimitedStatusRef.current = unlimitedChatEval.status;
    if (prev === 'ACTIVE' && unlimitedChatEval.status === 'EXPIRED') {
      setUnlimitedExpiredToast(true);
    }
  }, [unlimitedChatEval.status]);

  // Keep mobile layout height aligned with visualViewport passively so scrolling & keyboard transitions stay 120fps
  useEffect(() => {
    const updateViewportHeight = () => {
      const vv = window.visualViewport;
      if (!vv) {
        setVvHeight((prev) => (prev === null ? prev : null));
        return;
      }
      const layoutHeight = Math.max(window.innerHeight, document.documentElement?.clientHeight || 0);
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      const inputFocused = activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select';
      const keyboardLikelyOpen = layoutHeight - vv.height > 80 || (inputFocused && vv.height < layoutHeight - 40);
      if (keyboardLikelyOpen && window.innerWidth < 1024) {
        const nextH = Math.round(vv.height);
        setVvHeight((prev) => (prev === nextH ? prev : nextH));
        if (window.scrollY !== 0) {
          window.scrollTo(0, 0);
        }
      } else {
        setVvHeight((prev) => (prev === null ? prev : null));
      }
    };

    updateViewportHeight();
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', updateViewportHeight, { passive: true });
      vv.addEventListener('scroll', updateViewportHeight, { passive: true });
    }
    window.addEventListener('resize', updateViewportHeight, { passive: true });

    return () => {
      if (vv) {
        vv.removeEventListener('resize', updateViewportHeight);
        vv.removeEventListener('scroll', updateViewportHeight);
      }
      window.removeEventListener('resize', updateViewportHeight);
    };
  }, []);

  // Online / Offline, RTDB Presence onDisconnect, Last Seen & App Lock Lifecycle
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated) return;
    const uid = authUser.uid;
    const detachRtdb = attachRtdbPresenceListener(uid, presenceStatus);
    const visibleOnBoot = document.visibilityState === 'visible' && presenceStatus !== 'invisible';
    void updatePresence(uid, visibleOnBoot);
    void setRealtimePresence(uid, document.visibilityState === 'visible', presenceStatus);
    const preferredAiLang = settings.appearance.language === 'বাংলা' ? 'bn' : 'auto';
    if (document.visibilityState === 'visible') {
      void recordUserAppActivityClient(uid, preferredAiLang);
    }

    const handleVisibility = () => {
      const visible = document.visibilityState === 'visible';
      void updatePresence(uid, visible && presenceStatus !== 'invisible');
      void setRealtimePresence(uid, visible, presenceStatus);
      if (visible) {
        void recordUserAppActivityClient(uid, preferredAiLang);
      }
      if (!visible && settings.privacy.appLock) {
        setAppLocked(true);
      }
    };
    const handleUnload = () => {
      void updatePresence(uid, false);
      void setRealtimePresence(uid, false, presenceStatus);
    };

    const heartbeatId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void updatePresence(uid, presenceStatus !== 'invisible');
        void setRealtimePresence(uid, true, presenceStatus);
      }
    }, 300_000);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    return () => {
      window.clearInterval(heartbeatId);
      detachRtdb();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
    };
  }, [authUser, authStatus, adminAuthenticated, settings.privacy.appLock, presenceStatus]);

  // Scheduled Messages Background Delivery Worker
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated || !isOnlineNetwork) {
      return;
    }
    const scheduledAllowed = canUseFeature(featureFlags, 'nextgen', 'scheduledMessages', {
      isAdmin: isAdminUser,
      isVerified: isVerifiedUser,
    }).allowed;
    if (!scheduledAllowed) return;
    if (document.visibilityState === 'visible') {
      void deliverDueScheduledMessages();
    }
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void deliverDueScheduledMessages();
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [authUser, authStatus, adminAuthenticated, isOnlineNetwork, featureFlags, isAdminUser, isVerifiedUser]);

  // Cross-platform install state is managed cleanly via usePWAInstall()

  // Core Priority Subscriptions: Chats, Contacts & Support (mount immediately on sign-in)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated) return;
    const uid = authUser.uid;
    chatsHydratedRef.current = false;
    privateInitialSeenRef.current = false;
    groupInitialSeenRef.current = false;

    const unsubPrivate = subscribePrivateChats(uid, (chats) => {
      setPrivateChats(chats);
      if (!privateInitialSeenRef.current) {
        privateInitialSeenRef.current = true;
        chats.forEach((c) => {
          lastNotifiedAtRef.current[c.id] = Math.max(
            lastNotifiedAtRef.current[c.id] || 0,
            c.lastMessageAtMs || 0
          );
          if (c.lastMessageId) {
            lastNotifiedMsgIdRef.current[c.id] = c.lastMessageId;
          }
        });
        if (groupInitialSeenRef.current) {
          chatsHydratedRef.current = true;
        }
      }
    });

    const unsubGroups = subscribeGroupChats(uid, (groups) => {
      setGroupChats(groups);
      if (!groupInitialSeenRef.current) {
        groupInitialSeenRef.current = true;
        groups.forEach((g) => {
          lastNotifiedAtRef.current[g.id] = Math.max(
            lastNotifiedAtRef.current[g.id] || 0,
            g.lastMessageAtMs || 0
          );
          if (g.lastMessageId) {
            lastNotifiedMsgIdRef.current[g.id] = g.lastMessageId;
          }
        });
        if (privateInitialSeenRef.current) {
          chatsHydratedRef.current = true;
        }
      }
    });

    const unsubEntries = subscribeUserChatEntries(uid, setUserChatEntries);
    const unsubBlocks = subscribeBlockedUsers(uid, setBlockedUsers);
    const unsubBlockedByOthers = subscribeBlockedByOthers(uid, setBlockedByPeerUids);
    const unsubContacts = subscribeContacts(uid, setSavedContacts);
    const unsubSupportConv = subscribeSupportConversation(uid, setSupportConversation);
    const unsubSupportMsgs = subscribeSupportMessages(uid, setSupportMessages);
    const unsubSupportReqs = subscribeMySupportRequests(uid, setMySupportRequests);

    const hydrateTimer = window.setTimeout(() => {
      if (privateInitialSeenRef.current || groupInitialSeenRef.current) {
        chatsHydratedRef.current = true;
      }
    }, 3500);

    return () => {
      window.clearTimeout(hydrateTimer);
      unsubPrivate();
      unsubGroups();
      unsubEntries();
      unsubBlocks();
      unsubBlockedByOthers();
      unsubContacts();
      unsubSupportConv();
      unsubSupportMsgs();
      unsubSupportReqs();
    };
  }, [authUser, authStatus, adminAuthenticated]);

  // Deferred Background Subscriptions: Stories, Calls & Communities (mounted after priority flag unlocks)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated || !backgroundPriorityReady) {
      return;
    }
    const uid = authUser.uid;

    const unsubStories = subscribeActiveStories(uid, setRawStories);
    const unsubStoryPrefs = subscribeUserStoryPrefs(uid, setUserStoryPrefs);
    const unsubCalls = subscribeCallLogs(uid, setCalls);
    const unsubCommunities = subscribeCommunities(uid, setCommunities);

    void cleanupExpiredStoriesForUser(uid);
    const storyCleanupTimer = window.setInterval(() => {
      void cleanupExpiredStoriesForUser(uid);
    }, 300000);

    return () => {
      window.clearInterval(storyCleanupTimer);
      unsubStories();
      unsubStoryPrefs();
      unsubCalls();
      unsubCommunities();
    };
  }, [authUser, authStatus, adminAuthenticated, backgroundPriorityReady]);

  // Super Admin Presence Subscription (for Smart Offline Support handoff)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated') return;
    const targetAdminUid = adminVisibilityConfig.superAdminUid?.trim();
    if (!targetAdminUid) {
      setSuperAdminPresence(null);
      return;
    }
    return subscribePeerPresence(targetAdminUid, setSuperAdminPresence);
  }, [authUser, authStatus, adminVisibilityConfig.superAdminUid]);

  // NEXUS DISCOVER Profile Sync & Incoming Follow Requests Listener (deferred behind priority flag)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated || !backgroundPriorityReady) {
      return;
    }
    if (!profile.username) return;
    let cancelled = false;
    const runDiscoverSync = () => {
      if (cancelled) return;
      void syncOwnDiscoverProfile({
        uid: authUser.uid,
        fullName: profile.name,
        username: profile.username,
        avatarUrl: profile.avatar,
        avatarColor: profile.avatarColor,
        about: profile.about,
        verified: profile.verified,
        coverUrl: profile.coverUrl,
        websiteUrl: profile.websiteUrl,
        category: profile.category,
        location: profile.location,
      })
        .then((prof) => {
          if (!cancelled && prof) setDiscoverProfile(prof);
          if (!cancelled) void reconcileOwnDiscoverCounts(authUser.uid);
        })
        .catch(() => {});
    };

    runDiscoverSync();
    window.addEventListener('online', runDiscoverSync);

    void fetchMyFollowEdges(authUser.uid)
      .then((edges) => {
        if (!cancelled) {
          setFollowingUids(
            new Set(edges.filter((e) => e.status === 'accepted').map((e) => e.targetUid))
          );
        }
      })
      .catch(() => {});

    const unsubReqs = subscribeIncomingFollowRequests(authUser.uid, setIncomingFollowRequests);
    return () => {
      cancelled = true;
      window.removeEventListener('online', runDiscoverSync);
      unsubReqs();
    };
  }, [
    authUser,
    authStatus,
    adminAuthenticated,
    backgroundPriorityReady,
    profile.name,
    profile.username,
    profile.avatar,
    profile.avatarColor,
    profile.about,
    profile.verified,
    profile.coverUrl,
    profile.websiteUrl,
    profile.category,
    profile.location,
  ]);

  // Admin Real-Time Reports & Live Stats Subscription
  useEffect(() => {
    if (!adminAuthenticated || surface !== 'admin-dashboard') return;
    const unsubReports = subscribeReportsForAdmin(setReports);
    void fetchAdminLiveMetrics()
      .then((stats) => setAdminLiveStats(stats))
      .catch(() => {});
    return () => unsubReports();
  }, [adminAuthenticated, surface]);

  // Peer Presence Listeners (bounded to active peer + top 12 most recent private chats)
  const activePrivatePeerUid = useMemo(() => {
    if (!authUser || !activeChatId || activeChatId === META_AI_CONTACT_ID) return '';
    const active = privateChats.find((c) => c.id === activeChatId);
    return active?.participantIds.find((p) => p !== authUser.uid) || '';
  }, [authUser, activeChatId, privateChats]);

  const peerUidsKey = useMemo(() => {
    if (!authUser) return '';
    const recentSorted = [...privateChats]
      .sort((a, b) => (b.lastMessageAtMs || 0) - (a.lastMessageAtMs || 0))
      .map((c) => c.participantIds.find((p) => p !== authUser.uid) || '')
      .filter(Boolean);
    const prioritized = Array.from(
      new Set([...(activePrivatePeerUid ? [activePrivatePeerUid] : []), ...recentSorted])
    ).slice(0, 12);
    return prioritized.sort().join(',');
  }, [privateChats, authUser, activePrivatePeerUid]);

  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated || !peerUidsKey) return;
    const peerUids = peerUidsKey.split(',').filter(Boolean);
    const unsubs = peerUids.map((peerUid) =>
      subscribePeerPresence(peerUid, (presence) => {
        setPresenceMap((prev) => ({ ...prev, [peerUid]: presence }));
      })
    );
    let cancelled = false;
    void Promise.all(
      peerUids.map(async (peerUid) => {
        const perms = await resolvePeerPrivacyPolicy(peerUid, authUser.uid, settings.privacy.lastSeen);
        return [peerUid, perms] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, PeerVisibilityPermissions> = {};
      entries.forEach(([id, perms]) => {
        next[id] = perms;
      });
      setPeerPrivacyMap(next);
    });
    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [authUser, authStatus, adminAuthenticated, peerUidsKey, settings.privacy.lastSeen]);

  // Fetch verified badge status for private peers, group participants & saved contacts
  const allPeerUidsKey = useMemo(() => {
    if (!authUser) return '';
    const ids = new Set<string>();
    privateChats.forEach((c) => {
      const peer = c.participantIds.find((p) => p !== authUser.uid);
      if (peer) ids.add(peer);
    });
    groupChats.forEach((g) => {
      g.memberIds.forEach((m) => {
        if (m && m !== authUser.uid) ids.add(m);
      });
    });
    savedContacts.forEach((c) => {
      if (c.contactUid && c.contactUid !== authUser.uid) ids.add(c.contactUid);
    });
    return Array.from(ids).sort().join(',');
  }, [authUser, privateChats, groupChats, savedContacts]);

  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated || !allPeerUidsKey) {
      return;
    }
    let cancelled = false;
    const uids = allPeerUidsKey.split(',').filter(Boolean);
    void fetchPeersVerifiedMap(uids)
      .then((next) => {
        if (!cancelled) {
          setPeerVerifiedMap(next);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authUser, authStatus, adminAuthenticated, allPeerUidsKey]);

  const trackedChatMeta = useMemo(() => {
    const list: Array<{ id: string; isGroup: boolean; nameMap: Record<string, string> }> = [];
    privateChats.forEach((c) => {
      list.push({ id: c.id, isGroup: false, nameMap: c.participantNames });
    });
    groupChats.forEach((g) => {
      const names: Record<string, string> = {};
      Object.entries(g.memberProfiles).forEach(([uid, prof]) => {
        names[uid] = prof.fullName;
      });
      list.push({ id: g.id, isGroup: true, nameMap: names });
    });
    return list;
  }, [privateChats, groupChats]);

  const activeChatMeta = useMemo(() => {
    if (!activeChatId || activeChatId === META_AI_CONTACT_ID) return null;
    const found = trackedChatMeta.find((m) => m.id === activeChatId);
    if (found) return found;
    if (activeChatId.startsWith('chat_')) {
      return { id: activeChatId, isGroup: false, nameMap: {} };
    }
    return null;
  }, [activeChatId, trackedChatMeta]);

  const activeChatMetaId = activeChatMeta?.id || '';
  const activeChatMetaIsGroup = Boolean(activeChatMeta?.isGroup);
  const activeChatMetaNameMapRef = useRef<Record<string, string>>({});
  useEffect(() => {
    activeChatMetaNameMapRef.current = activeChatMeta?.nameMap || {};
  }, [activeChatMeta]);

  // Typing Listener ONLY for the active conversation (eliminates listener tear-down when chat list updates)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated || !activeChatMetaId) return;
    const uid = authUser.uid;
    const unsub = subscribeTypingState(
      activeChatMetaId,
      uid,
      (otherUid) => activeChatMetaNameMapRef.current[otherUid] || 'Someone',
      (names) => {
        setTypingMap((prev) => ({ ...prev, [activeChatMetaId]: names }));
      }
    );
    return () => unsub();
  }, [authUser, authStatus, adminAuthenticated, activeChatMetaId]);

  // Message Listener ONLY for the active open conversation (list previews come from chat summaries)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated || !activeChatMetaId) return;
    const uid = authUser.uid;

    const unsub = subscribeLatestMessages({
      chatId: activeChatMetaId,
      isGroup: activeChatMetaIsGroup,
      currentUid: uid,
      clearedAtMs: 0,
      pageSize: 45,
      onData: (result) => {
        setMessagesMap((prev) => ({ ...prev, [activeChatMetaId]: result.messages }));
        setHasMoreMap((prev) => ({ ...prev, [activeChatMetaId]: result.hasMore }));
        oldestDocMapRef.current[activeChatMetaId] = result.oldestDoc;
      },
    });

    return () => unsub();
  }, [authUser, authStatus, adminAuthenticated, activeChatMetaId, activeChatMetaIsGroup]);

  // Retire in-flight optimistic messages only once Firestore snapshot delivers them (prevents flash-hide on send)
  useEffect(() => {
    if (inFlightOptimisticMsgs.length === 0) return;
    const now = Date.now();
    const nextRemaining = inFlightOptimisticMsgs.filter((p) => {
      if (now - p.createdAtMs > 30_000) return false;
      const syncedMsgs = messagesMap[p.chatId];
      if (!syncedMsgs || syncedMsgs.length === 0) return true;
      const existsInSnapshot = syncedMsgs.some(
        (m) =>
          m.id === p.localId ||
          m.id === `msg_${p.localId}` ||
          (p.clientMsgId &&
            (m.id === p.clientMsgId ||
              m.id === `msg_${p.clientMsgId}` ||
              m.clientMsgId === p.clientMsgId))
      );
      return !existsInSnapshot;
    });
    if (nextRemaining.length !== inFlightOptimisticMsgs.length) {
      setInFlightOptimisticMsgs(nextRemaining);
    }
  }, [messagesMap, inFlightOptimisticMsgs]);

  // Real-Time TikTok Videos Subscription from Firebase (deferred behind priority flag for regular users)
  useEffect(() => {
    const isAdminMode = adminAuthenticated && surface === 'admin-dashboard';
    const isReadyUser = Boolean(authUser && authStatus === 'authenticated');
    if (!authUser || (!isAdminMode && (!isReadyUser || !backgroundPriorityReady))) return;

    const unsubscribe = subscribeTikTokVideos(isAdminMode, (remoteVideos) => {
      firebaseVideoIdsRef.current = new Set(remoteVideos.map((v) => v.id));
      const prefs = localVideoPrefsRef.current;
      setVideos(
        remoteVideos.map((v) => ({
          ...v,
          isLiked: prefs.liked.has(v.id),
          isSaved: prefs.saved.has(v.id),
          isFollowing: prefs.following.has(v.id),
        }))
      );
    });

    return () => unsubscribe();
  }, [authUser, authStatus, adminAuthenticated, surface, backgroundPriorityReady]);

  // Sync Dark / Light / System theme class & HTML lang attribute
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      const theme = settings.appearance.theme;
      const useDark = theme === 'dark' || (theme === 'system' && Boolean(mq?.matches));
      root.classList.toggle('dark', useDark);
    };
    applyTheme();
    if (settings.appearance.theme === 'system' && mq) {
      mq.addEventListener('change', applyTheme);
      return () => mq.removeEventListener('change', applyTheme);
    }
  }, [settings.appearance.theme]);

  useEffect(() => {
    document.documentElement.lang = getHtmlLangCode(settings.appearance.language);
  }, [settings.appearance.language]);

  // Merge Older Paginated Messages + Latest Real-Time Messages + Pending Offline Queue
  const combinedMessagesMap = useMemo(() => {
    const combined: Record<string, Message[]> = {};
    const allIds = new Set([
      ...Object.keys(messagesMap),
      ...Object.keys(olderMessagesMap),
      ...pendingQueue.map((p) => p.chatId),
      ...inFlightOptimisticMsgs.map((p) => p.chatId),
    ]);
    allIds.forEach((cid) => {
      const older = olderMessagesMap[cid] || [];
      const latest = messagesMap[cid] || [];
      const seen = new Set<string>();
      const merged: Message[] = [];
      [...older, ...latest].forEach((m) => {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          if (m.id.startsWith('msg_')) {
            seen.add(m.id.slice(4));
          }
          if (m.clientMsgId) {
            seen.add(m.clientMsgId);
          }
          merged.push(m);
        }
      });
      const optimisticEntries = [...inFlightOptimisticMsgs, ...pendingQueue];
      optimisticEntries
        .filter((p) => p.chatId === cid)
        .forEach((p) => {
          const alreadySynced =
            seen.has(p.localId) ||
            seen.has(`msg_${p.localId}`) ||
            Boolean(p.clientMsgId && (seen.has(p.clientMsgId) || seen.has(`msg_${p.clientMsgId}`)));
          if (!alreadySynced) {
            seen.add(p.localId);
            const isFailed = p.syncStatus === 'failed' || failedLocalIds.has(p.localId);
            merged.push({
              id: p.localId,
              senderId: authUser?.uid || 'me',
              senderName: profile.name,
              text: p.text,
              timestamp: new Date(p.createdAtMs).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              }),
              createdAtMs: p.createdAtMs,
              isMe: true,
              type: p.type,
              replyTo: p.replyTo || null,
              pending: !isFailed,
              failed: isFailed,
              syncStatus: isFailed ? 'failed' : p.syncStatus || 'pending',
              clientMsgId: p.clientMsgId || p.localId,
            });
          }
        });
      merged.sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
      combined[cid] = merged;
    });
    return combined;
  }, [
    messagesMap,
    olderMessagesMap,
    pendingQueue,
    inFlightOptimisticMsgs,
    failedLocalIds,
    authUser?.uid,
    profile.name,
  ]);

  const blockedUids = useMemo(
    () => new Set(blockedUsers.map((b) => b.blockedUid)),
    [blockedUsers]
  );

  const contactUids = useMemo(
    () => new Set(savedContacts.map((c) => c.contactUid)),
    [savedContacts]
  );

  const mutedStoryUidsSet = useMemo(
    () => new Set(userStoryPrefs.mutedStoryUids || []),
    [userStoryPrefs.mutedStoryUids]
  );

  const storyFriendsList = useMemo<StoryAudiencePerson[]>(() => {
    const map = new Map<string, StoryAudiencePerson>();
    const myUid = authUser?.uid || profile.uid || profile.id;
    savedContacts.forEach((c) => {
      if (!c.contactUid || c.contactUid === myUid) return;
      map.set(c.contactUid, {
        uid: c.contactUid,
        name: c.fullName,
        username: c.username,
        avatar: c.avatarUrl,
        avatarColor: c.avatarColor || '#00A884',
      });
    });
    privateChats.forEach((chat) => {
      const peerUid = chat.participantIds.find((id) => id && id !== myUid);
      if (!peerUid || map.has(peerUid)) return;
      map.set(peerUid, {
        uid: peerUid,
        name: chat.participantNames?.[peerUid] || 'Friend',
        username: chat.participantUsernames?.[peerUid] || `@${peerUid.slice(0, 6)}`,
        avatar: chat.participantAvatars?.[peerUid],
        avatarColor: chat.participantColors?.[peerUid] || '#00A884',
      });
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [savedContacts, privateChats, authUser?.uid, profile.uid, profile.id]);

  const storyFriendUids = useMemo(() => {
    const next = new Set<string>(contactUids);
    storyFriendsList.forEach((f) => next.add(f.uid));
    followingUids.forEach((u) => next.add(u));
    return next;
  }, [contactUids, storyFriendsList, followingUids]);

  const statuses = useMemo(
    () =>
      groupStoriesIntoContacts({
        stories: rawStories,
        currentUser: profile,
        contactUids,
        viewedIds: viewedStoryContactIds,
        blockedUids,
        mutedStoryUids: mutedStoryUidsSet,
        friendUids: storyFriendUids,
      }),
    [
      rawStories,
      profile,
      contactUids,
      viewedStoryContactIds,
      blockedUids,
      mutedStoryUidsSet,
      storyFriendUids,
    ]
  );

  const offlineCacheGate = useMemo(
    () => canUseFeature(featureFlags, 'offline', 'offlineChatCache', { isAdmin: isAdminUser, isVerified: isVerifiedUser }),
    [featureFlags, isAdminUser, isVerifiedUser]
  );

  const conversations = useMemo(() => {
    if (!authUser) return [];
    const live = mergeConversationsFromFirestore({
      myUid: authUser.uid,
      privateChats,
      groupChats,
      userEntries: userChatEntries,
      presenceMap,
      typingMap,
      messagesMap: combinedMessagesMap,
      hasMoreMap,
      blockedUids,
      blockedByPeerUids,
      readReceiptsEnabled: settings.privacy.readReceipts,
      viewerLastSeenSetting: settings.privacy.lastSeen,
      peerPrivacyMap,
      peerVerifiedMap: effectivePeerVerifiedMap,
    });
    if (
      !isOnlineNetwork &&
      privateChats.length === 0 &&
      groupChats.length === 0 &&
      offlineCacheGate.allowed &&
      cachedConversations.length > 0
    ) {
      return cachedConversations.map((c) => {
        const queued = combinedMessagesMap[c.id];
        if (!queued || queued.length === 0) return c;
        return { ...c, messages: queued };
      });
    }
    return live;
  }, [
    authUser,
    privateChats,
    groupChats,
    userChatEntries,
    presenceMap,
    typingMap,
    combinedMessagesMap,
    hasMoreMap,
    blockedUids,
    blockedByPeerUids,
    settings.privacy.readReceipts,
    settings.privacy.lastSeen,
    peerPrivacyMap,
    effectivePeerVerifiedMap,
    isOnlineNetwork,
    offlineCacheGate.allowed,
    cachedConversations,
    nowTickMs,
  ]);

  // Friend shared moods feed for Online Friends strip
  const peerUidsSignature = useMemo(
    () =>
      conversations
        .filter((c) => !c.isGroup && c.peerUid && !c.isBlocked && !c.blockedByPeer)
        .map((c) => c.peerUid as string)
        .slice(0, 12)
        .sort()
        .join(','),
    [conversations]
  );

  useEffect(() => {
    if (!authUser?.uid || authStatus !== 'authenticated' || !peerUidsSignature) {
      setFriendMoods([]);
      return;
    }
    const friendActivityGate = canUseFeature(featureFlags, 'friendship', 'friendsActivity', {
      isAdmin: isAdminUser,
      isVerified: isVerifiedUser,
    });
    if (!friendActivityGate.allowed) {
      setFriendMoods([]);
      return;
    }
    let cancelled = false;
    void fetchFriendLatestSharedMoods(peerUidsSignature.split(',').filter(Boolean)).then((moods) => {
      if (!cancelled) setFriendMoods(moods);
    });
    return () => {
      cancelled = true;
    };
  }, [authUser?.uid, authStatus, peerUidsSignature, featureFlags, isAdminUser, isVerifiedUser]);

  const onThisDayMemories = useMemo<OnThisDayMemoryItem[]>(() => {
    const bm = (userExperiencePrefs.memoryBookmarks || []).map((b) => ({
      id: b.id,
      text: b.preview,
      senderName: b.note || 'Memory',
      createdAtMs: b.createdAtMs,
      chatId: b.chatId,
    }));
    return computeOnThisDayFromConversations(conversations, bm);
  }, [conversations, userExperiencePrefs.memoryBookmarks]);

  // Persist offline conversation cache when online (debounced to keep main thread responsive)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || !isOnlineNetwork || !offlineCacheGate.allowed) return;
    if (conversations.length === 0) return;
    const uid = authUser.uid;
    const timer = window.setTimeout(() => {
      cacheConversationsLocally(uid, conversations);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [authUser, authStatus, isOnlineNetwork, offlineCacheGate.allowed, conversations]);

  // Sync server push notification preferences (DND, preview privacy, muted chats)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated) return;
    const mutedChatIds = Object.values(userChatEntries)
      .filter((entry) => entry.muted)
      .map((entry) => entry.chatId);
    void syncPushPreferences({
      notifSettings: settings.notifications,
      readReceipts: settings.privacy.readReceipts,
      mutedChatIds,
    });
  }, [authUser, authStatus, adminAuthenticated, settings.notifications, settings.privacy.readReceipts, userChatEntries]);

  // Keep Service Worker aware of active chat & visibility so push notifications stay suppressed only when viewing that chat
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated) return;
    const effectiveActive =
      surface === 'main' && activeTab === 'chats' && !appLocked ? activeChatId : null;

    const pushActiveState = () => {
      const visible = typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
      void syncSwActiveChatState({
        activeChatId: effectiveActive,
        visible,
        appLocked,
      });
      if (effectiveActive && visible) {
        void broadcastClearChatNotification(effectiveActive);
      }
    };

    pushActiveState();
    document.addEventListener('visibilitychange', pushActiveState);
    return () => {
      document.removeEventListener('visibilitychange', pushActiveState);
    };
  }, [authUser, authStatus, adminAuthenticated, surface, activeTab, activeChatId, appLocked]);

  const realStorageStats: RealStorageStats = useMemo(() => {
    let imageBytes = 0;
    let videoBytes = 0;
    let audioBytes = 0;
    let docBytes = 0;
    let textBytes = 0;
    let messageCount = 0;
    conversations.forEach((conv) => {
      conv.messages.forEach((m) => {
        messageCount += 1;
        const size = Number(m.fileSize) || 0;
        if (m.type === 'image') imageBytes += size || 120000;
        else if (m.type === 'video') videoBytes += size || 480000;
        else if (m.type === 'audio' || m.type === 'voice') audioBytes += size || 32000;
        else if (m.type === 'document') docBytes += size || 64000;
        else textBytes += Math.max(24, (m.text?.length || 0) * 2);
      });
    });
    return {
      totalBytes: imageBytes + videoBytes + audioBytes + docBytes + textBytes,
      imageBytes,
      videoBytes,
      audioBytes,
      docBytes,
      textBytes,
      messageCount,
    };
  }, [conversations]);

  // Delivery, Read Receipts & Incoming Push Notifications
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated) return;
    const uid = authUser.uid;

    // 1. Mark other private chats as delivered once per latest message timestamp
    privateChats.forEach((c) => {
      if (
        c.lastMessageSenderId !== uid &&
        c.lastMessageStatus === 'sent' &&
        c.id !== activeChatId &&
        deliveredWatermarkRef.current[c.id] !== c.lastMessageAtMs
      ) {
        deliveredWatermarkRef.current[c.id] = c.lastMessageAtMs;
        void markPrivateChatDeliveredFromSummary(c.id, uid, c.participantIds);
      }
    });

    // 2. Notify on genuinely new incoming messages (respecting DND, sound, vibration, preview privacy & heads-up grouping)
    if (chatsHydratedRef.current) {
      const inDnd = isWithinDndWindow(settings.notifications);
      const showPreview = settings.notifications.showMessagePreview !== false;

      const emitBannerAndAlerts = (params: {
        chatId: string;
        senderUid: string;
        senderName: string;
        chatName: string;
        isGroup: boolean;
        body: string;
        isMuted?: boolean;
        atMs?: number;
        lastMessageId?: string;
      }) => {
        if (settings.notifications.allNotificationsEnabled === false) return;
        if (!params.isGroup && settings.notifications.messageNotifications === false) return;
        if (params.isMuted || inDnd) return;
        if (wellbeing.shouldMuteNotificationForSender(params.senderUid)) return;

        const matchedConv = conversations.find((cv) => cv.id === params.chatId);
        const loadedMsgs = combinedMessagesMap[params.chatId] || [];
        const latestIncomingMsg = [...loadedMsgs]
          .reverse()
          .find((m) => m.senderId === params.senderUid && !m.deletedForAll);
        const isFreshLoadedMatch =
          latestIncomingMsg &&
          typeof latestIncomingMsg.createdAtMs === 'number' &&
          Math.abs(latestIncomingMsg.createdAtMs - (params.atMs || 0)) < 10_000;
        const hasRealMessageId = Boolean(params.lastMessageId || isFreshLoadedMatch);
        const resolvedMessageId = params.lastMessageId
          ? params.lastMessageId
          : isFreshLoadedMatch
            ? latestIncomingMsg.id
            : `${params.chatId}_${params.senderUid}_${(params.body || '').trim().slice(0, 40).replace(/[^a-zA-Z0-9]/g, '')}`;

        // Single atomic WhatsApp-style gatekeeper: ONE message = ONE alert (sound + vibration + banner + popup)
        const claimed = claimIncomingMessageNotificationSlot({
          chatId: params.chatId,
          messageId: resolvedMessageId,
          senderUid: params.senderUid,
          senderName: params.senderName,
          body: params.body,
          isGroup: params.isGroup,
          atMs: params.atMs,
          hasRealMessageId,
        });
        if (!claimed) return;

        if (document.visibilityState === 'visible') {
          if (settings.notifications.conversationTones) {
            const perChatSoundId = userExperiencePrefs.chatUniverses?.[params.chatId]?.soundId;
            if (perChatSoundId === 'silent') {
              // muted for this specific chat universe
            } else if (perChatSoundId) {
              const soundCat = params.isGroup ? 'group' : 'incoming';
              const played = playExperienceSound(
                soundCat,
                {
                  ...userExperiencePrefs,
                  selectedSounds: {
                    ...userExperiencePrefs.selectedSounds,
                    [soundCat]: perChatSoundId,
                  },
                },
                experienceCenterConfig,
                experienceSounds
              );
              if (!played) {
                playNotificationTone(settings.notifications.messageTone);
              }
            } else {
              playNotificationTone(settings.notifications.messageTone);
            }
          }
          triggerDeviceVibration(settings.notifications.vibrate);
        }

        triggerIncomingMessageNotification({
          senderName: params.senderName,
          chatName: params.chatName,
          body: params.body,
          chatId: params.chatId,
          messageId: resolvedMessageId,
          isGroup: params.isGroup,
          senderUid: params.senderUid,
          senderAvatarUrl: matchedConv?.avatar,
          isMuted: params.isMuted,
          highPriorityEnabled: settings.notifications.highPriorityNotifications,
          showPreview,
          skipSlotClaim: true,
        });

        if (!document.hidden && !appLocked && params.chatId !== activeChatId && settings.notifications.highPriorityNotifications) {
          const timeLabel = params.atMs
            ? new Date(params.atMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'Just now';
          const senderVerified = !params.isGroup && Boolean(peerVerifiedMapRef.current[params.senderUid]);
          const senderOfficial = !params.isGroup && isOfficialAdminAccount(params.senderUid, adminVisibilityConfig, authUser?.uid, authUser?.email);
          setHeadsUpItem((prev) => {
            if (prev && prev.chatId === params.chatId) {
              return {
                ...prev,
                id: `hu_${Date.now()}`,
                senderName: params.senderName,
                verified: senderVerified,
                isOfficialAdmin: senderOfficial,
                previews: [...prev.previews, params.body].slice(-4),
                unreadCount: prev.unreadCount + 1,
                timestampLabel: timeLabel,
                arrivedAtMs: Date.now(),
              };
            }
            return {
              id: `hu_${Date.now()}`,
              chatId: params.chatId,
              senderUid: params.senderUid,
              senderName: params.senderName,
              verified: senderVerified,
              isOfficialAdmin: senderOfficial,
              chatName: params.chatName,
              isGroup: params.isGroup,
              avatar: matchedConv?.avatar,
              avatarColor: matchedConv?.avatarColor || '#00A884',
              previews: [params.body],
              unreadCount: 1,
              timestampLabel: timeLabel,
              arrivedAtMs: Date.now(),
            };
          });
        }
      };

      privateChats.forEach((c) => {
        const prevMs = lastNotifiedAtRef.current[c.id] || 0;
        const prevMsgId = lastNotifiedMsgIdRef.current[c.id] || '';
        const isSameMessageId = Boolean(c.lastMessageId && prevMsgId && c.lastMessageId === prevMsgId);
        const isTimestampBumpOnly =
          !c.lastMessageId && prevMs > 0 && c.lastMessageAtMs <= prevMs + 2500;
        const isNewer = c.lastMessageId
          ? !isSameMessageId && c.lastMessageAtMs >= prevMs - 5000
          : c.lastMessageAtMs > prevMs && !isTimestampBumpOnly;

        if (isNewer && !isSameMessageId) {
          lastNotifiedAtRef.current[c.id] = Math.max(prevMs, c.lastMessageAtMs || 0);
          if (c.lastMessageId) lastNotifiedMsgIdRef.current[c.id] = c.lastMessageId;
          const entry = userChatEntries[c.id];
          const senderUid = c.lastMessageSenderId;
          if (senderUid && senderUid !== uid && !blockedUids.has(senderUid)) {
            recordNetworkUsage(uid, {
              receivedMessages: 1,
              receivedBytes: Math.max(48, (c.lastMessageText || '').length * 2),
            });
            if (entry?.archived && !settings.chats.keepChatsArchived) {
              void upsertUserChatPreferences(uid, c.id, false, { archived: false }, entry);
            }
            if (document.hidden || appLocked || c.id !== activeChatId) {
              const senderName = c.participantNames[senderUid] || 'Friend';
              emitBannerAndAlerts({
                chatId: c.id,
                senderUid,
                senderName,
                chatName: senderName,
                isGroup: false,
                body: c.lastMessageText,
                isMuted: entry?.muted,
                atMs: c.lastMessageAtMs,
                lastMessageId: c.lastMessageId,
              });
            }
          }
        }
      });

      groupChats.forEach((g) => {
        const prevMs = lastNotifiedAtRef.current[g.id] || 0;
        const prevMsgId = lastNotifiedMsgIdRef.current[g.id] || '';
        const isSameMessageId = Boolean(g.lastMessageId && prevMsgId && g.lastMessageId === prevMsgId);
        const isTimestampBumpOnly =
          !g.lastMessageId && prevMs > 0 && g.lastMessageAtMs <= prevMs + 2500;
        const isNewer = g.lastMessageId
          ? !isSameMessageId && g.lastMessageAtMs >= prevMs - 5000
          : g.lastMessageAtMs > prevMs && !isTimestampBumpOnly;

        if (isNewer && !isSameMessageId) {
          lastNotifiedAtRef.current[g.id] = Math.max(prevMs, g.lastMessageAtMs || 0);
          if (g.lastMessageId) lastNotifiedMsgIdRef.current[g.id] = g.lastMessageId;
          const entry = userChatEntries[g.id];
          if (g.lastMessageSenderId && g.lastMessageSenderId !== uid) {
            recordNetworkUsage(uid, {
              receivedMessages: 1,
              receivedBytes: Math.max(48, (g.lastMessageText || '').length * 2),
            });
            if (entry?.archived && !settings.chats.keepChatsArchived) {
              void upsertUserChatPreferences(uid, g.id, true, { archived: false }, entry);
            }
            if (
              settings.notifications.groupNotifications &&
              (document.hidden || appLocked || g.id !== activeChatId)
            ) {
              emitBannerAndAlerts({
                chatId: g.id,
                senderUid: g.lastMessageSenderId,
                senderName: g.lastMessageSenderName || 'Member',
                chatName: g.name,
                isGroup: true,
                body: g.lastMessageText,
                isMuted: entry?.muted,
                atMs: g.lastMessageAtMs,
                lastMessageId: g.lastMessageId,
              });
            }
          }
        }
      });
    }
  }, [
    authUser,
    authStatus,
    adminAuthenticated,
    appLocked,
    privateChats,
    groupChats,
    conversations,
    activeChatId,
    userChatEntries,
    blockedUids,
    settings.notifications,
    settings.chats.keepChatsArchived,
  ]);

  // Derived Badge Counts
  const unreadChatsCount = useMemo(
    () => conversations.filter((c) => !c.isArchived && c.unreadCount > 0).length,
    [conversations]
  );
  const totalUnreadMessagesCount = useMemo(
    () =>
      conversations.reduce(
        (acc, c) => acc + (!c.isArchived && c.unreadCount > 0 ? c.unreadCount : 0),
        0
      ),
    [conversations]
  );
  useEffect(() => {
    const activeBadgeCount =
      authUser && authStatus === 'authenticated' && !adminAuthenticated
        ? totalUnreadMessagesCount
        : 0;
    void syncAppUnreadBadge(activeBadgeCount);
  }, [authUser, authStatus, adminAuthenticated, totalUnreadMessagesCount]);
  const unviewedUpdatesCount = useMemo(
    () => statuses.filter((s) => !s.isMe && !s.viewed && !s.muted).length,
    [statuses]
  );
  const missedCallsCount = useMemo(
    () => calls.filter((c) => c.direction === 'missed').length,
    [calls]
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeChatId) || null,
    [conversations, activeChatId]
  );

  const groupInfoConversation = useMemo(
    () => conversations.find((c) => c.id === groupInfoModalChatId) || null,
    [conversations, groupInfoModalChatId]
  );

  // Sync Read Receipts when activeConversation is visible (deduped via watermark refs)
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || !activeConversation) return;
    if (activeConversation.id === META_AI_CONTACT_ID) return;
    if (surface !== 'main' || activeTab !== 'chats') return;

    const uid = authUser.uid;
    const isVisible = typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
    const allowBlueRead = isVisible && settings.privacy.readReceipts;

    if (!activeConversation.isGroup && activeConversation.participantIds) {
      const needsReceiptUpdate = activeConversation.messages.some(
        (m) => !m.isMe && (allowBlueRead ? m.status !== 'read' : m.status === 'sent')
      );
      if (needsReceiptUpdate) {
        void markPrivateMessagesStatus({
          chatId: activeConversation.id,
          currentUid: uid,
          participantIds: activeConversation.participantIds,
          messages: activeConversation.messages,
          targetStatus: allowBlueRead ? 'read' : 'delivered',
          readReceiptsEnabled: settings.privacy.readReceipts,
        });
      }
    }

    if (isVisible) {
      const entry = userChatEntries[activeConversation.id];
      const lastMsgMs = activeConversation.lastMessageAtMs || 0;
      const syncWatermark = lastMsgMs || activeConversation.unreadCount;
      if (
        (activeConversation.unreadCount > 0 ||
          entry?.manualUnread ||
          (lastMsgMs > 0 && lastMsgMs > (entry?.lastReadAtMs || 0))) &&
        lastReadSyncedAtRef.current[activeConversation.id] !== syncWatermark
      ) {
        lastReadSyncedAtRef.current[activeConversation.id] = syncWatermark;
        void upsertUserChatPreferences(
          uid,
          activeConversation.id,
          activeConversation.isGroup,
          { unreadCount: 0, manualUnread: false, lastReadAtMs: Math.max(Date.now(), lastMsgMs) },
          entry
        );
      }
    }
  }, [
    authUser,
    authStatus,
    activeConversation,
    surface,
    activeTab,
    settings.privacy.readReceipts,
    userChatEntries,
  ]);

  const totalGroupsCount = useMemo(() => {
    const chatGroups = conversations.filter((c) => c.isGroup).length;
    const commGroups = communities.reduce((acc, c) => acc + c.groups.length, 0);
    return chatGroups + commGroups;
  }, [conversations, communities]);

  // Handlers
  const handleLogout = async () => {
    triggerGoodbyeVoice({
      displayName: profile.name,
      experienceConfig: experienceCenterConfig,
      userPrefs: userExperiencePrefs,
      bgAudioEl: bgAudioRef.current,
    });
    clearPendingPasskeyGate();
    try {
      try {
        sessionStorage.removeItem('cwf_admin_surface');
      } catch {
        // ignore
      }
      if (authUser && !adminAuthenticated) {
        await Promise.allSettled([
          updatePresence(authUser.uid, false),
          setRealtimePresence(authUser.uid, false),
          disablePushNotificationsForUser(authUser.uid, { keepPermissionNote: true }),
          clearSwAuthContext(),
        ]);
      }
      await signOut(auth);
    } finally {
      setPrivateChats([]);
      setGroupChats([]);
      setUserChatEntries({});
      setPresenceMap({});
      setTypingMap({});
      setMessagesMap({});
      setOlderMessagesMap({});
      setHasMoreMap({});
      oldestDocMapRef.current = {};
      setBlockedUsers([]);
      setBlockedByPeerUids(new Set());
      setSavedContacts([]);
      setRawStories([]);
      setCalls([]);
      setCommunities([]);
      setPeerPrivacyMap({});
      setPeerVerifiedMap({});
      setManualVerifiedUser(false);
      setBillingStatus(null);
      setBillingError('');
      setPublicPlanBadges({});
      setUserPasskeys([]);
      setDeviceVerificationState(null);
      setAppLocked(false);
      setAppLockPinInput('');
      setAppLockPasswordInput('');
      setAppLockPhoneInput('');
      setShowAppLockPassword(false);
      setAppLockError(null);
      clearAllFirestoreCaches();
      deliveredWatermarkRef.current = {};
      lastReadSyncedAtRef.current = {};
      nav.navigate(HOME_ROUTE, { replace: true });
      setAdminAuthenticated(false);
      setIsAdminUser(false);
      setSupportConversation(null);
      setSupportMessages([]);
      setMySupportRequests([]);
      setSuperAdminPresence(null);
      setMyAdminVisibility({
        adminProfileVisible: false,
        adminChatVisible: false,
        isSuperAdmin: false,
      });
      hydrationEpochRef.current += 1;
      inFlightHydrationRef.current = null;
      setRecoveredProfileDraft(null);
      setAuthStatus('unauthenticated');
    }
  };

  const wellbeing = useDigitalWellbeing({
    uid: authUser?.uid || null,
    displayName: profile?.name,
    email: authUser?.email || undefined,
    isAuthenticated: authStatus === 'authenticated' && Boolean(authUser),
    isAdminSurface: surface === 'admin-dashboard' || surface === 'admin-login',
    isAdminUser,
    onAutoLogout: handleLogout,
  });

  const handleSelectChat = useCallback((id: string) => {
    const vaultLockedIds = userExperiencePrefs.vaultConfig?.lockedChatIds || [];
    const vaultFeatureAllowed = canUseFeature(featureFlags, 'nextgen', 'privateChatVault', {
      isAdmin: isAdminUser,
      isVerified: isVerifiedUser,
    }).allowed;
    if (
      vaultFeatureAllowed &&
      vaultLockedIds.includes(id) &&
      !unlockedVaultChatIds.has(id)
    ) {
      const targetConv = conversations.find((c) => c.id === id);
      setVaultModalState({
        open: true,
        mode: userExperiencePrefs.vaultConfig?.pinHash ? 'unlock' : 'setup',
        targetChatId: id,
        chatName: targetConv?.name || 'Protected Chat',
      });
      return;
    }
    nav.navigate({ surface: 'main', tab: 'chats', chatId: id });
    if (id === META_AI_CONTACT_ID) return;
    if (id === SUPPORT_AI_CONTACT_ID) {
      if (authUser) {
        void markSupportThreadReadByUser(authUser.uid);
      }
      return;
    }
    if (authUser) {
      const target = conversations.find((c) => c.id === id);
      if (target) {
        const entry = userChatEntries[id];
        void upsertUserChatPreferences(
          authUser.uid,
          id,
          target.isGroup,
          { unreadCount: 0, manualUnread: false, lastReadAtMs: Math.max(Date.now(), target.lastMessageAtMs || 0) },
          entry
        );
      }
    }
  }, [
    authUser,
    conversations,
    userChatEntries,
    userExperiencePrefs.vaultConfig,
    unlockedVaultChatIds,
    featureFlags,
    isAdminUser,
    isVerifiedUser,
  ]);

  const handleUpdatePresenceStatus = useCallback(
    async (mode: PresenceStatusMode) => {
      setPresenceStatus(mode);
      try {
        localStorage.setItem('cwf_presence_status_mode', mode);
      } catch {
        // ignore storage errors
      }
      if (!authUser) return;
      await Promise.allSettled([
        updatePresence(authUser.uid, mode !== 'invisible'),
        setRealtimePresence(authUser.uid, true, mode),
      ]);
    },
    [authUser]
  );

  const handleSaveUserExperiencePatch = useCallback(
    async (patch: Partial<UserExperiencePrefs>) => {
      if (!authUser) return;
      const updatedPrefs: UserExperiencePrefs = {
        ...userExperiencePrefs,
        ...patch,
        uid: authUser.uid,
        updatedAtMs: Date.now(),
      };
      setUserExperiencePrefs(updatedPrefs);
      await saveUserExperiencePrefs(authUser.uid, updatedPrefs);
    },
    [authUser, userExperiencePrefs]
  );

  const handleToggleVaultLockForChat = useCallback(
    async (chatId: string) => {
      if (!authUser) return;
      const curVault = userExperiencePrefs.vaultConfig || DEFAULT_PRIVATE_VAULT_CONFIG;
      const alreadyLocked = curVault.lockedChatIds.includes(chatId);
      if (!alreadyLocked && !curVault.pinHash) {
        const conv = conversations.find((c) => c.id === chatId);
        setVaultModalState({
          open: true,
          mode: 'setup',
          targetChatId: chatId,
          lockAfterSetup: true,
          chatName: conv?.name || 'Private Chat',
        });
        return;
      }
      const nextIds = alreadyLocked
        ? curVault.lockedChatIds.filter((id) => id !== chatId)
        : Array.from(new Set([...curVault.lockedChatIds, chatId]));
      await handleSaveUserExperiencePatch({
        vaultConfig: {
          ...curVault,
          lockedChatIds: nextIds,
          updatedAtMs: Date.now(),
        },
      });
      if (!alreadyLocked) {
        setUnlockedVaultChatIds((prev) => {
          const next = new Set(prev);
          next.add(chatId);
          return next;
        });
      }
    },
    [authUser, userExperiencePrefs.vaultConfig, conversations, handleSaveUserExperiencePatch]
  );

  // Navigate to notification deep-link chat once authenticated and hydrated
  useEffect(() => {
    if (
      !authUser ||
      authStatus !== 'authenticated' ||
      adminAuthenticated ||
      appLocked ||
      deviceVerificationState?.required
    ) {
      return;
    }
    const pending = pendingDeepLinkRef.current;
    if (!pending) return;
    if (
      conversations.some((c) => c.id === pending.chatId) ||
      (chatsHydratedRef.current && privateChats.length + groupChats.length > 0)
    ) {
      pendingDeepLinkRef.current = null;
      handleSelectChat(pending.chatId);
      if (pending.quickReply) {
        setFocusComposerSignal((s) => s + 1);
      }
    }
  }, [
    authUser,
    authStatus,
    adminAuthenticated,
    appLocked,
    deviceVerificationState?.required,
    conversations,
    privateChats.length,
    groupChats.length,
    handleSelectChat,
  ]);

  const handleToggleFavoriteChat = (id: string) => {
    if (!authUser) return;
    const target = conversations.find((c) => c.id === id);
    if (!target) return;
    void upsertUserChatPreferences(
      authUser.uid,
      id,
      target.isGroup,
      { favorite: !target.isFavorite },
      userChatEntries[id]
    );
  };

  const handleTogglePinChat = (id: string) => {
    if (!authUser) return;
    const target = conversations.find((c) => c.id === id);
    if (!target) return;
    void upsertUserChatPreferences(
      authUser.uid,
      id,
      target.isGroup,
      { pinned: !target.isPinned },
      userChatEntries[id]
    );
  };

  const handleToggleArchiveChat = (id: string) => {
    if (!authUser) return;
    const target = conversations.find((c) => c.id === id);
    if (!target) return;
    void upsertUserChatPreferences(
      authUser.uid,
      id,
      target.isGroup,
      { archived: !target.isArchived },
      userChatEntries[id]
    );
  };

  const handleToggleMuteChat = (id: string) => {
    if (!authUser) return;
    const target = conversations.find((c) => c.id === id);
    if (!target) return;
    void upsertUserChatPreferences(
      authUser.uid,
      id,
      target.isGroup,
      { muted: !target.isMuted },
      userChatEntries[id]
    );
  };

  const handleToggleMarkUnreadChat = (id: string) => {
    if (!authUser) return;
    const target = conversations.find((c) => c.id === id);
    if (!target) return;
    const markUnread = target.unreadCount === 0;
    void upsertUserChatPreferences(
      authUser.uid,
      id,
      target.isGroup,
      {
        manualUnread: markUnread,
        unreadCount: markUnread ? 1 : 0,
        ...(markUnread ? {} : { lastReadAtMs: Math.max(Date.now(), target.lastMessageAtMs || 0) }),
      },
      userChatEntries[id]
    );
  };

  const handleClearChat = async (id: string) => {
    if (!authUser) return;
    const target = conversations.find((c) => c.id === id);
    if (!target) return;
    setOlderMessagesMap((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    const nowMs = getTrustedServerNowMs();
    await upsertUserChatPreferences(
      authUser.uid,
      id,
      target.isGroup,
      { clearedAtMs: nowMs, unreadCount: 0, manualUnread: false, lastReadAtMs: nowMs },
      userChatEntries[id]
    );
  };

  const handleDeleteChat = async (id: string) => {
    if (!authUser) return;
    const target = conversations.find((c) => c.id === id);
    await deleteChatForUser(
      authUser.uid,
      id,
      Boolean(target?.isGroup),
      userChatEntries[id]
    );
    if (activeChatId === id) {
      setActiveChatId(null);
    }
  };

  const handleTogglePinMessage = async (conversationId: string, msg: Message | null) => {
    if (!authUser) return;
    const target = conversations.find((c) => c.id === conversationId);
    if (!target) return;
    const pinnedMessage: PinnedMessageInfo | null = msg
      ? {
          id: msg.id,
          senderId: msg.senderId || (msg.isMe ? authUser.uid : target.peerUid || 'user'),
          senderName: msg.senderName || (msg.isMe ? profile.name : target.name),
          text: msg.text || (msg.type ? `[${msg.type}]` : 'Message'),
          type: msg.type || 'text',
          pinnedByUid: authUser.uid,
          pinnedAtMs: Date.now(),
        }
      : null;
    await togglePinMessageInFirestore({
      chatId: conversationId,
      isGroup: target.isGroup,
      pinnedMessage,
    });
  };

  const conversationsRef = useRef<Conversation[]>(conversations);
  conversationsRef.current = conversations;
  const isFlushingQueueRef = useRef(false);

  const sendPendingItem = useCallback(
    async (item: PendingQueuedMessage) => {
      if (!authUser) throw new Error('Not signed in');
      const target = conversationsRef.current.find((c) => c.id === item.chatId);
      if (target?.isBlocked || target?.blockedByPeer) {
        throw new Error('Unable to send message');
      }
      let resolvedPeerUid = target?.peerUid;
      if (!item.isGroup && !resolvedPeerUid && item.chatId.startsWith('chat_')) {
        const body = item.chatId.slice(5);
        if (body.startsWith(`${authUser.uid}_`)) {
          resolvedPeerUid = body.slice(authUser.uid.length + 1);
        } else if (body.endsWith(`_${authUser.uid}`)) {
          resolvedPeerUid = body.slice(0, body.length - authUser.uid.length - 1);
        }
      }
      if (!item.isGroup && resolvedPeerUid && (blockedUids.has(resolvedPeerUid) || blockedByPeerUids.has(resolvedPeerUid))) {
        throw new Error('Unable to send message');
      }
      const serverNow = getTrustedServerNowMs();
      const entry = userChatEntries[item.chatId];
      if (entry && ((entry.deletedAtMs || 0) > 0 || (entry.clearedAtMs || 0) > serverNow - 5000)) {
        void upsertUserChatPreferences(
          authUser.uid,
          item.chatId,
          item.isGroup,
          {
            deletedAtMs: 0,
            clearedAtMs: Math.min(entry.clearedAtMs || 0, Math.max(0, serverNow - 15_000)),
          },
          entry
        );
      }
      setPendingQueue(updatePendingMessageStatus(authUser.uid, item.localId, 'sending'));
      const stableId = item.clientMsgId || item.localId;
      await sendChatMessage({
        chatId: item.chatId,
        isGroup: item.isGroup,
        senderUid: authUser.uid,
        senderName: profile.name || authUser.displayName || 'User',
        senderAvatarUrl: profile.avatar,
        chatName: target?.name,
        recipientUid: resolvedPeerUid,
        participantIds:
          target?.participantIds ||
          (!item.isGroup && resolvedPeerUid ? [authUser.uid, resolvedPeerUid] : [authUser.uid]),
        text: item.text,
        type: item.type,
        replyTo: item.replyTo || null,
        clientMsgId: stableId,
      });
      await recordPendingSyncSuccess({
        uid: authUser.uid,
        chatId: item.chatId,
        clientMsgId: stableId,
        createdAtMs: item.createdAtMs,
      });
    },
    [authUser, blockedUids, blockedByPeerUids, profile.name, profile.avatar, userChatEntries]
  );

  // Automatic FIFO Synchronization of Queued Offline Messages when Reconnected
  const hasAutoRetryablePending = useMemo(
    () =>
      pendingQueue.some(
        (item) =>
          item.syncStatus !== 'failed' ||
          (item.retryCount < MAX_AUTO_QUEUE_RETRIES && !isPermanentQueueError(item.lastError))
      ),
    [pendingQueue]
  );

  useEffect(() => {
    if (
      !authUser ||
      authStatus !== 'authenticated' ||
      !isOnlineNetwork ||
      pendingQueue.length === 0 ||
      !hasAutoRetryablePending ||
      isFlushingQueueRef.current
    ) {
      return;
    }
    const autoSyncGate = canUseFeature(featureFlags, 'offline', 'automaticSync', {
      isAdmin: isAdminUser,
      isVerified: isVerifiedUser,
    });
    if (!autoSyncGate.allowed) return;

    let cancelled = false;
    isFlushingQueueRef.current = true;
    setConnectivitySyncing(true);
    void flushPendingQueue(authUser.uid, sendPendingItem)
      .then(({ sentCount, remaining }) => {
        if (cancelled) return;
        setPendingQueue(remaining);
        setFailedLocalIds(new Set(remaining.map((r) => r.localId)));
        if (sentCount > 0) {
          setLastSyncAtMs(getTrustedServerNowMs());
        }
      })
      .finally(() => {
        isFlushingQueueRef.current = false;
        if (!cancelled) {
          setConnectivitySyncing(false);
        }
      });
    return () => {
      cancelled = true;
      isFlushingQueueRef.current = false;
      setConnectivitySyncing(false);
    };
  }, [
    authUser,
    authStatus,
    isOnlineNetwork,
    pendingQueue.length,
    hasAutoRetryablePending,
    featureFlags,
    isAdminUser,
    isVerifiedUser,
    sendPendingItem,
  ]);

  const handleRetryPendingMessage = async (_conversationId: string, msg: Message) => {
    if (!authUser) return;
    const item = pendingQueue.find((p) => p.localId === msg.id);
    if (!item) return;
    setFailedLocalIds((prev) => {
      const next = new Set(prev);
      next.delete(item.localId);
      return next;
    });
    try {
      await sendPendingItem(item);
      setPendingQueue(removePendingMessage(authUser.uid, item.localId));
      setLastSyncAtMs(getTrustedServerNowMs());
    } catch {
      setPendingQueue(updatePendingMessageStatus(authUser.uid, item.localId, 'failed'));
      setFailedLocalIds((prev) => new Set(prev).add(item.localId));
    }
  };

  const resolveChatSendTarget = useCallback(
    (conversationId: string) => {
      const existing = conversations.find((c) => c.id === conversationId);
      if (existing) return existing;
      if (!authUser) return null;

      const priv = privateChats.find((c) => c.id === conversationId);
      if (priv) {
        const peerUid = priv.participantIds.find((p) => p !== authUser.uid) || authUser.uid;
        return {
          id: priv.id,
          name: priv.participantNames?.[peerUid] || 'Chat',
          isGroup: false,
          peerUid,
          participantIds: priv.participantIds,
        };
      }

      const grp = groupChats.find((g) => g.id === conversationId);
      if (grp) {
        return {
          id: grp.id,
          name: grp.name,
          isGroup: true,
          peerUid: undefined,
          participantIds: grp.memberIds,
        };
      }

      if (conversationId.startsWith('chat_')) {
        const rest = conversationId.slice(5);
        let peerUid = '';
        if (rest.startsWith(`${authUser.uid}_`)) {
          peerUid = rest.slice(authUser.uid.length + 1);
        } else if (rest.endsWith(`_${authUser.uid}`)) {
          peerUid = rest.slice(0, -(authUser.uid.length + 1));
        } else {
          const parts = rest.split('_').filter(Boolean);
          peerUid = parts.find((p) => p !== authUser.uid) || parts[0] || authUser.uid;
        }
        return {
          id: conversationId,
          name: 'Chat',
          isGroup: false,
          peerUid: peerUid || authUser.uid,
          participantIds: Array.from(new Set([authUser.uid, peerUid || authUser.uid])),
        };
      }

      return null;
    },
    [conversations, privateChats, groupChats, authUser]
  );

  const handleSendMessage = async (
    conversationId: string,
    text: string,
    options?: { type?: MessageType; replyTo?: ReplyReference | null }
  ) => {
    if (!authUser) return;
    const target = resolveChatSendTarget(conversationId);
    if (!target) {
      throw new Error('Conversation not ready yet. Please try again.');
    }

    const queueGate = canUseFeature(featureFlags, 'offline', 'pendingMessageQueue', {
      isAdmin: isAdminUser,
      isVerified: isVerifiedUser,
    });
    const clientMsgId = `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const buildQueuedItem = (syncStatus: 'pending' | 'sending'): PendingQueuedMessage => ({
      localId: clientMsgId,
      clientMsgId,
      chatId: conversationId,
      isGroup: target.isGroup,
      text,
      type: options?.type || 'text',
      replyTo: options?.replyTo || null,
      createdAtMs: Date.now(),
      retryCount: 0,
      syncStatus,
    });

    if (!isOnlineNetwork) {
      if (!queueGate.allowed) {
        throw new Error(queueGate.reason || 'Offline message queuing is disabled by administrator.');
      }
      setPendingQueue(enqueuePendingMessage(authUser.uid, buildQueuedItem('pending')));
      return;
    }

    // Clear deleted/future-skewed cleared watermarks so newly sent message stays visible
    const serverNow = getTrustedServerNowMs();
    const existingEntry = userChatEntries[conversationId];
    if (
      existingEntry &&
      ((existingEntry.deletedAtMs || 0) > 0 || (existingEntry.clearedAtMs || 0) > serverNow - 5000)
    ) {
      void upsertUserChatPreferences(
        authUser.uid,
        conversationId,
        target.isGroup,
        {
          deletedAtMs: 0,
          clearedAtMs: Math.min(existingEntry.clearedAtMs || 0, Math.max(0, serverNow - 15_000)),
        },
        existingEntry
      );
    }

    // Show outgoing message instantaneously in the thread while committing to Firestore
    const optimisticItem = buildQueuedItem('sending');
    setInFlightOptimisticMsgs((prev) => [...prev, optimisticItem]);

    try {
      await sendChatMessage({
        chatId: conversationId,
        isGroup: target.isGroup,
        senderUid: authUser.uid,
        senderName: profile.name,
        senderAvatarUrl: profile.avatar,
        chatName: target.name,
        recipientUid: target.peerUid,
        participantIds: target.participantIds || [authUser.uid],
        text,
        type: options?.type || 'text',
        replyTo: options?.replyTo || null,
        clientMsgId,
      });
      setLastSyncAtMs(getTrustedServerNowMs());
      recordRealFeatureUsage('textMessaging');
      recordNetworkUsage(authUser.uid, {
        sentMessages: 1,
        sentBytes: Math.max(48, text.length * 2),
      });

      // Official Admin AI Auto-Reply & Seamless Human Takeover (detached server job)
      if (!target.isGroup && target.peerUid) {
        if (isOfficialAdminUid(target.peerUid) && target.peerUid !== authUser.uid) {
          const existingConv = conversations.find((c) => c.id === conversationId);
          const recentHistory = (existingConv?.messages || [])
            .filter((m) => !m.deletedForAll && m.text)
            .slice(-10)
            .map((m) => ({
              role: (m.isMe ? 'user' : 'assistant') as 'user' | 'assistant',
              text: m.text.slice(0, 800),
            }));
          void submitBackgroundAiJob({
            kind: 'official_admin_reply',
            clientRequestId: `admin_ai_${clientMsgId}`,
            payload: {
              chatId: conversationId,
              adminUid: target.peerUid,
              targetMessageId: clientMsgId,
              message: text,
              history: recentHistory,
            },
          }).catch(() => {});
        } else if (isOfficialAdminUid(authUser.uid) && target.peerUid !== authUser.uid) {
          void setOfficialAdminChatAiPaused({
            chatId: conversationId,
            aiPaused: true,
            humanTakeover: true,
          }).catch(() => {});
        }
      }
    } catch (err) {
      setInFlightOptimisticMsgs((prev) => prev.filter((m) => m.localId !== clientMsgId));
      const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
      const isTransientNetwork =
        !navigator.onLine ||
        connectivityMode === 'offline' ||
        errMsg.includes('network') ||
        errMsg.includes('unavailable') ||
        errMsg.includes('deadline');
      if (isTransientNetwork && queueGate.allowed) {
        setPendingQueue(enqueuePendingMessage(authUser.uid, buildQueuedItem('pending')));
        return;
      }
      throw err;
    }
  };

  const handleSendAttachment = async (
    conversationId: string,
    file: File | Blob,
    type: 'image' | 'video' | 'audio' | 'document' | 'voice',
    caption: string,
    meta?: {
      fileName?: string;
      mimeType?: string;
      duration?: string;
      replyTo?: ReplyReference | null;
    },
    onProgress?: (pct: number) => void
  ) => {
    if (!authUser) return;
    const target = resolveChatSendTarget(conversationId);
    if (!target) {
      throw new Error('Conversation not ready yet. Please try again.');
    }

    const uploaded = await uploadChatMediaFile({
      chatId: conversationId,
      senderId: authUser.uid,
      file,
      fileName: meta?.fileName || `${type}_${Date.now()}`,
      mimeType: meta?.mimeType || file.type || 'application/octet-stream',
      maxUploadSizeMb: Math.max(300, systemConfig.maxUploadSizeMb || 2000),
      dataSaverEnabled: Boolean(
        freeChatConfig.dataSaverAllowed &&
          (settings.storage.dataSaverEnabled || settings.storage.compressImagesAggressive)
      ),
      onProgress,
    });

    const serverNow = getTrustedServerNowMs();
    const existingEntry = userChatEntries[conversationId];
    if (
      existingEntry &&
      ((existingEntry.deletedAtMs || 0) > 0 || (existingEntry.clearedAtMs || 0) > serverNow - 5000)
    ) {
      void upsertUserChatPreferences(
        authUser.uid,
        conversationId,
        target.isGroup,
        {
          deletedAtMs: 0,
          clearedAtMs: Math.min(existingEntry.clearedAtMs || 0, Math.max(0, serverNow - 15_000)),
        },
        existingEntry
      );
    }

    await sendChatMessage({
      chatId: conversationId,
      isGroup: target.isGroup,
      senderUid: authUser.uid,
      senderName: profile.name,
      senderAvatarUrl: profile.avatar,
      chatName: target.name,
      recipientUid: target.peerUid,
      participantIds: target.participantIds || [authUser.uid],
      text: caption || (type === 'image' ? 'Photo' : type === 'video' ? 'Video' : uploaded.fileName),
      type,
      mediaUrl: uploaded.url,
      fileName: uploaded.fileName,
      fileSize: uploaded.fileSize,
      mimeType: uploaded.mimeType,
      duration: meta?.duration,
      replyTo: meta?.replyTo || null,
    });
    recordRealFeatureUsage(type === 'voice' ? 'voiceNotes' : 'mediaSharing');
    recordNetworkUsage(authUser.uid, {
      sentMessages: 1,
      sentBytes: 64 + caption.length * 2,
      mediaUploadedBytes: uploaded.fileSize,
    });
    if (uploaded.savedBytes && uploaded.savedBytes > 0) {
      recordBytesSaved(authUser.uid, uploaded.savedBytes);
    }
  };

  const handleLoadOlderMessages = async (conversationId: string) => {
    if (!authUser || loadingOlder) return;
    const oldestDoc = oldestDocMapRef.current[conversationId];
    const target = conversations.find((c) => c.id === conversationId);
    if (!oldestDoc || !target) return;

    setLoadingOlder(true);
    try {
      const clearedAtMs = userChatEntries[conversationId]?.clearedAtMs || 0;
      const res = await fetchOlderMessagesPage({
        chatId: conversationId,
        isGroup: target.isGroup,
        currentUid: authUser.uid,
        oldestDoc,
        clearedAtMs,
        pageSize: 35,
      });
      oldestDocMapRef.current[conversationId] = res.oldestDoc;
      setHasMoreMap((prev) => ({ ...prev, [conversationId]: res.hasMore }));
      setOlderMessagesMap((prev) => ({
        ...prev,
        [conversationId]: [...res.messages, ...(prev[conversationId] || [])],
      }));
    } catch (err) {
      console.error('Could not load older messages:', err);
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleCreateGroup = async (params: {
    name: string;
    description: string;
    avatarUrl?: string;
    members: PublicUserRecord[];
  }) => {
    if (!authUser) return;
    const groupId = await createGroupChatInFirestore({
      name: params.name,
      description: params.description,
      avatarUrl: params.avatarUrl,
      creator: { ...profile, uid: authUser.uid },
      initialMembers: params.members,
      defaultDisappearingTimer: settings.privacy.disappearingTimer,
    });
    nav.navigate({ surface: 'main', tab: 'chats', chatId: groupId });
  };

  const handleStartChatWithDiscoveredUser = async (user: PublicUserRecord) => {
    if (!authUser) return;
    const isTargetSuperAdmin =
      Boolean(adminVisibilityConfig.superAdminUid) &&
      user.uid === adminVisibilityConfig.superAdminUid &&
      !isPrimarySuperAdminEmail(authUser.email);
    if (isTargetSuperAdmin && !myAdminVisibility.adminChatVisible) {
      nav.navigate({ surface: 'main', tab: 'chats', chatId: SUPPORT_AI_CONTACT_ID });
      void markSupportThreadReadByUser(authUser.uid);
      return;
    }
    const chatId = await ensurePrivateChat(
      { ...profile, uid: authUser.uid },
      user,
      settings.privacy.disappearingTimer
    );
    nav.navigate({ surface: 'main', tab: 'chats', chatId });
  };

  const handleOpenGroupFromCommunity = async (
    _groupId: string,
    groupName: string,
    color: string
  ) => {
    if (!authUser) return;
    const existing = conversations.find((c) => c.isGroup && c.name === groupName);
    if (existing) {
      handleSelectChat(existing.id);
      return;
    }
    const createdId = await createGroupChatInFirestore({
      name: groupName,
      description: 'Community group chat',
      avatarColor: color,
      creator: { ...profile, uid: authUser.uid },
      initialMembers: [],
      defaultDisappearingTimer: settings.privacy.disappearingTimer,
    });
    nav.navigate({ surface: 'main', tab: 'chats', chatId: createdId });
  };

  const handlePublishStory = async (item: PublishStoryInput) => {
    if (!authUser) return;
    await publishStory({
      author: { ...profile, uid: authUser.uid },
      type: item.type,
      text: item.text,
      caption: item.caption,
      bgColor: item.bgColor,
      fontStyle: item.fontStyle,
      textAlign: item.textAlign,
      stickerEmoji: item.stickerEmoji,
      mediaFile: item.mediaFile || null,
      mediaFileName: item.mediaFileName,
      mediaMimeType: item.mediaMimeType,
      displayDurationSec: item.displayDurationSec,
      videoDurationSec: item.videoDurationSec,
      durationHours: item.durationHours,
      privacy: item.privacy,
      allowedViewerIds: item.allowedViewerIds,
      excludedViewerIds: item.excludedViewerIds,
      maxUploadSizeMb: Math.min(300, Math.max(20, systemConfig.maxUploadSizeMb || 300)),
      onProgress: item.onProgress,
    });
    recordRealFeatureUsage('statusPosting');
  };

  const handleDeleteStatusItem = async (itemId: string) => {
    await deleteStory(itemId);
  };

  const handleToggleContact = async (user: PublicUserRecord) => {
    if (!authUser) return;
    if (contactUids.has(user.uid)) {
      await removeContactFromFirestore(authUser.uid, user.uid);
    } else {
      await addContactToFirestore(authUser.uid, user);
    }
  };

  const handleSetLocalNickname = useCallback(
    async (targetUid: string, rawNickname: string) => {
      if (!authUser?.uid) {
        throw new Error('Please sign in to save a local nickname.');
      }
      const saved = await setUserNickname(authUser.uid, targetUid, rawNickname);
      setNicknamesMap((prev) => {
        const next = { ...prev };
        if (saved) {
          next[targetUid] = saved;
        } else {
          delete next[targetUid];
        }
        return next;
      });
    },
    [authUser?.uid]
  );

  const handleClearAllLocalNicknames = useCallback(async (): Promise<number> => {
    if (!authUser?.uid) {
      throw new Error('Please sign in to clear local nicknames.');
    }
    const removedCount = await clearAllLocalNicknames(authUser.uid);
    setNicknamesMap({});
    return removedCount;
  }, [authUser?.uid]);

  const handleUpdateEmojiStatus = (emoji: string) => {
    setProfile((prev) => ({ ...prev, emojiStatus: emoji }));
    if (authUser) {
      try {
        if (emoji) localStorage.setItem(`cwf_emoji_status_${authUser.uid}`, emoji);
        else localStorage.removeItem(`cwf_emoji_status_${authUser.uid}`);
      } catch {
        // ignore storage errors
      }
    }
  };

  const handleExportBackup = async () => {
    const payload = buildRealChatBackupPayload({ profile, conversations });
    const blob = new Blob([payload.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chat-with-friend-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    const nextSettings: AppSettings = {
      ...settings,
      chats: { ...settings.chats, lastBackup: payload.formattedLabel },
    };
    await handleUpdateSettingsFirestore(nextSettings);
    return { formattedLabel: payload.formattedLabel };
  };

  const handleTriggerInstall = async () => {
    await pwa.triggerInstall();
  };

  const handleReplyToStatus = async (
    contactId: string,
    contactName: string,
    replyText: string,
    statusPreview: string,
    storyId?: string
  ) => {
    if (!authUser) return;
    let targetChat = conversations.find((c) => !c.isGroup && c.peerUid === contactId);
    let chatId = targetChat?.id;
    let participantIds = targetChat?.participantIds || [authUser.uid, contactId];

    if (!chatId) {
      const contact = statuses.find((s) => s.id === contactId);
      const cleanHandle = (contact?.name || contactName).toLowerCase().replace(/[^a-z0-9]/g, '') || 'friend';
      chatId = await ensurePrivateChat(
        { ...profile, uid: authUser.uid },
        {
          uid: contactId,
          fullName: contact?.name || contactName,
          username: `@${cleanHandle}`,
          usernameLower: cleanHandle,
          avatarUrl: contact?.avatar,
          avatarColor: contact?.avatarColor || '#00A884',
          about: '',
          online: false,
          lastSeenText: 'offline',
          createdAtText: '',
          profileComplete: true,
        },
        settings.privacy.disappearingTimer
      );
      participantIds = [authUser.uid, contactId];
    }

    await sendChatMessage({
      chatId,
      isGroup: false,
      senderUid: authUser.uid,
      senderName: profile.name,
      senderAvatarUrl: profile.avatar,
      chatName: targetChat?.name || contactName,
      recipientUid: contactId,
      participantIds,
      text: `Status reply ("${statusPreview.slice(0, 50)}"): ${replyText}`,
      type: 'text',
    });

    if (storyId) {
      void incrementStoryReplyCount(storyId);
    }
  };

  const handleShareTikTokToChat = async (video: TikTokVideo, conversationId: string) => {
    if (!authUser) return;
    const target = conversations.find((c) => c.id === conversationId);
    if (!target) return;

    const nextShares = video.shares + 1;
    setVideos((prev) =>
      prev.map((v) => (v.id === video.id ? { ...v, shares: nextShares } : v))
    );

    if (firebaseVideoIdsRef.current.has(video.id)) {
      void updateTikTokVideoEngagementInFirestore(video.id, {
        likes: video.likes,
        shares: nextShares,
        comments: video.comments,
      }).catch((err) => console.warn('Failed to update share count:', err));
    }

    await sendChatMessage({
      chatId: conversationId,
      isGroup: target.isGroup,
      senderUid: authUser.uid,
      senderName: profile.name,
      senderAvatarUrl: profile.avatar,
      chatName: target.name,
      recipientUid: target.peerUid,
      participantIds: target.participantIds || [authUser.uid],
      text: video.caption,
      type: 'tiktok_share',
      sharedVideoTitle: video.caption,
      sharedVideoCreator: video.creatorHandle,
    });
  };

  // Session Revocation (Logout All Devices) + Incoming WebRTC Calls + SW Notification Actions
  useEffect(() => {
    if (!authUser || authStatus !== 'authenticated' || adminAuthenticated) return;
    const uid = authUser.uid;

    const unsubSec = subscribeUserSecurity(uid, (sec) => {
      const localStart = getLocalSessionStartedMs(uid);
      if (sec.minValidSessionMs && localStart && sec.minValidSessionMs > localStart) {
        void handleLogout();
      }
    });

    const unsubPasskeys = subscribeUserPasskeys(uid, setUserPasskeys);

    const unsubIncoming = subscribeIncomingCalls(uid, (incomingList) => {
      if (activeCallRef.current) {
        incomingList.forEach((sig) => {
          void rejectOrBusyIncomingCall(sig, uid, 'busy');
        });
        setIncomingCallSignal(null);
        return;
      }
      setIncomingCallSignal(incomingList[0] || null);
    });

    return () => {
      unsubSec();
      unsubPasskeys();
      unsubIncoming();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser, authStatus, adminAuthenticated]);

  // Incoming Call Ringtone Loop
  useEffect(() => {
    if (!incomingCallSignal) {
      return;
    }
    const ringtone = isWithinDndWindow(settings.notifications)
      ? 'Silent'
      : settings.notifications.callRingtone;
    const stopRing = startRingToneLoop(false, ringtone);
    ringtoneStopRef.current = stopRing;
    return () => {
      stopRing();
      if (ringtoneStopRef.current === stopRing) {
        ringtoneStopRef.current = null;
      }
    };
  }, [incomingCallSignal?.callId, settings.notifications]);

  const handleLoadOlderNotifications = useCallback(async () => {
    if (!authUser || loadingOlderNotifs || combinedInboxNotifications.length === 0) return;
    setLoadingOlderNotifs(true);
    try {
      const oldestMs = combinedInboxNotifications[combinedInboxNotifications.length - 1].createdAtMs;
      const res = await fetchOlderInboxNotifications(authUser.uid, oldestMs, 30);
      if (res.items.length > 0) {
        setOlderInboxNotifications((prev) => {
          const byId = new Map<string, GlobalInboxNotification>();
          for (const x of prev) byId.set(x.id, x);
          for (const x of res.items) byId.set(x.id, x);
          return Array.from(byId.values());
        });
      }
      setHasMoreOlderNotifs(res.hasMore);
    } finally {
      setLoadingOlderNotifs(false);
    }
  }, [authUser, loadingOlderNotifs, combinedInboxNotifications]);

  const handleNotificationDestination = useCallback(
    (destination?: NexusNotificationDestination, item?: UnifiedNotificationItem) => {
      if (adminAuthenticated || appLocked || surface === 'admin-dashboard') return;
      setNotificationsModalOpen(false);
      setHighlightNotifId(null);

      if (authUser && item && !item.read) {
        if (item.source === 'inbox') {
          void setInboxNotificationReadState(authUser.uid, [item.id], true);
        } else {
          void markSmartNotificationsRead(authUser.uid, [item.id], userNotifReads);
        }
      }

      const kind = destination?.kind || 'notifications_center';
      const targetId = destination?.targetId;

      switch (kind) {
        case 'subscription':
        case 'payment_details':
          setBlueBadgePurchaseModal({ open: true, initialPlan: 'blue_badge' });
          break;
        case 'bank_card':
        case 'bank_wallet':
          setNexusBankOpen(true);
          break;
        case 'games_rewards':
          setGamesHubState({ open: true });
          break;
        case 'security_settings':
          nav.navigate({ surface: 'settings', settingsCategory: 'security' });
          break;
        case 'account_settings':
          nav.navigate({ surface: 'settings', settingsCategory: 'account' });
          break;
        case 'discover_requests':
          nav.navigate({
            surface: 'main',
            tab: 'discover',
            discoverTab: 'requests',
            chatId: null,
          });
          break;
        case 'messages':
          if (targetId) {
            handleSelectChat(targetId);
          } else {
            nav.navigate({ surface: 'main', tab: 'chats', chatId: null });
          }
          break;
        case 'app_updates':
          setUpdateHistoryOpen(true);
          break;
        case 'nexus_ai_friend':
          if (authUser) {
            void trackAiFriendNotificationClick(authUser.uid);
          }
          handleSelectChat(META_AI_CONTACT_ID);
          break;
        case 'ai_friend_settings':
          nav.navigate({ surface: 'settings', settingsCategory: 'ai_friend' });
          break;
        case 'admin_announcement':
        case 'notifications_center':
        default:
          setHighlightNotifId(item?.id || targetId || null);
          setNotificationsModalOpen(true);
          break;
      }
    },
    [adminAuthenticated, appLocked, surface, authUser, userNotifReads, nav, handleSelectChat]
  );

  // Handle ?notifId=...&dest=...&targetId=... push launch deep-links once authenticated
  useEffect(() => {
    if (authStatus !== 'authenticated' || typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const deepNotifId = params.get('notifId');
      const deepDest = params.get('dest');
      const deepTargetId = params.get('targetId') || undefined;
      if (!deepNotifId && !deepDest) return;
      const url = new URL(window.location.href);
      url.searchParams.delete('notifId');
      url.searchParams.delete('dest');
      url.searchParams.delete('targetId');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      if (deepDest) {
        handleNotificationDestination({
          kind: deepDest as NexusNotificationDestination['kind'],
          targetId: deepTargetId || deepNotifId || undefined,
        });
      } else if (deepNotifId) {
        setHighlightNotifId(deepNotifId);
        setNotificationsModalOpen(true);
      }
    } catch {
      // ignore malformed URL params
    }
  }, [authStatus, handleNotificationDestination]);

  // Foreground notification sound + DND policy enforcement for live FCM/Web events
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onGlobalNotifArrived = (ev: Event) => {
      const detail = (ev as CustomEvent<{ category?: string; silent?: boolean }>).detail || {};
      if (detail.silent) return;
      // Direct/group message sounds are already emitted exactly once inside emitBannerAndAlerts
      if (detail.category === 'messages') return;
      if (globalNotifConfig && !globalNotifConfig.enabled) return;
      const catKey = (detail.category || 'account') as NexusNotificationCategory;
      const catRule = globalNotifConfig?.categories?.[catKey];
      if (catRule && !catRule.soundEnabled) return;
      if (globalNotifConfig?.quietHoursRespectUserDnd && isWithinDndWindow(settings.notifications)) {
        return;
      }
      if (wellbeing.shouldMuteNotificationForSender()) return;
      if (
        settings.notifications.allNotificationsEnabled !== false &&
        settings.notifications.conversationTones !== false
      ) {
        playNotificationTone(settings.notifications.messageTone);
      }
    };
    window.addEventListener('nexus:global-notif-arrived', onGlobalNotifArrived);
    return () => window.removeEventListener('nexus:global-notif-arrived', onGlobalNotifArrived);
  }, [globalNotifConfig, settings.notifications]);

  // Service Worker Notification Action Bridge (Open Chat / Quick Reply / Mark as Read)
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as {
        type?: string;
        action?: string;
        chatId?: string;
        replyText?: string;
        releaseId?: string;
        notifId?: string;
        destKind?: string;
        destTargetId?: string;
      } | null;
      if (!data || data.type !== 'CWF_NOTIFICATION_ACTION') return;
      if (data.action === 'open_admin_notif' || data.action === 'open_nexus_notif') {
        if (data.destKind) {
          handleNotificationDestination({
            kind: data.destKind as NexusNotificationDestination['kind'],
            targetId: data.destTargetId || data.chatId || data.notifId,
          });
        } else {
          setHighlightNotifId(data.notifId || null);
          setNotificationsModalOpen(true);
        }
        return;
      }
      if (data.action === 'apply_app_update') {
        setSurface('main');
        void appUpdate.checkForUpdates().then((res) => {
          if (res.updateAvailable) {
            void appUpdate.applyUpdate();
          } else {
            setUpdateHistoryOpen(true);
          }
        });
        return;
      }
      if (data.action === 'view_app_updates') {
        setUpdateHistoryOpen(true);
        return;
      }
      if (data.action === 'test_reply_received') {
        setHeadsUpItem({
          id: `hu_test_${Date.now()}`,
          chatId: activeChatId || 'test_push',
          senderUid: authUser?.uid || 'test',
          senderName: profile.name || 'You',
          verified: isVerifiedUser,
          chatName: branding.appName || systemConfig.appName || 'NEXUS CHAT PRO',
          isGroup: false,
          avatar: profile.avatar,
          avatarColor: profile.avatarColor || '#00A884',
          previews: [data.replyText ? `Test reply received: ${data.replyText}` : 'Test notification reply verified'],
          unreadCount: 1,
          timestampLabel: 'Just now',
          arrivedAtMs: Date.now(),
        });
        return;
      }
      if (!data.chatId) return;
      if (data.action === 'mark_read' && authUser) {
        const conv = conversations.find((c) => c.id === data.chatId);
        void upsertUserChatPreferences(
          authUser.uid,
          data.chatId,
          Boolean(conv?.isGroup),
          { unreadCount: 0, manualUnread: false, lastReadAtMs: Date.now() },
          userChatEntries[data.chatId]
        );
        void broadcastClearChatNotification(data.chatId);
      } else if (data.action === 'quick_reply_sent') {
        void closeLocalChatNotifications(data.chatId);
      } else if (data.action === 'open_reply' || data.action === 'open') {
        const wantQuickReply = data.action === 'open_reply';
        if (conversations.some((c) => c.id === data.chatId)) {
          handleSelectChat(data.chatId);
          if (wantQuickReply) {
            setFocusComposerSignal((s) => s + 1);
          }
        } else {
          pendingDeepLinkRef.current = {
            chatId: data.chatId,
            quickReply: wantQuickReply,
          };
          handleSelectChat(data.chatId);
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser, conversations, userChatEntries, activeChatId, profile.name, profile.avatar, profile.avatarColor, isVerifiedUser, branding.appName, systemConfig.appName, handleNotificationDestination]);

  const stopCallAudioAndSession = useCallback(async () => {
    if (ringtoneStopRef.current) {
      ringtoneStopRef.current();
      ringtoneStopRef.current = null;
    }
    if (managedCallRef.current) {
      await managedCallRef.current.cleanup().catch(() => {});
      managedCallRef.current = null;
    }
  }, []);

  const handleStartCall = async (
    contactName: string,
    callType: 'audio' | 'video',
    avatar?: string,
    color?: string
  ) => {
    if (!authUser) return;
    const fCtx = { isAdmin: isAdminUser, isVerified: isVerifiedUser };
    const matchedConv =
      activeConversation?.name === contactName
        ? activeConversation
        : conversations.find((c) => c.name === contactName) || null;
    const isGroupCall = Boolean(matchedConv?.isGroup);
    const calleeUid =
      matchedConv?.peerUid ||
      (viewedUserProfile?.fullName === contactName ? viewedUserProfile.uid : '');

    const callGate = canUseFeature(
      featureFlags,
      'calls',
      isGroupCall ? 'groupCalls' : callType === 'video' ? 'videoCalls' : 'voiceCalls',
      fCtx
    );
    if (!callGate.allowed) {
      setActiveCall({
        contactName,
        callType,
        avatar,
        color,
        isGroupCall,
        connected: false,
        statusText: 'Call Restricted',
        errorMessage: callGate.reason || 'Calling is disabled by administrator.',
        facingMode: 'user',
        direction: 'outgoing',
        lowDataMode: Boolean(settings.storage.useLessDataForCalls),
      });
      return;
    }
    recordRealFeatureUsage(callType === 'video' ? 'videoCalls' : 'voiceCalls');

    setActiveCall({
      contactName,
      callType,
      avatar,
      color,
      isGroupCall,
      connected: false,
      statusText: 'Requesting microphone/camera...',
      facingMode: 'user',
      direction: 'outgoing',
      lowDataMode: Boolean(settings.storage.useLessDataForCalls),
    });

    let localStream: MediaStream;
    try {
      localStream = await requestCallMediaStream(
        callType,
        'user',
        settings.storage.useLessDataForCalls
      );
    } catch (err) {
      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              statusText: 'Media Permission Error',
              errorMessage: err instanceof Error ? err.message : 'Unable to capture audio/video.',
            }
          : null
      );
      return;
    }

    setActiveCall((prev) =>
      prev
        ? {
            ...prev,
            localStream,
            statusText: calleeUid || isGroupCall ? 'Ringing...' : 'Connecting audio/video...',
          }
        : null
    );

    ringtoneStopRef.current = startRingToneLoop(true, settings.notifications.callRingtone);

    try {
      const session = await initiateOutgoingWebRtcCall({
        callerUid: authUser.uid,
        callerName: profile.name,
        callerAvatar: profile.avatar,
        callerColor: profile.avatarColor,
        calleeUid: calleeUid || 'direct_peer',
        calleeName: contactName,
        calleeAvatar: avatar,
        calleeColor: color,
        chatId: matchedConv?.id,
        callType,
        isGroupCall,
        participantUids: matchedConv?.participantIds || [],
        localStream,
        systemConfig,
        lowDataMode: settings.storage.useLessDataForCalls,
        onRemoteStream: (_peerUid, remoteStream) => {
          setActiveCall((prev) => (prev ? { ...prev, remoteStream } : null));
        },
        onStatusChange: (status, reason) => {
          if (status === 'accepted') {
            if (ringtoneStopRef.current) {
              ringtoneStopRef.current();
              ringtoneStopRef.current = null;
            }
            setActiveCall((prev) =>
              prev
                ? {
                    ...prev,
                    connected: true,
                    startedAtMs: prev.startedAtMs || Date.now(),
                    statusText: 'Connected',
                    errorMessage: null,
                  }
                : null
            );
          } else if (status === 'rejected' || status === 'busy' || status === 'timeout' || status === 'ended') {
            if (ringtoneStopRef.current) {
              ringtoneStopRef.current();
              ringtoneStopRef.current = null;
            }
            setActiveCall((prev) =>
              prev
                ? {
                    ...prev,
                    connected: false,
                    statusText: reason || (status === 'ended' ? 'Call ended' : 'Unavailable'),
                    errorMessage: reason || null,
                  }
                : null
            );
            window.setTimeout(() => {
              void stopCallAudioAndSession();
              setActiveCall(null);
            }, 1400);
          }
        },
      });
      managedCallRef.current = session;
    } catch (err) {
      if (ringtoneStopRef.current) {
        ringtoneStopRef.current();
        ringtoneStopRef.current = null;
      }
      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              errorMessage: err instanceof Error ? err.message : 'Unable to establish WebRTC call.',
            }
          : null
      );
    }
  };

  const handleAcceptIncomingCall = async (signal: WebRtcCallSignal) => {
    if (!authUser) return;
    if (ringtoneStopRef.current) {
      ringtoneStopRef.current();
      ringtoneStopRef.current = null;
    }
    setIncomingCallSignal(null);

    setActiveCall({
      contactName: signal.callerName,
      callType: signal.callType,
      avatar: signal.callerAvatar,
      color: signal.callerColor,
      isGroupCall: signal.isGroupCall,
      connected: false,
      statusText: 'Connecting call...',
      facingMode: 'user',
      direction: 'incoming',
      lowDataMode: Boolean(settings.storage.useLessDataForCalls),
    });

    try {
      const localStream = await requestCallMediaStream(
        signal.callType,
        'user',
        settings.storage.useLessDataForCalls
      );
      setActiveCall((prev) => (prev ? { ...prev, localStream } : null));
      const session = await answerIncomingWebRtcCall({
        signal,
        myUid: authUser.uid,
        localStream,
        systemConfig,
        lowDataMode: settings.storage.useLessDataForCalls,
        onRemoteStream: (_peerUid, remoteStream) => {
          setActiveCall((prev) => (prev ? { ...prev, remoteStream } : null));
        },
        onStatusChange: (status, reason) => {
          if (status === 'accepted') {
            setActiveCall((prev) =>
              prev
                ? {
                    ...prev,
                    connected: true,
                    startedAtMs: prev.startedAtMs || Date.now(),
                    statusText: 'Connected',
                  }
                : null
            );
          } else if (status === 'ended' || status === 'rejected' || status === 'timeout') {
            setActiveCall((prev) =>
              prev ? { ...prev, connected: false, statusText: reason || 'Call ended' } : null
            );
            window.setTimeout(() => {
              void stopCallAudioAndSession();
              setActiveCall(null);
            }, 1200);
          }
        },
      });
      managedCallRef.current = session;
    } catch (err) {
      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              errorMessage: err instanceof Error ? err.message : 'Failed to answer incoming call.',
            }
          : null
      );
    }
  };

  const handleDeclineIncomingCall = async (signal: WebRtcCallSignal) => {
    if (ringtoneStopRef.current) {
      ringtoneStopRef.current();
      ringtoneStopRef.current = null;
    }
    setIncomingCallSignal(null);
    if (authUser) {
      await rejectOrBusyIncomingCall(signal, authUser.uid, 'rejected');
    }
  };

  const handleSwitchCamera = async () => {
    if (!activeCall?.localStream || !managedCallRef.current) return;
    const nextFacing = activeCall.facingMode === 'user' ? 'environment' : 'user';
    const updatedStream = await managedCallRef.current.switchCamera(activeCall.localStream, nextFacing);
    setActiveCall((prev) =>
      prev ? { ...prev, localStream: updatedStream, facingMode: nextFacing } : null
    );
  };

  const handleToggleCallQualityMode = async () => {
    const currentLowData = Boolean(
      activeCallRef.current?.lowDataMode ?? settings.storage.useLessDataForCalls
    );
    const nextLowData = !currentLowData;
    setActiveCall((prev) => (prev ? { ...prev, lowDataMode: nextLowData } : null));
    if (managedCallRef.current) {
      await managedCallRef.current.setQualityMode(nextLowData);
    }
  };

  const handleEndCall = (durationSeconds: number) => {
    const endedSnapshot = activeCall;
    void stopCallAudioAndSession();
    if (endedSnapshot) {
      const mins = Math.floor(durationSeconds / 60);
      const secs = durationSeconds % 60;
      const durationStr = durationSeconds > 0 ? `${mins}m ${secs}s` : undefined;
      if (authUser) {
        if (durationSeconds > 0) {
          const approxKBps =
            endedSnapshot.callType === 'video'
              ? settings.storage.useLessDataForCalls
                ? 32
                : 95
              : settings.storage.useLessDataForCalls
                ? 4
                : 8;
          recordNetworkUsage(authUser.uid, {
            callBytes: durationSeconds * approxKBps * 1024,
          });
        }
        void saveCallLogToFirestore({
          uid: authUser.uid,
          contactName: endedSnapshot.contactName,
          avatar: endedSnapshot.avatar,
          avatarColor: endedSnapshot.color || '#00A884',
          direction: endedSnapshot.direction,
          callType: endedSnapshot.callType,
          duration: durationStr,
          isGroupCall: endedSnapshot.isGroupCall,
        });
      } else {
        const newCall: CallRecord = {
          id: `call_${Date.now()}`,
          contactName: endedSnapshot.contactName,
          avatar: endedSnapshot.avatar,
          avatarColor: endedSnapshot.color || '#00A884',
          direction: endedSnapshot.direction,
          callType: endedSnapshot.callType,
          timestamp: 'Just now',
          duration: durationStr,
          isGroupCall: endedSnapshot.isGroupCall,
        };
        setCalls((prev) => [newCall, ...prev]);
      }
    }
    setActiveCall(null);
  };

  const openAdmin = () => {
    if (!isAdminUser) return;
    if (adminAuthenticated) {
      nav.navigate({ surface: 'admin-dashboard', adminSection: 'overview' });
    } else {
      nav.navigate({ surface: 'admin-login' });
    }
  };

  const unreadNotifCount = useMemo(() => {
    const readSet = new Set(userNotifReads.readIds || []);
    const dismissedSet = new Set(userNotifReads.dismissedIds || []);
    const inboxIds = new Set(combinedInboxNotifications.map((x) => x.id));
    const unreadInbox = combinedInboxNotifications.filter((n) => !n.read).length;
    const unreadBroadcast = smartNotifications.filter(
      (n) => !inboxIds.has(n.id) && !readSet.has(n.id) && !dismissedSet.has(n.id)
    ).length;
    return unreadInbox + unreadBroadcast;
  }, [
    combinedInboxNotifications,
    smartNotifications,
    userNotifReads.readIds,
    userNotifReads.dismissedIds,
  ]);

  const handleTriggerDynamicAction = (type: DynamicDestinationType, target: string) => {
    if (type === 'none') return;
    if (type === 'tab') {
      const validTabs: MainTab[] = ['chats', 'updates', 'discover', 'tiktok', 'communities', 'calls'];
      if (validTabs.includes(target as MainTab)) {
        nav.navigate({ surface: 'main', tab: target as MainTab, chatId: null });
      }
      return;
    }
    if (type === 'settings') {
      nav.navigate({
        surface: 'settings',
        settingsCategory: (target as SettingsCategoryId | 'lists') || null,
      });
      return;
    }
    if (type === 'custom_page') {
      const matched = customPages.find((p) => p.id === target || p.slug === target);
      if (matched) setActiveCustomPage(matched);
      return;
    }
    if (type === 'notifications') {
      setNotificationsModalOpen(true);
      return;
    }
    if (type === 'feedback') {
      nav.navigate({ surface: 'settings', settingsCategory: 'help' });
      return;
    }
    if (type === 'profile') {
      nav.navigate({ surface: 'profile', profileMode: 'profile' });
      return;
    }
    if (type === 'external_url') {
      const safeUrl = sanitizeExternalActionUrl(target);
      if (safeUrl) {
        const anchor = document.createElement('a');
        anchor.href = safeUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.click();
      }
    }
  };

  const handleUpdateProfileFirestore = async (updated: UserProfile) => {
    if (authUser) {
      await updateOwnProfile({
        uid: authUser.uid,
        previousUsername: profile.username,
        name: updated.name,
        username: updated.username,
        about: updated.about,
        email: updated.email,
        avatarUrl: updated.avatar,
        avatarColor: updated.avatarColor,
        coverUrl: updated.coverUrl,
        websiteUrl: updated.websiteUrl,
        category: updated.category,
        location: updated.location,
      });
    }
    const cleanHandle = updated.username.startsWith('@')
      ? updated.username
      : `@${updated.username}`;
    const normalizedProfile = { ...updated, username: cleanHandle };
    setProfile(normalizedProfile);
    if (authUser) {
      cacheUserProfileLocally(authUser.uid, normalizedProfile);
    }
    rememberProfileForEmail(updated.email || authUser?.email, {
      name: updated.name,
      avatar: updated.avatar,
      avatarColor: updated.avatarColor,
    });
    if (authUser) {
      void emitClientGlobalNotificationEvent({
        category: 'account',
        eventType: 'profile_updated',
        title: 'Profile Updated',
        message: 'Your display profile details were saved.',
        priority: 'low',
        destination: { kind: 'account_settings' },
        dedupeKey: `profile_upd_${Math.floor(Date.now() / 3600000)}`,
      });
    }
  };

  const handleUpdateSettingsFirestore = async (updated: AppSettings) => {
    const prevSettings = settings;
    setSettings(updated);
    cacheAppearanceLocally(updated.appearance);
    setAiHarassmentShieldEnabled(updated.privacy.aiHarassmentShieldEnabled !== false);
    if (authUser) {
      try {
        await syncUserSettings(authUser.uid, updated);
        void emitClientGlobalNotificationEvent({
          category: 'account',
          eventType: 'settings_updated',
          title: 'Settings Updated',
          message: 'Your account, notification, or privacy preferences were synced.',
          priority: 'low',
          destination: { kind: 'account_settings' },
          dedupeKey: `settings_upd_${Math.floor(Date.now() / 3600000)}`,
        });
      } catch (err) {
        setSettings(prevSettings);
        cacheAppearanceLocally(prevSettings.appearance);
        setAiHarassmentShieldEnabled(prevSettings.privacy.aiHarassmentShieldEnabled !== false);
        throw err;
      }
    }
  };

  const handleToggleUserBgMusic = async (explicitNext?: boolean) => {
    const next = typeof explicitNext === 'boolean' ? explicitNext : !userBgMusicEnabled;
    setUserBgMusicEnabled(next);
    if (authUser) {
      try {
        localStorage.setItem(`cwf_user_bg_music_${authUser.uid}`, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
    }
    const audioEl = bgAudioRef.current;
    if (audioEl) {
      if (!next) {
        audioEl.pause();
      } else if (systemConfig.bgMusicAutoPlay && systemConfig.bgMusicUrl?.trim()) {
        const targetVol =
          typeof systemConfig.bgMusicVolume === 'number'
            ? Math.min(1, Math.max(0, systemConfig.bgMusicVolume))
            : 0.4;
        audioEl.volume = targetVol;
        void audioEl.play().catch(() => {});
      }
    }
    if (authUser) {
      try {
        await handleUpdateSettingsFirestore({
          ...settings,
          notifications: {
            ...settings.notifications,
            bgMusicEnabled: next,
          },
        });
      } catch {
        // Keep local preference active even if offline
      }
    }
  };

  const updateBannerEl = (
    <UpdateNotificationBanner
      updateState={appUpdate}
      hasBottomNav={
        authStatus === 'authenticated' &&
        surface === 'main' &&
        !activeChatId &&
        !appLocked &&
        !deviceVerificationState?.required
      }
      hasActiveCall={Boolean(activeCall)}
      onUpdateNow={appUpdate.applyUpdate}
      onDismiss={() => {
        appUpdate.dismissUpdate();
        if (authUser) {
          const target =
            appUpdateReleases.find((r) => r.id === appUpdate.activeReleaseId) ||
            appUpdateReleases[0];
          if (target) {
            void recordUserUpdateReceipt({
              uid: authUser.uid,
              release: target,
              status: 'read',
            });
          }
        }
      }}
      onViewHistory={
        authStatus === 'authenticated' ? () => setUpdateHistoryOpen(true) : undefined
      }
    />
  );

  const unreadUpdateCount = appUpdateReleases.filter(
    (rel) => !userUpdateReceipts[rel.id] || userUpdateReceipts[rel.id].status === 'delivered'
  ).length;

  const effectiveEmailBrandName = (
    systemConfig.emailSenderName ||
    branding.emailSenderName ||
    branding.appName ||
    systemConfig.appName ||
    'NEXUS CHAT PRO'
  ).trim();

  const handleSkipSplash = () => {
    if (splashDismissed || splashFadingOut) return;
    setSplashMinElapsed(true);
    setSplashFadingOut(true);
    window.setTimeout(() => {
      setSplashDismissed(true);
    }, 240);
  };

  const fullScreenFallback = (
    <NexusLoader fullScreen config={animationConfig.loadingControl} />
  );

  const effectiveSystemMaintActive = isMaintenanceEffectivelyActive(systemConfig, maintNowMs);
  const systemMaintTimerExpired =
    systemConfig.maintenanceMode && isMaintenanceTimerExpired(systemConfig, maintNowMs);
  const anyMaintenanceActive = Boolean(
    quotaGuardStatus.maintenanceActive || effectiveSystemMaintActive
  );
  const isAdminCapable = Boolean(isAdminUser || adminAuthenticated);

  useEffect(() => {
    const prev = prevAnyMaintActiveRef.current;
    prevAnyMaintActiveRef.current = anyMaintenanceActive;
    if (!prev && anyMaintenanceActive) {
      setAdminMaintenanceBypassed(false);
    }
    if (!anyMaintenanceActive && adminMaintenanceBypassed) {
      setAdminMaintenanceBypassed(false);
    }
  }, [anyMaintenanceActive, adminMaintenanceBypassed]);

  const gmpQuotaBanner = gmpQuotaExceeded ? (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  // Keep a 1-second clock running ONLY while maintenance mode is active
  useEffect(() => {
    if (!systemConfig.maintenanceMode) {
      maintAutoFinalizeRef.current = false;
      return;
    }
    setMaintNowMs(Date.now());
    const id = window.setInterval(() => setMaintNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [systemConfig.maintenanceMode, systemConfig.maintenanceEndTimeMs]);

  // If an admin is online when a timed maintenance ends, finalize Firestore and broadcast the changelog notification once
  useEffect(() => {
    if (!systemMaintTimerExpired || (!isAdminUser && !adminAuthenticated)) return;
    if (maintAutoFinalizeRef.current) return;
    maintAutoFinalizeRef.current = true;
    const nowMs = Date.now();
    const changesToAnnounce = (systemConfig.maintenanceChangesSummary || []).filter(Boolean);
    const notifId = `maint_${nowMs.toString(36)}`;
    const nextCfg: SystemConfig = {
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
    setSystemConfig(nextCfg);
    void saveSystemConfigToFirestore(nextCfg).catch(() => {});
    if (authUser?.uid) {
      void sendSmartAdminNotification({
        title: 'App Back Online — Updates Complete',
        message: buildMaintenanceCompleteMessage(changesToAnnounce),
        priority: 'high',
        targetMode: 'all',
        targetUids: [],
        adminUid: authUser.uid,
        adminEmail: authUser.email || undefined,
        dispatchPush: true,
        category: 'admin',
        destination: { kind: 'admin_announcement' },
      }).catch(() => {});
    }
  }, [systemMaintTimerExpired, isAdminUser, adminAuthenticated, systemConfig, authUser]);

  // Show the post-maintenance "What Admin Changed" notification modal after restart or after Admin ends maintenance
  useEffect(() => {
    const wasActive = prevEffectiveMaintRef.current;
    prevEffectiveMaintRef.current = effectiveSystemMaintActive;
    if (effectiveSystemMaintActive || authStatus !== 'authenticated') return;

    let restartedFlag = 0;
    let seenCompletedAt = 0;
    try {
      restartedFlag = Number(localStorage.getItem(MAINT_JUST_RESTARTED_KEY) || 0);
      seenCompletedAt = Number(localStorage.getItem(MAINT_SEEN_COMPLETED_KEY) || 0);
    } catch {
      // ignore storage errors
    }

    const completedAt = Number(systemConfig.maintenanceCompletedAtMs || 0);
    const lastChanges =
      (systemConfig.maintenanceLastCompletedChanges?.length
        ? systemConfig.maintenanceLastCompletedChanges
        : systemConfig.maintenanceChangesSummary) || [];

    const hasNewCompletion = completedAt > 0 && completedAt > seenCompletedAt;
    const justEndedLive = wasActive && !effectiveSystemMaintActive;

    if (restartedFlag > 0 || hasNewCompletion || justEndedLive) {
      try {
        if (restartedFlag > 0) localStorage.removeItem(MAINT_JUST_RESTARTED_KEY);
      } catch {
        // ignore
      }
      if (!isAdminUser && !adminAuthenticated) {
        setMaintCompleteModal({
          open: true,
          completedAtMs: completedAt || restartedFlag || Date.now(),
          changes: lastChanges,
        });
      }
    }
  }, [
    effectiveSystemMaintActive,
    authStatus,
    systemConfig.maintenanceCompletedAtMs,
    systemConfig.maintenanceLastCompletedChanges,
    systemConfig.maintenanceChangesSummary,
    isAdminUser,
    adminAuthenticated,
  ]);

  const handleDismissMaintCompleteModal = useCallback(() => {
    const markMs = Math.max(
      Number(maintCompleteModal.completedAtMs || 0),
      Number(systemConfig.maintenanceCompletedAtMs || 0),
      Date.now()
    );
    try {
      localStorage.setItem(MAINT_SEEN_COMPLETED_KEY, String(markMs));
      localStorage.removeItem(MAINT_JUST_RESTARTED_KEY);
    } catch {
      // ignore
    }
    setMaintCompleteModal((prev) => ({ ...prev, open: false }));
  }, [maintCompleteModal.completedAtMs, systemConfig.maintenanceCompletedAtMs]);

  // Dedicated Admin Surfaces
  if (surface === 'admin-login') {
    return (
      <Suspense fallback={fullScreenFallback}>
        <AdminLoginView
          appName={branding.appName || systemConfig.appName}
          emailSenderName={effectiveEmailBrandName}
          onLoginSuccess={async () => {
            try {
              sessionStorage.setItem('cwf_admin_surface', '1');
            } catch {
              // ignore
            }
            setAdminAuthenticated(true);
            nav.navigate({ surface: 'admin-dashboard', adminSection: 'overview' });
            await loadRemoteAdminAndAppConfig(true);
          }}
          onBackToApp={() => {
            try {
              sessionStorage.removeItem('cwf_admin_surface');
            } catch {
              // ignore
            }
            nav.goBack();
          }}
        />
      </Suspense>
    );
  }

  if (surface === 'admin-dashboard' && adminAuthenticated) {
    return (
      <SeasonalAnimationProvider config={effectiveSeasonalConfig}>
      <div className="h-dvh w-full max-w-full overflow-hidden overflow-x-hidden bg-[#0B141A] flex flex-col">
        {gmpQuotaBanner}
        <div className="flex-1 min-h-0 overflow-hidden">
        <Suspense fallback={fullScreenFallback}>
          <AdminDashboardView
        users={adminUsers}
        videos={videos}
        communities={communities}
        reports={reports}
        announcements={announcements}
        systemConfig={systemConfig}
        featureFlags={featureFlags}
        branding={branding}
        appInfo={appInfo}
        animationConfig={animationConfig}
        onSaveAnimationConfig={async (nextAnim) => {
          setAnimationConfig(nextAnim);
          await saveBrandingAnimationsConfig(nextAnim);
        }}
        discoverModuleConfig={discoverModuleConfig}
        onSaveDiscoverModuleConfig={saveDiscoverModuleConfig}
        roleMatrix={roleMatrix}
        welcomeNotice={welcomeNotice}
        totalGroupsCount={totalGroupsCount}
        liveStats={adminLiveStats}
        storiesCount={rawStories.length}
        adminEmail={authUser?.email || undefined}
        adminUid={authUser?.uid}
        hasMoreUsers={adminUsersHasMore}
        loadingMoreUsers={loadingMoreAdminUsers}
        onLoadMoreUsers={handleLoadMoreAdminUsers}
        onRefreshStats={async () => {
          await loadRemoteAdminAndAppConfig(true, true);
        }}
        onUpdateUsers={setAdminUsers}
        onUpdateUserModeration={async (targetUser) => {
          await upsertUserModeration(targetUser.id, {
            status: targetUser.status,
            verified: targetUser.verified,
            role: targetUser.role,
          });
        }}
        onUpdateVideos={setVideos}
        onAddTikTokVideo={async (newVideo) => {
          await saveTikTokVideoToFirestore(newVideo);
        }}
        onEditTikTokVideo={async (updatedVideo) => {
          if (firebaseVideoIdsRef.current.has(updatedVideo.id)) {
            await updateTikTokVideoInFirestore(updatedVideo);
          }
        }}
        onSetTikTokVideoStatus={async (videoId, status) => {
          if (firebaseVideoIdsRef.current.has(videoId)) {
            await updateTikTokVideoStatusInFirestore(videoId, status);
          }
        }}
        onDeleteTikTokVideo={async (videoId) => {
          if (firebaseVideoIdsRef.current.has(videoId)) {
            await deleteTikTokVideoFromFirestore(videoId);
          }
        }}
        onUpdateReports={setReports}
        onResolveReport={async (id, status) => {
          await resolveReportInFirestore(id, status);
        }}
        onUpdateAnnouncements={setAnnouncements}
        onCreateAnnouncement={async (ann) => {
          await createAnnouncementInFirestore(ann);
        }}
        onToggleAnnouncement={async (id, active) => {
          await toggleAnnouncementInFirestore(id, active);
        }}
        onDeleteAnnouncement={async (id) => {
          await deleteAnnouncementInFirestore(id);
        }}
        onUpdateSystemConfig={(nextConfig, persistNow) => {
          setSystemConfig(nextConfig);
          if (nextConfig.splashConfig) {
            setSplashConfig(nextConfig.splashConfig);
          }
          if (persistNow) {
            void saveSystemConfigToFirestore(nextConfig).catch((err) =>
              console.warn('Failed to save system config:', err)
            );
          }
        }}
        onSaveSystemConfig={async (cfg) => {
          const prevCfg = systemConfigRef.current;
          let nextCfg = cfg;
          // Auto-record any changed settings while Maintenance Mode stays ON
          if (prevCfg.maintenanceMode && cfg.maintenanceMode) {
            const detected = diffSystemConfigChanges(prevCfg, cfg);
            if (detected.length > 0) {
              nextCfg = {
                ...cfg,
                maintenanceChangesSummary: mergeMaintenanceChanges(
                  cfg.maintenanceChangesSummary,
                  detected
                ),
              };
            }
          }
          setSystemConfig(nextCfg);
          systemConfigRef.current = nextCfg;
          if (nextCfg.splashConfig) {
            setSplashConfig(nextCfg.splashConfig);
          }
          await saveSystemConfigToFirestore(nextCfg);
        }}
        connectivityMode={connectivityMode}
        pendingLocalQueueCount={pendingQueue.length}
        lastSyncAtMs={lastSyncAtMs}
        onBackToApp={() => {
          nav.navigate(HOME_ROUTE);
        }}
        onLogout={async () => {
          try {
            sessionStorage.removeItem('cwf_admin_surface');
          } catch {
            // ignore
          }
          setAdminAuthenticated(false);
          await signOut(auth);
          nav.navigate({ surface: 'admin-login' }, { replace: true });
        }}
        />
        </Suspense>
        </div>
        {updateBannerEl}
      </div>
      </SeasonalAnimationProvider>
    );
  }

  // Email Action Handler Route (?mode=resetPassword&oobCode=... or ?mode=verifyEmail&oobCode=...)
  if (emailActionRoute) {
    return (
      <Suspense fallback={fullScreenFallback}>
        <PasswordResetPage
        mode={emailActionRoute.mode}
        oobCode={emailActionRoute.oobCode}
        appName={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
        emailSenderName={effectiveEmailBrandName}
        logoUrl={branding.logoUrl}
        supportEmail={branding.supportEmail}
        passwordMinLength={systemConfig.passwordMinLength}
        currentProfileName={profile.name !== INITIAL_PROFILE.name ? profile.name : authUser?.displayName}
        currentProfileAvatar={profile.avatar}
        currentProfileAvatarColor={profile.avatarColor}
        currentUserEmail={authUser?.email || profile.email}
        onComplete={async () => {
          const completedMode = emailActionRoute.mode;
          setEmailActionRoute(null);
          try {
            const url = new URL(window.location.href);
            ['mode', 'oobCode', 'apiKey', 'continueUrl', 'lang', 'name'].forEach((k) =>
              url.searchParams.delete(k)
            );
            window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
          } catch {
            // ignore history errors
          }
          if (completedMode === 'verifyEmail' && auth.currentUser) {
            try {
              await auth.currentUser.reload();
              await auth.currentUser.getIdToken(true);
              setAuthUser(auth.currentUser);
              if (auth.currentUser.emailVerified) {
                await hydrateAuthenticatedUser(auth.currentUser);
              }
            } catch {
              // ignore reload error
            }
          }
        }}
      />
      </Suspense>
    );
  }

  const showSplashOverlay =
    surface === 'main' && !adminAuthenticated && !splashDismissed && splashConfig.enabled;

  const isGlobalMaintenanceBlockingUser =
    (surface as string) !== 'admin-login' &&
    (surface as string) !== 'admin-dashboard' &&
    anyMaintenanceActive &&
    !(isAdminCapable && adminMaintenanceBypassed);

  const renderGlobalMaintenanceOverlay = () => (
    <MaintenanceOverlay
      open
      appName={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
      logoUrl={branding.logoUrl}
      mode={quotaGuardStatus.maintenanceActive ? quotaGuardStatus.mode : 'technical'}
      title={
        quotaGuardStatus.maintenanceActive
          ? quotaGuardStatus.headline
          : systemConfig.maintenanceTitle
      }
      subheadline={quotaGuardStatus.maintenanceActive ? quotaGuardStatus.subheadline : ''}
      message={
        quotaGuardStatus.maintenanceActive
          ? quotaGuardStatus.message
          : systemConfig.maintenanceMessage?.trim() || DEFAULT_MAINTENANCE_MESSAGE
      }
      windowLabel={
        quotaGuardStatus.maintenanceActive
          ? quotaGuardStatus.windowLabel
          : systemConfig.maintenanceWindow
      }
      timerEnabled={
        !quotaGuardStatus.maintenanceActive && Boolean(systemConfig.maintenanceTimerEnabled)
      }
      startedAtMs={
        !quotaGuardStatus.maintenanceActive ? systemConfig.maintenanceStartedAtMs ?? null : null
      }
      endTimeMs={
        !quotaGuardStatus.maintenanceActive ? systemConfig.maintenanceEndTimeMs ?? null : null
      }
      autoResume={
        !quotaGuardStatus.maintenanceActive ? systemConfig.maintenanceAutoResume !== false : false
      }
      onTimerExpired={() => {
        try {
          localStorage.setItem(MAINT_JUST_RESTARTED_KEY, String(Date.now()));
        } catch {
          // ignore
        }
        window.location.reload();
      }}
      checkingStatus={checkingMaintenanceStatus}
      onRefreshStatus={async () => {
        setCheckingMaintenanceStatus(true);
        try {
          await Promise.all([
            refreshQuotaGuardStatus(),
            loadRemoteAdminAndAppConfig(false, true).catch(() => null),
          ]);
        } finally {
          setCheckingMaintenanceStatus(false);
        }
      }}
      onAdminLogin={() => {
        nav.navigate({
          surface: isAdminUser ? 'admin-dashboard' : 'admin-login',
          ...(isAdminUser ? { adminSection: 'maintenance' } : {}),
        });
      }}
      isAdminBypassAvailable={isAdminCapable}
      onAdminEnterApp={() => setAdminMaintenanceBypassed(true)}
      onLogout={authUser ? handleLogout : undefined}
    />
  );

  if (isGlobalMaintenanceBlockingUser && (authStatus !== 'loading' || !hasPersistedFirebaseAuthSession())) {
    return renderGlobalMaintenanceOverlay();
  }

  // Auth Gate 1: Loading Session
  if (authStatus === 'loading') {
    if (showSplashOverlay) {
      return (
        <>
          <div
            className="min-h-dvh h-dvh w-full"
            style={{ backgroundColor: splashConfig.backgroundColor }}
          />
          <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
        </>
      );
    }
    const splashAppTitle = branding.appName || systemConfig.appName || 'NEXUS CHAT PRO';
    const hasCompanyFooter = Boolean(
      branding.brandingSubtitle ||
        branding.companyLogoUrl ||
        branding.companyName ||
        branding.companyTagline ||
        branding.developerName ||
        branding.footerText
    );
    return (
      <SeasonalAnimationProvider config={effectiveSeasonalConfig}>
      <div className="relative min-h-dvh h-dvh w-full max-w-full overflow-hidden safe-top safe-bottom-bar safe-x bg-[#0B141A] text-[#E9EDEF] flex flex-col items-center justify-between p-6 select-none">
        <div className="h-8" />

        <div className="relative flex flex-col items-center text-center w-full max-w-[300px] splash-anim-fade-in">
          <div className="relative flex items-center justify-center rounded-2xl p-2">
            <BrandLogo
              size={64}
              src={branding.logoUrl}
              alt={splashAppTitle}
            />
          </div>
          <h1 className="text-base font-display font-bold mt-2 text-[#E9EDEF]">
            <AnimatedAppName name={splashAppTitle} as="span" />
          </h1>
        </div>

        {hasCompanyFooter ? (
          <div className="flex flex-col items-center text-center gap-0.5 pb-2 max-w-xs splash-text-enter">
            <p className="text-[11px] text-[#8696A0]">
              {branding.brandingSubtitle || 'from'}
            </p>
            {(branding.companyLogoUrl || branding.companyName) && (
              <div className="flex items-center justify-center gap-1.5 mt-0.5">
                {branding.companyLogoUrl && (
                  <img
                    src={branding.companyLogoUrl}
                    alt={branding.companyName || 'Company Logo'}
                    className="w-4 h-4 rounded object-contain"
                  />
                )}
                {branding.companyName && (
                  <span className="text-sm font-display font-bold tracking-wider text-[#25D366]">
                    {branding.companyName}
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center text-center pb-2 splash-text-enter">
            <span className="text-[11px] text-[#8696A0]">from</span>
            <span className="text-sm font-display font-bold tracking-wider text-[#25D366]">
              NEXUS
            </span>
          </div>
        )}
      </div>
      </SeasonalAnimationProvider>
    );
  }

  // Auth Gate 1.5: Transient Profile/Network Error -> Retry without flashing Login or misrouting to Profile Setup
  if (authStatus === 'auth-error') {
    const accountHint = authUser
      ? authUser.email || authUser.phoneNumber || 'signed in'
      : 'saved on this device';
    return (
      <div className="min-h-dvh w-full max-w-full overflow-y-auto safe-top safe-bottom-bar safe-x bg-[#0B141A] text-[#E9EDEF] flex items-center justify-center p-5">
        <div className="w-full max-w-sm rounded-3xl bg-[#111B21] border border-[#222E35] p-6 text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-display font-bold">
              {authUser ? 'Could not load your profile' : 'Waiting to restore your session'}
            </h2>
            <p className="text-xs text-[#8696A0] mt-1.5 leading-relaxed">
              Your account ({accountHint}) is still preserved, but the connection timed out or returned a temporary error.
            </p>
            {authErrorMsg && (
              <p className="text-[11px] text-amber-300/90 mt-2 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2 break-words">
                {authErrorMsg}
              </p>
            )}
          </div>
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={authRetrying}
              onClick={async () => {
                setAuthRetrying(true);
                try {
                  await triggerFirebaseRecoveryProbe().catch(() => null);
                  let target = authUser || auth.currentUser;
                  if (!target) {
                    await waitForAuthSettlement(8000);
                    target = auth.currentUser;
                  }
                  if (target) {
                    setAuthUser(target);
                    setAuthErrorMsg(null);
                    await hydrateAuthenticatedUser(target);
                  } else if (
                    typeof navigator !== 'undefined' &&
                    navigator.onLine === false &&
                    hasPersistedFirebaseAuthSession()
                  ) {
                    setAuthErrorMsg(
                      'You appear to be offline. Reconnect to restore your active session.'
                    );
                  } else if (!hasPersistedFirebaseAuthSession()) {
                    setAuthErrorMsg(null);
                    setAuthStatus('unauthenticated');
                  } else {
                    setAuthErrorMsg(
                      'Still unable to reach the authentication service. Please check your connection and try again.'
                    );
                  }
                } finally {
                  setAuthRetrying(false);
                }
              }}
              className="w-full min-h-[44px] rounded-full bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-sm font-bold transition-colors"
            >
              {authRetrying ? 'Retrying connection...' : 'Retry Loading Account'}
            </button>
            {(() => {
              const uid = authUser?.uid || '';
              const cachedProf = uid ? getCachedUserProfileLocally(uid) : null;
              if (!authUser || !cachedProf || !cachedProf.profileComplete) return null;
              return (
                <button
                  type="button"
                  onClick={() => {
                    setProfile(cachedProf);
                    setAuthErrorMsg(null);
                    setAuthStatus('authenticated');
                  }}
                  className="w-full min-h-[42px] rounded-full bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-xs font-bold text-[#25D366] transition-colors"
                >
                  Continue with Cached Account ({cachedProf.name || 'Saved Profile'})
                </button>
              );
            })()}
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full min-h-[40px] rounded-full bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] transition-colors"
            >
              Sign out &amp; switch account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const renderMarketplaceOverlay = () => (
    <Suspense fallback={fullScreenFallback}>
      <NexusMarketplaceProModal
        isOpen={marketplaceOpen}
        initialRoute={marketplaceLaunchTarget}
        onClose={() => {
          setMarketplaceOpen(false);
          setMarketplaceLaunchTarget(null);
        }}
        userName={profile.name || authUser?.displayName || authUser?.email?.split('@')[0] || 'Nexus User'}
        userEmail={authUser?.email || ''}
        userAvatar={profile.avatar || undefined}
        onOpenBank={() => setNexusBankOpen(true)}
        onStartSellerChat={(seller) => {
          setMarketplaceOpen(false);
          setMarketplaceLaunchTarget(null);
          if (seller.uid === SUPPORT_AI_CONTACT_ID || seller.uid === '__support__') {
            nav.navigate({ surface: 'main', tab: 'chats', chatId: SUPPORT_AI_CONTACT_ID });
            if (authUser?.uid) void markSupportThreadReadByUser(authUser.uid);
            return;
          }
          void handleStartChatWithDiscoveredUser({
            uid: seller.uid,
            fullName: seller.name,
            username: seller.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'seller',
            usernameLower: seller.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'seller',
            avatarColor: '#25D366',
            about: seller.contextText || 'NEXUS Marketplace Seller',
            online: false,
            profileComplete: true,
            lastSeenText: '',
            createdAtText: '',
          }).catch((err) => {
            console.error('[Marketplace] Failed opening seller chat:', err);
          });
        }}
      />
    </Suspense>
  );

  // Auth Gate 2: Logged Out (or waiting on conditional post-password Passkey check) -> Sign In / Sign Up
  if (authStatus === 'unauthenticated' || !authUser || pendingPasskeyGate.active) {
    if (marketplaceOpen && !pendingPasskeyGate.active) {
      return (
        <>
          {renderMarketplaceOverlay()}
          {showSplashOverlay && (
            <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
          )}
        </>
      );
    }
    const hasAuthDynamicBg = hasActiveDynamicBackground(animationConfig, 'auth');
    return (
      <SeasonalAnimationProvider config={effectiveSeasonalConfig}>
        <DynamicAnimationLayer config={animationConfig} activePage="auth" />
        <SeasonalOverlayLayer config={effectiveSeasonalConfig} className="fixed inset-0 z-[25]" />
        <div className="relative z-10">
          {wellbeing.loginExpiredBanner && (
            <div className="fixed top-3 inset-x-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-md z-[80]">
              <div className="rounded-2xl bg-[#111B21]/95 backdrop-blur-md border border-amber-400/40 shadow-2xl px-4 py-3 flex items-start gap-3">
                <span className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0 text-sm">
                  ⏳
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#E9EDEF]">{wellbeing.loginExpiredBanner.title}</p>
                  <p className="text-[11px] text-[#AEBAC1] leading-snug mt-0.5">
                    {wellbeing.loginExpiredBanner.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={wellbeing.dismissLoginExpiredBanner}
                  aria-label="Dismiss screen time notice"
                  className="p-1 rounded-lg text-[#8696A0] hover:text-white shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          <Suspense fallback={fullScreenFallback}>
            <PhoneLoginView
              appName={branding.appName}
              emailSenderName={effectiveEmailBrandName}
              logoUrl={branding.logoUrl}
              allowNewRegistrations={systemConfig.allowNewRegistrations}
              passwordMinLength={systemConfig.passwordMinLength}
              isAppInstalled={pwa.isInstalled}
              entranceReady={!showSplashOverlay}
              hasDynamicBackground={hasAuthDynamicBg}
              onTriggerInstall={handleTriggerInstall}
              onOpenAdminLogin={() => setSurface('admin-login')}
              onCompletePasswordLogin={(user) => {
                void resolveUserAuthRef.current?.(user);
              }}
            />
          </Suspense>
          <Suspense fallback={null}>
            <PWAInstallModal
              open={pwa.guideModalOpen}
              appName={branding.appName || systemConfig.appName}
              logoUrl={branding.logoUrl}
              platform={pwa.platform}
              desktopOS={pwa.desktopOS}
              browserName={pwa.browserName}
              isIOS={pwa.isIOS}
              isIOSInAppOrOtherBrowser={pwa.isIOSInAppOrOtherBrowser}
              isInIframe={pwa.isInIframe}
              hasNativePrompt={pwa.hasNativePrompt}
              isInstalled={pwa.isInstalled}
              isStandalonePwa={pwa.isStandalonePwa}
              isNativeApkShell={pwa.isNativeApkShell}
              onNativeInstall={pwa.triggerNativePwaInstall}
              onClose={pwa.closeInstallGuide}
            />
          </Suspense>
        </div>
        {showSplashOverlay && (
          <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
        )}
        {updateBannerEl}
      </SeasonalAnimationProvider>
    );
  }

  if (activeSuspension && authUser && !adminAuthenticated && surface !== 'admin-dashboard') {
    return (
      <Suspense fallback={fullScreenFallback}>
        <AccountSuspendedScreen
          restriction={activeSuspension.restriction}
          initialAppeals={activeSuspension.appeals}
          onRestored={() => setActiveSuspension(null)}
          onSignOut={() => {
            setActiveSuspension(null);
            void handleLogout();
          }}
        />
      </Suspense>
    );
  }

  // Auth Gate 3: Email/Password Account Unverified -> Verify Email
  if (authStatus === 'verify-email') {
    if (marketplaceOpen) {
      return (
        <>
          {renderMarketplaceOverlay()}
          {showSplashOverlay && (
            <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
          )}
        </>
      );
    }
    return (
      <>
        <Suspense fallback={fullScreenFallback}>
          <VerifyEmailView
            user={authUser}
            appName={branding.appName || systemConfig.appName}
            emailSenderName={effectiveEmailBrandName}
            logoUrl={branding.logoUrl}
            pendingPhone={getPendingRegistrationPhone(authUser.uid)}
            onVerified={async (refreshedUser) => {
              setAuthUser(refreshedUser);
              await hydrateAuthenticatedUser(refreshedUser);
            }}
            onLogout={handleLogout}
          />
        </Suspense>
        {showSplashOverlay && (
          <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
        )}
      </>
    );
  }

  // Auth Gate 4: Verified Account with Incomplete Profile -> Profile Setup
  if (authStatus === 'incomplete-profile') {
    if (marketplaceOpen) {
      return (
        <>
          {renderMarketplaceOverlay()}
          {showSplashOverlay && (
            <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
          )}
        </>
      );
    }
    return (
      <>
        <Suspense fallback={fullScreenFallback}>
          <ProfileSetupView
            uid={authUser.uid}
            phoneNumber={
              authUser.phoneNumber ||
              recoveredProfileDraft?.phone ||
              getPendingRegistrationPhone(authUser.uid)
            }
            email={authUser.email || recoveredProfileDraft?.email || ''}
            initialFullName={recoveredProfileDraft?.fullName || authUser.displayName || ''}
            initialUsername={recoveredProfileDraft?.username}
            initialAbout={recoveredProfileDraft?.about}
            initialAvatarUrl={recoveredProfileDraft?.avatarUrl}
            initialAvatarColor={recoveredProfileDraft?.avatarColor}
            appName={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
            logoUrl={branding.logoUrl}
            onProfileCompleted={async () => {
              setRecoveredProfileDraft(null);
              await hydrateAuthenticatedUser(authUser);
            }}
            onLogout={handleLogout}
          />
        </Suspense>
        {showSplashOverlay && (
          <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
        )}
      </>
    );
  }

  // Auth Gate 5: New / Untrusted Device Verification (Optional Passkey + Existing Alternatives)
  if (deviceVerificationState?.required) {
    return (
      <>
        <Suspense fallback={fullScreenFallback}>
          <DeviceVerificationView
            uid={authUser.uid}
            profile={profile}
            userEmail={authUser.email || ''}
            userPhone={authUser.phoneNumber || profile.phone || ''}
            deviceName={deviceVerificationState.deviceName}
            ipAddress={deviceVerificationState.ipAddress}
            isSuspiciousIp={deviceVerificationState.isSuspiciousIp}
            appLockPinHash={settings.privacy.appLockPinHash}
            totpEnabled={deviceVerificationState.hasTotp}
            passkeys={userPasskeys}
            bioCaps={bioCaps}
            onVerified={async (methodLabel) => {
              await markCurrentDeviceTrusted(authUser.uid, methodLabel);
              setDeviceVerificationState(null);
            }}
            onLogout={handleLogout}
          />
        </Suspense>
        {showSplashOverlay && (
          <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
        )}
      </>
    );
  }

  // Auth Gate 6: App Lock Screen (enforced before rendering private chat workspace)
  if (settings.privacy.appLock && appLocked) {
    const canOfferPasskeyUnlock = userPasskeys.length > 0 && Boolean(bioCaps?.canUseGet);
    return (
      <>
        <div className="fixed inset-0 z-[90] h-dvh w-full max-w-full overflow-y-auto overflow-x-hidden ios-scroll safe-top safe-bottom-bar safe-x bg-[#0B141A] text-[#E9EDEF] flex flex-col items-center p-5 sm:p-6 text-center">
        <div className="my-auto w-full max-w-xs flex flex-col items-center py-4">
        <div className="w-16 h-16 rounded-full bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center mb-5 shrink-0">
          <Lock className="w-7 h-7 text-[#25D366]" />
        </div>
        <h2 className="text-xl font-display font-bold">
          {getTranslations(settings.appearance.language).lockScreenTitle}
        </h2>
        <p className="text-sm text-[#8696A0] mt-1.5 max-w-xs">
          App Lock is enabled for {profile.name}. Verify your identity to unlock.
        </p>

        <div className="w-full max-w-xs mt-6 space-y-3">
          {settings.privacy.appLockPinHash && !showAppLockPassword && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!authUser || appLockBusy) return;
                if (appLockPinInput.trim().length < 4) {
                  setAppLockError('Enter your 4-6 digit App Lock PIN.');
                  return;
                }
                setAppLockBusy(true);
                setAppLockError(null);
                try {
                  const hashed = await hashAppLockPin(appLockPinInput.trim(), authUser.uid);
                  if (hashed === settings.privacy.appLockPinHash) {
                    setAppLocked(false);
                    setAppLockPinInput('');
                    setAppLockPasswordInput('');
                    setAppLockPhoneInput('');
                    setAppLockError(null);
                  } else {
                    setAppLockError('Incorrect App Lock PIN. Please try again.');
                  }
                } catch {
                  setAppLockError('Unable to verify PIN right now. Please try again.');
                } finally {
                  setAppLockBusy(false);
                }
              }}
              className="space-y-3"
            >
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                value={appLockPinInput}
                onChange={(e) => {
                  setAppLockPinInput(e.target.value.replace(/[^\d]/g, ''));
                  setAppLockError(null);
                }}
                placeholder="Enter App Lock PIN"
                aria-label="App Lock PIN"
                className="w-full h-11 px-4 rounded-2xl bg-[#111B21] border border-[#2A3942] text-center text-base tracking-[0.35em] text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
              <button
                type="submit"
                disabled={appLockBusy}
                className="w-full py-3 rounded-full bg-[#25D366] text-[#0B141A] font-semibold text-sm hover:bg-[#20bd5a] transition-colors disabled:opacity-50"
              >
                {appLockBusy
                  ? 'Verifying...'
                  : getTranslations(settings.appearance.language).unlockApp}
              </button>
            </form>
          )}

          {canOfferPasskeyUnlock && (
            <button
              type="button"
              disabled={appLockBusy}
              onClick={async () => {
                setAppLockBusy(true);
                setAppLockError(null);
                try {
                  await verifyPasskeyAssertion(userPasskeys);
                  setAppLocked(false);
                  setAppLockPinInput('');
                  setAppLockPasswordInput('');
                  setAppLockPhoneInput('');
                  setAppLockError(null);
                } catch (err) {
                  setAppLockError(
                    err instanceof Error
                      ? err.message
                      : 'Biometric / passkey verification failed. Use your PIN or password instead.'
                  );
                  void getBiometricCapabilities().then(setBioCaps);
                } finally {
                  setAppLockBusy(false);
                }
              }}
              className="w-full py-2.5 px-4 rounded-full bg-[#202C33] border border-[#2A3942] text-[#E9EDEF] font-semibold text-xs flex items-center justify-center gap-2 hover:bg-[#2A3942] transition-colors disabled:opacity-50"
            >
              <Fingerprint className="w-4 h-4 text-[#25D366]" />
              <span>Unlock with Biometrics / Passkey</span>
            </button>
          )}

          {authUser?.email &&
            (showAppLockPassword || !settings.privacy.appLockPinHash) &&
            authUser.providerData.some((p) => p.providerId === 'password') && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!authUser?.email || !appLockPasswordInput) {
                    setAppLockError('Enter your account password.');
                    return;
                  }
                  setAppLockBusy(true);
                  setAppLockError(null);
                  try {
                    const cred = EmailAuthProvider.credential(authUser.email, appLockPasswordInput);
                    await reauthenticateWithCredential(authUser, cred);
                    setAppLocked(false);
                    setAppLockPasswordInput('');
                    setAppLockPinInput('');
                    setAppLockPhoneInput('');
                    setAppLockError(null);
                  } catch {
                    setAppLockError('Incorrect account password. Please try again.');
                  } finally {
                    setAppLockBusy(false);
                  }
                }}
                className="space-y-2.5"
              >
                <input
                  type="password"
                  value={appLockPasswordInput}
                  onChange={(e) => {
                    setAppLockPasswordInput(e.target.value);
                    setAppLockError(null);
                  }}
                  placeholder="Enter account password"
                  aria-label="Account password"
                  className="w-full h-11 px-4 rounded-2xl bg-[#111B21] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
                <button
                  type="submit"
                  disabled={appLockBusy}
                  className="w-full py-2.5 rounded-full bg-[#25D366] text-[#0B141A] font-semibold text-xs hover:bg-[#20bd5a] transition-colors disabled:opacity-50"
                >
                  {appLockBusy ? 'Verifying...' : 'Unlock with Account Password'}
                </button>
              </form>
            )}

          {authUser?.providerData.some((p) => p.providerId === 'google.com') &&
            (showAppLockPassword || !settings.privacy.appLockPinHash) && (
              <button
                type="button"
                disabled={appLockBusy}
                onClick={async () => {
                  setAppLockBusy(true);
                  setAppLockError(null);
                  try {
                    await reauthenticateWithPopup(authUser, new GoogleAuthProvider());
                    setAppLocked(false);
                    setAppLockPasswordInput('');
                    setAppLockPinInput('');
                    setAppLockPhoneInput('');
                    setAppLockError(null);
                  } catch (err) {
                    setAppLockError(
                      err instanceof Error
                        ? err.message
                        : 'Google verification failed or was cancelled.'
                    );
                  } finally {
                    setAppLockBusy(false);
                  }
                }}
                className="w-full py-2.5 px-4 rounded-full bg-[#202C33] border border-[#2A3942] text-[#E9EDEF] font-semibold text-xs flex items-center justify-center gap-2 hover:bg-[#2A3942] transition-colors disabled:opacity-50"
              >
                <span>{appLockBusy ? 'Verifying with Google...' : 'Unlock with Google Sign-In'}</span>
              </button>
            )}

          {!authUser?.email && !settings.privacy.appLockPinHash && (authUser?.phoneNumber || profile.phone) && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAppLockBusy(true);
                setAppLockError(null);
                try {
                  await verifySensitiveActionAuth({
                    uid: authUser.uid,
                    method: 'phone',
                    secret: appLockPhoneInput,
                    expectedPhone: profile.phone,
                  });
                  setAppLocked(false);
                  setAppLockPhoneInput('');
                  setAppLockError(null);
                } catch (err) {
                  setAppLockError(
                    err instanceof Error ? err.message : 'Unable to confirm linked phone number.'
                  );
                } finally {
                  setAppLockBusy(false);
                }
              }}
              className="space-y-2.5"
            >
              <input
                type="tel"
                value={appLockPhoneInput}
                onChange={(e) => {
                  setAppLockPhoneInput(e.target.value);
                  setAppLockError(null);
                }}
                placeholder="Confirm linked phone number"
                aria-label="Linked phone number"
                className="w-full h-11 px-4 rounded-2xl bg-[#111B21] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
              <button
                type="submit"
                disabled={appLockBusy}
                className="w-full py-2.5 rounded-full bg-[#25D366] text-[#0B141A] font-semibold text-xs hover:bg-[#20bd5a] transition-colors disabled:opacity-50"
              >
                {appLockBusy ? 'Verifying...' : 'Confirm Phone & Unlock'}
              </button>
            </form>
          )}

          {authUser?.email && settings.privacy.appLockPinHash && (
            <button
              type="button"
              onClick={() => {
                setShowAppLockPassword((prev) => !prev);
                setAppLockError(null);
              }}
              className="text-xs text-[#25D366] hover:underline"
            >
              {showAppLockPassword ? 'Use PIN instead' : 'Forgot PIN? Use account password'}
            </button>
          )}

          {appLockError && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
              {appLockError}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleLogout()}
          className="mt-5 text-xs text-[#8696A0] hover:text-[#E9EDEF] transition-colors"
        >
          Log out
        </button>
        </div>
        </div>
        {showSplashOverlay && (
          <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
        )}
      </>
    );
  }

  const activeAnimationPage: AnimationPageScope =
    surface === 'settings'
      ? 'settings'
      : surface === 'profile'
        ? 'profile'
        : activeTab === 'updates'
          ? 'updates'
          : activeTab === 'discover'
            ? 'discover'
            : activeTab === 'communities'
              ? 'communities'
              : 'chats';
  const hasMainDynamicBg = hasActiveDynamicBackground(animationConfig, activeAnimationPage);

  const renderLeftPaneContent = () => {
    if (surface === 'profile') {
      return (
        <ProfileView
          profile={profile}
          isVerified={isVerifiedUser}
          isOfficialAdmin={isOfficialAdminUid(authUser.uid)}
          officialAdminTitle={officialAdminMeta.titleText}
          discoverProfile={discoverProfile}
          blockedUids={blockedUids}
          blockedByPeerUids={blockedByPeerUids}
          conversations={conversations}
          onUpdateProfile={handleUpdateProfileFirestore}
          onUpdateDiscoverPrivacy={async (patch) => {
            if (!authUser) return;
            await updateDiscoverPrivacySettings(authUser.uid, patch);
            setDiscoverProfile((prev) => (prev ? { ...prev, ...patch } : prev));
          }}
          onShareToChat={async (cid, text) => {
            await handleSendMessage(cid, text, { type: 'text' });
          }}
          onOpenQrConnect={() => setQrModalState({ open: true, tab: 'my', rawQr: null })}
          onOpenNameDrop={() => setNameDropModalState({ open: true, token: null })}
          onOpenSettings={() => nav.navigate({ surface: 'settings', settingsCategory: null })}
          onOpenPublicProfile={(targetUid) => setPublicProfileModalTarget({ uid: targetUid })}
          onBack={() => nav.goBack()}
          customBadges={customBadges}
          myBadgeIds={myBadgeIds}
          profileVisitors={settings.privacy.allowProfileVisitors !== false ? profileVisitors : []}
          onClearVisitor={async (visitorUid) => {
            if (!authUser) return;
            await deleteProfileVisitor(authUser.uid, visitorUid);
          }}
          onOpenPersonalSanctuary={(tab) =>
            setSanctuaryModal({ open: true, tab: tab || 'scrapbook' })
          }
          onOpenExpansionHub={(tab) =>
            setExpansionModal({ open: true, tab: tab || 'hub' })
          }
          isVip={Boolean(
            billingStatus?.subscription?.vipBadge &&
              isSubscriptionActiveWithBlueBadge(billingStatus?.subscription, nowTickMs)
          )}
          activePlanId={
            isSubscriptionActive(billingStatus?.subscription, nowTickMs)
              ? billingStatus?.subscription?.planId
              : 'free'
          }
          activePlanName={
            isSubscriptionActive(billingStatus?.subscription, nowTickMs)
              ? billingStatus?.activePlanTier?.name
              : undefined
          }
          blueVerified={isSubscriptionActiveWithBlueBadge(billingStatus?.subscription, nowTickMs)}
          planExpiresAtMs={billingStatus?.subscription?.expiresAtMs}
          onOpenSubscription={() =>
            nav.navigate({ surface: 'settings', settingsCategory: 'subscription' })
          }
          onOpenBlueBadgePurchase={() =>
            setBlueBadgePurchaseModal({
              open: true,
              initialPlan: billingStatus?.subscription?.planId === 'vip' ? 'vip' : 'paid',
            })
          }
        />
      );
    }

    if (surface === 'settings') {
      return (
        <Suspense fallback={fullScreenFallback}>
        <SettingsView
          uid={authUser.uid}
          profile={profile}
          isVerified={isVerifiedUser}
          isAdminUser={isAdminUser}
          isOfficialAdmin={isOfficialAdminUid(authUser.uid)}
          officialAdminTitle={officialAdminMeta.titleText}
          settings={settings}
          devices={devices}
          blockedUsers={blockedUsers}
          contacts={savedContacts}
          realStorageStats={realStorageStats}
          installPromptAvailable={pwa.hasNativePrompt}
          isAppInstalled={pwa.isInstalled}
          installSubtitle={pwa.installSubtitle}
          platformBadge={pwa.platformBadge}
          onTriggerInstall={handleTriggerInstall}
          onExportBackup={handleExportBackup}
          onArchiveAllChats={async () => {
            if (!authUser) return;
            await archiveAllChatsForUser(authUser.uid, conversations, userChatEntries, true);
          }}
          onClearAllChats={async () => {
            if (!authUser) return;
            setOlderMessagesMap({});
            await clearAllChatsForUser(authUser.uid, conversations, userChatEntries);
          }}
          onDeleteAllChats={async () => {
            if (!authUser) return;
            await deleteAllChatsForUser(authUser.uid, conversations, userChatEntries);
            setActiveChatId(null);
          }}
          nicknamesCount={Object.keys(nicknamesMap).length}
          onClearAllLocalNicknames={handleClearAllLocalNicknames}
          onClearLocalCache={() => {
            if (!authUser) return;
            try {
              const keysToDelete: string[] = [];
              for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (!key) continue;
                if (
                  key.startsWith(`cwf_cached_conversations_${authUser.uid}`) ||
                  key === 'cwf_viewed_statuses'
                ) {
                  keysToDelete.push(key);
                }
              }
              keysToDelete.forEach((k) => localStorage.removeItem(k));
              setCachedConversations([]);
              setViewedStoryContactIds(new Set());
            } catch {
              // ignore storage errors
            }
          }}
          onUnlinkDevice={async (deviceId) => {
            await deleteUserDevice(deviceId);
            setDevices((prev) => prev.filter((d) => d.id !== deviceId));
          }}
          onUpdateSettings={handleUpdateSettingsFirestore}
          onUpdateEmojiStatus={handleUpdateEmojiStatus}
          onUnblockUser={async (blockedUid) => {
            if (!authUser) return;
            await unblockUserInFirestore(authUser.uid, blockedUid);
          }}
          onRemoveContact={async (contactUid) => {
            if (!authUser) return;
            await removeContactFromFirestore(authUser.uid, contactUid);
          }}
          onEnablePushNotifications={async () => {
            if (!authUser) {
              return { message: 'Sign in first to enable notifications.' };
            }
            const res = await setupPushNotificationsForUser(authUser.uid);
            return { message: res.message };
          }}
          discoverPrivacy={discoverProfile?.accountPrivacy || 'public'}
          discoverable={discoverProfile?.discoverable ?? true}
          onUpdateDiscoverPrivacy={async (patch) => {
            if (!authUser) return;
            await updateDiscoverPrivacySettings(authUser.uid, patch);
            setDiscoverProfile((prev) =>
              prev
                ? {
                    ...prev,
                    accountPrivacy: patch.accountPrivacy ?? prev.accountPrivacy,
                    discoverable: patch.discoverable ?? prev.discoverable,
                  }
                : null
            );
          }}
          onOpenProfile={() => nav.navigate({ surface: 'profile', profileMode: 'profile' })}
          onOpenAdmin={openAdmin}
          onLogout={handleLogout}
          onBack={() => nav.goBack()}
          initialCategory={settingsInitialCategory}
          appInfo={appInfo}
          appName={branding.appName || systemConfig.appName}
          appLogoUrl={branding.logoUrl}
          appTagline={branding.tagline}
          bgMusicConfigured={Boolean(systemConfig.bgMusicUrl?.trim() && systemConfig.bgMusicAutoPlay)}
          bgMusicEnabled={userBgMusicEnabled}
          onToggleBgMusic={(val) => void handleToggleUserBgMusic(val)}
          onOpenUpdateHistory={() => setUpdateHistoryOpen(true)}
          unreadUpdateCount={unreadUpdateCount}
          onOpenNotifications={() => setNotificationsModalOpen(true)}
          unreadNotifCount={unreadNotifCount}
          onOpenSupportAi={() => {
            handleSelectChat(SUPPORT_AI_CONTACT_ID);
          }}
          supportAssistantName={aiSupportConfig.assistantName}
          supportAssistantBadge={aiSupportConfig.assistantBadge}
          aiSupportEnabled={aiSupportConfig.aiSupportEnabled}
          onOpenFreeChat={() => setSurface('free-chat')}
          freeChatEnabled={freeChatConfig.freeChatEnabled}
          dataSaverAllowed={freeChatConfig.dataSaverAllowed}
          onOpenExperienceCenter={() => setExperienceCenterOpen(true)}
          experienceCenterEnabled
          chatCustomization={userExperiencePrefs.chatCustomization}
          onUpdateChatCustomization={async (nextCustomization) => {
            await handleSaveUserExperiencePatch({ chatCustomization: nextCustomization });
          }}
          presenceStatus={presenceStatus}
          onUpdatePresenceStatus={handleUpdatePresenceStatus}
          companionPrivacy={userExperiencePrefs.companionPrivacy || DEFAULT_COMPANION_PRIVACY}
          onUpdateCompanionPrivacy={async (nextPrivacy: CompanionPrivacyConfig) => {
            await handleSaveUserExperiencePatch({ companionPrivacy: nextPrivacy });
          }}
          translatorPrefs={userExperiencePrefs.translatorPrefs || { preferredLanguage: 'en', autoShowOriginal: true }}
          onUpdateTranslatorPrefs={async (nextTranslator) => {
            await handleSaveUserExperiencePatch({
              translatorPrefs: {
                preferredLanguage: nextTranslator.preferredLanguage,
                autoShowOriginal: nextTranslator.autoShowOriginal ?? true,
              },
            });
          }}
          vaultConfig={userExperiencePrefs.vaultConfig || DEFAULT_PRIVATE_VAULT_CONFIG}
          onOpenVaultPinSetup={() => setVaultModalState({ open: true, mode: 'setup' })}
          onLockAllVaultChats={() => setUnlockedVaultChatIds(new Set())}
          livePresenceAllowed={
            canUseFeature(featureFlags, 'nextgen', 'livePresence', {
              isAdmin: isAdminUser,
              isVerified: isVerifiedUser,
            }).allowed
          }
          aiCompanionAllowed={
            canUseFeature(featureFlags, 'nextgen', 'aiCompanion', {
              isAdmin: isAdminUser,
              isVerified: isVerifiedUser,
            }).allowed
          }
          translatorAllowed={
            canUseFeature(featureFlags, 'nextgen', 'messageTranslator', {
              isAdmin: isAdminUser,
              isVerified: isVerifiedUser,
            }).allowed
          }
          vaultAllowed={
            canUseFeature(featureFlags, 'nextgen', 'privateChatVault', {
              isAdmin: isAdminUser,
              isVerified: isVerifiedUser,
            }).allowed
          }
          onOpenPersonalSanctuary={(tab) =>
            setSanctuaryModal({ open: true, tab: tab || 'scrapbook' })
          }
          onOpenExpansionHub={() =>
            setExpansionModal({ open: true, tab: 'hub' })
          }
          onOpenNexusBank={() => setNexusBankOpen(true)}
          onOpenMarketplace={() => {
            setMarketplaceLaunchTarget({ view: 'tab', tab: 'home' });
            setMarketplaceOpen(true);
          }}
          billingStatus={billingStatus}
          billingLoading={billingLoading}
          billingError={billingError}
          onRefreshBilling={refreshBillingStatus}
          onOpenBlueBadgePurchase={(initialPlan) =>
            setBlueBadgePurchaseModal({
              open: true,
              initialPlan: initialPlan && initialPlan !== 'free' ? initialPlan : 'blue_badge',
            })
          }
          onOpenShareApp={() => setShareAppModalOpen(true)}
          onOpenNameDrop={() => setNameDropModalState({ open: true, token: null })}
          onOpenGamesHub={() => setGamesHubState({ open: true })}
          authorizedChatSummaries={
            conversations
              .filter(
                (c) =>
                  c.id !== META_AI_CONTACT_ID &&
                  c.id !== SUPPORT_AI_CONTACT_ID &&
                  !userChatEntries[c.id]?.deletedAtMs
              )
              .map<AuthorizedChatSummary>((c) => {
                const ownMsgs = (c.messages || [])
                  .filter(
                    (m) =>
                      (m.isMe || m.senderId === authUser.uid) &&
                      typeof m.text === 'string' &&
                      m.text.trim().length > 1
                  )
                  .slice(-10)
                  .map((m) => ({
                    text: m.text.trim().slice(0, 260),
                    createdAtMs: Number(m.createdAtMs) || Date.now(),
                  }));
                return {
                  chatId: c.id,
                  title: c.name || 'Conversation',
                  isGroup: Boolean(c.isGroup),
                  recentOwnMessages: ownMsgs,
                };
              })
              .filter((s) => s.recentOwnMessages.length > 0)
          }
          screenTimeGlobal={wellbeing.screenTimeGlobal}
          screenTimePrefs={wellbeing.screenTimePrefs}
          screenTimeAdminOverride={wellbeing.screenTimeAdminOverride}
          screenTimeUsageRecord={wellbeing.screenTimeUsageRecord}
          screenTimeUsedSeconds={wellbeing.screenTimeUsedSeconds}
          sleepGlobal={wellbeing.sleepGlobal}
          sleepPrefs={wellbeing.sleepPrefs}
          sleepAdminOverride={wellbeing.sleepAdminOverride}
          onToggleManualSleep={wellbeing.toggleManualSleepMode}
        />
        </Suspense>
      );
    }

    if (surface === 'free-chat') {
      return (
        <Suspense fallback={fullScreenFallback}>
        <NexusFreeChatView
          profile={profile}
          authUid={authUser.uid}
          isOnline={isOnlineNetwork}
          appSettings={settings}
          freeChatConfig={freeChatConfig}
          onUpdateAppSettings={handleUpdateSettingsFirestore}
          onPendingCountChange={setFreeChatPendingCount}
          onBack={() => nav.goBack()}
        />
        </Suspense>
      );
    }

    switch (activeTab) {
      case 'chats': {
        const lastMetaMsg = metaAiMessages[metaAiMessages.length - 1];
        const metaAiLastTime = lastMetaMsg
          ? new Date(lastMetaMsg.createdAtMs).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })
          : undefined;
        return (
          <ChatsView
            conversations={conversations}
            activeChatId={activeChatId}
            currentUid={authUser.uid}
            nicknamesMap={nicknamesMap}
            isOnlineNetwork={isOnlineNetwork}
            pendingCount={pendingQueue.length}
            connectivityMode={connectivityMode}
            lastSyncAtMs={lastSyncAtMs}
            unlimitedChatState={{
              status: unlimitedChatEval.status,
              remainingFormatted: unlimitedChatEval.remainingFormatted,
              enabled: globalUnlimitedConfig.enabled || Boolean(myUserChatAccess?.enabled),
            }}
            featureFlags={featureFlags}
            branding={branding}
            compactDensity={settings.appearance.compactDensity}
            language={settings.appearance.language}
            isAdminUser={isAdminUser}
            isVerifiedUser={isVerifiedUser}
            isOfficialAdminUid={isOfficialAdminUid}
            officialAdminTitle={officialAdminMeta.titleText}
            onSelectChat={handleSelectChat}
            onTogglePin={handleTogglePinChat}
            onToggleMute={handleToggleMuteChat}
            onToggleArchive={handleToggleArchiveChat}
            onToggleFavorite={handleToggleFavoriteChat}
            onToggleMarkUnread={handleToggleMarkUnreadChat}
            onClearChat={handleClearChat}
            onDeleteChat={handleDeleteChat}
            onToggleBlock={async (conv) => {
              if (conv.isGroup || !conv.peerUid) return;
              if (conv.isBlocked) {
                await unblockUserInFirestore(authUser.uid, conv.peerUid);
              } else {
                await blockUserInFirestore({
                  blockerUid: authUser.uid,
                  blockedUid: conv.peerUid,
                  blockedName: conv.name,
                  blockedUsername: conv.peerUsername || '@user',
                });
              }
            }}
            isContactUid={(uid) => contactUids.has(uid)}
            onDeleteContact={async (uid) => {
              await removeContactFromFirestore(authUser.uid, uid);
            }}
            onViewProfile={(conv) => {
              if (conv.isGroup) {
                setGroupInfoModalChatId(conv.id);
                return;
              }
              const targetUid = conv.peerUid || conv.id;
              const cleanUser = conv.peerUsername
                ? conv.peerUsername.replace(/^@/, '')
                : conv.name.toLowerCase().replace(/\s+/g, '.');
              const perms = peerPrivacyMap[targetUid];
              setViewedUserProfile({
                uid: targetUid,
                fullName: conv.name,
                username: conv.peerUsername || `@${cleanUser}`,
                usernameLower: cleanUser.toLowerCase(),
                verified: Boolean(effectivePeerVerifiedMap[targetUid] || conv.verified),
                avatarUrl: perms?.canSeeProfilePhoto === false ? undefined : conv.avatar,
                avatarColor: conv.avatarColor,
                about: perms?.canSeeAbout === false ? '' : conv.about || '',
                online: perms?.canSeeLastSeen === false ? false : Boolean(conv.isOnline),
                lastSeenText:
                  perms?.canSeeLastSeen === false
                    ? ''
                    : conv.isOnline
                      ? 'online'
                      : conv.lastSeen || '',
                createdAtText: 'Connected friend',
                profileComplete: true,
              });
              void fetchPublicUserProfile(targetUid, settings.privacy.lastSeen)
                .then((fresh) => {
                  if (fresh) setViewedUserProfile(fresh);
                })
                .catch(() => {});
            }}
            readReceiptsEnabled={settings.privacy.readReceipts}
            onOpenCamera={() => setCameraOpen(true)}
            onOpenSettings={() => {
              nav.navigate({ surface: 'settings', settingsCategory: null });
            }}
            onOpenProfile={() => nav.navigate({ surface: 'profile', profileMode: 'profile' })}
            onOpenNewGroup={() => setNewChatModal({ open: true, mode: 'group' })}
            onOpenStarred={() => setStarredOpen(true)}
            onOpenAdmin={openAdmin}
            onOpenQrConnect={() => setQrModalState({ open: true, tab: 'my', rawQr: null })}
            onOpenNameDrop={() => setNameDropModalState({ open: true, token: null })}
            onOpenNewChatModal={() => setNewChatModal({ open: true, mode: 'chat' })}
            onLogout={handleLogout}
            metaAiLastMessage={
              lastMetaMsg ? lastMetaMsg.text.replace(/\s+/g, ' ').slice(0, 72) : undefined
            }
            metaAiLastTime={metaAiLastTime}
            metaAiDeleted={isMetaAiDeleted}
            metaAiConfig={metaAiFriendConfig}
            onClearMetaAi={handleClearMetaAiHistory}
            onDeleteMetaAi={handleDeleteMetaAiChat}
            aiSupportEnabled={aiSupportConfig.aiSupportEnabled}
            supportAiName={aiSupportConfig.assistantName}
            supportAiBadge={aiSupportConfig.assistantBadge}
            supportAiLastMessage={supportConversation?.lastMessageText}
            supportAiLastTime={
              supportConversation?.updatedAtMs
                ? new Date(supportConversation.updatedAtMs).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : undefined
            }
            systemConfig={systemConfig}
            announcements={announcements}
            bgMusicActive={Boolean(systemConfig.bgMusicUrl?.trim() && systemConfig.bgMusicAutoPlay)}
            bgMusicEnabled={userBgMusicEnabled}
            onToggleBgMusic={() => void handleToggleUserBgMusic()}
            dynamicUiConfig={dynamicUiConfig}
            dynamicUiItems={dynamicUiItems}
            customFeatures={customFeatures}
            onTriggerDynamicAction={handleTriggerDynamicAction}
            onOpenNotifications={() => setNotificationsModalOpen(true)}
            unreadNotifCount={unreadNotifCount}
            hasDynamicBackground={hasMainDynamicBg}
            freeChatEnabled={freeChatConfig.freeChatEnabled}
            dataSaverEnabled={Boolean(settings.storage.dataSaverEnabled)}
            freeChatPendingCount={freeChatPendingCount}
            onOpenFreeChat={() => setSurface('free-chat')}
            onOpenGamesHub={() => setGamesHubState({ open: true })}
            onOpenNexusBank={() => setNexusBankOpen(true)}
            onOpenMarketplace={() => {
              setMarketplaceLaunchTarget({ view: 'tab', tab: 'home' });
              setMarketplaceOpen(true);
            }}
            onOpenMusic={() => setOpenAudiusHub(true)}
            onOpenMail={() => setMailOpen(true)}
            onOpenSuperApp={() => setSuperAppOpen(true)}
            onOpenSmartMatch={() => setSmartMatchOpen(true)}
            onOpen3DStudio={() => setStudio3DOpen(true)}
            onOpenDownloadCenter={handleTriggerInstall}
            onOpenShareApp={() => setShareAppModalOpen(true)}
            pendingGameInvitesCount={incomingGameInvites.length}
            lockedChatIds={new Set(userExperiencePrefs.vaultConfig?.lockedChatIds || [])}
            unlockedVaultChatIds={unlockedVaultChatIds}
            onOpenScheduledMessages={
              canUseFeature(featureFlags, 'nextgen', 'scheduledMessages', {
                isAdmin: isAdminUser,
                isVerified: isVerifiedUser,
              }).allowed
                ? () => setGlobalScheduledModalOpen(true)
                : undefined
            }
            onOpenVaultSettings={
              canUseFeature(featureFlags, 'nextgen', 'privateChatVault', {
                isAdmin: isAdminUser,
                isVerified: isVerifiedUser,
              }).allowed
                ? () => setVaultModalState({ open: true, mode: 'setup' })
                : undefined
            }
            onOpenFriendshipHub={(conv) => {
              if (conv.isGroup || !conv.peerUid) return;
              setFriendshipHubTarget({
                peerUid: conv.peerUid,
                peerName: conv.name,
                peerAvatarUrl: conv.avatar,
                peerAvatarColor: conv.avatarColor,
                peerOnline: conv.isOnline,
                tab: 'overview',
              });
            }}
            onOpenPersonalSanctuary={(tab) =>
              setSanctuaryModal({ open: true, tab: tab || 'scrapbook' })
            }
            onOpenExpansionHub={() =>
              setExpansionModal({ open: true, tab: 'hub' })
            }
            expansionEnabled={expansionConfig.masterEnabled}
            friendMoods={friendMoods}
            statuses={statuses}
            currentProfile={profile}
            onMarkViewed={(contactId) => {
              setViewedStoryContactIds((prev) => {
                const next = new Set(prev);
                next.add(contactId);
                try {
                  localStorage.setItem('cwf_viewed_statuses', JSON.stringify(Array.from(next)));
                } catch {
                  // ignore
                }
                return next;
              });
            }}
            onMarkViewedItem={(storyId, contactId) => {
              setViewedStoryContactIds((prev) => {
                const next = new Set(prev);
                next.add(contactId);
                try {
                  localStorage.setItem('cwf_viewed_statuses', JSON.stringify(Array.from(next)));
                } catch {
                  // ignore
                }
                return next;
              });
              if (authUser && contactId !== 'my_status') {
                void recordStoryView({
                  storyId,
                  viewer: { ...profile, uid: authUser.uid },
                });
              }
            }}
            onReactStory={async (storyId, emoji) => {
              if (!authUser) return;
              await toggleStoryReaction({ storyId, emoji, uid: authUser.uid });
            }}
            onReplyToStatus={handleReplyToStatus}
            onDeleteStatusItem={handleDeleteStatusItem}
            onToggleMuteStoryUser={async (targetUid, mute) => {
              if (!authUser) return;
              const nextMuted = mute
                ? Array.from(new Set([...userStoryPrefs.mutedStoryUids, targetUid]))
                : userStoryPrefs.mutedStoryUids.filter((id) => id !== targetUid);
              await saveUserStoryPrefs({
                uid: authUser.uid,
                closeFriendIds: userStoryPrefs.closeFriendIds,
                mutedStoryUids: nextMuted,
              });
            }}
            onReportTarget={(target) => setReportModalTarget(target)}
            onOpenPublicProfile={(uid) => setPublicProfileModalTarget({ uid })}
            onOpenUpdatesTab={() => setActiveTab('updates')}
            peerVipMap={activePublicPlanBadges}
          />
        );
      }
      case 'updates':
        return (
          <UpdatesView
            statuses={statuses}
            profile={profile}
            contacts={savedContacts}
            friendsList={storyFriendsList}
            storyPrefs={userStoryPrefs}
            defaultPrivacy={settings.privacy.status}
            featureFlags={featureFlags}
            isAdminUser={isAdminUser}
            isVerifiedUser={isVerifiedUser}
            onAddStatus={handlePublishStory}
            onDeleteStatusItem={handleDeleteStatusItem}
            onSaveCloseFriends={async (ids) => {
              if (!authUser) return;
              await saveUserStoryPrefs({
                uid: authUser.uid,
                closeFriendIds: ids,
                mutedStoryUids: userStoryPrefs.mutedStoryUids,
              });
            }}
            onToggleMuteStoryUser={async (targetUid, mute) => {
              if (!authUser) return;
              const nextMuted = mute
                ? Array.from(new Set([...userStoryPrefs.mutedStoryUids, targetUid]))
                : userStoryPrefs.mutedStoryUids.filter((id) => id !== targetUid);
              await saveUserStoryPrefs({
                uid: authUser.uid,
                closeFriendIds: userStoryPrefs.closeFriendIds,
                mutedStoryUids: nextMuted,
              });
            }}
            onReplyToStatus={handleReplyToStatus}
            onMarkViewed={(contactId) => {
              setViewedStoryContactIds((prev) => {
                const next = new Set(prev);
                next.add(contactId);
                try {
                  localStorage.setItem('cwf_viewed_statuses', JSON.stringify(Array.from(next)));
                } catch {
                  // ignore
                }
                return next;
              });
            }}
            onMarkViewedItem={(storyId, contactId) => {
              setViewedStoryContactIds((prev) => {
                const next = new Set(prev);
                next.add(contactId);
                try {
                  localStorage.setItem('cwf_viewed_statuses', JSON.stringify(Array.from(next)));
                } catch {
                  // ignore
                }
                return next;
              });
              if (authUser && contactId !== 'my_status') {
                void recordStoryView({
                  storyId,
                  viewer: { ...profile, uid: authUser.uid },
                });
              }
            }}
            onReactStory={async (storyId, emoji) => {
              if (!authUser) return;
              await toggleStoryReaction({ storyId, emoji, uid: authUser.uid });
            }}
            onReportTarget={(target) => setReportModalTarget(target)}
            onOpenPublicProfile={(uid) => setPublicProfileModalTarget({ uid })}
            onOpenCamera={() => setCameraOpen(true)}
            onOpenSettings={() => setSurface('settings')}
            onOpenProfile={() => setSurface('profile')}
            onOpenNewGroup={() => setNewChatModal({ open: true, mode: 'group' })}
            onOpenStarred={() => setStarredOpen(true)}
            onOpenQrConnect={() => setQrModalState({ open: true, tab: 'my', rawQr: null })}
            onOpenAdmin={openAdmin}
            onLogout={handleLogout}
          />
        );
      case 'communities':
        return (
          <CommunitiesView
            communities={communities}
            featureFlags={featureFlags}
            isAdminUser={isAdminUser}
            isVerifiedUser={isVerifiedUser}
            onCreateCommunity={(name, description, initialGroupName) => {
              if (!authUser) return;
              void createCommunityInFirestore({
                uid: authUser.uid,
                name,
                description,
                initialGroupName,
              });
            }}
            onToggleJoinCommunity={(communityId) => {
              if (!authUser) return;
              void toggleJoinCommunityInFirestore(communityId, authUser.uid);
            }}
            onOpenGroupChat={handleOpenGroupFromCommunity}
            onOpenSettings={() => setSurface('settings')}
            onOpenProfile={() => setSurface('profile')}
            onOpenNewGroup={() => setNewChatModal({ open: true, mode: 'group' })}
            onOpenStarred={() => setStarredOpen(true)}
            onOpenAdmin={openAdmin}
            onOpenQrConnect={() => setQrModalState({ open: true, tab: 'my', rawQr: null })}
            onLogout={handleLogout}
            hasDynamicBackground={hasMainDynamicBg}
          />
        );
      case 'calls':
        return (
          <CallsView
            calls={calls}
            conversations={conversations}
            nicknamesMap={nicknamesMap}
            featureFlags={featureFlags}
            isAdminUser={isAdminUser}
            isVerifiedUser={isVerifiedUser}
            onStartCall={handleStartCall}
            onClearCalls={() => {
              if (authUser) {
                void clearCallLogsInFirestore(authUser.uid);
              } else {
                setCalls([]);
              }
            }}
            onOpenSettings={() => setSurface('settings')}
            onOpenProfile={() => setSurface('profile')}
            onOpenNewGroup={() => setNewChatModal({ open: true, mode: 'group' })}
            onOpenStarred={() => setStarredOpen(true)}
            onOpenAdmin={openAdmin}
            onOpenQrConnect={() => setQrModalState({ open: true, tab: 'my', rawQr: null })}
            onLogout={handleLogout}
          />
        );
      case 'discover':
      case 'tiktok':
        return null;
    }
  };

  const discoverGate = canUseFeature(featureFlags, 'social', 'discover', {
    isAdmin: isAdminUser,
    isVerified: isVerifiedUser,
  });
  const isDiscoverGloballyDisabled =
    systemConfig.enableDiscoverTab === false ||
    branding.enabledModules.discover === false ||
    !discoverGate.allowed;
  const discoverRestrictedReason = isDiscoverGloballyDisabled
    ? discoverGate.reason || 'Nexus Discover is currently disabled by your platform administrator.'
    : undefined;

  const isDiscoverActive = surface === 'main' && activeTab === 'discover';
  const isTikTokActive = surface === 'main' && activeTab === 'tiktok';
  const isMetaAiActive = activeChatId === META_AI_CONTACT_ID;
  const isSupportAiActive = activeChatId === SUPPORT_AI_CONTACT_ID;
  const showMobileThread =
    surface === 'main' &&
    activeTab === 'chats' &&
    (Boolean(activeConversation) || isMetaAiActive || isSupportAiActive);

  return (
    <MarketplaceIdentityActionProvider
      value={{
        openBuyerProfile: (user) =>
          setBuyerProfileModalState({ open: true, target: user }),
        openSellerStore: (sellerId) => {
          setMarketplaceLaunchTarget({ view: 'store', sellerId });
          setMarketplaceOpen(true);
        },
        openMarketplaceProduct: (productId) => {
          setMarketplaceLaunchTarget({ view: 'product', productId });
          setMarketplaceOpen(true);
        },
        openMarketplace: (target) => {
          setMarketplaceLaunchTarget(target || { view: 'tab', tab: 'home' });
          setMarketplaceOpen(true);
        },
        startMarketplaceChat: (peer) => {
          void handleStartChatWithDiscoveredUser({
            uid: peer.uid,
            fullName: peer.name,
            username:
              peer.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'member',
            usernameLower:
              peer.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'member',
            avatarColor: '#25D366',
            about: peer.contextText || 'NEXUS Marketplace',
            online: false,
            profileComplete: true,
            lastSeenText: '',
            createdAtText: '',
          });
        },
      }}
    >
    <SeasonalAnimationProvider config={effectiveSeasonalConfig}>
    <div
      style={vvHeight ? { height: `${vvHeight}px` } : undefined}
      className="h-dvh w-full max-w-full bg-white dark:bg-[#0B141A] text-slate-900 dark:text-[#E9EDEF] flex flex-col overflow-hidden overflow-x-hidden relative"
    >
      {gmpQuotaBanner}
      <div className="flex-1 min-h-0 w-full max-w-full flex overflow-hidden overflow-x-hidden relative">
      <DynamicAnimationLayer config={animationConfig} activePage={activeAnimationPage} />
      <SeasonalOverlayLayer config={effectiveSeasonalConfig} className="fixed inset-0 z-[35]" />
      {quotaWarningMsg && (
        <div
          role="status"
          className="fixed top-[max(0.75rem,env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-[90] w-[min(92vw,28rem)] px-3.5 py-2.5 rounded-2xl bg-amber-500/95 text-slate-950 text-xs font-medium shadow-xl flex items-center justify-between gap-2"
        >
          <span className="leading-snug">{quotaWarningMsg}</span>
          <button
            type="button"
            onClick={() => setQuotaWarningMsg(null)}
            aria-label="Dismiss notice"
            className="p-1 rounded-full hover:bg-black/10 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <audio ref={bgAudioRef} loop preload="auto" className="hidden" />
      {/* FULL-WORKSPACE NEXUS DISCOVER MODE */}
      {isDiscoverActive ? (
        <div
          key="tab-discover"
          className={`relative z-10 ${
            ANIMATION_SYSTEM_CONTROL.animationsEnabled &&
            ANIMATION_SYSTEM_CONTROL.tabTransitionsEnabled
              ? 'animate-tab-enter'
              : ''
          } flex-1 flex flex-col h-full min-w-0 w-full max-w-full overflow-x-hidden ${
            hasMainDynamicBg ? 'bg-[#0B141A]/94' : 'bg-[#0B141A]'
          }`}
        >
          <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
            <Suspense fallback={fullScreenFallback}>
            <DiscoverView
              isAdminUser={isAdminUser}
              hasDynamicBackground={hasMainDynamicBg}
              peerVerifiedMap={effectivePeerVerifiedMap}
              currentUser={{
                uid: authUser.uid,
                name: profile.name,
                username: profile.username,
                avatar: profile.avatar,
                avatarColor: profile.avatarColor,
                verified: isVerifiedUser,
              }}
              moduleConfig={discoverModuleConfig}
              communities={communities}
              contacts={savedContacts}
              conversations={conversations}
              blockedUids={blockedUids}
              blockedByPeerUids={blockedByPeerUids}
              incomingRequests={incomingFollowRequests}
              discoverRestrictedReason={discoverRestrictedReason}
              onOpenPublicProfile={(uid, initial) =>
                setPublicProfileModalTarget({ uid, initial })
              }
              onMessageUser={(prof) => {
                void handleStartChatWithDiscoveredUser({
                  uid: prof.uid,
                  fullName: prof.fullName,
                  username: prof.username,
                  usernameLower: prof.usernameLower,
                  avatarUrl: prof.avatarUrl,
                  avatarColor: prof.avatarColor,
                  about: prof.about,
                  verified: prof.verified,
                  online: Boolean(prof.online),
                  lastSeenText: prof.lastSeenText || '',
                  createdAtText: 'Nexus Discover',
                  profileComplete: true,
                });
              }}
              onSharePostToChat={async (post: DiscoverPost, convId: string) => {
                const target = conversations.find((c) => c.id === convId);
                if (!target) return;
                const snippet = post.caption
                  ? `"${post.caption.slice(0, 140)}${post.caption.length > 140 ? '...' : ''}"`
                  : 'Shared a photo post';
                await sendChatMessage({
                  chatId: convId,
                  isGroup: target.isGroup,
                  senderUid: authUser.uid,
                  senderName: profile.name,
                  senderAvatarUrl: profile.avatar,
                  chatName: target.name,
                  recipientUid: target.peerUid,
                  participantIds: target.participantIds || [authUser.uid],
                  text: `Nexus Discover Post by ${post.authorName} (${post.authorUsername}):\n${snippet}`,
                  type: post.mediaUrl ? 'image' : 'text',
                  mediaUrl: post.mediaUrl,
                });
                nav.navigate({ surface: 'main', tab: 'chats', chatId: convId });
              }}
              onShareVideoToChat={async (video: DiscoverVideo, convId: string) => {
                const target = conversations.find((c) => c.id === convId);
                if (!target) return;
                const captionText = video.caption
                  ? `\n"${video.caption.slice(0, 140)}"`
                  : '';
                await sendChatMessage({
                  chatId: convId,
                  isGroup: target.isGroup,
                  senderUid: authUser.uid,
                  senderName: profile.name,
                  senderAvatarUrl: profile.avatar,
                  chatName: target.name,
                  recipientUid: target.peerUid,
                  participantIds: target.participantIds || [authUser.uid],
                  text: `Nexus Discover Video by ${video.authorName} (${video.authorUsername}) [${video.category}]:${captionText}\n${video.videoUrl}`,
                  type: 'video',
                  mediaUrl: video.videoUrl,
                });
                nav.navigate({ surface: 'main', tab: 'chats', chatId: convId });
              }}
              onShareTrackToChat={async (track: SpotifyTrackAttachment, convId: string) => {
                const target = conversations.find((c) => c.id === convId);
                if (!target) return;
                await sendChatMessage({
                  chatId: convId,
                  isGroup: target.isGroup,
                  senderUid: authUser.uid,
                  senderName: profile.name,
                  senderAvatarUrl: profile.avatar,
                  chatName: target.name,
                  recipientUid: target.peerUid,
                  participantIds: target.participantIds || [authUser.uid],
                  text: `🎵 Spotify Track: ${track.trackName} — ${track.artistName}\n${track.spotifyUrl}`,
                  type: 'text',
                });
                nav.navigate({ surface: 'main', tab: 'chats', chatId: convId });
              }}
              onShareLocationToChat={async (loc, convId) => {
                const target = conversations.find((c) => c.id === convId);
                if (!target) return;
                await sendChatMessage({
                  chatId: convId,
                  isGroup: target.isGroup,
                  senderUid: authUser.uid,
                  senderName: profile.name,
                  senderAvatarUrl: profile.avatar,
                  chatName: target.name,
                  recipientUid: target.peerUid,
                  participantIds: target.participantIds || [authUser.uid],
                  text: loc.label || `Shared Location (${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)})`,
                  type: 'location',
                  locationData: loc,
                });
                nav.navigate({ surface: 'main', tab: 'chats', chatId: convId });
              }}
              onReportPost={(post) =>
                setReportModalTarget({
                  targetType: 'Post',
                  targetId: post.id,
                  targetAuthorUid: post.authorUid,
                  targetName: `${post.authorUsername}: ${post.caption.slice(0, 48) || 'Photo post'}`,
                  targetPreview: post.caption || undefined,
                })
              }
              onReportVideo={(video) =>
                setReportModalTarget({
                  targetType: 'Reel',
                  targetId: video.id,
                  targetAuthorUid: video.authorUid,
                  targetName: `Reel by ${video.authorUsername}: ${video.caption.slice(0, 48) || video.category}`,
                  targetPreview: video.caption || undefined,
                })
              }
              onReportComment={(comment, parentType, parentId) =>
                setReportModalTarget({
                  targetType: 'Comment',
                  targetId: comment.id,
                  targetParentId: parentId,
                  targetKind: parentType === 'reel' ? 'video' : 'post',
                  targetAuthorUid: comment.authorUid,
                  targetName: `${comment.authorName} (${parentType === 'reel' ? 'Reel' : 'Post'} Comment)`,
                  targetPreview: comment.text,
                })
              }
              onReportAccount={(prof) =>
                setReportModalTarget({
                  targetType: 'User',
                  targetId: prof.uid,
                  targetAuthorUid: prof.uid,
                  targetName: `${prof.fullName} (${prof.username})`,
                  targetPreview: prof.about || undefined,
                })
              }
              onReportCommunity={(com) =>
                setReportModalTarget({
                  targetType: 'Community',
                  targetId: com.id,
                  targetName: com.name,
                })
              }
              onBlockUser={async (uid, name) => {
                await blockUserInFirestore({
                  blockerUid: authUser.uid,
                  blockedUid: uid,
                  blockedName: name || 'User',
                  blockedUsername: '',
                });
              }}
              initialDeepLink={initialDiscoverDeepLink}
              onConsumeDeepLink={() => setInitialDiscoverDeepLink(null)}
              onOpenSettings={() => setSurface('settings')}
              onOpenProfile={() => setSurface('profile')}
              onOpenNewGroup={() => setNewChatModal({ open: true, mode: 'group' })}
              onOpenStarred={() => setStarredOpen(true)}
              onOpenAdmin={openAdmin}
              onOpenQrConnect={() => setQrModalState({ open: true, tab: 'my', rawQr: null })}
            onLogout={handleLogout}
            />
            </Suspense>
          </div>

          <BottomNav
            activeTab={activeTab}
            onSelectTab={(tab) => {
              nav.navigate({ surface: 'main', tab, chatId: null });
            }}
            unreadChatsCount={unreadChatsCount}
            unviewedUpdatesCount={unviewedUpdatesCount}
            missedCallsCount={missedCallsCount}
            enableDiscover={systemConfig.enableDiscoverTab !== false}
            enableTikTok={systemConfig.enableTikTokTab}
            enableCommunities={systemConfig.enableCommunitiesTab}
            featureFlags={featureFlags}
            branding={branding}
            language={settings.appearance.language}
            isAdminUser={isAdminUser}
            isVerifiedUser={isVerifiedUser}
          />
        </div>
      ) : isTikTokActive ? (
        <div
          key="tab-tiktok"
          className={`${
            ANIMATION_SYSTEM_CONTROL.animationsEnabled &&
            ANIMATION_SYSTEM_CONTROL.tabTransitionsEnabled
              ? 'animate-tab-enter '
              : ''
          }flex-1 flex flex-col h-full min-w-0 w-full max-w-full overflow-x-hidden bg-black`}
        >
          <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
            <Suspense fallback={fullScreenFallback}>
            <TikTokView
              videos={videos}
              conversations={conversations}
              featureFlags={featureFlags}
              isAdminUser={isAdminUser}
              isVerifiedUser={isVerifiedUser}
              onToggleLike={(videoId) => {
                const target = videos.find((v) => v.id === videoId);
                if (!target) return;
                const nextLiked = !target.isLiked;
                const nextLikes = Math.max(0, nextLiked ? target.likes + 1 : target.likes - 1);
                if (nextLiked) {
                  localVideoPrefsRef.current.liked.add(videoId);
                } else {
                  localVideoPrefsRef.current.liked.delete(videoId);
                }
                persistLocalVideoPrefs(authUser?.uid);
                setVideos((prev) =>
                  prev.map((v) =>
                    v.id === videoId ? { ...v, isLiked: nextLiked, likes: nextLikes } : v
                  )
                );
                if (firebaseVideoIdsRef.current.has(videoId)) {
                  void updateTikTokVideoEngagementInFirestore(videoId, {
                    likes: nextLikes,
                    shares: target.shares,
                    comments: target.comments,
                  }).catch((err) => console.warn('Failed to update like:', err));
                }
              }}
              onToggleSave={(videoId) => {
                const target = videos.find((v) => v.id === videoId);
                const nextSaved = !target?.isSaved;
                if (nextSaved) {
                  localVideoPrefsRef.current.saved.add(videoId);
                } else {
                  localVideoPrefsRef.current.saved.delete(videoId);
                }
                persistLocalVideoPrefs(authUser?.uid);
                setVideos((prev) =>
                  prev.map((v) => (v.id === videoId ? { ...v, isSaved: nextSaved } : v))
                );
              }}
              onToggleFollow={(videoId) => {
                const target = videos.find((v) => v.id === videoId);
                const nextFollowing = !target?.isFollowing;
                if (nextFollowing) {
                  localVideoPrefsRef.current.following.add(videoId);
                } else {
                  localVideoPrefsRef.current.following.delete(videoId);
                }
                persistLocalVideoPrefs(authUser?.uid);
                setVideos((prev) =>
                  prev.map((v) => (v.id === videoId ? { ...v, isFollowing: nextFollowing } : v))
                );
              }}
              onAddComment={(videoId, text) => {
                const target = videos.find((v) => v.id === videoId);
                if (!target) return;
                const newComment = {
                  id: `cm_${Date.now()}`,
                  author: profile.name,
                  handle: profile.username,
                  avatarColor: profile.avatarColor,
                  text,
                  time: 'Just now',
                  likes: 0,
                };
                const nextComments = [newComment, ...target.comments];
                setVideos((prev) =>
                  prev.map((v) =>
                    v.id === videoId ? { ...v, comments: nextComments } : v
                  )
                );
                if (firebaseVideoIdsRef.current.has(videoId)) {
                  void updateTikTokVideoEngagementInFirestore(videoId, {
                    likes: target.likes,
                    shares: target.shares,
                    comments: nextComments,
                  }).catch((err) => console.warn('Failed to post comment:', err));
                }
              }}
              onShareToChat={handleShareTikTokToChat}
            />
            </Suspense>
          </div>

          <BottomNav
            activeTab={activeTab}
            onSelectTab={(tab) => {
              nav.navigate({ surface: 'main', tab, chatId: null });
            }}
            unreadChatsCount={unreadChatsCount}
            unviewedUpdatesCount={unviewedUpdatesCount}
            missedCallsCount={missedCallsCount}
            enableDiscover={systemConfig.enableDiscoverTab !== false}
            enableTikTok={systemConfig.enableTikTokTab}
            enableCommunities={systemConfig.enableCommunitiesTab}
            featureFlags={featureFlags}
            branding={branding}
            language={settings.appearance.language}
            isAdminUser={isAdminUser}
            isVerifiedUser={isVerifiedUser}
          />
        </div>
      ) : (
        <>
          {/* LEFT PANE */}
          <div
            className={`relative z-10 ${
              showMobileThread ? 'hidden md:flex' : 'flex'
            } w-full max-w-full md:w-[390px] lg:w-[420px] shrink-0 flex-col h-full min-w-0 overflow-x-hidden border-r border-slate-200 dark:border-[#222E35] ${
              hasMainDynamicBg
                ? 'bg-white/94 dark:bg-[#111B21]/94'
                : 'bg-white dark:bg-[#111B21]'
            }`}
          >
            <div
              key={`${surface}_${activeTab}`}
              className={`${
                ANIMATION_SYSTEM_CONTROL.animationsEnabled &&
                ANIMATION_SYSTEM_CONTROL.tabTransitionsEnabled
                  ? 'animate-tab-enter '
                  : ''
              }flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden`}
            >
              <Suspense
                fallback={
                  <div className="h-full w-full flex items-center justify-center bg-white dark:bg-[#111B21]">
                    <NexusLoader compact config={animationConfig.loadingControl} />
                  </div>
                }
              >
                {renderLeftPaneContent()}
              </Suspense>
            </div>

            {surface === 'main' && (
              <BottomNav
                activeTab={activeTab}
                onSelectTab={(tab) => {
                  nav.navigate({ surface: 'main', tab, chatId: null });
                }}
                unreadChatsCount={unreadChatsCount}
                unviewedUpdatesCount={unviewedUpdatesCount}
                missedCallsCount={missedCallsCount}
                enableDiscover={systemConfig.enableDiscoverTab !== false}
                enableTikTok={systemConfig.enableTikTokTab}
                enableCommunities={systemConfig.enableCommunitiesTab}
                featureFlags={featureFlags}
                branding={branding}
                language={settings.appearance.language}
                isAdminUser={isAdminUser}
                isVerifiedUser={isVerifiedUser}
              />
            )}
          </div>

          {/* RIGHT PANE */}
          <div
            className={`relative z-10 ${
              showMobileThread ? 'flex' : 'hidden md:flex'
            } flex-1 flex-col h-full min-w-0 ${
              hasMainDynamicBg
                ? 'bg-slate-50/94 dark:bg-[#0B141A]/94'
                : 'bg-slate-50 dark:bg-[#0B141A]'
            }`}
          >
            {isSupportAiActive ? (
              <Suspense fallback={fullScreenFallback}>
                <SupportAiThreadView
                uid={authUser.uid}
                userName={profile.name}
                userHandle={profile.username}
                userEmail={authUser.email || profile.email}
                assistantConfig={aiSupportConfig}
                conversation={supportConversation}
                messages={supportMessages}
                myRequests={mySupportRequests}
                superAdminOnline={Boolean(superAdminPresence?.online)}
                adminChatVisibleToUser={myAdminVisibility.adminChatVisible}
                onBack={() => nav.goBack()}
              />
              </Suspense>
            ) : isMetaAiActive ? (
              <Suspense fallback={fullScreenFallback}>
                <MetaAiThreadView
                  userName={profile.name}
                  messages={metaAiMessages}
                  metaAiConfig={metaAiFriendConfig}
                  onChangeMessages={handleUpdateMetaAiMessages}
                  onClearHistory={handleClearMetaAiHistory}
                  onDeleteChat={handleDeleteMetaAiChat}
                  onBack={() => nav.goBack()}
                  focusSignal={focusComposerSignal}
                />
              </Suspense>
            ) : activeConversation ? (
              <Suspense fallback={fullScreenFallback}>
                <ChatThreadView
                conversation={activeConversation}
                allConversations={conversations}
                typingMap={typingMap}
                currentUid={authUser.uid}
                appSettings={settings}
                featureFlags={featureFlags}
                isAdminUser={isAdminUser}
                isVerifiedUser={isVerifiedUser}
                readReceiptsEnabled={settings.privacy.readReceipts}
                loadingOlder={loadingOlder}
                focusComposerSignal={focusComposerSignal}
                onRetryPendingMessage={handleRetryPendingMessage}
                onBack={() => nav.goBack()}
                onSendMessage={handleSendMessage}
                onSendAttachment={handleSendAttachment}
                onOpenCamera={() => setCameraOpen(true)}
                onSendPoll={async (convId, pollData: PollData) => {
                  const target = conversations.find((c) => c.id === convId);
                  if (!target) return;
                  await sendChatMessage({
                    chatId: convId,
                    isGroup: target.isGroup,
                    senderUid: authUser.uid,
                    senderName: profile.name,
                    senderAvatarUrl: profile.avatar,
                    chatName: target.name,
                    recipientUid: target.peerUid,
                    participantIds: target.participantIds || [authUser.uid],
                    text: pollData.question,
                    type: 'poll',
                    pollData,
                  });
                }}
                onVotePoll={async (convId, msgId, optionId) => {
                  const target = conversations.find((c) => c.id === convId);
                  await voteOnPollInFirestore({
                    chatId: convId,
                    isGroup: Boolean(target?.isGroup),
                    messageId: msgId,
                    optionId,
                    uid: authUser.uid,
                  });
                }}
                onSendLocation={async (convId, locationData: LocationData) => {
                  const target = conversations.find((c) => c.id === convId);
                  if (!target) return;
                  await sendChatMessage({
                    chatId: convId,
                    isGroup: target.isGroup,
                    senderUid: authUser.uid,
                    senderName: profile.name,
                    senderAvatarUrl: profile.avatar,
                    chatName: target.name,
                    recipientUid: target.peerUid,
                    participantIds: target.participantIds || [authUser.uid],
                    text: locationData.label,
                    type: 'location',
                    locationData,
                  });
                }}
                onUpdateDisappearingTimer={async (convId, timer: DisappearingTimerOption) => {
                  const target = conversations.find((c) => c.id === convId);
                  await updateChatDisappearingTimer({
                    chatId: convId,
                    isGroup: Boolean(target?.isGroup),
                    timer,
                  });
                }}
                onEditMessage={async (convId, msgId, newText) => {
                  if (pendingQueue.some((p) => p.localId === msgId || p.clientMsgId === msgId)) {
                    setPendingQueue(updatePendingMessageText(authUser.uid, msgId, newText));
                    return;
                  }
                  const target = conversations.find((c) => c.id === convId);
                  await editOwnMessage({
                    chatId: convId,
                    isGroup: Boolean(target?.isGroup),
                    messageId: msgId,
                    newText,
                  });
                }}
                onDeleteMessage={async (convId, msgId, forEveryone) => {
                  if (pendingQueue.some((p) => p.localId === msgId || p.clientMsgId === msgId)) {
                    setPendingQueue(removePendingMessage(authUser.uid, msgId));
                    setFailedLocalIds((prev) => {
                      const next = new Set(prev);
                      next.delete(msgId);
                      return next;
                    });
                    return;
                  }
                  const target = conversations.find((c) => c.id === convId);
                  if (forEveryone) {
                    await deleteMessageForEveryone({
                      chatId: convId,
                      isGroup: Boolean(target?.isGroup),
                      messageId: msgId,
                    });
                  } else {
                    await deleteMessageForSelf({
                      chatId: convId,
                      isGroup: Boolean(target?.isGroup),
                      messageId: msgId,
                      uid: authUser.uid,
                    });
                  }
                }}
                onReactMessage={async (convId, msgId, emoji) => {
                  const target = conversations.find((c) => c.id === convId);
                  await toggleMessageReaction({
                    chatId: convId,
                    isGroup: Boolean(target?.isGroup),
                    messageId: msgId,
                    emoji,
                    uid: authUser.uid,
                  });
                }}
                onForwardMessage={async (targetConvId, msg, options) => {
                  const target = conversations.find((c) => c.id === targetConvId);
                  if (!target) return;
                  await sendChatMessage({
                    chatId: targetConvId,
                    isGroup: target.isGroup,
                    senderUid: authUser.uid,
                    senderName: profile.name,
                    senderAvatarUrl: profile.avatar,
                    chatName: target.name,
                    recipientUid: target.peerUid,
                    participantIds: target.participantIds || [authUser.uid],
                    text: msg.text,
                    type: msg.type || 'text',
                    mediaUrl: msg.mediaUrl,
                    fileName: msg.fileName,
                    fileSize: msg.fileSize,
                    mimeType: msg.mimeType,
                    duration: msg.duration,
                    pollData: msg.pollData || null,
                    locationData: msg.locationData || null,
                    forwarded: true,
                    sharedVideoTitle: msg.sharedVideoTitle,
                    sharedVideoCreator: msg.sharedVideoCreator,
                  });
                  if (!options?.skipNavigate) {
                    setActiveChatId(targetConvId);
                  }
                }}
                onTogglePinMessage={handleTogglePinMessage}
                onLoadOlderMessages={handleLoadOlderMessages}
                onTypingChange={(convId, isTyping) => {
                  if (
                    settings.storage.dataSaverEnabled &&
                    settings.storage.reduceBackgroundSync !== false
                  ) {
                    return;
                  }
                  const target = conversations.find((c) => c.id === convId);
                  if (!target || target.isBlocked) return;
                  void setTypingState(
                    convId,
                    target.participantIds || [authUser.uid],
                    authUser.uid,
                    isTyping
                  );
                }}
                onStartCall={handleStartCall}
                onToggleFavorite={handleToggleFavoriteChat}
                onTogglePin={handleTogglePinChat}
                onToggleArchive={handleToggleArchiveChat}
                onToggleMute={handleToggleMuteChat}
                onClearChat={handleClearChat}
                onDeleteChat={handleDeleteChat}
                onToggleBlock={async (conv) => {
                  if (conv.isGroup || !conv.peerUid) return;
                  if (conv.isBlocked) {
                    await unblockUserInFirestore(authUser.uid, conv.peerUid);
                  } else {
                    await blockUserInFirestore({
                      blockerUid: authUser.uid,
                      blockedUid: conv.peerUid,
                      blockedName: conv.name,
                      blockedUsername: conv.peerUsername || '@user',
                    });
                  }
                }}
                onToggleStarMessage={(convId, msgId) => {
                  const target = conversations.find((c) => c.id === convId);
                  return toggleMessageStarred({
                    chatId: convId,
                    isGroup: Boolean(target?.isGroup),
                    messageId: msgId,
                    uid: authUser.uid,
                  });
                }}
                onOpenTikTokTab={() => {
                  nav.navigate({ surface: 'main', tab: 'tiktok', chatId: null });
                }}
                onOpenMarketplaceProduct={(pid) => {
                  setMarketplaceLaunchTarget({ view: 'product', productId: pid });
                  setMarketplaceOpen(true);
                }}
                onViewContactProfile={(conv) => {
                  if (conv.isGroup) {
                    setGroupInfoModalChatId(conv.id);
                    return;
                  }
                  const targetUid = conv.peerUid || conv.id;
                  const cleanUser = conv.peerUsername
                    ? conv.peerUsername.replace(/^@/, '')
                    : conv.name.toLowerCase().replace(/\s+/g, '.');
                  const perms = peerPrivacyMap[targetUid];
                  setViewedUserProfile({
                    uid: targetUid,
                    fullName: conv.name,
                    username: conv.peerUsername || `@${cleanUser}`,
                    usernameLower: cleanUser.toLowerCase(),
                    verified: Boolean(effectivePeerVerifiedMap[targetUid] || conv.verified),
                    avatarUrl: perms?.canSeeProfilePhoto === false ? undefined : conv.avatar,
                    avatarColor: conv.avatarColor,
                    about: perms?.canSeeAbout === false ? '' : conv.about || '',
                    online: perms?.canSeeLastSeen === false ? false : Boolean(conv.isOnline),
                    lastSeenText:
                      perms?.canSeeLastSeen === false
                        ? ''
                        : conv.isOnline
                          ? 'online'
                          : conv.lastSeen || '',
                    createdAtText: 'Connected friend',
                    profileComplete: true,
                  });
                  void fetchPublicUserProfile(targetUid, settings.privacy.lastSeen)
                    .then((fresh) => {
                      if (fresh) setViewedUserProfile(fresh);
                    })
                    .catch(() => {});
                }}
                onReportTarget={(target) => setReportModalTarget(target)}
                currentUsername={profile.username}
                isSavedContact={Boolean(
                  !activeConversation.isGroup &&
                    activeConversation.peerUid &&
                    contactUids.has(activeConversation.peerUid)
                )}
                isContactUid={(uid) => contactUids.has(uid)}
                blockedUids={blockedUids}
                onDeleteContact={async (uid) => {
                  await removeContactFromFirestore(authUser.uid, uid);
                }}
                onMessageMember={(m) => {
                  void handleStartChatWithDiscoveredUser({
                    uid: m.uid,
                    fullName: m.fullName,
                    username: m.username,
                    usernameLower: m.username.replace(/^@/, '').toLowerCase(),
                    avatarUrl: m.avatarUrl,
                    avatarColor: m.avatarColor,
                    about: '',
                    verified: m.verified,
                    online: false,
                    lastSeenText: '',
                    createdAtText: 'Group member',
                    profileComplete: true,
                  });
                }}
                onToggleBlockUser={async (u) => {
                  if (blockedUids.has(u.uid)) {
                    await unblockUserInFirestore(authUser.uid, u.uid);
                  } else {
                    await blockUserInFirestore({
                      blockerUid: authUser.uid,
                      blockedUid: u.uid,
                      blockedName: u.fullName,
                      blockedUsername: u.username,
                    });
                  }
                }}
                onRemoveGroupMember={removeMemberFromGroupInFirestore}
                chatCustomization={userExperiencePrefs.chatCustomization}
                perChatUniverse={userExperiencePrefs.chatUniverses?.[activeConversation.id]}
                onSavePerChatUniverse={async (nextPerChat: PerChatUniversePrefs) => {
                  const prevMap = userExperiencePrefs.chatUniverses || {};
                  await handleSaveUserExperiencePatch({
                    chatUniverses: {
                      ...prevMap,
                      [activeConversation.id]: nextPerChat,
                    },
                  });
                }}
                onResetPerChatUniverse={async () => {
                  const prevMap = { ...(userExperiencePrefs.chatUniverses || {}) };
                  delete prevMap[activeConversation.id];
                  await handleSaveUserExperiencePatch({ chatUniverses: prevMap });
                }}
                chatThemesConfig={chatThemesConfig}
                chatThemesCatalog={chatThemesCatalog}
                isCurrentUserVip={Boolean(
                  billingStatus?.subscription?.vipBadge &&
                    isSubscriptionActiveWithBlueBadge(billingStatus?.subscription, nowTickMs)
                )}
                onOpenSubscription={() =>
                  nav.navigate({ surface: 'settings', settingsCategory: 'subscription' })
                }
                companionPrivacy={userExperiencePrefs.companionPrivacy || DEFAULT_COMPANION_PRIVACY}
                onUpdateCompanionPrivacy={async (nextPrivacy: CompanionPrivacyConfig) => {
                  await handleSaveUserExperiencePatch({ companionPrivacy: nextPrivacy });
                }}
                preferredLanguage={userExperiencePrefs.translatorPrefs?.preferredLanguage || 'en'}
                onUpdatePreferredLanguage={async (lang: string) => {
                  await handleSaveUserExperiencePatch({
                    translatorPrefs: {
                      ...(userExperiencePrefs.translatorPrefs || { autoShowOriginal: true }),
                      preferredLanguage: lang,
                    },
                  });
                }}
                memoryBookmarks={userExperiencePrefs.memoryBookmarks || []}
                onToggleMemoryBookmark={async (msg: Message) => {
                  const existing = userExperiencePrefs.memoryBookmarks || [];
                  const has = existing.some(
                    (b) => b.chatId === activeConversation.id && b.messageId === msg.id
                  );
                  const nextBookmarks: MemoryBookmarkRecord[] = has
                    ? existing.filter(
                        (b) => !(b.chatId === activeConversation.id && b.messageId === msg.id)
                      )
                    : [
                        ...existing,
                        {
                          id: `${activeConversation.id}_${msg.id}`,
                          chatId: activeConversation.id,
                          messageId: msg.id,
                          preview: (msg.text || msg.fileName || msg.type || 'Memory').slice(0, 140),
                          type: msg.type || 'text',
                          mediaUrl: msg.mediaUrl,
                          createdAtMs: msg.createdAtMs || Date.now(),
                          note: msg.isMe ? profile.name : msg.senderName || activeConversation.name,
                        },
                      ];
                  await handleSaveUserExperiencePatch({ memoryBookmarks: nextBookmarks });
                }}
                isVaultLocked={Boolean(
                  userExperiencePrefs.vaultConfig?.lockedChatIds.includes(activeConversation.id)
                )}
                onToggleVaultLock={handleToggleVaultLockForChat}
                onSendEvent={async (convId: string, eventData: GroupEventData) => {
                  const target = conversations.find((c) => c.id === convId);
                  if (!target || !authUser) return;
                  await sendChatMessage({
                    chatId: convId,
                    isGroup: target.isGroup,
                    senderUid: authUser.uid,
                    senderName: profile.name,
                    senderAvatarUrl: profile.avatar,
                    chatName: target.name,
                    recipientUid: target.peerUid,
                    participantIds: target.participantIds || [authUser.uid],
                    text: `Event: ${eventData.title}`,
                    type: 'event',
                    eventData,
                  });
                }}
                onRsvpEvent={async (convId: string, msgId: string, choice: 'going' | 'maybe' | 'declined') => {
                  if (!authUser) return;
                  await rsvpGroupEventInFirestore({
                    chatId: convId,
                    messageId: msgId,
                    uid: authUser.uid,
                    choice,
                  });
                }}
                customSounds={experienceSounds}
                senderName={profile.name}
                senderAvatarUrl={profile.avatar}
                isOfficialAdminUid={isOfficialAdminUid}
                officialAdminTitle={officialAdminMeta.titleText}
                nicknamesMap={nicknamesMap}
                onSetNickname={handleSetLocalNickname}
                onOpenFriendshipHub={
                  !activeConversation.isGroup && activeConversation.peerUid
                    ? (tab) =>
                        setFriendshipHubTarget({
                          peerUid: activeConversation.peerUid!,
                          peerName: activeConversation.name,
                          peerAvatarUrl: activeConversation.avatar,
                          peerAvatarColor: activeConversation.avatarColor,
                          peerOnline: activeConversation.isOnline,
                          tab: tab || 'overview',
                        })
                    : undefined
                }
                onThisDayMemories={onThisDayMemories.filter(
                  (m) => !m.chatId || m.chatId === activeConversation.id
                )}
                expansionConfig={expansionConfig}
                onOpenExpansionHub={(tab) =>
                  setExpansionModal({ open: true, tab: tab || 'hub' })
                }
                peerIsVip={Boolean(
                  !activeConversation.isGroup &&
                    activeConversation.peerUid &&
                    activePublicPlanBadges[activeConversation.peerUid]?.vipBadge
                )}
                peerVerifiedMap={effectivePeerVerifiedMap}
              />
              </Suspense>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="w-20 h-20 rounded-3xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] flex items-center justify-center mb-6 shadow-sm">
                  <BrandLogo size={42} src={branding.logoUrl} alt={branding.appName} />
                </div>
                <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                  <AnimatedAppName
                    name={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
                    as="span"
                  />
                </h2>
                <p className="text-sm text-slate-500 dark:text-[#8696A0] max-w-md mt-2 leading-relaxed">
                  {branding.tagline ||
                    'Select a conversation on the left to start messaging, browse Updates and Communities, or switch to the vertical TikTok feed.'}
                </p>

                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-7">
                  <button
                    type="button"
                    onClick={() => setSurface('profile')}
                    className="px-4 py-2.5 rounded-full bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-[#2A3942] transition-colors"
                  >
                    <UserCircle2 className="w-4 h-4 text-[#25D366]" />
                    <span>Edit Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => nav.navigate({ surface: 'settings', settingsCategory: null })}
                    className="px-4 py-2.5 rounded-full bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-[#2A3942] transition-colors"
                  >
                    <SettingsIcon className="w-4 h-4 text-[#25D366]" />
                    <span>Settings</span>
                  </button>
                  {systemConfig.enableTikTokTab && (
                    <button
                      type="button"
                      onClick={() => {
                        nav.navigate({ surface: 'main', tab: 'tiktok', chatId: null });
                      }}
                      className="px-4 py-2.5 rounded-full bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-[#2A3942] transition-colors"
                    >
                      <Clapperboard className="w-4 h-4 text-[#25D366]" />
                      <span>Watch TikTok Reels</span>
                    </button>
                  )}
                  {isAdminUser && (
                    <button
                      type="button"
                      onClick={openAdmin}
                      className="px-4 py-2.5 rounded-full bg-[#25D366]/15 border border-[#25D366]/30 text-xs font-semibold text-[#00A884] dark:text-[#25D366] flex items-center gap-2 hover:bg-[#25D366]/25 transition-colors"
                    >
                      <Shield className="w-4 h-4" />
                      <span>Admin Panel</span>
                    </button>
                  )}
                </div>

                <div className="mt-10 flex items-center gap-1.5 text-xs text-slate-400 dark:text-[#8696A0]">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Real-time Firebase personal & group messaging</span>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Global Interactive Modals & Overlays */}
      <Suspense fallback={null}>
      {cameraOpen && (
      <CameraModal
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        conversations={conversations}
        onShareToStatus={async (caption, bgColor, file, options) => {
          const isVideo = Boolean(file?.type.startsWith('video/'));
          await handlePublishStory({
            type: file ? (isVideo ? 'video' : 'image') : 'text',
            text: file ? undefined : caption,
            caption: file ? caption : undefined,
            bgColor,
            mediaFile: file || null,
            mediaFileName: file?.name,
            mediaMimeType: file?.type,
            durationHours: options?.durationHours || 24,
            privacy: options?.privacy || settings.privacy.status || 'Everyone',
          });
        }}
        onShareToChat={async (convId, caption, file) => {
          if (file) {
            const isVideo = file.type.startsWith('video/');
            await handleSendAttachment(convId, file, isVideo ? 'video' : 'image', caption);
          } else {
            await handleSendMessage(convId, caption, { type: 'text' });
          }
        }}
      />
      )}

      {newChatModal.open && (
      <NewChatModal
        isOpen={newChatModal.open}
        mode={newChatModal.mode}
        currentUid={authUser.uid}
        conversations={conversations}
        contacts={savedContacts}
        nicknamesMap={nicknamesMap}
        featureFlags={featureFlags}
        isAdminUser={isAdminUser}
        isVerifiedUser={isVerifiedUser}
        isContactUid={(uid) => contactUids.has(uid)}
        onToggleContact={handleToggleContact}
        onClose={() => setNewChatModal({ open: false, mode: 'chat' })}
        onCreateGroup={handleCreateGroup}
        onSelectExisting={handleSelectChat}
        onViewUserProfile={(u) => setViewedUserProfile(u)}
        onStartChatWithUser={handleStartChatWithDiscoveredUser}
        peerVerifiedMap={effectivePeerVerifiedMap}
      />
      )}

      {viewedUserProfile && (() => {
        const matchingProfileChat = viewedUserProfile
          ? conversations.find((c) => !c.isGroup && c.peerUid === viewedUserProfile.uid) || null
          : null;
        return (
          <UserProfileModal
            user={
              viewedUserProfile
                ? {
                    ...viewedUserProfile,
                    verified: Boolean(
                      viewedUserProfile.verified ||
                        effectivePeerVerifiedMap[viewedUserProfile.uid]
                    ),
                  }
                : null
            }
            isPeerVip={Boolean(
              viewedUserProfile && activePublicPlanBadges[viewedUserProfile.uid]?.vipBadge
            )}
            peerPlanBadge={
              viewedUserProfile ? activePublicPlanBadges[viewedUserProfile.uid] || null : null
            }
            planConfigs={billingStatus?.config?.plans}
            streakEnabled={Boolean(streakConfig.enabled)}
            streakCount={
              viewedUserProfile
                ? viewedUserProfile.uid === authUser.uid
                  ? chatStreaks.reduce((max, s) => Math.max(max, s.currentStreak || 0), 0)
                  : matchingProfileChat
                    ? chatStreaks.find((s) => s.chatId === matchingProfileChat.id)?.currentStreak || 0
                    : 0
                : 0
            }
            streakAtRisk={(() => {
              if (!viewedUserProfile || !matchingProfileChat || viewedUserProfile.uid === authUser.uid) {
                return false;
              }
              const rec = chatStreaks.find((s) => s.chatId === matchingProfileChat.id);
              if (!rec || rec.currentStreak <= 0) return false;
              return rec.lastCompletedDateKey !== getDhakaDateKeyClient(undefined, streakConfig.gracePeriodMinutes);
            })()}
            onOpenStreakDetails={() => {
              const targetChatId = matchingProfileChat?.id;
              setViewedUserProfile(null);
              setStreakModalState({ open: true, chatId: targetChatId });
            }}
            isBlocked={viewedUserProfile ? blockedUids.has(viewedUserProfile.uid) : false}
            isSavedContact={viewedUserProfile ? contactUids.has(viewedUserProfile.uid) : false}
            featureFlags={featureFlags}
            isAdminUser={isAdminUser}
            isVerifiedUser={isVerifiedUser}
            hasActiveChat={Boolean(matchingProfileChat)}
            isChatPinned={Boolean(matchingProfileChat?.isPinned)}
            isChatMuted={Boolean(matchingProfileChat?.isMuted)}
            onTogglePinChat={
              matchingProfileChat ? () => handleTogglePinChat(matchingProfileChat.id) : undefined
            }
            onToggleMuteChat={
              matchingProfileChat ? () => handleToggleMuteChat(matchingProfileChat.id) : undefined
            }
            onDeleteChat={
              matchingProfileChat ? () => handleDeleteChat(matchingProfileChat.id) : undefined
            }
            onClose={() => setViewedUserProfile(null)}
            onMessageUser={handleStartChatWithDiscoveredUser}
            onCallUser={(u, type) =>
              handleStartCall(u.fullName, type, u.avatarUrl, u.avatarColor)
            }
            onToggleBlock={async (u) => {
              if (blockedUids.has(u.uid)) {
                await unblockUserInFirestore(authUser.uid, u.uid);
              } else {
                await blockUserInFirestore({
                  blockerUid: authUser.uid,
                  blockedUid: u.uid,
                  blockedName: u.fullName,
                  blockedUsername: u.username,
                });
              }
            }}
            onToggleContact={handleToggleContact}
            onReportUser={(u) => {
              setViewedUserProfile(null);
              setReportModalTarget({
                targetType: 'User',
                targetId: u.uid,
                targetName: u.fullName,
              });
            }}
            isAdminProfileHidden={
              Boolean(
                viewedUserProfile &&
                  isOfficialAdminUid(viewedUserProfile.uid) &&
                  !isPrimarySuperAdminEmail(authUser.email) &&
                  !myAdminVisibility.adminProfileVisible
              )
            }
            isAdminChatHidden={
              Boolean(
                viewedUserProfile &&
                  isOfficialAdminUid(viewedUserProfile.uid) &&
                  !isPrimarySuperAdminEmail(authUser.email) &&
                  !myAdminVisibility.adminChatVisible
              )
            }
            isOfficialAdmin={Boolean(viewedUserProfile && isOfficialAdminUid(viewedUserProfile.uid))}
            officialAdminTitle={officialAdminMeta.titleText}
            onOpenSupportChat={() => {
              setViewedUserProfile(null);
              handleSelectChat(SUPPORT_AI_CONTACT_ID);
            }}
            isSelf={Boolean(viewedUserProfile && viewedUserProfile.uid === authUser.uid)}
            customNickname={viewedUserProfile ? nicknamesMap[viewedUserProfile.uid] || '' : ''}
            onSetNickname={handleSetLocalNickname}
            customBadges={customBadges}
            assignedBadgeIds={viewedUserBadgeIds}
            onOpenFriendshipHub={(u) =>
              setFriendshipHubTarget({
                peerUid: u.uid,
                peerName: u.fullName,
                peerAvatarUrl: u.avatarUrl,
                peerAvatarColor: u.avatarColor,
                peerOnline: u.online,
                tab: 'overview',
              })
            }
          />
        );
      })()}

      {publicProfileModalTarget && (
        <PublicProfileModal
          targetUid={publicProfileModalTarget.uid}
          initialProfile={publicProfileModalTarget.initial}
          currentUser={{
            uid: authUser.uid,
            name: profile.name,
            username: profile.username,
            avatar: profile.avatar,
            avatarColor: profile.avatarColor,
            verified: isVerifiedUser,
          }}
          blockedUids={blockedUids}
          blockedByPeerUids={blockedByPeerUids}
          viewerLastSeen={settings.privacy.lastSeen}
          onClose={() => setPublicProfileModalTarget(null)}
          onMessageUser={(prof) => {
            setPublicProfileModalTarget(null);
            void handleStartChatWithDiscoveredUser({
              uid: prof.uid,
              fullName: prof.fullName,
              username: prof.username,
              usernameLower: prof.usernameLower,
              avatarUrl: prof.avatarUrl,
              avatarColor: prof.avatarColor,
              about: prof.about,
              verified: prof.verified,
              online: Boolean(prof.online),
              lastSeenText: prof.lastSeenText || '',
              createdAtText: 'Nexus Discover',
              profileComplete: true,
            });
          }}
          onBlockToggle={async (prof, currentlyBlocked) => {
            if (currentlyBlocked) {
              await unblockUserInFirestore(authUser.uid, prof.uid);
            } else {
              await blockUserInFirestore({
                blockerUid: authUser.uid,
                blockedUid: prof.uid,
                blockedName: prof.fullName,
                blockedUsername: prof.username,
              });
            }
          }}
          onReportUser={(prof) => {
            setPublicProfileModalTarget(null);
            setReportModalTarget({
              targetType: 'User',
              targetId: prof.uid,
              targetName: prof.fullName,
            });
          }}
          onReportPost={(post) => {
            setPublicProfileModalTarget(null);
            setReportModalTarget({
              targetType: 'Post',
              targetId: post.id,
              targetName: `${post.authorUsername}: ${post.caption.slice(0, 48) || 'Photo post'}`,
            });
          }}
          onOpenOtherProfile={(otherUid) =>
            setPublicProfileModalTarget({ uid: otherUid })
          }
          isAdminProfileHidden={
            Boolean(
              isOfficialAdminUid(publicProfileModalTarget.uid) &&
                !isPrimarySuperAdminEmail(authUser.email) &&
                !myAdminVisibility.adminProfileVisible
            )
          }
          isAdminChatHidden={
            Boolean(
              isOfficialAdminUid(publicProfileModalTarget.uid) &&
                !isPrimarySuperAdminEmail(authUser.email) &&
                !myAdminVisibility.adminChatVisible
            )
          }
          isOfficialAdmin={isOfficialAdminUid(publicProfileModalTarget.uid)}
          officialAdminTitle={officialAdminMeta.titleText}
          onOpenSupportChat={() => {
            setPublicProfileModalTarget(null);
            handleSelectChat(SUPPORT_AI_CONTACT_ID);
          }}
          customNickname={nicknamesMap[publicProfileModalTarget.uid] || ''}
          onSetNickname={handleSetLocalNickname}
          isVerifiedPeer={Boolean(effectivePeerVerifiedMap[publicProfileModalTarget.uid])}
          isVipPeer={Boolean(activePublicPlanBadges[publicProfileModalTarget.uid]?.vipBadge)}
          peerPlanBadge={activePublicPlanBadges[publicProfileModalTarget.uid] || null}
          planConfigs={billingStatus?.config?.plans}
          peerVerifiedMap={effectivePeerVerifiedMap}
        />
      )}

      {reportModalTarget && (
      <ReportModal
        target={reportModalTarget}
        onClose={() => setReportModalTarget(null)}
        onSubmit={async (reason, severity) => {
          if (!authUser || !reportModalTarget) return;
          await submitReportToFirestore({
            targetType: reportModalTarget.targetType,
            targetId: reportModalTarget.targetId,
            targetName: reportModalTarget.targetName,
            targetParentId: reportModalTarget.targetParentId,
            targetKind:
              reportModalTarget.targetKind === 'post' || reportModalTarget.targetKind === 'video'
                ? reportModalTarget.targetKind
                : undefined,
            targetAuthorUid: reportModalTarget.targetAuthorUid,
            targetPreview: reportModalTarget.targetPreview,
            reason,
            severity,
            reporterUid: authUser.uid,
            reporterHandle: profile.username,
          });
        }}
      />
      )}

      {Boolean(groupInfoConversation) && (
      <GroupInfoModal
        isOpen={Boolean(groupInfoConversation)}
        conversation={groupInfoConversation}
        currentUid={authUser.uid}
        nicknamesMap={nicknamesMap}
        onSetNickname={handleSetLocalNickname}
        onClose={() => setGroupInfoModalChatId(null)}
        onUpdateGroupMetadata={updateGroupMetadataInFirestore}
        onAddMember={addMemberToGroupInFirestore}
        onRemoveMember={removeMemberFromGroupInFirestore}
        onToggleAdmin={toggleGroupAdminRoleInFirestore}
        onLeaveGroup={async (groupId) => {
          await removeMemberFromGroupInFirestore(groupId, authUser.uid);
          if (activeChatId === groupId) setActiveChatId(null);
        }}
        blockedUids={blockedUids}
        isContactUid={(uid) => contactUids.has(uid)}
        onDeleteContact={async (uid) => {
          await removeContactFromFirestore(authUser.uid, uid);
        }}
        onMessageMember={(m) => {
          void handleStartChatWithDiscoveredUser({
            uid: m.uid,
            fullName: m.fullName,
            username: m.username,
            usernameLower: m.username.replace(/^@/, '').toLowerCase(),
            avatarUrl: m.avatarUrl,
            avatarColor: m.avatarColor,
            about: '',
            verified: m.verified,
            online: false,
            lastSeenText: '',
            createdAtText: 'Group member',
            profileComplete: true,
          });
        }}
        onToggleBlockUser={async (u) => {
          if (blockedUids.has(u.uid)) {
            await unblockUserInFirestore(authUser.uid, u.uid);
          } else {
            await blockUserInFirestore({
              blockerUid: authUser.uid,
              blockedUid: u.uid,
              blockedName: u.fullName,
              blockedUsername: u.username,
            });
          }
        }}
        peerVerifiedMap={effectivePeerVerifiedMap}
      />
      )}

      {blueBadgePurchaseModal.open && (
      <BlueBadgePurchaseModal
        isOpen={blueBadgePurchaseModal.open}
        onClose={() => setBlueBadgePurchaseModal((p) => ({ ...p, open: false }))}
        billingStatus={billingStatus}
        userName={profile.name}
        userHandle={profile.username}
        userAvatarUrl={profile.avatar}
        userAvatarColor={profile.avatarColor}
        initialPlan={blueBadgePurchaseModal.initialPlan}
        onRefresh={async () => {
          await refreshBillingStatus();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('nexus:billing-updated'));
          }
        }}
      />
      )}

      {starredOpen && (
      <StarredModal
        isOpen={starredOpen}
        conversations={conversations}
        nicknamesMap={nicknamesMap}
        onClose={() => setStarredOpen(false)}
        onJumpToChat={(convId) => {
          handleSelectChat(convId);
        }}
      />
      )}

      {headsUpItem && (
      <HeadsUpNotificationBanner
        item={headsUpItem}
        appName={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
        logoUrl={branding.logoUrl}
        showPreview={settings.notifications.showMessagePreview !== false}
        onOpenChat={(cid) => {
          handleSelectChat(cid);
        }}
        onQuickReply={async (cid, text) => {
          await handleSendMessage(cid, text, { type: 'text' });
        }}
        onMarkRead={async (cid) => {
          if (!authUser) return;
          const conv = conversations.find((c) => c.id === cid);
          await upsertUserChatPreferences(
            authUser.uid,
            cid,
            Boolean(conv?.isGroup),
            { unreadCount: 0, manualUnread: false, lastReadAtMs: Date.now() },
            userChatEntries[cid]
          );
        }}
        onMuteChat={async (cid) => {
          handleToggleMuteChat(cid);
        }}
        onDismiss={() => setHeadsUpItem(null)}
      />
      )}

      {incomingCallSignal && (
      <IncomingCallModal
        signal={incomingCallSignal}
        onAccept={handleAcceptIncomingCall}
        onDecline={handleDeclineIncomingCall}
      />
      )}

      {activeCall && (
      <ActiveCallOverlay
        call={activeCall}
        onSwitchCamera={handleSwitchCamera}
        onToggleQualityMode={handleToggleCallQualityMode}
        onEndCall={handleEndCall}
      />
      )}

      {welcomeModalOpen && !appLocked && !incomingCallSignal && !activeCall && (
      <WelcomeNoticeModal
        notice={welcomeNotice}
        open={welcomeModalOpen && !appLocked && !incomingCallSignal && !activeCall}
        appName={branding.appName || systemConfig.appName}
        logoUrl={branding.logoUrl}
        onDismiss={() => {
          if (authUser) markWelcomeNoticeSeen(welcomeNotice, authUser.uid);
          setWelcomeModalOpen(false);
        }}
        onAction={(action: WelcomeNoticeCtaAction) => {
          if (authUser) markWelcomeNoticeSeen(welcomeNotice, authUser.uid);
          setWelcomeModalOpen(false);
          if (action === 'updates') {
            nav.navigate({ surface: 'main', tab: 'updates', chatId: null });
          } else if (action === 'communities') {
            nav.navigate({ surface: 'main', tab: 'communities', chatId: null });
          } else if (action === 'tiktok') {
            nav.navigate({ surface: 'main', tab: 'tiktok', chatId: null });
          } else if (action === 'settings') {
            nav.navigate({ surface: 'settings', settingsCategory: null });
          }
        }}
      />
      )}

      {!pwa.isInstalled && !pwa.bannerDismissed && !appLocked && !welcomeModalOpen && (
        <div
          className={`fixed top-[calc(66px+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-[75] w-[calc(100%-24px)] max-w-md ${
            ANIMATION_SYSTEM_CONTROL.animationsEnabled ? 'animate-install-pop' : ''
          }`}
        >
          <div className="bg-[#111B21]/95 backdrop-blur-md border border-[#25D366]/35 rounded-2xl px-4 py-3 shadow-2xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center shrink-0 overflow-hidden">
                <BrandLogo
                  size={32}
                  src={branding.logoUrl || '/pwa-192x192.png'}
                  alt={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                  Install {branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
                </p>
                <p className="text-[11px] text-[#8696A0] truncate">
                  {pwa.installSubtitle}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleTriggerInstall()}
                className="px-3.5 py-1.5 min-h-[36px] rounded-full bg-[#25D366] hover:bg-[#20bd5a] text-[#0B141A] text-xs font-bold transition-colors"
              >
                {pwa.hasNativePrompt ? 'Install' : 'Get App'}
              </button>
              <button
                type="button"
                onClick={() => pwa.dismissBanner()}
                aria-label="Dismiss install banner"
                className="p-1.5 rounded-full text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {pwa.guideModalOpen && (
      <PWAInstallModal
        open={pwa.guideModalOpen}
        appName={branding.appName || systemConfig.appName}
        logoUrl={branding.logoUrl}
        platform={pwa.platform}
        desktopOS={pwa.desktopOS}
        browserName={pwa.browserName}
        isIOS={pwa.isIOS}
        isIOSInAppOrOtherBrowser={pwa.isIOSInAppOrOtherBrowser}
        isInIframe={pwa.isInIframe}
        hasNativePrompt={pwa.hasNativePrompt}
        isInstalled={pwa.isInstalled}
        isStandalonePwa={pwa.isStandalonePwa}
        isNativeApkShell={pwa.isNativeApkShell}
        onNativeInstall={pwa.triggerNativePwaInstall}
        onShareApp={() => setShareAppModalOpen(true)}
        onClose={pwa.closeInstallGuide}
      />
      )}

      {shareAppModalOpen && (
      <AppShareModal
        isOpen={shareAppModalOpen}
        onClose={() => setShareAppModalOpen(false)}
        appName={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
        appTagline={branding.tagline}
        logoUrl={branding.logoUrl}
        publicAppUrl={systemConfig.publicBackendUrl || branding.publicBackendUrl}
        username={profile.username}
        displayName={profile.name}
      />
      )}

      {qrModalState.open && (
      <QrConnectModal
        isOpen={qrModalState.open}
        initialTab={qrModalState.tab}
        initialRawQr={qrModalState.rawQr}
        profile={profile}
        currentUid={authUser.uid}
        isVerified={isVerifiedUser}
        blockedUids={blockedUids}
        blockedByPeerUids={blockedByPeerUids}
        communities={communities}
        onClose={() => setQrModalState({ open: false, tab: 'my', rawQr: null })}
        onMessageProfile={(prof) => {
          setQrModalState({ open: false, tab: 'my', rawQr: null });
          void handleStartChatWithDiscoveredUser({
            uid: prof.uid,
            fullName: prof.fullName,
            username: prof.username,
            usernameLower: prof.usernameLower,
            avatarUrl: prof.avatarUrl,
            avatarColor: prof.avatarColor,
            about: prof.about,
            verified: prof.verified,
            online: Boolean(prof.online),
            lastSeenText: prof.lastSeenText || '',
            createdAtText: 'QR Connect',
            profileComplete: true,
          });
        }}
        onOpenPublicProfile={(uid, initial) => {
          setQrModalState({ open: false, tab: 'my', rawQr: null });
          setPublicProfileModalTarget({ uid, initial });
        }}
        onCommunityJoined={() => {
          setQrModalState({ open: false, tab: 'my', rawQr: null });
          nav.navigate({ surface: 'main', tab: 'communities', chatId: null });
        }}
        onOpenNameDrop={() => setNameDropModalState({ open: true, token: null })}
      />
      )}
      {showSplashOverlay && (
        <SplashScreen config={splashConfig} fadingOut={splashFadingOut} onSkip={handleSkipSplash} />
      )}
      {surface === 'main' &&
        authStatus === 'authenticated' &&
        appUpdate.mandatory &&
        appUpdate.updateAvailable &&
        !appLocked &&
        !deviceVerificationState?.required && (
        <ForceUpdateOverlay
          open={true}
          appName={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
          logoUrl={branding.logoUrl}
          updateState={appUpdate}
          isAdmin={isAdminUser}
          onUpdateNow={appUpdate.applyUpdate}
          onViewHistory={() => setUpdateHistoryOpen(true)}
          onOpenAdminPanel={openAdmin}
        />
      )}
      {updateHistoryOpen && (
        <UserUpdateHistoryModal
          open={updateHistoryOpen}
          onClose={() => setUpdateHistoryOpen(false)}
          releases={appUpdateReleases}
          receipts={userUpdateReceipts}
          updateState={appUpdate}
          onCheckForUpdates={appUpdate.checkForUpdates}
          onUpdateNow={appUpdate.applyUpdate}
          onMarkRead={async (rel) => {
            if (!authUser) return;
            await recordUserUpdateReceipt({
              uid: authUser.uid,
              release: rel,
              status: 'read',
            });
          }}
          onMarkAllRead={async () => {
            if (!authUser) return;
            const unread = appUpdateReleases.filter(
              (rel) =>
                !userUpdateReceipts[rel.id] || userUpdateReceipts[rel.id].status === 'delivered'
            );
            await Promise.all(
              unread.map((rel) =>
                recordUserUpdateReceipt({
                  uid: authUser.uid,
                  release: rel,
                  status: 'read',
                })
              )
            );
          }}
        />
      )}
      {activeCustomPage && (
      <CustomPageModal
        page={activeCustomPage}
        onClose={() => setActiveCustomPage(null)}
        onTriggerAction={handleTriggerDynamicAction}
      />
      )}
      {notificationsModalOpen && (
      <UserNotificationsModal
        open={notificationsModalOpen}
        inboxNotifications={combinedInboxNotifications}
        smartNotifications={smartNotifications}
        reads={userNotifReads}
        highlightNotifId={highlightNotifId}
        hasMoreOlder={hasMoreOlderNotifs}
        loadingOlder={loadingOlderNotifs}
        onLoadOlder={handleLoadOlderNotifications}
        onClose={() => {
          setNotificationsModalOpen(false);
          setHighlightNotifId(null);
        }}
        onMarkAllRead={async (items) => {
          if (!authUser) return;
          const inboxIds = items
            .filter((x) => x.source === 'inbox' && !x.read)
            .map((x) => x.id);
          const broadcastIds = items
            .filter((x) => x.source === 'broadcast' && !x.read)
            .map((x) => x.id);
          await Promise.all([
            markAllInboxNotificationsRead(authUser.uid, inboxIds),
            broadcastIds.length > 0
              ? markSmartNotificationsRead(authUser.uid, broadcastIds, userNotifReads)
              : Promise.resolve(),
          ]);
        }}
        onToggleRead={async (item, nextRead) => {
          if (!authUser) return;
          if (item.source === 'inbox') {
            await setInboxNotificationReadState(authUser.uid, [item.id], nextRead);
          } else if (nextRead) {
            await markSmartNotificationsRead(authUser.uid, [item.id], userNotifReads);
          } else {
            await markSmartNotificationsUnread(authUser.uid, [item.id], userNotifReads);
          }
        }}
        onDeleteOne={async (item) => {
          if (!authUser) return;
          if (item.source === 'inbox') {
            await deleteInboxNotification(authUser.uid, item.id);
          } else {
            await dismissSmartNotifications(authUser.uid, [item.id], userNotifReads);
          }
        }}
        onClearAll={async (items) => {
          if (!authUser) return;
          const inboxIds = items.filter((x) => x.source === 'inbox').map((x) => x.id);
          const broadcastIds = items.filter((x) => x.source === 'broadcast').map((x) => x.id);
          await Promise.all([
            clearAllInboxNotifications(authUser.uid, inboxIds),
            broadcastIds.length > 0
              ? dismissSmartNotifications(authUser.uid, broadcastIds, userNotifReads)
              : Promise.resolve(),
          ]);
          setOlderInboxNotifications([]);
          setHasMoreOlderNotifs(false);
        }}
        onNavigateDestination={(destination, item) => {
          handleNotificationDestination(destination, item);
        }}
      />
      )}
      <ScreenTimeWarningBanner
        open={wellbeing.shouldShowWarningBanner}
        remainingSeconds={wellbeing.screenTimeEval.remainingSeconds}
        message={wellbeing.screenTimeGlobal.warningMessage}
        isIntervalBreak={wellbeing.intervalBreakOpen}
        onDismiss={wellbeing.dismissWarning}
        onOpenSettings={() => nav.navigate({ surface: 'settings', settingsCategory: 'wellbeing' })}
      />
      {(wellbeing.shouldLockForScreenTime || wellbeing.shouldShowSleepOverlay) && (
        <Suspense fallback={null}>
          {wellbeing.shouldLockForScreenTime && (
            <ScreenTimeExpiredOverlay
              open={wellbeing.shouldLockForScreenTime}
              appName={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
              logoUrl={branding.logoUrl}
              title={wellbeing.screenTimeGlobal.expiredTitle}
              message={wellbeing.screenTimeGlobal.expiredMessage}
              usedSeconds={wellbeing.screenTimeUsedSeconds}
              limitMinutes={wellbeing.screenTimePolicy.dailyLimitMinutes}
              isMandatory={wellbeing.screenTimePolicy.isMandatory}
              onContinueIfAllowed={wellbeing.dismissExpiredIfAllowed}
              onOpenSettings={() => nav.navigate({ surface: 'settings', settingsCategory: 'wellbeing' })}
            />
          )}
          {wellbeing.shouldShowSleepOverlay && (
            <SleepModeOverlay
              open={wellbeing.shouldShowSleepOverlay}
              title={wellbeing.sleepGlobal.sleepTitle}
              goodNightMessage={wellbeing.sleepGlobal.goodNightMessage}
              bedtimeLabel={wellbeing.sleepEval.bedtimeLabel}
              wakeTimeLabel={wellbeing.sleepEval.wakeTimeLabel}
              secondsRemaining={wellbeing.sleepEval.secondsRemaining}
              progressPct={wellbeing.sleepEval.progressPct}
              timezone={wellbeing.sleepSchedule.timezone}
              isMandatory={wellbeing.sleepSchedule.isMandatory}
              isManualActive={wellbeing.sleepSchedule.manualActive}
              quietModeEnabled={wellbeing.sleepSchedule.quietModeEnabled}
              muteOptionalNotifications={wellbeing.sleepSchedule.muteOptionalNotifications}
              emergencyCount={wellbeing.sleepSchedule.emergencyContactUids.length}
              blockChatDuringSleep={wellbeing.sleepSchedule.blockChatDuringSleep}
              onTurnOffManualSleep={
                wellbeing.sleepSchedule.manualActive
                  ? () => void wellbeing.toggleManualSleepMode(false)
                  : undefined
              }
              onOpenSettingsIfAllowed={() => {
                wellbeing.allowJumpToSleepSettings();
                nav.navigate({ surface: 'settings', settingsCategory: 'wellbeing' });
              }}
            />
          )}
        </Suspense>
      )}
      <WakeUpWelcomeBanner
        open={wellbeing.wakeBannerOpen && !wellbeing.shouldShowSleepOverlay}
        message={wellbeing.sleepGlobal.wakeUpMessage}
        onDismiss={wellbeing.dismissWakeBanner}
      />
      {experienceCenterOpen && (
      <NexusExperienceCenterModal
        open={experienceCenterOpen}
        uid={authUser.uid}
        profile={profile}
        createdAtMs={
          authUser.metadata?.creationTime
            ? new Date(authUser.metadata.creationTime).getTime()
            : undefined
        }
        experienceConfig={experienceCenterConfig}
        customSounds={experienceSounds}
        userPrefs={userExperiencePrefs}
        onUpdateUserPrefs={async (next) => {
          setUserExperiencePrefs(next);
          await saveUserExperiencePrefs(authUser.uid, next);
        }}
        onClose={() => setExperienceCenterOpen(false)}
      />
      )}
      {vaultModalState.open && (
      <PrivateVaultPinModal
        open={vaultModalState.open}
        mode={vaultModalState.mode}
        chatName={vaultModalState.chatName}
        vaultConfig={userExperiencePrefs.vaultConfig || DEFAULT_PRIVATE_VAULT_CONFIG}
        passkeys={userPasskeys}
        onClose={() => setVaultModalState((prev) => ({ ...prev, open: false }))}
        onUnlockSuccess={() => {
          if (vaultModalState.targetChatId && !vaultModalState.lockAfterSetup) {
            const targetId = vaultModalState.targetChatId;
            setUnlockedVaultChatIds((prev) => {
              const next = new Set(prev);
              next.add(targetId);
              return next;
            });
            nav.navigate({ surface: 'main', tab: 'chats', chatId: targetId });
          }
        }}
        onSaveVaultConfig={async (nextVault: PrivateVaultConfig) => {
          const targetToLock =
            vaultModalState.lockAfterSetup && vaultModalState.targetChatId
              ? vaultModalState.targetChatId
              : null;
          const finalVault: PrivateVaultConfig = targetToLock
            ? {
                ...nextVault,
                lockedChatIds: Array.from(new Set([...nextVault.lockedChatIds, targetToLock])),
                updatedAtMs: Date.now(),
              }
            : nextVault;
          await handleSaveUserExperiencePatch({ vaultConfig: finalVault });
          if (targetToLock) {
            setUnlockedVaultChatIds((prev) => {
              const next = new Set(prev);
              next.add(targetToLock);
              return next;
            });
          }
        }}
      />
      )}
      {globalScheduledModalOpen && (
      <ScheduledMessagesModal
        open={globalScheduledModalOpen}
        onClose={() => setGlobalScheduledModalOpen(false)}
        senderName={profile.name}
        senderAvatarUrl={profile.avatar}
      />
      )}
      {friendshipHubTarget && (
        <FriendshipHubView
          isOpen={Boolean(friendshipHubTarget)}
          onClose={() => setFriendshipHubTarget(null)}
          myUid={authUser.uid}
          myName={profile.name}
          peerUid={friendshipHubTarget.peerUid}
          peerName={friendshipHubTarget.peerName}
          peerAvatarUrl={friendshipHubTarget.peerAvatarUrl}
          peerAvatarColor={friendshipHubTarget.peerAvatarColor}
          peerOnline={friendshipHubTarget.peerOnline}
          initialTab={friendshipHubTarget.tab || 'overview'}
          featureFlags={featureFlags}
          isAdminUser={isAdminUser}
          isVerifiedUser={isVerifiedUser}
        />
      )}
      {sanctuaryModal.open && (
        <PersonalSanctuaryModal
          isOpen={sanctuaryModal.open}
          onClose={() => setSanctuaryModal((prev) => ({ ...prev, open: false }))}
          initialTab={sanctuaryModal.tab || 'scrapbook'}
          uid={authUser.uid}
          userName={profile.name}
          conversations={conversations}
          bookmarks={userExperiencePrefs.memoryBookmarks || []}
          passkeys={userPasskeys}
          featureFlags={featureFlags}
          isAdminUser={isAdminUser}
          isVerifiedUser={isVerifiedUser}
        />
      )}
      {expansionModal.open && (
        <ExpansionHubModal
          isOpen={expansionModal.open}
          onClose={() => setExpansionModal((prev) => ({ ...prev, open: false }))}
          initialTab={expansionModal.tab || 'hub'}
          uid={authUser.uid}
          userName={profile.name}
          userAvatar={profile.avatar}
          conversations={conversations}
          activeChatId={activeChatId}
          initialPeerUid={activeConversation?.peerUid}
          initialPeerName={activeConversation?.name}
          expansionConfig={expansionConfig}
          activeThemeId={userExperiencePrefs.chatCustomization?.presetThemeId}
          onApplyTheme={async (item: ExpansionThemeStoreItem) => {
            await handleSaveUserExperiencePatch({
              chatCustomization: {
                ...userExperiencePrefs.chatCustomization,
                presetThemeId: item.id,
                category: item.category,
                customBgColor: item.backgroundColor,
                sentBubbleColor: item.sentBubbleColor,
                receivedBubbleColor: item.receivedBubbleColor,
              },
            });
          }}
          onSendStickerToChat={async (dataUrl: string, label: string) => {
            if (!activeChatId) return;
            const res = await fetch(dataUrl);
            const blob = await res.blob();
            await handleSendAttachment(
              activeChatId,
              blob,
              'image',
              `🎨 ${label}`,
              { fileName: 'cwf-sticker.png', mimeType: 'image/png' }
            );
            setExpansionModal((prev) => ({ ...prev, open: false }));
          }}
          onSendPollToChat={async (convId, pollData) => {
            const target = conversations.find((c) => c.id === convId);
            if (!target) return;
            await sendChatMessage({
              chatId: convId,
              isGroup: target.isGroup,
              senderUid: authUser.uid,
              senderName: profile.name,
              senderAvatarUrl: profile.avatar,
              chatName: target.name,
              recipientUid: target.peerUid,
              participantIds: target.participantIds || [authUser.uid],
              text: pollData.question,
              type: 'poll',
              pollData,
            });
            setExpansionModal((prev) => ({ ...prev, open: false }));
          }}
          onOpenFullGamesHub={() => setGamesHubState({ open: true })}
        />
      )}
      {gamesHubState.open && authUser && (
        <GamesHubView
          isOpen={gamesHubState.open}
          onClose={() => setGamesHubState({ open: false })}
          currentUid={authUser.uid}
          currentName={profile.name}
          currentAvatar={profile.avatar}
          isAdmin={isAdminUser || adminAuthenticated}
          onOpenAdminPanel={() => {
            setGamesHubState({ open: false });
            nav.navigate({ surface: 'admin-dashboard', adminSection: 'overview' });
          }}
          conversations={conversations}
          initialRoomCode={gamesHubState.roomCode}
          initialRoom={gamesHubState.initialRoom}
          onSendInviteChatMessage={async (cid, text) => {
            await handleSendMessage(cid, text, { type: 'text' });
          }}
        />
      )}
      {nexusBankOpen && authUser && (
        <NexusBankView
          isOpen={nexusBankOpen}
          onClose={() => setNexusBankOpen(false)}
          currentUid={authUser.uid}
          currentName={profile.name}
          currentEmail={authUser.email || ''}
          currentAvatar={profile.avatar}
          currentVerified={isVerifiedUser}
          isAdmin={isAdminUser || adminAuthenticated}
          billingStatus={billingStatus}
          onOpenAdminBank={() => {
            setNexusBankOpen(false);
            nav.navigate({ surface: 'admin-dashboard', adminSection: 'nexus_bank_admin' });
          }}
          onOpenSubscriptionModal={(plan) => {
            setNexusBankOpen(false);
            setBlueBadgePurchaseModal({
              open: true,
              initialPlan: plan || 'blue_badge',
            });
          }}
          onOpenSubscriptionDashboard={() => {
            setNexusBankOpen(false);
            nav.navigate({ surface: 'settings', settingsCategory: 'subscription' });
          }}
          onOpenGameHub={() => {
            setNexusBankOpen(false);
            setGamesHubState({ open: true });
          }}
          onOpenPrivacySettings={() => {
            setNexusBankOpen(false);
            nav.navigate({ surface: 'settings', settingsCategory: 'privacy' });
          }}
          onOpenSecurityPasskeys={() => {
            setNexusBankOpen(false);
            nav.navigate({ surface: 'settings', settingsCategory: 'security' });
          }}
        />
      )}
      </Suspense>
      {authUser && !adminAuthenticated && !gamesHubState.open && (
        <Suspense fallback={null}>
        <GlobalGameInvitesModal
          currentUid={authUser.uid}
          currentName={profile.name}
          currentAvatar={profile.avatar}
          onJoinRoom={(room) =>
            setGamesHubState({
              open: true,
              roomCode: room.code || room.roomId,
              initialRoom: room,
            })
          }
        />
        </Suspense>
      )}
      {checkoutReturnBanner && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-[1415] px-4 py-3 rounded-2xl shadow-2xl border flex items-start gap-3 text-xs max-w-md w-[92vw] animate-fade-in bg-[#111B21] ${
            checkoutReturnBanner.status === 'success'
              ? 'border-[#25D366]/60 text-emerald-100'
              : checkoutReturnBanner.status === 'error'
                ? 'border-rose-500/50 text-rose-200'
                : checkoutReturnBanner.status === 'cancelled'
                  ? 'border-amber-500/40 text-amber-200'
                  : 'border-[#2A3942] text-slate-200'
          }`}
        >
          <div className="flex-1 min-w-0 space-y-1">
            <div className="font-bold text-[11px] uppercase tracking-wider text-[#25D366]">
              NEXUS PREMIUM CHECKOUT
            </div>
            <p className="leading-snug">{checkoutReturnBanner.message}</p>
            {checkoutReturnBanner.tx && (
              <div className="text-[10px] font-mono text-slate-400">
                Receipt: {checkoutReturnBanner.tx.txId} · {checkoutReturnBanner.tx.providerId.toUpperCase()}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCheckoutReturnBanner(null)}
            className="text-slate-400 hover:text-white font-bold shrink-0 px-1"
          >
            ✕
          </button>
        </div>
      )}
      {gameInviteSenderToast && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-[1410] px-4 py-2.5 rounded-2xl shadow-2xl border flex items-center gap-3 text-xs max-w-sm animate-fade-in ${
            gameInviteSenderToast.type === 'success'
              ? 'bg-[#111B21] border-emerald-500/45 text-emerald-200'
              : 'bg-[#111B21] border-[#2A3942] text-slate-200'
          }`}
        >
          <span className="truncate">{gameInviteSenderToast.message}</span>
          <button
            type="button"
            onClick={() => setGameInviteSenderToast(null)}
            className="text-slate-400 hover:text-white font-bold shrink-0"
          >
            ✕
          </button>
        </div>
      )}
      <Suspense fallback={null}>
        <AppGuideOverlay />
      </Suspense>
      {harassmentWarningToast && (
        <div
          role="alert"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[1410] px-4 py-2.5 rounded-2xl bg-[#111B21] border border-amber-500/50 shadow-2xl flex items-center gap-3 text-xs text-amber-100 max-w-md w-[calc(100%-2rem)]"
        >
          <span className="flex-1 leading-snug">{harassmentWarningToast}</span>
          <button
            type="button"
            onClick={() => setHarassmentWarningToast(null)}
            className="text-amber-400 font-bold shrink-0"
          >
            OK
          </button>
        </div>
      )}
      {unlimitedExpiredToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[1400] px-4 py-2.5 rounded-2xl bg-[#111B21] border border-amber-500/40 shadow-2xl flex items-center gap-3 text-xs text-amber-200 max-w-sm">
          <span>{FREE_CHAT_EXPIRED_MESSAGE}</span>
          <button
            type="button"
            onClick={() => setUnlimitedExpiredToast(false)}
            className="text-amber-400 font-bold shrink-0"
          >
            OK
          </button>
        </div>
      )}
      {!showSplashOverlay && (
        <BackgroundLoadingBadge
          active={backgroundSyncCount > 0 || connectivityMode === 'connecting' || freeChatPendingCount > 0}
          config={animationConfig.loadingControl}
          logoUrl={branding.logoUrl}
          appName={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
        />
      )}
      {updateBannerEl}
      {isAdminCapable && anyMaintenanceActive && adminMaintenanceBypassed && (
        <div className="fixed top-2.5 left-1/2 -translate-x-1/2 z-[95] px-3.5 py-2 rounded-full bg-amber-500/95 text-[#0B141A] shadow-lg flex items-center gap-1.5 text-xs font-bold whitespace-nowrap">
          <Shield className="w-3.5 h-3.5 shrink-0" />
          <span>
            Maintenance ON (Admin)
            {systemConfig.maintenanceTimerEnabled && systemConfig.maintenanceEndTimeMs
              ? ` · ${formatCountdownCompact(systemConfig.maintenanceEndTimeMs - maintNowMs)}`
              : ''}
          </span>
          <button
            type="button"
            onClick={() => setAdminMaintenanceBypassed(false)}
            className="ml-1 px-2 py-0.5 rounded-full bg-[#0B141A]/15 hover:bg-[#0B141A]/25 text-[11px] font-bold"
          >
            Lock Page
          </button>
          <button
            type="button"
            onClick={() =>
              nav.navigate({ surface: 'admin-dashboard', adminSection: 'maintenance' })
            }
            className="px-2 py-0.5 rounded-full bg-[#0B141A] text-amber-300 hover:bg-[#111B21] text-[11px] font-bold"
          >
            Manage
          </button>
        </div>
      )}
      <MaintenanceCompleteModal
        open={maintCompleteModal.open}
        appName={branding.appName || systemConfig.appName || 'NEXUS CHAT PRO'}
        completedAtMs={maintCompleteModal.completedAtMs}
        changes={maintCompleteModal.changes}
        onDismiss={handleDismissMaintCompleteModal}
        onOpenNotifications={() => setNotificationsModalOpen(true)}
      />
      {authUser && authStatus === 'authenticated' && (
        <Suspense fallback={null}>
        <GlobalNexusMusicHost
          currentUid={authUser.uid}
          userName={profile.name || authUser.displayName || 'User'}
          userAvatar={profile.avatar || authUser.photoURL || undefined}
          hasPremiumAccess={Boolean(
            isAdminUser || isSubscriptionActive(billingStatus?.subscription, nowTickMs)
          )}
          conversations={conversations}
          hubOpen={openAudiusHub}
          onOpenHub={() => setOpenAudiusHub(true)}
          onCloseHub={() => setOpenAudiusHub(false)}
          onShareToChat={async (text, chatId) => {
            const conv = conversations.find((c) => c.id === chatId);
            await sendChatMessage({
              chatId,
              isGroup: Boolean(conv?.isGroup),
              senderUid: authUser.uid,
              senderName: profile.name || authUser.displayName || 'User',
              participantIds: conv?.participantIds?.length ? conv.participantIds : [authUser.uid],
              text,
              type: 'text',
            });
          }}
          onOpenSubscription={() => {
            setOpenAudiusHub(false);
            nav.navigate({ surface: 'settings', settingsCategory: 'subscription' });
          }}
        />
        </Suspense>
      )}
      {authUser &&
        authStatus === 'authenticated' &&
        !adminAuthenticated &&
        !showSplashOverlay &&
        !gamesHubState.open &&
        surface !== 'admin-dashboard' && (
          <>
            <Suspense fallback={null}>
            <FloatingStreakButton
              uid={authUser.uid}
              config={streakConfig}
              streaks={chatStreaks}
              prefs={streakPrefs}
              activeChatId={activeChatId}
              onUpdatePrefs={setStreakPrefs}
              onOpenDetails={(preferredChatId) =>
                setStreakModalState({ open: true, chatId: preferredChatId })
              }
            />
            </Suspense>
            {streakModalState.open && (
              <Suspense fallback={null}>
                <StreakModal
                  isOpen={streakModalState.open}
                  onClose={() => setStreakModalState({ open: false })}
                  uid={authUser.uid}
                  myName={profile.name}
                  myAvatar={profile.avatar || ''}
                  config={streakConfig}
                  streaks={chatStreaks}
                  conversations={conversations}
                  initialChatId={streakModalState.chatId}
                  prefs={streakPrefs}
                  onUpdatePrefs={setStreakPrefs}
                  onOpenChat={(targetChatId) => {
                    nav.navigate({ surface: 'main', tab: 'chats', chatId: targetChatId });
                  }}
                />
              </Suspense>
            )}
          </>
        )}
      <Suspense fallback={null}>
        <MotionStudioRuntime />
      </Suspense>
      {mailOpen && authUser && (
        <Suspense fallback={fullScreenFallback}>
          <NexusUnifiedMailView
            isOpen={mailOpen}
            onClose={() => setMailOpen(false)}
            currentUid={authUser.uid}
          />
        </Suspense>
      )}
      {superAppOpen && authUser && (
        <Suspense fallback={fullScreenFallback}>
          <NexusSuperAppHub
            isOpen={superAppOpen}
            onClose={() => setSuperAppOpen(false)}
            onOpenCalls={() => setActiveTab('calls')}
            onOpenAiAssistant={() =>
              nav.navigate({ surface: 'main', tab: 'chats', chatId: META_AI_CONTACT_ID })
            }
            onOpenSecurity={() =>
              nav.navigate({ surface: 'settings', settingsCategory: 'security' })
            }
            onOpenMusic={() => setOpenAudiusHub(true)}
            onOpenBank={() => setNexusBankOpen(true)}
            onOpenMail={() => setMailOpen(true)}
            onOpenSmartMatch={() => setSmartMatchOpen(true)}
            onOpenNameDrop={() => setNameDropModalState({ open: true, token: null })}
            onOpenMarketplace={() => {
              setMarketplaceLaunchTarget({ view: 'tab', tab: 'home' });
              setMarketplaceOpen(true);
            }}
          />
        </Suspense>
      )}
      {marketplaceOpen && renderMarketplaceOverlay()}
      {buyerProfileModalState.open && authUser && (
        <Suspense fallback={null}>
          <PublicBuyerProfileModal
            isOpen={buyerProfileModalState.open}
            target={buyerProfileModalState.target}
            currentUserUid={authUser.uid}
            onClose={() => setBuyerProfileModalState({ open: false, target: null })}
            onMessageUser={(peer) => {
              void handleStartChatWithDiscoveredUser({
                uid: peer.uid,
                fullName: peer.name,
                username:
                  peer.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'buyer',
                usernameLower:
                  peer.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'buyer',
                avatarColor: '#0EA5E9',
                about: peer.contextText || 'NEXUS Buyer Profile',
                online: false,
                profileComplete: true,
                lastSeenText: '',
                createdAtText: '',
              });
            }}
          />
        </Suspense>
      )}
      {smartMatchOpen && authUser && (
        <Suspense fallback={fullScreenFallback}>
          <SmartMatchStudioModal
            isOpen={smartMatchOpen}
            onClose={() => setSmartMatchOpen(false)}
            currentUid={authUser.uid}
          />
        </Suspense>
      )}
      {studio3DOpen && (
        <Suspense fallback={fullScreenFallback}>
          <Nexus3DStudioModal
            isOpen={studio3DOpen}
            onClose={() => setStudio3DOpen(false)}
          />
        </Suspense>
      )}
      {nameDropModalState.open && authUser && (
        <Suspense fallback={fullScreenFallback}>
          <NameDropProModal
            isOpen={nameDropModalState.open}
            initialToken={nameDropModalState.token}
            onClose={() => setNameDropModalState({ open: false, token: null })}
            currentUid={authUser.uid}
            profile={profile}
            isVerified={isVerifiedUser}
            savedContacts={savedContacts}
            blockedUids={blockedUids}
            onAddContact={async (peer) => {
              await addContactToFirestore(authUser.uid, peer);
            }}
            onRemoveContact={async (contactUid) => {
              await removeContactFromFirestore(authUser.uid, contactUid);
            }}
            onBlockUser={async (peer) => {
              await blockUserInFirestore({
                blockerUid: authUser.uid,
                blockedUid: peer.uid,
                blockedName: peer.fullName,
                blockedUsername: peer.username,
              });
            }}
            onStartChat={async (peer) => {
              setNameDropModalState({ open: false, token: null });
              await handleStartChatWithDiscoveredUser({
                uid: peer.uid,
                fullName: peer.fullName,
                username: peer.username,
                usernameLower: peer.usernameLower,
                avatarUrl: peer.avatarUrl,
                avatarColor: peer.avatarColor,
                about: peer.about,
                verified: peer.verified,
                online: Boolean(peer.online),
                lastSeenText: peer.lastSeenText || '',
                createdAtText: 'NameDrop Pro',
                profileComplete: true,
              });
            }}
          />
        </Suspense>
      )}
      </div>
    </div>
    </SeasonalAnimationProvider>
    </MarketplaceIdentityActionProvider>
  );
}
