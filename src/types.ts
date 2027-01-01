export type MainTab = 'chats' | 'updates' | 'discover' | 'tiktok' | 'communities' | 'calls';

export type ChatFilter = 'all' | 'unread' | 'favorites' | 'groups';

export type ReceiptStatus = 'sent' | 'delivered' | 'read';

export type SettingsCategoryId =
  | 'account'
  | 'privacy'
  | 'security'
  | 'notifications'
  | 'chats'
  | 'storage'
  | 'appearance'
  | 'ai_friend'
  | 'subscription'
  | 'pet_store'
  | 'wellbeing'
  | 'help'
  | 'about';

export type AdminSectionId =
  | 'overview'
  | 'users'
  | 'chats'
  | 'groups'
  | 'communities'
  | 'stories'
  | 'videos'
  | 'voice_calls'
  | 'video_calls'
  | 'features'
  | 'security_center'
  | 'auth_settings'
  | 'notifications_admin'
  | 'welcome_notice'
  | 'privacy_admin'
  | 'customization'
  | 'firebase_status'
  | 'storage_admin'
  | 'api_management'
  | 'backups'
  | 'dual_backend'
  | 'multi_backend'
  | 'admin_management'
  | 'roles_permissions'
  | 'activity_logs'
  | 'maintenance'
  | 'reports'
  | 'discover_admin'
  | 'qr_admin'
  | 'splash_controls'
  | 'branding_identity'
  | 'background_animations'
  | 'email_branding'
  | 'audio_controls'
  | 'app_updates'
  | 'app_info'
  | 'ai_api'
  | 'dynamic_ui'
  | 'analytics'
  | 'feedback_center'
  | 'support_inbox'
  | 'knowledge_base'
  | 'admin_visibility'
  | 'free_chat_admin'
  | 'unlimited_chat'
  | 'experience_center'
  | 'chat_themes_admin'
  | 'nextgen_admin'
  | 'verification_badges'
  | 'meta_ai_admin'
  | 'expansion_admin'
  | 'plan_payments'
  | 'games_admin'
  | 'leaderboard_control'
  | 'admin_ai_auto_reply'
  | 'chat_list_animations'
  | 'nexus_bank_admin'
  | 'nexus_ai_doctor'
  | 'legal_security_center'
  | 'seasonal_animation'
  | 'ai360_safety'
  | 'ai360_control'
  | 'ai_friendship'
  | 'firebase_control_center'
  | 'admin_hierarchy'
  | 'nexus_ai_admin'
  | 'streak_admin'
  | 'pet_admin'
  | 'music_admin'
  | 'screen_time_admin'
  | 'sleep_mode_admin'
  | 'quota_guard_control'
  | 'motion_studio'
  | 'namedrop_admin'
  | 'marketplace_admin'
  | 'app_transfer';

export type * from './types/marketplace.ts';

export type AdminAuthorityLevel = 'main_super_admin' | 'vice_super_admin' | 'admin';
export type AdminSubRole = 'general' | 'moderator' | 'support' | 'analyst' | 'operator';

export interface AdminAuthorityPermissions {
  canManageUsers: boolean;
  canManagePayments: boolean;
  canManageFeatures: boolean;
  canManageSettings: boolean;
  canManageNotifications: boolean;
  canManageGames: boolean;
  canManageFirebase: boolean;
  canManageAdmins: boolean;
  assignedModules: string[];
  assignedFirebaseProjectIds: string[];
}

export interface AdminHierarchyRecord {
  uid: string;
  email: string;
  displayName: string;
  level: AdminAuthorityLevel;
  subRole: AdminSubRole;
  active: boolean;
  protectedOwner: boolean;
  permissions: AdminAuthorityPermissions;
  appointedByUid: string;
  appointedByEmail: string;
  createdAtMs: number;
  updatedAtMs: number;
  lastVerifiedAtMs: number;
  claimsSynced: boolean;
  claimsSyncDetail: string;
  note?: string;
}

export interface AdminHierarchyAuditLog {
  id: string;
  timestampMs: number;
  action:
    | 'appoint_vice_super_admin'
    | 'appoint_admin'
    | 'promote_admin'
    | 'demote_admin'
    | 'update_permissions'
    | 'assign_firebase_projects'
    | 'revoke_admin'
    | 'blocked_escalation_attempt'
    | 'firebase_project_changed';
  category: 'role_history' | 'security_log';
  actorUid: string;
  actorEmail: string;
  actorLevel: AdminAuthorityLevel | 'system' | 'unauthorized';
  targetUid: string;
  targetEmail: string;
  previousLevel?: AdminAuthorityLevel | 'user';
  newLevel?: AdminAuthorityLevel | 'user';
  summary: string;
  sourceIp: string;
  prevHash: string;
  entryHash: string;
}

export type MessageSyncStatus = 'pending' | 'sending' | 'sent' | 'delivered' | 'failed';

export type MessageType =
  | 'text'
  | 'voice'
  | 'audio'
  | 'image'
  | 'video'
  | 'document'
  | 'tiktok_share'
  | 'product_share'
  | 'poll'
  | 'location'
  | 'event';

export type PresenceStatusMode = 'online' | 'busy' | 'away' | 'invisible';

export type DisappearingTimerOption = 'Off' | '24 hours' | '7 days' | '90 days';

export type StoryExpirationHours = 24 | 48 | 72;
export type StoryDisplayDurationSec = 5 | 10 | 15;
export type StoryFontStyle = 'sans' | 'display' | 'mono' | 'serif';
export type StoryTextAlign = 'left' | 'center' | 'right';

export type StoryPrivacyOption =
  | 'Everyone'
  | 'Friends'
  | 'My contacts'
  | 'Close Friends'
  | 'My contacts except...'
  | 'Only share with...'
  | 'Custom audience';

export interface PollOption {
  id: string;
  text: string;
  votes: string[];
}

export interface PollData {
  question: string;
  allowMultiple: boolean;
  options: PollOption[];
  expiresAtMs?: number;
  closed?: boolean;
}

export interface GroupEventData {
  id: string;
  title: string;
  description?: string;
  location?: string;
  eventAtMs: number;
  reminderMinutesBefore?: number;
  createdBy: string;
  rsvps: {
    going: string[];
    maybe: string[];
    declined: string[];
  };
}

export interface LocationData {
  lat: number;
  lng: number;
  label: string;
}

export interface ReplyReference {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  type: MessageType;
  mediaUrl?: string;
  fileName?: string;
}

export interface PinnedMessageInfo {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  type: MessageType;
  pinnedByUid: string;
  pinnedAtMs: number;
}

export interface MarketplaceChatProductMeta {
  productId: string;
  name: string;
  priceBdt: number;
  originalPriceBdt?: number;
  image?: string;
  sellerId?: string;
  sellerUid?: string;
  storeName?: string;
  orderId?: string;
  groupId?: string;
}

export interface MarketplaceChatContextMeta {
  isMarketplace: boolean;
  sellerId?: string;
  sellerUid?: string;
  storeName?: string;
  lastProductId?: string;
  lastProductName?: string;
  lastProductPriceBdt?: number;
  lastProductImage?: string;
  lastOrderId?: string;
}

export interface Message {
  id: string;
  senderId: string;
  senderName?: string;
  text: string;
  timestamp: string;
  createdAtMs?: number;
  isMe: boolean;
  status?: ReceiptStatus;
  type?: MessageType;
  duration?: string;
  mediaUrl?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  mediaCaption?: string;
  sharedVideoTitle?: string;
  sharedVideoCreator?: string;
  marketplaceProduct?: MarketplaceChatProductMeta | null;
  pollData?: PollData | null;
  eventData?: GroupEventData | null;
  locationData?: LocationData | null;
  replyTo?: ReplyReference | null;
  forwarded?: boolean;
  reactions?: Record<string, string[]>;
  edited?: boolean;
  deletedForAll?: boolean;
  starred?: boolean;
  pending?: boolean;
  failed?: boolean;
  syncStatus?: MessageSyncStatus;
  clientMsgId?: string;
  aiAutoReply?: boolean;
  assistantLabel?: string;
  aiJobId?: string;
}

export interface GroupMemberInfo {
  uid: string;
  fullName: string;
  username: string;
  avatarUrl?: string;
  avatarColor: string;
  isAdmin: boolean;
  verified?: boolean;
  online?: boolean;
  lastSeenText?: string;
}

export interface Conversation {
  id: string;
  name: string;
  peerUid?: string;
  peerUsername?: string;
  verified?: boolean;
  avatar?: string;
  avatarColor: string;
  isGroup: boolean;
  description?: string;
  createdBy?: string;
  participantIds?: string[];
  adminIds?: string[];
  members?: GroupMemberInfo[];
  isFavorite: boolean;
  isPinned?: boolean;
  isArchived?: boolean;
  isMuted?: boolean;
  isBlocked?: boolean;
  blockedByPeer?: boolean;
  manualUnread?: boolean;
  disappearingTimer?: DisappearingTimerOption;
  pinnedMessage?: PinnedMessageInfo | null;
  sharedTheme?: {
    status: 'pending' | 'approved' | 'declined';
    proposedByUid: string;
    proposedByName: string;
    approvedByUid?: string;
    approvedByName?: string;
    proposedAtMs: number;
    updatedAtMs: number;
    theme: {
      presetThemeId?: string;
      themeName?: string;
      gradientPresetId?: string;
      customBgColor?: string;
      customWallpaperUrl?: string;
      wallpaperBrightness?: number;
      wallpaperOpacity?: number;
      sentBubbleColor?: string;
      receivedBubbleColor?: string;
      headerColor?: string;
      fontStyle?: 'default' | 'rounded' | 'serif' | 'mono' | 'modern' | 'handwriting';
      fontSize?: 'Small' | 'Medium' | 'Large';
      emojiStyle?: 'native' | 'large' | 'compact' | 'bouncy';
      animationEffect?: 'none' | 'aurora' | 'bubbles' | 'starfield' | 'fireflies' | 'snow' | 'neon_pulse' | 'gradient_drift';
    };
  } | null;
  isOnline?: boolean;
  presenceStatus?: PresenceStatusMode;
  lastSeen?: string;
  phone?: string;
  about?: string;
  unreadCount: number;
  lastMessageText: string;
  lastMessageTime: string;
  lastMessageAtMs?: number;
  lastMessageIsMe: boolean;
  lastMessageStatus?: ReceiptStatus;
  lastMessageType?: MessageType;
  typing?: boolean;
  typingUserNames?: string[];
  membersCount?: number;
  communityName?: string;
  hasMoreMessages?: boolean;
  messages: Message[];
}

export interface ContactRecord {
  uid: string;
  contactUid: string;
  fullName: string;
  username: string;
  avatarUrl?: string;
  avatarColor: string;
  about?: string;
  verified?: boolean;
  addedAtText?: string;
}

export interface BlockedUserRecord {
  id: string;
  blockerUid: string;
  blockedUid: string;
  blockedName: string;
  blockedUsername: string;
  createdAtText: string;
}

export interface StoryViewRecord {
  viewerUid: string;
  viewerName: string;
  viewerUsername?: string;
  viewerAvatarUrl?: string;
  viewerAvatarColor?: string;
  viewedAtText: string;
  viewedAtMs: number;
}

export interface StatusItem {
  id: string;
  type: 'image' | 'video' | 'audio' | 'text';
  authorUid?: string;
  mediaUrl?: string;
  mimeType?: string;
  text?: string;
  bgColor?: string;
  fontStyle?: StoryFontStyle;
  textAlign?: StoryTextAlign;
  stickerEmoji?: string;
  caption?: string;
  timestamp: string;
  createdAtMs?: number;
  displayDurationSec?: StoryDisplayDurationSec;
  videoDurationSec?: number;
  durationHours?: StoryExpirationHours;
  expiresAtMs?: number;
  privacy?: StoryPrivacyOption;
  allowedViewerIds?: string[];
  excludedViewerIds?: string[];
  reactions?: Record<string, string[]>;
  viewsCount: number;
  repliesCount?: number;
}

export interface StatusContact {
  id: string;
  name: string;
  username?: string;
  avatar?: string;
  avatarColor: string;
  verified?: boolean;
  isMe?: boolean;
  viewed: boolean;
  muted?: boolean;
  lastUpdated: string;
  lastCreatedAtMs?: number;
  items: StatusItem[];
}

export interface TikTokComment {
  id: string;
  author: string;
  handle: string;
  avatarColor: string;
  text: string;
  time: string;
  likes: number;
}

export interface TikTokVideo {
  id: string;
  videoUrl?: string;
  embedUrl?: string;
  tikTokVideoId?: string;
  embeddable?: boolean;
  creatorName: string;
  creatorHandle: string;
  creatorAvatar?: string;
  creatorAvatarColor: string;
  verified: boolean;
  isFollowing: boolean;
  caption: string;
  hashtags: string[];
  musicTitle: string;
  musicArtist: string;
  posterUrl?: string;
  accentGradient: string;
  durationSec: number;
  likes: number;
  isLiked: boolean;
  isSaved: boolean;
  shares: number;
  views: string;
  status: 'published' | 'hidden' | 'flagged' | 'removed';
  comments: TikTokComment[];
}

export interface CommunityGroup {
  id: string;
  name: string;
  avatarColor: string;
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
  membersCount: number;
  isAnnouncement?: boolean;
}

export interface Community {
  id: string;
  name: string;
  description: string;
  avatarColor: string;
  membersCount: number;
  createdAt: string;
  isJoined: boolean;
  inviteLink: string;
  groups: CommunityGroup[];
  createdBy?: string;
  isPublic?: boolean;
  category?: string;
  adminIds?: string[];
  coverUrl?: string;
  suspended?: boolean;
  memberIds?: string[];
}

export interface CallRecord {
  id: string;
  contactName: string;
  avatar?: string;
  avatarColor: string;
  direction: 'incoming' | 'outgoing' | 'missed';
  callType: 'audio' | 'video';
  timestamp: string;
  duration?: string;
  isGroupCall?: boolean;
}

export interface UserProfile {
  id: string;
  uid?: string;
  name: string;
  username: string;
  about: string;
  phone: string;
  email: string;
  avatar?: string;
  avatarColor: string;
  verified?: boolean;
  online?: boolean;
  presenceStatus?: PresenceStatusMode;
  lastSeen?: string;
  createdAt?: string;
  profileComplete?: boolean;
  emojiStatus?: string;
  coverUrl?: string;
  websiteUrl?: string;
  category?: string;
  location?: string;
  accountPrivacy?: DiscoverAccountPrivacy;
  discoverable?: boolean;
}

export interface PublicUserRecord {
  uid: string;
  fullName: string;
  username: string;
  usernameLower: string;
  avatarUrl?: string;
  avatarColor: string;
  about: string;
  verified?: boolean;
  online: boolean;
  lastSeenText: string;
  createdAtText: string;
  profileComplete: boolean;
}

export interface UserDeviceRecord {
  id: string;
  uid: string;
  deviceName: string;
  platform: string;
  userAgent: string;
  lastActiveText: string;
  createdAtText: string;
}

export interface AppSettings {
  account: {
    securityNotifications: boolean;
    twoStepVerification: boolean;
    emailVerified: boolean;
  };
  privacy: {
    lastSeen: 'Everyone' | 'My contacts' | 'Nobody';
    profilePhoto: 'Everyone' | 'My contacts' | 'Nobody';
    about: 'Everyone' | 'My contacts' | 'Nobody';
    groupPrivacy?: 'Everyone' | 'My contacts' | 'Nobody';
    status: StoryPrivacyOption;
    readReceipts: boolean;
    disappearingTimer: DisappearingTimerOption;
    appLock: boolean;
    biometricLock?: boolean;
    appLockPinHash?: string;
    blockedCount: number;
    allowProfileVisitors?: boolean;
    showMyVisitsToOthers?: boolean;
    memoryRemindersEnabled?: boolean;
    chatEffectsEnabled?: boolean;
    preferredChatEffect?: ChatEffectStyle;
    aiHarassmentShieldEnabled?: boolean;
  };
  security: {
    showSecurityNotifications: boolean;
    passkeyEnabled: boolean;
    biometricLock?: boolean;
  };
  notifications: {
    allNotificationsEnabled?: boolean;
    messageNotifications?: boolean;
    conversationTones: boolean;
    messageTone: string;
    vibrate: 'Default' | 'Short' | 'Long' | 'Off';
    highPriorityNotifications: boolean;
    groupNotifications: boolean;
    callRingtone: string;
    showMessagePreview?: boolean;
    dndEnabled?: boolean;
    dndStartHour?: number;
    dndEndHour?: number;
    bgMusicEnabled?: boolean;
  };
  chats: {
    enterIsSend: boolean;
    mediaVisibility: boolean;
    fontSize: 'Small' | 'Medium' | 'Large';
    keepChatsArchived: boolean;
    wallpaper: 'Default Dark' | 'Emerald Night' | 'Slate Minimal' | 'Obsidian';
    lastBackup: string;
    doubleTapReactionEmoji?: string;
  };
  storage: {
    useLessDataForCalls: boolean;
    autoDownloadMobile: 'Photos' | 'All media' | 'None';
    autoDownloadWifi: 'All media' | 'Photos only' | 'None';
    autoDownloadRoaming: 'None' | 'Photos only';
    dataSaverEnabled?: boolean;
    compressImagesAggressive?: boolean;
    loadMediaOnTapOnly?: boolean;
    reduceBackgroundSync?: boolean;
  };
  appearance: {
    theme: 'dark' | 'light' | 'system';
    compactDensity: boolean;
    language: string;
    winterAnimation?: boolean;
  };
}

export interface AdminUser {
  id: string;
  name: string;
  handle: string;
  email: string;
  phone: string;
  about?: string;
  avatar?: string;
  avatarColor: string;
  role: 'User' | 'Creator' | 'Moderator';
  status: 'Active' | 'Suspended' | 'Banned';
  verified: boolean;
  online?: boolean;
  lastActiveMs?: number;
  joinedAt: string;
  lastActive: string;
}

export interface AdminLiveStats {
  totalUsers: number;
  onlineUsers: number;
  offlineUsers: number;
  totalPrivateChats: number;
  totalGroups: number;
  totalMessages: number;
  totalStories: number;
  totalVideos: number;
  pendingReports: number;
}

export interface ContentReport {
  id: string;
  targetType: 'Video' | 'Reel' | 'User' | 'Group' | 'Story' | 'Message' | 'Post' | 'Community' | 'Comment';
  targetId?: string;
  targetParentId?: string;
  targetKind?: 'post' | 'video' | 'profile' | 'comment' | 'community';
  targetAuthorUid?: string;
  targetPreview?: string;
  targetName: string;
  reason: string;
  reporterUid?: string;
  reporterHandle: string;
  severity: 'High' | 'Medium' | 'Low';
  status: 'Pending' | 'Resolved' | 'Dismissed';
  createdAt: string;
  createdAtMs?: number;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  type: 'maintenance' | 'info' | 'update';
  active: boolean;
  createdAt: string;
}

export type WelcomeVoiceMode = 'tts' | 'url';

export interface SystemConfig {
  appName: string;
  emailSenderName?: string;
  allowNewRegistrations: boolean;
  enableDiscoverTab?: boolean;
  enableTikTokTab: boolean;
  enableCommunitiesTab: boolean;
  maxUploadSizeMb: number;
  messageRetentionDays: number;
  maintenanceMode: boolean;
  maintenanceTitle: string;
  maintenanceMessage: string;
  maintenanceWindow: string;
  maintenanceTimerEnabled?: boolean;
  maintenanceStartedAtMs?: number | null;
  maintenanceEndTimeMs?: number | null;
  maintenanceAutoResume?: boolean;
  maintenanceChangesSummary?: string[];
  maintenanceCompletedAtMs?: number | null;
  maintenanceLastCompletedChanges?: string[];
  maintenanceCompletionNotifId?: string;
  requireEmailVerification?: boolean;
  adminSessionTimeoutMin?: number;
  passwordMinLength?: number;
  turnServers?: string;
  turnUsername?: string;
  turnCredential?: string;
  bgMusicUrl?: string;
  bgMusicAutoPlay?: boolean;
  bgMusicVolume?: number;
  welcomeVoiceEnabled?: boolean;
  welcomeVoiceMode?: WelcomeVoiceMode;
  welcomeVoiceText?: string;
  welcomeVoiceUrl?: string;
  welcomeVoiceLang?: string;
  welcomeVoiceRate?: number;
  welcomeVoicePitch?: number;
  welcomeVoiceVolume?: number;
  splashConfig?: SplashScreenConfig;
  appUpdateConfig?: AppUpdateConfig;
  publicBackendUrl?: string;
}

export interface AppUpdateConfig {
  appId?: string;
  appName?: string;
  releaseVersion?: string;
  minRequiredVersion?: string;
  latestTitle?: string;
  description?: string;
  releaseNotes?: string;
  releaseDate?: string;
  updateUrl?: string;
  fcmTopic?: string;
  notificationsEnabled?: boolean;
  activeReleaseId?: string;
  autoApplyWhenIdle?: boolean;
  mandatory?: boolean;
  forceSyncNonce?: number;
  updatedAtMs?: number;
}

export interface ManagedAppRecord {
  id: string;
  appId: string;
  appName: string;
  platform: 'web_pwa' | 'android' | 'ios' | 'desktop';
  packageId?: string;
  currentVersion: string;
  latestVersion: string;
  minRequiredVersion: string;
  updateUrl?: string;
  fcmTopic: string;
  latestTitle?: string;
  description?: string;
  releaseNotes?: string;
  releaseDate?: string;
  mandatory: boolean;
  notificationsEnabled: boolean;
  autoApplyWhenIdle?: boolean;
  isPrimary?: boolean;
  updatedAtMs: number;
  updatedByUid?: string;
}

export interface AppUpdateReleaseRecord {
  id: string;
  appId?: string;
  appName?: string;
  version: string;
  minRequiredVersion?: string;
  title: string;
  description: string;
  releaseNotes: string;
  releaseDate: string;
  updateUrl?: string;
  fcmTopic?: string;
  notificationsEnabled: boolean;
  forceUpdate: boolean;
  autoApplyWhenIdle: boolean;
  maintenanceMode: boolean;
  status: 'draft' | 'scheduled' | 'published' | 'cancelled' | 'archived';
  scheduledAtMs?: number;
  publishedAtMs: number;
  publishedByUid: string;
  publishedByEmail?: string;
  targetedUsers: number;
  targetedDevices: number;
  deliveredDevices: number;
  failedDevices: number;
  skippedDuplicates: number;
  updatedAtMs?: number;
}

export interface UserUpdateReceiptRecord {
  id: string;
  uid: string;
  releaseId: string;
  appId?: string;
  version: string;
  title: string;
  status: 'delivered' | 'read' | 'updated';
  deliveredAtMs: number;
  readAtMs: number;
  updatedAtMs: number;
}

export interface AppInfoConfig {
  appLogoUrl: string;
  appName: string;
  appVersion: string;
  appDescription: string;
  developerName: string;
  developerEmail?: string;
  developerWebsite?: string;
  releaseDate: string;
  latestUpdatesSummary: string;
  whatsNewItems: string[];
  privacyPolicyText: string;
  termsConditionsText: string;
  contactSupportEmail: string;
  contactSupportPhone?: string;
  contactSupportUrl?: string;
  officialWebsite: string;
  copyrightText: string;
  published: boolean;
  updatedAtMs: number;
  updatedByUid?: string;
  updatedByEmail?: string;
}

export const DEFAULT_APP_INFO_CONFIG: AppInfoConfig = {
  appLogoUrl: '/pwa-192x192.png',
  appName: 'NEXUS CHAT PRO',
  appVersion: '2.27.0',
  appDescription:
    'Real-time messaging, ephemeral stories, embedded vertical video reels, communities, and live calls.',
  developerName: 'Ankon Studio',
  developerEmail: 'support@chatwithfriend.app',
  developerWebsite: 'https://chatwithfriend.app',
  releaseDate: new Date().toISOString().slice(0, 10),
  latestUpdatesSummary:
    'Improved real-time messaging responsiveness, enhanced WhatsApp-style emoji scaling, centralized Firebase update notifications, and richer social discovery.',
  whatsNewItems: [
    'Dynamic WhatsApp-style large emoji rendering for 1 to 5+ emoji messages',
    'NEXUS AI PRO assistant with instant streaming & removable chat thread',
    'Real-time Firebase centralized App Information & Multi-App Update Manager',
    'Discover Videos & Spotify Music integration',
  ],
  privacyPolicyText:
    'We respect your privacy. Messages, media, and account metadata are stored securely via Firebase Authentication, Firestore, and encrypted cloud storage. We do not sell your personal information to third parties. You can manage read receipts, last seen visibility, blocked contacts, and notification permissions anytime inside Settings.',
  termsConditionsText:
    'By using this application, you agree to communicate respectfully, comply with community guidelines, avoid spam or abusive automation, and protect your account credentials. Administrators reserve the right to moderate reported content and suspend accounts violating platform safety rules.',
  contactSupportEmail: 'support@chatwithfriend.app',
  contactSupportPhone: '',
  contactSupportUrl: '',
  officialWebsite: 'https://chatwithfriend.app',
  copyrightText: `© ${new Date().getFullYear()} NEXUS CHAT PRO. All rights reserved.`,
  published: true,
  updatedAtMs: 0,
};

export type SplashAnimationType =
  | 'fade-in'
  | 'zoom-in'
  | 'bounce'
  | 'slide-up'
  | 'rotate'
  | 'pulse'
  | 'glow'
  | '3d';

export type SplashLoadingStyle =
  | 'none'
  | 'bar'
  | 'spinner'
  | 'dots'
  | 'pulse-ring'
  | 'orbit'
  | 'skeleton-shimmer';

export interface SplashScreenConfig {
  enabled: boolean;
  brandName: string;
  textColor: string;
  backgroundColor: string;
  logoUrl: string;
  animation: SplashAnimationType;
  animationSpeed: number;
  durationMs: number;
  loadingStyle?: SplashLoadingStyle;
  loadingText?: string;
  tapToSkip?: boolean;
  showProgressIndicator?: boolean;
  customBgImageUrl?: string;
  bgEffect?: 'none' | 'gradient-wave' | 'particles' | 'floating-orbs' | 'glow';
  updatedAtMs?: number;
}

export const DEFAULT_SPLASH_SCREEN_CONFIG: SplashScreenConfig = {
  enabled: true,
  brandName: 'NEXUS',
  textColor: '#25D366',
  backgroundColor: '#0B141A',
  logoUrl: '/pwa-512x512.png',
  animation: 'fade-in',
  animationSpeed: 1.0,
  durationMs: 550,
  loadingStyle: 'none',
  loadingText: '',
  tapToSkip: true,
  showProgressIndicator: false,
  customBgImageUrl: '',
  bgEffect: 'none',
};

// ===== FEATURE CONTROL SYSTEM (35 FEATURES) =====
export type FeatureControlState = 'enabled' | 'disabled' | 'suspended';
export type FeaturePermissionTier = 'all' | 'verified_only' | 'admins_only' | 'selected_users';
export type FeatureVisibilityMode = 'visible' | 'hidden';
export type FeatureCategoryKey = 'chat' | 'calls' | 'status' | 'social' | 'offline' | 'nextgen' | 'friendship';

export interface FeatureControlEntry {
  state: FeatureControlState;
  permission: FeaturePermissionTier;
  visibility: FeatureVisibilityMode;
  dailyLimit?: number;
  maxSizeMb?: number;
  reason?: string;
  allowedUids?: string[];
  hiddenForUids?: string[];
}

export interface FeatureFlagsConfig {
  chat: {
    privateMessaging: FeatureControlEntry;
    groupMessaging: FeatureControlEntry;
    voiceMessages: FeatureControlEntry;
    imageSharing: FeatureControlEntry;
    videoSharing: FeatureControlEntry;
    fileSharing: FeatureControlEntry;
    messageReactions: FeatureControlEntry;
    messageEditing: FeatureControlEntry;
    messageDeletion: FeatureControlEntry;
    messageForwarding: FeatureControlEntry;
    readReceipts: FeatureControlEntry;
    typingIndicators: FeatureControlEntry;
    onlineStatus: FeatureControlEntry;
    lastSeen: FeatureControlEntry;
  };
  calls: {
    voiceCalls: FeatureControlEntry;
    videoCalls: FeatureControlEntry;
    groupCalls: FeatureControlEntry;
  };
  status: {
    imageStories: FeatureControlEntry;
    videoStories: FeatureControlEntry;
    audioStories: FeatureControlEntry;
    textStories: FeatureControlEntry;
    storyReactions: FeatureControlEntry;
    storyReplies: FeatureControlEntry;
  };
  social: {
    communities: FeatureControlEntry;
    userSearch: FeatureControlEntry;
    userProfiles: FeatureControlEntry;
    contacts: FeatureControlEntry;
    tiktokFeed: FeatureControlEntry;
    videoComments: FeatureControlEntry;
    videoLikes: FeatureControlEntry;
    followingSystem: FeatureControlEntry;
    discover: FeatureControlEntry;
  };
  offline: {
    offlineChatCache: FeatureControlEntry;
    pendingMessageQueue: FeatureControlEntry;
    automaticSync: FeatureControlEntry;
  };
  nextgen: {
    aiCompanion: FeatureControlEntry;
    livePresence: FeatureControlEntry;
    messageTranslator: FeatureControlEntry;
    voiceToText: FeatureControlEntry;
    scheduledMessages: FeatureControlEntry;
    personalChatUniverse: FeatureControlEntry;
    memoryLane: FeatureControlEntry;
    smartGroupPolls: FeatureControlEntry;
    privateChatVault: FeatureControlEntry;
    nexusConnectQr: FeatureControlEntry;
  };
  friendship: {
    timeCapsule: FeatureControlEntry;
    ourJourney: FeatureControlEntry;
    digitalGarden: FeatureControlEntry;
    virtualPet: FeatureControlEntry;
    listenTogether: FeatureControlEntry;
    specialCountdown: FeatureControlEntry;
    friendshipQuiz: FeatureControlEntry;
    sharedGoals: FeatureControlEntry;
    digitalLetter: FeatureControlEntry;
    surpriseGift: FeatureControlEntry;
    messageInBottle: FeatureControlEntry;
    memoryScrapbook: FeatureControlEntry;
    moodCalendar: FeatureControlEntry;
    secretDiary: FeatureControlEntry;
    voiceDiary: FeatureControlEntry;
    aiMemorySearch: FeatureControlEntry;
    customChatEffects: FeatureControlEntry;
    memoryNotifications: FeatureControlEntry;
    profileVisitors: FeatureControlEntry;
    customProfileBadges: FeatureControlEntry;
  };
  updatedAtMs?: number;
}

const makeDefaultFeature = (overrides?: Partial<FeatureControlEntry>): FeatureControlEntry => ({
  state: 'enabled',
  permission: 'all',
  visibility: 'visible',
  ...overrides,
});

export const DEFAULT_FEATURE_FLAGS: FeatureFlagsConfig = {
  chat: {
    privateMessaging: makeDefaultFeature({ dailyLimit: 5000 }),
    groupMessaging: makeDefaultFeature({ dailyLimit: 2500 }),
    voiceMessages: makeDefaultFeature({ maxSizeMb: 50 }),
    imageSharing: makeDefaultFeature({ maxSizeMb: 20 }),
    videoSharing: makeDefaultFeature({ maxSizeMb: 2000 }),
    fileSharing: makeDefaultFeature({ maxSizeMb: 300 }),
    messageReactions: makeDefaultFeature(),
    messageEditing: makeDefaultFeature(),
    messageDeletion: makeDefaultFeature(),
    messageForwarding: makeDefaultFeature({ dailyLimit: 50 }),
    readReceipts: makeDefaultFeature(),
    typingIndicators: makeDefaultFeature(),
    onlineStatus: makeDefaultFeature(),
    lastSeen: makeDefaultFeature(),
  },
  calls: {
    voiceCalls: makeDefaultFeature(),
    videoCalls: makeDefaultFeature(),
    groupCalls: makeDefaultFeature({ dailyLimit: 8 }),
  },
  status: {
    imageStories: makeDefaultFeature({ maxSizeMb: 20, dailyLimit: 30 }),
    videoStories: makeDefaultFeature({ maxSizeMb: 300, dailyLimit: 15 }),
    audioStories: makeDefaultFeature({ maxSizeMb: 50, dailyLimit: 20 }),
    textStories: makeDefaultFeature({ dailyLimit: 40 }),
    storyReactions: makeDefaultFeature(),
    storyReplies: makeDefaultFeature(),
  },
  social: {
    communities: makeDefaultFeature(),
    userSearch: makeDefaultFeature(),
    userProfiles: makeDefaultFeature(),
    contacts: makeDefaultFeature({ dailyLimit: 500 }),
    tiktokFeed: makeDefaultFeature(),
    videoComments: makeDefaultFeature(),
    videoLikes: makeDefaultFeature(),
    followingSystem: makeDefaultFeature(),
    discover: makeDefaultFeature(),
  },
  offline: {
    offlineChatCache: makeDefaultFeature(),
    pendingMessageQueue: makeDefaultFeature({ dailyLimit: 100 }),
    automaticSync: makeDefaultFeature(),
  },
  nextgen: {
    aiCompanion: makeDefaultFeature({ dailyLimit: 60 }),
    livePresence: makeDefaultFeature(),
    messageTranslator: makeDefaultFeature({ dailyLimit: 120 }),
    voiceToText: makeDefaultFeature({ dailyLimit: 40, maxSizeMb: 8 }),
    scheduledMessages: makeDefaultFeature({ dailyLimit: 50 }),
    personalChatUniverse: makeDefaultFeature(),
    memoryLane: makeDefaultFeature(),
    smartGroupPolls: makeDefaultFeature(),
    privateChatVault: makeDefaultFeature(),
    nexusConnectQr: makeDefaultFeature(),
  },
  friendship: {
    timeCapsule: makeDefaultFeature(),
    ourJourney: makeDefaultFeature(),
    digitalGarden: makeDefaultFeature(),
    virtualPet: makeDefaultFeature(),
    listenTogether: makeDefaultFeature(),
    specialCountdown: makeDefaultFeature(),
    friendshipQuiz: makeDefaultFeature(),
    sharedGoals: makeDefaultFeature(),
    digitalLetter: makeDefaultFeature(),
    surpriseGift: makeDefaultFeature(),
    messageInBottle: makeDefaultFeature(),
    memoryScrapbook: makeDefaultFeature(),
    moodCalendar: makeDefaultFeature(),
    secretDiary: makeDefaultFeature(),
    voiceDiary: makeDefaultFeature(),
    aiMemorySearch: makeDefaultFeature(),
    customChatEffects: makeDefaultFeature(),
    memoryNotifications: makeDefaultFeature(),
    profileVisitors: makeDefaultFeature(),
    customProfileBadges: makeDefaultFeature(),
  },
};

// ===== MODULAR APP CUSTOMIZATION & ADMIN GOVERNANCE =====
export interface AppBrandingConfig {
  appName: string;
  emailSenderName?: string;
  tagline: string;
  accentColor: string;
  logoUrl: string;
  androidIconUrl?: string;
  supportEmail: string;
  termsUrl: string;
  privacyUrl: string;
  companyName?: string;
  companyTagline?: string;
  brandingSubtitle?: string;
  developerName?: string;
  footerText?: string;
  companyLogoUrl?: string;
  publicBackendUrl?: string;
  enabledModules: {
    chats: boolean;
    updates: boolean;
    discover?: boolean;
    tiktok: boolean;
    communities: boolean;
    calls: boolean;
  };
  updatedAtMs?: number;
}

export const DEFAULT_APP_BRANDING: AppBrandingConfig = {
  appName: 'NEXUS CHAT PRO',
  emailSenderName: 'NEXUS CHAT PRO',
  tagline: 'Private Messaging & Social Platform',
  accentColor: '#25D366',
  logoUrl: '/pwa-192x192.png',
  androidIconUrl: '',
  supportEmail: 'support@chatwithfriend.app',
  termsUrl: '',
  privacyUrl: '',
  companyName: 'Nexus Interactive Ltd.',
  companyTagline: 'Secure Real-Time Messaging',
  brandingSubtitle: 'DEVELOPED & OPERATED BY',
  developerName: 'Nexus Core Engineering',
  footerText: 'Encrypted Real-Time Messaging Platform',
  companyLogoUrl: '',
  publicBackendUrl: '',
  enabledModules: {
    chats: true,
    updates: true,
    discover: true,
    tiktok: true,
    communities: true,
    calls: true,
  },
};

export type AdminRoleId = 'super_admin' | 'moderator' | 'support' | 'analyst';

export interface AdminRolePermissions {
  manageAdmins: boolean;
  manageFeatures: boolean;
  manageSecurity: boolean;
  moderateUsers: boolean;
  moderateContent: boolean;
  viewChatsMetadata: boolean;
  manageSystemConfig: boolean;
  manageAnimations?: boolean;
  exportBackups: boolean;
  viewAuditLogs: boolean;
}

export type AdminRoleMatrix = Record<AdminRoleId, AdminRolePermissions>;

export const DEFAULT_ADMIN_ROLES: AdminRoleMatrix = {
  super_admin: {
    manageAdmins: true,
    manageFeatures: true,
    manageSecurity: true,
    moderateUsers: true,
    moderateContent: true,
    viewChatsMetadata: true,
    manageSystemConfig: true,
    manageAnimations: true,
    exportBackups: true,
    viewAuditLogs: true,
  },
  moderator: {
    manageAdmins: false,
    manageFeatures: false,
    manageSecurity: false,
    moderateUsers: true,
    moderateContent: true,
    viewChatsMetadata: true,
    manageSystemConfig: false,
    manageAnimations: true,
    exportBackups: false,
    viewAuditLogs: true,
  },
  support: {
    manageAdmins: false,
    manageFeatures: false,
    manageSecurity: false,
    moderateUsers: false,
    moderateContent: false,
    viewChatsMetadata: false,
    manageSystemConfig: false,
    manageAnimations: false,
    exportBackups: false,
    viewAuditLogs: true,
  },
  analyst: {
    manageAdmins: false,
    manageFeatures: false,
    manageSecurity: false,
    moderateUsers: false,
    moderateContent: false,
    viewChatsMetadata: true,
    manageSystemConfig: false,
    manageAnimations: false,
    exportBackups: false,
    viewAuditLogs: true,
  },
};

export interface AdminMemberRecord {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRoleId;
  active: boolean;
  createdAtText: string;
  addedByUid?: string;
  grantId?: string;
}

export interface AdminEmailGrantRecord {
  id: string;
  email: string;
  role: Exclude<AdminRoleId, 'super_admin'>;
  active: boolean;
  grantedByUid: string;
  grantedByEmail?: string;
  targetUid?: string;
  note?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AdminInviteRecord {
  id: string;
  targetEmail: string;
  role: AdminRoleId;
  createdByUid: string;
  createdAtText: string;
  expiresAtMs: number;
  used: boolean;
  usedByUid?: string;
}

export interface ActivityLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  target: string;
  details: string;
  ipAddress?: string;
  userAgent?: string;
  createdAtMs: number;
  createdAtText: string;
}

// ===== SECURITY CENTER TYPES =====
export interface TotpStatusRecord {
  enabled: boolean;
  secretBase32?: string;
  verifiedAtMs?: number;
  backupCodeHashes?: string[];
  remainingBackupCodes?: number;
}

export interface PasskeyCredentialRecord {
  id: string;
  uid: string;
  credentialIdB64: string;
  publicKeyB64: string;
  label: string;
  authenticatorType: 'platform' | 'cross-platform';
  biometricKind?: 'fingerprint' | 'face' | 'biometric' | 'security_key';
  transports: string[];
  rpId: string;
  signCount?: number;
  deviceName?: string;
  platform?: string;
  createdAtMs: number;
  createdAtText: string;
  lastUsedText?: string;
}

export interface SecuritySessionRecord {
  id: string;
  uid: string;
  deviceId: string;
  deviceName: string;
  platform: string;
  ipAddress: string;
  userAgent: string;
  createdAtMs: number;
  lastActiveMs: number;
  lastActiveText: string;
  revoked?: boolean;
  suspicious?: boolean;
  trusted?: boolean;
  verifiedAtMs?: number;
}

export interface SecurityEventRecord {
  id: string;
  uid: string;
  eventType:
    | 'login'
    | 'suspicious_login'
    | 'device_verified'
    | 'totp_enabled'
    | 'totp_disabled'
    | 'passkey_added'
    | 'passkey_renamed'
    | 'passkey_removed'
    | 'password_changed'
    | 'sessions_revoked';
  summary: string;
  ipAddress: string;
  deviceName: string;
  acknowledged: boolean;
  createdAtMs: number;
  createdAtText: string;
}

export interface AdminLoginAttemptRecord {
  id: string;
  email: string;
  uid?: string;
  success: boolean;
  method: 'password' | 'totp' | 'passkey' | 'invite_setup' | 'super_admin_init';
  reason?: string;
  ipAddress: string;
  userAgent: string;
  createdAtMs: number;
  createdAtText: string;
}

// ===== OFFLINE QUEUE & HEADS-UP NOTIFICATIONS =====
export interface PendingQueuedMessage {
  localId: string;
  clientMsgId?: string;
  chatId: string;
  isGroup: boolean;
  text: string;
  type: MessageType;
  replyTo?: ReplyReference | null;
  createdAtMs: number;
  retryCount: number;
  syncStatus?: MessageSyncStatus;
  lastError?: string;
}

export interface HeadsUpNotificationItem {
  id: string;
  chatId: string;
  senderUid: string;
  senderName: string;
  chatName: string;
  isGroup: boolean;
  verified?: boolean;
  isOfficialAdmin?: boolean;
  avatar?: string;
  avatarColor: string;
  previews: string[];
  unreadCount: number;
  timestampLabel: string;
  arrivedAtMs: number;
}

// ===== REAL WEBRTC VOICE & VIDEO CALLS =====
export type WebRtcCallStatus = 'ringing' | 'accepted' | 'rejected' | 'busy' | 'ended' | 'timeout';

export interface WebRtcCallSignal {
  callId: string;
  callerUid: string;
  callerName: string;
  callerAvatar?: string;
  callerColor?: string;
  calleeUid: string;
  calleeName: string;
  calleeAvatar?: string;
  calleeColor?: string;
  chatId?: string;
  callType: 'audio' | 'video';
  isGroupCall: boolean;
  participantUids?: string[];
  status: WebRtcCallStatus;
  offerSdp?: string;
  answerSdp?: string;
  createdAtMs: number;
  acceptedAtMs?: number;
  endedAtMs?: number;
}

// ===== ADMIN WELCOME NOTICE POPUP =====
export type WelcomeNoticeTheme = 'emerald' | 'midnight' | 'gold' | 'crimson';
export type WelcomeNoticeAnimation = 'spring' | 'float' | 'slide' | 'zoom';
export type WelcomeNoticeFrequency = 'once_per_version' | 'every_login' | 'always';
export type WelcomeNoticeCtaAction = 'dismiss' | 'updates' | 'communities' | 'tiktok' | 'settings';

export interface WelcomeNoticeConfig {
  enabled: boolean;
  title: string;
  message: string;
  badgeText: string;
  ctaLabel: string;
  ctaAction: WelcomeNoticeCtaAction;
  theme: WelcomeNoticeTheme;
  animationStyle: WelcomeNoticeAnimation;
  showFrequency: WelcomeNoticeFrequency;
  imageUrl?: string;
  version: number;
  updatedAtMs?: number;
  updatedByEmail?: string;
}

export const DEFAULT_WELCOME_NOTICE: WelcomeNoticeConfig = {
  enabled: false,
  title: '',
  message: '',
  badgeText: '',
  ctaLabel: 'Got it',
  ctaAction: 'dismiss',
  theme: 'emerald',
  animationStyle: 'spring',
  showFrequency: 'once_per_version',
  imageUrl: '',
  version: 1,
};

// ===== NEXUS DISCOVER =====
export type DiscoverAccountPrivacy = 'public' | 'private';
export type DiscoverFollowStatus = 'accepted' | 'pending';

export interface DiscoverProfile {
  uid: string;
  fullName: string;
  username: string;
  usernameLower: string;
  avatarUrl?: string;
  avatarColor: string;
  coverUrl?: string;
  about: string;
  websiteUrl?: string;
  category?: string;
  location?: string;
  verified: boolean;
  accountPrivacy: DiscoverAccountPrivacy;
  discoverable: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  suspended?: boolean;
  online?: boolean;
  lastSeenText?: string;
  updatedAtMs?: number;
}

export interface DiscoverFollowRecord {
  id: string;
  followerUid: string;
  targetUid: string;
  followerName?: string;
  followerUsername?: string;
  followerAvatarUrl?: string;
  followerAvatarColor?: string;
  targetName?: string;
  targetUsername?: string;
  targetAvatarUrl?: string;
  targetAvatarColor?: string;
  status: DiscoverFollowStatus;
  createdAtMs: number;
}

export interface SpotifyTrackAttachment {
  trackId: string;
  trackName: string;
  artistName: string;
  albumName?: string;
  albumArtUrl?: string;
  previewUrl?: string;
  spotifyUrl: string;
  embedUrl: string;
  durationMs?: number;
}

export interface DiscoverPost {
  id: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl?: string;
  authorAvatarColor: string;
  authorVerified: boolean;
  caption: string;
  mediaUrl?: string;
  mediaType: 'text' | 'image' | 'video';
  tags?: string[];
  featured?: boolean;
  spotifyTrack?: SpotifyTrackAttachment | null;
  communityId?: string;
  communityName?: string;
  visibility: 'public' | 'followers';
  status: 'published' | 'hidden' | 'removed';
  commentsDisabled?: boolean;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  repostsCount?: number;
  savesCount?: number;
  taggedUids?: string[];
  taggedUsernames?: string[];
  trendingScore: number;
  createdAtMs: number;
  editedAtMs?: number;
  createdAtText: string;
  isLiked?: boolean;
  isReposted?: boolean;
  isSaved?: boolean;
}

export interface StoryHighlightSlide {
  id: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption?: string;
  createdAtMs: number;
}

export interface StoryHighlight {
  id: string;
  uid: string;
  title: string;
  coverUrl: string;
  slides: StoryHighlightSlide[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ProfileRepostRecord {
  id: string;
  uid: string;
  postId: string;
  authorUid: string;
  createdAtMs: number;
}

export interface DiscoverComment {
  id: string;
  postId: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl?: string;
  authorAvatarColor: string;
  authorVerified?: boolean;
  parentCommentId?: string;
  replyToAuthorName?: string;
  text: string;
  likesCount: number;
  isLiked?: boolean;
  editedAtMs?: number;
  createdAtMs: number;
  createdAtText: string;
}

export interface SuggestedFriendItem {
  profile: DiscoverProfile;
  mutualCount: number;
  mutualNames: string[];
  reason: string;
}

// ===== DISCOVER VIDEO SHARING SYSTEM =====
export type DiscoverVideoCategory =
  | 'Entertainment'
  | 'Music'
  | 'Gaming'
  | 'Tech'
  | 'Education'
  | 'Sports'
  | 'Comedy'
  | 'Lifestyle';

export interface DiscoverVideo {
  id: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl?: string;
  authorAvatarColor: string;
  authorVerified: boolean;
  caption: string;
  category: DiscoverVideoCategory | string;
  videoUrl: string;
  thumbnailUrl?: string;
  durationSec: number;
  fileSizeBytes?: number;
  tags: string[];
  taggedUids?: string[];
  taggedUsernames?: string[];
  spotifyTrack?: SpotifyTrackAttachment | null;
  visibility: 'public' | 'followers';
  status: 'published' | 'hidden' | 'removed';
  featured?: boolean;
  commentsDisabled?: boolean;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  savesCount?: number;
  trendingScore?: number;
  createdAtMs: number;
  editedAtMs?: number;
  createdAtText: string;
  isLiked?: boolean;
  isSaved?: boolean;
}

export interface DiscoverVideoComment {
  id: string;
  videoId: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl?: string;
  authorAvatarColor: string;
  authorVerified?: boolean;
  parentCommentId?: string;
  replyToAuthorName?: string;
  text: string;
  likesCount: number;
  isLiked?: boolean;
  editedAtMs?: number;
  createdAtMs: number;
  createdAtText: string;
}

export interface DiscoverUserPrefs {
  uid: string;
  hiddenPostIds: string[];
  hiddenVideoIds: string[];
  mutedUids: string[];
  notInterestedPostIds: string[];
  notInterestedTags: string[];
  notInterestedAuthorUids: string[];
  updatedAtMs: number;
}

// ===== SPOTIFY MUSIC & DISCOVER EXTRAS =====
export interface SpotifyTrackItem {
  id: string;
  name: string;
  artists: string;
  artistIds?: string[];
  albumName: string;
  albumId?: string;
  albumArtUrl: string;
  previewUrl?: string;
  spotifyUrl: string;
  embedUrl: string;
  durationMs: number;
  popularity?: number;
}

export interface SpotifyArtistItem {
  id: string;
  name: string;
  imageUrl?: string;
  genres: string[];
  followersCount: number;
  spotifyUrl: string;
}

export interface SpotifyAlbumItem {
  id: string;
  name: string;
  artists: string;
  imageUrl?: string;
  releaseDate?: string;
  totalTracks: number;
  spotifyUrl: string;
}

export interface DiscoverNotificationPrefs {
  likes: boolean;
  commentsAndReplies: boolean;
  follows: boolean;
  shares: boolean;
  videoActivity: boolean;
}

export const DEFAULT_DISCOVER_NOTIFICATION_PREFS: DiscoverNotificationPrefs = {
  likes: true,
  commentsAndReplies: true,
  follows: true,
  shares: true,
  videoActivity: true,
};

export interface UserMusicPrefsRecord {
  uid: string;
  favoriteTracks: SpotifyTrackAttachment[];
  recentTracks: SpotifyTrackAttachment[];
  discoverNotificationPrefs: DiscoverNotificationPrefs;
  updatedAtMs: number;
}

export type DiscoverNotificationType =
  | 'like'
  | 'comment'
  | 'reply'
  | 'mention'
  | 'follow'
  | 'follow_request'
  | 'follow_accepted'
  | 'share'
  | 'video_upload';

export interface DiscoverNotificationRecord {
  id: string;
  recipientUid: string;
  actorUid: string;
  actorName: string;
  actorUsername: string;
  actorAvatarUrl?: string;
  actorAvatarColor: string;
  type: DiscoverNotificationType;
  targetId?: string;
  targetKind?: 'post' | 'video' | 'profile' | 'community';
  previewText?: string;
  read: boolean;
  createdAtMs: number;
  createdAtText: string;
}

export interface DiscoverModuleConfig {
  discoverEnabled: boolean;
  videoUploadEnabled: boolean;
  musicEnabled: boolean;
  spotifyEnabled: boolean;
  allowUserCommunities: boolean;
  maxVideoSizeMb: number;
  maxVideoPostSizeMb?: number;
  videoCategories: string[];
  featuredPostIds?: string[];
  featuredVideoIds?: string[];
  updatedAtMs?: number;
}

export const DEFAULT_DISCOVER_MODULE_CONFIG: DiscoverModuleConfig = {
  discoverEnabled: true,
  videoUploadEnabled: true,
  musicEnabled: true,
  spotifyEnabled: true,
  allowUserCommunities: true,
  maxVideoSizeMb: 300,
  maxVideoPostSizeMb: 2000,
  videoCategories: [
    'Entertainment',
    'Music',
    'Gaming',
    'Tech',
    'Education',
    'Sports',
    'Comedy',
    'Lifestyle',
  ],
  featuredPostIds: [],
  featuredVideoIds: [],
};

// ===== NEXUS QR CONNECT SYSTEM =====
export type AdminQrCodeType = 'official_nexus' | 'official_profile' | 'community';

export interface AdminQrCodeRecord {
  id: string;
  type: AdminQrCodeType;
  targetId: string;
  title: string;
  subtitle?: string;
  badgeLabel?: string;
  active: boolean;
  createdByUid: string;
  createdAtMs: number;
}

export interface ResolvedQrResult {
  valid: boolean;
  kind: 'profile' | 'official_profile' | 'community' | 'official_nexus';
  targetId: string;
  qrId?: string;
  title: string;
  subtitle?: string;
  badgeLabel?: string;
  verified?: boolean;
  accountPrivacy?: DiscoverAccountPrivacy;
  profile?: DiscoverProfile;
  community?: Community;
}

// ===== NEXUS MOMENTS STORY PREFERENCES =====
export interface UserStoryPrefs {
  uid: string;
  closeFriendIds: string[];
  mutedStoryUids: string[];
}

// ===== AI API MANAGEMENT SYSTEM =====
export type AiProviderType = 'gemini' | 'openai' | 'compatible';
export type AiConnectionStatus = 'connected' | 'error' | 'untested';

export interface SanitizedAiConfig {
  id: string;
  label: string;
  provider: AiProviderType;
  model: string;
  baseUrl?: string;
  useServerEnvKey: boolean;
  keyHint: string;
  hasApiKey: boolean;
  enabled: boolean;
  isActive: boolean;
  isFallback: boolean;
  status: AiConnectionStatus;
  lastTestedAtMs?: number;
  lastTestError?: string;
  lastLatencyMs?: number;
  usageCount: number;
  successCount: number;
  errorCount: number;
  fallbackCount: number;
  lastUsedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
  updatedByUid: string;
  updatedByEmail?: string;
}

export interface AiSupportSettings {
  aiSupportEnabled: boolean;
  activeConfigId: string;
  activeLabel: string;
  activeProvider: AiProviderType;
  activeModel: string;
  fallbackConfigId: string;
  autoFallbackEnabled: boolean;
  defaultGeminiModel: string;
  connectionStatus: AiConnectionStatus;
  updatedAtMs: number;
}

export interface AiUsageSummary {
  totalRequests: number;
  totalSuccess: number;
  totalErrors: number;
  totalFallbacks: number;
  successRatePct: number;
}

export interface AdminAiDashboardResponse {
  ok: boolean;
  configs: SanitizedAiConfig[];
  settings: AiSupportSettings;
  serverEnvGeminiAvailable: boolean;
  usageSummary: AiUsageSummary;
}

export interface PublicAiSupportStatus {
  enabled: boolean;
  activeProvider: AiProviderType;
  activeModel: string;
  activeLabel: string;
  status: AiConnectionStatus;
  updatedAtMs: number;
}

// ===== DYNAMIC FEATURE MANAGEMENT, UI BUILDER, NOTIFICATIONS & FEEDBACK =====
export type DynamicIconName =
  | 'Sparkles'
  | 'Zap'
  | 'Compass'
  | 'Bell'
  | 'Gift'
  | 'Shield'
  | 'Globe'
  | 'Star'
  | 'Rocket'
  | 'MessageCircle'
  | 'BookOpen'
  | 'HelpCircle'
  | 'Headphones'
  | 'Layers'
  | 'Heart'
  | 'Megaphone'
  | 'Link2'
  | 'Flame';

export type DynamicDestinationType =
  | 'tab'
  | 'custom_page'
  | 'external_url'
  | 'settings'
  | 'profile'
  | 'notifications'
  | 'feedback'
  | 'none';

export interface CustomFeatureRecord {
  id: string;
  key: string;
  category: FeatureCategoryKey | 'custom';
  label: string;
  description: string;
  iconName: DynamicIconName;
  state: FeatureControlState;
  permission: FeaturePermissionTier;
  visibility: FeatureVisibilityMode;
  allowedUids: string[];
  hiddenForUids: string[];
  destinationType: DynamicDestinationType;
  destinationValue: string;
  reason?: string;
  createdByUid: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UserFeatureOverrideRecord {
  uid: string;
  allowedFeatures: string[];
  blockedFeatures: string[];
  hiddenFeatures: string[];
  customNote?: string;
  updatedByUid: string;
  updatedAtMs: number;
}

export type BuiltinHomeSectionId =
  | 'search_bar'
  | 'filter_chips'
  | 'archived_row'
  | 'announcement_banner'
  | 'home_actions'
  | 'home_top_sections'
  | 'meta_ai_row';

export interface DynamicUiConfig {
  showSearchBar: boolean;
  showFilterChips: boolean;
  showArchivedRow: boolean;
  showAnnouncementBanner: boolean;
  showMetaAiRow: boolean;
  showCustomActions: boolean;
  sectionOrder: BuiltinHomeSectionId[];
  updatedAtMs?: number;
}

export const DEFAULT_DYNAMIC_UI_CONFIG: DynamicUiConfig = {
  showSearchBar: true,
  showFilterChips: true,
  showArchivedRow: true,
  showAnnouncementBanner: true,
  showMetaAiRow: true,
  showCustomActions: true,
  sectionOrder: [
    'search_bar',
    'filter_chips',
    'archived_row',
    'announcement_banner',
    'home_actions',
    'home_top_sections',
    'meta_ai_row',
  ],
};

export type DynamicUiItemKind = 'button' | 'menu_item' | 'home_section';
export type DynamicUiPlacement = 'home_actions' | 'home_top_sections' | 'overflow_menu';

export interface DynamicUiItem {
  id: string;
  kind: DynamicUiItemKind;
  placement: DynamicUiPlacement;
  label: string;
  subtitle?: string;
  iconName: DynamicIconName;
  badgeText?: string;
  actionType: Exclude<DynamicDestinationType, 'none'>;
  actionTarget: string;
  visible: boolean;
  order: number;
  permission: FeaturePermissionTier;
  allowedUids: string[];
  updatedAtMs: number;
}

export interface CustomPageRecord {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  body: string;
  iconName: DynamicIconName;
  ctaLabel?: string;
  ctaActionType?: Exclude<DynamicDestinationType, 'custom_page' | 'none'>;
  ctaTarget?: string;
  published: boolean;
  permission: FeaturePermissionTier;
  allowedUids: string[];
  createdByUid: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type NotificationPriority = 'low' | 'normal' | 'high' | 'urgent';

export type NexusNotificationCategory =
  | 'payments'
  | 'subscriptions'
  | 'security'
  | 'bank_card'
  | 'messages'
  | 'admin'
  | 'games_rewards'
  | 'account';

export type NexusNotificationDestinationKind =
  | 'payment_details'
  | 'subscription'
  | 'bank_card'
  | 'bank_wallet'
  | 'security_settings'
  | 'account_settings'
  | 'messages'
  | 'discover_requests'
  | 'admin_announcement'
  | 'games_rewards'
  | 'app_updates'
  | 'notifications_center'
  | 'nexus_ai_friend'
  | 'ai_friend_settings';

export interface NexusNotificationDestination {
  kind: NexusNotificationDestinationKind;
  targetId?: string;
  subTab?: string;
  label?: string;
}

export interface SmartNotificationRecord {
  id: string;
  title: string;
  message: string;
  category?: NexusNotificationCategory;
  priority: NotificationPriority;
  targetMode: 'all' | 'selected';
  targetUids: string[];
  pushSentCount: number;
  targetedUsers?: number;
  templateId?: string;
  destination?: NexusNotificationDestination;
  createdByUid: string;
  createdByEmail?: string;
  createdAtMs: number;
}

export interface GlobalInboxNotification {
  id: string;
  uid: string;
  actorUid?: string;
  category: NexusNotificationCategory;
  eventType: string;
  title: string;
  message: string;
  details?: string;
  priority: NotificationPriority;
  read: boolean;
  readAtMs?: number;
  dedupeKey?: string;
  destination?: NexusNotificationDestination;
  metadata?: Record<string, string | number | boolean>;
  pushDeliveredCount?: number;
  createdAtMs: number;
  expiresAtMs?: number;
  source?: 'inbox' | 'admin_broadcast';
}

export interface NotificationCategoryRule {
  enabled: boolean;
  pushEnabled: boolean;
  soundEnabled: boolean;
  defaultPriority: NotificationPriority;
  label: string;
}

export interface NexusNotificationTemplate {
  id: string;
  name: string;
  category: NexusNotificationCategory;
  eventType: string;
  titleTemplate: string;
  messageTemplate: string;
  priority: NotificationPriority;
  destinationKind: NexusNotificationDestinationKind;
  enabled: boolean;
  updatedAtMs: number;
}

export interface GlobalNotificationControlConfig {
  enabled: boolean;
  categories: Record<NexusNotificationCategory, NotificationCategoryRule>;
  retentionDays: number;
  maxInboxPerUser: number;
  quietHoursRespectUserDnd: boolean;
  templates: NexusNotificationTemplate[];
  updatedAtMs: number;
  updatedByUid?: string;
  updatedByEmail?: string;
}

export interface NotificationDeliveryLog {
  logId: string;
  notifId?: string;
  category: NexusNotificationCategory;
  eventType: string;
  title: string;
  priority: NotificationPriority;
  targetMode: 'all' | 'selected' | 'single';
  targetedUsers: number;
  targetedDevices: number;
  deliveredDevices: number;
  failedDevices: number;
  expiredRemoved: number;
  status: 'delivered' | 'partial' | 'in_app_only' | 'failed' | 'skipped_disabled';
  triggeredByUid?: string;
  createdAtMs: number;
}

export interface UserNotificationReadsRecord {
  uid: string;
  readIds: string[];
  dismissedIds: string[];
  updatedAtMs: number;
}

export type UserFeedbackType = 'bug' | 'suggestion' | 'feedback';
export type UserFeedbackStatus = 'pending' | 'in_review' | 'planned' | 'resolved' | 'dismissed';

export interface UserFeedbackRecord {
  id: string;
  uid: string;
  userName: string;
  userHandle: string;
  userEmail?: string;
  type: UserFeedbackType;
  subject: string;
  message: string;
  status: UserFeedbackStatus;
  adminReply?: string;
  repliedByEmail?: string;
  repliedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface FeatureUsageDailyRecord {
  dateKey: string;
  totalEvents: number;
  counts: Record<string, number>;
  updatedAtMs: number;
}

// ===== DYNAMIC BRANDING & ANIMATION CONTROL SYSTEM =====
export type LogoAnimationStyle =
  | 'none'
  | 'pulse'
  | 'float'
  | 'spin-slow'
  | 'glow'
  | 'bounce'
  | 'breathe';

export type LogoPositionMode = 'left' | 'center' | 'floating';

export type BackgroundEffectStyle =
  | 'none'
  | 'gradient-wave'
  | 'particles'
  | 'floating-orbs'
  | 'stars';

export type ButtonAnimationStyle =
  | 'none'
  | 'smooth-lift'
  | 'glow'
  | 'ripple'
  | 'float'
  | 'spring';

export type PageTransitionStyle = 'none' | 'fade' | 'slide' | 'zoom' | 'smooth-up';

export type AnimationPageScope =
  | 'global'
  | 'auth'
  | 'chats'
  | 'updates'
  | 'discover'
  | 'communities'
  | 'settings'
  | 'profile';

export interface PageBackgroundConfig {
  effect: BackgroundEffectStyle;
  imageUrl: string;
  gradientCss: string;
  blurPx: number;
  opacity: number;
  speed: number;
  intensity: number;
}

export interface AnimationRuleItem {
  id: string;
  name: string;
  enabled: boolean;
  targetScope: AnimationPageScope;
  targetComponent: 'logo' | 'cards' | 'buttons' | 'headers' | 'notifications';
  style: string;
  durationMs: number;
  speed: number;
  direction: 'up' | 'down' | 'left' | 'right' | 'center';
  intensity: number;
}

export type AppNameAnimationStyle =
  | 'none'
  | 'slide'
  | 'push'
  | 'fade'
  | 'bounce'
  | 'zoom'
  | 'glow'
  | 'pulse'
  | 'wave'
  | 'typewriter'
  | 'flip'
  | 'shimmer';

export type GlobalAnimationSlotKey =
  | 'loginAnim'
  | 'signupAnim'
  | 'loadingAnim'
  | 'pageTransition'
  | 'buttonAnim'
  | 'chatOpenAnim'
  | 'messageAnim'
  | 'notificationAnim'
  | 'themeSelectAnim'
  | 'menuAnim'
  | 'profileAnim'
  | 'settingsAnim'
  | 'adminDashboardAnim'
  | 'modalAnim';

export type GlobalAnimationSlotStyle =
  | 'none'
  | 'fade'
  | 'slide-up'
  | 'slide-left'
  | 'zoom'
  | 'spring-pop'
  | 'bounce-funny'
  | 'glow-pulse';

export interface GlobalAnimationSlotConfig {
  enabled: boolean;
  style: GlobalAnimationSlotStyle;
  speed: number;
  durationMs: number;
}

export type GlobalAnimationSlotsMap = Record<GlobalAnimationSlotKey, GlobalAnimationSlotConfig>;

export const DEFAULT_GLOBAL_ANIMATION_SLOTS: GlobalAnimationSlotsMap = {
  loginAnim: { enabled: true, style: 'fade', speed: 1, durationMs: 260 },
  signupAnim: { enabled: true, style: 'slide-up', speed: 1, durationMs: 260 },
  loadingAnim: { enabled: true, style: 'glow-pulse', speed: 1, durationMs: 420 },
  pageTransition: { enabled: true, style: 'fade', speed: 1, durationMs: 220 },
  buttonAnim: { enabled: true, style: 'spring-pop', speed: 1, durationMs: 180 },
  chatOpenAnim: { enabled: true, style: 'slide-left', speed: 1, durationMs: 220 },
  messageAnim: { enabled: true, style: 'spring-pop', speed: 1, durationMs: 220 },
  notificationAnim: { enabled: true, style: 'slide-up', speed: 1, durationMs: 240 },
  themeSelectAnim: { enabled: true, style: 'zoom', speed: 1, durationMs: 200 },
  menuAnim: { enabled: true, style: 'zoom', speed: 1, durationMs: 180 },
  profileAnim: { enabled: true, style: 'fade', speed: 1, durationMs: 240 },
  settingsAnim: { enabled: true, style: 'slide-up', speed: 1, durationMs: 220 },
  adminDashboardAnim: { enabled: true, style: 'fade', speed: 1, durationMs: 240 },
  modalAnim: { enabled: true, style: 'spring-pop', speed: 1, durationMs: 220 },
};

export type AppLoaderStyle =
  | 'spinner'
  | 'dots'
  | 'pulse-ring'
  | 'orbit'
  | 'bar'
  | 'skeleton';

export interface AppLoadingControlConfig {
  enabled: boolean;
  loaderStyle: AppLoaderStyle;
  loadingText: string;
  showPercentage: boolean;
  skeletonShimmer: boolean;
  skeletonSpeed: number;
  pullToRefreshAnim: boolean;
  accentColor: string;
  cornerLogoEnabled?: boolean;
  cornerPosition?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
  cornerLabel?: string;
}

export interface MicroInteractionControlConfig {
  ripplesEnabled: boolean;
  rippleColor: string;
  rippleDurationMs: number;
  iconHoverEnabled: boolean;
  messageSendEffect: boolean;
  likeHeartBurst: boolean;
  badgePulseEnabled: boolean;
  cardStaggerEnabled: boolean;
  globalSpeedMultiplier: number;
}

export const DEFAULT_APP_LOADING_CONTROL: AppLoadingControlConfig = {
  enabled: true,
  loaderStyle: 'spinner',
  loadingText: 'Loading NEXUS CHAT PRO...',
  showPercentage: true,
  skeletonShimmer: true,
  skeletonSpeed: 1,
  pullToRefreshAnim: true,
  accentColor: '#25D366',
  cornerLogoEnabled: true,
  cornerPosition: 'top-right',
  cornerLabel: 'Syncing...',
};

export const DEFAULT_MICRO_INTERACTION_CONTROL: MicroInteractionControlConfig = {
  ripplesEnabled: true,
  rippleColor: '#25D366',
  rippleDurationMs: 420,
  iconHoverEnabled: true,
  messageSendEffect: true,
  likeHeartBurst: true,
  badgePulseEnabled: true,
  cardStaggerEnabled: true,
  globalSpeedMultiplier: 1,
};

export type ChatAnimationLibraryStyle =
  | 'none'
  | 'fade'
  | 'slide'
  | 'scale'
  | 'smooth-bounce'
  | 'soft-pop'
  | 'subtle-glow'
  | 'smooth-reveal';

export interface ChatIndividualAnimationItem {
  id: string;
  name: string;
  enabled: boolean;
  style: ChatAnimationLibraryStyle;
  speed: number;
  durationMs: number;
  intensity: number;
}

export interface ChatListAnimationConfig {
  enabled: boolean;
  itemEntrance: ChatIndividualAnimationItem;
  chatOpenTransition: ChatIndividualAnimationItem;
  chatCloseTransition: ChatIndividualAnimationItem;
  newMessageArrival: ChatIndividualAnimationItem;
  unreadBadge: ChatIndividualAnimationItem;
  onlineStatus: ChatIndividualAnimationItem;
  profilePicTransition: ChatIndividualAnimationItem;
  itemPress: ChatIndividualAnimationItem;
  swipeAction: ChatIndividualAnimationItem;
  messagePreviewUpdate: ChatIndividualAnimationItem;
  typingIndicator: ChatIndividualAnimationItem;
  scrollSheen: ChatIndividualAnimationItem;
  updatedAtMs?: number;
}

export const DEFAULT_CHAT_LIST_ANIMATION_CONFIG: ChatListAnimationConfig = {
  enabled: true,
  itemEntrance: {
    id: 'itemEntrance',
    name: 'Chat Item Entrance',
    enabled: true,
    style: 'smooth-reveal',
    speed: 1,
    durationMs: 240,
    intensity: 60,
  },
  chatOpenTransition: {
    id: 'chatOpenTransition',
    name: 'Chat Opening Transition',
    enabled: true,
    style: 'slide',
    speed: 1,
    durationMs: 220,
    intensity: 75,
  },
  chatCloseTransition: {
    id: 'chatCloseTransition',
    name: 'Chat Closing Transition',
    enabled: true,
    style: 'fade',
    speed: 1,
    durationMs: 180,
    intensity: 50,
  },
  newMessageArrival: {
    id: 'newMessageArrival',
    name: 'New Message Arrival',
    enabled: true,
    style: 'subtle-glow',
    speed: 1,
    durationMs: 400,
    intensity: 70,
  },
  unreadBadge: {
    id: 'unreadBadge',
    name: 'Unread Message Badge',
    enabled: true,
    style: 'soft-pop',
    speed: 1,
    durationMs: 260,
    intensity: 65,
  },
  onlineStatus: {
    id: 'onlineStatus',
    name: 'Online Status Indicator',
    enabled: true,
    style: 'smooth-bounce',
    speed: 1,
    durationMs: 600,
    intensity: 60,
  },
  profilePicTransition: {
    id: 'profilePicTransition',
    name: 'Profile Picture Transition',
    enabled: true,
    style: 'scale',
    speed: 1,
    durationMs: 200,
    intensity: 50,
  },
  itemPress: {
    id: 'itemPress',
    name: 'Chat Item Press / Touch',
    enabled: true,
    style: 'scale',
    speed: 1,
    durationMs: 120,
    intensity: 40,
  },
  swipeAction: {
    id: 'swipeAction',
    name: 'Swipe Action Reveal',
    enabled: true,
    style: 'smooth-reveal',
    speed: 1,
    durationMs: 220,
    intensity: 70,
  },
  messagePreviewUpdate: {
    id: 'messagePreviewUpdate',
    name: 'Message Preview Update',
    enabled: true,
    style: 'fade',
    speed: 1,
    durationMs: 200,
    intensity: 50,
  },
  typingIndicator: {
    id: 'typingIndicator',
    name: 'Typing Indicator Animation',
    enabled: true,
    style: 'smooth-bounce',
    speed: 1,
    durationMs: 480,
    intensity: 60,
  },
  scrollSheen: {
    id: 'scrollSheen',
    name: 'Chat List Scrolling Animation',
    enabled: true,
    style: 'fade',
    speed: 1,
    durationMs: 250,
    intensity: 40,
  },
};

export interface MotionSystemConfig {
  masterEnabled: boolean;
  speedMultiplier: number; // 0.5 - 2.0
  intensity: number; // 0.25 - 1.5
  respectReducedMotion: boolean;
  principles: {
    sinkSpring: {
      enabled: boolean;
      pressScale: number; // 0.90 - 0.98 (default 0.95)
    };
    pullResistance: {
      enabled: boolean;
      ratio: number; // 0.20 - 0.55 (default 0.35)
    };
    rollingDigits: {
      enabled: boolean;
      staggerMs: number; // 40 - 160 (default 100)
      durationMs: number; // 250 - 950 (default 600)
    };
    liftReorder: {
      enabled: boolean;
      liftScale: number; // 1.02 - 1.08 (default 1.05)
      slideMs: number; // 120 - 350 (default 200)
    };
    easeOutNav: {
      enabled: boolean;
      durationMs: number; // 180 - 600 (default 350)
    };
    drawWinSuccess: {
      enabled: boolean;
      durationMs: number; // 250 - 800 (default 470)
    };
  };
}

export const DEFAULT_MOTION_SYSTEM_CONFIG: MotionSystemConfig = {
  masterEnabled: true,
  speedMultiplier: 1.0,
  intensity: 1.0,
  respectReducedMotion: true,
  principles: {
    sinkSpring: { enabled: true, pressScale: 0.95 },
    pullResistance: { enabled: true, ratio: 0.35 },
    rollingDigits: { enabled: true, staggerMs: 100, durationMs: 600 },
    liftReorder: { enabled: true, liftScale: 1.05, slideMs: 200 },
    easeOutNav: { enabled: true, durationMs: 350 },
    drawWinSuccess: { enabled: true, durationMs: 470 },
  },
};

export interface AppAnimationConfig {
  enabled: boolean;
  lightweightMode: boolean;
  respectReducedMotion: boolean;
  logo: {
    enabled: boolean;
    style: LogoAnimationStyle;
    sizeScale: number;
    position: LogoPositionMode;
    speed: number;
  };
  appNameAnim?: {
    enabled: boolean;
    style: AppNameAnimationStyle;
    speed: number;
    direction: 'left' | 'right' | 'up' | 'down';
  };
  globalBackground: PageBackgroundConfig;
  pageBackgrounds: Partial<Record<Exclude<AnimationPageScope, 'global'>, PageBackgroundConfig>>;
  buttons: {
    enabled: boolean;
    style: ButtonAnimationStyle;
    durationMs: number;
    intensity: number;
  };
  pageTransition: {
    enabled: boolean;
    style: PageTransitionStyle;
    durationMs: number;
  };
  globalAnimations?: Partial<GlobalAnimationSlotsMap>;
  loadingControl?: AppLoadingControlConfig;
  interactionControl?: MicroInteractionControlConfig;
  chatListAnimations?: ChatListAnimationConfig;
  motionSystem?: MotionSystemConfig;
  rules: AnimationRuleItem[];
  updatedAtMs?: number;
}

export const DEFAULT_PAGE_BACKGROUND: PageBackgroundConfig = {
  effect: 'none',
  imageUrl: '',
  gradientCss: '',
  blurPx: 0,
  opacity: 0.35,
  speed: 1,
  intensity: 50,
};

export const DEFAULT_APP_ANIMATION_CONFIG: AppAnimationConfig = {
  enabled: true,
  lightweightMode: false,
  respectReducedMotion: true,
  logo: {
    enabled: false,
    style: 'none',
    sizeScale: 1,
    position: 'left',
    speed: 1,
  },
  appNameAnim: {
    enabled: false,
    style: 'none',
    speed: 1,
    direction: 'left',
  },
  globalBackground: { ...DEFAULT_PAGE_BACKGROUND },
  pageBackgrounds: {},
  buttons: {
    enabled: false,
    style: 'smooth-lift',
    durationMs: 200,
    intensity: 50,
  },
  pageTransition: {
    enabled: false,
    style: 'fade',
    durationMs: 240,
  },
  globalAnimations: { ...DEFAULT_GLOBAL_ANIMATION_SLOTS },
  loadingControl: { ...DEFAULT_APP_LOADING_CONTROL },
  interactionControl: { ...DEFAULT_MICRO_INTERACTION_CONTROL },
  chatListAnimations: { ...DEFAULT_CHAT_LIST_ANIMATION_CONFIG },
  motionSystem: {
    ...DEFAULT_MOTION_SYSTEM_CONFIG,
    principles: {
      sinkSpring: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.sinkSpring },
      pullResistance: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.pullResistance },
      rollingDigits: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.rollingDigits },
      liftReorder: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.liftReorder },
      easeOutNav: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.easeOutNav },
      drawWinSuccess: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.drawWinSuccess },
    },
  },
  rules: [],
};

export interface BrandingSnapshotRecord {
  id: string;
  label: string;
  createdByUid?: string;
  createdByEmail?: string;
  createdAtMs: number;
  branding: AppBrandingConfig;
  splashConfig: SplashScreenConfig;
  animationConfig: AppAnimationConfig;
}

// ============================================================
// SUPER ADMIN VISIBILITY, KNOWLEDGE BASE & AI SUPPORT SYSTEM
// ============================================================

export interface AdminVisibilityConfig {
  superAdminUid: string;
  superAdminUids?: string[];
  superAdminEmail: string;
  superAdminDisplayName: string;
  superAdminBio: string;
  superAdminBadge: string;
  officialBadgeEnabled?: boolean;
  officialTitle?: string;
  defaultAdminProfileVisible: boolean;
  defaultAdminChatVisible: boolean;
  updatedAtMs: number;
  updatedByUid: string;
}

export const DEFAULT_ADMIN_VISIBILITY_CONFIG: AdminVisibilityConfig = {
  superAdminUid: '',
  superAdminUids: [],
  superAdminEmail: 'ankoncosta65@gmail.com',
  superAdminDisplayName: 'Super Admin',
  superAdminBio: 'Official NEXUS CHAT PRO Super Administrator',
  superAdminBadge: 'SUPER ADMIN',
  officialBadgeEnabled: true,
  officialTitle: 'OFFICIAL NEXUS ADMIN',
  defaultAdminProfileVisible: true,
  defaultAdminChatVisible: false,
  updatedAtMs: 0,
  updatedByUid: '',
};

export interface UserAdminVisibilityRule {
  uid: string;
  email: string;
  displayName: string;
  adminProfileVisible: boolean;
  adminChatVisible: boolean;
  updatedAtMs: number;
  updatedByUid: string;
}

export type AiAssistantPersonality = 'professional' | 'friendly' | 'funny';

export type AdminAiControlAction =
  | {
      type: 'set_background_animation';
      summary: string;
      effect: BackgroundEffectStyle;
      speed: number;
      opacity: number;
      intensity: number;
    }
  | {
      type: 'set_welcome_voice';
      summary: string;
      enabled: boolean;
      mode?: 'tts' | 'url';
      text?: string;
    }
  | {
      type: 'set_goodbye_voice';
      summary: string;
      enabled: boolean;
      mode?: 'tts' | 'url';
      text?: string;
    }
  | {
      type: 'set_app_animation';
      summary: string;
      masterEnabled?: boolean;
      lightweightMode?: boolean;
      preset?: 'smooth' | 'bouncy-funny' | 'cyber-fast' | 'minimal';
    }
  | {
      type: 'set_splash_style';
      summary: string;
      enabled?: boolean;
      title?: string;
      subtitle?: string;
      animationStyle?: string;
    }
  | {
      type: 'set_maintenance';
      summary: string;
      enabled: boolean;
      message?: string;
    }
  | {
      type: 'create_announcement';
      summary: string;
      title: string;
      message: string;
      level: 'info' | 'warning' | 'success';
    }
  | {
      type: 'set_free_chat';
      summary: string;
      freeChatEnabled?: boolean;
      offlineNearbyEnabled?: boolean;
      forceDataSaverDefault?: boolean;
    }
  | {
      type: 'set_ai_personality';
      summary: string;
      personality: AiAssistantPersonality;
    };

export interface AiSupportAssistantConfig {
  aiSupportEnabled: boolean;
  autoReplyEnabled: boolean;
  assistantName: string;
  assistantBadge: string;
  welcomeMessage: string;
  escalationEnabled: boolean;
  aiPersonality?: AiAssistantPersonality;
  updatedAtMs: number;
  updatedByUid: string;
}

export const DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG: AiSupportAssistantConfig = {
  aiSupportEnabled: true,
  autoReplyEnabled: true,
  assistantName: 'NEXUS AI SUPPORT',
  assistantBadge: 'Verified AI Assistant',
  welcomeMessage:
    'Welcome to NEXUS AI SUPPORT! Ask me anything about Messaging, Discover, AI features, Privacy, Security, Notifications, Updates, or your Account.',
  escalationEnabled: true,
  aiPersonality: 'professional',
  updatedAtMs: 0,
  updatedByUid: '',
};

export type KnowledgeBaseCategory =
  | 'messaging'
  | 'discover'
  | 'ai_features'
  | 'user_profiles'
  | 'privacy'
  | 'security'
  | 'notifications'
  | 'app_updates'
  | 'account'
  | 'help_articles';

export interface KnowledgeBaseArticle {
  id: string;
  category: KnowledgeBaseCategory;
  title: string;
  summary: string;
  content: string;
  keywords: string[];
  published: boolean;
  autoSynced: boolean;
  sourceKey: string;
  createdAtMs: number;
  updatedAtMs: number;
  updatedByUid: string;
  updatedByEmail: string;
}

export type SupportHandlerMode = 'ai' | 'human_admin';

export interface SupportConversationDoc {
  uid: string;
  userName: string;
  userHandle: string;
  userEmail: string;
  handlerMode: SupportHandlerMode;
  activeAdminUid: string;
  activeAdminName: string;
  status: 'open' | 'escalated' | 'resolved';
  lastMessageText: string;
  lastSenderRole: 'user' | 'ai' | 'admin';
  unreadForAdmin: number;
  unreadForUser: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SupportMessageRecord {
  id: string;
  uid: string;
  senderRole: 'user' | 'ai' | 'admin';
  senderUid: string;
  senderName: string;
  senderBadge: string;
  text: string;
  imageDataUrl: string;
  escalated: boolean;
  requestId: string;
  createdAtMs: number;
}

export type SupportRequestPriority = 'low' | 'normal' | 'high' | 'urgent';
export type SupportRequestStatus = 'pending' | 'in_progress' | 'resolved';

export interface SupportRequestRecord {
  id: string;
  uid: string;
  userName: string;
  userEmail: string;
  subject: string;
  summary: string;
  reason: string;
  priority: SupportRequestPriority;
  status: SupportRequestStatus;
  assignedAdminUid: string;
  lastMessageText: string;
  createdAtMs: number;
  updatedAtMs: number;
  resolvedAtMs: number;
}

// ============================================================
// NEXUS FREE CHAT, SMART DATA SAVER, NEARBY OFFLINE & ZERO-RATED
// ============================================================

export type FreeChatTransport =
  | 'cloud'
  | 'nearby_ble'
  | 'nearby_wifi'
  | 'nearby_webrtc'
  | 'zero_rated_gateway';

export type FreeChatDeliveryStatus =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed';

export type FreeChatAccessMode = 'all' | 'verified_only' | 'approved_users';

export const FREE_CHAT_EXPIRED_MESSAGE = 'Your limited free chat has been used up.';

export interface FreeChatGlobalConfig {
  freeChatEnabled: boolean;
  dataSaverAllowed: boolean;
  forceDataSaverDefault: boolean;
  offlineNearbyEnabled: boolean;
  zeroRatedPartnerEnabled: boolean;
  zeroRatedPartnerName: string;
  zeroRatedEndpointUrl: string;
  zeroRatedNotes: string;
  activeAgreementVerified: boolean;
  maxFreeMessageChars: number;
  enforceLimits?: boolean;
  allowanceDurationMinutes?: number;
  maxMessagesPerUser?: number;
  accessMode?: FreeChatAccessMode;
  approvedUids?: string[];
  updatedAtMs: number;
  updatedByUid: string;
}

export const DEFAULT_FREE_CHAT_CONFIG: FreeChatGlobalConfig = {
  freeChatEnabled: true,
  dataSaverAllowed: true,
  forceDataSaverDefault: false,
  offlineNearbyEnabled: true,
  zeroRatedPartnerEnabled: false,
  zeroRatedPartnerName: '',
  zeroRatedEndpointUrl: '',
  zeroRatedNotes:
    'Zero-rated data access activates only when an active commercial & IP-whitelisting partnership exists with a mobile operator.',
  activeAgreementVerified: false,
  maxFreeMessageChars: 500,
  enforceLimits: false,
  allowanceDurationMinutes: 4320,
  maxMessagesPerUser: 0,
  accessMode: 'all',
  approvedUids: [],
  updatedAtMs: 0,
  updatedByUid: '',
};

export interface FreeChatAllowancePublicStatus {
  allowed: boolean;
  expired: boolean;
  suspended: boolean;
  accessDenied: boolean;
  freeChatEnabled: boolean;
  offlineNearbyEnabled: boolean;
  message?: string;
}

export interface FreeChatAdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  usedMessages: number;
  usedBytes: number;
  firstUsedAtMs: number;
  expiresAtMs: number;
  remainingMs: number;
  suspended: boolean;
  approved: boolean;
  expired: boolean;
  status: 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' | 'NOT_STARTED';
  lastActiveAtMs: number;
  lastPlatform: string;
  lastError?: string;
}

export interface FreeChatSystemErrorRecord {
  id: string;
  tsMs: number;
  source:
    | 'free_chat_send'
    | 'allowance'
    | 'nearby_bridge'
    | 'webrtc'
    | 'bluetooth'
    | 'wifi_direct'
    | 'crypto'
    | 'sync';
  code: string;
  message: string;
  uid?: string;
  platform?: string;
}

export interface FreeChatNearbyDeviceTelemetry {
  deviceId: string;
  uid: string;
  displayName: string;
  platform: 'android_apk' | 'android_web' | 'web';
  bluetoothEnabled: boolean;
  wifiDirectEnabled: boolean;
  webrtcAvailable: boolean;
  discoveryActive: boolean;
  connectedPeersCount: number;
  activeTransports: string[];
  offlinePacketsSent: number;
  offlinePacketsReceived: number;
  pendingSyncCount: number;
  syncedCount: number;
  lastSyncAtMs: number;
  updatedAtMs: number;
}

export interface FreeChatHybridStats {
  onlineMessagesSent: number;
  offlineMessagesSent: number;
  offlineMessagesReceived: number;
  pendingSyncCount: number;
  syncedMessagesCount: number;
  lastSyncAtMs: number;
  activeNearbyDevices: number;
  connectedNearbyLinks: number;
  devices: FreeChatNearbyDeviceTelemetry[];
}

export interface FreeChatThreadDoc {
  id: string;
  participantIds: string[];
  participantNames: Record<string, string>;
  participantColors: Record<string, string>;
  lastMessageText: string;
  lastSenderUid: string;
  lastStatus: 'sent' | 'delivered' | 'read';
  lastTransport: FreeChatTransport;
  lastMessageAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface FreeChatMessageRecord {
  id: string;
  threadId: string;
  clientMsgId: string;
  senderUid: string;
  recipientUid: string;
  senderName: string;
  participantIds: string[];
  text: string;
  transport: FreeChatTransport;
  byteSize: number;
  status: FreeChatDeliveryStatus;
  createdAtMs: number;
}

export interface FreeChatPendingItem {
  clientMsgId: string;
  threadId: string;
  recipientUid: string;
  recipientName: string;
  recipientColor: string;
  text: string;
  transport: FreeChatTransport;
  createdAtMs: number;
  retryCount: number;
  lastError?: string;
}

export interface NearbyPeerRecord {
  peerId: string;
  name: string;
  transport:
    | 'native_android_nearby'
    | 'native_bluetooth'
    | 'native_wifi_direct'
    | 'web_bluetooth'
    | 'webrtc_local'
    | 'broadcast_local';
  connected: boolean;
  connectionState?: 'discovered' | 'connecting' | 'connected' | 'disconnected';
  consentStatus?: 'pending_in' | 'pending_out' | 'accepted' | 'declined';
  fingerprint?: string;
  ecdhPublicKeyJwk?: JsonWebKey;
  encryptedReady?: boolean;
  queuedCount?: number;
  nexusUid?: string;
  signalStrength?: number;
  lastSeenMs: number;
  note?: string;
}

export interface NearbyMessagePacket {
  packetId: string;
  senderUid: string;
  senderName: string;
  recipientUid?: string;
  peerId: string;
  text: string;
  encrypted?: boolean;
  iv?: string;
  ciphertext?: string;
  transport: FreeChatTransport;
  direction: 'in' | 'out';
  status: FreeChatDeliveryStatus;
  byteSize: number;
  createdAtMs: number;
  ackedAtMs?: number;
  syncedToCloud?: boolean;
  syncStatus?: 'not_applicable' | 'pending_cloud' | 'synced' | 'sync_error';
  errorNote?: string;
}

// ===== NEXUS EXPERIENCE CENTER =====
export type VoiceGenderOption = 'female' | 'male';
export type VoiceLangCode = 'en-US' | 'bn-BD';
export type SoundEventCategory =
  | 'incoming'
  | 'outgoing'
  | 'group'
  | 'call'
  | 'announcement';

export type ExperienceChatBackgroundId =
  | 'default'
  | 'emerald_glass'
  | 'cyan_aurora'
  | 'midnight_grid'
  | 'obsidian_pure';

export type ExperienceBubbleStyleId = 'classic' | 'glass' | 'pill' | 'minimal';
export type ExperienceCornerStyleId = 'rounded' | 'soft' | 'sharp';
export type ExperienceThemeId =
  | 'nexus_dark'
  | 'emerald_pro'
  | 'cyan_cyber'
  | 'light_clean';

export interface ExperienceSoundItem {
  id: string;
  name: string;
  category: SoundEventCategory;
  sourceType: 'preset' | 'url' | 'upload';
  audioUrl: string;
  enabled: boolean;
  isDefault: boolean;
  sizeBytes?: number;
  createdAtMs: number;
  createdByUid?: string;
}

export type ChatThemeCategory =
  | 'Dark'
  | 'Nature'
  | 'Minimal'
  | 'Gradient'
  | 'Abstract'
  | 'Premium'
  | 'Solid Color';

export interface ChatThemePreset {
  id: string;
  name: string;
  category: ChatThemeCategory;
  subtitle: string;
  backgroundColor: string;
  backgroundCss?: string;
  sentBubbleColor: string;
  receivedBubbleColor: string;
  accent: string;
  isLight?: boolean;
}

export type ChatWallpaperPatternId =
  | 'none'
  | 'dots'
  | 'grid'
  | 'waves'
  | 'diamonds'
  | 'stars'
  | 'hexagon';

export interface ChatCustomizationPrefs {
  backgroundStyle: ExperienceChatBackgroundId;
  bubbleStyle: ExperienceBubbleStyleId;
  cornerStyle: ExperienceCornerStyleId;
  fontSize: 'Small' | 'Medium' | 'Large';
  showTimestamps: boolean;
  compactSpacing: boolean;
  themeId: ExperienceThemeId;
  presetThemeId?: string;
  category?: ChatThemeCategory;
  customBgColor?: string;
  customWallpaperUrl?: string;
  gradientPresetId?: string;
  patternId?: ChatWallpaperPatternId;
  patternColor?: string;
  patternOpacity?: number;
  patternScale?: number;
  sentBubbleColor?: string;
  receivedBubbleColor?: string;
  headerColor?: string;
  fontStyle?: 'default' | 'rounded' | 'serif' | 'mono' | 'modern' | 'handwriting';
  emojiStyle?: 'native' | 'large' | 'compact' | 'bouncy';
  wallpaperBrightness?: number;
  wallpaperOpacity?: number;
  animationEffect?: 'none' | 'aurora' | 'bubbles' | 'starfield' | 'fireflies' | 'snow' | 'neon_pulse' | 'gradient_drift';
  reducedMotion?: boolean;
}

export const DEFAULT_CHAT_CUSTOMIZATION: ChatCustomizationPrefs = {
  backgroundStyle: 'default',
  bubbleStyle: 'classic',
  cornerStyle: 'rounded',
  fontSize: 'Medium',
  showTimestamps: true,
  compactSpacing: false,
  themeId: 'nexus_dark',
  presetThemeId: 'nexus_obsidian',
  category: 'Dark',
  customBgColor: '',
  customWallpaperUrl: '',
  gradientPresetId: '',
  patternId: 'none',
  patternColor: '#25D366',
  patternOpacity: 14,
  patternScale: 36,
  sentBubbleColor: '',
  receivedBubbleColor: '',
};

export interface ExperienceCenterConfig {
  welcomeVoiceEnabled: boolean;
  welcomeVoiceMode: WelcomeVoiceMode;
  welcomeVoiceText: string;
  welcomeVoiceUrl: string;
  welcomeVoiceLang: VoiceLangCode;
  welcomeVoiceGender: VoiceGenderOption;
  welcomeVoiceVolume: number;
  goodbyeVoiceEnabled: boolean;
  goodbyeVoiceMode: WelcomeVoiceMode;
  goodbyeVoiceText: string;
  goodbyeVoiceUrl: string;
  goodbyeVoiceLang: VoiceLangCode;
  goodbyeVoiceGender: VoiceGenderOption;
  goodbyeVoiceVolume: number;
  aiVoiceAssistantEnabled: boolean;
  soundStudioEnabled: boolean;
  digitalIdentityEnabled: boolean;
  chatCustomizationEnabled: boolean;
  availableThemes: ExperienceThemeId[];
  defaultSoundIds: Record<SoundEventCategory, string>;
  defaultChatCustomization: ChatCustomizationPrefs;
  updatedAtMs: number;
  updatedByUid?: string;
}

export const DEFAULT_EXPERIENCE_CENTER_CONFIG: ExperienceCenterConfig = {
  welcomeVoiceEnabled: true,
  welcomeVoiceMode: 'tts',
  welcomeVoiceText: "Welcome to NEXUS CHAT PRO, {name}. We're glad to have you here!",
  welcomeVoiceUrl: '',
  welcomeVoiceLang: 'en-US',
  welcomeVoiceGender: 'female',
  welcomeVoiceVolume: 0.85,
  goodbyeVoiceEnabled: true,
  goodbyeVoiceMode: 'tts',
  goodbyeVoiceText: 'Goodbye, {name}. See you soon on NEXUS CHAT PRO!',
  goodbyeVoiceUrl: '',
  goodbyeVoiceLang: 'en-US',
  goodbyeVoiceGender: 'female',
  goodbyeVoiceVolume: 0.8,
  aiVoiceAssistantEnabled: true,
  soundStudioEnabled: true,
  digitalIdentityEnabled: true,
  chatCustomizationEnabled: true,
  availableThemes: ['nexus_dark', 'emerald_pro', 'cyan_cyber', 'light_clean'],
  defaultSoundIds: {
    incoming: 'preset_incoming_emerald',
    outgoing: 'preset_outgoing_tick',
    group: 'preset_group_chime',
    call: 'preset_call_nexus',
    announcement: 'preset_announce_beacon',
  },
  defaultChatCustomization: DEFAULT_CHAT_CUSTOMIZATION,
  updatedAtMs: 0,
};

export interface CompanionPrivacyConfig {
  allowChatReadOnInvoke: boolean;
  allowReplySuggestions: boolean;
  allowWriteAssist: boolean;
  allowConversationSummary: boolean;
  updatedAtMs?: number;
}

export interface TranslatorPrefs {
  preferredLanguage: string;
  autoShowOriginal: boolean;
}

export interface MemoryBookmarkRecord {
  id: string;
  chatId: string;
  messageId: string;
  preview: string;
  type: MessageType;
  mediaUrl?: string;
  createdAtMs: number;
  note?: string;
}

export interface PerChatUniversePrefs extends ChatCustomizationPrefs {
  chatId: string;
  soundId?: string;
  useSharedTheme?: boolean;
  updatedAtMs?: number;
}

export interface PrivateVaultConfig {
  lockedChatIds: string[];
  pinHash?: string;
  pinSalt?: string;
  biometricEnabled?: boolean;
  recoveryHint?: string;
  updatedAtMs?: number;
}

export interface ScheduledMessageRecord {
  id: string;
  uid: string;
  chatId: string;
  chatName: string;
  isGroup: boolean;
  recipientUid?: string;
  participantIds: string[];
  senderName: string;
  senderAvatarUrl?: string;
  text: string;
  scheduledAtMs: number;
  status: 'scheduled' | 'due' | 'delivering' | 'sent' | 'cancelled' | 'failed';
  deliveredMessageId?: string;
  error?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UserExperiencePrefs {
  uid: string;
  welcomeVoiceEnabled: boolean;
  goodbyeVoiceEnabled: boolean;
  voiceLang: VoiceLangCode;
  voiceGender: VoiceGenderOption;
  aiVoiceAutoSpeak: boolean;
  selectedSounds: Partial<Record<SoundEventCategory, string>>;
  chatCustomization: ChatCustomizationPrefs;
  chatUniverses?: Record<string, PerChatUniversePrefs>;
  companionPrivacy?: CompanionPrivacyConfig;
  translatorPrefs?: TranslatorPrefs;
  memoryBookmarks?: MemoryBookmarkRecord[];
  vaultConfig?: PrivateVaultConfig;
  updatedAtMs: number;
}

export const DEFAULT_COMPANION_PRIVACY: CompanionPrivacyConfig = {
  allowChatReadOnInvoke: false,
  allowReplySuggestions: true,
  allowWriteAssist: true,
  allowConversationSummary: false,
  updatedAtMs: 0,
};

export const DEFAULT_TRANSLATOR_PREFS: TranslatorPrefs = {
  preferredLanguage: 'en',
  autoShowOriginal: true,
};

export const DEFAULT_PRIVATE_VAULT_CONFIG: PrivateVaultConfig = {
  lockedChatIds: [],
  biometricEnabled: false,
  recoveryHint: '',
  updatedAtMs: 0,
};

export const DEFAULT_USER_EXPERIENCE_PREFS: UserExperiencePrefs = {
  uid: '',
  welcomeVoiceEnabled: true,
  goodbyeVoiceEnabled: true,
  voiceLang: 'en-US',
  voiceGender: 'female',
  aiVoiceAutoSpeak: true,
  selectedSounds: {
    incoming: 'preset_incoming_emerald',
    outgoing: 'preset_outgoing_tick',
    group: 'preset_group_chime',
    call: 'preset_call_nexus',
    announcement: 'preset_announce_beacon',
  },
  chatCustomization: DEFAULT_CHAT_CUSTOMIZATION,
  chatUniverses: {},
  companionPrivacy: DEFAULT_COMPANION_PRIVACY,
  translatorPrefs: DEFAULT_TRANSLATOR_PREFS,
  memoryBookmarks: [],
  vaultConfig: DEFAULT_PRIVATE_VAULT_CONFIG,
  updatedAtMs: 0,
};

// ===== SMART CONNECTIVITY & 72-HOUR UNLIMITED CHAT =====
export type ConnectivityMode = 'online' | 'connecting' | 'offline';

export interface ConnectivitySnapshot {
  mode: ConnectivityMode;
  navigatorOnline: boolean;
  serverReachable: boolean;
  rtdbConnected: boolean | null;
  isSyncing: boolean;
  effectiveType?: string;
  serverClockOffsetMs: number;
  lastCheckedAtMs: number;
  lastOnlineAtMs: number;
}

export type UnlimitedChatAccessStatus = 'ACTIVE' | 'EXPIRED' | 'DISABLED' | 'NOT_ACTIVATED';

export interface GlobalUnlimitedChatConfig {
  id: 'global';
  enabled: boolean;
  status: UnlimitedChatAccessStatus;
  activatedAtMs: number;
  expiresAtMs: number;
  durationHours: number;
  activatedByUid: string;
  activatedByEmail: string;
  updatedAtMs: number;
  note?: string;
}

export const UNLIMITED_CHAT_72H_MS = 72 * 60 * 60 * 1000;

export const DEFAULT_GLOBAL_UNLIMITED_CHAT_CONFIG: GlobalUnlimitedChatConfig = {
  id: 'global',
  enabled: false,
  status: 'NOT_ACTIVATED',
  activatedAtMs: 0,
  expiresAtMs: 0,
  durationHours: 72,
  activatedByUid: '',
  activatedByEmail: '',
  updatedAtMs: 0,
  note: '',
};

export interface UserChatAccessRecord {
  uid: string;
  email: string;
  displayName?: string;
  status: UnlimitedChatAccessStatus;
  enabled: boolean;
  activatedAtMs: number;
  expiresAtMs: number;
  grantedByUid: string;
  grantedByEmail: string;
  updatedAtMs: number;
  note?: string;
}

export interface PendingMessageSyncRecord {
  id: string;
  uid: string;
  chatId: string;
  clientMsgId: string;
  status: MessageSyncStatus;
  createdAtMs: number;
  syncedAtMs: number;
}

// ===== META AI FRIEND CONFIGURATION & USAGE =====
export type MetaAiPersonalityId =
  | 'friendly'
  | 'professional'
  | 'funny'
  | 'poetic'
  | 'study_buddy';

export type MetaAiAvailabilityTier = 'all' | 'verified_only' | 'admins_only' | 'paused';

export interface MetaAiFriendConfig {
  enabled: boolean;
  displayName: string;
  avatarUrl: string;
  badgeText: string;
  tagline: string;
  welcomeMessage: string;
  availability: MetaAiAvailabilityTier;
  defaultPersonality: MetaAiPersonalityId;
  voiceChatEnabled: boolean;
  imageUnderstandingEnabled: boolean;
  bilingualBnEnEnabled: boolean;
  totalMessagesCount?: number;
  dailyMessagesCount?: number;
  lastUsedAtMs?: number;
  updatedAtMs: number;
  updatedByUid?: string;
}

export const DEFAULT_META_AI_FRIEND_CONFIG: MetaAiFriendConfig = {
  enabled: true,
  displayName: 'Meta AI',
  avatarUrl: '',
  badgeText: 'AI',
  tagline: 'Ask anything in English or বাংলা',
  welcomeMessage:
    'Hi! I am Meta AI, your friendly bilingual AI companion. Ask me anything in English or বাংলা, brainstorm ideas, translate chats, or share a photo to analyze.',
  availability: 'all',
  defaultPersonality: 'friendly',
  voiceChatEnabled: true,
  imageUnderstandingEnabled: true,
  bilingualBnEnEnabled: true,
  totalMessagesCount: 0,
  dailyMessagesCount: 0,
  lastUsedAtMs: 0,
  updatedAtMs: 0,
};

// ===== CUSTOM PROFILE BADGES & PROFILE VISITORS =====
export interface CustomBadgeDefinition {
  id: string;
  label: string;
  emoji: string;
  color: string;
  description?: string;
  active: boolean;
  createdAtMs: number;
  createdByUid?: string;
  updatedAtMs: number;
}

export interface UserAssignedBadges {
  uid: string;
  badgeIds: string[];
  updatedAtMs: number;
  updatedByUid?: string;
}

export interface ProfileVisitorRecord {
  id: string;
  targetUid: string;
  visitorUid: string;
  visitorName: string;
  visitorUsername: string;
  visitorAvatarUrl?: string;
  visitorAvatarColor: string;
  visitedAtMs: number;
}

// ===== FRIENDSHIP HUB (11 SHARED SPACES FOR TWO FRIENDS) =====
export type FriendshipSpaceTab =
  | 'hub'
  | 'capsule'
  | 'journey'
  | 'garden'
  | 'pet'
  | 'listen'
  | 'countdown'
  | 'quiz'
  | 'goals'
  | 'letters'
  | 'gifts'
  | 'bottles';

export interface FriendshipRecord {
  pairId: string;
  memberIds: string[];
  memberNames?: Record<string, string>;
  friendshipStartMs?: number;
  anniversaryTitle?: string;
  theme?: string;
  updatedAtMs: number;
}

export interface TimeCapsuleRecord {
  id: string;
  pairId: string;
  senderUid: string;
  senderName: string;
  recipientUid: string;
  title: string;
  message: string;
  photoUrl?: string;
  openAtMs: number;
  openedAtMs?: number;
  openedByUid?: string;
  notifiedUnlock?: boolean;
  createdAtMs: number;
}

export interface OurJourneyEntry {
  id: string;
  pairId: string;
  authorUid: string;
  authorName: string;
  title: string;
  note: string;
  emoji?: string;
  milestoneAtMs: number;
  description?: string;
  eventDateMs?: number;
  category?: 'milestone' | 'trip' | 'celebration' | 'memory' | 'anniversary';
  photoUrl?: string;
  createdAtMs: number;
}

export type GardenPlantSpecies =
  | 'sunflower'
  | 'sakura'
  | 'rose'
  | 'lotus'
  | 'oak'
  | 'tulip'
  | 'lavender'
  | 'bonsai'
  | 'bamboo'
  | 'palm';

export type GardenThemeId = 'meadow' | 'sakura_grove' | 'starlight' | 'zen_bamboo';
export type DigitalGardenTheme = GardenThemeId;

export interface DigitalGardenSlot {
  slotId: string;
  speciesId: string;
  label: string;
  emoji: string;
  stage: 0 | 1 | 2 | 3;
  hydration: number;
  plantedByUid: string;
  plantedAtMs: number;
  lastWateredAtMs: number;
}

export interface DigitalGardenPlant {
  id: string;
  species: GardenPlantSpecies;
  label: string;
  plantedByUid: string;
  stage: number; // 1 = sprout, 2 = bud, 3 = blooming, 4 = radiant
  health: number; // 0..100
  waterCount: number;
  slotIndex: number;
  lastWateredAtMs: number;
  plantedAtMs: number;
}

export interface DigitalGardenDecoration {
  id: string;
  kind: 'lantern' | 'bench' | 'fountain' | 'butterfly' | 'fairy_lights' | 'rainbow';
  placedByUid: string;
  xPct: number;
  yPct: number;
}

export interface DigitalGardenState {
  id?: string;
  pairId: string;
  theme: DigitalGardenTheme;
  level: number;
  xp: number;
  wateringsCount: number;
  streakDays?: number;
  lastCareDayKey?: string;
  unlockedSpecies: string[];
  unlockedDecorations: string[];
  activeDecorations: string[];
  achievements: string[];
  slots: DigitalGardenSlot[];
  plants?: DigitalGardenPlant[];
  decorations?: DigitalGardenDecoration[];
  updatedAtMs: number;
}

export type VirtualPetSpecies =
  | 'cat'
  | 'puppy'
  | 'bunny'
  | 'fox'
  | 'panda'
  | 'penguin'
  | 'tiger'
  | 'lion'
  | 'dragon'
  | 'dinosaur'
  | 'wolf'
  | 'bear'
  | 'unicorn'
  | 'phoenix'
  | 'griffin'
  | 'celestial'
  | 'starlight_kit';

export interface VirtualPetState {
  id?: string;
  pairId: string;
  chatId?: string;
  chatType?: 'dm' | 'group' | 'self';
  name: string;
  species: VirtualPetSpecies;
  happiness: number; // 0..100
  hunger: number; // 0..100 (100 = full)
  energy: number; // 0..100
  xp: number;
  affectionXp?: number;
  level: number;
  accessories: string[];
  equippedAccessory?: string;
  unlockedAccessories?: string[];
  caredCount?: number;
  lastActionType?: 'adopt' | 'feed' | 'play' | 'nap' | 'hug' | 'accessory' | 'rename' | 'touch' | 'mission' | 'login' | 'achievement' | 'admin' | 'chat_message';
  lastInteractionBy: string;
  lastInteractionAtMs: number;
  lastActionText?: string;
  lastActionByName?: string;
  updatedAtMs?: number;
  // Balanced XP & Evolution metadata (optional for full backward compatibility)
  evolutionStage?: PetEvolutionStageId;
  totalXpEarned?: number;
  dailyXpDate?: string;
  dailyXpEarned?: number;
  lastXpAtMs?: number;
  xpVersion?: number;
}

export interface ListenTogetherRoom {
  id?: string;
  pairId: string;
  trackTitle: string;
  artistName: string;
  albumArtUrl?: string;
  coverUrl?: string;
  audioUrl?: string;
  spotifyUrl?: string;
  durationSec?: number;
  isPlaying: boolean;
  positionSec: number;
  updatedByUid?: string;
  updatedByName?: string;
  hostUid?: string;
  hostName?: string;
  queue: Array<{
    id: string;
    trackTitle: string;
    artistName: string;
    coverUrl?: string;
    audioUrl?: string;
    spotifyUrl?: string;
    durationSec: number;
    addedByName: string;
  }>;
  updatedAtMs: number;
}

export interface SpecialCountdownRecord {
  id: string;
  pairId: string;
  creatorUid: string;
  createdByUid?: string;
  title: string;
  emoji: string;
  targetAtMs: number;
  category: 'anniversary' | 'birthday' | 'meetup' | 'trip' | 'custom';
  notifiedMilestones?: string[];
  createdAtMs: number;
}

export interface FriendshipQuizItem {
  id: string;
  pairId: string;
  creatorUid: string;
  createdByUid?: string;
  createdByName?: string;
  question: string;
  options: string[];
  answersByUid: Record<string, string>;
  revealed: boolean;
  answers?: Record<string, { optionIndex: number; answeredAtMs: number }>;
  isDaily?: boolean;
  createdAtMs: number;
}

export interface SharedGoalRecord {
  id: string;
  pairId: string;
  creatorUid: string;
  createdByUid?: string;
  title: string;
  category: string;
  completed: boolean;
  completedByUid?: string;
  completedAtMs?: number;
  description?: string;
  targetDateMs?: number;
  checklist?: Array<{ id: string; text: string; done: boolean; completedByUid?: string }>;
  updatedAtMs?: number;
  createdAtMs: number;
}

export type LetterFontStyle = 'handwritten' | 'serif' | 'classic' | 'modern';
export type EnvelopeThemeId = 'rose' | 'sky' | 'gold' | 'midnight' | 'sakura';

export interface DigitalLetterRecord {
  id: string;
  pairId: string;
  senderUid: string;
  senderName: string;
  recipientUid?: string;
  title: string;
  subject?: string;
  body: string;
  fontStyle: LetterFontStyle;
  envelopeTheme: EnvelopeThemeId;
  openedAtMs?: number;
  createdAtMs: number;
}

export type GiftBoxStyleId = 'velvet' | 'gold' | 'cosmic' | 'pastel';

export interface SurpriseGiftRecord {
  id: string;
  pairId: string;
  senderUid: string;
  senderName: string;
  recipientUid?: string;
  title: string;
  giftTitle?: string;
  giftEmoji: string;
  cardMessage: string;
  boxStyle: GiftBoxStyleId;
  photoUrl?: string;
  openedAtMs?: number;
  unwrappedAtMs?: number;
  createdAtMs: number;
}

export interface MessageBottleRecord {
  id: string;
  pairId: string;
  senderUid: string;
  senderName: string;
  recipientUid?: string;
  note: string;
  message?: string;
  oceanTheme: 'turquoise' | 'sunset' | 'midnight' | 'coral';
  privacy: 'friend_only' | 'close_friends';
  openedAtMs?: number;
  createdAtMs: number;
}

// ===== PERSONAL SANCTUARY (MOOD CALENDAR, SECRET DIARY, VOICE DIARY, MEMORY ALBUMS, CHAT EFFECTS) =====
export type ChatEffectStyle = 'none' | 'confetti' | 'hearts' | 'fireworks' | 'sparkles' | 'petals' | 'snow';
export type ChatEffectType = ChatEffectStyle;

export type MoodId = 'happy' | 'calm' | 'excited' | 'loved' | 'tired' | 'sad' | 'focused' | 'grateful' | 'stressed';
export type MoodType = MoodId;

export interface MoodCalendarEntry {
  dateKey: string; // YYYY-MM-DD
  uid: string;
  mood: MoodId;
  emoji: string;
  note: string;
  sharedWithFriends: boolean;
  updatedAtMs: number;
}

export interface SecretDiaryEntry {
  id: string;
  uid: string;
  title: string;
  content: string;
  photoUrl?: string;
  mood?: MoodId;
  tags: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface VoiceDiaryEntry {
  id: string;
  uid: string;
  title: string;
  description: string;
  audioUrl: string;
  storagePath?: string;
  durationSec: number;
  recordedAtMs: number;
  createdAtMs: number;
}

export interface MemoryAlbumRecord {
  id: string;
  uid: string;
  title: string;
  description?: string;
  coverUrl?: string;
  sharedWithUids: string[];
  items: Array<{
    itemId: string;
    type: 'photo' | 'message' | 'voice' | 'note';
    title: string;
    text: string;
    mediaUrl?: string;
    capturedAtMs: number;
  }>;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface OnThisDayMemoryItem {
  id: string;
  source: 'bookmark' | 'journey' | 'diary' | 'album';
  title: string;
  preview: string;
  dateLabel?: string;
  photoUrl?: string;
  mediaUrl?: string;
  yearsAgo: number;
  originalDateMs?: number;
  chatId?: string;
  pairId?: string;
}

// ===== 25-FEATURE ADVANCED EXPANSION SUITE =====
export type ExpansionFeatureKey =
  | 'avatarStudio'
  | 'memoryMap'
  | 'hologramMessages'
  | 'togetherCalendar'
  | 'liveMemoryFrame'
  | 'emotionReactions'
  | 'aiVoiceAssistant'
  | 'miniGames'
  | 'achievementCenter'
  | 'yearInReview'
  | 'sharedNotes'
  | 'pollCreator'
  | 'digitalMuseum'
  | 'sharedPlaylist'
  | 'messageScheduler'
  | 'customStickerMaker'
  | 'chatThemeStore'
  | 'personalAiSummary'
  | 'smartTranslator'
  | 'birthdaySurprise'
  | 'voiceTranscriber'
  | 'moodTracker'
  | 'interactiveProfile'
  | 'customSoundEffects'
  | 'friendshipChallenges';

export type ExpansionTabId = ExpansionFeatureKey | 'hub';

export type MiniGameKind = 'tic_tac_toe' | 'quiz_battle' | 'word_chain' | 'memory_match';

export interface ExpansionThemeStoreItem {
  id: string;
  name: string;
  category: ChatThemeCategory;
  backgroundColor: string;
  backgroundCss: string;
  sentBubbleColor: string;
  receivedBubbleColor: string;
  accent: string;
  isLight?: boolean;
  featured?: boolean;
  enabled: boolean;
}

export interface ExpansionAchievementRule {
  id: string;
  title: string;
  description: string;
  emoji: string;
  points: number;
  category: 'social' | 'memories' | 'games' | 'creative';
  enabled: boolean;
}

export interface ExpansionChallengeRule {
  id: string;
  title: string;
  description: string;
  targetCount: number;
  rewardXp: number;
  period: 'weekly' | 'monthly';
  emoji: string;
  enabled: boolean;
}

export interface ExpansionConfig {
  masterEnabled: boolean;
  enabledFeatures: Record<ExpansionFeatureKey, boolean>;
  enabledMiniGames: Record<MiniGameKind, boolean>;
  supportedTranslatorLangs: string[];
  themeStoreItems: ExpansionThemeStoreItem[];
  achievementRules: ExpansionAchievementRule[];
  challengeRules: ExpansionChallengeRule[];
  updatedAtMs: number;
  updatedByUid?: string;
}

export const EXPANSION_FEATURE_META: Array<{
  key: ExpansionFeatureKey;
  title: string;
  shortDesc: string;
  category: 'social' | 'memories' | 'ai' | 'creative';
  emoji: string;
}> = [
  { key: 'avatarStudio', title: '3D Avatar Studio', shortDesc: 'Layered animated digital avatars', category: 'creative', emoji: '🧑‍🎨' },
  { key: 'memoryMap', title: 'Memory Map', shortDesc: 'Memories with consent-gated location pins', category: 'memories', emoji: '🗺️' },
  { key: 'hologramMessages', title: 'Hologram Messages', shortDesc: 'Futuristic iridescent 3D bubble FX', category: 'creative', emoji: '✨' },
  { key: 'togetherCalendar', title: 'Together Calendar', shortDesc: 'Shared friend birthdays & event dates', category: 'social', emoji: '📅' },
  { key: 'liveMemoryFrame', title: 'Live Memory Frame', shortDesc: 'Digital photo frame slideshow showcase', category: 'memories', emoji: '🖼️' },
  { key: 'emotionReactions', title: 'Emotion Reactions', shortDesc: 'Expressive mood pills & status badges', category: 'social', emoji: '🫶' },
  { key: 'aiVoiceAssistant', title: 'AI Voice Assistant', shortDesc: 'Hands-free AI helper with permission', category: 'ai', emoji: '🎙️' },
  { key: 'miniGames', title: 'Friendship Mini Games', shortDesc: '4 real-time multiplayer friend games', category: 'social', emoji: '🎮' },
  { key: 'achievementCenter', title: 'Achievement Center', shortDesc: 'Unlock milestone badges & XP trophies', category: 'social', emoji: '🏆' },
  { key: 'yearInReview', title: 'Year in Review', shortDesc: 'Shareable visual recap card export', category: 'memories', emoji: '🎊' },
  { key: 'sharedNotes', title: 'Shared Notes', shortDesc: 'Collaborative synced notes & checklists', category: 'social', emoji: '📝' },
  { key: 'pollCreator', title: 'Poll Creator', shortDesc: 'Interactive multi-choice live polls', category: 'social', emoji: '📊' },
  { key: 'digitalMuseum', title: 'Digital Museum', shortDesc: 'Curated exhibition of your milestones', category: 'memories', emoji: '🏛️' },
  { key: 'sharedPlaylist', title: 'Shared Playlist', shortDesc: 'Collaborative music queue & votes', category: 'social', emoji: '🎧' },
  { key: 'messageScheduler', title: 'Message Scheduler', shortDesc: 'Schedule future chat deliveries', category: 'creative', emoji: '⏰' },
  { key: 'customStickerMaker', title: 'Custom Sticker Maker', shortDesc: 'Draw & stamp real chat stickers', category: 'creative', emoji: '🎨' },
  { key: 'chatThemeStore', title: 'Chat Theme Store', shortDesc: 'Curated luxury & nature chat themes', category: 'creative', emoji: '🎨' },
  { key: 'personalAiSummary', title: 'Personal AI Summary', shortDesc: 'Opt-in weekly & chat recaps', category: 'ai', emoji: '🧠' },
  { key: 'smartTranslator', title: 'Smart Translator', shortDesc: 'Bangla, English & global translator', category: 'ai', emoji: '🌐' },
  { key: 'birthdaySurprise', title: 'Birthday Surprise', shortDesc: 'Celebration cards & confetti trigger', category: 'memories', emoji: '🎂' },
  { key: 'voiceTranscriber', title: 'Voice Note Transcriber', shortDesc: 'Speech-to-text for voice clips', category: 'ai', emoji: '🔊' },
  { key: 'moodTracker', title: 'Mood Tracker', shortDesc: 'Visual mood insights & friend sharing', category: 'memories', emoji: '🌈' },
  { key: 'interactiveProfile', title: 'Interactive Profile', shortDesc: '3D avatar showcase & live cheers', category: 'social', emoji: '💫' },
  { key: 'customSoundEffects', title: 'Custom Sound Effects', shortDesc: 'Interactive celebration & UI SFX', category: 'creative', emoji: '🎵' },
  { key: 'friendshipChallenges', title: 'Friendship Challenges', shortDesc: 'Weekly quests for milestone XP', category: 'social', emoji: '⚡' },
];

export const DEFAULT_EXPANSION_THEMES: ExpansionThemeStoreItem[] = [
  {
    id: 'aurora_borealis',
    name: 'Aurora Borealis',
    category: 'Nature',
    backgroundColor: '#071A1D',
    backgroundCss: 'radial-gradient(circle at 20% 20%, rgba(37,211,102,0.22), transparent 55%), radial-gradient(circle at 80% 80%, rgba(56,189,248,0.20), transparent 55%), linear-gradient(160deg, #061318 0%, #0A2029 100%)',
    sentBubbleColor: '#005C4B',
    receivedBubbleColor: '#132A35',
    accent: '#25D366',
    featured: true,
    enabled: true,
  },
  {
    id: 'sakura_dawn',
    name: 'Sakura Dawn',
    category: 'Nature',
    backgroundColor: '#FFF5F7',
    backgroundCss: 'radial-gradient(circle at 85% 15%, rgba(244,114,182,0.22), transparent 55%), linear-gradient(160deg, #FFF5F7 0%, #FCE7F3 100%)',
    sentBubbleColor: '#FBCFE8',
    receivedBubbleColor: '#FFFFFF',
    accent: '#DB2777',
    isLight: true,
    featured: true,
    enabled: true,
  },
  {
    id: 'cyber_hologram',
    name: 'Cyber Hologram',
    category: 'Premium',
    backgroundColor: '#090B1A',
    backgroundCss: 'radial-gradient(circle at 50% 10%, rgba(168,85,247,0.24), transparent 55%), linear-gradient(170deg, #070916 0%, #121736 100%)',
    sentBubbleColor: '#312E81',
    receivedBubbleColor: '#171C3A',
    accent: '#38BDF8',
    featured: true,
    enabled: true,
  },
  {
    id: 'golden_hour',
    name: 'Golden Sunset',
    category: 'Gradient',
    backgroundColor: '#1A1109',
    backgroundCss: 'radial-gradient(circle at 80% 18%, rgba(245,158,11,0.24), transparent 52%), linear-gradient(160deg, #160D06 0%, #2A190B 100%)',
    sentBubbleColor: '#78350F',
    receivedBubbleColor: '#26180E',
    accent: '#F59E0B',
    enabled: true,
  },
  {
    id: 'ocean_mist',
    name: 'Ocean Mist',
    category: 'Minimal',
    backgroundColor: '#F0F9FF',
    backgroundCss: 'radial-gradient(circle at 20% 25%, rgba(14,165,233,0.16), transparent 50%), linear-gradient(160deg, #F0F9FF 0%, #E0F2FE 100%)',
    sentBubbleColor: '#BAE6FD',
    receivedBubbleColor: '#FFFFFF',
    accent: '#0284C7',
    isLight: true,
    enabled: true,
  },
  {
    id: 'midnight_emerald',
    name: 'Emerald Studio',
    category: 'Dark',
    backgroundColor: '#0B141A',
    backgroundCss: 'radial-gradient(circle at 30% 80%, rgba(37,211,102,0.15), transparent 55%), linear-gradient(160deg, #0B141A 0%, #0F2027 100%)',
    sentBubbleColor: '#005C4B',
    receivedBubbleColor: '#202C33',
    accent: '#25D366',
    enabled: true,
  },
];

export const DEFAULT_EXPANSION_ACHIEVEMENTS: ExpansionAchievementRule[] = [
  { id: 'ach_first_avatar', title: '3D Identity', description: 'Created & saved your custom 3D Avatar', emoji: '🧑‍🎨', points: 50, category: 'creative', enabled: true },
  { id: 'ach_memory_pin', title: 'Memory Keeper', description: 'Pinned your first moment on Memory Map', emoji: '🗺️', points: 60, category: 'memories', enabled: true },
  { id: 'ach_sticker_artist', title: 'Sticker Artist', description: 'Designed a custom sticker in Sticker Maker', emoji: '🎨', points: 50, category: 'creative', enabled: true },
  { id: 'ach_game_winner', title: 'Arena Champion', description: 'Completed a Mini Game match with a friend', emoji: '🏆', points: 80, category: 'games', enabled: true },
  { id: 'ach_shared_planner', title: 'Together Planner', description: 'Added a date to Together Calendar', emoji: '📅', points: 40, category: 'social', enabled: true },
  { id: 'ach_note_taker', title: 'Co-Author', description: 'Saved a collaborative Shared Note', emoji: '📝', points: 40, category: 'social', enabled: true },
];

export const DEFAULT_EXPANSION_CHALLENGES: ExpansionChallengeRule[] = [
  { id: 'chal_memories', title: 'Pin 3 Memories', description: 'Save 3 moments on Memory Map or Live Frame', targetCount: 3, rewardXp: 120, period: 'weekly', emoji: '📌', enabled: true },
  { id: 'chal_games', title: 'Play 2 Mini Games', description: 'Finish 2 friend mini-game rounds', targetCount: 2, rewardXp: 150, period: 'weekly', emoji: '🎮', enabled: true },
  { id: 'chal_creative', title: 'Sticker & Note Streak', description: 'Create a custom sticker & shared note', targetCount: 2, rewardXp: 100, period: 'monthly', emoji: '⚡', enabled: true },
];

export const DEFAULT_EXPANSION_CONFIG: ExpansionConfig = {
  masterEnabled: true,
  enabledFeatures: {
    avatarStudio: true,
    memoryMap: true,
    hologramMessages: true,
    togetherCalendar: true,
    liveMemoryFrame: true,
    emotionReactions: true,
    aiVoiceAssistant: true,
    miniGames: true,
    achievementCenter: true,
    yearInReview: true,
    sharedNotes: true,
    pollCreator: true,
    digitalMuseum: true,
    sharedPlaylist: true,
    messageScheduler: true,
    customStickerMaker: true,
    chatThemeStore: true,
    personalAiSummary: true,
    smartTranslator: true,
    birthdaySurprise: true,
    voiceTranscriber: true,
    moodTracker: true,
    interactiveProfile: true,
    customSoundEffects: true,
    friendshipChallenges: true,
  },
  enabledMiniGames: {
    tic_tac_toe: true,
    quiz_battle: true,
    word_chain: true,
    memory_match: true,
  },
  supportedTranslatorLangs: ['en', 'bn', 'hi', 'ar', 'es', 'fr', 'ja', 'ko', 'de'],
  themeStoreItems: DEFAULT_EXPANSION_THEMES,
  achievementRules: DEFAULT_EXPANSION_ACHIEVEMENTS,
  challengeRules: DEFAULT_EXPANSION_CHALLENGES,
  updatedAtMs: 0,
};

export interface Avatar3DProfile {
  uid: string;
  skinTone: string;
  hairStyle: 'short' | 'wavy' | 'bob' | 'spiky' | 'curly' | 'bun';
  hairColor: string;
  outfitStyle: 'hoodie' | 'jacket' | 'jersey' | 'blazer';
  outfitColor: string;
  accessory: 'none' | 'glasses' | 'sunglasses' | 'headphones' | 'crown' | 'cap';
  auraColor: string;
  expression: 'smile' | 'wink' | 'cool' | 'excited';
  animationStyle: 'float' | 'tilt3d' | 'pulse' | 'none';
  updatedAtMs: number;
}

export interface MemoryMapPin {
  id: string;
  uid: string;
  authorName: string;
  title: string;
  description: string;
  placeLabel: string;
  latitude?: number | null;
  longitude?: number | null;
  locationConsentGranted: boolean;
  dateLabel: string;
  photoUrl?: string;
  visibility: 'private' | 'friends' | 'public';
  sharedWithUids: string[];
  flagged?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface TogetherCalendarEvent {
  id: string;
  pairId: string;
  creatorUid: string;
  creatorName: string;
  title: string;
  dateStr: string; // YYYY-MM-DD
  category: 'birthday' | 'anniversary' | 'meetup' | 'reminder';
  notes: string;
  emoji: string;
  reminderEnabled: boolean;
  createdAtMs: number;
}

export interface MemoryFrameItem {
  id: string;
  uid: string;
  title: string;
  caption: string;
  photoUrl: string;
  frameStyle: 'polaroid' | 'gold_gallery' | 'neon_hologram' | 'classic_wood';
  sharedWithUids: string[];
  isPublic: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MiniGameSession {
  id: string;
  gameKind: MiniGameKind;
  title: string;
  creatorUid: string;
  creatorName: string;
  playerIds: string[];
  visibility: 'open' | 'friends';
  status: 'waiting' | 'active' | 'finished';
  winnerUid?: string;
  turnUid?: string;
  board?: string[]; // 9 cells for tic_tac_toe
  words?: Array<{ uid: string; name: string; word: string }>; // word_chain
  scores: Record<string, number>;
  updatedAtMs: number;
  createdAtMs: number;
}

export interface SharedNoteRecord {
  id: string;
  pairId: string;
  authorUid: string;
  authorName: string;
  title: string;
  content: string;
  colorTheme: 'emerald' | 'amber' | 'sky' | 'rose';
  pinned: boolean;
  updatedAtMs: number;
  createdAtMs: number;
}

export interface PlaylistTrackItem {
  id: string;
  pairId: string;
  addedByUid: string;
  addedByName: string;
  title: string;
  artist: string;
  trackUrl: string;
  upvoterUids: string[];
  createdAtMs: number;
}

export interface CustomStickerItem {
  id: string;
  uid: string;
  authorName: string;
  label: string;
  dataUrl: string;
  visibility: 'private' | 'public';
  flagged?: boolean;
  createdAtMs: number;
}

export interface UserAchievementProgress {
  uid: string;
  unlockedIds: string[];
  updatedAtMs: number;
}

export interface UserPointsRecord {
  uid: string;
  displayName: string;
  points: number;
  challengeProgress: Record<string, number>;
  completedChallengeIds: string[];
  updatedAtMs: number;
}

export interface ProfileKudosRecord {
  uid: string;
  cheersCount: number;
  recentCheeredBy: string[];
  updatedAtMs: number;
}

export type SubscriptionPlanId = 'free' | 'blue_badge' | 'paid' | 'vip' | 'premium' | (string & {});
export type PlanPaymentMethod = 'bkash' | 'nagad' | string;
export type PlanBillingCycle = 'monthly' | 'yearly' | 'custom';
export type SubscriptionDurationKey = '7d' | '15d' | '30d' | '90d' | '180d' | '365d' | 'custom';
export type ManualPaymentStatus = 'pending' | 'approved' | 'rejected';

export type BadgeLifecycleStatus = 'none' | 'active' | 'expired' | 'suspended' | 'revoked';

export type FeatureAccessLevel =
  | 'everyone'
  | 'free_only'
  | 'paid_only'
  | 'vip_only'
  | 'premium_only'
  | 'selected_plans'
  | 'disabled';

export type SettingPermissionMode =
  | 'admin_controlled'
  | 'user_toggle'
  | 'vip_toggle'
  | 'read_only'
  | 'locked'
  | 'disabled';

export interface FeatureAccessPolicy {
  key: string;
  label: string;
  description: string;
  category: 'themes' | 'ai' | 'privacy' | 'games' | 'cloud' | 'chat' | 'support' | 'settings';
  accessLevel: FeatureAccessLevel;
  allowedPlans: SubscriptionPlanId[];
  permissionMode: SettingPermissionMode;
  lockedMessage?: string;
  updatedAtMs?: number;
  updatedByUid?: string;
}

export interface EvaluatedFeatureEntitlement {
  key: string;
  label: string;
  allowed: boolean;
  canToggle: boolean;
  accessLevel: FeatureAccessLevel;
  permissionMode: SettingPermissionMode;
  requiredLabel: string;
  recommendedPlanId: SubscriptionPlanId;
  reason: string;
}

export interface PurchasedTermsSnapshot {
  planId: SubscriptionPlanId;
  planName: string;
  priceBdt: number;
  currencyCode: string;
  durationDays: number;
  includedFeatureKeys: string[];
  blueVerified: boolean;
  vipBadge: boolean;
  purchasedAtMs: number;
}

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
  storageLimitMb?: number;
  badgeLabel?: string;
  highlightLabel?: string;
  isCustom?: boolean;
  blueVerified?: boolean;
  vipBadge?: boolean;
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
  accountType: string;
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
  aiTextUsedDayKey?: string;
  aiTextUsedToday?: number;
  aiTextUsedMonthKey?: string;
  aiTextUsedThisMonth?: number;
  aiImageUsedDayKey?: string;
  aiImageUsedToday?: number;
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

export interface PublicPlanBadgeRecord {
  uid: string;
  planId: SubscriptionPlanId;
  planName?: string;
  vipBadge: boolean;
  blueVerified?: boolean;
  badgeStatus?: BadgeLifecycleStatus;
  badgeExpiresAtMs?: number;
  expiresAtMs: number;
  updatedAtMs: number;
}

// ===== BACKGROUND AI JOBS =====
export type AiJobStatus =
  | 'pending'
  | 'processing'
  | 'generating'
  | 'completed'
  | 'failed'
  | 'retry_available';

export type AiJobKind = 'meta_ai' | 'support_ai' | 'official_admin_reply';

export interface AiJobRecord {
  id: string;
  clientRequestId: string;
  uid: string;
  kind: AiJobKind;
  status: AiJobStatus;
  chatId?: string;
  targetMessageId?: string;
  replyMessageId?: string;
  promptPreview: string;
  replyText?: string;
  error?: string;
  retryAvailable: boolean;
  skippedReason?: string;
  model?: string;
  provider?: 'gemini' | 'openai' | 'compatible';
  attempts: number;
  createdAtMs: number;
  updatedAtMs: number;
  completedAtMs?: number;
}

// ===== OFFICIAL ADMIN AI AUTO-REPLY =====
export type OfficialAdminAiMode = 'auto' | 'always_on' | 'manual';

export interface OfficialAdminAiConfig {
  enabled: boolean;
  mode: OfficialAdminAiMode;
  replyWhenOnline: boolean;
  discloseAiIdentity: boolean;
  autoPauseOnHumanReply: boolean;
  assistantLabel: string;
  autoWelcomeMessage: string;
  offlineGreeting: string;
  personality: 'professional' | 'friendly' | 'funny';
  languageMode: 'auto' | 'en' | 'bn' | 'banglish';
  customSystemPrompt?: string;
  cooldownSec: number;
  updatedAtMs: number;
  updatedByUid?: string;
}

export const DEFAULT_OFFICIAL_ADMIN_AI_CONFIG: OfficialAdminAiConfig = {
  enabled: true,
  mode: 'auto',
  replyWhenOnline: false,
  discloseAiIdentity: true,
  autoPauseOnHumanReply: true,
  assistantLabel: 'Nexus Admin AI Assistant',
  autoWelcomeMessage:
    'Welcome! I am the Nexus Admin AI Assistant helping Ankon Costa while he is away.',
  offlineGreeting:
    'Ankon Costa (Official Nexus Admin) is currently offline — I am Nexus Admin AI Assistant and can help you right away!',
  personality: 'friendly',
  languageMode: 'auto',
  customSystemPrompt: '',
  cooldownSec: 5,
  updatedAtMs: 0,
};

export interface OfficialAdminChatAiState {
  chatId: string;
  aiPaused: boolean;
  humanTakeover: boolean;
  lastHumanReplyAtMs?: number;
  lastAiReplyAtMs?: number;
  pausedByUid?: string;
  updatedAtMs: number;
}

// ===== AI APP GUIDE & INTERACTIVE STEP MODE =====
export type AppGuideLanguage = 'en' | 'bn' | 'banglish';

export interface AppGuideStep {
  id: string;
  titleEn: string;
  titleBn: string;
  titleBanglish: string;
  instructionEn: string;
  instructionBn: string;
  instructionBanglish: string;
  actionLabelEn?: string;
  actionLabelBn?: string;
  actionLabelBanglish?: string;
  routeTab?: MainTab;
  openSettings?: boolean;
  settingsCategory?: SettingsCategoryId;
  openGamesHub?: boolean;
  targetSelector?: string;
  isSensitive?: boolean;
  requiresConfirmation?: boolean;
}

export interface AppGuideDefinition {
  id: string;
  enabled?: boolean;
  category:
    | 'security'
    | 'privacy'
    | 'chats'
    | 'notifications'
    | 'messaging'
    | 'ai'
    | 'plans'
    | 'games'
    | 'offline';
  titleEn: string;
  titleBn: string;
  titleBanglish: string;
  summaryEn: string;
  summaryBn: string;
  summaryBanglish: string;
  sensitiveWarningEn?: string;
  sensitiveWarningBn?: string;
  sensitiveWarningBanglish?: string;
  steps: AppGuideStep[];
}

export interface AppGuideConfig {
  enabled: boolean;
  guidedModeEnabled: boolean;
  allowScreenshots: boolean;
  defaultLanguage: AppGuideLanguage;
  customTips: string[];
  customGuides?: AppGuideDefinition[];
  updatedAtMs: number;
  updatedByUid?: string;
}

export const DEFAULT_APP_GUIDE_CONFIG: AppGuideConfig = {
  enabled: true,
  guidedModeEnabled: true,
  allowScreenshots: true,
  defaultLanguage: 'en',
  customTips: [],
  customGuides: [],
  updatedAtMs: 0,
};

// ===== 22-GAME HUB & REAL-TIME MULTIPLAYER =====
export type GameId =
  | 'carrom'
  | 'pool8ball'
  | 'uno'
  | 'ludo'
  | 'chess'
  | 'checkers'
  | 'air_hockey'
  | 'bowling'
  | 'basketball'
  | 'car_racing'
  | 'snake'
  | 'tic_tac_toe'
  | 'connect_four'
  | 'sudoku'
  | 'word_search'
  | 'memory_match'
  | 'minesweeper'
  | 'fruit_slicing'
  | 'hangman'
  | 'rock_paper_scissors'
  | 'game_2048'
  | 'nexus_sky_flap';

export type GameCategory = 'board' | 'sports' | 'arcade' | 'puzzle' | 'cards';
export type GameDifficulty = 'easy' | 'medium' | 'hard';
export type GameMode = 'solo' | 'bot' | 'pass_and_play' | 'pass_play' | 'multiplayer' | 'online';

export interface GameConfigItem {
  id: GameId | string;
  name: string;
  category: GameCategory;
  enabled: boolean;
  maintenanceMode?: boolean;
  multiplayerEnabled: boolean;
  defaultDifficulty: GameDifficulty;
  pointsPerWin: number;
  featured?: boolean;
}

export interface GamesHubConfig {
  hubEnabled: boolean;
  allowOnlineMultiplayer: boolean;
  allowTournaments: boolean;
  games: Record<string, GameConfigItem>;
  updatedAtMs: number;
  updatedByUid?: string;
}

export type GameRoomStatus = 'waiting' | 'active' | 'finished' | 'abandoned';

export interface GameRoomPlayer {
  uid: string;
  name: string;
  avatar?: string;
  ready: boolean;
  connected: boolean;
  score: number;
  joinedAtMs: number;
  lastActiveMs: number;
}

export interface GameRoomState {
  roomId: string;
  code: string;
  gameId: GameId;
  status: GameRoomStatus;
  hostUid: string;
  difficulty: GameDifficulty;
  turnUid: string;
  winnerUid?: string;
  seed?: number;
  startedAtMs?: number;
  finishedAtMs?: number;
  forfeitByUid?: string;
  tournamentId?: string;
  tournamentMatchId?: string;
  completionNonce?: string;
  moveSeq?: number;
  players: Record<string, GameRoomPlayer>;
  boardState: Record<string, unknown>;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface GameInviteRecord {
  inviteId: string;
  roomId: string;
  roomCode: string;
  gameId: GameId | string;
  gameName?: string;
  fromUid: string;
  fromName: string;
  fromAvatar?: string;
  toUid: string;
  toName?: string;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  createdAtMs: number;
  respondedAtMs?: number;
}

export interface GameUserStatsRecord {
  uid: string;
  name: string;
  avatar?: string;
  totalPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  points: number;
  currentStreak: number;
  bestStreak: number;
  updatedAtMs: number;
}

export interface GameMatchHistoryRecord {
  id: string;
  gameId: GameId;
  gameName: string;
  mode: GameMode;
  outcome: 'win' | 'loss' | 'draw';
  score: number;
  pointsAwarded?: number;
  opponentName?: string;
  durationSec?: number;
  roomId?: string;
  tournamentId?: string;
  playedAtMs: number;
}

export type TournamentEntryRequirement = 'none' | 'min_points' | 'paid_or_vip' | 'vip_only';

export interface TournamentMatchNode {
  matchId: string;
  roundIndex: number;
  roundLabel: string;
  slotIndex: number;
  player1Uid?: string;
  player1Name?: string;
  player2Uid?: string;
  player2Name?: string;
  winnerUid?: string;
  winnerName?: string;
  status: 'pending' | 'ready' | 'live' | 'completed' | 'disputed' | 'bye';
  roomId?: string;
  roomCode?: string;
  scheduledAtMs?: number;
  disputeNote?: string;
  disputeByUid?: string;
  resolvedByUid?: string;
  completedAtMs?: number;
}

export type EsportsGameMode = 'solo' | 'duo' | 'trio' | 'squad';
export type EsportsTeamSize = 1 | 2 | 3 | 4;
export type EsportsTournamentStatus =
  | 'draft'
  | 'published'
  | 'open'
  | 'registration_closed'
  | 'live'
  | 'paused'
  | 'completed'
  | 'cancelled';

export interface EsportsScoringRules {
  killPoints: number;
  placementPoints: Record<string, number>;
  survivalPointsPerMin: number;
  bonusPoints: number;
}

export interface EsportsTeamParticipant {
  teamId: string;
  teamName: string;
  teamTag?: string;
  captainUid: string;
  memberUids: string[];
  members: Array<{
    uid: string;
    name: string;
    avatar?: string;
    joinedAtMs: number;
  }>;
  groupId?: string;
  groupName?: string;
  seed?: number;
  totalXp: number;
  kills: number;
  placementSum: number;
  survivalMinutes: number;
  bonusPoints: number;
  eliminatedInRound?: number;
  qualifiedRoundIndex?: number;
  finalRank?: number;
  createdAtMs: number;
}

export interface EsportsRoundMatchResult {
  resultId: string;
  roundIndex: number;
  groupId: string;
  participantId: string;
  participantName: string;
  isTeam: boolean;
  memberUids: string[];
  kills: number;
  placement: number;
  survivalMinutes: number;
  bonusPoints: number;
  calculatedXp: number;
  source: 'official_game_api' | 'admin_manual' | 'player_submission';
  verificationStatus: 'pending_verification' | 'verified' | 'disputed' | 'corrected';
  roomId?: string;
  disputeNote?: string;
  disputeByUid?: string;
  submittedByUid: string;
  verifiedByUid?: string;
  verifiedAtMs?: number;
  createdAtMs: number;
}

export interface EsportsRoundGroup {
  groupId: string;
  groupName: string;
  roundIndex: number;
  roundLabel: string;
  participantIds: string[];
  status: 'pending' | 'live' | 'verifying' | 'completed';
  roomId?: string;
  roomCode?: string;
  results: Record<string, EsportsRoundMatchResult>;
  qualifiedIds: string[];
  eliminatedIds: string[];
}

export interface EsportsRoundConfig {
  roundIndex: number;
  label: string;
  isSemiFinal?: boolean;
  isFinal?: boolean;
  groupsCount: number;
  advanceCount: number;
  status: 'pending' | 'live' | 'verifying' | 'completed';
  groups: EsportsRoundGroup[];
  startedAtMs?: number;
  completedAtMs?: number;
}

export interface EsportsStandingRow {
  participantId: string;
  name: string;
  avatar?: string;
  isTeam: boolean;
  memberUids: string[];
  totalXp: number;
  kills: number;
  bestPlacement: number;
  survivalMinutes: number;
  bonusPoints: number;
  wins: number;
  qualified: boolean;
  eliminated: boolean;
  rank: number;
  groupName?: string;
}

export interface EsportsDisputeRecord {
  disputeId: string;
  roundIndex: number;
  groupId: string;
  participantId: string;
  participantName: string;
  reason: string;
  submittedByUid: string;
  submittedByName?: string;
  status: 'open' | 'resolved' | 'rejected';
  resolutionNote?: string;
  resolvedByUid?: string;
  createdAtMs: number;
  resolvedAtMs?: number;
}

export interface EsportsRewardPayout {
  payoutId: string;
  tournamentId: string;
  tournamentTitle: string;
  rank: number;
  recipientUid: string;
  recipientName: string;
  nexusAccountId?: string;
  teamId?: string;
  teamName?: string;
  rewardType?: 'xp' | 'money' | 'both';
  pointsAwarded: number;
  moneyAwarded?: number;
  moneyCurrency?: string;
  rewardTitle: string;
  status: 'pending' | 'credited' | 'issued_manual';
  transactionId?: string;
  issuedByUid: string;
  issuedAtMs: number;
}

export interface TournamentChatMessage {
  id: string;
  tournamentId: string;
  senderUid: string;
  senderName: string;
  senderAvatar?: string;
  isOrganizer?: boolean;
  isAdmin?: boolean;
  text: string;
  roomCode?: string;
  createdAtMs: number;
}

export interface TournamentTransactionRecord {
  id?: string;
  txId: string;
  recipientUid: string;
  nexusAccountId: string;
  tournamentId: string;
  tournamentTitle: string;
  rank?: number;
  rewardType: 'xp' | 'money' | 'both';
  pointsAwarded: number;
  moneyAwarded?: number;
  moneyCurrency?: string;
  status: 'credited' | 'issued_manual';
  timestamp: number;
}

export interface EsportsGameIntegrationInfo {
  supportsOfficialResultApi: boolean;
  supportsSpectatorRoom: boolean;
  integrationLabel: string;
}

export interface GameTournamentRecord {
  id: string;
  title: string;
  description?: string;
  rulesText?: string;
  gameId: GameId | string;
  bannerUrl?: string;
  status: EsportsTournamentStatus;
  visibility?: 'public' | 'private';
  joinCode?: string;
  entryRequirement?: TournamentEntryRequirement;
  minPoints?: number;
  entryFeePts?: number;
  maxPlayers: number;
  mode?: EsportsGameMode;
  teamSize?: EsportsTeamSize;
  maxTeams?: number;
  prizeLabel: string;
  prizePoolPts?: number;
  rewardType?: 'xp' | 'money' | 'both';
  moneyPrizeAmount?: number;
  moneyCurrency?: string;
  isOfficialAdmin?: boolean;
  tournamentChatEnabled?: boolean;
  prizeBreakdown?: Array<{ rank: number; label: string; points: number }>;
  totalRounds?: number;
  currentRoundIndex?: number;
  qualifyPerRound?: number;
  scoringRules?: EsportsScoringRules;
  scheduledStartAtMs?: number;
  startedAtMs?: number;
  pausedAtMs?: number;
  publishedAtMs?: number;
  participants: Record<
    string,
    {
      uid: string;
      name: string;
      avatar?: string;
      teamId?: string;
      teamName?: string;
      pointsAtJoin?: number;
      seed?: number;
      joinedAtMs: number;
    }
  >;
  teams?: Record<string, EsportsTeamParticipant>;
  suspendedUids?: Record<string, { uid: string; reason: string; suspendedAtMs: number }>;
  rounds?: TournamentMatchNode[][];
  esportsRounds?: EsportsRoundConfig[];
  standings?: EsportsStandingRow[];
  disputes?: EsportsDisputeRecord[];
  rewards?: EsportsRewardPayout[];
  integrationInfo?: EsportsGameIntegrationInfo;
  winnerUid?: string;
  winnerName?: string;
  winnerTeamId?: string;
  winnerTeamName?: string;
  completedAtMs?: number;
  createdAtMs: number;
  updatedAtMs?: number;
  createdByUid?: string;
  createdByName?: string;
}

// === DISCORD-INSPIRED GAMING COMMUNITY & SOCIAL SYSTEM ===

export interface GamingProfile {
  uid: string;
  gamingUsername: string;
  displayName: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio: string;
  favoriteGames: string[];
  xp: number;
  level: number;
  achievements: Array<{
    id: string;
    title: string;
    icon: string;
    unlockedAtMs: number;
  }>;
  tournamentsWon: number;
  tournamentsPlayed: number;
  followersCount: number;
  followingCount: number;
  friendsCount: number;
  onlineStatus?: 'online' | 'in_game' | 'idle' | 'offline';
  currentGameName?: string;
  suspended?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface GamingFollowRecord {
  id: string;
  followerUid: string;
  targetUid: string;
  createdAtMs: number;
}

export interface GamingFriendshipRecord {
  id: string;
  requesterUid: string;
  requesterName: string;
  requesterAvatar?: string;
  recipientUid: string;
  recipientName: string;
  recipientAvatar?: string;
  memberUids: string[];
  status: 'pending' | 'accepted' | 'declined';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface GamingTeam {
  id: string;
  name: string;
  tag: string;
  logoUrl?: string;
  bannerUrl?: string;
  description: string;
  leaderUid: string;
  memberCount: number;
  wins: number;
  totalXp: number;
  tournamentsPlayed: number;
  featured?: boolean;
  suspended?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface GamingTeamMember {
  uid: string;
  teamId: string;
  username: string;
  avatarUrl?: string;
  role: 'leader' | 'moderator' | 'member';
  status: 'active' | 'invited';
  invitedByUid?: string;
  joinedAtMs: number;
}

export interface GamingCommunity {
  id: string;
  name: string;
  description: string;
  privacy: 'public' | 'private' | 'invite_only';
  inviteCode: string;
  logoUrl?: string;
  bannerUrl?: string;
  ownerUid: string;
  memberCount: number;
  featured?: boolean;
  suspended?: boolean;
  suspensionReason?: string;
  announcements?: Array<{
    id: string;
    title: string;
    body: string;
    authorUid: string;
    authorName: string;
    createdAtMs: number;
  }>;
  events?: Array<{
    id: string;
    title: string;
    gameId?: string;
    startsAtMs: number;
    description: string;
    createdByUid: string;
  }>;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface GamingCommunityMember {
  uid: string;
  communityId: string;
  username: string;
  avatarUrl?: string;
  role: 'owner' | 'admin' | 'moderator' | 'member';
  status: 'active' | 'pending' | 'muted' | 'banned';
  joinedAtMs: number;
}

export interface GamingServer {
  id: string;
  name: string;
  description: string;
  iconUrl?: string;
  bannerUrl?: string;
  ownerUid: string;
  communityId?: string;
  inviteCode: string;
  isPublic: boolean;
  memberCount: number;
  featured?: boolean;
  suspended?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface GamingServerMember {
  uid: string;
  serverId: string;
  username: string;
  avatarUrl?: string;
  role: 'owner' | 'admin' | 'moderator' | 'member';
  status: 'active' | 'muted' | 'banned';
  online?: boolean;
  lastSeenMs: number;
  joinedAtMs: number;
}

export interface GamingServerChannel {
  id: string;
  serverId: string;
  name: string;
  type: 'text' | 'announcement' | 'voice';
  category: 'general' | 'team' | 'tournament' | 'announcements' | 'voice';
  topic?: string;
  sortOrder: number;
  readOnlyForMembers?: boolean;
  voiceParticipants?: Record<
    string,
    {
      uid: string;
      username: string;
      avatarUrl?: string;
      muted: boolean;
      joinedAtMs: number;
    }
  >;
  createdAtMs: number;
}

export interface GamingChannelMessage {
  id: string;
  serverId: string;
  channelId: string;
  senderUid: string;
  senderName: string;
  senderAvatar?: string;
  senderRole?: string;
  text: string;
  attachmentUrl?: string;
  attachmentType?: 'image' | 'file';
  attachmentName?: string;
  mentions?: string[];
  reactions?: Record<string, string[]>;
  createdAtMs: number;
}

export interface GamingPost {
  id: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  communityId?: string;
  communityName?: string;
  postType: 'update' | 'achievement' | 'tournament_result' | 'recruitment';
  content: string;
  imageUrl?: string;
  achievementMeta?: {
    title: string;
    gameName: string;
    xp?: number;
    rank?: number;
  };
  mentions?: string[];
  likesCount: number;
  likedByUids?: Record<string, boolean>;
  reactions?: Record<string, string[]>;
  commentsCount: number;
  createdAtMs: number;
}

export interface GamingComment {
  id: string;
  postId: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  createdAtMs: number;
}

export interface GamingReport {
  id: string;
  targetType: 'post' | 'comment' | 'message' | 'community' | 'team' | 'server' | 'user';
  targetId: string;
  targetTitle?: string;
  targetOwnerUid?: string;
  reason: string;
  details?: string;
  reportedByUid: string;
  reportedByName: string;
  status: 'open' | 'reviewed' | 'resolved' | 'dismissed';
  resolvedByUid?: string;
  resolutionNote?: string;
  createdAtMs: number;
  resolvedAtMs?: number;
}

export interface GamingNotification {
  id: string;
  recipientUid: string;
  type:
    | 'mention'
    | 'friend_request'
    | 'team_invite'
    | 'community_invite'
    | 'tournament_update'
    | 'reward'
    | 'like'
    | 'comment';
  title: string;
  body: string;
  actorUid?: string;
  actorName?: string;
  linkTab?: string;
  linkId?: string;
  read: boolean;
  createdAtMs: number;
}

export interface GamingUserBlockMute {
  uid: string;
  blockedUids: string[];
  mutedUids: string[];
  updatedAtMs: number;
}


export interface DynamicGameDefinition {
  id: string;
  name: string;
  tagline?: string;
  description?: string;
  category: GameCategory | 'classic' | 'board' | 'arcade' | 'puzzle' | 'card' | 'strategy' | 'action' | 'sports' | 'adventure' | 'racing' | string;
  rules?: string;
  logoUrl?: string;
  bannerUrl?: string;
  emoji?: string;
  iconEmoji?: string;
  badge?: string;
  bannerBg?: string;
  accentFrom?: string;
  accentTo?: string;
  kind: 'builtin' | 'html5_bundle' | 'html5';
  templateKind?: string;
  htmlContent?: string;
  html5Bundle?: string;
  bundleUrl?: string;
  status?: 'draft' | 'published' | 'disabled';
  published?: boolean;
  featured?: boolean;
  displayOrder?: number;
  multiplayerEnabled?: boolean;
  supportsBot?: boolean;
  supportsPassAndPlay?: boolean;
  supportsOnlineMultiplayer?: boolean;
  minPlayers?: number;
  maxPlayers?: number;
  controlsHint?: string;
  pointsPerWin: number;
  maxScore: number;
  createdByUid?: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

// ===== NEXUS BANK & VIRTUAL CARD SYSTEM =====
export type NexusCardCategory = 'silver' | 'gold' | 'black';

export type NexusBankAccountStatus = 'active' | 'frozen' | 'suspended';

export type NexusBankCardStatus = 'active' | 'pending' | 'suspended' | 'revoked' | 'expired';

export type NexusCardDurationType = '1_month' | '3_months' | '6_months' | '12_months' | 'custom';

export type NexusBankPaymentMethod =
  | 'virtual_balance'
  | 'xp'
  | 'bkash'
  | 'nagad'
  | 'debit_credit_card'
  | 'admin_assigned';

export type NexusBankTransactionType =
  | 'credit'
  | 'debit'
  | 'xp_reward'
  | 'xp_conversion'
  | 'card_purchase'
  | 'card_upgrade'
  | 'card_renewal'
  | 'subscription_purchase'
  | 'subscription_renewal'
  | 'admin_adjustment'
  | 'refund'
  | 'bonus'
  | 'p2p_send'
  | 'p2p_receive'
  | 'p2p_fee'
  | 'p2p_request_send'
  | 'p2p_request_receive';

export type NexusBankTransactionStatus = 'successful' | 'pending' | 'failed';

export type NexusP2PCurrency = 'nxc' | 'xp';
export type NexusP2PMode = 'instant' | 'approval';
export type NexusP2PStatus =
  | 'pending'
  | 'processing'
  | 'successful'
  | 'rejected'
  | 'failed'
  | 'cancelled'
  | 'refunded';

export interface NexusP2PTransfer {
  transferId: string;
  senderUid: string;
  senderName: string;
  recipientUid: string;
  recipientName: string;
  currency: NexusP2PCurrency;
  amount: number;
  fee: number;
  totalDeduction: number;
  mode: NexusP2PMode;
  status: NexusP2PStatus;
  note?: string;
  previousSenderBalance: number;
  newSenderBalance: number;
  previousRecipientBalance: number;
  newRecipientBalance: number;
  rejectionReason?: string;
  approvedByUid?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface NexusP2PMoneyRequest {
  requestId: string;
  requesterUid: string;
  requesterName: string;
  payerUid: string;
  payerName: string;
  currency: NexusP2PCurrency;
  amount: number;
  note?: string;
  status: 'pending' | 'accepted' | 'rejected' | 'expired';
  expiresAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface NexusBankCategoryUpgradeRequirement {
  minLevel: number;
  minXp: number;
  label: string;
}

export interface NexusBankPaymentChannelConfig {
  enabled: boolean;
  accountNumber: string;
  accountType: 'Personal' | 'Agent' | 'Merchant';
  accountTitle: string;
  instructions: string;
}

export interface NexusBankGameXpRewards {
  win: number;
  loss: number;
  draw: number;
  onlineBonus: number;
  tournamentWin: number;
}

export interface NexusBankGatewayStatus {
  cardConfigured: boolean;
  bkashMerchantConfigured: boolean;
  nagadMerchantConfigured: boolean;
}

export interface NexusBankConfig {
  enabled: boolean;
  maintenanceMessage: string;
  silverEnabled: boolean;
  goldEnabled: boolean;
  blackEnabled: boolean;
  autoApprovalEnabled: boolean;
  manualApprovalEnabled: boolean;
  virtualBalancePaymentEnabled: boolean;
  xpPaymentEnabled: boolean;
  xpEarningEnabled: boolean;
  xpSpendingEnabled: boolean;
  p2pEnabled: boolean;
  nxcTransferEnabled: boolean;
  xpTransferEnabled: boolean;
  instantTransferEnabled: boolean;
  approvalTransferEnabled: boolean;
  nxcFeeFixed: number;
  nxcFeePercent: number;
  xpFeeFixed: number;
  xpFeePercent: number;
  minTransferAmount: number;
  maxTransferAmount: number;
  dailyTransferLimit: number;
  monthlyTransferLimit: number;
  maxDailyTransactions: number;
  dailyXpCap: number;
  gameXpRewards: NexusBankGameXpRewards;
  xpPerCredit: number;
  bdtPerNxc: number;
  minXpConversion: number;
  currencyCode: string;
  currencySymbol: string;
  defaultCardDurationType: NexusCardDurationType;
  defaultCardDurationDays: number;
  bkash: NexusBankPaymentChannelConfig;
  nagad: NexusBankPaymentChannelConfig;
  cardGatewayEnabled: boolean;
  gatewayStatus?: NexusBankGatewayStatus;
  promoDiscountPercent: number;
  specialOfferText: string;
  categoryBenefits: Record<NexusCardCategory, string[]>;
  upgradeRequirements: Record<NexusCardCategory, NexusBankCategoryUpgradeRequirement>;
  updatedAtMs: number;
  updatedByUid: string;
}

export const DEFAULT_NEXUS_BANK_CONFIG: NexusBankConfig = {
  enabled: true,
  maintenanceMessage: 'NEXUS BANK maintenance in progress. Card operations will resume shortly.',
  silverEnabled: true,
  goldEnabled: true,
  blackEnabled: true,
  autoApprovalEnabled: true,
  manualApprovalEnabled: false,
  virtualBalancePaymentEnabled: true,
  xpPaymentEnabled: true,
  xpEarningEnabled: true,
  xpSpendingEnabled: true,
  p2pEnabled: true,
  nxcTransferEnabled: true,
  xpTransferEnabled: true,
  instantTransferEnabled: true,
  approvalTransferEnabled: true,
  nxcFeeFixed: 0,
  nxcFeePercent: 0,
  xpFeeFixed: 0,
  xpFeePercent: 0,
  minTransferAmount: 1,
  maxTransferAmount: 50000,
  dailyTransferLimit: 100000,
  monthlyTransferLimit: 500000,
  maxDailyTransactions: 25,
  dailyXpCap: 1500,
  gameXpRewards: {
    win: 40,
    loss: 10,
    draw: 20,
    onlineBonus: 15,
    tournamentWin: 120,
  },
  xpPerCredit: 10,
  bdtPerNxc: 2,
  minXpConversion: 50,
  currencyCode: 'NXC',
  currencySymbol: 'NXC',
  defaultCardDurationType: '3_months',
  defaultCardDurationDays: 90,
  bkash: {
    enabled: true,
    accountNumber: '01700000000',
    accountType: 'Personal',
    accountTitle: 'NEXUS BANK Official',
    instructions: 'Send exact BDT total via bKash Send Money or Payment, then enter your sender number and TrxID.',
  },
  nagad: {
    enabled: true,
    accountNumber: '01700000000',
    accountType: 'Personal',
    accountTitle: 'NEXUS BANK Official',
    instructions: 'Send exact BDT total via Nagad Send Money or Payment, then enter your sender number and TrxID.',
  },
  cardGatewayEnabled: true,
  promoDiscountPercent: 0,
  specialOfferText: '',
  categoryBenefits: {
    silver: [
      'Official Virtual NEXUS Silver Card Identity',
      'Standard XP-to-Balance Wallet Conversion',
      'Instant In-App Card Store & Ledger Access',
      'Verified Cardholder Badge on Profile Card',
    ],
    gold: [
      'Everything in Silver + Priority Card Processing',
      '5% Bonus Discount on Future Card Store Drops',
      'Priority Support & Tournament Showcase Crest',
      'Enhanced Gold Filigree Custom Accent Options',
    ],
    black: [
      'Founder-Class Brushed Obsidian Virtual Card',
      '10% Member Discount on Special Edition Drops',
      'VIP Priority Ledger Verification & Prestige Title',
      'Exclusive Obsidian & Platinum Card Engraving',
    ],
  },
  upgradeRequirements: {
    silver: { minLevel: 1, minXp: 0, label: 'Open to all verified accounts' },
    gold: { minLevel: 3, minXp: 250, label: 'Recommended Level 3+ or 250+ earned XP' },
    black: { minLevel: 8, minXp: 1000, label: 'Recommended Level 8+ or 1,000+ earned XP' },
  },
  updatedAtMs: 0,
  updatedByUid: 'system',
};

export interface NexusBankCatalogCard {
  catalogId: string;
  title: string;
  category: NexusCardCategory;
  subtitle: string;
  description: string;
  priceCredits: number;
  priceBdt?: number;
  xpPrice: number;
  discountPercent: number;
  stockTotal: number;
  stockRemaining: number;
  soldCount: number;
  maxPerUser: number;
  published: boolean;
  available: boolean;
  benefits: string[];
  badgeText: string;
  cardStylePreset: string;
  defaultDurationType?: NexusCardDurationType;
  defaultDurationDays?: number;
  createdAtMs: number;
  updatedAtMs: number;
  createdByUid?: string;
}

export interface NexusBankAccount {
  uid: string;
  displayName: string;
  email: string;
  avatarUrl: string;
  verified: boolean;
  balance: number;
  currencyCode: string;
  currencySymbol: string;
  totalCredited: number;
  totalDebited: number;
  xpEarnedTotal: number;
  xpAdminBonus: number;
  xpConvertedTotal: number;
  xpSpentTotal: number;
  xpAvailable: number;
  dailyXpEarned?: number;
  dailyXpDayKey?: string;
  level: number;
  activeCardId: string;
  status: NexusBankAccountStatus;
  notificationsEnabled: boolean;
  txAlertsEnabled: boolean;
  promoAlertsEnabled: boolean;
  memberSinceYear: number;
  lastP2pTransferId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface NexusBankCard {
  cardId: string;
  catalogId: string;
  uid: string;
  ownerName: string;
  ownerAvatar: string;
  ownerVerified: boolean;
  cardholderName: string;
  cardNumberFormatted: string;
  last4: string;
  cardIdCode: string;
  expiryDate: string;
  memberSince: string;
  category: NexusCardCategory;
  title: string;
  status: NexusBankCardStatus;
  benefits: string[];
  customAccent: string;
  showQrOnCard: boolean;
  nicknameLabel: string;
  isDefault: boolean;
  lockedByUser?: boolean;
  lockedAtMs?: number;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  expiresAtMs?: number;
  lastRenewedAtMs?: number;
  renewCount?: number;
  issuedAtMs: number;
  updatedAtMs: number;
  issuedByUid: string;
  previousCardNumbers?: string[];
  replacedAtMs?: number;
  replacedByUid?: string;
}

export interface NexusBankPurchase {
  purchaseId: string;
  uid: string;
  userName: string;
  userEmail: string;
  catalogId: string;
  cardTitle: string;
  category: NexusCardCategory;
  purchaseKind?: 'new' | 'renewal';
  renewTargetCardId?: string;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  priceCredits: number;
  amountBdt?: number;
  xpPaid: number;
  paymentMethod: NexusBankPaymentMethod;
  channelType?: string;
  senderNumber?: string;
  externalTrxId?: string;
  externalTrxIdNorm?: string;
  paymentProofUrl?: string;
  note?: string;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  transactionStatus: 'pending' | 'completed' | 'failed' | 'refunded';
  transactionId: string;
  rejectionReason?: string;
  reviewedByUid?: string;
  reviewedByEmail?: string;
  reviewedAtMs?: number;
  refundedAtMs?: number;
  refundedByUid?: string;
  refundReason?: string;
  issuedCardId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface NexusBankTransaction {
  txId: string;
  uid: string;
  userName: string;
  type: NexusBankTransactionType;
  amount: number;
  xpDelta: number;
  currency: string;
  status: NexusBankTransactionStatus;
  description: string;
  counterparty: string;
  previousBalance: number;
  updatedBalance: number;
  referenceId: string;
  createdAtMs: number;
}

export interface NexusBankNotification {
  notifId: string;
  uid: string;
  title: string;
  message: string;
  kind:
    | 'card_approved'
    | 'card_rejected'
    | 'card_suspended'
    | 'card_assigned'
    | 'card_renewed'
    | 'card_expired'
    | 'xp_reward'
    | 'refund'
    | 'credit'
    | 'debit'
    | 'xp_conversion'
    | 'promo';
  read: boolean;
  readAtMs?: number;
  referenceId?: string;
  createdAtMs: number;
}

export interface NexusBankAuditLog {
  logId: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetUid?: string;
  referenceId?: string;
  details: string;
  beforeValue?: string;
  afterValue?: string;
  createdAtMs: number;
}

// ============================================================
// NEXUS AI FRIEND — SMART MOOD & MISS YOU NOTIFICATION SYSTEM
// ============================================================

export type AiMoodState =
  | 'Happy'
  | 'Sad'
  | 'Lonely'
  | 'Stressed'
  | 'Excited'
  | 'Normal'
  | 'Unknown';

export type AiMessageStyle =
  | 'sad'
  | 'happy'
  | 'lonely'
  | 'funny'
  | 'friendly'
  | 'unknown';

export type AiFriendshipFrequency =
  | 'daily_if_inactive'
  | 'every_2_days'
  | 'every_3_days'
  | 'once_per_inactivity';

export interface AiFriendshipUserSettings {
  uid: string;
  aiFriendshipEnabled: boolean;
  /** Strictly OFF by default until explicit user opt-in consent */
  moodPersonalizationEnabled: boolean;
  /** Strictly OFF by default until user explicitly grants authorized chat context access */
  chatContextConsent: boolean;
  /** Explicit allowlist of conversation IDs the user permits for mood understanding */
  authorizedChatIds: string[];
  allowSadMessages: boolean;
  allowFunnyMessages: boolean;
  allowFriendlyMessages: boolean;
  allowRandomAiMessages: boolean;
  inactivityDays: number;
  frequency: AiFriendshipFrequency;
  preferredLanguage: 'auto' | 'bn' | 'en';
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
  paused: boolean;
  pausedUntilMs: number;
  stoppedAllPersonalized: boolean;
  consentUpdatedAtMs: number;
  updatedAtMs: number;
}

export interface AiMoodProfileRecord {
  uid: string;
  mood: AiMoodState;
  confidence: 'low' | 'medium' | 'high';
  /** Non-clinical, sanitized summary cue (never raw private chat content) */
  signalSummary: string;
  languageHint: 'bn' | 'en' | 'mixed';
  sourceMode: 'authorized_chat_context' | 'manual' | 'none';
  analyzedMessageCount: number;
  analyzedAtMs: number;
  expiresAtMs: number;
}

export interface AiFriendshipActivityState {
  uid: string;
  lastActiveAtMs: number;
  lastOpenDateKey: string;
  pendingInactivityNotificationId: string;
  pendingInactivitySentAtMs: number;
  lastNotificationSentAtMs: number;
  notificationsSentToday: number;
  notificationsSentDateKey: string;
  notificationsSentForCurrentAbsence: number;
  recentMessageHashes: string[];
  returnedAfterNotificationCount: number;
  updatedAtMs: number;
}

export interface AiFriendshipTemplate {
  id: string;
  style: AiMessageStyle;
  language: 'bn' | 'en';
  title: string;
  body: string;
  enabled: boolean;
  approved: boolean;
  updatedAtMs: number;
}

export interface AiFriendshipAdminConfig {
  enabled: boolean;
  moodAnalysisAllowed: boolean;
  inactivityPresetsDays: number[];
  defaultInactivityDays: number;
  allowCustomInactivityDays: boolean;
  minCustomDays: number;
  maxCustomDays: number;
  dailyNotificationLimitPerUser: number;
  minHoursBetweenNotifications: number;
  maxPerInactivityStreak: number;
  allowedStyles: AiMessageStyle[];
  defaultFrequency: AiFriendshipFrequency;
  globalQuietHoursEnabled: boolean;
  globalQuietStartHour: number;
  globalQuietEndHour: number;
  aiModelName: string;
  approvedTemplates: AiFriendshipTemplate[];
  updatedAtMs: number;
  updatedByUid?: string;
}

export interface AiFriendshipAggregateMetrics {
  sentTotal: number;
  deliveredTotal: number;
  clickedTotal: number;
  returnedUsersTotal: number;
  skippedActiveTotal: number;
  skippedOptOutTotal: number;
  skippedQuietHoursTotal: number;
  skippedCapTotal: number;
  expiredTokensCleanedTotal: number;
  aiGeneratedTotal: number;
  templateFallbackTotal: number;
  aiFailureCount: number;
  lastSchedulerRunAtMs: number;
  lastRunProcessedUsers: number;
  lastRunSentCount: number;
  updatedAtMs: number;
}

export interface AiFriendshipDiagnosticEntry {
  id: string;
  level: 'info' | 'warn' | 'error';
  code: string;
  message: string;
  createdAtMs: number;
}

export const DEFAULT_AI_FRIENDSHIP_USER_SETTINGS: AiFriendshipUserSettings = {
  uid: '',
  aiFriendshipEnabled: true,
  moodPersonalizationEnabled: false,
  chatContextConsent: false,
  authorizedChatIds: [],
  allowSadMessages: true,
  allowFunnyMessages: true,
  allowFriendlyMessages: true,
  allowRandomAiMessages: true,
  inactivityDays: 2,
  frequency: 'every_2_days',
  preferredLanguage: 'auto',
  quietHoursEnabled: true,
  quietStartHour: 22,
  quietEndHour: 8,
  paused: false,
  pausedUntilMs: 0,
  stoppedAllPersonalized: false,
  consentUpdatedAtMs: 0,
  updatedAtMs: 0,
};

export const DEFAULT_AI_FRIENDSHIP_TEMPLATES: AiFriendshipTemplate[] = [
  {
    id: 'tpl_sad_bn_1',
    style: 'sad',
    language: 'bn',
    title: 'NEXUS AI বন্ধু',
    body: 'আজ তোমাকে একটু চুপচাপ মনে হচ্ছে। আশা করি সব ঠিক আছে। নিজের খেয়াল রেখো 💙',
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_sad_en_1',
    style: 'sad',
    language: 'en',
    title: 'NEXUS AI Friend',
    body: 'Things can feel heavy sometimes. Hope your day gets a little gentler—take care of yourself today 💙',
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_lonely_bn_1',
    style: 'lonely',
    language: 'bn',
    title: 'তোমার AI বন্ধু',
    body: 'অনেক দিন তোমার কোনো খবর নেই! মন চাইলে একটু আড্ডা দিবে নাকি? আমি এখানেই আছি 😊',
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_lonely_en_1',
    style: 'lonely',
    language: 'en',
    title: 'NEXUS AI Friend',
    body: "Been a quiet couple of days! Whenever you feel like having a warm chat, I'm right here 😊",
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_happy_bn_1',
    style: 'happy',
    language: 'bn',
    title: 'NEXUS AI বন্ধু',
    body: 'তোমাকে বেশ কিছুদিন দেখা যাচ্ছে না! নতুন কোনো ভালো গল্প আছে নাকি? এসে শেয়ার করো ✨',
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_happy_en_1',
    style: 'happy',
    language: 'en',
    title: 'NEXUS AI Friend',
    body: 'Hope your week is going bright! Drop by when you have a fun moment or story to share ✨',
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_funny_bn_1',
    style: 'funny',
    language: 'bn',
    title: 'NEXUS AI বন্ধু',
    body: 'এই যে, ফোন কি ছুটি নিয়েছে নাকি তুমি হারিয়ে গেলে? একটু ঢুঁ মেরে যাও তো! 😄',
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_funny_en_1',
    style: 'funny',
    language: 'en',
    title: 'NEXUS AI Friend',
    body: "Hey stranger! Did your keyboard go on vacation, or are you just saving up awesome stories? Say hi 😄",
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_friendly_bn_1',
    style: 'friendly',
    language: 'bn',
    title: 'NEXUS AI বন্ধু',
    body: 'অনেক দিন পর তোমাকে মিস করছি! কেমন আছো? সময় পেলে একটু ঘুরে যেও 💚',
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_friendly_en_1',
    style: 'friendly',
    language: 'en',
    title: 'NEXUS AI Friend',
    body: "Haven't seen you in a little while—hope everything is going well! Stop by anytime 💚",
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_unknown_en_1',
    style: 'unknown',
    language: 'en',
    title: 'NEXUS AI Friend',
    body: 'Just dropping a warm hello—hope you are having a peaceful day! 💚',
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
  {
    id: 'tpl_unknown_bn_1',
    style: 'unknown',
    language: 'bn',
    title: 'NEXUS AI বন্ধু',
    body: 'ছোট্ট একটা শুভেচ্ছা—আশা করি তোমার দিনটা সুন্দর ও শান্ত কাটছে! 💚',
    enabled: true,
    approved: true,
    updatedAtMs: 0,
  },
];

export const DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG: AiFriendshipAdminConfig = {
  enabled: true,
  moodAnalysisAllowed: true,
  inactivityPresetsDays: [1, 2, 3, 5, 7],
  defaultInactivityDays: 2,
  allowCustomInactivityDays: true,
  minCustomDays: 1,
  maxCustomDays: 30,
  dailyNotificationLimitPerUser: 1,
  minHoursBetweenNotifications: 24,
  maxPerInactivityStreak: 2,
  allowedStyles: ['sad', 'happy', 'lonely', 'funny', 'friendly', 'unknown'],
  defaultFrequency: 'every_2_days',
  globalQuietHoursEnabled: true,
  globalQuietStartHour: 22,
  globalQuietEndHour: 8,
  aiModelName: 'gemini-helium',
  approvedTemplates: DEFAULT_AI_FRIENDSHIP_TEMPLATES,
  updatedAtMs: 0,
  updatedByUid: 'system',
};

export const DEFAULT_AI_FRIENDSHIP_METRICS: AiFriendshipAggregateMetrics = {
  sentTotal: 0,
  deliveredTotal: 0,
  clickedTotal: 0,
  returnedUsersTotal: 0,
  skippedActiveTotal: 0,
  skippedOptOutTotal: 0,
  skippedQuietHoursTotal: 0,
  skippedCapTotal: 0,
  expiredTokensCleanedTotal: 0,
  aiGeneratedTotal: 0,
  templateFallbackTotal: 0,
  aiFailureCount: 0,
  lastSchedulerRunAtMs: 0,
  lastRunProcessedUsers: 0,
  lastRunSentCount: 0,
  updatedAtMs: 0,
};

// ===== NEXUS CHAT STREAK SYSTEM =====
export interface StreakMilestoneConfig {
  days: number;
  title: string;
  badge: string;
  rewardText: string;
  enabled: boolean;
}

export interface StreakConfig {
  enabled: boolean;
  leaderboardEnabled: boolean;
  timezone: string;
  minMessagesPerUserPerDay: number;
  gracePeriodMinutes: number;
  antiSpamCooldownSeconds: number;
  maxActivePairsPerLeaderboard: number;
  milestones: StreakMilestoneConfig[];
  updatedAtMs: number;
  updatedByUid: string;
}

export interface StreakDayActivity {
  countA: number;
  countB: number;
  completed: boolean;
}

export interface ChatStreakRecord {
  id: string;
  chatId: string;
  participantIds: string[];
  userAId: string;
  userBId: string;
  participantNames: Record<string, string>;
  participantAvatars: Record<string, string>;
  currentStreak: number;
  longestStreak: number;
  lastCompletedDateKey: string;
  lastActivityDateKey: string;
  todayCounts: Record<string, number>;
  recentDays: Record<string, StreakDayActivity>;
  milestonesReached: number[];
  brokenFromStreak: number;
  brokenAtDateKey: string;
  brokenAckBy?: Record<string, string>;
  totalMutualDays: number;
  status: 'active' | 'at_risk' | 'pending_today' | 'broken';
  updatedAtMs: number;
}

export interface StreakLeaderboardEntry {
  uid: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  avatarColor: string;
  activeMaxStreak: number;
  longestStreak: number;
  totalStreakDays: number;
  activePairsCount: number;
  topPartnerName?: string;
  achievements: string[];
  score: number;
  rank?: number;
  updatedAtMs: number;
}

export interface UserStreakPrefs {
  uid: string;
  floatingPosX: number;
  floatingPosY: number;
  hiddenFloating: boolean;
  celebratedMilestones: string[];
  updatedAtMs: number;
}

export interface StreakAdminStats {
  totalTrackedPairs: number;
  activePairs: number;
  brokenTodayCount: number;
  highestCurrentStreak: number;
  highestEverStreak: number;
  totalMutualDaysLogged: number;
  leaderboardUsersCount: number;
  dhakaDateKey: string;
  generatedAtMs: number;
}

export const DEFAULT_CLIENT_STREAK_MILESTONES: StreakMilestoneConfig[] = [
  { days: 7, title: '7-Day Spark', badge: 'Flame 7', rewardText: 'Bronze Flame Frame', enabled: true },
  { days: 30, title: '30-Day Blaze', badge: 'Blaze 30', rewardText: 'Amber Aura Badge', enabled: true },
  { days: 50, title: '50-Day Supernova', badge: 'Nova 50', rewardText: 'Golden Duo Crest', enabled: true },
  { days: 100, title: '100-Day Century', badge: 'Century 100', rewardText: 'Diamond Inferno Halo', enabled: true },
  { days: 365, title: '365-Day Eternal', badge: 'Eternal 365', rewardText: 'Mythic Phoenix Crown', enabled: true },
];

export const DEFAULT_CLIENT_STREAK_CONFIG: StreakConfig = {
  enabled: true,
  leaderboardEnabled: true,
  timezone: 'Asia/Dhaka',
  minMessagesPerUserPerDay: 1,
  gracePeriodMinutes: 0,
  antiSpamCooldownSeconds: 0,
  maxActivePairsPerLeaderboard: 50,
  milestones: DEFAULT_CLIENT_STREAK_MILESTONES,
  updatedAtMs: 0,
  updatedByUid: '',
};

// ===== AUTOMATIC FEATURE DISCOVERY & ADMIN CATEGORY HUB =====
export type DiscoveredOptionStatus =
  | 'active'
  | 'inactive'
  | 'disabled'
  | 'hidden'
  | 'restricted'
  | 'broken';

export type DiscoveredOptionSource =
  | 'admin_section'
  | 'feature_flag'
  | 'custom_feature'
  | 'expansion_feature'
  | 'system_setting'
  | 'branding_module'
  | 'game_catalog'
  | 'streak_setting'
  | 'user_setting';

export interface DiscoveredOptionItem {
  id: string;
  key: string;
  label: string;
  description: string;
  source: DiscoveredOptionSource;
  sourcePath: string;
  isFeature: boolean;
  domainTokens: string[];
  subcategory: string;
  status: DiscoveredOptionStatus;
  statusReason?: string;
  toggleable: boolean;
  enabledValue?: boolean;
  targetAdminSection?: AdminSectionId;
  duplicateGroupId?: string;
  duplicateOfLabels?: string[];
  metaPayload?: Record<string, unknown>;
}

export interface AdminCategoryDefinitionOverride {
  id: string;
  name: string;
  description: string;
  iconName: DynamicIconName;
  isCustom?: boolean;
  orderIndex?: number;
}

export interface AdminCategoryHubConfig {
  categoryOverrides: Record<string, AdminCategoryDefinitionOverride>;
  customCategories: AdminCategoryDefinitionOverride[];
  optionCategoryMap: Record<string, string>;
  updatedAtMs: number;
  updatedByUid: string;
}

export interface DiscoveredCategoryGroup {
  id: string;
  name: string;
  description: string;
  iconName: DynamicIconName;
  isCustom: boolean;
  options: DiscoveredOptionItem[];
  subcategories: Array<{ name: string; options: DiscoveredOptionItem[] }>;
}

export interface DuplicateOptionCluster {
  groupId: string;
  topic: string;
  optionIds: string[];
  labels: string[];
  sources: string[];
  recommendation: string;
}

export interface AdminDiscoveryReport {
  scannedAtMs: number;
  totalOptions: number;
  totalFeatures: number;
  totalCategories: number;
  organizedOptions: number;
  unorganizedOptions: number;
  activeCount: number;
  inactiveCount: number;
  disabledCount: number;
  hiddenCount: number;
  restrictedCount: number;
  brokenCount: number;
  duplicateClusters: DuplicateOptionCluster[];
  brokenItems: DiscoveredOptionItem[];
  unorganizedItems: DiscoveredOptionItem[];
}

// ============================================================
// NEXUS LIVE ANIMATED PET SYSTEM & ADMIN CONTROL CENTER TYPES
// ============================================================

export type PetAnimationState =
  | 'idle'
  | 'walking'
  | 'running'
  | 'jumping'
  | 'sleeping'
  | 'eating'
  | 'playing'
  | 'happy'
  | 'sad'
  | 'excited'
  | 'dragging'
  | 'level_up'
  | 'evolution'
  | 'legendary';

export type PetAnimationIntensity = 'subtle' | 'normal' | 'lively';

export type PetAssetKind = 'image' | 'gif' | 'svg' | 'sprite' | 'audio' | 'lottie_json';

export interface PetBoundsPct {
  minX: number; // 0..100 (% from left of chat viewport)
  maxX: number; // 0..100
  minY: number; // 0..100 (% from top of chat viewport)
  maxY: number; // 0..100
}

export interface PetPositionPct {
  xPct: number; // 0..100
  yPct: number; // 0..100
}

export interface PetAnimationStateAsset {
  assetUrl: string;
  kind: PetAssetKind;
  spriteColumns?: number;
  spriteFrames?: number;
  spriteFps?: number;
}

export interface PetAnimationPack {
  id: string;
  name: string;
  description: string;
  species?: VirtualPetSpecies | 'all';
  published: boolean;
  defaultIdleState: PetAnimationState;
  states: Partial<Record<PetAnimationState, PetAnimationStateAsset>>;
  createdAtMs: number;
  updatedAtMs: number;
  updatedByEmail?: string;
}

export interface PetAssetRecord {
  id: string;
  name: string;
  kind: PetAssetKind;
  url: string;
  storagePath: string;
  provider: 'firebase' | 'r2' | 'external';
  mimeType: string;
  sizeBytes: number;
  speciesTag?: VirtualPetSpecies | 'all';
  stateTag?: PetAnimationState | 'default';
  spriteColumns?: number;
  spriteFrames?: number;
  spriteFps?: number;
  uploadedByUid: string;
  uploadedByEmail?: string;
  createdAtMs: number;
}

export interface PetSystemConfig {
  // 1. General Settings
  enabled: boolean;
  allowAdoption: boolean;
  requireAdoptionToFloat: boolean;
  showInDirectChats: boolean;
  showInGroupChats: boolean;
  allowUserHideLocally: boolean;
  enforceAdminRestrictions: boolean;

  // 2. Pet Appearance
  defaultSpecies: VirtualPetSpecies;
  defaultName: string;
  customDefaultAssetUrl: string;
  customDefaultAssetKind: PetAssetKind;
  petSizePx: number; // 44..120
  opacity: number; // 0.5..1
  showNameBadge: boolean;
  showEquippedAccessory: boolean;
  showMoodTooltipOnTap: boolean;
  allowUserSpeciesChoice: boolean;
  glowEnabled: boolean;

  // 3. Animation Studio
  blinkingEnabled: boolean;
  breathingEnabled: boolean;
  headTiltEnabled: boolean;
  walkingEnabled: boolean;
  jumpingEnabled: boolean;
  sleepingEnabled: boolean;
  animationSpeed: number; // 0.5..2.0
  animationIntensity: PetAnimationIntensity;
  idleSleepTimeoutSec: number; // 10..300
  defaultIdleState: PetAnimationState;
  activePackId: string;
  animationPacks: PetAnimationPack[];
  activeStateOverrides: Partial<Record<PetAnimationState, PetAnimationStateAsset>>;

  // 4. Movement Control
  dragEnabled: boolean;
  allowFreeMove: boolean;
  movementSpeed: number; // 0.4..2.0
  autonomousWanderEnabled: boolean;
  wanderIntervalSec: number; // 6..60
  defaultPosition: PetPositionPct;
  allowedBounds: PetBoundsPct;

  // 5. Touch Interaction
  touchReactionsEnabled: boolean;
  tapReactionEnabled: boolean;
  doubleTapOpensRoom: boolean;
  showQuickActionsOnTap: boolean;
  hapticFeedbackEnabled: boolean;
  dragLiftPhysicsEnabled: boolean;
  particleBurstEnabled: boolean;

  // 6. Sound Settings
  soundEnabled: boolean;
  soundVolume: number; // 0..1
  soundOnTap: boolean;
  soundOnFeed: boolean;
  soundOnPlay: boolean;
  soundOnJump: boolean;
  soundOnSleep: boolean;
  soundOnLevelUp: boolean;

  // 7. XP, Level & Evolution System (optional for backward compat with older saved configs)
  xpConfig?: PetXpConfig;
  evolutionStages?: PetEvolutionStageConfig[];
  levelXpOverrides?: Record<string, number>; // key = level number string ("2".."100"), value = XP needed to reach that level from prev
  evolutionAccessories?: PetAccessoryCatalogItem[];

  // 8. Pet Universe 2.0 & Entertainment 3.0 Unified Config (33 Categories)
  universeConfig?: PetUniverseConfig;

  // Meta & Versioning
  version: number;
  publishedAtMs: number;
  updatedAtMs: number;
  updatedByUid?: string;
  updatedByEmail?: string;
}

export type PetEvolutionStageId = 'baby' | 'growing' | 'advanced' | 'elite' | 'teen' | 'adult' | 'legendary';

export interface PetEvolutionStageConfig {
  id: PetEvolutionStageId;
  name: string;
  emoji: string;
  minLevel: number;
  maxLevel: number;
  auraColor: string;
  scaleFactor: number; // 0.90..1.16 (subtle while preserving identity)
  unlockedAnimation: PetAnimationState | 'sparkle_aura' | 'golden_pulse';
  customAssetUrl?: string;
  description: string;
  xpCost?: number;
  rewardXp?: number;
  unlockedAbilityName?: string;
  animationEffect?: string;
  enabled?: boolean;
}

export interface PetAccessoryCatalogItem {
  id: string;
  label: string;
  emoji: string;
  unlockLevel: number;
  enabled: boolean;
}

export interface PetXpConfig {
  xpEnabled: boolean;
  levelProgressionEnabled: boolean;
  levelRewardsEnabled?: boolean; // enable/disable level accessory & stage rewards
  maxLevel: number; // default 50 (10..100 configurable)
  progressionSpeedMultiplier: number; // 0.5..2.5 (1.0 = balanced default)
  // Chat-Based Pet XP Settings
  chatXpEnabled: boolean; // master toggle for genuine chat-based XP
  messageXp: number; // default 2 (eligible sent message)
  replyBonusXp: number; // default 3 (meaningful reply to peer message)
  twoWayBonusXp: number; // default 5 (genuine two-way exchange)
  firstFriendBonusXp: number; // default 10 (first conversation with new friend)
  dailyChatBonusXp: number; // default 10 (daily chat activity bonus)
  minMessageLength: number; // default 2 (anti-junk char minimum)
  chatXpCooldownSec: number; // default 8 (anti-spam cooldown between chat XP grants)
  duplicateWindowSec: number; // default 120 (block repeated identical message spam)
  burstWindowSec: number; // default 20 (spam burst detection window)
  burstMaxMessages: number; // default 6 (max messages in burst window before block)
  // Legacy / supplementary action XP (touchXp defaults to 0 so clicking never levels up)
  touchXp: number; // default 0
  feedXp: number; // default 0
  playXp: number; // default 0
  napXp: number; // default 0
  hugXp: number; // default 0
  dailyLoginXp: number; // default 5
  dailyMissionXp: number; // default 15
  achievementXp: number; // default 25
  streakBonusXp: number; // default 10
  specialEventXp: number; // default 20
  xpCooldownSec: number; // default 8
  dailyXpLimit: number; // default 120 (hard daily cap per user)
  maxXpPerAction: number; // default 30 (hard server-rule bound per tx)
  suspiciousTapWindowSec: number; // default 5
  suspiciousTapThreshold: number; // default 10
  specialEventActive: boolean;
  specialEventLabel: string;
}

export interface PetDailyMissionItem {
  id: 'daily_login' | 'daily_care' | 'touch_5' | 'play_combo';
  title: string;
  description: string;
  target: number;
  progress: number;
  rewardXp: number;
  claimed: boolean;
}

export interface PetAchievementEntry {
  id: string;
  title: string;
  description: string;
  emoji: string;
  rewardXp: number;
  unlockedAtMs: number;
  claimed: boolean;
}

export interface PetXpProfileRecord {
  uid: string;
  displayName?: string;
  email?: string;
  petName?: string;
  species?: VirtualPetSpecies;
  totalXp: number;
  level: number;
  evolutionStage: PetEvolutionStageId;
  dailyDateKey: string; // YYYY-MM-DD (Asia/Dhaka)
  dailyXpEarned: number;
  dailyTouchCount: number;
  dailyCareCount: number;
  dailyPlayCount: number;
  dailyChatMessagesXp?: number;
  totalChatMessagesXp?: number;
  dailyClaimedRewards: string[]; // reward keys claimed today
  unlockedAchievementIds: string[];
  claimedAchievementIds: string[];
  achievementHistory: Array<{
    id: string;
    title: string;
    emoji: string;
    rewardXp: number;
    unlockedAtMs: number;
  }>;
  lastXpAtMs: number;
  lastTouchAtMs: number;
  lastCareAtMs: number;
  lastMessageHash?: string;
  lastMessageHashAtMs?: number;
  recentMessageTimestamps?: number[];
  friendBonusPairs?: string[];
  twoWayChatCooldownMap?: Record<string, number>;
  suspiciousCount: number;
  lastSuspiciousAtMs?: number;
  streakDays?: number;
  loginStreakDays?: number;
  updatedAtMs: number;
}

export type PetXpProfile = PetXpProfileRecord;

export type PetXpTxSource =
  | 'chat_message'
  | 'chat_reply'
  | 'chat_twoway'
  | 'chat_new_friend'
  | 'chat_daily_bonus'
  | 'chat_revoke'
  | 'touch'
  | 'feed'
  | 'play'
  | 'nap'
  | 'hug'
  | 'daily_login'
  | 'daily_care'
  | 'daily_mission'
  | 'achievement'
  | 'streak_bonus'
  | 'special_event'
  | 'admin_add'
  | 'admin_deduct'
  | 'admin_reset'
  | 'adopt';

export interface PetXpTransactionRecord {
  id: string; // unique deterministic or random tx ID
  uid: string;
  userEmail?: string;
  displayName?: string;
  chatId?: string;
  messageId?: string;
  petName?: string;
  source: PetXpTxSource;
  components?: string[];
  xpDelta: number; // positive or negative
  previousXp: number;
  newXp: number;
  previousLevel: number;
  newLevel: number;
  dateKey: string;
  status: 'approved' | 'rejected_cooldown' | 'rejected_daily_cap' | 'rejected_disabled' | 'flagged_spam' | 'revoked';
  reason?: string;
  actorUid: string;
  createdAtMs: number;
}

export interface PetConfigHistoryEntry {
  id: string;
  version: number;
  label: string;
  configSnapshot: PetSystemConfig;
  savedByUid: string;
  savedByEmail?: string;
  createdAtMs: number;
}

export interface UserPetOverride {
  uid: string;
  displayName?: string;
  email?: string;
  enabled: boolean; // false = disabled specifically for this user
  assignedSpecies?: VirtualPetSpecies | '';
  assignedName?: string;
  customAssetUrl?: string;
  sizeOverridePx?: number | null;
  forcePositionLocked?: boolean;
  xpDisabled?: boolean; // true = disables XP earning for this specific user
  note?: string;
  updatedAtMs: number;
  updatedByUid?: string;
}

export interface PetUserStatsRecord {
  uid: string;
  displayName?: string;
  email?: string;
  petName?: string;
  species: VirtualPetSpecies;
  level: number;
  tapsCount: number;
  dragsCount: number;
  feedCount: number;
  playCount: number;
  napCount: number;
  hugCount: number;
  totalInteractions: number;
  lastChatId?: string;
  lastActiveAtMs: number;
  updatedAtMs: number;
}

export const DEFAULT_PET_ANIMATION_PACKS: PetAnimationPack[] = [
  {
    id: 'nexus-rig-classic',
    name: 'Nexus Live Rig (Default)',
    description: 'Smooth 60 FPS articulated vector pet with natural blinking, breathing, head tilt, ear twitch, tail wag, jumping, walking, sleeping & happy bursts.',
    species: 'all',
    published: true,
    defaultIdleState: 'idle',
    states: {},
    createdAtMs: 0,
    updatedAtMs: 0,
  },
];

export const DEFAULT_PET_SYSTEM_CONFIG: PetSystemConfig = {
  // 1. General
  enabled: true,
  allowAdoption: true,
  requireAdoptionToFloat: false,
  showInDirectChats: true,
  showInGroupChats: true,
  allowUserHideLocally: true,
  enforceAdminRestrictions: true,

  // 2. Appearance
  defaultSpecies: 'cat',
  defaultName: 'Mochi',
  customDefaultAssetUrl: '',
  customDefaultAssetKind: 'image',
  petSizePx: 68,
  opacity: 1,
  showNameBadge: false,
  showEquippedAccessory: true,
  showMoodTooltipOnTap: true,
  allowUserSpeciesChoice: true,
  glowEnabled: true,

  // 3. Animation
  blinkingEnabled: true,
  breathingEnabled: true,
  headTiltEnabled: true,
  walkingEnabled: true,
  jumpingEnabled: true,
  sleepingEnabled: true,
  animationSpeed: 1,
  animationIntensity: 'normal',
  idleSleepTimeoutSec: 35,
  defaultIdleState: 'idle',
  activePackId: 'nexus-rig-classic',
  animationPacks: DEFAULT_PET_ANIMATION_PACKS,
  activeStateOverrides: {},

  // 4. Movement
  dragEnabled: true,
  allowFreeMove: true,
  movementSpeed: 1,
  autonomousWanderEnabled: true,
  wanderIntervalSec: 18,
  defaultPosition: { xPct: 84, yPct: 78 },
  allowedBounds: { minX: 4, maxX: 96, minY: 6, maxY: 94 },

  // 5. Touch Interaction
  touchReactionsEnabled: true,
  tapReactionEnabled: true,
  doubleTapOpensRoom: true,
  showQuickActionsOnTap: true,
  hapticFeedbackEnabled: true,
  dragLiftPhysicsEnabled: true,
  particleBurstEnabled: true,

  // 6. Sound
  soundEnabled: true,
  soundVolume: 0.45,
  soundOnTap: true,
  soundOnFeed: true,
  soundOnPlay: true,
  soundOnJump: true,
  soundOnSleep: true,
  soundOnLevelUp: true,

  // 7. Chat-Based XP, Level & Evolution defaults (Lv.1–50)
  xpConfig: {
    xpEnabled: true,
    levelProgressionEnabled: true,
    levelRewardsEnabled: true,
    maxLevel: 50,
    progressionSpeedMultiplier: 1.0,
    chatXpEnabled: true,
    messageXp: 2,
    replyBonusXp: 3,
    twoWayBonusXp: 5,
    firstFriendBonusXp: 10,
    dailyChatBonusXp: 10,
    minMessageLength: 2,
    chatXpCooldownSec: 8,
    duplicateWindowSec: 120,
    burstWindowSec: 20,
    burstMaxMessages: 6,
    touchXp: 0,
    feedXp: 0,
    playXp: 0,
    napXp: 0,
    hugXp: 0,
    dailyLoginXp: 5,
    dailyMissionXp: 15,
    achievementXp: 25,
    streakBonusXp: 10,
    specialEventXp: 20,
    xpCooldownSec: 8,
    dailyXpLimit: 120,
    maxXpPerAction: 30,
    suspiciousTapWindowSec: 5,
    suspiciousTapThreshold: 10,
    specialEventActive: false,
    specialEventLabel: 'Weekend Chat XP Event',
  },
  evolutionStages: [
    {
      id: 'baby',
      name: 'Baby Pet',
      emoji: '🌱',
      minLevel: 1,
      maxLevel: 10,
      auraColor: 'rgba(37, 211, 102, 0.30)',
      scaleFactor: 0.92,
      unlockedAnimation: 'walking',
      description: 'Playful Baby stage (Lv.1–10) learning first bonds and speech bubbles.',
    },
    {
      id: 'advanced',
      name: 'Advanced Pet',
      emoji: '⚡',
      minLevel: 11,
      maxLevel: 25,
      auraColor: 'rgba(56, 189, 248, 0.42)',
      scaleFactor: 1.0,
      unlockedAnimation: 'sparkle_aura',
      description: 'Evolved Advanced companion (Lv.11–25) with electric aura & lively reactions.',
    },
    {
      id: 'elite',
      name: 'Elite Pet',
      emoji: '💎',
      minLevel: 26,
      maxLevel: 40,
      auraColor: 'rgba(168, 85, 247, 0.48)',
      scaleFactor: 1.07,
      unlockedAnimation: 'sparkle_aura',
      description: 'Radiant Elite companion (Lv.26–40) unlocking prestige hats, wings & arenas.',
    },
    {
      id: 'legendary',
      name: 'Legendary Pet',
      emoji: '👑',
      minLevel: 41,
      maxLevel: 50,
      auraColor: 'rgba(250, 204, 21, 0.56)',
      scaleFactor: 1.13,
      unlockedAnimation: 'golden_pulse',
      description: 'Mythic Legendary companion (Lv.41–50) with golden aura & supreme prestige.',
    },
  ],
  levelXpOverrides: {},
  evolutionAccessories: [
    { id: 'ribbon', label: '🎀 Ribbon', emoji: '🎀', unlockLevel: 1, enabled: true },
    { id: 'sprout', label: '🌱 Sprout', emoji: '🌱', unlockLevel: 5, enabled: true },
    { id: 'glasses', label: '🕶️ Shades', emoji: '🕶️', unlockLevel: 11, enabled: true },
    { id: 'headphones', label: '🎧 Beats', emoji: '🎧', unlockLevel: 15, enabled: true },
    { id: 'star_pin', label: '⭐ Star Pin', emoji: '⭐', unlockLevel: 19, enabled: true },
    { id: 'scarf', label: '🧣 Scarf', emoji: '🧣', unlockLevel: 23, enabled: true },
    { id: 'halo', label: '😇 Halo', emoji: '😇', unlockLevel: 26, enabled: true },
    { id: 'wings', label: '🪽 Wings', emoji: '🪽', unlockLevel: 35, enabled: true },
    { id: 'crown', label: '👑 Crown', emoji: '👑', unlockLevel: 45, enabled: true },
  ],

  // Meta
  version: 1,
  publishedAtMs: 0,
  updatedAtMs: 0,
};

// ============================================================
// SCREEN TIME LIMIT & AUTOMATIC LOGOUT SYSTEM
// ============================================================

export interface ScreenTimeGlobalConfig {
  enabled: boolean;
  defaultDailyLimitMinutes: number; // e.g., 120 (2h)
  minAllowedMinutes: number; // e.g., 15
  maxAllowedMinutes: number; // e.g., 480 (8h)
  allowCustomDuration: boolean;
  /** Deprecated auto-logout flag kept for schema compatibility; break reminder mode never logs users out */
  autoLogoutEnabled: boolean;
  warningBeforeMinutes: number; // e.g., 5 min before limit
  warningMessage: string;
  expiredTitle: string;
  expiredMessage: string;
  timezone: string; // 'auto' uses user's detected device timezone
  flushIntervalSec: number; // default 60s (quota-friendly)
  updatedAtMs: number;
}

export const DEFAULT_SCREEN_TIME_GLOBAL_CONFIG: ScreenTimeGlobalConfig = {
  enabled: true,
  defaultDailyLimitMinutes: 120,
  minAllowedMinutes: 15,
  maxAllowedMinutes: 480,
  allowCustomDuration: true,
  autoLogoutEnabled: false,
  warningBeforeMinutes: 5,
  warningMessage: 'Your daily screen time goal is nearly reached. Consider taking a short break soon.',
  expiredTitle: 'Time for a Healthy Break',
  expiredMessage:
    'You reached your daily screen time limit for today. Take a mindful pause — your account, chats, and data remain completely safe.',
  timezone: 'auto',
  flushIntervalSec: 60,
  updatedAtMs: 0,
};

export interface UserScreenTimePrefs {
  uid: string;
  enabled: boolean;
  dailyLimitMinutes: number; // 15 | 30 | 60 | 120 | 180 | custom
  customDuration: boolean;
  warningMinutesOverride?: number;
  breakReminderIntervalMin?: number; // 0 = off, 15, 30, 45, 60
  timezone?: string; // 'auto' or IANA timezone
  updatedAtMs: number;
}

export interface AdminUserScreenTimeOverride {
  uid: string;
  displayName?: string;
  email?: string;
  mandatory: boolean; // if true, user cannot disable or raise above dailyLimitMinutes
  dailyLimitMinutes: number;
  autoLogoutEnabled?: boolean;
  note?: string;
  updatedAtMs: number;
}

export interface ScreenTimeUsageRecord {
  uid: string;
  displayName?: string;
  email?: string;
  dateKey: string; // YYYY-MM-DD in resolved timezone
  usedSeconds: number; // monotonically increasing within the same day (unless Admin resets)
  sessionsCount: number;
  weeklyUsage?: Record<string, number>; // dateKey -> usedSeconds (last 14 days)
  breakRemindersCount?: number;
  lastBreakAtMs?: number;
  lastHeartbeatMs: number;
  lastFlushAtMs: number;
  lastResetAtMs?: number;
  expiredAtMs?: number;
  warningShownDateKey?: string;
  updatedAtMs: number;
}

// ============================================================
// SLEEP MODE & WAKE-UP SCHEDULER SYSTEM
// ============================================================

/** 0 = Sunday .. 6 = Saturday */
export type SleepDayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface SleepModeGlobalConfig {
  enabled: boolean;
  defaultBedtime: string; // HH:MM (24h, e.g., '23:00')
  defaultWakeTime: string; // HH:MM (24h, e.g., '06:30')
  allowUserOverride: boolean;
  blockChatDuringSleep: boolean; // shows Sleep / Quiet Mode overlay when enabled
  notifyOnBedtime: boolean;
  notifyOnWakeUp: boolean;
  quietModeByDefault?: boolean;
  allowEmergencyContacts?: boolean;
  sleepTitle: string;
  goodNightMessage: string;
  wakeUpMessage: string;
  timezone: string; // 'auto' uses user's detected timezone
  updatedAtMs: number;
}

export const DEFAULT_SLEEP_MODE_GLOBAL_CONFIG: SleepModeGlobalConfig = {
  enabled: true,
  defaultBedtime: '23:00',
  defaultWakeTime: '06:30',
  allowUserOverride: true,
  blockChatDuringSleep: true,
  notifyOnBedtime: true,
  notifyOnWakeUp: true,
  quietModeByDefault: true,
  allowEmergencyContacts: true,
  sleepTitle: 'Good Night',
  goodNightMessage:
    'Time to rest your eyes and recharge. Quiet Mode is active and your chats stay safely waiting for you.',
  wakeUpMessage: 'Good morning! Sleep Mode has ended — welcome back to NEXUS CHAT PRO.',
  timezone: 'auto',
  updatedAtMs: 0,
};

export interface UserSleepSchedulePrefs {
  uid: string;
  enabled: boolean;
  manualActive?: boolean; // Instant user ON/OFF Sleep Mode toggle
  bedtime: string; // HH:MM
  wakeTime: string; // HH:MM
  repeatDaily: boolean;
  daysOfWeek: SleepDayOfWeek[]; // used when repeatDaily is false
  quietModeEnabled?: boolean;
  muteOptionalNotifications?: boolean;
  emergencyContactUids?: string[];
  timezone?: string;
  updatedAtMs: number;
}

export interface AdminUserSleepOverride {
  uid: string;
  displayName?: string;
  email?: string;
  mandatory: boolean; // if true, user cannot disable or bypass Admin schedule
  bedtime: string; // HH:MM
  wakeTime: string; // HH:MM
  repeatDaily: boolean;
  daysOfWeek: SleepDayOfWeek[];
  allowOverride?: boolean;
  blockChatDuringSleep?: boolean;
  note?: string;
  updatedAtMs: number;
}

export interface SleepModeUserState {
  uid: string;
  displayName?: string;
  email?: string;
  isSleeping: boolean;
  lastSleepStartedMs: number;
  lastWakeUpMs: number;
  lastWakeNoticeDateKey?: string;
  totalSleepSessions: number;
  updatedAtMs: number;
}

// ============================================================
// PET UNIVERSE 2.0 & ENTERTAINMENT EXPANSION 3.0
// ============================================================

export type PetRarity =
  | 'Common'
  | 'Uncommon'
  | 'Rare'
  | 'Epic'
  | 'Legendary'
  | 'Mythical'
  | 'Secret';

export type PetPersonalityId =
  | 'funny'
  | 'friendly'
  | 'smart'
  | 'lazy'
  | 'naughty'
  | 'shy'
  | 'energetic'
  | 'caring'
  | 'adventurous'
  | 'playful'
  | (string & {});

export type PetSpeechLanguage = 'bn' | 'banglish' | 'en' | 'mixed';

export type PetAbilityType =
  | 'passive'
  | 'active'
  | 'special'
  | 'exclusive'
  | 'evolution';

export type PetAbilityEffectKind =
  | 'pet_xp_bonus_pct'
  | 'mini_game_bonus_pct'
  | 'race_speed_boost'
  | 'care_mood_boost'
  | 'mystery_luck_boost'
  | 'friendship_xp_bonus'
  | 'aura_burst'
  | 'custom';

export interface PetAbilityEffectConfig {
  kind: PetAbilityEffectKind;
  baseValue: number; // e.g., 5 for +5%
  perUpgradeValue: number; // e.g., 2 per upgrade level
  durationSec?: number; // for temporary active buffs
  label?: string;
}

export interface PetAbilityDefinition {
  id: string;
  petCatalogId?: string; // specific catalog pet id or 'global'
  name: string;
  description: string;
  abilityType: PetAbilityType;
  emoji: string;
  unlockLevel: number;
  cooldownSec: number; // 0 for passive
  upgradeCostXp: number;
  maxUpgradeLevel: number; // 1..10
  effectConfig: PetAbilityEffectConfig;
  maxEffectLimit: number; // hard server ceiling on computed effect value
  evolutionRequirement?: PetEvolutionStageId;
  enabled: boolean;
}

export interface PetCatalogItem {
  id: string;
  name: string;
  species: VirtualPetSpecies;
  categoryGroup?: string;
  rarity: PetRarity;
  description: string;
  emoji: string;
  imageUrl?: string;
  animationStyle?: 'agile' | 'bouncy' | 'majestic' | 'mythic' | 'royal' | 'cosmic' | 'cute';
  priceCoins: number;
  allowXpPurchase?: boolean;
  priceXp?: number;
  collectionValue: number;
  defaultPersonality: PetPersonalityId;
  personalityTraits?: string[];
  specialAbility: string;
  abilities?: PetAbilityDefinition[];
  requiredUserLevel?: number;
  purchaseLimitPerUser?: number; // 0 = unlimited when multi-own allowed, default 1
  allowMultipleOwnership?: boolean;
  scheduledReleaseAtMs?: number;
  releasePaused?: boolean;
  baseSpeed?: number; // 60..130 racing stat
  specialEffects?: string[];
  defaultAccessories?: string[];
  unlockRequirement?: string;
  isLimitedEvent?: boolean;
  isSecret?: boolean;
  isUniqueStore?: boolean;
  editionLabel?: string;
  lore?: string;
  enabled: boolean;
  featured?: boolean;
  createdAtMs?: number;
}

export type PetAccessoryCategory =
  | 'hat'
  | 'crown'
  | 'glasses'
  | 'clothes'
  | 'wings'
  | 'shoes'
  | 'background'
  | 'aura'
  | 'effect';

export interface PetUniverseAccessoryItem {
  id: string;
  name: string;
  emoji: string;
  imageUrl?: string;
  category: PetAccessoryCategory;
  rarity: PetRarity;
  priceCoins: number;
  priceXp?: number;
  minLevel: number;
  description: string;
  tintColor?: string;
  isExclusive?: boolean;
  enabled: boolean;
}

export interface PetCameraPreferences {
  zoom: number; // 0.65 .. 2.0
  sizePx: number; // 44 .. 136
  posX: number; // 4 .. 96 %
  posY: number; // 6 .. 94 %
  fullscreenDefault: boolean;
  animationSpeed: number; // 0.5 .. 2.0
  dragSensitivity: number; // 0.5 .. 2.0
  pinchZoomEnabled: boolean;
  doubleTapZoomEnabled: boolean;
}

export const DEFAULT_PET_CAMERA_PREFS: PetCameraPreferences = {
  zoom: 1,
  sizePx: 68,
  posX: 84,
  posY: 78,
  fullscreenDefault: false,
  animationSpeed: 1,
  dragSensitivity: 1,
  pinchZoomEnabled: true,
  doubleTapZoomEnabled: true,
};

export interface OwnedPetInstance {
  instanceId: string;
  catalogId: string;
  species: VirtualPetSpecies;
  nickname: string;
  rarity: PetRarity;
  personality: PetPersonalityId;
  acquiredAtMs: number;
  acquiredVia: 'starter' | 'shop_coins' | 'shop_xp' | 'mystery_box' | 'event' | 'gift' | 'admin_grant';
  isFavorite?: boolean;
  imageUrl?: string;
  serialCode?: string;
  specialAbility?: string;
  editionLabel?: string;
  unlockedAbilityIds?: string[];
  lockedAbilityIds?: string[];
  abilityUpgradeLevels?: Record<string, number>;
  abilityCooldowns?: Record<string, number>;
  activeBuffsUntilMs?: Record<string, number>;
  evolvedStageOverride?: PetEvolutionStageId;
  petXpOverride?: number;
  careHappiness: number; // 0..100
  careHunger: number; // 0..100
  careEnergy: number; // 0..100
  equippedSlots: Partial<Record<PetAccessoryCategory, string>>;
}

export interface PetCoinWalletRecord {
  uid: string;
  balance: number;
  totalEarned: number;
  totalSpent: number;
  updatedAtMs: number;
}

export type PetCoinTxSource =
  | 'starter_bonus'
  | 'daily_store_checkin'
  | 'minigame_reward'
  | 'mission_reward'
  | 'level_reward'
  | 'mystery_box'
  | 'race_reward'
  | 'shop_pet_buy'
  | 'shop_accessory_buy'
  | 'shop_house_buy'
  | 'gift_send'
  | 'ability_upgrade'
  | 'evolution_step'
  | 'admin_grant'
  | 'admin_deduct';

export interface PetCoinTransactionRecord {
  id: string;
  uid: string;
  delta: number;
  balanceAfter: number;
  source: PetCoinTxSource;
  reason: string;
  refId?: string;
  createdAtMs: number;
}

export interface PetLevelRewardDefinition {
  level: number;
  title: string;
  badgeEmoji: string;
  rewardCoins: number;
  rewardXp?: number;
  unlocksAccessoryId?: string;
  unlocksEvolutionStage?: PetEvolutionStageId;
  description: string;
}

export interface PetCareActionLog {
  id: string;
  action: 'feed' | 'play' | 'sleep' | 'wake' | 'hug' | 'ability';
  happinessAfter: number;
  hungerAfter: number;
  energyAfter: number;
  note?: string;
  atMs: number;
}

export interface PetPurchaseHistoryEntry {
  id: string;
  kind: 'pet' | 'accessory' | 'house_item' | 'gift' | 'ability_upgrade' | 'evolution' | 'mystery_box';
  itemId: string;
  itemName: string;
  costCoins: number;
  costXp?: number;
  paymentMethod?: 'xp' | 'coins' | 'reward' | 'bank_card' | string;
  purchasedAtMs: number;
}

export interface PetEvolutionHistoryEntry {
  id: string;
  fromStage: PetEvolutionStageId;
  toStage: PetEvolutionStageId;
  levelAtEvolution: number;
  costXp?: number;
  evolvedAtMs: number;
}

export interface PetUniverseUserProfile {
  uid: string;
  displayName?: string;
  equippedPetId: string;
  ownedPets: OwnedPetInstance[];
  ownedAccessoryIds: string[];
  ownedHouseItemIds: string[];
  claimedLevelRewards: number[];
  claimedMissions: string[]; // e.g., 'daily_2026-12-23_feed3' or 'weekly_2026-W52_games5'
  missionCounters?: Record<string, number>;
  careCooldowns: Record<string, number>;
  careLogs: PetCareActionLog[];
  purchaseHistory: PetPurchaseHistoryEntry[];
  evolutionHistory: PetEvolutionHistoryEntry[];
  cameraPrefs: PetCameraPreferences;
  speechEnabled: boolean;
  speechLanguage: PetSpeechLanguage;
  speechFrequencySec: number;
  activePersonality: PetPersonalityId;
  aiDialogueEnabled: boolean;
  aiCallsToday?: number;
  aiCallsDateKey?: string;
  housePrivacy: 'public' | 'friends' | 'private';
  mysteryBoxesOpenedToday: number;
  mysteryBoxDateKey: string;
  miniGamesPlayedToday: number;
  miniGameDateKey: string;
  racesPlayedToday?: number;
  raceDateKey?: string;
  giftsSentToday?: number;
  giftDateKey?: string;
  dailyCoinBonusDateKey?: string;
  suspended?: boolean;
  suspendedReason?: string;
  suspiciousActivityFlags?: number;
  lastSuspiciousReason?: string;
  updatedAtMs: number;
}

export interface PetSpeechBubbleEntry {
  id: string;
  language: PetSpeechLanguage;
  mood: 'any' | 'happy' | 'hungry' | 'sleepy' | 'excited' | 'sad';
  personality: PetPersonalityId | 'any';
  text: string;
  enabled: boolean;
}

export type PetMiniGameId =
  | 'memory_match'
  | 'pet_catch'
  | 'pet_puzzle'
  | 'pet_jump'
  | 'pet_ball'
  | 'pet_feeding';

export interface PetMiniGameAdminDef {
  id: PetMiniGameId;
  name: string;
  description: string;
  emoji: string;
  difficulty: 'easy' | 'medium' | 'hard';
  baseXpReward: number;
  bonusXpMax: number;
  dailyPlayLimit: number; // 0 = follow global dailyMiniGameCap
  maxPlausibleScore: number;
  enabled: boolean;
}

export interface PetMiniGameScoreRecord {
  id: string;
  uid: string;
  displayName?: string;
  gameId: PetMiniGameId;
  score: number;
  coinsAwarded: number;
  xpAwarded?: number;
  durationSec: number;
  flaggedSuspicious?: boolean;
  flagReason?: string;
  createdAtMs: number;
}

export type PetRaceFormat = 'solo_sprint' | 'friend_duel' | 'grand_prix';

export interface PetRaceAdminConfig {
  enabled: boolean;
  allowedFormats: PetRaceFormat[];
  entryMinLevel: number;
  entryCostXp: number;
  winXpReward: number;
  runnerUpXpReward: number;
  participationXpReward: number;
  dailyRaceLimit: number;
  speedAttrWeight: number; // 0.5..2.0
  minFinishSec: number;
}

export interface PetRaceParticipant {
  uid: string;
  displayName: string;
  petName: string;
  species: VirtualPetSpecies;
  petSpeed?: number;
  progressPct: number; // 0..100
  finishedRank?: number;
  finishTimeMs?: number;
  tapsCount: number;
}

export interface PetRaceRoomRecord {
  id: string;
  hostUid: string;
  hostName: string;
  format?: PetRaceFormat;
  isPrivate: boolean;
  inviteCode?: string;
  status: 'waiting' | 'countdown' | 'racing' | 'finished';
  participants: PetRaceParticipant[];
  countdownSec: number;
  rewardDistributed?: boolean;
  flaggedSuspicious?: boolean;
  createdAtMs: number;
  startedAtMs?: number;
  finishedAtMs?: number;
  updatedAtMs: number;
}

export interface PetFriendshipRecord {
  id: string; // sorted uidA__uidB
  uidA: string;
  uidB: string;
  nameA: string;
  nameB: string;
  petNameA: string;
  petNameB: string;
  speciesA: VirtualPetSpecies;
  speciesB: VirtualPetSpecies;
  status: 'pending' | 'accepted' | 'declined';
  requestedBy: string;
  friendshipXp: number;
  friendshipLevel: number;
  lastInteractionAtMs: number;
  reportedByUids?: string[];
  updatedAtMs: number;
}

export type PetGiftCategory = 'food' | 'toy' | 'accessory' | 'decor' | 'event';

export interface PetGiftCatalogItem {
  id: string;
  name: string;
  emoji: string;
  category: PetGiftCategory;
  priceXp: number;
  friendshipXpBonus: number;
  enabled: boolean;
}

export interface PetGiftRecord {
  id: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  toName: string;
  category: PetGiftCategory;
  itemName: string;
  itemEmoji: string;
  coinsValue: number;
  xpCost?: number;
  friendshipXpBonus?: number;
  message?: string;
  opened: boolean;
  createdAtMs: number;
}

export interface PetVisitLogEntry {
  id: string;
  hostUid: string;
  visitorUid: string;
  visitorName: string;
  visitorPetName: string;
  reactionEmoji?: string;
  visitedAtMs: number;
}

export interface PetMysteryRewardTier {
  id: string;
  label: string;
  emoji: string;
  rarity: PetRarity;
  weightPct: number; // Sum across enabled tiers = 100
  coinsMin: number;
  coinsMax: number;
  xpBonus: number;
  unlocksAccessoryId?: string;
  unlocksPetId?: string;
  enabled?: boolean;
}

export interface PetMysteryBoxDef {
  id: string;
  name: string;
  emoji: string;
  rarity: PetRarity;
  costXp: number;
  description: string;
  enabled: boolean;
}

export interface PetMysteryBoxHistoryEntry {
  id: string;
  uid: string;
  boxId?: string;
  boxName?: string;
  tierId: string;
  rewardLabel: string;
  emoji: string;
  rarity: PetRarity;
  coinsWon: number;
  xpWon: number;
  unlockedItemName?: string;
  openedAtMs: number;
}

export interface PetAdminMissionDef {
  id: string;
  title: string;
  description: string;
  emoji: string;
  frequency: 'daily' | 'weekly';
  metric: 'feed' | 'play' | 'hug' | 'sleep' | 'minigame' | 'race' | 'gift' | 'ability' | 'care_any';
  target: number;
  rewardXp: number;
  difficulty: 'easy' | 'medium' | 'hard';
  enabled: boolean;
}

export interface PetPersonalityDef {
  id: PetPersonalityId;
  label: string;
  emoji: string;
  description: string;
  traits: string[];
  dialogues: {
    happy: string[];
    hungry: string[];
    sleepy: string[];
    excited: string[];
    interaction: string[];
    special: string[];
  };
  enabled: boolean;
}

export interface PetFashionEntry {
  id: string;
  uid: string;
  ownerName: string;
  petName: string;
  species: VirtualPetSpecies;
  rarity: PetRarity;
  personality: PetPersonalityId;
  outfitTitle: string;
  equippedAccessoryIds: string[];
  themeWeekKey: string;
  votesCount: number;
  likesCount: number;
  voterUids: string[];
  reportedByUids?: string[];
  moderatedHidden?: boolean;
  createdAtMs: number;
}

export type PetHouseRoomCategory =
  | 'bedroom'
  | 'playground'
  | 'garden'
  | 'living_room'
  | 'fantasy_room'
  | 'seasonal_room';

export type PetHouseItemType =
  | 'furniture'
  | 'bed'
  | 'toy'
  | 'plant'
  | 'lamp'
  | 'wallpaper'
  | 'floor'
  | 'window'
  | 'background'
  | 'decoration';

export interface PetHouseCatalogItem {
  id: string;
  name: string;
  emoji: string;
  imageUrl?: string;
  type: PetHouseItemType;
  roomCategory: PetHouseRoomCategory | 'any';
  rarity: PetRarity;
  priceCoins: number;
  priceXp?: number;
  widthPct: number;
  heightPct: number;
  isExclusive?: boolean;
  enabled: boolean;
}

export interface PetHousePlacedItem {
  placementId: string;
  itemId: string;
  roomCategory: PetHouseRoomCategory;
  xPct: number; // 8..92
  yPct: number; // 12..88
  rotationDeg: number; // 0 | 15 | ... | 345
  scale: number; // 0.7..1.4
}

export interface PetHouseLayoutRecord {
  uid: string;
  activeRoom: PetHouseRoomCategory;
  roomThemes: Partial<Record<PetHouseRoomCategory, { wallpaperColor: string; floorColor: string }>>;
  placedItems: PetHousePlacedItem[];
  updatedAtMs: number;
}

export interface PetAdminAuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  targetUid?: string;
  summary: string;
  details?: Record<string, unknown>;
  createdAtMs: number;
}

export interface PetUniverseConfig {
  // Feature & Safety Switches across Global Control Center + 16 Features
  petCollectionEnabled: boolean;
  petShopEnabled: boolean;
  petProfileEnabled?: boolean;
  liveAnimationStudioEnabled?: boolean;
  petEvolutionEnabled?: boolean;
  allowXpPetPurchase: boolean;
  storePurchasesPaused?: boolean;
  allowMultiplePetOwnership?: boolean;
  maxOwnedPetsPerUser?: number;
  globalMaintenanceMode?: boolean;
  maintenanceMessage?: string;
  emergencyFreeze?: boolean;
  announcementBanner?: string;
  coinRewardsEnabled: boolean;
  starterPetCoins: number;
  speechBubblesEnabled: boolean;
  speechDefaultLanguage: PetSpeechLanguage;
  speechFrequencySec: number;
  speechBubbleDurationSec: number;
  cameraZoomEnabled: boolean;
  minZoom: number;
  maxZoom: number;
  defaultZoom: number;
  defaultSizePx: number;
  pinchZoomEnabled: boolean;
  doubleTapZoomEnabled: boolean;
  dragSensitivity: number;
  fullscreenAllowed: boolean;
  careSystemEnabled: boolean;
  careCooldownSec: number;
  offlinePunishmentDisabled: boolean;
  accessoriesShopEnabled: boolean;
  miniGamesEnabled: boolean;
  dailyMiniGameCap: number;
  miniGameCoinRewardCap: number;
  miniGameCooldownSec?: number;
  petRacingEnabled: boolean;
  maxRaceParticipants: number;
  raceConfig?: PetRaceAdminConfig;
  petFriendshipEnabled: boolean;
  maxFriendsPerPet?: number;
  friendshipInteractionCooldownSec?: number;
  friendshipXpPerInteraction?: number;
  petVisitAndGiftEnabled: boolean;
  dailyGiftLimit: number;
  missionsEnabled: boolean;
  leaderboardEnabled: boolean;
  mysteryBoxEnabled: boolean;
  dailyMysteryBoxLimit: number;
  fashionShowEnabled: boolean;
  fashionWeeklyTheme: string;
  petHouseEnabled: boolean;
  aiPersonalityEnabled: boolean;
  aiGeminiDialogueEnabled: boolean;
  aiDailyLimitPerUser?: number;
  aiFallbackDialogue?: string;
  abilitiesSystemEnabled?: boolean;
  maxGlobalAbilityBonusPct?: number;
  reducedMotionDefault: boolean;
  lowRamOptimization: boolean;
  moderationReportsEnabled: boolean;
  specialEventActive: boolean;
  specialEventBanner: string;
  seasonalThemeName: string;
  // Catalog & Admin CRUD arrays / overrides
  customCatalogPets: PetCatalogItem[];
  storeCatalogOverrides?: Record<string, Partial<PetCatalogItem>>;
  deletedCatalogPetIds?: string[];
  customAbilities?: PetAbilityDefinition[];
  abilityOverrides?: Record<string, Partial<PetAbilityDefinition>>;
  deletedAbilityIds?: string[];
  miniGameDefs?: PetMiniGameAdminDef[];
  customMissions?: PetAdminMissionDef[];
  giftCatalog?: PetGiftCatalogItem[];
  customAccessories?: PetUniverseAccessoryItem[];
  accessoryOverrides?: Record<string, Partial<PetUniverseAccessoryItem>>;
  deletedAccessoryIds?: string[];
  customHouseItems?: PetHouseCatalogItem[];
  houseItemOverrides?: Record<string, Partial<PetHouseCatalogItem>>;
  deletedHouseItemIds?: string[];
  mysteryBoxes?: PetMysteryBoxDef[];
  customPersonalities?: PetPersonalityDef[];
  customSpeechLines: PetSpeechBubbleEntry[];
  mysteryRewardTable: PetMysteryRewardTier[];
}

export type NameDropFieldKey =
  | 'photo'
  | 'displayName'
  | 'nexusId'
  | 'username'
  | 'phone'
  | 'email'
  | 'bio'
  | 'profileLink'
  | 'qrCard';

export type NameDropShareIntent = 'share' | 'receive' | 'mutual';
export type NameDropTransportMethod = 'nfc' | 'nearby_ble' | 'wifi_direct' | 'qr' | 'link';
export type NameDropPlatformType =
  | 'android_apk'
  | 'android_web'
  | 'ios_native'
  | 'ios_web'
  | 'desktop_web';

export interface NameDropFieldSelection {
  photo: boolean;
  displayName: boolean;
  nexusId: boolean;
  username: boolean;
  phone: boolean;
  email: boolean;
  bio: boolean;
  profileLink: boolean;
  qrCard: boolean;
}

export interface NameDropExchangedCard {
  uid: string;
  nexusId: string;
  displayName: string;
  username: string;
  avatarUrl?: string;
  avatarColor: string;
  verified?: boolean;
  bio?: string;
  phone?: string;
  email?: string;
  profileLink?: string;
  qrToken?: string;
  sharedFields: NameDropFieldKey[];
  exchangedAtMs: number;
}

export interface NameDropSessionParticipant {
  uid: string;
  nexusId: string;
  displayName: string;
  username: string;
  avatarUrl?: string;
  avatarColor: string;
  verified?: boolean;
  bio?: string;
  platform: NameDropPlatformType;
  intent: NameDropShareIntent;
  selectedFields: NameDropFieldSelection;
  approved: boolean;
  rejected: boolean;
  joinedAtMs: number;
}

export type NameDropSessionStatus =
  | 'waiting'
  | 'connected'
  | 'completed'
  | 'cancelled'
  | 'expired';

export interface NameDropSessionView {
  sessionId: string;
  pairingToken: string;
  shortCode: string;
  qrLink: string;
  transport: NameDropTransportMethod;
  status: NameDropSessionStatus;
  createdAtMs: number;
  expiresAtMs: number;
  completedAtMs?: number;
  cancelledByUid?: string;
  cancelReason?: string;
  initiator: NameDropSessionParticipant;
  peer: NameDropSessionParticipant | null;
  receivedCard: NameDropExchangedCard | null;
  myDeliveredCard: NameDropExchangedCard | null;
}

export interface NameDropAdminConfig {
  enabled: boolean;
  androidEnabled: boolean;
  iosEnabled: boolean;
  qrFallbackEnabled: boolean;
  nfcEnabled: boolean;
  nearbyDiscoveryEnabled: boolean;
  tokenTtlSec: number;
  maxSessionsPerHour: number;
  requireMutualConsent: boolean;
  singleUseAntiReplay: boolean;
  allowedFields: NameDropFieldSelection;
  updatedAtMs: number;
}

export interface NameDropHistoryRecord {
  id: string;
  uid: string;
  peerUid: string;
  peerNexusId: string;
  displayName: string;
  username: string;
  avatarUrl?: string;
  avatarColor: string;
  verified?: boolean;
  bio?: string;
  phone?: string;
  email?: string;
  profileLink?: string;
  transport: NameDropTransportMethod;
  direction: 'sent' | 'received' | 'mutual';
  sharedFields: NameDropFieldKey[];
  connectedAtMs: number;
}

export interface NameDropAbuseReport {
  id: string;
  sessionId: string;
  reporterUid: string;
  reportedUid: string;
  reason: string;
  transport: NameDropTransportMethod;
  status: 'open' | 'resolved' | 'dismissed';
  createdAtMs: number;
  resolvedAtMs?: number;
  resolvedBy?: string;
}

export interface NameDropAdminStats {
  totalSessionsCreated: number;
  completedExchanges: number;
  cancelledSessions: number;
  expiredSessions: number;
  rejectedTokens: number;
  rateLimitedAttempts: number;
  byTransport: Record<NameDropTransportMethod, number>;
  byPlatform: Record<NameDropPlatformType, number>;
  failureReasons: Record<string, number>;
  openAbuseReportsCount: number;
}





