import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Video,
  Phone,
  MoreVertical,
  Smile,
  Paperclip,
  Mic,
  Send,
  Check,
  CheckCheck,
  CheckSquare,
  Copy,
  Forward,
  Star,
  Pin,
  VolumeX,
  Volume2,
  Image as ImageIcon,
  FileText,
  Search,
  ChevronDown,
  ChevronUp,
  Trash2,
  X,
  Archive,
  Ban,
  Users,
  Info,
  Square,
  Loader2,
  Timer,
  BarChart3,
  MapPin,
  Camera,
  Plus,
  Music,
  Flag,
  UserMinus,
  UserCircle2,
  MessageSquareText,
  AtSign,
  Sparkles,
  Languages,
  Clock,
  Calendar,
  Palette,
  Lock,
  Unlock,
  RefreshCw,
  Heart,
  Sticker,
  Keyboard,
  PawPrint,
  SlidersHorizontal,
  Compass,
} from 'lucide-react';
import { GoogleMapsLocationModal, NexusGoogleMapsExplorer } from './maps/NexusGoogleMapsExplorer';
import { TypingWaveIndicator } from './TypingWaveIndicator';
import { ChatEffectsOverlay } from './ChatEffectsOverlay';
import { ChatPetModal } from './ChatPetSheet';
import { ChatFloatingPet } from './ChatFloatingPet';
import { ChatAdvancedFilterDrawer } from './chat/ChatAdvancedFilterDrawer';
import {
  subscribePetSystemConfig,
  subscribeUserPetOverride,
  setPetHiddenLocally,
} from '../services/petSystemService';
import { fetchPetXpProfile } from '../services/petProgressionService';
import { subscribeChatPetXpAwarded } from '../services/chatPetXpClient';
import {
  getPetEmoji,
  subscribeChatPet,
  type ChatPetTarget,
} from '../services/friendshipHubService';
import type { FriendshipSpaceTab } from './FriendshipHubView';
import {
  getLocalHologramEnabled,
  isExpansionFeatureActive,
  setLocalHologramEnabled,
} from '../services/expansionService';
import {
  AppSettings,
  ChatCustomizationPrefs,
  ChatEffectType,
  CompanionPrivacyConfig,
  Conversation,
  DEFAULT_CHAT_CUSTOMIZATION,
  ExpansionConfig,
  ExpansionTabId,
  DEFAULT_COMPANION_PRIVACY,
  DisappearingTimerOption,
  ExperienceSoundItem,
  FeatureFlagsConfig,
  GroupEventData,
  GroupMemberInfo,
  LocationData,
  MemoryBookmarkRecord,
  Message,
  MessageType,
  OnThisDayMemoryItem,
  PerChatUniversePrefs,
  PollData,
  ReplyReference,
  VirtualPetState,
  DEFAULT_PET_SYSTEM_CONFIG,
  type PetSystemConfig,
  type UserPetOverride,
} from '../types';
import { formatFileSize } from '../services/chatMediaService';
import { auth } from '../firebase';
import { resolveChatThemeAppearance } from '../services/experienceCenterService';
import {
  DEFAULT_CHAT_THEMES_ADMIN_CONFIG,
  DEFAULT_NEXUS_CHAT_THEMES,
  resolveExtendedChatTheme,
  respondSharedChatTheme,
  type ChatThemesAdminConfig,
  type NexusChatThemeItem,
} from '../services/chatThemesService';
import { canUseFeature } from '../services/featureService';
import {
  AiCompanionMode,
  fetchQuickReplySuggestions,
  TRANSLATION_LANGUAGES,
  translateMessageText,
} from '../services/nextGenService';
import { recordNetworkUsage } from '../services/networkUsageService';
import { getTranslations } from '../i18n/translations';
import { Avatar } from './Avatar';
import { ChatMessageBubble } from './ChatMessageBubble';
import { ChatThemeEffectsLayer } from './chat/ChatThemeEffectsLayer';
import { ChatThemeCustomizerModal } from './chat/ChatThemeCustomizerModal';
import { WhatsAppReactionDetailsModal } from './WhatsAppReactionDetailsModal';
import { EmojiPickerSheet } from './EmojiPickerSheet';
import { VerifiedBadge, VipBadge } from './VerifiedBadge';
import {
  OfficialAdminAvatarRing,
  OfficialAdminBadges,
  OfficialAdminOnlineDot,
  OfficialAdminSubtitle,
} from './OfficialAdminBadges';
import {
  setOfficialAdminChatAiPaused,
  subscribeOfficialAdminAiConfig,
  subscribeOfficialAdminChatAiState,
} from '../services/aiJobService';
import type {
  OfficialAdminAiConfig,
  OfficialAdminChatAiState,
} from '../types';
import { PortalDropdown } from './PortalDropdown';
import {
  AiCompanionModal,
  GroupEventModal,
  MemoryLaneModal,
  PersonalChatUniverseModal,
  ScheduledMessagesModal,
} from './NextGenModals';
import {
  MAX_NICKNAME_LENGTH,
  NicknameMap,
  resolveDisplayNameWithNickname,
  sanitizeNicknameInput,
} from '../services/nicknameService';
import { useBackOverlay } from '../contexts/NavigationContext';

interface ChatThreadViewProps {
  conversation: Conversation;
  allConversations: Conversation[];
  typingMap?: Record<string, string[]>;
  currentUid: string;
  appSettings: AppSettings;
  featureFlags?: FeatureFlagsConfig;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
  readReceiptsEnabled?: boolean;
  loadingOlder?: boolean;
  onRetryPendingMessage?: (conversationId: string, message: Message) => Promise<void> | void;
  onBack: () => void;
  onSendMessage: (
    conversationId: string,
    text: string,
    options?: {
      type?: MessageType;
      replyTo?: ReplyReference | null;
    }
  ) => Promise<void> | void;
  onSendAttachment: (
    conversationId: string,
    file: File | Blob,
    type: 'image' | 'video' | 'audio' | 'document' | 'voice',
    caption: string,
    meta?: { fileName?: string; mimeType?: string; duration?: string; replyTo?: ReplyReference | null },
    onProgress?: (pct: number) => void
  ) => Promise<void>;
  onSendPoll?: (conversationId: string, pollData: PollData) => Promise<void>;
  onVotePoll?: (conversationId: string, messageId: string, optionId: string) => Promise<void>;
  onSendLocation?: (conversationId: string, locationData: LocationData) => Promise<void>;
  onUpdateDisappearingTimer?: (
    conversationId: string,
    timer: DisappearingTimerOption
  ) => Promise<void>;
  onOpenCamera?: () => void;
  onEditMessage: (conversationId: string, messageId: string, newText: string) => Promise<void>;
  onDeleteMessage: (conversationId: string, messageId: string, forEveryone: boolean) => Promise<void>;
  onReactMessage: (conversationId: string, messageId: string, emoji: string) => Promise<void>;
  onForwardMessage: (
    targetConversationId: string,
    message: Message,
    options?: { skipNavigate?: boolean }
  ) => Promise<void>;
  onTogglePinMessage?: (conversationId: string, message: Message | null) => Promise<void> | void;
  onLoadOlderMessages: (conversationId: string) => Promise<void>;
  onTypingChange: (conversationId: string, isTyping: boolean) => void;
  onStartCall: (contactName: string, callType: 'audio' | 'video', avatar?: string, color?: string) => void;
  onToggleFavorite: (conversationId: string) => void;
  onTogglePin: (conversationId: string) => void;
  onToggleArchive: (conversationId: string) => void;
  onToggleMute: (conversationId: string) => void;
  onClearChat: (conversationId: string) => Promise<void>;
  onDeleteChat?: (conversationId: string) => Promise<void> | void;
  onToggleBlock?: (conversation: Conversation) => Promise<void> | void;
  onToggleStarMessage: (conversationId: string, messageId: string) => Promise<void> | void;
  onOpenTikTokTab: () => void;
  onOpenMarketplaceProduct?: (productId: string) => void;
  onViewContactProfile?: (conversation: Conversation) => void;
  onReportTarget?: (target: {
    targetType: 'User' | 'Group' | 'Message';
    targetId: string;
    targetName: string;
  }) => void;
  focusComposerSignal?: number;
  currentUsername?: string;
  isSavedContact?: boolean;
  isContactUid?: (uid: string) => boolean;
  blockedUids?: Set<string>;
  onDeleteContact?: (uid: string, name: string) => Promise<void> | void;
  onMessageMember?: (member: GroupMemberInfo) => void;
  onToggleBlockUser?: (user: { uid: string; fullName: string; username: string }) => Promise<void> | void;
  onRemoveGroupMember?: (groupId: string, targetUid: string) => Promise<void>;
  chatCustomization?: ChatCustomizationPrefs;
  perChatUniverse?: PerChatUniversePrefs;
  onSavePerChatUniverse?: (next: PerChatUniversePrefs) => Promise<void> | void;
  onResetPerChatUniverse?: () => Promise<void> | void;
  companionPrivacy?: CompanionPrivacyConfig;
  onUpdateCompanionPrivacy?: (next: CompanionPrivacyConfig) => Promise<void> | void;
  preferredLanguage?: string;
  onUpdatePreferredLanguage?: (lang: string) => Promise<void> | void;
  memoryBookmarks?: MemoryBookmarkRecord[];
  onToggleMemoryBookmark?: (msg: Message) => Promise<void> | void;
  isVaultLocked?: boolean;
  onToggleVaultLock?: (chatId: string) => Promise<void> | void;
  onSendEvent?: (convId: string, eventData: GroupEventData) => Promise<void>;
  onRsvpEvent?: (convId: string, msgId: string, choice: 'going' | 'maybe' | 'declined') => Promise<void>;
  customSounds?: ExperienceSoundItem[];
  senderName?: string;
  senderAvatarUrl?: string;
  isOfficialAdminUid?: (uid?: string | null) => boolean;
  officialAdminTitle?: string;
  nicknamesMap?: NicknameMap;
  onSetNickname?: (targetUid: string, nickname: string) => Promise<void>;
  onOpenFriendshipHub?: (tab?: FriendshipSpaceTab) => void;
  onOpenExpansionHub?: (tab?: ExpansionTabId) => void;
  expansionConfig?: ExpansionConfig;
  onThisDayMemories?: OnThisDayMemoryItem[];
  peerIsVip?: boolean;
  peerVerifiedMap?: Record<string, boolean>;
  isCurrentUserVip?: boolean;
  chatThemesConfig?: ChatThemesAdminConfig;
  chatThemesCatalog?: NexusChatThemeItem[];
  onOpenSubscription?: () => void;
}

const DEFAULT_RENDER_WINDOW = 80;
const WINDOW_STEP = 60;

const SAME_YEAR_DATE_FMT = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});
const MULTI_YEAR_DATE_FMT = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const getMessageDayKeyAndLabel = (
  msg: Message
): { key: string; label: string } | null => {
  if (!msg.createdAtMs || !Number.isFinite(msg.createdAtMs)) return null;
  const date = new Date(msg.createdAtMs);
  const now = new Date();
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  const todayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = `${yesterday.getFullYear()}-${yesterday.getMonth() + 1}-${yesterday.getDate()}`;
  if (key === todayKey) return { key, label: 'Today' };
  if (key === yesterdayKey) return { key, label: 'Yesterday' };
  const sameYear = date.getFullYear() === now.getFullYear();
  const label = (sameYear ? SAME_YEAR_DATE_FMT : MULTI_YEAR_DATE_FMT).format(date);
  return { key, label };
};

export const ChatThreadView: React.FC<ChatThreadViewProps> = ({
  conversation,
  allConversations,
  typingMap,
  currentUid,
  appSettings,
  featureFlags,
  isAdminUser = false,
  isVerifiedUser = false,
  readReceiptsEnabled,
  loadingOlder = false,
  onRetryPendingMessage,
  onBack,
  onSendMessage,
  onSendAttachment,
  onSendPoll,
  onVotePoll,
  onSendLocation,
  onUpdateDisappearingTimer,
  onOpenCamera,
  onEditMessage,
  onDeleteMessage,
  onReactMessage,
  onForwardMessage,
  onTogglePinMessage,
  onLoadOlderMessages,
  onTypingChange,
  onStartCall,
  onToggleFavorite,
  onTogglePin,
  onToggleArchive,
  onToggleMute,
  onClearChat,
  onDeleteChat,
  onToggleBlock,
  onToggleStarMessage,
  onOpenTikTokTab,
  onOpenMarketplaceProduct,
  onViewContactProfile,
  onReportTarget,
  focusComposerSignal = 0,
  currentUsername = '',
  isSavedContact = false,
  isContactUid,
  blockedUids,
  onDeleteContact,
  onMessageMember,
  onToggleBlockUser,
  onRemoveGroupMember,
  chatCustomization,
  perChatUniverse,
  onSavePerChatUniverse,
  onResetPerChatUniverse,
  companionPrivacy = DEFAULT_COMPANION_PRIVACY,
  onUpdateCompanionPrivacy,
  preferredLanguage = 'en',
  onUpdatePreferredLanguage,
  memoryBookmarks = [],
  onToggleMemoryBookmark,
  isVaultLocked = false,
  onToggleVaultLock,
  onSendEvent,
  onRsvpEvent,
  customSounds = [],
  senderName = 'You',
  senderAvatarUrl,
  isOfficialAdminUid,
  officialAdminTitle = 'OFFICIAL NEXUS ADMIN',
  nicknamesMap = {},
  onSetNickname,
  onOpenFriendshipHub,
  onOpenExpansionHub,
  expansionConfig,
  onThisDayMemories = [],
  peerIsVip = false,
  peerVerifiedMap,
  isCurrentUserVip = false,
  chatThemesConfig = DEFAULT_CHAT_THEMES_ADMIN_CONFIG,
  chatThemesCatalog = DEFAULT_NEXUS_CHAT_THEMES,
  onOpenSubscription,
}) => {
  const [hologramEnabled, setHologramEnabled] = useState(() => getLocalHologramEnabled());
  const [officialAdminAiConfig, setOfficialAdminAiConfig] =
    useState<OfficialAdminAiConfig | null>(null);
  const [officialAdminChatAiState, setOfficialAdminChatAiState] =
    useState<OfficialAdminChatAiState | null>(null);
  const [togglingAdminAi, setTogglingAdminAi] = useState(false);

  const isOfficialPeer =
    !conversation.isGroup &&
    Boolean(conversation.peerUid && isOfficialAdminUid?.(conversation.peerUid));
  const isViewerOfficialAdmin = Boolean(currentUid && isOfficialAdminUid?.(currentUid));

  useEffect(() => {
    if (!isOfficialPeer && !isViewerOfficialAdmin) return;
    const unsubCfg = subscribeOfficialAdminAiConfig(setOfficialAdminAiConfig);
    const unsubState = !conversation.isGroup
      ? subscribeOfficialAdminChatAiState(conversation.id, setOfficialAdminChatAiState)
      : () => {};
    return () => {
      unsubCfg();
      unsubState();
    };
  }, [conversation.id, conversation.isGroup, isOfficialPeer, isViewerOfficialAdmin]);

  useEffect(() => {
    const onHol = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean }>).detail;
      setHologramEnabled(Boolean(detail?.enabled ?? getLocalHologramEnabled()));
    };
    window.addEventListener('cwf-hologram-change', onHol);
    return () => window.removeEventListener('cwf-hologram-change', onHol);
  }, []);
  const peerResolved =
    !conversation.isGroup && conversation.peerUid
      ? resolveDisplayNameWithNickname(conversation.peerUid, conversation.name, nicknamesMap)
      : {
          displayName: conversation.name,
          originalName: conversation.name,
          nickname: '',
          hasCustomNickname: false,
        };
  const resolvedChatTitle = peerResolved.displayName;
  const fCtx = { uid: currentUid, isAdmin: isAdminUser, isVerified: isVerifiedUser };
  const messagingGate = canUseFeature(
    featureFlags,
    'chat',
    conversation.isGroup ? 'groupMessaging' : 'privateMessaging',
    fCtx
  );
  const voiceGate = canUseFeature(featureFlags, 'chat', 'voiceMessages', fCtx);
  const imageGate = canUseFeature(featureFlags, 'chat', 'imageSharing', fCtx);
  const videoGate = canUseFeature(featureFlags, 'chat', 'videoSharing', fCtx);
  const fileGate = canUseFeature(featureFlags, 'chat', 'fileSharing', fCtx);
  const reactionGate = canUseFeature(featureFlags, 'chat', 'messageReactions', fCtx);
  const editGate = canUseFeature(featureFlags, 'chat', 'messageEditing', fCtx);
  const deleteGate = canUseFeature(featureFlags, 'chat', 'messageDeletion', fCtx);
  const forwardGate = canUseFeature(featureFlags, 'chat', 'messageForwarding', fCtx);
  const readReceiptGate = canUseFeature(featureFlags, 'chat', 'readReceipts', fCtx);
  const typingGate = canUseFeature(featureFlags, 'chat', 'typingIndicators', fCtx);
  const onlineGate = canUseFeature(featureFlags, 'chat', 'onlineStatus', fCtx);
  const lastSeenGate = canUseFeature(featureFlags, 'chat', 'lastSeen', fCtx);
  const voiceCallGate = canUseFeature(
    featureFlags,
    'calls',
    conversation.isGroup ? 'groupCalls' : 'voiceCalls',
    fCtx
  );
  const videoCallGate = canUseFeature(
    featureFlags,
    'calls',
    conversation.isGroup ? 'groupCalls' : 'videoCalls',
    fCtx
  );
  const aiCompanionGate = canUseFeature(featureFlags, 'nextgen', 'aiCompanion', fCtx);
  const livePresenceGate = canUseFeature(featureFlags, 'nextgen', 'livePresence', fCtx);
  const translatorGate = canUseFeature(featureFlags, 'nextgen', 'messageTranslator', fCtx);
  const voiceToTextGate = canUseFeature(featureFlags, 'nextgen', 'voiceToText', fCtx);
  const scheduledGate = canUseFeature(featureFlags, 'nextgen', 'scheduledMessages', fCtx);
  const universeGate = canUseFeature(featureFlags, 'nextgen', 'personalChatUniverse', fCtx);
  const memoryLaneGate = canUseFeature(featureFlags, 'nextgen', 'memoryLane', fCtx);
  const smartPollsGate = canUseFeature(featureFlags, 'nextgen', 'smartGroupPolls', fCtx);
  const vaultGate = canUseFeature(featureFlags, 'nextgen', 'privateChatVault', fCtx);
  const chatEffectsGate = canUseFeature(featureFlags, 'friendship', 'customChatEffects', fCtx);
  const memoryNotifGate = canUseFeature(featureFlags, 'friendship', 'memoryNotifications', fCtx);
  const virtualPetGate = canUseFeature(featureFlags, 'friendship', 'virtualPet', fCtx);
  const chatEffectsEnabled =
    chatEffectsGate.allowed && appSettings.privacy.chatEffectsEnabled !== false;

  const effectiveReadReceipts =
    (readReceiptsEnabled ?? appSettings.privacy.readReceipts) && readReceiptGate.allowed;
  const messagingRestricted = Boolean(conversation.isBlocked || conversation.blockedByPeer);

  const [chatPet, setChatPet] = useState<VirtualPetState | null>(null);
  const [petModalOpen, setPetModalOpen] = useState(false);
  const [petSystemConfig, setPetSystemConfig] = useState<PetSystemConfig>(DEFAULT_PET_SYSTEM_CONFIG);
  const [userPetOverride, setUserPetOverride] = useState<UserPetOverride | null>(null);
  const [petRefreshTick, setPetRefreshTick] = useState(0);
  const [verifiedPetLevel, setVerifiedPetLevel] = useState(1);
  const [viewedMapLocation, setViewedMapLocation] = useState<LocationData | null>(null);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const chatStageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsubCfg = subscribePetSystemConfig(setPetSystemConfig);
    const unsubOv = subscribeUserPetOverride(currentUid, setUserPetOverride);
    let active = true;
    void fetchPetXpProfile(currentUid).then((prof) => {
      if (active && prof?.level) setVerifiedPetLevel(prof.level);
    });
    const unsubXp = subscribeChatPetXpAwarded((detail) => {
      if (active && detail.profile?.level) setVerifiedPetLevel(detail.profile.level);
    });
    const onRevoked = (ev: Event) => {
      const custom = ev as CustomEvent<{ profile?: { level?: number } }>;
      if (active && custom.detail?.profile?.level) {
        setVerifiedPetLevel(custom.detail.profile.level);
      }
    };
    window.addEventListener('nexus:pet-xp-revoked', onRevoked);
    return () => {
      active = false;
      unsubCfg();
      unsubOv();
      unsubXp();
      window.removeEventListener('nexus:pet-xp-revoked', onRevoked);
    };
  }, [currentUid]);

  const chatPetTarget = useMemo<ChatPetTarget>(
    () => ({
      chatId: conversation.id,
      isGroup: Boolean(conversation.isGroup),
      myUid: currentUid,
      myName: senderName || 'You',
      peerUid: conversation.peerUid,
      peerName: resolvedChatTitle,
    }),
    [
      conversation.id,
      conversation.isGroup,
      currentUid,
      senderName,
      conversation.peerUid,
      resolvedChatTitle,
    ]
  );

  useEffect(() => {
    if (!virtualPetGate.visible || !virtualPetGate.allowed || !conversation.id || !currentUid) {
      setChatPet(null);
      return;
    }
    return subscribeChatPet(chatPetTarget, setChatPet);
  }, [virtualPetGate.visible, virtualPetGate.allowed, chatPetTarget, conversation.id, currentUid]);

  const [draft, setDraft] = useState('');
  const [showEmojiBar, setShowEmojiBar] = useState(false);
  const [emojiPickerTab, setEmojiPickerTab] = useState<'emoji' | 'stickers'>('emoji');
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showThreadMenu, setShowThreadMenu] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmDeleteChatOpen, setConfirmDeleteChatOpen] = useState(false);
  const [activeEffect, setActiveEffect] = useState<{ type: ChatEffectType; key: number }>({
    type: 'none',
    key: 0,
  });
  const [effectPickerOpen, setEffectPickerOpen] = useState(false);
  const [onThisDayDismissed, setOnThisDayDismissed] = useState(false);

  // In-thread search & advanced filtering drawer
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  // Reply / Edit / Forward / Action menu / Info / Multi-select
  const [replyingTo, setReplyingTo] = useState<ReplyReference | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<Message | null>(null);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(() => new Set());
  const [batchForwardingMsgs, setBatchForwardingMsgs] = useState<Message[] | null>(null);
  const [batchDeleteModalOpen, setBatchDeleteModalOpen] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [reactionPickerMsg, setReactionPickerMsg] = useState<Message | null>(null);
  const [reactionDetailsMsg, setReactionDetailsMsg] = useState<Message | null>(null);
  const [reactionDetailsInitialEmoji, setReactionDetailsInitialEmoji] = useState<string | null>(null);
  const [optimisticReactions, setOptimisticReactions] = useState<Record<string, Record<string, string[]>>>({});
  const [infoMsg, setInfoMsg] = useState<Message | null>(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [copiedToastId, setCopiedToastId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccessToast, setActionSuccessToast] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [unreadBelowCount, setUnreadBelowCount] = useState(0);
  const [renderWindowCount, setRenderWindowCount] = useState<number>(DEFAULT_RENDER_WINDOW);
  const [revealedHiddenMediaIds, setRevealedHiddenMediaIds] = useState<Set<string>>(() => new Set());
  const [manuallyDownloadedIds, setManuallyDownloadedIds] = useState<Set<string>>(() => new Set());
  const t = getTranslations(appSettings.appearance.language);

  const selectedMessages = useMemo(
    () => conversation.messages.filter((m) => selectedMessageIds.has(m.id)),
    [conversation.messages, selectedMessageIds]
  );
  const activeReactionDetailsMsg = useMemo(() => {
    if (!reactionDetailsMsg) return null;
    const base = conversation.messages.find((m) => m.id === reactionDetailsMsg.id) || reactionDetailsMsg;
    const override = optimisticReactions[base.id];
    return override ? { ...base, reactions: override } : base;
  }, [reactionDetailsMsg, conversation.messages, optimisticReactions]);

  const reactionParticipantMeta = useMemo(() => {
    const names: Record<string, string> = {};
    const avatars: Record<string, string> = {};
    const colors: Record<string, string> = {};
    if (!conversation.isGroup && conversation.peerUid) {
      names[conversation.peerUid] = conversation.name;
      if (conversation.avatar) avatars[conversation.peerUid] = conversation.avatar;
      if (conversation.avatarColor) colors[conversation.peerUid] = conversation.avatarColor;
    }
    if (conversation.members?.length) {
      conversation.members.forEach((m) => {
        names[m.uid] = m.fullName || m.username || 'Member';
        if (m.avatarUrl) avatars[m.uid] = m.avatarUrl;
        if (m.avatarColor) colors[m.uid] = m.avatarColor;
      });
    }
    return { names, avatars, colors };
  }, [conversation.isGroup, conversation.peerUid, conversation.name, conversation.avatar, conversation.avatarColor, conversation.members]);
  const isSelectionMode = selectedMessageIds.size > 0;
  const allSelectedStarred =
    selectedMessages.length > 0 && selectedMessages.every((m) => Boolean(m.starred));
  const canBatchForward =
    forwardGate.allowed && selectedMessages.some((m) => !m.deletedForAll);
  const canBatchDeleteEveryone =
    deleteGate.allowed &&
    selectedMessages.length > 0 &&
    selectedMessages.every(
      (m) => m.isMe && !m.deletedForAll && !m.pending && !m.failed
    );

  const clearSelection = useCallback(() => {
    setSelectedMessageIds(new Set());
    setBatchDeleteModalOpen(false);
    setBatchForwardingMsgs(null);
  }, []);

  // Poll & Disappearing Timer & Next-Gen modals
  const [pollModalOpen, setPollModalOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollAllowMultiple, setPollAllowMultiple] = useState(true);
  const [pollExpiryHours, setPollExpiryHours] = useState<number>(0);
  const [timerModalOpen, setTimerModalOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [aiCompanionState, setAiCompanionState] = useState<{ open: boolean; mode: AiCompanionMode }>({
    open: false,
    mode: 'reply_suggestions',
  });
  const [scheduledModalOpen, setScheduledModalOpen] = useState(false);
  const [universeModalOpen, setUniverseModalOpen] = useState(false);
  const [memoryLaneModalOpen, setMemoryLaneModalOpen] = useState(false);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [translatingDraft, setTranslatingDraft] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  const [quickRepliesLoading, setQuickRepliesLoading] = useState(false);
  const [quickRepliesError, setQuickRepliesError] = useState('');
  const [quickRepliesForMsgId, setQuickRepliesForMsgId] = useState('');
  const [dismissedQuickReplyIds, setDismissedQuickReplyIds] = useState<Record<string, boolean>>({});

  // Pre-send Media Preview Modal (gallery images / videos before uploading)
  const [pendingMediaPreview, setPendingMediaPreview] = useState<{
    file: File;
    url: string;
    type: 'image' | 'video';
    caption: string;
  } | null>(null);

  // Group @mentions autocomplete & profile long-press sheets
  const [mentionTrigger, setMentionTrigger] = useState<{
    start: number;
    end: number;
    query: string;
  } | null>(null);
  const [mentionSelectedIndex, setMentionSelectedIndex] = useState(0);
  const [headerProfileSheetOpen, setHeaderProfileSheetOpen] = useState(false);
  const [memberProfileSheet, setMemberProfileSheet] = useState<GroupMemberInfo | null>(null);
  const headerHoldTimerRef = useRef<number | null>(null);
  const headerPointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressHeaderClickRef = useRef(false);
  const threadMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  useBackOverlay(
    searchOpen,
    () => {
      setSearchOpen(false);
      setSearchQuery('');
    },
    'thread-search'
  );
  useBackOverlay(
    filterDrawerOpen,
    () => setFilterDrawerOpen(false),
    'thread-filter-drawer'
  );
  useBackOverlay(showEmojiBar, () => setShowEmojiBar(false), 'thread-emoji-bar');
  useBackOverlay(showAttachMenu, () => setShowAttachMenu(false), 'thread-attach-menu');
  useBackOverlay(showThreadMenu, () => setShowThreadMenu(false), 'thread-menu');
  useBackOverlay(
    Boolean(activeActionMsgId),
    () => setActiveActionMsgId(null),
    'thread-msg-actions'
  );
  useBackOverlay(
    isSelectionMode,
    clearSelection,
    'thread-multi-select'
  );
  useBackOverlay(
    Boolean(reactionPickerMsg),
    () => setReactionPickerMsg(null),
    'thread-reaction-picker'
  );
  useBackOverlay(
    Boolean(forwardingMsg || batchForwardingMsgs),
    () => {
      setForwardingMsg(null);
      setBatchForwardingMsgs(null);
    },
    'thread-forward-modal'
  );
  useBackOverlay(
    batchDeleteModalOpen,
    () => setBatchDeleteModalOpen(false),
    'thread-batch-delete-modal'
  );
  useBackOverlay(Boolean(infoMsg), () => setInfoMsg(null), 'thread-info-modal');
  useBackOverlay(
    Boolean(lightboxImageUrl),
    () => setLightboxImageUrl(null),
    'thread-lightbox'
  );
  useBackOverlay(pollModalOpen, () => setPollModalOpen(false), 'thread-poll-modal');
  useBackOverlay(timerModalOpen, () => setTimerModalOpen(false), 'thread-timer-modal');
  useBackOverlay(
    confirmClearOpen,
    () => setConfirmClearOpen(false),
    'thread-confirm-clear'
  );
  useBackOverlay(
    confirmDeleteChatOpen,
    () => setConfirmDeleteChatOpen(false),
    'thread-confirm-delete'
  );
  useBackOverlay(
    Boolean(pendingMediaPreview),
    () => setPendingMediaPreview(null),
    'thread-media-preview'
  );
  useBackOverlay(
    headerProfileSheetOpen,
    () => setHeaderProfileSheetOpen(false),
    'thread-header-profile-sheet'
  );
  useBackOverlay(
    Boolean(memberProfileSheet),
    () => setMemberProfileSheet(null),
    'thread-member-profile-sheet'
  );
  useBackOverlay(
    aiCompanionState.open,
    () => setAiCompanionState((prev) => ({ ...prev, open: false })),
    'thread-ai-companion'
  );
  useBackOverlay(
    Boolean(viewedMapLocation),
    () => setViewedMapLocation(null),
    'thread-viewed-map-location'
  );
  useBackOverlay(
    locationPickerOpen,
    () => setLocationPickerOpen(false),
    'thread-location-picker'
  );
  useBackOverlay(
    scheduledModalOpen,
    () => setScheduledModalOpen(false),
    'thread-scheduled-modal'
  );
  useBackOverlay(
    universeModalOpen,
    () => setUniverseModalOpen(false),
    'thread-universe-modal'
  );
  useBackOverlay(
    memoryLaneModalOpen,
    () => setMemoryLaneModalOpen(false),
    'thread-memory-lane-modal'
  );
  useBackOverlay(eventModalOpen, () => setEventModalOpen(false), 'thread-event-modal');

  // Upload progress
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadLabel, setUploadLabel] = useState<string>('');

  // Hold-to-record Voice Recording state + Live Waveform
  const [isRecording, setIsRecording] = useState(false);
  const [recordingLocked, setRecordingLocked] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [holdDragX, setHoldDragX] = useState(0);
  const [waveLevels, setWaveLevels] = useState<number[]>(() =>
    Array.from({ length: 16 }, (_, idx) => 22 + ((idx * 17) % 45))
  );
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const waveRafRef = useRef<number | null>(null);
  const holdActiveRef = useRef<boolean>(false);
  const holdStartXRef = useRef<number>(0);
  const holdStartTsRef = useRef<number>(0);
  const shouldSendOnStopRef = useRef<boolean>(true);

  // Audio playback
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // File inputs
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  // Scroll, composer focus & typing refs
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const typingTimeoutRef = useRef<number | null>(null);
  const prevMsgCountRef = useRef<number>(0);
  const prevVisibleStartIdRef = useRef<string | null>(null);
  const prevLastMsgIdRef = useRef<string | null>(null);
  const prevScrollHeightRef = useRef<number>(0);
  const isNearBottomRef = useRef<boolean>(true);
  const pendingInitialScrollRef = useRef<boolean>(true);
  const pendingScrollToIdRef = useRef<string | null>(null);
  const prevShowScrollBottomRef = useRef<boolean>(false);
  const scrollRafRef = useRef<number | null>(null);
  const topLoadGuardRef = useRef<number>(0);
  const [unreadAnchorState, setUnreadAnchorState] = useState<{
    chatId: string;
    msgId: string | null;
    count: number;
  }>({ chatId: '', msgId: null, count: 0 });
  const totalMsgs = conversation.messages.length;
  const windowStartIdx = Math.max(0, totalMsgs - renderWindowCount);
  const visibleMessages = useMemo(
    () => (windowStartIdx === 0 ? conversation.messages : conversation.messages.slice(windowStartIdx)),
    [conversation.messages, windowStartIdx]
  );

  const animatedChatIdRef = useRef<string>(conversation.id);
  const seenMsgIdsRef = useRef<Set<string>>(new Set(conversation.messages.map((m) => m.id)));
  const animatedMsgIdsRef = useRef<Set<string>>(new Set());
  const msgAnimationClassMap = useMemo(() => {
    if (animatedChatIdRef.current !== conversation.id) {
      animatedChatIdRef.current = conversation.id;
      seenMsgIdsRef.current = new Set(conversation.messages.map((m) => m.id));
      animatedMsgIdsRef.current = new Set();
    } else if (seenMsgIdsRef.current.size === 0 && conversation.messages.length > 0 && pendingInitialScrollRef.current) {
      conversation.messages.forEach((m) => seenMsgIdsRef.current.add(m.id));
    } else {
      conversation.messages.forEach((m) => {
        if (!seenMsgIdsRef.current.has(m.id)) {
          seenMsgIdsRef.current.add(m.id);
          if (!loadingOlder) {
            animatedMsgIdsRef.current.add(m.id);
          }
        }
      });
    }
    const map: Record<string, string> = {};
    visibleMessages.forEach((m) => {
      if (animatedMsgIdsRef.current.has(m.id)) {
        map[m.id] = m.isMe ? 'animate-msg-send' : 'spring-msg-in';
      }
    });
    return map;
  }, [conversation.id, conversation.messages, visibleMessages, loadingOlder]);

  const scrollMessagesToBottom = useCallback((smooth = false) => {
    const el = messagesContainerRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    prevShowScrollBottomRef.current = false;
    setShowScrollBottom(false);
    setUnreadBelowCount(0);
    window.requestAnimationFrame(() => {
      const target = messagesContainerRef.current;
      if (!target) return;
      if (smooth) {
        target.scrollTo({ top: target.scrollHeight, behavior: 'smooth' });
      } else {
        target.scrollTop = target.scrollHeight;
      }
    });
  }, []);

  const ensureMessageRenderedAndScroll = useCallback(
    (targetId: string) => {
      const existingEl = msgRefs.current[targetId];
      if (existingEl) {
        existingEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const targetIdx = conversation.messages.findIndex((m) => m.id === targetId);
      if (targetIdx === -1) return;
      const neededWindow = Math.max(DEFAULT_RENDER_WINDOW, totalMsgs - targetIdx + 12);
      pendingScrollToIdRef.current = targetId;
      setRenderWindowCount((prev) => (neededWindow > prev ? neededWindow : prev));
    },
    [conversation.messages, totalMsgs]
  );

  useEffect(() => {
    setDraft('');
    setReplyingTo(null);
    setEditingMessage(null);
    setActiveActionMsgId(null);
    setSelectedMessageIds(new Set());
    setBatchForwardingMsgs(null);
    setBatchDeleteModalOpen(false);
    setReactionPickerMsg(null);
    setInfoMsg(null);
    setShowThreadMenu(false);
    setShowAttachMenu(false);
    setShowEmojiBar(false);
    setEmojiPickerTab('emoji');
    setConfirmClearOpen(false);
    setConfirmDeleteChatOpen(false);
    setSearchOpen(false);
    setSearchQuery('');
    setFilterDrawerOpen(false);
    setActionError(null);
    setActionSuccessToast(null);
    prevShowScrollBottomRef.current = false;
    setShowScrollBottom(false);
    setUnreadBelowCount(0);
    setRenderWindowCount(DEFAULT_RENDER_WINDOW);
    setMentionTrigger(null);
    setMentionSelectedIndex(0);
    setHeaderProfileSheetOpen(false);
    setMemberProfileSheet(null);
    setPendingMediaPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    prevMsgCountRef.current = 0;
    prevVisibleStartIdRef.current = null;
    prevLastMsgIdRef.current = null;
    prevScrollHeightRef.current = 0;
    pendingScrollToIdRef.current = null;
    isNearBottomRef.current = true;
    pendingInitialScrollRef.current = true;
    if (composerInputRef.current) {
      composerInputRef.current.style.height = 'auto';
    }
    if (conversation.messages.length > 0) {
      scrollMessagesToBottom(false);
      pendingInitialScrollRef.current = false;
      prevMsgCountRef.current = conversation.messages.length;
      prevVisibleStartIdRef.current =
        conversation.messages[Math.max(0, conversation.messages.length - DEFAULT_RENDER_WINDOW)]?.id || null;
      prevLastMsgIdRef.current = conversation.messages[conversation.messages.length - 1]?.id || null;
    }
    // Capture unread incoming divider anchor when opening a thread
    const unreadNum = Number(conversation.unreadCount || 0);
    if (unreadNum > 0 && conversation.messages.length > 0) {
      const incoming = conversation.messages.filter((m) => !m.isMe && !m.deletedForAll);
      if (incoming.length > 0) {
        const idx = Math.max(0, incoming.length - Math.min(unreadNum, incoming.length));
        setUnreadAnchorState({
          chatId: conversation.id,
          msgId: incoming[idx]?.id || null,
          count: Math.min(unreadNum, incoming.length),
        });
      } else {
        setUnreadAnchorState({ chatId: conversation.id, msgId: null, count: 0 });
      }
    } else {
      setUnreadAnchorState({ chatId: conversation.id, msgId: null, count: 0 });
    }
  }, [conversation.id, scrollMessagesToBottom]);

  useLayoutEffect(() => {
    const el = messagesContainerRef.current;
    const msgs = conversation.messages;
    const count = msgs.length;
    const firstVisibleId = visibleMessages[0]?.id || null;
    const lastMsg = count > 0 ? msgs[count - 1] : null;
    const lastMsgId = lastMsg?.id || null;

    if (pendingScrollToIdRef.current) {
      const targetId = pendingScrollToIdRef.current;
      const targetEl = msgRefs.current[targetId];
      if (targetEl) {
        pendingScrollToIdRef.current = null;
        window.requestAnimationFrame(() => {
          msgRefs.current[targetId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      }
    }

    if (count === 0) {
      prevMsgCountRef.current = 0;
      prevVisibleStartIdRef.current = null;
      prevLastMsgIdRef.current = null;
      prevScrollHeightRef.current = el?.scrollHeight || 0;
      return;
    }

    if (pendingInitialScrollRef.current) {
      pendingInitialScrollRef.current = false;
      scrollMessagesToBottom(false);
      window.setTimeout(() => scrollMessagesToBottom(false), 60);
    } else if (
      el &&
      prevLastMsgIdRef.current &&
      lastMsgId === prevLastMsgIdRef.current &&
      (count > prevMsgCountRef.current ||
        (firstVisibleId && firstVisibleId !== prevVisibleStartIdRef.current))
    ) {
      if (count > prevMsgCountRef.current) {
        const prependedCount = count - prevMsgCountRef.current;
        setRenderWindowCount((prev) => Math.max(prev + prependedCount, DEFAULT_RENDER_WINDOW));
      }
      // Older messages were prepended or the visible render window expanded upward: preserve exact offset before paint
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      if (delta > 0) {
        el.scrollTop += delta;
      }
    } else if (!loadingOlder && lastMsgId && lastMsgId !== prevLastMsgIdRef.current) {
      if (lastMsg?.isMe || isNearBottomRef.current) {
        scrollMessagesToBottom(prevMsgCountRef.current > 0);
      } else {
        prevShowScrollBottomRef.current = true;
        setShowScrollBottom(true);
        const added = Math.max(1, count - prevMsgCountRef.current);
        setUnreadBelowCount((prev) => prev + added);
      }
    }

    prevMsgCountRef.current = count;
    prevVisibleStartIdRef.current = firstVisibleId;
    prevLastMsgIdRef.current = lastMsgId;
    if (el) {
      prevScrollHeightRef.current = el.scrollHeight;
    }
  }, [conversation.messages, visibleMessages, loadingOlder, scrollMessagesToBottom]);

  const activeTypingNames = useMemo(() => {
    if (typingMap && Object.prototype.hasOwnProperty.call(typingMap, conversation.id)) {
      return typingMap[conversation.id] || [];
    }
    return conversation.typingUserNames || [];
  }, [typingMap, conversation.id, conversation.typingUserNames]);

  const isOtherTyping =
    (activeTypingNames.length > 0 ||
      Boolean(
        conversation.typing &&
          (!typingMap || !Object.prototype.hasOwnProperty.call(typingMap, conversation.id))
      )) &&
    typingGate.allowed &&
    !conversation.isBlocked;

  const typingLeadMember = useMemo(() => {
    if (!conversation.isGroup || activeTypingNames.length === 0 || !conversation.members?.length) {
      return null;
    }
    const targetName = activeTypingNames[0].trim().toLowerCase();
    return (
      conversation.members.find((m) => m.fullName.trim().toLowerCase() === targetName) || null
    );
  }, [conversation.isGroup, conversation.members, activeTypingNames]);

  const typingParticipantText = useMemo(() => {
    if (!isOtherTyping) return '';
    const clean = activeTypingNames.map((n) => n.trim().split(/\s+/)[0]).filter(Boolean);
    if (clean.length === 0) {
      return conversation.isGroup ? 'Someone is typing' : 'Typing';
    }
    if (!conversation.isGroup) {
      return `${clean[0]} is typing`;
    }
    if (clean.length === 1) return `${clean[0]} is typing`;
    if (clean.length === 2) return `${clean[0]} & ${clean[1]} are typing`;
    return `${clean[0]}, ${clean[1]} +${clean.length - 2} typing`;
  }, [isOtherTyping, activeTypingNames, conversation.isGroup]);

  useEffect(() => {
    if (isOtherTyping && isNearBottomRef.current) {
      const raf = window.requestAnimationFrame(() => {
        scrollMessagesToBottom(true);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [isOtherTyping, activeTypingNames.length, scrollMessagesToBottom]);

  // Keep latest message pinned during keyboard open/close & composer height changes without jumping older scroll
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    let rafId: number | null = null;
    const syncBottomOnViewportShift = () => {
      if (window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
      if (isNearBottomRef.current) {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          const el = messagesContainerRef.current;
          if (el && isNearBottomRef.current) {
            el.scrollTop = el.scrollHeight;
          }
        });
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncBottomOnViewportShift();
          })
        : null;
    resizeObserver?.observe(container);

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', syncBottomOnViewportShift, { passive: true });
      vv.addEventListener('scroll', syncBottomOnViewportShift, { passive: true });
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
      resizeObserver?.disconnect();
      if (vv) {
        vv.removeEventListener('resize', syncBottomOnViewportShift);
        vv.removeEventListener('scroll', syncBottomOnViewportShift);
      }
    };
  }, [conversation.id]);

  // Focus composer smoothly when triggered from notification Reply action
  useEffect(() => {
    if (!focusComposerSignal || messagingRestricted || !messagingGate.allowed) return;
    const timer = window.setTimeout(() => {
      composerInputRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusComposerSignal, conversation.id, messagingRestricted, messagingGate.allowed]);

  // Keep textarea height accurately synced with draft (including auto-reset after send/clear)
  useEffect(() => {
    const el = composerInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (draft) {
      el.style.height = `${Math.min(el.scrollHeight, 116)}px`;
    }
  }, [draft, editingMessage]);

  const cleanupRecordingAudioPipeline = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (waveRafRef.current) {
      window.cancelAnimationFrame(waveRafRef.current);
      waveRafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      cleanupRecordingAudioPipeline();
      audioPlayerRef.current?.pause();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (pendingMediaPreview?.url) {
        URL.revokeObjectURL(pendingMediaPreview.url);
      }
    };
  }, [pendingMediaPreview?.url]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return conversation.messages
      .filter(
        (m) =>
          m.text.toLowerCase().includes(q) ||
          (m.fileName && m.fileName.toLowerCase().includes(q))
      )
      .map((m) => m.id);
  }, [conversation.messages, searchQuery]);

  const formatMessageContextText = useCallback((m: Message): string => {
    const raw = (m.text || '').trim();
    if (m.type === 'poll') return `[Poll: ${m.pollData?.question || raw}]`;
    if (m.type === 'event') return `[Event: ${m.eventData?.title || raw}]`;
    if (m.type === 'location') return `[Shared location: ${m.locationData?.label || raw || 'Pin'}]`;
    if (m.type === 'voice' || m.type === 'audio') {
      return raw ? `[Voice message: ${raw}]` : '[Sent a voice message]';
    }
    if (m.type === 'image') return raw ? `[Photo with caption: ${raw}]` : '[Shared a photo]';
    if (m.type === 'video') return raw ? `[Video with caption: ${raw}]` : '[Shared a video]';
    if (m.type === 'document') {
      return m.fileName
        ? `[Shared file "${m.fileName}"${raw ? `: ${raw}` : ''}]`
        : `[Shared a document${raw ? `: ${raw}` : ''}]`;
    }
    return raw;
  }, []);

  const { latestEligibleMsg, lastReceivedMsg } = useMemo(() => {
    const eligible = conversation.messages.filter((m) => !m.deletedForAll && (m.type as string) !== 'system');
    const latest = eligible.length > 0 ? eligible[eligible.length - 1] : null;
    let lastRecv: Message | null = null;
    for (let i = eligible.length - 1; i >= 0; i -= 1) {
      const m = eligible[i];
      if (!m.isMe && m.senderId !== currentUid) {
        lastRecv = m;
        break;
      }
    }
    return { latestEligibleMsg: latest, lastReceivedMsg: lastRecv };
  }, [conversation.messages, currentUid]);

  const loadQuickRepliesForMessage = useCallback(
    async (targetMsg: Message, forceRefresh = false) => {
      const anchorText = formatMessageContextText(targetMsg);
      if (!anchorText) return;
      setQuickRepliesLoading(true);
      setQuickRepliesError('');
      setQuickRepliesForMsgId(targetMsg.id);
      try {
        const idx = conversation.messages.findIndex((m) => m.id === targetMsg.id);
        const startIdx = Math.max(0, (idx === -1 ? conversation.messages.length : idx) - 5);
        const preceding = conversation.messages
          .slice(startIdx, idx === -1 ? conversation.messages.length : idx)
          .filter((m) => !m.deletedForAll && (m.type as string) !== 'system')
          .map((m) => ({
            sender: m.isMe || m.senderId === currentUid ? 'Me' : m.senderName || conversation.name,
            text: formatMessageContextText(m).slice(0, 260),
          }))
          .filter((x) => x.text);

        const langLabel =
          TRANSLATION_LANGUAGES.find((l) => l.code === preferredLanguage)?.label || 'Auto';

        const suggestions = await fetchQuickReplySuggestions({
          chatId: conversation.id,
          messageId: targetMsg.id,
          lastReceivedMessage: {
            sender: targetMsg.senderName || conversation.name,
            text: anchorText.slice(0, 500),
            type: targetMsg.type,
          },
          precedingContext: preceding,
          conversationType: conversation.isGroup ? 'group' : 'direct',
          conversationName: conversation.name,
          language: langLabel,
          forceRefresh,
        });
        setQuickReplies(suggestions);
      } catch (err) {
        setQuickReplies([]);
        setQuickRepliesError(
          err instanceof Error ? err.message : 'Could not load quick reply suggestions.'
        );
      } finally {
        setQuickRepliesLoading(false);
      }
    },
    [
      conversation.id,
      conversation.isGroup,
      conversation.messages,
      conversation.name,
      currentUid,
      formatMessageContextText,
      preferredLanguage,
    ]
  );

  const showQuickReplyBar = Boolean(
    lastReceivedMsg &&
      latestEligibleMsg?.id === lastReceivedMsg.id &&
      !editingMessage &&
      !isRecording &&
      !messagingRestricted &&
      messagingGate.allowed &&
      aiCompanionGate.allowed &&
      companionPrivacy.allowReplySuggestions !== false &&
      !dismissedQuickReplyIds[lastReceivedMsg.id]
  );

  useEffect(() => {
    setQuickReplies([]);
    setQuickRepliesError('');
    setQuickRepliesForMsgId('');
  }, [conversation.id]);

  useEffect(() => {
    if (!showQuickReplyBar || !lastReceivedMsg || !auth.currentUser) return;
    if (!companionPrivacy.allowChatReadOnInvoke) return;
    if (quickRepliesForMsgId === lastReceivedMsg.id) return;
    void loadQuickRepliesForMessage(lastReceivedMsg, false);
  }, [
    showQuickReplyBar,
    lastReceivedMsg,
    companionPrivacy.allowChatReadOnInvoke,
    quickRepliesForMsgId,
    loadQuickRepliesForMessage,
  ]);

  useEffect(() => {
    if (searchMatches.length > 0) {
      const targetId = searchMatches[searchMatches.length - 1 - (searchCursor % searchMatches.length)];
      ensureMessageRenderedAndScroll(targetId);
    }
  }, [searchMatches, searchCursor, ensureMessageRenderedAndScroll]);

  const normalizedCurrentHandle = useMemo(
    () => currentUsername.trim().replace(/^@/, '').toLowerCase(),
    [currentUsername]
  );

  const groupMembersByHandle = useMemo(() => {
    const map = new Map<string, GroupMemberInfo>();
    (conversation.members || []).forEach((m) => {
      const h = (m.username || '').trim().replace(/^@/, '').toLowerCase();
      if (h) map.set(h, m);
    });
    return map;
  }, [conversation.members]);

  type MentionCandidate =
    | {
        kind: 'everyone';
        key: string;
        handle: string;
        label: string;
        subtitle: string;
        memberCount: number;
      }
    | {
        kind: 'member';
        key: string;
        handle: string;
        member: GroupMemberInfo;
      };

  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    if (!conversation.isGroup || !mentionTrigger) return [];
    const q = mentionTrigger.query.toLowerCase();
    const members = conversation.members || [];
    const out: MentionCandidate[] = [];
    if (!q || 'everyone'.includes(q) || 'all'.includes(q)) {
      out.push({
        kind: 'everyone',
        key: '__everyone__',
        handle: '@everyone',
        label: 'Everyone',
        subtitle: `Mention all ${members.length} group members (@everyone / @all)`,
        memberCount: members.length,
      });
    }
    const sortedMembers = [...members].sort((a, b) => {
      if (a.uid === currentUid) return 1;
      if (b.uid === currentUid) return -1;
      return a.fullName.localeCompare(b.fullName);
    });
    sortedMembers.forEach((m) => {
      const cleanHandle = (m.username || '').replace(/^@/, '');
      const fullLower = m.fullName.toLowerCase();
      const handleLower = cleanHandle.toLowerCase();
      const nickLower = (nicknamesMap[m.uid] || '').toLowerCase();
      if (!q || handleLower.includes(q) || fullLower.includes(q) || (nickLower && nickLower.includes(q))) {
        out.push({
          kind: 'member',
          key: m.uid,
          handle: cleanHandle ? `@${cleanHandle}` : `@${m.fullName.replace(/\s+/g, '')}`,
          member: m,
        });
      }
    });
    return out.slice(0, 12);
  }, [conversation.isGroup, conversation.members, mentionTrigger, currentUid, nicknamesMap]);

  useEffect(() => {
    if (mentionSelectedIndex >= mentionCandidates.length) {
      setMentionSelectedIndex(0);
    }
  }, [mentionCandidates.length, mentionSelectedIndex]);

  const syncMentionTrigger = useCallback(
    (textValue: string, caretPos?: number | null) => {
      if (!conversation.isGroup || editingMessage) {
        if (mentionTrigger) setMentionTrigger(null);
        return;
      }
      const pos = typeof caretPos === 'number' ? caretPos : textValue.length;
      const before = textValue.slice(0, pos);
      const match = before.match(/(?:^|[\s(\["'])@([a-zA-Z0-9_.]*)$/);
      if (!match) {
        if (mentionTrigger) setMentionTrigger(null);
        return;
      }
      const query = match[1] || '';
      const start = before.length - query.length - 1;
      setMentionTrigger({ start, end: pos, query });
      setMentionSelectedIndex(0);
    },
    [conversation.isGroup, editingMessage, mentionTrigger]
  );

  const insertMentionCandidate = useCallback(
    (candidate: MentionCandidate) => {
      const trigger = mentionTrigger;
      const inserted = `${candidate.handle} `;
      if (!trigger) {
        const nextVal = `${draft}${draft && !/\s$/.test(draft) ? ' ' : ''}${inserted}`;
        handleDraftChange(nextVal);
        return;
      }
      const nextVal = `${draft.slice(0, trigger.start)}${inserted}${draft.slice(trigger.end)}`;
      const nextCursor = trigger.start + inserted.length;
      setMentionTrigger(null);
      setMentionSelectedIndex(0);
      handleDraftChange(nextVal);
      window.requestAnimationFrame(() => {
        const el = composerInputRef.current;
        if (el) {
          el.focus({ preventScroll: true });
          el.setSelectionRange(nextCursor, nextCursor);
          el.style.height = 'auto';
          el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
        }
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, mentionTrigger]
  );

  const handleDraftChange = (val: string, caretPos?: number | null) => {
    setDraft(val);
    syncMentionTrigger(val, caretPos);
    if (editingMessage || !typingGate.allowed) return;

    if (val.trim().length > 0) {
      onTypingChange(conversation.id, true);
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = window.setTimeout(() => {
        onTypingChange(conversation.id, false);
      }, 2800);
    } else {
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      onTypingChange(conversation.id, false);
    }
  };

  const openGroupMemberSheetByUidOrHandle = useCallback(
    (member: GroupMemberInfo) => {
      if (member.uid === currentUid) return;
      setMemberProfileSheet(member);
    },
    [currentUid]
  );

  const checkMessageMentionsMeOrAll = useCallback(
    (text: string): boolean => {
      if (!conversation.isGroup || !text) return false;
      const matches = text.match(/(?:^|[\s(\["'])(@(?:everyone|all|[a-zA-Z0-9_.]{1,40}))/gi);
      if (!matches) return false;
      return matches.some((raw) => {
        const token = raw.replace(/^[^@]*@/, '').toLowerCase();
        if (token === 'everyone' || token === 'all') return true;
        return Boolean(normalizedCurrentHandle && token === normalizedCurrentHandle);
      });
    },
    [conversation.isGroup, normalizedCurrentHandle]
  );

  const renderMessageTextWithMentions = useCallback(
    (text: string, isMeBubble: boolean) => {
      if (!conversation.isGroup || !text.includes('@')) {
        return text;
      }
      const regex = /(@(?:everyone|all|[a-zA-Z0-9_.]{1,40}))/g;
      const parts: React.ReactNode[] = [];
      let lastIdx = 0;
      let match: RegExpExecArray | null;
      let keyIdx = 0;

      while ((match = regex.exec(text)) !== null) {
        const fullToken = match[1];
        const matchStart = match.index;
        const prevChar = matchStart > 0 ? text[matchStart - 1] : '';
        const isBoundaryOk = matchStart === 0 || /[\s(\["',:]/.test(prevChar);
        const lowerHandle = fullToken.slice(1).toLowerCase();
        const isEveryone = lowerHandle === 'everyone' || lowerHandle === 'all';
        const matchedMember = groupMembersByHandle.get(lowerHandle);
        const isMeMention = Boolean(normalizedCurrentHandle && lowerHandle === normalizedCurrentHandle);

        if (!isBoundaryOk || (!isEveryone && !matchedMember && !isMeMention)) {
          continue;
        }

        if (matchStart > lastIdx) {
          parts.push(text.slice(lastIdx, matchStart));
        }

        if (isEveryone) {
          parts.push(
            <span
              key={`m_${keyIdx++}`}
              className={`inline-flex items-center px-1.5 py-0.25 mx-0.5 rounded-md font-semibold text-[0.94em] ${
                isMeBubble
                  ? 'bg-emerald-600/20 dark:bg-[#25D366]/25 text-emerald-900 dark:text-[#6EE7B7] ring-1 ring-emerald-600/35 dark:ring-[#25D366]/45'
                  : 'bg-[#25D366]/20 text-[#008069] dark:text-[#4ADE80] ring-1 ring-[#25D366]/40'
              }`}
            >
              {fullToken}
            </span>
          );
        } else if (isMeMention) {
          parts.push(
            <span
              key={`m_${keyIdx++}`}
              className="inline-flex items-center px-1.5 py-0.25 mx-0.5 rounded-md font-bold text-[0.94em] bg-amber-400/25 text-amber-900 dark:text-amber-300 ring-1 ring-amber-400/55"
            >
              {fullToken}
            </span>
          );
        } else if (matchedMember) {
          parts.push(
            <button
              key={`m_${keyIdx++}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openGroupMemberSheetByUidOrHandle(matchedMember);
              }}
              className="inline-flex items-center px-1.5 py-0.25 mx-0.5 rounded-md font-semibold text-[0.94em] bg-sky-500/15 dark:bg-[#53BDEB]/20 text-sky-700 dark:text-[#7DD3FC] hover:underline"
            >
              {fullToken}
            </button>
          );
        }

        lastIdx = matchStart + fullToken.length;
      }

      if (lastIdx === 0) return text;
      if (lastIdx < text.length) parts.push(text.slice(lastIdx));
      return parts;
    },
    [conversation.isGroup, groupMembersByHandle, normalizedCurrentHandle, openGroupMemberSheetByUidOrHandle]
  );

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setActionError(null);

    if (messagingRestricted) {
      setActionError('Unable to send message');
      return;
    }

    if (!messagingGate.allowed) {
      setActionError(messagingGate.reason || 'Messaging is currently disabled.');
      return;
    }

    if (editingMessage) {
      if (!editGate.allowed) {
        setActionError(editGate.reason || 'Message editing is currently disabled.');
        return;
      }
      try {
        await onEditMessage(conversation.id, editingMessage.id, trimmed);
        setEditingMessage(null);
        setDraft('');
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Could not edit message.');
      }
      return;
    }

    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    onTypingChange(conversation.id, false);

    const pendingReply = replyingTo;
    const savedDraft = draft;
    setDraft('');
    if (composerInputRef.current) {
      composerInputRef.current.style.height = 'auto';
    }
    setReplyingTo(null);
    setShowEmojiBar(false);
    scrollMessagesToBottom(true);

    try {
      await onSendMessage(conversation.id, trimmed, {
        type: 'text',
        replyTo: pendingReply,
      });
      if (chatEffectsEnabled) {
        const lower = trimmed.toLowerCase();
        const detected: ChatEffectType | null =
          /\b(happy birthday|fireworks|celebrate)\b/.test(lower)
            ? 'fireworks'
            : /\b(congrats|congratulations|party|yay)\b/.test(lower)
              ? 'confetti'
              : /\b(love you|miss you|happy anniversary)\b/.test(lower) || trimmed.includes('❤️')
                ? 'hearts'
                : /\b(winter|snow|snowing|merry christmas|let it snow)\b/.test(lower) ||
                    trimmed.includes('❄️') ||
                    trimmed.includes('⛄')
                  ? 'snow'
                  : null;
        if (detected) {
          setActiveEffect((prev) => ({ type: detected, key: prev.key + 1 }));
        }
      }
    } catch (err) {
      setDraft((prev) => (prev ? prev : savedDraft));
      if (pendingReply) {
        setReplyingTo((prev) => prev || pendingReply);
      }
      setActionError(err instanceof Error ? err.message : 'Message could not be delivered.');
    }
  };

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'media' | 'audio' | 'document'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (messagingRestricted) {
      setActionError('Unable to send message');
      return;
    }
    if (!messagingGate.allowed) {
      setActionError(messagingGate.reason || 'Messaging is currently disabled.');
      return;
    }

    let msgType: 'image' | 'video' | 'audio' | 'document' = 'document';
    if (kind === 'media') {
      msgType = file.type.startsWith('video/') ? 'video' : 'image';
    } else if (kind === 'audio') {
      msgType = 'audio';
    }

    const activeGate =
      msgType === 'image'
        ? imageGate
        : msgType === 'video'
          ? videoGate
          : msgType === 'audio'
            ? voiceGate
            : fileGate;
    if (!activeGate.allowed) {
      setActionError(activeGate.reason || `Sharing ${msgType} files is disabled by admin.`);
      return;
    }
    if (activeGate.entry.maxSizeMb && file.size > activeGate.entry.maxSizeMb * 1024 * 1024) {
      setActionError(`File exceeds the ${activeGate.entry.maxSizeMb} MB admin limit for ${msgType}.`);
      return;
    }

    setShowAttachMenu(false);
    setActionError(null);

    if (kind === 'media' && (msgType === 'image' || msgType === 'video')) {
      const previewUrl = URL.createObjectURL(file);
      setPendingMediaPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return {
          file,
          url: previewUrl,
          type: msgType,
          caption: draft.trim(),
        };
      });
      return;
    }

    setUploadLabel(file.name);
    setUploadPct(5);
    const caption = draft.trim();
    const pendingReply = replyingTo;
    setDraft('');
    setReplyingTo(null);

    try {
      await onSendAttachment(
        conversation.id,
        file,
        msgType,
        caption,
        { fileName: file.name, mimeType: file.type, replyTo: pendingReply },
        (pct) => setUploadPct(pct)
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to upload file.');
    } finally {
      setUploadPct(null);
      setUploadLabel('');
    }
  };

  const handleCancelMediaPreview = useCallback(() => {
    setPendingMediaPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  }, []);

  const handleConfirmMediaPreviewSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pendingMediaPreview) return;
    const item = pendingMediaPreview;
    const pendingReply = replyingTo;
    setPendingMediaPreview(null);
    URL.revokeObjectURL(item.url);
    setDraft('');
    setReplyingTo(null);
    setUploadLabel(item.file.name);
    setUploadPct(5);
    scrollMessagesToBottom(true);

    try {
      await onSendAttachment(
        conversation.id,
        item.file,
        item.type,
        item.caption.trim(),
        { fileName: item.file.name, mimeType: item.file.type, replyTo: pendingReply },
        (pct) => setUploadPct(pct)
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to upload media.');
    } finally {
      setUploadPct(null);
      setUploadLabel('');
    }
  };

  const startVoiceRecording = async (lockedInitially = false) => {
    setActionError(null);
    if (messagingRestricted) {
      setActionError('Unable to send message');
      return;
    }
    if (!voiceGate.allowed) {
      setActionError(voiceGate.reason || 'Voice messages are currently disabled by admin.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setActionError('Voice recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // If user already released & canceled before getUserMedia resolved
      if (!lockedInitially && !holdActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      shouldSendOnStopRef.current = true;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      mediaRecorderRef.current = recorder;
      recorder.start(120);
      recordingStartRef.current = Date.now();
      setRecordingSeconds(0);
      setRecordingLocked(lockedInitially);
      setHoldDragX(0);
      setIsRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - recordingStartRef.current) / 1000));
      }, 400);

      // Attach Web Audio AnalyserNode for live waveform bar animation
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const freqData = new Uint8Array(analyser.frequencyBinCount);
          const sampleWave = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteFrequencyData(freqData);
            const bars = Array.from({ length: 16 }, (_, idx) => {
              const raw = freqData[idx % freqData.length] || 0;
              return Math.min(100, Math.max(18, Math.round((raw / 255) * 100)));
            });
            setWaveLevels(bars);
            waveRafRef.current = window.requestAnimationFrame(sampleWave);
          };
          waveRafRef.current = window.requestAnimationFrame(sampleWave);
        }
      } catch {
        // Fallback CSS animate-wave-bar handles animation when AudioContext is blocked
      }
    } catch {
      holdActiveRef.current = false;
      setActionError('Microphone permission denied or unavailable.');
    }
  };

  const stopVoiceRecording = (shouldSend: boolean) => {
    shouldSendOnStopRef.current = shouldSend;
    holdActiveRef.current = false;
    setHoldDragX(0);
    setRecordingLocked(false);

    const recorder = mediaRecorderRef.current;
    const elapsedSec = Math.max(1, Math.round((Date.now() - recordingStartRef.current) / 1000));
    const mins = Math.floor(elapsedSec / 60);
    const secs = elapsedSec % 60;
    const durationLabel = `${mins}:${secs.toString().padStart(2, '0')}`;

    setIsRecording(false);
    setRecordingSeconds(0);

    if (!recorder) {
      cleanupRecordingAudioPipeline();
      return;
    }

    recorder.onstop = async () => {
      cleanupRecordingAudioPipeline();
      mediaRecorderRef.current = null;
      if (!shouldSendOnStopRef.current || recordedChunksRef.current.length === 0) {
        recordedChunksRef.current = [];
        return;
      }
      const mimeType = recorder.mimeType || 'audio/webm';
      const blob = new Blob(recordedChunksRef.current, { type: mimeType });
      recordedChunksRef.current = [];

      setUploadLabel('Voice message');
      setUploadPct(10);
      try {
        await onSendAttachment(
          conversation.id,
          blob,
          'voice',
          '',
          {
            fileName: `voice_${Date.now()}.webm`,
            mimeType,
            duration: durationLabel,
            replyTo: replyingTo,
          },
          (pct) => setUploadPct(pct)
        );
        setReplyingTo(null);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Unable to send message');
      } finally {
        setUploadPct(null);
        setUploadLabel('');
      }
    };

    try {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        cleanupRecordingAudioPipeline();
      }
    } catch {
      cleanupRecordingAudioPipeline();
    }
  };

  const handleMicPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isRecording) return;
    e.preventDefault();
    holdActiveRef.current = true;
    holdStartXRef.current = e.clientX;
    holdStartTsRef.current = Date.now();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // pointer capture optional
    }
    void startVoiceRecording(false);
  };

  const handleMicPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!holdActiveRef.current) return;
    const dx = Math.min(0, Math.max(-130, e.clientX - holdStartXRef.current));
    setHoldDragX(dx);
    if (dx <= -90 && isRecording) {
      stopVoiceRecording(false);
    }
  };

  const handleMicPointerUp = () => {
    if (!holdActiveRef.current) return;
    holdActiveRef.current = false;
    const heldMs = Date.now() - holdStartTsRef.current;
    if (heldMs < 350) {
      // Short tap keeps recording locked with Discard & Send controls
      setRecordingLocked(true);
      setHoldDragX(0);
      return;
    }
    if (holdDragX <= -75) {
      stopVoiceRecording(false);
    } else if (isRecording) {
      stopVoiceRecording(true);
    }
  };

  const toggleVoicePlayback = (msg: Message) => {
    if (!msg.mediaUrl) return;
    if (playingMsgId === msg.id && audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      setPlayingMsgId(null);
      return;
    }
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }
    const audio = new Audio(msg.mediaUrl);
    audioPlayerRef.current = audio;
    audio.onended = () => setPlayingMsgId(null);
    audio.onerror = () => {
      setPlayingMsgId(null);
      setActionError('Could not play voice audio.');
    };
    void audio.play();
    setPlayingMsgId(msg.id);
  };

  const copyTextToClipboard = useCallback(async (value: string): Promise<boolean> => {
    if (!value) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch {
      // fall through to textarea fallback
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }, []);

  const handleCopyText = async (msg: Message) => {
    const copyTarget =
      msg.type === 'location' && msg.locationData
        ? `${msg.locationData.label} (${msg.locationData.lat.toFixed(5)}, ${msg.locationData.lng.toFixed(5)})`
        : msg.type === 'poll' && msg.pollData
          ? msg.pollData.question
          : msg.text || msg.fileName || '';
    const ok = await copyTextToClipboard(copyTarget);
    if (ok) {
      setCopiedToastId(msg.id);
      window.setTimeout(() => setCopiedToastId(null), 1600);
    } else {
      setActionError('Could not copy message to clipboard.');
    }
    setActiveActionMsgId(null);
  };

  const handleCreatePollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanQ = pollQuestion.trim();
    const validOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!cleanQ || validOpts.length < 2 || !onSendPoll) return;
    const pollData: PollData = {
      question: cleanQ,
      allowMultiple: pollAllowMultiple,
      ...(pollExpiryHours > 0
        ? { expiresAtMs: Date.now() + pollExpiryHours * 60 * 60 * 1000 }
        : {}),
      options: validOpts.map((text, idx) => ({
        id: `opt_${idx}_${Date.now().toString(36)}`,
        text,
        votes: [],
      })),
    };
    setPollModalOpen(false);
    setPollQuestion('');
    setPollOptions(['', '']);
    setPollAllowMultiple(true);
    setPollExpiryHours(0);
    try {
      await onSendPoll(conversation.id, pollData);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send poll.');
    }
  };

  const handleShareCurrentLocation = async () => {
    if (!onSendLocation || locating) return;
    setShowAttachMenu(false);
    setLocating(true);
    setActionError(null);

    const sendCoords = async (lat: number, lng: number, label: string) => {
      try {
        await onSendLocation(conversation.id, { lat, lng, label });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Could not share location.');
      } finally {
        setLocating(false);
      }
    };

    if (!navigator.geolocation) {
      await sendCoords(23.8103, 90.4125, 'Current location (Dhaka)');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void sendCoords(
          pos.coords.latitude,
          pos.coords.longitude,
          `Live Pin (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`
        );
      },
      () => {
        setLocating(false);
        setActionError('Location permission denied in browser.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const extendedTheme = useMemo(
    () =>
      resolveExtendedChatTheme({
        prefs: universeGate.allowed ? perChatUniverse : chatCustomization,
        sharedTheme: conversation.sharedTheme || null,
        catalog: chatThemesCatalog,
        config: chatThemesConfig,
        appTextSize: appSettings.chats.fontSize,
      }),
    [
      universeGate.allowed,
      perChatUniverse,
      chatCustomization,
      conversation.sharedTheme,
      chatThemesCatalog,
      chatThemesConfig,
      appSettings.chats.fontSize,
    ]
  );

  const effectiveChatCustomization = useMemo(
    () => {
      const base = universeGate.allowed && perChatUniverse ? perChatUniverse : chatCustomization;
      if (!base) return undefined;
      return {
        ...base,
        sentBubbleColor: extendedTheme.sentBubbleColor || base.sentBubbleColor,
        receivedBubbleColor: extendedTheme.receivedBubbleColor || base.receivedBubbleColor,
      };
    },
    [universeGate.allowed, perChatUniverse, chatCustomization, extendedTheme.sentBubbleColor, extendedTheme.receivedBubbleColor]
  );

  const themeAppearance = useMemo(
    () => resolveChatThemeAppearance(effectiveChatCustomization),
    [effectiveChatCustomization]
  );

  const hasExtendedBg = Boolean(
    extendedTheme.wallpaperImageStyle ||
      extendedTheme.containerStyle.background ||
      extendedTheme.containerStyle.backgroundColor
  );

  const hasCustomBackground = Boolean(
    hasExtendedBg ||
      themeAppearance.containerStyle.background ||
      themeAppearance.containerStyle.backgroundImage ||
      themeAppearance.containerStyle.backgroundColor
  );

  const wallpaperClass = hasCustomBackground
    ? ''
    : appSettings.chats.wallpaper === 'Emerald Night'
      ? 'wa-wallpaper-emerald'
      : appSettings.chats.wallpaper === 'Slate Minimal'
        ? 'wa-wallpaper-slate'
        : appSettings.chats.wallpaper === 'Obsidian'
          ? 'wa-wallpaper-obsidian'
          : 'wa-chat-wallpaper';

  const messageTextSizeClass =
    extendedTheme.textSizeClass ||
    (appSettings.chats.fontSize === 'Small'
      ? 'text-[13px]'
      : appSettings.chats.fontSize === 'Large'
        ? 'text-[16.5px]'
        : 'text-[14.5px]');

  const renderSubtitle = () => {
    if (isOtherTyping) {
      return (
        <TypingWaveIndicator
          speakerNames={conversation.isGroup ? activeTypingNames : undefined}
          compact
        />
      );
    }
    if (conversation.isBlocked) {
      return <span className="text-rose-400">blocked contact</span>;
    }
    if (conversation.isGroup) {
      return `${conversation.membersCount ?? conversation.members?.length ?? 1} participants`;
    }
    if (conversation.isOnline && onlineGate.allowed && conversation.presenceStatus !== 'invisible') {
      if (livePresenceGate.allowed && conversation.presenceStatus === 'busy') {
        return <span className="text-amber-400 font-medium">Busy</span>;
      }
      if (livePresenceGate.allowed && conversation.presenceStatus === 'away') {
        return <span className="text-sky-400 font-medium">Away</span>;
      }
      return <span className="text-[#00A884] dark:text-[#25D366]">{t.online}</span>;
    }
    if (lastSeenGate.allowed && conversation.lastSeen) {
      return conversation.lastSeen;
    }
    return 'tap for contact info';
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  // Memoized callbacks passed down to React.memo ChatMessageBubble
  const handleRegisterMsgRef = useCallback((msgId: string, el: HTMLDivElement | null) => {
    msgRefs.current[msgId] = el;
  }, []);

  const actionMenuOpenedAtRef = useRef(0);
  const handleBubbleOpenActionMenu = useCallback((msgId: string | null) => {
    if (msgId !== null) {
      actionMenuOpenedAtRef.current = Date.now();
    }
    setActiveActionMsgId(msgId);
  }, []);

  const handleBubbleReply = useCallback(
    (msg: Message) => {
      setReplyingTo({
        id: msg.id,
        senderId: msg.senderId,
        senderName: msg.senderName || conversation.name,
        text: msg.text || msg.fileName || (msg.type === 'image' ? 'Photo' : msg.type === 'video' ? 'Video' : msg.type === 'voice' || msg.type === 'audio' ? 'Voice message' : msg.type) || 'Message',
        type: msg.type || 'text',
        mediaUrl: msg.mediaUrl,
        fileName: msg.fileName,
      });
      setEditingMessage(null);
      composerInputRef.current?.focus({ preventScroll: true });
    },
    [conversation.name]
  );

  const handleViewReactions = useCallback((msg: Message, initialEmoji?: string) => {
    setReactionDetailsMsg(msg);
    setReactionDetailsInitialEmoji(initialEmoji || null);
  }, []);

  const handleBubbleForward = useCallback((msg: Message) => {
    setForwardingMsg(msg);
  }, []);

  const handleBubbleCopy = useCallback((msg: Message) => {
    void handleCopyText(msg);
  }, []);

  const handleBubbleShowInfo = useCallback((msg: Message) => {
    setInfoMsg(msg);
  }, []);

  const handleBubbleToggleStar = useCallback(
    async (msgId: string) => {
      try {
        await onToggleStarMessage(conversation.id, msgId);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Unable to update star state.');
      }
    },
    [conversation.id, onToggleStarMessage]
  );

  const handleBubblePin = useMemo(
    () =>
      onTogglePinMessage
        ? (msg: Message) => {
            const isPinned = conversation.pinnedMessage?.id === msg.id;
            void Promise.resolve(onTogglePinMessage(conversation.id, isPinned ? null : msg)).catch(
              (err) => {
                setActionError(err instanceof Error ? err.message : 'Unable to pin message.');
              }
            );
          }
        : undefined,
    [conversation.id, conversation.pinnedMessage?.id, onTogglePinMessage]
  );

  const handleBubbleEdit = useCallback((msg: Message) => {
    setEditingMessage(msg);
    setReplyingTo(null);
    setDraft(msg.text);
    composerInputRef.current?.focus({ preventScroll: true });
  }, []);

  const handleBubbleDelete = useCallback(
    async (msgId: string, forEveryone: boolean) => {
      try {
        await onDeleteMessage(conversation.id, msgId, forEveryone);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Unable to delete message.');
      }
    },
    [conversation.id, onDeleteMessage]
  );

  const handleBubbleReact = useCallback(
    async (msgId: string, emoji: string) => {
      const cleanEmoji = String(emoji || '').trim();
      if (!cleanEmoji) return;
      const baseMsg = conversation.messages.find((m) => m.id === msgId);
      const prevMap =
        optimisticReactions[msgId] || (baseMsg?.reactions ? { ...baseMsg.reactions } : {});

      // Compute instant WhatsApp-style optimistic toggle (1 reaction per user per message)
      const nextMap: Record<string, string[]> = {};
      Object.entries(prevMap).forEach(([k, list]) => {
        if (Array.isArray(list)) {
          const unique = Array.from(new Set(list.map(String).filter(Boolean)));
          if (unique.length > 0) nextMap[k] = unique;
        }
      });
      const sameEmojiActive = (nextMap[cleanEmoji] || []).includes(currentUid);
      Object.keys(nextMap).forEach((k) => {
        const filtered = nextMap[k].filter((u) => u !== currentUid);
        if (filtered.length > 0) nextMap[k] = filtered;
        else delete nextMap[k];
      });
      if (!sameEmojiActive) {
        nextMap[cleanEmoji] = [...(nextMap[cleanEmoji] || []), currentUid];
      }

      setOptimisticReactions((prev) => ({ ...prev, [msgId]: nextMap }));
      try {
        await onReactMessage(conversation.id, msgId, cleanEmoji);
      } catch (err) {
        setOptimisticReactions((prev) => {
          const copy = { ...prev };
          delete copy[msgId];
          return copy;
        });
        setActionError(err instanceof Error ? err.message : 'Unable to react to message.');
        return;
      }
      // Clear optimistic override once Firestore snapshot takes over
      window.setTimeout(() => {
        setOptimisticReactions((prev) => {
          if (prev[msgId] !== nextMap) return prev;
          const copy = { ...prev };
          delete copy[msgId];
          return copy;
        });
      }, 1500);
    },
    [conversation.id, conversation.messages, currentUid, onReactMessage, optimisticReactions]
  );

  const handleToggleSelectMessage = useCallback((msgId: string) => {
    setActiveActionMsgId(null);
    setSelectedMessageIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId);
      else next.add(msgId);
      return next;
    });
  }, []);

  const handleEnterSelectionMode = useCallback((msgId: string) => {
    setActiveActionMsgId(null);
    setSelectedMessageIds(new Set([msgId]));
  }, []);

  const showTempToast = useCallback((msg: string) => {
    setActionSuccessToast(msg);
    window.setTimeout(() => {
      setActionSuccessToast((cur) => (cur === msg ? null : cur));
    }, 2400);
  }, []);

  const handleBatchCopy = useCallback(async () => {
    if (selectedMessages.length === 0) return;
    const copyable = selectedMessages.filter((m) => !m.deletedForAll);
    if (copyable.length === 0) {
      setActionError('Deleted messages cannot be copied.');
      return;
    }
    const formatSingle = (m: Message) =>
      m.type === 'location' && m.locationData
        ? `${m.locationData.label} (${m.locationData.lat.toFixed(5)}, ${m.locationData.lng.toFixed(5)})`
        : m.type === 'poll' && m.pollData
          ? m.pollData.question
          : m.text || m.fileName || m.type || '';
    const formatted =
      copyable.length === 1
        ? formatSingle(copyable[0])
        : copyable
            .map((m) => {
              const who = m.isMe ? senderName || 'You' : m.senderName || resolvedChatTitle;
              return `[${m.timestamp}] ${who}: ${formatSingle(m)}`;
            })
            .join('\n');
    const ok = await copyTextToClipboard(formatted);
    if (ok) {
      showTempToast(
        copyable.length === 1
          ? 'Message copied'
          : `${copyable.length} messages copied`
      );
      clearSelection();
    } else {
      setActionError('Could not copy to clipboard.');
    }
  }, [selectedMessages, senderName, resolvedChatTitle, clearSelection, showTempToast, copyTextToClipboard]);

  const handleBatchStarToggle = useCallback(async () => {
    if (selectedMessages.length === 0 || batchBusy) return;
    const targets = allSelectedStarred
      ? selectedMessages
      : selectedMessages.filter((m) => !m.starred);
    if (targets.length === 0) return;
    setBatchBusy(true);
    try {
      await Promise.all(
        targets.map((m) => Promise.resolve(onToggleStarMessage(conversation.id, m.id)))
      );
      showTempToast(
        allSelectedStarred
          ? `Unstarred ${targets.length} message${targets.length > 1 ? 's' : ''}`
          : `Starred ${targets.length} message${targets.length > 1 ? 's' : ''}`
      );
      clearSelection();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update starred messages.');
    } finally {
      setBatchBusy(false);
    }
  }, [selectedMessages, batchBusy, allSelectedStarred, onToggleStarMessage, conversation.id, clearSelection, showTempToast]);

  const handleBatchDelete = useCallback(
    async (forEveryone: boolean) => {
      if (selectedMessages.length === 0 || batchBusy) return;
      setBatchBusy(true);
      setBatchDeleteModalOpen(false);
      try {
        await Promise.all(
          selectedMessages.map((m) => onDeleteMessage(conversation.id, m.id, forEveryone))
        );
        showTempToast(
          forEveryone
            ? `Deleted ${selectedMessages.length} message${selectedMessages.length > 1 ? 's' : ''} for everyone`
            : `Deleted ${selectedMessages.length} message${selectedMessages.length > 1 ? 's' : ''} for you`
        );
        clearSelection();
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Unable to delete selected messages.');
      } finally {
        setBatchBusy(false);
      }
    },
    [selectedMessages, batchBusy, onDeleteMessage, conversation.id, clearSelection, showTempToast]
  );

  useEffect(() => {
    if (!isSelectionMode && activeActionMsgId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeActionMsgId !== null) {
          setActiveActionMsgId(null);
        } else if (isSelectionMode) {
          clearSelection();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSelectionMode, activeActionMsgId, clearSelection]);

  const handleBubbleVotePoll = useMemo(
    () =>
      onVotePoll
        ? (msgId: string, optionId: string) => {
            void onVotePoll(conversation.id, msgId, optionId);
          }
        : undefined,
    [conversation.id, onVotePoll]
  );

  const handleBubbleRetry = useMemo(
    () =>
      onRetryPendingMessage
        ? (msg: Message) => {
            void onRetryPendingMessage(conversation.id, msg);
          }
        : undefined,
    [conversation.id, onRetryPendingMessage]
  );

  const handleBubbleToggleVoice = useCallback((msg: Message) => {
    toggleVoicePlayback(msg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingMsgId]);

  const handleBubbleMarkDownloaded = useCallback(
    (msgId: string, bytes: number) => {
      setManuallyDownloadedIds((prev) => new Set(prev).add(msgId));
      recordNetworkUsage(currentUid, { receivedBytes: bytes, mediaDownloadedBytes: bytes });
    },
    [currentUid]
  );

  const handleBubbleRevealMedia = useCallback((msgId: string) => {
    setRevealedHiddenMediaIds((prev) => new Set(prev).add(msgId));
  }, []);

  const handleBubbleOpenSenderProfile = useCallback((member: GroupMemberInfo) => {
    setMemberProfileSheet(member);
  }, []);

  const handleBubbleScrollToReply = useCallback(
    (replyId: string) => {
      ensureMessageRenderedAndScroll(replyId);
    },
    [ensureMessageRenderedAndScroll]
  );

  const handleBubbleRestricted = useCallback((reason: string) => {
    setActionError(reason);
  }, []);

  const bookmarkedMsgIdSet = useMemo(() => {
    const set = new Set<string>();
    memoryBookmarks.forEach((b) => {
      if (b.chatId === conversation.id) {
        set.add(b.messageId);
      }
    });
    return set;
  }, [memoryBookmarks, conversation.id]);

  const handleBubbleRsvpEvent = useMemo(
    () =>
      onRsvpEvent
        ? (msgId: string, choice: 'going' | 'maybe' | 'declined') => {
            void onRsvpEvent(conversation.id, msgId, choice);
          }
        : undefined,
    [conversation.id, onRsvpEvent]
  );

  const handleMessagesScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = messagesContainerRef.current;
      if (!el) return;
      prevScrollHeightRef.current = el.scrollHeight;
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      const nearBottom = distFromBottom <= 140;
      isNearBottomRef.current = nearBottom;
      const shouldShowBottom = distFromBottom > 160;
      if (shouldShowBottom !== prevShowScrollBottomRef.current) {
        prevShowScrollBottomRef.current = shouldShowBottom;
        setShowScrollBottom(shouldShowBottom);
      }
      if (nearBottom) {
        setUnreadBelowCount((prev) => (prev === 0 ? 0 : 0));
      }
      if (el.scrollTop < 180) {
        const now = Date.now();
        if (now - topLoadGuardRef.current > 240) {
          topLoadGuardRef.current = now;
          if (windowStartIdx > 0) {
            setRenderWindowCount((prev) => Math.min(totalMsgs, prev + WINDOW_STEP));
          } else if (conversation.hasMoreMessages && !loadingOlder) {
            void onLoadOlderMessages(conversation.id);
          }
        }
      }
    });
  }, [conversation.id, conversation.hasMoreMessages, loadingOlder, onLoadOlderMessages, totalMsgs, windowStartIdx]);

  const normalizedSearchQuery = searchQuery.trim().toLowerCase();

  return (
    <div
      key={conversation.id}
      className="cwf-slot-target-chatopen flex flex-col h-full min-h-0 overflow-hidden bg-[#0B141A] relative animate-chat-enter"
    >
      <ChatEffectsOverlay
        effect={activeEffect.type}
        triggerKey={activeEffect.key}
        disabled={!chatEffectsEnabled}
      />
      {/* Hidden File Pickers */}
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={(e) => handleFileSelected(e, 'media')}
        className="hidden"
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        onChange={(e) => handleFileSelected(e, 'audio')}
        className="hidden"
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.csv,application/*,text/*"
        onChange={(e) => handleFileSelected(e, 'document')}
        className="hidden"
      />

      {/* Chat Header / Multi-Select Selection Toolbar */}
      {isSelectionMode ? (
        <header className="relative animate-fade-in safe-header-60 flex items-center justify-between gap-2 px-2 sm:px-4 border-b shrink-0 z-30 bg-[#008069] dark:bg-[#1F2C34] text-white border-[#006e5a] dark:border-[#2A3942] shadow-sm">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={clearSelection}
              aria-label="Cancel selection"
              className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <span className="text-base font-display font-bold tabular-nums">
              {selectedMessages.length} selected
            </span>
            <button
              type="button"
              onClick={() => {
                if (selectedMessages.length >= visibleMessages.length && visibleMessages.length > 0) {
                  setSelectedMessageIds(new Set());
                } else {
                  setSelectedMessageIds(new Set(visibleMessages.map((m) => m.id)));
                }
              }}
              className="ml-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-semibold whitespace-nowrap transition-colors"
            >
              {selectedMessages.length >= visibleMessages.length && visibleMessages.length > 0
                ? 'None'
                : 'Select All'}
            </button>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleBatchCopy()}
              aria-label="Copy selected messages"
              title="Copy"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-45 transition-colors"
            >
              <Copy className="w-4.5 h-4.5" />
            </button>
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleBatchStarToggle()}
              aria-label={allSelectedStarred ? 'Unstar selected messages' : 'Star selected messages'}
              title={allSelectedStarred ? 'Unstar' : 'Star'}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-45 transition-colors"
            >
              <Star className={`w-4.5 h-4.5 ${allSelectedStarred ? 'fill-amber-300 text-amber-300' : ''}`} />
            </button>
            {canBatchForward && (
              <button
                type="button"
                disabled={batchBusy}
                onClick={() =>
                  setBatchForwardingMsgs(selectedMessages.filter((m) => !m.deletedForAll))
                }
                aria-label="Forward selected messages"
                title="Forward"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-45 transition-colors"
              >
                <Forward className="w-4.5 h-4.5" />
              </button>
            )}
            {deleteGate.allowed && (
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => setBatchDeleteModalOpen(true)}
                aria-label="Delete selected messages"
                title="Delete"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-rose-500/30 disabled:opacity-45 transition-colors"
              >
                <Trash2 className="w-4.5 h-4.5" />
              </button>
            )}
          </div>
        </header>
      ) : (() => {
        const isOfficialPeerChat =
          !conversation.isGroup &&
          Boolean(conversation.peerUid && isOfficialAdminUid?.(conversation.peerUid));
        const headerAvatar = (
          <Avatar
            name={resolvedChatTitle}
            src={conversation.avatar}
            color={conversation.avatarColor}
            isGroup={conversation.isGroup}
            isOnline={onlineGate.allowed && !conversation.isGroup && conversation.isOnline}
            size="sm"
          />
        );
        return (
          <header
            key={conversation.id}
            style={
              !isOfficialPeerChat && Object.keys(extendedTheme.headerStyle).length > 0
                ? extendedTheme.headerStyle
                : undefined
            }
            className={`relative animate-header-enter safe-header-60 flex items-center justify-between px-2 sm:px-4 border-b shrink-0 z-20 ${
              isOfficialPeerChat
                ? 'bg-gradient-to-r from-[#0B241D] via-[#132922] to-[#111B21] border-[#25D366]/35'
                : 'bg-white dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to chats"
                className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942]"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              <button
                type="button"
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (headerHoldTimerRef.current) {
                    window.clearTimeout(headerHoldTimerRef.current);
                    headerHoldTimerRef.current = null;
                  }
                  setHeaderProfileSheetOpen(true);
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0 && e.pointerType === 'mouse') return;
                  suppressHeaderClickRef.current = false;
                  if (headerHoldTimerRef.current) window.clearTimeout(headerHoldTimerRef.current);
                  headerPointerStartRef.current = { x: e.clientX, y: e.clientY };
                  headerHoldTimerRef.current = window.setTimeout(() => {
                    suppressHeaderClickRef.current = true;
                    headerHoldTimerRef.current = null;
                    setHeaderProfileSheetOpen(true);
                  }, 430);
                }}
                onPointerMove={(e) => {
                  if (!headerPointerStartRef.current || !headerHoldTimerRef.current) return;
                  const dx = Math.abs(e.clientX - headerPointerStartRef.current.x);
                  const dy = Math.abs(e.clientY - headerPointerStartRef.current.y);
                  if (dx > 10 || dy > 10) {
                    window.clearTimeout(headerHoldTimerRef.current);
                    headerHoldTimerRef.current = null;
                    headerPointerStartRef.current = null;
                  }
                }}
                onPointerUp={() => {
                  if (headerHoldTimerRef.current) {
                    window.clearTimeout(headerHoldTimerRef.current);
                    headerHoldTimerRef.current = null;
                  }
                  headerPointerStartRef.current = null;
                }}
                onPointerCancel={() => {
                  if (headerHoldTimerRef.current) {
                    window.clearTimeout(headerHoldTimerRef.current);
                    headerHoldTimerRef.current = null;
                  }
                  headerPointerStartRef.current = null;
                }}
                onClick={() => {
                  if (suppressHeaderClickRef.current) {
                    suppressHeaderClickRef.current = false;
                    return;
                  }
                  onViewContactProfile?.(conversation);
                }}
                title="Tap for profile · Hold for quick actions"
                className="flex items-center gap-2 min-w-0 text-left rounded-xl py-1 pr-2 hover:bg-slate-100/70 dark:hover:bg-[#2A3942]/50 transition-colors select-none"
              >
                {isOfficialPeerChat ? (
                  <OfficialAdminAvatarRing size="sm">{headerAvatar}</OfficialAdminAvatarRing>
                ) : (
                  headerAvatar
                )}

                <div className="min-w-0 ml-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h2
                      className={`text-[15.5px] font-semibold truncate leading-tight ${
                        isOfficialPeerChat
                          ? 'text-[#34D399]'
                          : 'text-slate-900 dark:text-[#E9EDEF]'
                      }`}
                    >
                      {resolvedChatTitle}
                    </h2>
                    {isOfficialPeerChat ? (
                      <OfficialAdminBadges size="xs" showPill />
                    ) : (
                      !conversation.isGroup &&
                      Boolean(
                        conversation.verified ||
                          (conversation.peerUid && peerVerifiedMap?.[conversation.peerUid])
                      ) && <VerifiedBadge size="xs" />
                    )}
                    {!conversation.isGroup && peerIsVip && <VipBadge size="xs" />}
                  </div>
                  <div className="text-[12px] text-slate-500 dark:text-[#8696A0] truncate leading-tight mt-0.5 flex items-center gap-1.5">
                    {isOfficialPeerChat && !isOtherTyping ? (
                      <>
                        <OfficialAdminSubtitle title={officialAdminTitle} compact />
                        {conversation.isOnline && onlineGate.allowed && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#4ADE80]">
                            <OfficialAdminOnlineDot online />
                            <span>{t.online}</span>
                          </span>
                        )}
                      </>
                    ) : (
                      renderSubtitle()
                    )}
                  </div>
                </div>
              </button>
            </div>

        <div className="flex items-center gap-0.5 shrink-0 relative">
          <button
            type="button"
            onClick={() => {
              setSearchOpen((prev) => !prev);
              setSearchQuery('');
            }}
            aria-label="Search messages"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942] transition-colors"
          >
            <Search className="w-4.5 h-4.5" />
          </button>
          <button
            type="button"
            onClick={() => setFilterDrawerOpen((prev) => !prev)}
            aria-label="Advanced search & filter drawer"
            title="Filter messages by date, sender, or media type"
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full transition-colors ${
              filterDrawerOpen
                ? 'bg-[#00A884]/20 text-[#00A884] dark:bg-[#25D366]/25 dark:text-[#25D366]'
                : 'text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942]'
            }`}
          >
            <SlidersHorizontal className="w-4.5 h-4.5" />
          </button>
          {videoCallGate.visible && (
            <button
              type="button"
              onClick={() => {
                if (!videoCallGate.allowed) {
                  setActionError(videoCallGate.reason || 'Video calling is currently disabled.');
                  return;
                }
                onStartCall(
                  conversation.name,
                  'video',
                  conversation.avatar,
                  conversation.avatarColor
                );
              }}
              aria-label="Video call"
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942] transition-colors ${
                !videoCallGate.allowed ? 'opacity-45' : ''
              }`}
            >
              <Video className="w-5 h-5" />
            </button>
          )}
          {voiceCallGate.visible && (
            <button
              type="button"
              onClick={() => {
                if (!voiceCallGate.allowed) {
                  setActionError(voiceCallGate.reason || 'Voice calling is currently disabled.');
                  return;
                }
                onStartCall(
                  conversation.name,
                  'audio',
                  conversation.avatar,
                  conversation.avatarColor
                );
              }}
              aria-label="Audio call"
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942] transition-colors ${
                !voiceCallGate.allowed ? 'opacity-45' : ''
              }`}
            >
              <Phone className="w-5 h-5" />
            </button>
          )}

          <button
            ref={threadMenuBtnRef}
            type="button"
            data-no-ripple="true"
            data-no-sink="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setShowThreadMenu((prev) => !prev);
            }}
            aria-label="Chat options"
            aria-expanded={showThreadMenu}
            aria-haspopup="menu"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942] transition-colors"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          <PortalDropdown
            open={showThreadMenu}
            onClose={() => setShowThreadMenu(false)}
            anchorRef={threadMenuBtnRef}
            className="w-56 py-1.5 rounded-xl bg-white dark:bg-[#233138] border border-slate-200 dark:border-[#2A3942] shadow-xl"
          >
              <button
                type="button"
                onClick={() => {
                  onViewContactProfile?.(conversation);
                  setShowThreadMenu(false);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
              >
                {conversation.isGroup ? <Users className="w-4 h-4" /> : <Info className="w-4 h-4" />}
                <span>{conversation.isGroup ? 'Group info' : 'Contact info'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(true);
                  setShowThreadMenu(false);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
              >
                <Search className="w-4 h-4" />
                <span>Search messages</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterDrawerOpen(true);
                  setShowThreadMenu(false);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Filter messages</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleFavorite(conversation.id);
                  setShowThreadMenu(false);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
              >
                <Star className={`w-4 h-4 ${conversation.isFavorite ? 'text-amber-400 fill-amber-400' : ''}`} />
                <span>{conversation.isFavorite ? 'Remove favorite' : 'Add to favorites'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onTogglePin(conversation.id);
                  setShowThreadMenu(false);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
              >
                <Pin className="w-4 h-4" />
                <span>{conversation.isPinned ? 'Unpin chat' : 'Pin chat'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleArchive(conversation.id);
                  setShowThreadMenu(false);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
              >
                <Archive className="w-4 h-4" />
                <span>{conversation.isArchived ? 'Unarchive chat' : 'Archive chat'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleMute(conversation.id);
                  setShowThreadMenu(false);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
              >
                {conversation.isMuted ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                <span>{conversation.isMuted ? 'Unmute notifications' : 'Mute notifications'}</span>
              </button>
              {virtualPetGate.visible && virtualPetGate.allowed && petSystemConfig.enabled && (userPetOverride?.enabled !== false) && (
                <button
                  type="button"
                  onClick={() => {
                    setShowThreadMenu(false);
                    setPetHiddenLocally(currentUid, conversation.id, false);
                    setPetRefreshTick((n) => n + 1);
                    setPetModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-[#00A884] dark:text-[#25D366] font-semibold hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <PawPrint className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {chatPet ? `Chat Pet (${chatPet.name})` : 'Chat Pet Companion'}
                    </span>
                  </span>
                  {chatPet && (
                    <span className="text-[11px] font-bold tabular-nums shrink-0">
                      {getPetEmoji(chatPet.species)} Lv.{Math.max(chatPet.level, verifiedPetLevel)}
                    </span>
                  )}
                </button>
              )}
              {!conversation.isGroup && conversation.peerUid && onOpenFriendshipHub && (
                <button
                  type="button"
                  onClick={() => {
                    setShowThreadMenu(false);
                    onOpenFriendshipHub('overview');
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-rose-500 dark:text-rose-400 font-semibold hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <Heart className="w-4 h-4" />
                  <span>Friendship Spaces</span>
                </button>
              )}
              {onOpenExpansionHub && (!expansionConfig || expansionConfig.masterEnabled) && (
                <button
                  type="button"
                  onClick={() => {
                    setShowThreadMenu(false);
                    onOpenExpansionHub('hub');
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-[#00A884] dark:text-[#25D366] font-semibold hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Expansion Studio (25)</span>
                </button>
              )}
              {isExpansionFeatureActive(expansionConfig, 'hologramMessages') && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !hologramEnabled;
                    setHologramEnabled(next);
                    setLocalHologramEnabled(next);
                    setShowThreadMenu(false);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <span className="flex items-center gap-3">
                    <Sparkles className="w-4 h-4 text-cyan-400" />
                    <span>Hologram Bubbles</span>
                  </span>
                  <span className={`text-[10.5px] font-bold ${hologramEnabled ? 'text-[#25D366]' : 'text-slate-400'}`}>
                    {hologramEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}
              {aiCompanionGate.allowed && (
                <button
                  type="button"
                  onClick={() => {
                    setShowThreadMenu(false);
                    setAiCompanionState({
                      open: true,
                      mode: draft.trim() ? 'rewrite' : 'reply_suggestions',
                    });
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-[#00A884] dark:text-[#25D366] font-medium hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>AI Companion</span>
                </button>
              )}
              {memoryLaneGate.allowed && (
                <button
                  type="button"
                  onClick={() => {
                    setShowThreadMenu(false);
                    setMemoryLaneModalOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <Calendar className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  <span>Memory Lane</span>
                </button>
              )}
              {scheduledGate.allowed && (
                <button
                  type="button"
                  onClick={() => {
                    setShowThreadMenu(false);
                    setScheduledModalOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <Clock className="w-4 h-4" />
                  <span>Scheduled messages</span>
                </button>
              )}
              {universeGate.allowed && onSavePerChatUniverse && chatThemesConfig.systemEnabled && chatThemesConfig.allowIndividualChatThemes && (
                <button
                  type="button"
                  onClick={() => {
                    setShowThreadMenu(false);
                    setUniverseModalOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <Palette className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  <span>Chat theme &amp; wallpaper</span>
                </button>
              )}
              {translatorGate.allowed && onUpdatePreferredLanguage && (
                <div className="px-4 py-2 flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-[#E9EDEF]">
                  <span className="flex items-center gap-2 shrink-0">
                    <Languages className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]" />
                    <span>Translate</span>
                  </span>
                  <select
                    value={preferredLanguage}
                    onChange={(e) => void onUpdatePreferredLanguage(e.target.value)}
                    aria-label="Translation language"
                    className="h-7 px-2 rounded-lg bg-slate-100 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] text-[11px] text-slate-800 dark:text-[#E9EDEF]"
                  >
                    {TRANSLATION_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {vaultGate.allowed && onToggleVaultLock && (
                <button
                  type="button"
                  onClick={() => {
                    setShowThreadMenu(false);
                    void onToggleVaultLock(conversation.id);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  {isVaultLocked ? (
                    <Unlock className="w-4 h-4 text-[#25D366]" />
                  ) : (
                    <Lock className="w-4 h-4 text-[#25D366]" />
                  )}
                  <span>{isVaultLocked ? 'Unlock from Vault' : 'Lock in Private Vault'}</span>
                </button>
              )}
              {onUpdateDisappearingTimer && (
                <button
                  type="button"
                  onClick={() => {
                    setTimerModalOpen(true);
                    setShowThreadMenu(false);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <span className="flex items-center gap-3">
                    <Timer className="w-4 h-4" />
                    <span>Disappearing messages</span>
                  </span>
                  <span className="text-[11px] font-semibold text-[#00A884] dark:text-[#25D366]">
                    {conversation.disappearingTimer || 'Off'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setConfirmClearOpen(true);
                  setShowThreadMenu(false);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear chat history</span>
              </button>
              {onDeleteChat && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteChatOpen(true);
                    setShowThreadMenu(false);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-rose-500 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete chat</span>
                </button>
              )}
              {onReportTarget && (
                <button
                  type="button"
                  onClick={() => {
                    onReportTarget({
                      targetType: conversation.isGroup ? 'Group' : 'User',
                      targetId: conversation.isGroup ? conversation.id : conversation.peerUid || conversation.id,
                      targetName: conversation.name,
                    });
                    setShowThreadMenu(false);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-amber-500 hover:bg-amber-500/10"
                >
                  <Flag className="w-4 h-4" />
                  <span>{conversation.isGroup ? 'Report group' : 'Report user'}</span>
                </button>
              )}
              {!conversation.isGroup && onToggleBlock && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void onToggleBlock(conversation);
                    setShowThreadMenu(false);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-rose-500 hover:bg-rose-500/10"
                >
                  <Ban className="w-4 h-4" />
                  <span>{conversation.isBlocked ? 'Unblock user' : 'Block user'}</span>
                </button>
              )}
          </PortalDropdown>
        </div>
      </header>
        );
      })()}

      {/* In-Thread Search Bar */}
      {searchOpen && (
        <div className="px-3 py-2 bg-white dark:bg-[#111B21] border-b border-slate-200 dark:border-[#2A3942] flex items-center gap-2 z-10">
          <Search className="w-4 h-4 text-slate-400 dark:text-[#8696A0] ml-1 shrink-0" />
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchCursor(0);
            }}
            placeholder="Search in conversation..."
            className="flex-1 h-9 px-2 bg-transparent text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none"
          />
          {searchQuery && (
            <span className="text-xs text-slate-500 dark:text-[#8696A0] tabular-nums shrink-0">
              {searchMatches.length === 0
                ? '0 matches'
                : `${(searchCursor % searchMatches.length) + 1} / ${searchMatches.length}`}
            </span>
          )}
          {searchMatches.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setSearchCursor((c) => c + 1)}
                aria-label="Previous match"
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-[#202C33] text-slate-600 dark:text-[#8696A0]"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setSearchCursor((c) => (c - 1 + searchMatches.length) % searchMatches.length)
                }
                aria-label="Next match"
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-[#202C33] text-slate-600 dark:text-[#8696A0]"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setFilterDrawerOpen(true);
              setSearchOpen(false);
            }}
            aria-label="Open advanced filters"
            title="Filter by date, sender, or media type"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold text-[#00A884] dark:text-[#25D366] hover:bg-slate-100 dark:hover:bg-[#202C33] shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Filters</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
            aria-label="Close search"
            className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-[#202C33] text-slate-500 dark:text-[#8696A0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Official Admin AI Auto-Reply Control Bar (Admin Viewer Only) */}
      {!conversation.isGroup &&
        isViewerOfficialAdmin &&
        conversation.peerUid !== currentUid &&
        officialAdminAiConfig && (
          <div className="px-3.5 py-1.5 bg-[#182229] border-b border-[#2A3942] flex items-center justify-between gap-2.5 z-10">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
              <p className="text-[11px] font-medium text-[#AEBAC1] truncate">
                {officialAdminChatAiState?.aiPaused
                  ? 'Admin AI auto-reply paused'
                  : 'Admin AI auto-reply active'}
              </p>
            </div>
            <button
              type="button"
              disabled={togglingAdminAi}
              onClick={async () => {
                setTogglingAdminAi(true);
                try {
                  const nextPaused = !Boolean(officialAdminChatAiState?.aiPaused);
                  await setOfficialAdminChatAiPaused({
                    chatId: conversation.id,
                    aiPaused: nextPaused,
                    humanTakeover: nextPaused,
                  });
                } finally {
                  setTogglingAdminAi(false);
                }
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 border transition-colors ${
                officialAdminChatAiState?.aiPaused
                  ? 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/35 hover:bg-[#25D366]/25'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
              }`}
            >
              {togglingAdminAi
                ? 'Updating...'
                : officialAdminChatAiState?.aiPaused
                  ? 'Resume AI'
                  : 'Pause AI'}
            </button>
          </div>
        )}

      {/* Sticky Pinned Message Banner */}
      {conversation.pinnedMessage && (
        <div className="px-4 py-2 bg-white dark:bg-[#182229] border-b border-slate-200 dark:border-[#2A3942] flex items-center justify-between gap-3 z-10 animate-fade-in">
          <button
            type="button"
            onClick={() => {
              const target = conversation.pinnedMessage;
              if (target) {
                ensureMessageRenderedAndScroll(target.id);
              }
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
          >
            <Pin className="w-4 h-4 text-[#00A884] dark:text-[#25D366] shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#00A884] dark:text-[#25D366] truncate">
                Pinned ·{' '}
                {resolveDisplayNameWithNickname(
                  conversation.pinnedMessage.senderId,
                  conversation.pinnedMessage.senderName,
                  nicknamesMap
                ).displayName}
              </p>
              <p className="text-xs text-slate-600 dark:text-[#8696A0] truncate">
                {conversation.pinnedMessage.text || conversation.pinnedMessage.type}
              </p>
            </div>
          </button>
          {onTogglePinMessage && (
            <button
              type="button"
              onClick={() => void onTogglePinMessage(conversation.id, null)}
              aria-label="Unpin message"
              className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Clear Chat Confirmation Bar */}
      {confirmClearOpen && (
        <div className="px-4 py-2.5 bg-rose-500/10 border-b border-rose-500/30 flex items-center justify-between gap-3">
          <p className="text-xs text-rose-400 font-medium">
            Clear all messages in this chat from your view?
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmClearOpen(false)}
              className="px-3 py-1 rounded-lg text-xs text-slate-500 dark:text-[#8696A0]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => {
                setConfirmClearOpen(false);
                await onClearChat(conversation.id);
              }}
              className="px-3 py-1 rounded-lg bg-rose-500 text-white text-xs font-semibold"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Delete Chat Confirmation Bar */}
      {confirmDeleteChatOpen && onDeleteChat && (
        <div className="px-4 py-2.5 bg-rose-500/15 border-b border-rose-500/30 flex items-center justify-between gap-3">
          <p className="text-xs text-rose-400 font-medium">
            Delete this chat from your list? Messages remain for other participants.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmDeleteChatOpen(false)}
              className="px-3 py-1 rounded-lg text-xs text-slate-500 dark:text-[#8696A0]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => {
                setConfirmDeleteChatOpen(false);
                await onDeleteChat(conversation.id);
              }}
              className="px-3 py-1 rounded-lg bg-rose-500 text-white text-xs font-semibold"
            >
              Delete chat
            </button>
          </div>
        </div>
      )}

      {/* Chat Conversation Viewport Stage (strictly bounds the interactive floating Pet & fixed theme wallpaper/FX) */}
      <div
        ref={chatStageRef}
        className={`relative flex-1 min-h-0 flex flex-col overflow-hidden ${!hasCustomBackground ? wallpaperClass : ''}`}
        style={
          hasExtendedBg
            ? extendedTheme.containerStyle
            : hasCustomBackground
              ? themeAppearance.containerStyle
              : undefined
        }
      >
        {extendedTheme.wallpaperImageStyle && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0"
              style={extendedTheme.wallpaperImageStyle}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0"
              style={{
                backgroundColor: `rgba(8, 12, 16, ${extendedTheme.wallpaperOverlayOpacity})`,
              }}
            />
          </>
        )}
        <ChatThemeEffectsLayer
          effect={extendedTheme.animationEffect}
          accentColor={extendedTheme.accentColor}
          maxParticles={chatThemesConfig.maxParticleCount}
        />

        {/* Shared Theme Approval Banner (appears only for incoming pending proposals) */}
        {chatThemesConfig.sharedThemesEnabled &&
          conversation.sharedTheme?.status === 'pending' &&
          conversation.sharedTheme.proposedByUid !== currentUid && (
            <div className="relative z-20 mx-3 mt-2 px-3 py-2 rounded-2xl bg-[#111B21]/92 backdrop-blur-md border border-[#25D366]/40 shadow-lg flex items-center justify-between gap-2 text-xs text-[#E9EDEF]">
              <div className="min-w-0">
                <p className="font-bold truncate">
                  {conversation.sharedTheme.proposedByName} suggested a shared theme
                </p>
                <p className="text-[11px] text-[#8696A0] truncate">
                  {conversation.sharedTheme.theme.themeName || 'Custom Theme'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    void respondSharedChatTheme({
                      chatId: conversation.id,
                      isGroup: conversation.isGroup,
                      existing: conversation.sharedTheme!,
                      responderUid: currentUid,
                      responderName: senderName || 'User',
                      accept: false,
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold"
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void respondSharedChatTheme({
                      chatId: conversation.id,
                      isGroup: conversation.isGroup,
                      existing: conversation.sharedTheme!,
                      responderUid: currentUid,
                      responderName: senderName || 'User',
                      accept: true,
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#25D366] hover:bg-[#1fc75d] text-[#0B141A] text-[11px] font-bold"
                >
                  Apply
                </button>
              </div>
            </div>
          )}

      {/* Messages Area */}
      <div
        ref={messagesContainerRef}
        onScroll={handleMessagesScroll}
        style={{ fontFamily: extendedTheme.fontFamilyCss }}
        className="relative z-10 flex-1 min-h-0 overflow-y-auto scroll-gpu-list overscroll-y-contain px-2.5 sm:px-6 py-3 custom-scrollbar"
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          if (activeActionMsgId && Date.now() - actionMenuOpenedAtRef.current > 650) {
            setActiveActionMsgId(null);
          }
        }}
      >
        <div className="flex flex-col items-center gap-2 mb-3">
          <span className="px-3 py-1 rounded-lg bg-white/90 dark:bg-[#182229] text-[11.5px] text-slate-600 dark:text-[#8696A0] shadow-xs text-center">
            Messages sync in real time via NEXUS CHAT PRO
          </span>
          {conversation.disappearingTimer && conversation.disappearingTimer !== 'Off' && (
            <span className="px-3 py-1 rounded-lg bg-[#005C4B]/20 dark:bg-[#182229] border border-[#25D366]/25 text-[11px] text-[#00A884] dark:text-[#25D366] flex items-center gap-1.5">
              <Timer className="w-3.5 h-3.5" />
              <span>Disappearing messages is on ({conversation.disappearingTimer})</span>
            </span>
          )}
          {!onThisDayDismissed &&
            !conversation.isGroup &&
            memoryNotifGate.allowed &&
            appSettings.privacy.memoryRemindersEnabled !== false &&
            onThisDayMemories.length > 0 && (
              <div className="w-full max-w-md rounded-2xl bg-gradient-to-r from-rose-500/15 via-amber-500/10 to-emerald-500/15 border border-rose-400/30 px-3.5 py-2.5 flex items-start justify-between gap-2.5 shadow-sm">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-rose-500 dark:text-rose-300">
                    On This Day · {onThisDayMemories[0].yearsAgo}y ago
                  </p>
                  <p className="text-xs text-slate-800 dark:text-[#E9EDEF] font-medium mt-0.5 line-clamp-2">
                    {onThisDayMemories[0].title}: {onThisDayMemories[0].preview}
                  </p>
                  {onOpenFriendshipHub && (
                    <button
                      type="button"
                      onClick={() => onOpenFriendshipHub('ourJourney')}
                      className="mt-1 text-[11px] font-semibold text-[#00A884] dark:text-[#25D366] hover:underline"
                    >
                      Open Our Journey &amp; Memories
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setOnThisDayDismissed(true)}
                  aria-label="Dismiss On This Day memory"
                  className="p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          {(windowStartIdx > 0 || conversation.hasMoreMessages) && (
            <button
              type="button"
              disabled={windowStartIdx === 0 && loadingOlder}
              onClick={() => {
                if (windowStartIdx > 0) {
                  setRenderWindowCount((prev) => Math.min(totalMsgs, prev + WINDOW_STEP));
                } else {
                  void onLoadOlderMessages(conversation.id);
                }
              }}
              className="px-3.5 py-1.5 rounded-full bg-white/90 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs font-medium text-[#00A884] dark:text-[#25D366] hover:bg-slate-50 dark:hover:bg-[#2A3942] disabled:opacity-50"
            >
              {windowStartIdx > 0
                ? `Show earlier messages (${windowStartIdx} more buffered)`
                : loadingOlder
                  ? 'Loading older messages...'
                  : 'Load older messages'}
            </button>
          )}
        </div>

        {conversation.messages.length === 0 && (
          <div className="py-10 text-center">
            <span className="inline-block px-4 py-2 rounded-2xl bg-white/90 dark:bg-[#182229] text-xs text-slate-600 dark:text-[#8696A0] shadow-xs">
              Say hello to start messaging in real time!
            </span>
          </div>
        )}

        {visibleMessages.map((msg, idx) => {
          const prevMsg = idx > 0 ? visibleMessages[idx - 1] : null;
          const nextMsg = idx < visibleMessages.length - 1 ? visibleMessages[idx + 1] : null;
          const curDayInfo = getMessageDayKeyAndLabel(msg);
          const prevDayInfo = prevMsg ? getMessageDayKeyAndLabel(prevMsg) : null;
          const showDateSeparator = Boolean(curDayInfo && (!prevDayInfo || prevDayInfo.key !== curDayInfo.key));

          const samePrevSender = Boolean(
            prevMsg &&
              !showDateSeparator &&
              !prevMsg.deletedForAll &&
              !msg.deletedForAll &&
              prevMsg.isMe === msg.isMe &&
              prevMsg.senderId === msg.senderId
          );
          const curNextDayInfo = nextMsg ? getMessageDayKeyAndLabel(nextMsg) : null;
          const sameNextSender = Boolean(
            nextMsg &&
              (!curDayInfo || !curNextDayInfo || curDayInfo.key === curNextDayInfo.key) &&
              !nextMsg.deletedForAll &&
              !msg.deletedForAll &&
              nextMsg.isMe === msg.isMe &&
              nextMsg.senderId === msg.senderId
          );

          const isMatched =
            normalizedSearchQuery.length > 0 &&
            (msg.text.toLowerCase().includes(normalizedSearchQuery) ||
              (Boolean(msg.fileName) && msg.fileName!.toLowerCase().includes(normalizedSearchQuery)));

          const animClass = msgAnimationClassMap[msg.id];
          const animType: 'send' | 'receive' | 'none' =
            animClass === 'animate-msg-send'
              ? 'send'
              : animClass === 'spring-msg-in'
                ? 'receive'
                : 'none';

          const isMentionHighlighted =
            !msg.isMe && !msg.deletedForAll && checkMessageMentionsMeOrAll(msg.text);

          return (
            <React.Fragment key={msg.id}>
              {showDateSeparator && curDayInfo && (
                <div className="flex justify-center my-2.5 select-none">
                  <span className="px-3 py-1 rounded-lg bg-white/90 dark:bg-[#182229]/95 border border-slate-200/70 dark:border-[#2A3942]/70 text-[11px] font-medium text-slate-600 dark:text-[#8696A0] shadow-xs">
                    {curDayInfo.label}
                  </span>
                </div>
              )}
              {unreadAnchorState.chatId === conversation.id &&
                unreadAnchorState.msgId === msg.id &&
                unreadAnchorState.count > 0 && (
                  <div className="flex items-center gap-2 my-2.5 px-2 select-none" role="status">
                    <div className="flex-1 h-px bg-[#25D366]/35" />
                    <span className="px-3 py-1 rounded-lg bg-[#25D366]/14 border border-[#25D366]/35 text-[11px] font-semibold text-[#008069] dark:text-[#25D366] tabular-nums">
                      {unreadAnchorState.count} unread {unreadAnchorState.count === 1 ? 'message' : 'messages'}
                    </span>
                    <div className="flex-1 h-px bg-[#25D366]/35" />
                  </div>
                )}
              <ChatMessageBubble
                msg={
                  optimisticReactions[msg.id]
                    ? { ...msg, reactions: optimisticReactions[msg.id] }
                    : msg
                }
                conversationId={conversation.id}
                conversationName={conversation.name}
                isGroup={conversation.isGroup}
                members={conversation.members}
                pinnedMessageId={conversation.pinnedMessage?.id || null}
                currentUid={currentUid}
                appSettings={appSettings}
                effectiveReadReceipts={effectiveReadReceipts}
                isFirstInRun={!samePrevSender}
                isLastInRun={!sameNextSender}
                isMatched={isMatched || highlightedMsgId === msg.id}
                isMentionHighlighted={isMentionHighlighted}
                isActionOpen={activeActionMsgId === msg.id}
                isCopiedToast={copiedToastId === msg.id}
                isPlayingAudio={playingMsgId === msg.id}
                isManuallyDownloaded={manuallyDownloadedIds.has(msg.id)}
                isHiddenMediaRevealed={revealedHiddenMediaIds.has(msg.id)}
                animType={animType}
                messageTextSizeClass={messageTextSizeClass}
                reactionAllowed={reactionGate.allowed}
                forwardAllowed={forwardGate.allowed}
                editAllowed={editGate.allowed}
                deleteAllowed={deleteGate.allowed}
                renderTextWithMentions={renderMessageTextWithMentions}
                onRegisterRef={handleRegisterMsgRef}
                onOpenActionMenu={handleBubbleOpenActionMenu}
                onReply={handleBubbleReply}
                onForward={handleBubbleForward}
                onCopy={handleBubbleCopy}
                onShowInfo={handleBubbleShowInfo}
                onToggleStar={handleBubbleToggleStar}
                onTogglePin={handleBubblePin}
                onEdit={handleBubbleEdit}
                onDelete={handleBubbleDelete}
                onReact={handleBubbleReact}
                onVotePoll={handleBubbleVotePoll}
                onRetryPending={handleBubbleRetry}
                onOpenTikTokTab={onOpenTikTokTab}
                onOpenMarketplaceProduct={onOpenMarketplaceProduct}
                onToggleVoicePlayback={handleBubbleToggleVoice}
                onMarkManuallyDownloaded={handleBubbleMarkDownloaded}
                onRevealHiddenMedia={handleBubbleRevealMedia}
                onOpenLightbox={setLightboxImageUrl}
                onOpenLocationModal={setViewedMapLocation}
                onOpenSenderProfile={handleBubbleOpenSenderProfile}
                onScrollToReply={handleBubbleScrollToReply}
                onRestrictedAction={handleBubbleRestricted}
                chatCustomization={effectiveChatCustomization}
                translatorAllowed={translatorGate.allowed}
                preferredLanguage={preferredLanguage}
                voiceToTextAllowed={voiceToTextGate.allowed}
                memoryLaneAllowed={memoryLaneGate.allowed}
                isBookmarked={bookmarkedMsgIdSet.has(msg.id)}
                onToggleBookmark={onToggleMemoryBookmark}
                onRsvpEvent={handleBubbleRsvpEvent}
                isOfficialSender={Boolean(
                  isOfficialAdminUid?.(
                    msg.senderId || (!msg.isMe && !conversation.isGroup ? conversation.peerUid : msg.isMe ? currentUid : undefined)
                  )
                )}
                officialAdminTitle={officialAdminTitle}
                nicknamesMap={nicknamesMap}
                hologramEnabled={hologramEnabled && isExpansionFeatureActive(expansionConfig, 'hologramMessages')}
                isSelectionMode={isSelectionMode}
                isSelected={selectedMessageIds.has(msg.id)}
                onToggleSelect={handleToggleSelectMessage}
                onEnterSelectionMode={handleEnterSelectionMode}
                onOpenMoreReactionPicker={setReactionPickerMsg}
                onViewReactions={handleViewReactions}
                doubleTapReactionEmoji={appSettings.chats.doubleTapReactionEmoji || '❤️'}
                onReportMessage={
                  onReportTarget
                    ? (reportedMsg) =>
                        onReportTarget({
                          targetType: 'Message',
                          targetId: reportedMsg.id,
                          targetName: (
                            reportedMsg.text ||
                            reportedMsg.fileName ||
                            `${conversation.name} message`
                          ).slice(0, 80),
                        })
                    : undefined
                }
                peerVerified={Boolean(
                  !conversation.isGroup &&
                    (conversation.verified ||
                      (conversation.peerUid && peerVerifiedMap?.[conversation.peerUid]))
                )}
                peerVerifiedMap={peerVerifiedMap}
              />
            </React.Fragment>
          );
        })}

        {/* In-Thread Fluid Animated Typing Indicator Bubble */}
        {isOtherTyping && (
          <div
            role="status"
            aria-live="polite"
            aria-label={typingParticipantText || 'Participant is typing'}
            className="flex items-end gap-2 pt-1 animate-typing-bubble-in"
          >
            <Avatar
              name={typingLeadMember?.fullName || activeTypingNames[0] || conversation.name}
              src={
                conversation.isGroup
                  ? typingLeadMember?.avatarUrl
                  : conversation.avatar
              }
              color={
                conversation.isGroup
                  ? typingLeadMember?.avatarColor || '#00A884'
                  : conversation.avatarColor
              }
              size="xs"
            />
            <div className="relative overflow-hidden bg-white dark:bg-[#202C33] border border-slate-200/75 dark:border-[#2A3942]/85 rounded-2xl rounded-tl-[4px] whatsapp-tail-in px-3.5 py-2.5 shadow-sm inline-flex flex-col gap-1 max-w-[260px]">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-transparent via-[#25D366]/10 to-transparent animate-typing-sheen"
              />
              {conversation.isGroup && activeTypingNames.length > 0 && (
                <span className="relative z-10 text-[11px] font-semibold leading-tight text-[#00A884] dark:text-[#25D366] truncate max-w-[210px]">
                  {typingParticipantText}
                </span>
              )}
              <div className="relative z-10 inline-flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 h-3.5" aria-hidden="true">
                  <span
                    className="w-2 h-2 rounded-full bg-[#00A884] dark:bg-[#25D366] animate-typing-dot-fluid"
                    style={{ animationDelay: '0ms' }}
                  />
                  <span
                    className="w-2 h-2 rounded-full bg-[#38BDF8] dark:bg-[#53BDEB] animate-typing-dot-fluid"
                    style={{ animationDelay: '150ms' }}
                  />
                  <span
                    className="w-2 h-2 rounded-full bg-[#00A884] dark:bg-[#25D366] animate-typing-dot-fluid"
                    style={{ animationDelay: '300ms' }}
                  />
                </span>
                {!conversation.isGroup && (
                  <span className="text-[11px] font-medium text-slate-500 dark:text-[#8696A0] whitespace-nowrap">
                    typing
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Interactive TikTok-Style Floating Animated Pet (strictly inside this chat viewport) */}
      {virtualPetGate.visible && virtualPetGate.allowed && petSystemConfig.enabled && (userPetOverride?.enabled !== false) && (
        <ChatFloatingPet
          key={`${conversation.id}_${petRefreshTick}`}
          containerRef={chatStageRef}
          uid={currentUid}
          userEmail={auth.currentUser?.email || undefined}
          userName={senderName}
          chatId={conversation.id}
          isGroup={Boolean(conversation.isGroup)}
          pet={chatPet}
          target={chatPetTarget}
          config={petSystemConfig}
          userOverride={userPetOverride}
          canInteract={!messagingRestricted && messagingGate.allowed && virtualPetGate.allowed}
          onOpenPetRoom={() => setPetModalOpen(true)}
          onNotice={(msg) => showTempToast(msg)}
        />
      )}
      </div>

      {/* Floating Scroll to Bottom / New Messages Button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => scrollMessagesToBottom(true)}
          aria-label={unreadBelowCount > 0 ? `${unreadBelowCount} new messages` : 'Scroll to latest messages'}
          className={`animate-fade-in absolute right-4 bottom-20 ${
            unreadBelowCount > 0
              ? 'h-9 px-3 rounded-full bg-[#25D366] text-[#0B141A] font-bold text-xs gap-1.5'
              : 'w-10 h-10 rounded-full bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-slate-600 dark:text-[#E9EDEF]'
          } shadow-lg flex items-center justify-center hover:opacity-95 z-20 transition-all`}
        >
          <ChevronDown className="w-4 h-4 shrink-0" />
          {unreadBelowCount > 0 && (
            <span className="tabular-nums whitespace-nowrap">
              {unreadBelowCount > 99 ? '99+' : unreadBelowCount} New {unreadBelowCount === 1 ? 'Message' : 'Messages'}
            </span>
          )}
        </button>
      )}

      {/* Upload Progress Banner */}
      {uploadPct !== null && (
        <div className="px-4 py-2 bg-[#182229] border-t border-[#2A3942] flex items-center gap-3 text-xs text-[#E9EDEF]">
          <Loader2 className="w-4 h-4 text-[#25D366] animate-spin shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="flex justify-between mb-1">
              <span className="truncate">Uploading {uploadLabel}...</span>
              <span className="tabular-nums text-[#25D366]">{uploadPct}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-[#2A3942] overflow-hidden">
              <div
                className="h-full bg-[#25D366] transition-all"
                style={{ width: `${uploadPct}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Action Error & Success Toast Bars */}
      {actionError && (
        <div className="px-4 py-2 bg-rose-500/15 border-t border-rose-500/30 flex items-center justify-between gap-2 text-xs text-rose-400">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {actionSuccessToast && (
        <div className="px-4 py-2 bg-[#25D366]/15 border-t border-[#25D366]/35 flex items-center justify-between gap-2 text-xs font-medium text-[#008069] dark:text-[#25D366]">
          <span>{actionSuccessToast}</span>
          <button
            type="button"
            onClick={() => setActionSuccessToast(null)}
            className="opacity-75 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Group @Mention Autocomplete Suggestions */}
      {conversation.isGroup &&
        !editingMessage &&
        !messagingRestricted &&
        messagingGate.allowed &&
        mentionTrigger &&
        mentionCandidates.length > 0 && (
          <div className="mx-2 sm:mx-3 mb-1 rounded-2xl bg-white dark:bg-[#233138] border border-slate-200 dark:border-[#2A3942] shadow-2xl overflow-hidden max-h-56 overflow-y-auto z-30 animate-sheet-up">
            <div className="px-3.5 py-1.5 border-b border-slate-100 dark:border-[#2A3942] flex items-center justify-between text-[11px] text-slate-500 dark:text-[#8696A0]">
              <span className="font-semibold flex items-center gap-1">
                <AtSign className="w-3 h-3 text-[#25D366]" />
                <span>Mention in {conversation.name}</span>
              </span>
              <span>Tap or Enter to select</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#2A3942]/60">
              {mentionCandidates.map((cand, idx) => {
                const isSelected = idx === mentionSelectedIndex;
                return (
                  <button
                    key={cand.key}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => insertMentionCandidate(cand)}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-[#25D366]/15 dark:bg-[#25D366]/15'
                        : 'hover:bg-slate-50 dark:hover:bg-[#182229]'
                    }`}
                  >
                    {cand.kind === 'everyone' ? (
                      <>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-[#25D366]/20 text-[#00A884] dark:text-[#25D366] flex items-center justify-center shrink-0">
                            <Users className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-[#00A884] dark:text-[#25D366]">
                                {cand.handle}
                              </span>
                              <span className="px-1.5 py-0.25 rounded bg-[#25D366]/15 text-[10px] font-semibold text-[#00A884] dark:text-[#25D366]">
                                All {cand.memberCount}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                              {cand.subtitle}
                            </p>
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            name={cand.member.fullName}
                            src={cand.member.avatarUrl}
                            color={cand.member.avatarColor}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                                {cand.member.uid === currentUid
                                  ? `${cand.member.fullName} (You)`
                                  : cand.member.fullName}
                              </span>
                              {Boolean(cand.member.verified || peerVerifiedMap?.[cand.member.uid]) && (
                                <VerifiedBadge size="xs" />
                              )}
                              {cand.member.isAdmin && (
                                <span className="px-1.5 py-0.25 rounded bg-[#25D366]/15 text-[9.5px] font-semibold text-[#00A884] dark:text-[#25D366]">
                                  Admin
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#00A884] dark:text-[#25D366] truncate">
                              {cand.handle}
                            </p>
                          </div>
                        </div>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {/* WhatsApp Reply or Edit Preview Strip */}
      {(replyingTo || editingMessage) && (
        <div className="px-4 py-2.5 bg-white dark:bg-[#1F2C34] border-t border-slate-200 dark:border-[#2A3942] flex items-center justify-between gap-3 shadow-inner animate-sheet-up select-none">
          <div className="min-w-0 flex-1 pl-3 border-l-4 border-[#25D366] flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#00A884] dark:text-[#25D366]">
                {editingMessage
                  ? 'Editing message'
                  : `Replying to ${
                      replyingTo?.senderId === currentUid
                        ? 'yourself'
                        : resolveDisplayNameWithNickname(
                            replyingTo?.senderId,
                            replyingTo?.senderName || conversation.name,
                            nicknamesMap
                          ).displayName
                    }`}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5 text-xs text-slate-500 dark:text-[#8696A0] truncate">
                {replyingTo && !editingMessage && (
                  <>
                    {replyingTo.type === 'image' && (
                      <span className="inline-flex items-center gap-1 text-[#53BDEB] shrink-0 font-medium">
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Photo</span>
                      </span>
                    )}
                    {replyingTo.type === 'video' && (
                      <span className="inline-flex items-center gap-1 text-[#53BDEB] shrink-0 font-medium">
                        <Video className="w-3.5 h-3.5" />
                        <span>Video</span>
                      </span>
                    )}
                    {(replyingTo.type === 'voice' || replyingTo.type === 'audio') && (
                      <span className="inline-flex items-center gap-1 text-[#25D366] shrink-0 font-medium">
                        <Mic className="w-3.5 h-3.5" />
                        <span>Voice message</span>
                      </span>
                    )}
                    {replyingTo.type === 'document' && (
                      <span className="inline-flex items-center gap-1 text-amber-400 shrink-0 font-medium">
                        <FileText className="w-3.5 h-3.5" />
                        <span>Document</span>
                      </span>
                    )}
                    {replyingTo.type === 'location' && (
                      <span className="inline-flex items-center gap-1 text-rose-400 shrink-0 font-medium">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Location</span>
                      </span>
                    )}
                    {replyingTo.type === 'poll' && (
                      <span className="inline-flex items-center gap-1 text-purple-400 shrink-0 font-medium">
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Poll</span>
                      </span>
                    )}
                  </>
                )}
                <span className="truncate">
                  {editingMessage ? editingMessage.text : replyingTo?.text || replyingTo?.fileName || ''}
                </span>
              </div>
            </div>
            {replyingTo?.mediaUrl && (replyingTo.type === 'image' || replyingTo.type === 'video') && (
              <img
                src={replyingTo.mediaUrl}
                alt="Reply media"
                className="w-10 h-10 rounded-lg object-cover border border-[#2A3942] shrink-0"
              />
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setReplyingTo(null);
              if (editingMessage) {
                setEditingMessage(null);
                setDraft('');
              }
            }}
            aria-label="Cancel reply or edit"
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Attachment Tray */}
      {showAttachMenu && (
        <div className="animate-sheet-up px-4 py-3 bg-white dark:bg-[#202C33] border-t border-slate-200 dark:border-[#2A3942] flex items-center justify-around sm:justify-start sm:gap-6">
          {(imageGate.visible || videoGate.visible) && (
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              className="flex flex-col items-center gap-1.5 text-xs text-slate-700 dark:text-[#E9EDEF]"
            >
              <span className="w-11 h-11 rounded-full bg-indigo-500/15 text-indigo-400 flex items-center justify-center">
                <ImageIcon className="w-5 h-5" />
              </span>
              <span>Gallery</span>
            </button>
          )}
          {voiceGate.visible && (
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="flex flex-col items-center gap-1.5 text-xs text-slate-700 dark:text-[#E9EDEF]"
            >
              <span className="w-11 h-11 rounded-full bg-orange-500/15 text-orange-400 flex items-center justify-center">
                <Music className="w-5 h-5" />
              </span>
              <span>Audio</span>
            </button>
          )}
          {fileGate.visible && (
            <button
              type="button"
              onClick={() => docInputRef.current?.click()}
              className="flex flex-col items-center gap-1.5 text-xs text-slate-700 dark:text-[#E9EDEF]"
            >
              <span className="w-11 h-11 rounded-full bg-violet-500/15 text-violet-400 flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </span>
              <span>Document</span>
            </button>
          )}
          {onSendPoll && (
            <button
              type="button"
              onClick={() => {
                setShowAttachMenu(false);
                setPollModalOpen(true);
              }}
              className="flex flex-col items-center gap-1.5 text-xs text-slate-700 dark:text-[#E9EDEF]"
            >
              <span className="w-11 h-11 rounded-full bg-amber-500/15 text-amber-400 flex items-center justify-center">
                <BarChart3 className="w-5 h-5" />
              </span>
              <span>Poll</span>
            </button>
          )}
          {conversation.isGroup && onSendEvent && smartPollsGate.allowed && (
            <button
              type="button"
              onClick={() => {
                setShowAttachMenu(false);
                setEventModalOpen(true);
              }}
              className="flex flex-col items-center gap-1.5 text-xs text-slate-700 dark:text-[#E9EDEF]"
            >
              <span className="w-11 h-11 rounded-full bg-teal-500/15 text-teal-400 flex items-center justify-center">
                <Calendar className="w-5 h-5" />
              </span>
              <span>Event</span>
            </button>
          )}
          {onOpenExpansionHub && isExpansionFeatureActive(expansionConfig, 'customStickerMaker') && (
            <button
              type="button"
              onClick={() => {
                setShowAttachMenu(false);
                onOpenExpansionHub('customStickerMaker');
              }}
              className="flex flex-col items-center gap-1.5 text-xs text-slate-700 dark:text-[#E9EDEF]"
            >
              <span className="w-11 h-11 rounded-full bg-cyan-500/15 text-cyan-400 flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </span>
              <span>Sticker</span>
            </button>
          )}
          {virtualPetGate.visible && virtualPetGate.allowed && petSystemConfig.enabled && (userPetOverride?.enabled !== false) && (
            <button
              type="button"
              onClick={() => {
                setShowAttachMenu(false);
                setPetHiddenLocally(currentUid, conversation.id, false);
                setPetRefreshTick((n) => n + 1);
                setPetModalOpen(true);
              }}
              className="flex flex-col items-center gap-1.5 text-xs text-slate-700 dark:text-[#E9EDEF]"
            >
              <span className="w-11 h-11 rounded-full bg-emerald-500/15 text-[#25D366] flex items-center justify-center">
                {chatPet ? (
                  <span className="text-lg leading-none">{getPetEmoji(chatPet.species)}</span>
                ) : (
                  <PawPrint className="w-5 h-5" />
                )}
              </span>
              <span>Chat Pet</span>
            </button>
          )}
          {onSendLocation && (
            <>
              <button
                type="button"
                onClick={handleShareCurrentLocation}
                disabled={locating}
                className="flex flex-col items-center gap-1.5 text-xs text-slate-700 dark:text-[#E9EDEF] disabled:opacity-50"
              >
                <span className="w-11 h-11 rounded-full bg-emerald-500/15 text-[#25D366] flex items-center justify-center">
                  {locating ? <Loader2 className="w-5 h-5 animate-spin" /> : <MapPin className="w-5 h-5" />}
                </span>
                <span>My GPS</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAttachMenu(false);
                  setLocationPickerOpen(true);
                }}
                className="flex flex-col items-center gap-1.5 text-xs text-slate-700 dark:text-[#E9EDEF]"
              >
                <span className="w-11 h-11 rounded-full bg-teal-500/15 text-teal-400 flex items-center justify-center">
                  <Compass className="w-5 h-5" />
                </span>
                <span>Places Map</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Rich Categorized Emoji & Sticker Picker */}
      {showEmojiBar && (
        <EmojiPickerSheet
          initialTab={emojiPickerTab}
          onSelectEmoji={(emoji) => handleDraftChange(`${draft}${emoji}`)}
          onSendStickerText={async (stickerText) => {
            setShowEmojiBar(false);
            const pendingReply = replyingTo;
            setReplyingTo(null);
            scrollMessagesToBottom(true);
            try {
              await onSendMessage(conversation.id, stickerText, {
                type: 'text',
                replyTo: pendingReply,
              });
            } catch (err) {
              if (pendingReply) {
                setReplyingTo((prev) => prev || pendingReply);
              }
              setActionError(err instanceof Error ? err.message : 'Sticker could not be delivered.');
            }
          }}
          onOpenStickerMaker={
            onOpenExpansionHub && isExpansionFeatureActive(expansionConfig, 'customStickerMaker')
              ? () => {
                  setShowEmojiBar(false);
                  onOpenExpansionHub('customStickerMaker');
                }
              : undefined
          }
          onBackspace={() => {
            if (!draft) return;
            const chars = Array.from(draft);
            chars.pop();
            handleDraftChange(chars.join(''));
          }}
          onClose={() => setShowEmojiBar(false)}
        />
      )}

      {effectPickerOpen && chatEffectsEnabled && (
        <div className="px-4 py-2 bg-white dark:bg-[#1F2C33] border-t border-slate-200 dark:border-[#2A3942] flex items-center gap-2 overflow-x-auto no-scrollbar">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8696A0] shrink-0">
            Play effect:
          </span>
          {(
            [
              { type: 'confetti', label: '🎉 Confetti' },
              { type: 'hearts', label: '❤️ Hearts' },
              { type: 'fireworks', label: '🎆 Fireworks' },
              { type: 'sparkles', label: '✨ Sparkles' },
              { type: 'petals', label: '🌸 Petals' },
              { type: 'snow', label: '❄️ Winter Snow' },
            ] as Array<{ type: ChatEffectType; label: string }>
          ).map((fx) => (
            <button
              key={fx.type}
              type="button"
              onClick={() => {
                setActiveEffect((prev) => ({ type: fx.type, key: prev.key + 1 }));
                setEffectPickerOpen(false);
              }}
              className="px-3 py-1 rounded-full bg-slate-100 dark:bg-[#2A3942] hover:bg-[#25D366]/20 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] shrink-0"
            >
              {fx.label}
            </button>
          ))}
        </div>
      )}

      {/* Quick Replies Bar (Context of Last Received Message) */}
      {showQuickReplyBar && lastReceivedMsg && (
        <div className="px-3 py-1.5 bg-slate-50/95 dark:bg-[#182229]/95 border-t border-slate-200/80 dark:border-[#2A3942] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <Sparkles className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366] shrink-0" />
          {!companionPrivacy.allowChatReadOnInvoke &&
          quickRepliesForMsgId !== lastReceivedMsg.id ? (
            <>
              <span className="text-[11px] text-slate-600 dark:text-[#8696A0] shrink-0">
                Quick replies
              </span>
              <button
                type="button"
                onClick={() => void loadQuickRepliesForMessage(lastReceivedMsg, false)}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-[#00A884]/15 hover:bg-[#00A884]/25 text-[#008069] dark:text-[#25D366] text-[11px] font-semibold transition-colors"
              >
                Suggest for this message
              </button>
              {onUpdateCompanionPrivacy && (
                <button
                  type="button"
                  onClick={async () => {
                    await onUpdateCompanionPrivacy({
                      ...companionPrivacy,
                      allowChatReadOnInvoke: true,
                      allowReplySuggestions: true,
                      updatedAtMs: Date.now(),
                    });
                    void loadQuickRepliesForMessage(lastReceivedMsg, false);
                  }}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#E9EDEF] text-[11px] font-medium hover:border-[#25D366] transition-colors"
                >
                  Always auto-suggest
                </button>
              )}
            </>
          ) : quickRepliesLoading ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                Suggesting replies...
              </span>
              {[0, 1, 2].map((idx) => (
                <span
                  key={idx}
                  className="h-6 w-20 rounded-lg bg-slate-200/80 dark:bg-[#202C33] animate-pulse shrink-0"
                />
              ))}
            </div>
          ) : quickRepliesError ? (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] text-rose-500 truncate max-w-[200px]">
                {quickRepliesError}
              </span>
              <button
                type="button"
                onClick={() => void loadQuickRepliesForMessage(lastReceivedMsg, true)}
                className="shrink-0 px-2 py-0.5 rounded-lg bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-[11px] font-medium text-slate-700 dark:text-[#E9EDEF]"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              {quickReplies.map((replyText) => (
                <button
                  key={replyText}
                  type="button"
                  onClick={() => {
                    handleDraftChange(replyText);
                    window.requestAnimationFrame(() => {
                      const el = composerInputRef.current;
                      if (el) {
                        el.focus({ preventScroll: true });
                        el.style.height = 'auto';
                        el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
                      }
                    });
                  }}
                  className="shrink-0 max-w-[220px] truncate px-2.5 py-1 rounded-lg bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] hover:border-[#00A884] dark:hover:border-[#25D366] text-xs font-medium text-slate-800 dark:text-[#E9EDEF] transition-colors"
                  title={replyText}
                >
                  {replyText}
                </button>
              ))}
              <button
                type="button"
                onClick={() => void loadQuickRepliesForMessage(lastReceivedMsg, true)}
                title="Refresh quick replies"
                aria-label="Refresh quick replies"
                className="shrink-0 p-1 rounded-lg text-slate-400 hover:text-[#00A884] dark:hover:text-[#25D366]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() =>
              setDismissedQuickReplyIds((prev) => ({
                ...prev,
                [lastReceivedMsg.id]: true,
              }))
            }
            aria-label="Dismiss quick replies"
            className="ml-auto shrink-0 p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Composer Bar / Blocked Banner / Feature Restricted Banner / Hold-to-Record Voice Recorder */}
      {messagingRestricted ? (
        <div className="px-4 py-3.5 safe-bottom-bar bg-slate-100 dark:bg-[#202C33] border-t border-slate-200 dark:border-[#2A3942] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-rose-400">Unable to send message</p>
            <p className="text-[11px] text-slate-600 dark:text-[#8696A0] truncate">
              {conversation.isBlocked
                ? `You blocked ${resolvedChatTitle}. Unblock to continue chatting.`
                : 'Messaging is unavailable with this user.'}
            </p>
          </div>
          {conversation.isBlocked && onToggleBlock && (
            <button
              type="button"
              onClick={() => void onToggleBlock(conversation)}
              className="px-4 py-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold shrink-0"
            >
              Unblock
            </button>
          )}
        </div>
      ) : !messagingGate.allowed ? (
        <div className="px-4 py-3.5 safe-bottom-bar bg-slate-100 dark:bg-[#202C33] border-t border-slate-200 dark:border-[#2A3942] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-amber-400">
              {conversation.isGroup ? 'Group messaging restricted' : 'Private messaging restricted'}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-[#8696A0] truncate">
              {messagingGate.reason || 'This feature is temporarily unavailable.'}
            </p>
          </div>
        </div>
      ) : isRecording ? (
        <div className="px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] bg-slate-100 dark:bg-[#202C33] flex items-center justify-between gap-2.5 shrink-0 animate-fade-in">
          <button
            type="button"
            onClick={() => stopVoiceRecording(false)}
            aria-label="Discard voice recording"
            className="w-10 h-10 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0"
          >
            <Trash2 className="w-5 h-5" />
          </button>

          <div
            style={
              !recordingLocked && holdDragX < 0
                ? { transform: `translateX(${holdDragX}px)` }
                : undefined
            }
            className="flex-1 flex items-center gap-2.5 px-3 py-2 rounded-full bg-white dark:bg-[#2A3942] min-w-0 transition-transform"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
            <span className="text-xs sm:text-sm font-mono tabular-nums text-slate-900 dark:text-[#E9EDEF] shrink-0">
              {formatTimer(recordingSeconds)}
            </span>

            {/* Live Waveform Animation */}
            <div className="flex-1 flex items-center justify-center gap-0.5 h-6 overflow-hidden">
              {waveLevels.map((lvl, idx) => (
                <span
                  key={idx}
                  className="w-1 rounded-full bg-[#25D366] animate-wave-bar transition-all duration-75"
                  style={{
                    height: `${Math.max(4, Math.round((lvl / 100) * 22))}px`,
                    animationDelay: `${idx * 45}ms`,
                  }}
                />
              ))}
            </div>

            <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-[#8696A0] shrink-0">
              {recordingLocked ? 'Recording...' : holdDragX < -35 ? 'Release to cancel' : 'Slide left to cancel'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => stopVoiceRecording(true)}
            aria-label="Send voice recording"
            className="w-12 h-12 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] flex items-center justify-center shadow-md shrink-0"
          >
            <Square className="w-4 h-4 fill-current mr-0.5 hidden" />
            <Send className="w-5 h-5 ml-0.5" />
          </button>
        </div>
      ) : (
        <div className="px-2 sm:px-3 py-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] bg-slate-100/95 dark:bg-[#111B21]/95 flex items-end gap-1.5 sm:gap-2 shrink-0">
          <div className="nx-wa-composer-pill flex-1 min-w-0 flex items-end px-1.5 py-[3px] min-h-[46px]">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                if (showEmojiBar) {
                  setShowEmojiBar(false);
                  composerInputRef.current?.focus({ preventScroll: true });
                } else {
                  setEmojiPickerTab('emoji');
                  setShowEmojiBar(true);
                  setShowAttachMenu(false);
                  setEffectPickerOpen(false);
                }
              }}
              aria-label={showEmojiBar ? 'Show keyboard' : 'Emoji picker'}
              className={`w-9 h-[40px] flex items-center justify-center rounded-full shrink-0 transition-colors ${
                showEmojiBar && emojiPickerTab === 'emoji'
                  ? 'text-[#00A884] dark:text-[#25D366]'
                  : 'text-slate-500 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF]'
              }`}
            >
              {showEmojiBar ? <Keyboard className="w-5 h-5" /> : <Smile className="w-5 h-5" />}
            </button>

            <textarea
              ref={composerInputRef}
              rows={1}
              value={draft}
              enterKeyHint={appSettings.chats.enterIsSend ? 'send' : 'enter'}
              onFocus={() => {
                window.setTimeout(() => {
                  if (window.scrollY !== 0) window.scrollTo(0, 0);
                  if (isNearBottomRef.current && messagesContainerRef.current) {
                    messagesContainerRef.current.scrollTop =
                      messagesContainerRef.current.scrollHeight;
                  }
                }, 120);
              }}
              onChange={(e) => {
                handleDraftChange(e.target.value, e.currentTarget.selectionStart);
                e.currentTarget.style.height = 'auto';
                e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 116)}px`;
              }}
              onClick={(e) => {
                syncMentionTrigger(e.currentTarget.value, e.currentTarget.selectionStart);
              }}
              onKeyUp={(e) => {
                if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key)) return;
                syncMentionTrigger(e.currentTarget.value, e.currentTarget.selectionStart);
              }}
              onKeyDown={(e) => {
                if (mentionTrigger && mentionCandidates.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setMentionSelectedIndex((prev) => (prev + 1) % mentionCandidates.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setMentionSelectedIndex(
                      (prev) => (prev - 1 + mentionCandidates.length) % mentionCandidates.length
                    );
                    return;
                  }
                  if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                    e.preventDefault();
                    const picked = mentionCandidates[mentionSelectedIndex] || mentionCandidates[0];
                    if (picked) insertMentionCandidate(picked);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setMentionTrigger(null);
                    return;
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey && appSettings.chats.enterIsSend) {
                  e.preventDefault();
                  void handleSend();
                } else if (e.key === 'Escape' && editingMessage) {
                  setEditingMessage(null);
                  setDraft('');
                }
              }}
              placeholder={editingMessage ? 'Edit your message' : t.typeMessage}
              aria-label="Message input"
              className="nx-chat-pill-input flex-1 min-w-0 bg-transparent px-1.5 py-[9px] max-h-[116px] text-[16px] sm:text-[15px] text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0] resize-none overflow-y-auto leading-[1.35]"
            />

            {!editingMessage && (
              <div className="h-[40px] flex items-center gap-0.5 shrink-0">
                {aiCompanionGate.allowed && (
                  <button
                    type="button"
                    onClick={() =>
                      setAiCompanionState({
                        open: true,
                        mode: draft.trim() ? 'rewrite' : 'reply_suggestions',
                      })
                    }
                    title="Nexus AI Companion"
                    aria-label="Open Nexus AI Companion"
                    className="w-8 h-8 flex items-center justify-center rounded-full text-[#00A884] dark:text-[#25D366] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                  >
                    <Sparkles className="w-[18px] h-[18px]" />
                  </button>
                )}

                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    if (showEmojiBar && emojiPickerTab === 'stickers') {
                      setShowEmojiBar(false);
                    } else {
                      setEmojiPickerTab('stickers');
                      setShowEmojiBar(true);
                      setShowAttachMenu(false);
                      setEffectPickerOpen(false);
                    }
                  }}
                  title="Stickers & Quick Reactions"
                  aria-label="Open stickers picker"
                  className={`w-8 h-8 flex items-center justify-center rounded-full transition-colors ${
                    showEmojiBar && emojiPickerTab === 'stickers'
                      ? 'text-[#00A884] dark:text-[#25D366] bg-[#00A884]/10'
                      : 'text-slate-500 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <Sticker className="w-[18px] h-[18px]" />
                </button>

                {draft.trim() && translatorGate.allowed && (
                  <button
                    type="button"
                    disabled={translatingDraft}
                    onClick={async () => {
                      const raw = draft.trim();
                      if (!raw || translatingDraft) return;
                      setTranslatingDraft(true);
                      try {
                        const targetLang =
                          TRANSLATION_LANGUAGES.find((l) => l.code === preferredLanguage)?.label ||
                          preferredLanguage ||
                          'English';
                        const res = await translateMessageText({ text: raw, targetLang });
                        handleDraftChange(res.translatedText);
                      } catch (err) {
                        setActionError(err instanceof Error ? err.message : 'Unable to translate draft.');
                      } finally {
                        setTranslatingDraft(false);
                      }
                    }}
                    title={`Translate draft to ${preferredLanguage.toUpperCase()}`}
                    aria-label="Translate draft"
                    className="w-8 h-8 flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0] hover:text-[#00A884] dark:hover:text-[#25D366] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50 transition-colors"
                  >
                    {translatingDraft ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Languages className="w-[18px] h-[18px]" />
                    )}
                  </button>
                )}

                {draft.trim() && scheduledGate.allowed && (
                  <button
                    type="button"
                    onClick={() => setScheduledModalOpen(true)}
                    title="Schedule this message"
                    aria-label="Schedule message"
                    className="w-8 h-8 flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0] hover:text-[#00A884] dark:hover:text-[#25D366] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                  >
                    <Clock className="w-[18px] h-[18px]" />
                  </button>
                )}

                {!draft.trim() && chatEffectsEnabled && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      setEffectPickerOpen((prev) => !prev);
                      setShowAttachMenu(false);
                      setShowEmojiBar(false);
                    }}
                    title="Chat visual effects"
                    aria-label="Play chat visual effects"
                    className="w-8 h-8 hidden sm:flex items-center justify-center rounded-full text-amber-500 dark:text-amber-300 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                  >
                    <span className="text-sm leading-none">🎊</span>
                  </button>
                )}

                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    setShowAttachMenu((prev) => !prev);
                    setShowEmojiBar(false);
                    setEffectPickerOpen(false);
                  }}
                  title="Attach file"
                  aria-label="Attach file"
                  className="w-8 h-8 flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <Paperclip className="w-[19px] h-[19px] -rotate-45" />
                </button>

                {!draft.trim() && onOpenCamera && (imageGate.visible || videoGate.visible) && (
                  <button
                    type="button"
                    disabled={!imageGate.allowed && !videoGate.allowed}
                    onClick={onOpenCamera}
                    title={
                      !imageGate.allowed && !videoGate.allowed
                        ? imageGate.reason || 'Camera sharing restricted by administrator'
                        : 'Open camera'
                    }
                    aria-label="Open camera"
                    className="w-8 h-8 flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40 transition-colors"
                  >
                    <Camera className="w-[19px] h-[19px]" />
                  </button>
                )}
              </div>
            )}
          </div>

          {draft.trim() ? (
            <button
              key="composer-send-btn"
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => void handleSend()}
              aria-label={editingMessage ? 'Save edited message' : 'Send message'}
              className="nx-mic-send-pop w-[46px] h-[46px] rounded-full bg-[#00A884] hover:bg-[#009676] text-white dark:text-[#0B141A] flex items-center justify-center active:scale-95 transition-colors shrink-0 shadow-md"
            >
              {editingMessage ? <Check className="w-5 h-5" /> : <Send className="w-5 h-5 ml-0.5" />}
            </button>
          ) : voiceGate.visible ? (
            <button
              key="composer-mic-btn"
              type="button"
              disabled={!voiceGate.allowed}
              onPointerDown={(e) => {
                if (!voiceGate.allowed) {
                  setActionError(voiceGate.reason || 'Voice messages are temporarily restricted.');
                  return;
                }
                handleMicPointerDown(e);
              }}
              onPointerMove={handleMicPointerMove}
              onPointerUp={handleMicPointerUp}
              onPointerCancel={() => {
                if (holdActiveRef.current) stopVoiceRecording(false);
              }}
              title={
                voiceGate.allowed
                  ? 'Hold to record voice message'
                  : voiceGate.reason || 'Voice messages restricted'
              }
              aria-label="Hold to record voice message"
              className="nx-mic-send-pop w-[46px] h-[46px] rounded-full bg-[#00A884] hover:bg-[#009676] text-white dark:text-[#0B141A] flex items-center justify-center active:scale-105 transition-colors shrink-0 shadow-md touch-none select-none disabled:opacity-40"
            >
              <Mic className="w-5 h-5" />
            </button>
          ) : (
            <button
              key="composer-send-disabled-btn"
              type="button"
              onClick={() => void handleSend()}
              disabled={!draft.trim()}
              aria-label="Send message"
              className="nx-mic-send-pop w-[46px] h-[46px] rounded-full bg-[#00A884] text-white dark:text-[#0B141A] flex items-center justify-center shrink-0 shadow-md disabled:opacity-40"
            >
              <Send className="w-5 h-5 ml-0.5" />
            </button>
          )}
        </div>
      )}

      {/* Pre-Send Media Preview & Caption Modal */}
      {pendingMediaPreview && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xs flex flex-col justify-between p-4 safe-top safe-bottom-bar animate-fade-in">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleCancelMediaPreview}
              aria-label="Cancel media send"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="min-w-0 text-center">
              <p className="text-xs font-semibold text-white truncate max-w-[220px]">
                {pendingMediaPreview.file.name}
              </p>
              <p className="text-[11px] text-[#8696A0] tabular-nums">
                {formatFileSize(pendingMediaPreview.file.size)}
              </p>
            </div>
            <div className="w-10" />
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center py-4">
            {pendingMediaPreview.type === 'video' ? (
              <video
                src={pendingMediaPreview.url}
                controls
                playsInline
                className="max-h-full max-w-full rounded-2xl bg-black animate-media-reveal"
              />
            ) : (
              <img
                src={pendingMediaPreview.url}
                alt="Media preview"
                className="max-h-full max-w-full rounded-2xl object-contain animate-media-reveal"
              />
            )}
          </div>

          <form
            onSubmit={handleConfirmMediaPreviewSend}
            className="max-w-xl w-full mx-auto flex items-center gap-2.5"
          >
            <input
              type="text"
              value={pendingMediaPreview.caption}
              onChange={(e) =>
                setPendingMediaPreview((prev) =>
                  prev ? { ...prev, caption: e.target.value } : prev
                )
              }
              placeholder="Add a caption..."
              className="flex-1 min-w-0 h-12 px-4 rounded-full bg-[#202C33] border border-[#2A3942] text-sm text-white placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
            />
            <button
              type="submit"
              aria-label="Send media"
              className="w-12 h-12 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] flex items-center justify-center shadow-lg active:scale-95 transition-transform shrink-0"
            >
              <Send className="w-5 h-5 ml-0.5" />
            </button>
          </form>
        </div>
      )}

      {/* Extended Emoji Reaction Picker Sheet */}
      {reactionPickerMsg && (
        <div
          onClick={() => setReactionPickerMsg(null)}
          className="fixed inset-0 z-[1750] bg-black/55 backdrop-blur-[1px] flex flex-col justify-end sm:justify-center sm:p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg mx-auto rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl border border-slate-200 dark:border-[#2A3942] bg-white dark:bg-[#1F2C34] animate-sheet-up"
          >
            <div className="px-4 py-2.5 bg-white dark:bg-[#1F2C34] border-b border-slate-200 dark:border-[#2A3942] flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-[#E9EDEF]">
              <span>React with emoji</span>
              <button
                type="button"
                onClick={() => setReactionPickerMsg(null)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <EmojiPickerSheet
              onSelectEmoji={(emoji) => {
                const targetMsg = reactionPickerMsg;
                setReactionPickerMsg(null);
                if (targetMsg) {
                  void handleBubbleReact(targetMsg.id, emoji);
                }
              }}
              onClose={() => setReactionPickerMsg(null)}
            />
          </div>
        </div>
      )}

      {/* Batch Delete Confirmation Sheet */}
      {batchDeleteModalOpen && (
        <div
          onClick={() => setBatchDeleteModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#182229] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 shadow-2xl"
          >
            <div>
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                Delete {selectedMessages.length} selected message{selectedMessages.length > 1 ? 's' : ''}?
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1">
                Choose whether to remove selected messages for yourself only or for everyone in this chat.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {canBatchDeleteEveryone && (
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void handleBatchDelete(true)}
                  className="w-full py-2.5 px-4 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-sm font-semibold disabled:opacity-50"
                >
                  Delete for everyone
                </button>
              )}
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => void handleBatchDelete(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 text-sm font-semibold disabled:opacity-50"
              >
                Delete for me
              </button>
              <button
                type="button"
                onClick={() => setBatchDeleteModalOpen(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF] text-sm font-medium"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Forward Message Modal (Single or Multi-Select Batch) */}
      {(forwardingMsg || (batchForwardingMsgs && batchForwardingMsgs.length > 0)) && (() => {
        const itemsToForward =
          batchForwardingMsgs && batchForwardingMsgs.length > 0
            ? batchForwardingMsgs
            : forwardingMsg
              ? [forwardingMsg]
              : [];
        return (
        <div
          onClick={() => {
            setForwardingMsg(null);
            setBatchForwardingMsgs(null);
          }}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden max-h-[80dvh] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] flex flex-col"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#202C33]">
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                Forward {itemsToForward.length > 1 ? `${itemsToForward.length} messages` : 'message'} to...
              </h3>
              <button
                type="button"
                onClick={() => {
                  setForwardingMsg(null);
                  setBatchForwardingMsgs(null);
                }}
                aria-label="Close forward modal"
                className="p-1.5 rounded-full text-slate-500 dark:text-[#8696A0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#202C33]">
              {allConversations
                .filter((c) => !c.isBlocked)
                .map((targetConv) => {
                  const targetDisplay =
                    !targetConv.isGroup && targetConv.peerUid
                      ? resolveDisplayNameWithNickname(
                          targetConv.peerUid,
                          targetConv.name,
                          nicknamesMap
                        ).displayName
                      : targetConv.name;
                  return (
                    <button
                      key={targetConv.id}
                      type="button"
                      disabled={batchBusy}
                      onClick={async () => {
                        setForwardingMsg(null);
                        setBatchForwardingMsgs(null);
                        setBatchBusy(true);
                        try {
                          for (const item of itemsToForward) {
                            await onForwardMessage(targetConv.id, item, { skipNavigate: true });
                          }
                          if (itemsToForward.length > 1) {
                            clearSelection();
                          }
                          showTempToast(
                            `Forwarded ${itemsToForward.length} message${itemsToForward.length > 1 ? 's' : ''} to ${targetDisplay}`
                          );
                        } catch (err) {
                          setActionError(
                            err instanceof Error ? err.message : 'Unable to forward message.'
                          );
                        } finally {
                          setBatchBusy(false);
                        }
                      }}
                      className="w-full flex items-center gap-3 px-5 py-3 hover:bg-slate-50 dark:hover:bg-[#202C33]/60 text-left disabled:opacity-50"
                    >
                      <Avatar
                        name={targetDisplay}
                        src={targetConv.avatar}
                        color={targetConv.avatarColor}
                        isGroup={targetConv.isGroup}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF] truncate">
                          {targetDisplay}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                          {targetConv.isGroup ? 'Group' : targetConv.peerUsername || 'Direct chat'}
                        </p>
                      </div>
                      <Send className="w-4 h-4 text-[#25D366] shrink-0" />
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
        );
      })()}

      {/* Image Lightbox */}
      {lightboxImageUrl && (
        <div
          onClick={() => setLightboxImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImageUrl(null)}
            aria-label="Close image preview"
            className="absolute safe-top-offset right-4 w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImageUrl}
            alt="Full preview"
            className="max-w-full max-h-[88dvh] rounded-2xl object-contain"
          />
        </div>
      )}

      {/* Message Info Modal */}
      {infoMsg && (
        <div
          onClick={() => setInfoMsg(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[85dvh] overflow-y-auto pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] shadow-2xl"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#202C33]">
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                Message info
              </h3>
              <button
                type="button"
                onClick={() => setInfoMsg(null)}
                aria-label="Close message info"
                className="p-1.5 rounded-full text-slate-500 dark:text-[#8696A0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="p-3 rounded-2xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF]">
                <p className="line-clamp-3">{infoMsg.text || infoMsg.fileName || infoMsg.type}</p>
                <p className="text-[11px] text-slate-500 dark:text-[#8696A0] mt-1 tabular-nums">
                  {infoMsg.timestamp}
                </p>
              </div>
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-600 dark:text-[#8696A0]">
                    <CheckCheck className="w-4 h-4 text-[#53BDEB]" />
                    <span>Read</span>
                  </span>
                  <span className="text-xs font-medium text-slate-900 dark:text-[#E9EDEF]">
                    {infoMsg.status === 'read' && effectiveReadReceipts ? 'Yes' : 'Pending'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-600 dark:text-[#8696A0]">
                    <CheckCheck className="w-4 h-4 text-[#8696A0]" />
                    <span>Delivered</span>
                  </span>
                  <span className="text-xs font-medium text-slate-900 dark:text-[#E9EDEF]">
                    {infoMsg.status === 'delivered' || infoMsg.status === 'read' ? 'Yes' : 'Sent'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-[#8696A0]">Edited</span>
                  <span className="text-xs font-medium text-slate-900 dark:text-[#E9EDEF]">
                    {infoMsg.edited ? 'Yes' : 'No'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-[#8696A0]">Starred</span>
                  <span className="text-xs font-medium text-slate-900 dark:text-[#E9EDEF]">
                    {infoMsg.starred ? 'Yes' : 'No'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Poll Creator Modal */}
      {pollModalOpen && (
        <div
          onClick={() => setPollModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreatePollSubmit}
            className="w-full max-w-md bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 max-h-[85dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                Create poll
              </h3>
              <button
                type="button"
                onClick={() => setPollModalOpen(false)}
                aria-label="Close poll creator"
                className="p-1.5 rounded-full text-slate-500 dark:text-[#8696A0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-[#8696A0] mb-1.5">
                Question
              </label>
              <input
                type="text"
                required
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
                placeholder="Ask a question..."
                className="w-full h-11 px-4 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-[#8696A0]">
                Options
              </label>
              {pollOptions.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) =>
                      setPollOptions((prev) =>
                        prev.map((item, i) => (i === idx ? e.target.value : item))
                      )
                    }
                    placeholder={`Option ${idx + 1}`}
                    className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Remove option"
                      className="p-2 text-slate-400 hover:text-rose-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              {pollOptions.length < 6 && (
                <button
                  type="button"
                  onClick={() => setPollOptions((prev) => [...prev, ''])}
                  className="text-xs font-semibold text-[#00A884] dark:text-[#25D366] flex items-center gap-1 pt-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add option</span>
                </button>
              )}
            </div>

            <label className="flex items-center justify-between pt-1 cursor-pointer">
              <span className="text-sm text-slate-800 dark:text-[#E9EDEF]">
                Allow multiple answers
              </span>
              <input
                type="checkbox"
                checked={pollAllowMultiple}
                onChange={(e) => setPollAllowMultiple(e.target.checked)}
                className="w-4 h-4 accent-[#25D366]"
              />
            </label>

            {smartPollsGate.allowed && (
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-xs font-medium text-slate-600 dark:text-[#8696A0]">
                  Poll expiration
                </span>
                <select
                  value={pollExpiryHours}
                  onChange={(e) => setPollExpiryHours(Number(e.target.value) || 0)}
                  aria-label="Poll expiration"
                  className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-800 dark:text-[#E9EDEF]"
                >
                  <option value={0}>No expiry</option>
                  <option value={1}>1 hour</option>
                  <option value={24}>24 hours</option>
                  <option value={72}>3 days</option>
                  <option value={168}>7 days</option>
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPollModalOpen(false)}
                className="px-4 py-2 rounded-full text-sm text-slate-500 dark:text-[#8696A0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  !pollQuestion.trim() ||
                  pollOptions.filter((o) => o.trim().length > 0).length < 2
                }
                className="px-5 py-2 rounded-full bg-[#25D366] text-[#0B141A] text-sm font-semibold disabled:opacity-50"
              >
                Send Poll
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Disappearing Messages Timer Modal */}
      {timerModalOpen && onUpdateDisappearingTimer && (
        <div
          onClick={() => setTimerModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[85dvh] overflow-y-auto bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Timer className="w-5 h-5 text-[#25D366]" />
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                  Disappearing messages
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTimerModalOpen(false)}
                aria-label="Close disappearing timer"
                className="p-1.5 rounded-full text-slate-500 dark:text-[#8696A0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-[#8696A0] leading-relaxed">
              For extra privacy, new messages in this chat can show an active disappearing timer.
            </p>
            <div className="space-y-2">
              {(['24 hours', '7 days', '90 days', 'Off'] as DisappearingTimerOption[]).map(
                (opt) => {
                  const selected = (conversation.disappearingTimer || 'Off') === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={async () => {
                        setTimerModalOpen(false);
                        await onUpdateDisappearingTimer(conversation.id, opt);
                      }}
                      className={`w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-medium border transition-colors ${
                        selected
                          ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                          : 'bg-slate-50 dark:bg-[#202C33] border-transparent text-slate-800 dark:text-[#E9EDEF]'
                      }`}
                    >
                      <span>{opt}</span>
                      {selected && <Check className="w-4 h-4" />}
                    </button>
                  );
                }
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hold-Click Header User Profile Action Sheet */}
      {headerProfileSheetOpen && (
        <div
          onClick={() => setHeaderProfileSheetOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[85dvh] flex flex-col bg-white dark:bg-[#182229] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden shadow-2xl pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#2A3942] shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  name={resolvedChatTitle}
                  src={conversation.avatar}
                  color={conversation.avatarColor}
                  isGroup={conversation.isGroup}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                      {resolvedChatTitle}
                    </p>
                    {!conversation.isGroup &&
                      Boolean(
                        conversation.verified ||
                          (conversation.peerUid && peerVerifiedMap?.[conversation.peerUid])
                      ) && <VerifiedBadge size="xs" />}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                    {conversation.isGroup
                      ? 'Group quick actions'
                      : peerResolved.hasCustomNickname
                        ? `Original: ${conversation.name}`
                        : 'Profile & chat actions'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHeaderProfileSheetOpen(false)}
                aria-label="Close profile actions"
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-1.5 overflow-y-auto custom-scrollbar">
              {onViewContactProfile && (
                <button
                  type="button"
                  onClick={() => {
                    setHeaderProfileSheetOpen(false);
                    onViewContactProfile(conversation);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  <UserCircle2 className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  <span>{conversation.isGroup ? 'View group info' : 'View profile'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onTogglePin(conversation.id);
                  setHeaderProfileSheetOpen(false);
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <Pin className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                <span>{conversation.isPinned ? 'Unpin chat' : 'Pin chat'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleMute(conversation.id);
                  setHeaderProfileSheetOpen(false);
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                {conversation.isMuted ? (
                  <Volume2 className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-500 dark:text-[#8696A0]" />
                )}
                <span>{conversation.isMuted ? 'Unmute notifications' : 'Mute notifications'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleFavorite(conversation.id);
                  setHeaderProfileSheetOpen(false);
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <Star
                  className={`w-4 h-4 ${
                    conversation.isFavorite
                      ? 'text-amber-400 fill-amber-400'
                      : 'text-slate-500 dark:text-[#8696A0]'
                  }`}
                />
                <span>{conversation.isFavorite ? 'Remove favorite' : 'Add to favorites'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleArchive(conversation.id);
                  setHeaderProfileSheetOpen(false);
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <Archive className="w-4 h-4 text-slate-500 dark:text-[#8696A0]" />
                <span>{conversation.isArchived ? 'Unarchive chat' : 'Archive chat'}</span>
              </button>
              {!conversation.isGroup && onToggleBlock && (
                <button
                  type="button"
                  onClick={() => {
                    setHeaderProfileSheetOpen(false);
                    void onToggleBlock(conversation);
                  }}
                  className={`w-full flex items-center gap-3.5 px-5 py-3 text-sm ${
                    conversation.isBlocked
                      ? 'text-[#00A884] dark:text-[#25D366] hover:bg-[#25D366]/10'
                      : 'text-rose-500 hover:bg-rose-500/10'
                  }`}
                >
                  <Ban className="w-4 h-4" />
                  <span>{conversation.isBlocked ? 'Unblock user' : 'Block user'}</span>
                </button>
              )}
              {!conversation.isGroup &&
                conversation.peerUid &&
                isSavedContact &&
                onDeleteContact && (
                  <button
                    type="button"
                    onClick={() => {
                      const peerUid = conversation.peerUid!;
                      const name = conversation.name;
                      setHeaderProfileSheetOpen(false);
                      void onDeleteContact(peerUid, name);
                    }}
                    className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-rose-500 hover:bg-rose-500/10"
                  >
                    <UserMinus className="w-4 h-4" />
                    <span>Delete contact</span>
                  </button>
                )}
              <button
                type="button"
                onClick={() => {
                  setHeaderProfileSheetOpen(false);
                  setConfirmClearOpen(true);
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-amber-500 hover:bg-amber-500/10"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear chat history</span>
              </button>
              {onDeleteChat && (
                <button
                  type="button"
                  onClick={() => {
                    setHeaderProfileSheetOpen(false);
                    setConfirmDeleteChatOpen(true);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-rose-500 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete chat</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Group Member / Mentioned User Profile Action Sheet */}
      {memberProfileSheet && (() => {
        const resolvedMember = resolveDisplayNameWithNickname(
          memberProfileSheet.uid,
          memberProfileSheet.fullName,
          nicknamesMap
        );
        return (
          <div
            onClick={() => setMemberProfileSheet(null)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm max-h-[85dvh] flex flex-col bg-white dark:bg-[#182229] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden shadow-2xl pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#2A3942] shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    name={resolvedMember.displayName}
                    src={memberProfileSheet.avatarUrl}
                    color={memberProfileSheet.avatarColor}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {resolvedMember.displayName}
                      </p>
                      {Boolean(memberProfileSheet.verified || peerVerifiedMap?.[memberProfileSheet.uid]) && (
                        <VerifiedBadge size="xs" />
                      )}
                    </div>
                    <p className="text-xs text-[#00A884] dark:text-[#25D366] truncate">
                      {resolvedMember.hasCustomNickname
                        ? `${memberProfileSheet.fullName} · ${memberProfileSheet.username}`
                        : memberProfileSheet.username}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMemberProfileSheet(null)}
                  aria-label="Close member actions"
                  className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="py-1.5 overflow-y-auto custom-scrollbar">
                {onSetNickname && memberProfileSheet.uid !== currentUid && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const inputEl = e.currentTarget.elements.namedItem(
                        'memberNicknameInput'
                      ) as HTMLInputElement | null;
                      const cleaned = sanitizeNicknameInput(inputEl?.value || '');
                      await onSetNickname(memberProfileSheet.uid, cleaned);
                      if (inputEl) inputEl.value = cleaned;
                    }}
                    className="px-5 py-3 border-b border-slate-100 dark:border-[#2A3942] space-y-2"
                  >
                    <label
                      htmlFor="thread-member-nickname-input"
                      className="block text-xs font-semibold text-slate-600 dark:text-[#8696A0]"
                    >
                      Set Nickname (Local only)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        key={memberProfileSheet.uid + ':' + resolvedMember.nickname}
                        id="thread-member-nickname-input"
                        name="memberNicknameInput"
                        type="text"
                        maxLength={MAX_NICKNAME_LENGTH}
                        defaultValue={resolvedMember.nickname}
                        placeholder={`Nickname for ${memberProfileSheet.fullName}...`}
                        className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                      />
                      <button
                        type="submit"
                        className="h-9 px-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-semibold shrink-0"
                      >
                        Save
                      </button>
                      {resolvedMember.hasCustomNickname && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onSetNickname(memberProfileSheet.uid, '');
                          }}
                          className="h-9 px-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-rose-500 hover:bg-rose-500/10 shrink-0"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const cleanHandle = memberProfileSheet.username.startsWith('@')
                      ? memberProfileSheet.username
                      : `@${memberProfileSheet.username}`;
                    setMemberProfileSheet(null);
                    handleDraftChange(`${draft}${draft && !/\s$/.test(draft) ? ' ' : ''}${cleanHandle} `);
                    composerInputRef.current?.focus({ preventScroll: true });
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  <AtSign className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  <span>Mention {memberProfileSheet.username}</span>
                </button>
                {onMessageMember && (
                  <button
                    type="button"
                    onClick={() => {
                      const m = memberProfileSheet;
                      setMemberProfileSheet(null);
                      onMessageMember(m);
                    }}
                    className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                  >
                    <MessageSquareText className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                    <span>Message {resolvedMember.displayName}</span>
                  </button>
                )}
                {onToggleBlockUser && (
                  <button
                    type="button"
                    onClick={() => {
                      const m = memberProfileSheet;
                      setMemberProfileSheet(null);
                      void onToggleBlockUser({
                        uid: m.uid,
                        fullName: m.fullName,
                        username: m.username,
                      });
                    }}
                    className={`w-full flex items-center gap-3.5 px-5 py-3 text-sm ${
                      blockedUids?.has(memberProfileSheet.uid)
                        ? 'text-[#00A884] dark:text-[#25D366] hover:bg-[#25D366]/10'
                        : 'text-rose-500 hover:bg-rose-500/10'
                    }`}
                  >
                    <Ban className="w-4 h-4" />
                    <span>
                      {blockedUids?.has(memberProfileSheet.uid)
                        ? `Unblock ${resolvedMember.displayName}`
                        : `Block ${resolvedMember.displayName}`}
                    </span>
                  </button>
                )}
                {isContactUid?.(memberProfileSheet.uid) && onDeleteContact && (
                  <button
                    type="button"
                    onClick={() => {
                      const uid = memberProfileSheet.uid;
                      const name = memberProfileSheet.fullName;
                      setMemberProfileSheet(null);
                      void onDeleteContact(uid, name);
                    }}
                    className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-rose-500 hover:bg-rose-500/10"
                  >
                    <UserMinus className="w-4 h-4" />
                    <span>Delete contact</span>
                  </button>
                )}
                {conversation.adminIds?.includes(currentUid) && onRemoveGroupMember && (
                  <button
                    type="button"
                    onClick={() => {
                      const uid = memberProfileSheet.uid;
                      setMemberProfileSheet(null);
                      void onRemoveGroupMember(conversation.id, uid);
                    }}
                    className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-rose-500 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Remove from group</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Next-Gen Experience Modals */}
      <AiCompanionModal
        open={aiCompanionState.open}
        onClose={() => setAiCompanionState((prev) => ({ ...prev, open: false }))}
        conversationName={resolvedChatTitle}
        messages={conversation.messages}
        initialDraft={draft}
        initialMode={aiCompanionState.mode}
        preferredLanguage={preferredLanguage}
        privacyConfig={companionPrivacy}
        onUpdatePrivacy={(next) => {
          if (onUpdateCompanionPrivacy) return onUpdateCompanionPrivacy(next);
        }}
        onInsertDraft={(text) => {
          handleDraftChange(text);
          composerInputRef.current?.focus({ preventScroll: true });
        }}
      />

      <ScheduledMessagesModal
        open={scheduledModalOpen}
        onClose={() => setScheduledModalOpen(false)}
        chatId={conversation.id}
        chatName={resolvedChatTitle}
        isGroup={conversation.isGroup}
        recipientUid={conversation.peerUid}
        participantIds={conversation.participantIds || [currentUid]}
        senderName={senderName}
        senderAvatarUrl={senderAvatarUrl}
        initialDraft={draft}
        onScheduledCreated={() => {
          if (draft.trim()) setDraft('');
        }}
      />

      {onSavePerChatUniverse && (
        <ChatThemeCustomizerModal
          open={universeModalOpen}
          onClose={() => setUniverseModalOpen(false)}
          chatId={conversation.id}
          chatName={resolvedChatTitle}
          isGroup={conversation.isGroup}
          currentUid={currentUid}
          currentUserName={senderName}
          currentPrefs={perChatUniverse}
          globalCustomization={chatCustomization || DEFAULT_CHAT_CUSTOMIZATION}
          sharedTheme={conversation.sharedTheme || null}
          catalog={chatThemesCatalog}
          config={chatThemesConfig}
          isUserVip={isCurrentUserVip}
          onOpenSubscription={onOpenSubscription}
          onSave={onSavePerChatUniverse}
          onReset={() => {
            if (onResetPerChatUniverse) return onResetPerChatUniverse();
          }}
        />
      )}

      <MemoryLaneModal
        open={memoryLaneModalOpen}
        onClose={() => setMemoryLaneModalOpen(false)}
        chatId={conversation.id}
        chatName={resolvedChatTitle}
        messages={conversation.messages}
        bookmarks={memoryBookmarks}
        onToggleBookmark={(msg) => {
          if (onToggleMemoryBookmark) return onToggleMemoryBookmark(msg);
        }}
        onJumpToMessage={(messageId) => {
          setHighlightedMsgId(messageId);
          ensureMessageRenderedAndScroll(messageId);
          window.setTimeout(() => {
            setHighlightedMsgId((cur) => (cur === messageId ? null : cur));
          }, 2600);
        }}
      />

      {onSendEvent && (
        <GroupEventModal
          open={eventModalOpen}
          onClose={() => setEventModalOpen(false)}
          currentUid={currentUid}
          onCreateEvent={(eventData) => onSendEvent(conversation.id, eventData)}
        />
      )}

      <WhatsAppReactionDetailsModal
        open={Boolean(reactionDetailsMsg)}
        message={activeReactionDetailsMsg}
        initialEmoji={reactionDetailsInitialEmoji}
        currentUid={currentUid}
        members={conversation.members}
        participantNames={reactionParticipantMeta.names}
        participantAvatars={reactionParticipantMeta.avatars}
        participantColors={reactionParticipantMeta.colors}
        onClose={() => {
          setReactionDetailsMsg(null);
          setReactionDetailsInitialEmoji(null);
        }}
        onReact={(msgId: string, emoji: string) => void handleBubbleReact(msgId, emoji)}
        onOpenMoreEmoji={(msg: Message) => {
          setReactionDetailsMsg(null);
          setReactionDetailsInitialEmoji(null);
          setReactionPickerMsg(msg);
        }}
      />

      {virtualPetGate.visible && (
        <ChatPetModal
          open={petModalOpen}
          onClose={() => setPetModalOpen(false)}
          pet={chatPet}
          chatTitle={resolvedChatTitle}
          isGroup={Boolean(conversation.isGroup)}
          canInteract={!messagingRestricted && messagingGate.allowed && virtualPetGate.allowed}
          restrictedReason={
            !virtualPetGate.allowed
              ? virtualPetGate.reason
              : messagingRestricted
                ? 'Messaging is blocked or unavailable in this chat.'
                : messagingGate.reason
          }
          target={chatPetTarget}
          petConfig={petSystemConfig}
          onRestoreFloating={() => setPetRefreshTick((n) => n + 1)}
          onPostUpdateToChat={async (summaryText) => {
            await onSendMessage(conversation.id, summaryText, { type: 'text' });
            scrollMessagesToBottom(true);
            showTempToast('Shared pet update in chat');
          }}
        />
      )}

      <ChatAdvancedFilterDrawer
        open={filterDrawerOpen}
        onClose={() => setFilterDrawerOpen(false)}
        conversation={conversation}
        currentUid={currentUid}
        currentUserName={senderName}
        loadingOlder={loadingOlder}
        onLoadOlderMessages={
          conversation.hasMoreMessages
            ? () => void onLoadOlderMessages(conversation.id)
            : undefined
        }
        onJumpToMessage={(messageId) => {
          setHighlightedMsgId(messageId);
          ensureMessageRenderedAndScroll(messageId);
          window.setTimeout(() => {
            setHighlightedMsgId((cur) => (cur === messageId ? null : cur));
          }, 2600);
        }}
      />

      <GoogleMapsLocationModal
        open={Boolean(viewedMapLocation)}
        location={viewedMapLocation}
        onClose={() => setViewedMapLocation(null)}
      />

      {locationPickerOpen && onSendLocation && (
        <div
          onClick={() => setLocationPickerOpen(false)}
          className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[92dvh] overflow-y-auto custom-scrollbar rounded-3xl bg-[#0B141A] border border-[#2A3942] p-4 sm:p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                  <Compass className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-[#E9EDEF] truncate">
                    Pick Place on Google Maps
                  </h3>
                  <p className="text-[11px] text-[#8696A0] truncate">
                    Search any place, restaurant, landmark, or address to send to {resolvedChatTitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLocationPickerOpen(false)}
                aria-label="Close place picker"
                className="p-2 rounded-full bg-[#182229] hover:bg-[#202C33] text-[#8696A0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <NexusGoogleMapsExplorer
              compactMode
              onSelectLocationForPicker={async (loc) => {
                setLocationPickerOpen(false);
                try {
                  await onSendLocation(conversation.id, loc);
                  scrollMessagesToBottom(true);
                  showTempToast(`Shared "${loc.label}"`);
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : 'Could not share location.');
                }
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
