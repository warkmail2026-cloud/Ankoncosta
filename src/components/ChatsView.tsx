import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Search,
  Check,
  CheckCheck,
  Pin,
  VolumeX,
  MessageSquarePlus,
  Megaphone,
  Wrench,
  X,
  Mic,
  Clapperboard,
  Users,
  Archive,
  ArrowLeft,
  Image as ImageIcon,
  Video,
  FileText,
  WifiOff,
  BarChart3,
  MapPin,
  Timer,
  Star,
  Volume2,
  MailCheck,
  Mail,
  Trash2,
  Ban,
  UserMinus,
  UserCircle2,
  Plus,
  Lock,
  Heart,
  BookHeart,
  Sparkles,
  Gamepad2,
  Landmark,
  ShoppingBag,
} from 'lucide-react';
import {
  AppBrandingConfig,
  Announcement,
  BuiltinHomeSectionId,
  ChatFilter,
  ConnectivityMode,
  Conversation,
  CustomFeatureRecord,
  DEFAULT_DYNAMIC_UI_CONFIG,
  DEFAULT_META_AI_FRIEND_CONFIG,
  DynamicDestinationType,
  DynamicUiConfig,
  DynamicUiItem,
  FeatureFlagsConfig,
  MetaAiFriendConfig,
  MoodCalendarEntry,
  StatusContact,
  SubscriptionPlanId,
  SystemConfig,
  UnlimitedChatAccessStatus,
  UserProfile,
} from '../types';
import { TypingWaveIndicator } from './TypingWaveIndicator';
import { canUseCustomFeature, canUseFeature } from '../services/featureService';
import { canUserSeeDynamicItem } from '../services/dynamicUiService';
import { getTranslations } from '../i18n/translations';
import { AnimatedAppName } from './AnimatedAppName';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { DynamicIcon } from './DynamicIcon';
import { AiFriendBadge, MetaAiAvatar } from './MetaAiAvatar';
import { DynamicOverflowMenuItem, OverflowMenu } from './OverflowMenu';
import { StoryViewerModal } from './StoryViewerModal';
import { VerifiedBadge, VipBadge } from './VerifiedBadge';
import {
  OfficialAdminAvatarRing,
  OfficialAdminBadges,
  OfficialAdminSubtitle,
} from './OfficialAdminBadges';
import { META_AI_CONTACT_ID } from '../services/metaAiService';
import { SUPPORT_AI_CONTACT_ID } from '../services/supportKnowledgeService';
import { NicknameMap, resolveDisplayNameWithNickname } from '../services/nicknameService';
import type { PersonalSanctuaryTab } from './PersonalSanctuaryModal';
import { usePreservedScroll } from '../hooks/useScrollRestoration';
import { FloatingBackToTop } from './ScrollNavPrimitives';
import { useBackOverlay, useNavigation } from '../contexts/NavigationContext';
import { useSafeBackdropDismiss } from '../hooks/useSafeBackdropDismiss';
import {
  LiftDragHandle,
  LiftReorderList,
  PullResistanceContainer,
  RollingNumber,
} from '../motion/motionPrimitives';
import {
  WinterFreezeProfileBackdrop,
  WinterFreezeScreenOverlay,
} from './SeasonalAnimationSystem';

interface ChatListRowProps {
  conv: Conversation;
  isSelected: boolean;
  isVaultLocked: boolean;
  isVaultLockedHidden: boolean;
  convStory?: StatusContact;
  showOnlineDot: boolean;
  isOfficialAdminChat: boolean;
  officialAdminTitle: string;
  displayName: string;
  compactDensity: boolean;
  typingAllowed: boolean;
  effectiveReadReceipts: boolean;
  onSelectChat: (id: string) => void;
  onOpenContextMenu: (id: string) => void;
  onOpenStory: (contactId: string) => void;
  isVipPeer?: boolean;
  rowIndex?: number;
}

const renderRowReceipt = (conv: Conversation, effectiveReadReceipts: boolean) => {
  if (!conv.lastMessageIsMe) return null;
  if (conv.lastMessageStatus === 'read' && effectiveReadReceipts) {
    return <CheckCheck className="w-4 h-4 text-[#53BDEB] shrink-0" aria-label="Read" />;
  }
  if (conv.lastMessageStatus === 'delivered' || conv.lastMessageStatus === 'read') {
    return <CheckCheck className="w-4 h-4 text-[#8696A0] shrink-0" aria-label="Delivered" />;
  }
  return <Check className="w-4 h-4 text-[#8696A0] shrink-0" aria-label="Sent" />;
};

const renderRowTypeIcon = (conv: Conversation, typingAllowed: boolean) => {
  if (conv.typing && typingAllowed) return null;
  switch (conv.lastMessageType) {
    case 'voice':
    case 'audio':
      return <Mic className="w-3.5 h-3.5 text-[#25D366] shrink-0" />;
    case 'image':
      return <ImageIcon className="w-3.5 h-3.5 text-[#8696A0] shrink-0" />;
    case 'video':
      return <Video className="w-3.5 h-3.5 text-[#8696A0] shrink-0" />;
    case 'document':
      return <FileText className="w-3.5 h-3.5 text-[#8696A0] shrink-0" />;
    case 'tiktok_share':
      return <Clapperboard className="w-3.5 h-3.5 text-[#8696A0] shrink-0" />;
    case 'product_share':
      return <ShoppingBag className="w-3.5 h-3.5 text-[#F85606] shrink-0" />;
    case 'poll':
      return <BarChart3 className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366] shrink-0" />;
    case 'location':
      return <MapPin className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366] shrink-0" />;
    default:
      return null;
  }
};

const ChatListRow: React.FC<ChatListRowProps> = React.memo(({
  conv,
  isSelected,
  isVaultLocked,
  isVaultLockedHidden,
  convStory,
  showOnlineDot,
  isOfficialAdminChat,
  officialAdminTitle,
  displayName,
  compactDensity,
  typingAllowed,
  effectiveReadReceipts,
  onSelectChat,
  onOpenContextMenu,
  onOpenStory,
  isVipPeer = false,
  rowIndex = 0,
}) => {
  const longPressTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);

  const [hasNewArrival, setHasNewArrival] = useState(false);
  const prevMsgKeyRef = useRef<string>(`${conv.lastMessageAtMs || conv.lastMessageTime || ''}_${conv.lastMessageText || ''}`);

  useEffect(() => {
    const curKey = `${conv.lastMessageAtMs || conv.lastMessageTime || ''}_${conv.lastMessageText || ''}`;
    if (prevMsgKeyRef.current && prevMsgKeyRef.current !== curKey && !conv.lastMessageIsMe) {
      setHasNewArrival(true);
      const timer = window.setTimeout(() => setHasNewArrival(false), 1400);
      prevMsgKeyRef.current = curKey;
      return () => window.clearTimeout(timer);
    }
    prevMsgKeyRef.current = curKey;
  }, [conv.lastMessageAtMs, conv.lastMessageTime, conv.lastMessageText, conv.lastMessageIsMe]);

  const clearTimer = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  };

  const avatarEl = (
    <Avatar
      name={displayName}
      src={conv.avatar}
      color={conv.avatarColor}
      isGroup={conv.isGroup}
      isOnline={showOnlineDot}
      size="md"
    />
  );

  return (
    <div
      role="button"
      tabIndex={0}
      data-no-ripple="true"
      style={{ ['--row-idx' as string]: rowIndex }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectChat(conv.id);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        clearTimer();
        onOpenContextMenu(conv.id);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        suppressNextClickRef.current = false;
        clearTimer();
        pointerStartRef.current = { x: e.clientX, y: e.clientY };
        longPressTimerRef.current = window.setTimeout(() => {
          suppressNextClickRef.current = true;
          longPressTimerRef.current = null;
          onOpenContextMenu(conv.id);
        }, 430);
      }}
      onPointerMove={(e) => {
        if (!pointerStartRef.current || !longPressTimerRef.current) return;
        const dx = Math.abs(e.clientX - pointerStartRef.current.x);
        const dy = Math.abs(e.clientY - pointerStartRef.current.y);
        if (dx > 10 || dy > 10) {
          clearTimer();
        }
      }}
      onPointerUp={clearTimer}
      onPointerCancel={clearTimer}
      onClick={() => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          return;
        }
        onSelectChat(conv.id);
      }}
      className={`cwf-chat-row-cv cwf-chat-item-anim cwf-chat-press-anim nx-no-press nx-row-fast w-full flex items-center gap-3.5 px-3.5 sm:px-4 text-left select-none cursor-pointer ${
        hasNewArrival ? 'cwf-chat-new-msg-flash' : ''
      } ${
        isOfficialAdminChat ? 'official-admin-chat-card' : ''
      } ${
        isSelected
          ? 'bg-slate-100 dark:bg-[#2A3942]/80'
          : isOfficialAdminChat
            ? 'hover:bg-[#25D366]/15 active:bg-[#25D366]/20'
            : 'hover:bg-slate-50 dark:hover:bg-[#202C33]/55 active:bg-slate-100 dark:active:bg-[#202C33]'
      }`}
    >
      <div className="shrink-0 py-1.5 cwf-chat-avatar-anim">
        {convStory && convStory.items.length > 0 ? (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onOpenStory(convStory.id);
            }}
            title={`View ${conv.name}'s story`}
            aria-label={`View ${conv.name}'s story`}
            className={`p-[2px] rounded-full shrink-0 transition-transform active:scale-95 ${
              !convStory.viewed
                ? 'bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888]'
                : 'bg-slate-300 dark:bg-[#2A3942]'
            }`}
          >
            <div className="p-[1.5px] rounded-full bg-white dark:bg-[#111B21]">
              {avatarEl}
            </div>
          </button>
        ) : isOfficialAdminChat ? (
          <OfficialAdminAvatarRing size="md">{avatarEl}</OfficialAdminAvatarRing>
        ) : (
          avatarEl
        )}
      </div>

      <div
        className={`flex-1 min-w-0 border-b border-slate-100/90 dark:border-[#222E35]/80 ${
          compactDensity ? 'py-2.5' : 'py-3'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-[15.5px] font-semibold truncate leading-tight ${
                isOfficialAdminChat
                  ? 'text-[#059669] dark:text-[#4ADE80]'
                  : 'text-slate-900 dark:text-[#E9EDEF]'
              }`}
            >
              {displayName}
            </span>
            {isOfficialAdminChat ? (
              <OfficialAdminBadges size="xs" showPill />
            ) : (
              !conv.isGroup && conv.verified && <VerifiedBadge size="xs" />
            )}
            {!conv.isGroup && isVipPeer && <VipBadge size="xs" />}
            {showOnlineDot && conv.presenceStatus === 'busy' && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-500/15 text-amber-400 text-[9px] font-bold uppercase shrink-0">
                Busy
              </span>
            )}
            {showOnlineDot && conv.presenceStatus === 'away' && (
              <span className="px-1.5 py-0.2 rounded-full bg-sky-500/15 text-sky-400 text-[9px] font-bold uppercase shrink-0">
                Away
              </span>
            )}
          </div>
          <span
            className={`text-[12px] tabular-nums whitespace-nowrap shrink-0 ${
              conv.unreadCount > 0
                ? 'text-[#00A884] dark:text-[#25D366] font-semibold'
                : 'text-slate-500 dark:text-[#8696A0]'
            }`}
          >
            {conv.lastMessageTime}
          </span>
        </div>

        {isOfficialAdminChat && (
          <div className="mt-0.5 leading-none">
            <OfficialAdminSubtitle title={officialAdminTitle} compact />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mt-0.5">
          <div className="flex items-center gap-1 min-w-0">
            {!isVaultLockedHidden && renderRowReceipt(conv, effectiveReadReceipts)}
            {!isVaultLockedHidden && renderRowTypeIcon(conv, typingAllowed)}
            <div className="text-[13.5px] text-slate-600 dark:text-[#8696A0] truncate leading-snug">
              {isVaultLockedHidden ? (
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-[#8696A0] italic">
                  <Lock className="w-3 h-3 text-[#25D366]" />
                  <span>Locked chat · Tap to unlock</span>
                </span>
              ) : conv.typing && typingAllowed ? (
                <TypingWaveIndicator
                  speakerNames={conv.isGroup ? conv.typingUserNames : undefined}
                  compact
                />
              ) : (
                conv.lastMessageText || 'No messages yet'
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isVaultLocked && (
              <Lock
                className={`w-3.5 h-3.5 ${
                  isVaultLockedHidden ? 'text-[#25D366]' : 'text-slate-400 dark:text-[#8696A0]'
                }`}
                aria-label="Private Vault Chat"
              />
            )}
            {conv.disappearingTimer && conv.disappearingTimer !== 'Off' && (
              <Timer
                className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]"
                aria-label={`Disappearing messages (${conv.disappearingTimer})`}
              />
            )}
            {conv.isFavorite && (
              <Star
                className="w-3.5 h-3.5 text-amber-400 fill-amber-400"
                aria-label="Favorite"
              />
            )}
            {conv.isMuted && (
              <VolumeX
                className="w-3.5 h-3.5 text-slate-400 dark:text-[#8696A0]"
                aria-label="Muted"
              />
            )}
            {conv.isPinned && (
              <Pin
                className="w-3.5 h-3.5 text-slate-400 dark:text-[#8696A0] rotate-45"
                aria-label="Pinned"
              />
            )}
            {conv.unreadCount > 0 && (
              <span
                className="cwf-chat-badge-anim animate-badge-pop min-w-[20px] h-5 px-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-[11px] font-bold flex items-center justify-center tabular-nums"
              >
                <RollingNumber value={conv.unreadCount} />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

interface ChatsViewProps {
  conversations: Conversation[];
  activeChatId: string | null;
  currentUid?: string;
  isOnlineNetwork?: boolean;
  pendingCount?: number;
  featureFlags?: FeatureFlagsConfig;
  branding?: AppBrandingConfig;
  compactDensity?: boolean;
  language?: string;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
  isOfficialAdminUid?: (uid?: string | null) => boolean;
  officialAdminTitle?: string;
  onSelectChat: (id: string) => void;
  onTogglePin?: (id: string) => void;
  onToggleMute?: (id: string) => void;
  onToggleArchive?: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
  onToggleMarkUnread?: (id: string) => void;
  onClearChat?: (id: string) => Promise<void> | void;
  onDeleteChat?: (id: string) => Promise<void> | void;
  onToggleBlock?: (conv: Conversation) => Promise<void> | void;
  isContactUid?: (uid: string) => boolean;
  onDeleteContact?: (uid: string, name: string) => Promise<void> | void;
  onViewProfile?: (conv: Conversation) => void;
  readReceiptsEnabled?: boolean;
  onOpenCamera: () => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
  onOpenNewGroup: () => void;
  onOpenStarred: () => void;
  onOpenAdmin: () => void;
  onOpenQrConnect?: () => void;
  onOpenNameDrop?: () => void;
  onOpenNewChatModal: () => void;
  onLogout?: () => void;
  metaAiLastMessage?: string;
  metaAiLastTime?: string;
  metaAiDeleted?: boolean;
  metaAiConfig?: MetaAiFriendConfig;
  onClearMetaAi?: () => void;
  onDeleteMetaAi?: () => Promise<void> | void;
  aiSupportEnabled?: boolean;
  supportAiName?: string;
  supportAiBadge?: string;
  supportAiLastMessage?: string;
  supportAiLastTime?: string;
  systemConfig: SystemConfig;
  announcements: Announcement[];
  bgMusicActive?: boolean;
  bgMusicEnabled?: boolean;
  onToggleBgMusic?: () => void;
  dynamicUiConfig?: DynamicUiConfig;
  dynamicUiItems?: DynamicUiItem[];
  customFeatures?: CustomFeatureRecord[];
  onTriggerDynamicAction?: (type: DynamicDestinationType, target: string) => void;
  onOpenNotifications?: () => void;
  unreadNotifCount?: number;
  hasDynamicBackground?: boolean;
  statuses?: StatusContact[];
  currentProfile?: UserProfile;
  onMarkViewed?: (contactId: string) => void;
  onMarkViewedItem?: (storyId: string, contactId: string) => void;
  onReactStory?: (storyId: string, emoji: string) => Promise<void> | void;
  onReplyToStatus?: (
    contactId: string,
    contactName: string,
    replyText: string,
    statusPreview: string,
    storyId?: string
  ) => Promise<void> | void;
  onDeleteStatusItem?: (itemId: string) => Promise<void> | void;
  onToggleMuteStoryUser?: (targetUid: string, mute: boolean) => Promise<void> | void;
  onReportTarget?: (target: {
    targetType: 'Story' | 'User';
    targetId: string;
    targetName: string;
  }) => void;
  onOpenPublicProfile?: (uid: string) => void;
  onOpenUpdatesTab?: () => void;
  freeChatEnabled?: boolean;
  dataSaverEnabled?: boolean;
  freeChatPendingCount?: number;
  onOpenFreeChat?: () => void;
  connectivityMode?: ConnectivityMode;
  lastSyncAtMs?: number;
  unlimitedChatState?: {
    status: UnlimitedChatAccessStatus;
    remainingFormatted: string;
    enabled: boolean;
  };
  lockedChatIds?: Set<string>;
  unlockedVaultChatIds?: Set<string>;
  onOpenScheduledMessages?: () => void;
  onOpenVaultSettings?: () => void;
  nicknamesMap?: NicknameMap;
  onOpenFriendshipHub?: (conv: Conversation) => void;
  onOpenPersonalSanctuary?: (tab?: PersonalSanctuaryTab) => void;
  onOpenExpansionHub?: () => void;
  onOpenGamesHub?: () => void;
  onOpenNexusBank?: () => void;
  onOpenMarketplace?: () => void;
  onOpenMusic?: () => void;
  onOpenMail?: () => void;
  onOpenSuperApp?: () => void;
  onOpenSmartMatch?: () => void;
  onOpenDownloadCenter?: () => void;
  onOpenShareApp?: () => void;
  onOpen3DStudio?: () => void;
  pendingGameInvitesCount?: number;
  expansionEnabled?: boolean;
  friendMoods?: MoodCalendarEntry[];
  peerVipMap?: Record<string, { planId: SubscriptionPlanId; vipBadge: boolean }>;
}

export const ChatsView: React.FC<ChatsViewProps> = ({
  conversations,
  activeChatId,
  currentUid,
  isOnlineNetwork = true,
  pendingCount = 0,
  connectivityMode,
  unlimitedChatState,
  featureFlags,
  branding,
  compactDensity = false,
  language,
  isAdminUser = false,
  isVerifiedUser = false,
  isOfficialAdminUid,
  officialAdminTitle = 'OFFICIAL NEXUS ADMIN',
  onSelectChat,
  onTogglePin,
  onToggleMute,
  onToggleArchive,
  onToggleFavorite,
  onToggleMarkUnread,
  onClearChat,
  onDeleteChat,
  onToggleBlock,
  isContactUid,
  onDeleteContact,
  onViewProfile,
  readReceiptsEnabled = true,
  onOpenCamera,
  onOpenSettings,
  onOpenProfile,
  onOpenNewGroup,
  onOpenStarred,
  onOpenAdmin,
  onOpenQrConnect,
  onOpenNameDrop,
  onOpenNewChatModal,
  onLogout,
  metaAiLastMessage,
  metaAiLastTime,
  metaAiDeleted = false,
  metaAiConfig = DEFAULT_META_AI_FRIEND_CONFIG,
  onClearMetaAi,
  onDeleteMetaAi,
  aiSupportEnabled: _aiSupportEnabled = true,
  supportAiName: _supportAiName = 'NEXUS AI SUPPORT',
  supportAiBadge: _supportAiBadge = 'Verified AI Assistant',
  supportAiLastMessage: _supportAiLastMessage,
  supportAiLastTime: _supportAiLastTime,
  systemConfig,
  announcements,
  bgMusicActive = false,
  bgMusicEnabled = true,
  onToggleBgMusic,
  dynamicUiConfig = DEFAULT_DYNAMIC_UI_CONFIG,
  dynamicUiItems = [],
  customFeatures = [],
  onTriggerDynamicAction,
  onOpenNotifications,
  unreadNotifCount = 0,
  hasDynamicBackground = false,
  statuses = [],
  currentProfile,
  onMarkViewed,
  onMarkViewedItem,
  onReactStory,
  onReplyToStatus,
  onDeleteStatusItem,
  onToggleMuteStoryUser,
  onReportTarget,
  onOpenPublicProfile,
  onOpenUpdatesTab,
  freeChatEnabled: _freeChatEnabled = false,
  dataSaverEnabled: _dataSaverEnabled = false,
  freeChatPendingCount: _freeChatPendingCount = 0,
  onOpenFreeChat: _onOpenFreeChat,
  lockedChatIds,
  unlockedVaultChatIds,
  onOpenScheduledMessages,
  onOpenVaultSettings,
  nicknamesMap = {},
  onOpenFriendshipHub,
  onOpenPersonalSanctuary,
  onOpenExpansionHub: _onOpenExpansionHub,
  onOpenGamesHub,
  onOpenNexusBank,
  onOpenMarketplace,
  onOpenMusic,
  onOpenMail,
  onOpenSuperApp,
  onOpenSmartMatch,
  onOpenDownloadCenter,
  onOpenShareApp,
  onOpen3DStudio,
  pendingGameInvitesCount = 0,
  expansionEnabled: _expansionEnabled = true,
  friendMoods = [],
  peerVipMap = {},
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<ChatFilter>('all');
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const nav = useNavigation();
  const showArchived =
    nav.currentRoute.surface === 'main' &&
    nav.currentRoute.tab === 'chats' &&
    !nav.currentRoute.chatId &&
    Boolean(nav.currentRoute.chatsArchived);
  const setShowArchived = useCallback(
    (archived: boolean) => {
      nav.navigate({
        surface: 'main',
        tab: 'chats',
        chatId: null,
        chatsArchived: archived,
      });
    },
    [nav]
  );
  const chatsScrollRef = useRef<HTMLDivElement>(null);
  usePreservedScroll(chatsScrollRef, showArchived ? 'chats:archived' : 'chats:main');
  const [contextChatId, setContextChatId] = useState<string | null>(null);
  const {
    onBackdropPointerDown: onSheetBackdropPointerDown,
    onBackdropPointerMove: onSheetBackdropPointerMove,
    onBackdropPointerCancel: onSheetBackdropPointerCancel,
    onBackdropClick: onSheetBackdropClick,
    onBackdropContextMenu: onSheetBackdropContextMenu,
  } = useSafeBackdropDismiss(Boolean(contextChatId), () => setContextChatId(null), 320);
  const [pinnedOrderIds, setPinnedOrderIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(`nx_pinned_order_${currentUid}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });
  const handleReorderPinned = useCallback(
    (reordered: Conversation[]) => {
      const nextIds = reordered.map((c) => c.id);
      setPinnedOrderIds(nextIds);
      try {
        window.localStorage.setItem(`nx_pinned_order_${currentUid}`, JSON.stringify(nextIds));
      } catch {
        // ignore storage quota
      }
    },
    [currentUid]
  );
  const [storyViewerState, setStoryViewerState] = useState<{
    contactId: string;
    itemIndex: number;
  } | null>(null);

  useBackOverlay(
    Boolean(contextChatId),
    () => setContextChatId(null),
    'chats-context-sheet'
  );
  useBackOverlay(
    Boolean(storyViewerState),
    () => setStoryViewerState(null),
    'chats-story-viewer'
  );
  const longPressTimerRef = React.useRef<number | null>(null);
  const pointerStartRef = React.useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = React.useRef(false);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  }, []);

  const handleOpenContextMenu = useCallback((id: string) => {
    setContextChatId(id);
  }, []);

  const handleOpenStory = useCallback((contactId: string) => {
    setStoryViewerState({ contactId, itemIndex: 0 });
  }, []);

  const t = getTranslations(language);
  const fCtx = { uid: currentUid, isAdmin: isAdminUser, isVerified: isVerifiedUser };
  const onlineGate = canUseFeature(featureFlags, 'chat', 'onlineStatus', fCtx);
  const typingGate = canUseFeature(featureFlags, 'chat', 'typingIndicators', fCtx);
  const readReceiptGate = canUseFeature(featureFlags, 'chat', 'readReceipts', fCtx);
  const userSearchGate = canUseFeature(featureFlags, 'social', 'userSearch', fCtx);
  const groupGate = canUseFeature(featureFlags, 'chat', 'groupMessaging', fCtx);
  const storyViewGate = canUseFeature(featureFlags, 'status', 'imageStories', fCtx);
  const storyReactGate = canUseFeature(featureFlags, 'status', 'storyReactions', fCtx);
  const storyReplyGate = canUseFeature(featureFlags, 'status', 'storyReplies', fCtx);
  const onlineFriendsGate = canUseFeature(featureFlags, 'friendship', 'onlineFriendsStrip', fCtx);
  const friendsActivityGate = canUseFeature(featureFlags, 'friendship', 'friendsActivity', fCtx);
  const effectiveReadReceipts = readReceiptsEnabled && readReceiptGate.allowed;
  const appTitle = branding?.appName || systemConfig.appName || 'NEXUS CHAT PRO';

  const friendMoodByUid = useMemo(() => {
    const map = new Map<string, MoodCalendarEntry>();
    friendMoods.forEach((m) => {
      if (m.uid) map.set(m.uid, m);
    });
    return map;
  }, [friendMoods]);

  const visibleBaseConversations = useMemo(
    () =>
      conversations.filter(
        (c) => c.id !== SUPPORT_AI_CONTACT_ID && c.id !== 'nexus_free_chat'
      ),
    [conversations]
  );

  const onlineFriendConvs = useMemo(() => {
    if (!onlineGate.allowed || !onlineFriendsGate.allowed) return [];
    return visibleBaseConversations.filter(
      (c) =>
        !c.isGroup &&
        !c.isArchived &&
        !c.isBlocked &&
        !c.blockedByPeer &&
        Boolean(c.peerUid) &&
        c.isOnline &&
        c.presenceStatus !== 'invisible'
    );
  }, [visibleBaseConversations, onlineGate.allowed, onlineFriendsGate.allowed]);

  const myStatusContact = useMemo(
    () => statuses.find((s) => s.isMe || s.id === 'my_status') || null,
    [statuses]
  );

  const friendStoryContacts = useMemo(
    () => statuses.filter((s) => !s.isMe && s.id !== 'my_status' && s.items.length > 0),
    [statuses]
  );

  const storyByUid = useMemo(() => {
    const map = new Map<string, StatusContact>();
    friendStoryContacts.forEach((sc) => {
      if (sc.id) map.set(sc.id, sc);
    });
    return map;
  }, [friendStoryContacts]);

  const activeStoryQueue = useMemo(() => {
    if (!storyViewerState) return [];
    if (storyViewerState.contactId === 'my_status' && myStatusContact) {
      return [myStatusContact];
    }
    return friendStoryContacts.length > 0
      ? friendStoryContacts
      : myStatusContact && myStatusContact.items.length > 0
        ? [myStatusContact]
        : [];
  }, [storyViewerState, myStatusContact, friendStoryContacts]);

  const visibleDynamicItems = useMemo(
    () =>
      dynamicUiItems.filter(
        (item) =>
          item.visible &&
          canUserSeeDynamicItem(item, {
            uid: currentUid,
            isAdmin: isAdminUser,
            isVerified: isVerifiedUser,
          })
      ),
    [dynamicUiItems, currentUid, isAdminUser, isVerifiedUser]
  );

  const visibleCustomFeatureShortcuts = useMemo(
    () =>
      customFeatures.filter((cf) => {
        if (cf.destinationType === 'none') return false;
        const gate = canUseCustomFeature(cf, {
          uid: currentUid,
          isAdmin: isAdminUser,
          isVerified: isVerifiedUser,
        });
        return gate.allowed && gate.visible;
      }),
    [customFeatures, currentUid, isAdminUser, isVerifiedUser]
  );

  const overflowDynamicMenuItems: DynamicOverflowMenuItem[] = useMemo(
    () =>
      visibleDynamicItems
        .filter((item) => item.placement === 'overflow_menu')
        .map((item) => ({
          id: item.id,
          label: item.label,
          iconName: item.iconName,
          badgeText: item.badgeText,
          onClick: () => onTriggerDynamicAction?.(item.actionType, item.actionTarget),
        })),
    [visibleDynamicItems, onTriggerDynamicAction]
  );

  const contextConversation = useMemo(
    () => conversations.find((c) => c.id === contextChatId) || null,
    [conversations, contextChatId]
  );

  const activeAnnouncement = useMemo(
    () => announcements.find((a) => a.active),
    [announcements]
  );

  const showBanner =
    !bannerDismissed &&
    dynamicUiConfig.showAnnouncementBanner !== false &&
    (systemConfig.maintenanceMode || Boolean(activeAnnouncement));

  const archivedCount = useMemo(
    () => visibleBaseConversations.filter((c) => c.isArchived).length,
    [visibleBaseConversations]
  );

  const unreadChatsTotal = useMemo(
    () => visibleBaseConversations.filter((c) => !c.isArchived && c.unreadCount > 0).length,
    [visibleBaseConversations]
  );

  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return visibleBaseConversations
      .filter((conv) => {
        if (!query) {
          if (showArchived && !conv.isArchived) return false;
          if (!showArchived && conv.isArchived) return false;
        }
        if (activeFilter === 'unread' && conv.unreadCount === 0) return false;
        if (activeFilter === 'favorites' && !conv.isFavorite) return false;
        if (activeFilter === 'groups' && !conv.isGroup) return false;
        if (!query) return true;
        const resolvedPeerName =
          !conv.isGroup && conv.peerUid
            ? resolveDisplayNameWithNickname(conv.peerUid, conv.name, nicknamesMap).displayName
            : conv.name;
        const groupMemberMatches =
          conv.isGroup &&
          Boolean(
            conv.members?.some((m) => {
              const memberResolved = resolveDisplayNameWithNickname(m.uid, m.fullName, nicknamesMap);
              return (
                m.fullName.toLowerCase().includes(query) ||
                m.username.toLowerCase().includes(query) ||
                memberResolved.displayName.toLowerCase().includes(query)
              );
            })
          );
        return (
          conv.name.toLowerCase().includes(query) ||
          resolvedPeerName.toLowerCase().includes(query) ||
          (conv.peerUsername || '').toLowerCase().includes(query) ||
          groupMemberMatches ||
          conv.lastMessageText.toLowerCase().includes(query) ||
          conv.messages.some(
            (m) =>
              m.text.toLowerCase().includes(query) ||
              (m.fileName && m.fileName.toLowerCase().includes(query))
          )
        );
      })
      .sort((a, b) => {
        const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
        if (pinDiff !== 0) return pinDiff;
        if (a.isPinned && b.isPinned && pinnedOrderIds.length > 0) {
          const ia = pinnedOrderIds.indexOf(a.id);
          const ib = pinnedOrderIds.indexOf(b.id);
          if (ia !== -1 || ib !== -1) {
            return (ia === -1 ? 9999 : ia) - (ib === -1 ? 9999 : ib);
          }
        }
        return (b.lastMessageAtMs || 0) - (a.lastMessageAtMs || 0);
      });
  }, [visibleBaseConversations, activeFilter, searchQuery, showArchived, nicknamesMap, pinnedOrderIds]);

  const pinnedFilteredConvs = useMemo(
    () =>
      !searchQuery.trim() && !showArchived && activeFilter === 'all'
        ? filteredConversations.filter((c) => c.isPinned)
        : [],
    [filteredConversations, searchQuery, showArchived, activeFilter]
  );
  const unpinnedFilteredConvs = useMemo(
    () =>
      pinnedFilteredConvs.length > 0
        ? filteredConversations.filter((c) => !c.isPinned)
        : filteredConversations,
    [filteredConversations, pinnedFilteredConvs.length]
  );

  const filters: Array<{ id: ChatFilter; label: string; count?: number }> = [
    { id: 'all', label: t.all },
    { id: 'unread', label: t.unread, count: unreadChatsTotal },
    { id: 'favorites', label: t.favorites },
    { id: 'groups', label: t.groups },
  ];

  return (
    <div
      className={`relative flex flex-col h-full w-full max-w-full overflow-x-hidden overflow-y-hidden ${
        hasDynamicBackground
          ? 'bg-white/94 dark:bg-[#111B21]/94'
          : 'bg-white dark:bg-[#111B21]'
      }`}
    >
      <WinterFreezeScreenOverlay className="!z-[15]" />
      {/* Top App Bar */}
      <header
        className={`relative z-[35] safe-header flex items-center justify-between gap-2 px-3 sm:px-4 shrink-0 overflow-hidden ${
          hasDynamicBackground
            ? 'bg-white/95 dark:bg-[#111B21]/95'
            : 'bg-white dark:bg-[#111B21]'
        }`}
      >
        <WinterFreezeProfileBackdrop variant="header" />
        <div className="relative z-10 flex items-center gap-2.5 flex-1 min-w-0">
          {showArchived ? (
            <button
              type="button"
              onClick={() => nav.goBack()}
              className="flex items-center gap-2 text-slate-900 dark:text-[#E9EDEF]"
            >
              <ArrowLeft className="w-5 h-5" />
              <span className="text-[18px] font-display font-bold truncate">{t.archived}</span>
            </button>
          ) : (
            <>
              <BrandLogo size={28} src={branding?.logoUrl} alt={appTitle} className="shrink-0" />
              <h1 className="text-[19px] sm:text-[20px] font-display font-bold tracking-tight text-slate-900 dark:text-[#E9EDEF] truncate min-w-0">
                <AnimatedAppName name={appTitle} as="span" />
              </h1>
            </>
          )}
        </div>

        <div className="relative z-10 flex items-center gap-0.5 shrink-0">
          {onOpenNexusBank && (
            <button
              type="button"
              onClick={onOpenNexusBank}
              aria-label="Open NEXUS BANK"
              title="NEXUS BANK — Virtual Cards & XP Wallet"
              className="relative min-w-[38px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-full text-amber-500 hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors"
            >
              <Landmark className="w-5 h-5" />
            </button>
          )}
          {onOpenGamesHub && (
            <button
              type="button"
              data-guide-target="games-launcher"
              onClick={onOpenGamesHub}
              aria-label="Open Games Hub"
              title="Nexus Games Hub (22 Games & Multiplayer)"
              className="relative min-w-[38px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-full text-emerald-500 hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors"
            >
              <Gamepad2 className="w-5 h-5" />
              {pendingGameInvitesCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-md animate-pulse">
                  {pendingGameInvitesCount > 9 ? '9+' : pendingGameInvitesCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenCamera}
            aria-label="Open camera"
            className="min-w-[38px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors"
          >
            <Camera className="w-5 h-5" />
          </button>
          <OverflowMenu
            onOpenSettings={onOpenSettings}
            onOpenProfile={onOpenProfile}
            onOpenNewGroup={onOpenNewGroup}
            onOpenStarred={onOpenStarred}
            onOpenAdmin={onOpenAdmin}
            showAdmin={isAdminUser}
            onOpenQrConnect={onOpenQrConnect}
            onOpenNameDrop={onOpenNameDrop}
            onOpenNotifications={onOpenNotifications}
            unreadNotifCount={unreadNotifCount}
            dynamicMenuItems={overflowDynamicMenuItems}
            onLogout={onLogout}
            showMusicToggle={bgMusicActive}
            musicEnabled={bgMusicEnabled}
            onToggleMusic={onToggleBgMusic}
            onOpenScheduledMessages={onOpenScheduledMessages}
            onOpenVaultSettings={onOpenVaultSettings}
            onOpenNexusBank={onOpenNexusBank}
            onOpenMarketplace={onOpenMarketplace}
            onOpenMusic={onOpenMusic}
            onOpenMail={onOpenMail}
            onOpenSuperApp={onOpenSuperApp}
            onOpenSmartMatch={onOpenSmartMatch}
            onOpenDownloadCenter={onOpenDownloadCenter}
            onOpenShareApp={onOpenShareApp}
            onOpen3DStudio={onOpen3DStudio}
          />
        </div>
      </header>

      {/* Network Offline Mode Banner (No countdowns or pending/connecting counters exposed) */}
      {!isOnlineNetwork && (
        <div className="mx-4 mb-2 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-between gap-2 text-xs text-amber-300">
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Offline Mode — messages will sync automatically when connected
            </span>
          </div>
        </div>
      )}

      {/* Scrollable Content with Principle 02 Pull-Resistance & Scroll Restoration */}
      <PullResistanceContainer
        scrollRef={chatsScrollRef}
        className="flex-1 min-h-0 overflow-y-auto scroll-gpu-list custom-scrollbar pb-[max(6.5rem,calc(5.25rem+env(safe-area-inset-bottom,0px)))]"
      >
        {(dynamicUiConfig.sectionOrder?.length
          ? dynamicUiConfig.sectionOrder
          : DEFAULT_DYNAMIC_UI_CONFIG.sectionOrder
        ).map((sectionId: BuiltinHomeSectionId) => {
          switch (sectionId) {
            case 'search_bar':
              if (dynamicUiConfig.showSearchBar === false) return null;
              return (
                <div key="sec_search_bar" className="px-4 pt-1 pb-2.5">
                  <div className="relative flex items-center">
                    <Search className="w-4 h-4 text-slate-500 dark:text-[#8696A0] absolute left-4 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t.searchPlaceholder}
                      aria-label="Search chats"
                      className="w-full h-11 pl-11 pr-9 rounded-full bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-500 dark:placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]/60 transition-shadow"
                    />
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-200 dark:hover:bg-[#2A3942]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    ) : onOpenSmartMatch ? (
                      <button
                        type="button"
                        onClick={onOpenSmartMatch}
                        title="Smart Search & Match (Notes, Photos, Audio & Products)"
                        aria-label="Open Smart Search and Match"
                        className="absolute right-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full text-[#00A884] dark:text-[#25D366] hover:bg-slate-200 dark:hover:bg-[#2A3942] transition-colors"
                      >
                        <Sparkles className="w-4 h-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              );

            case 'filter_chips':
              if (showArchived || dynamicUiConfig.showFilterChips === false) return null;
              return (
                <div key="sec_filter_chips" className="px-4 pb-3 flex items-center gap-2 overflow-x-auto touch-pan-x no-scrollbar">
                  {filters.map((filter) => {
                    const isActive = activeFilter === filter.id;
                    return (
                      <button
                        key={filter.id}
                        type="button"
                        onClick={() => setActiveFilter(filter.id)}
                        className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors min-h-[34px] flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-[#25D366]/20 text-[#008069] dark:bg-[#005C4B] dark:text-[#25D366] font-semibold'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#202C33] dark:text-[#8696A0] dark:hover:bg-[#2A3942]'
                        }`}
                      >
                        <span>{filter.label}</span>
                        {filter.count !== undefined && filter.count > 0 && (
                          <RollingNumber
                            value={filter.count}
                            className="tabular-nums text-[11px] opacity-90"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              );

            case 'home_actions': {
              if (showArchived || dynamicUiConfig.showCustomActions === false) return null;
              const homeButtons = visibleDynamicItems.filter(
                (i) => i.placement === 'home_actions' && i.kind === 'button'
              );
              if (homeButtons.length === 0 && visibleCustomFeatureShortcuts.length === 0) {
                return null;
              }
              return (
                <div key="sec_home_actions" className="px-4 pb-3 flex items-center gap-2 overflow-x-auto touch-pan-x no-scrollbar">
                  {homeButtons.map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => onTriggerDynamicAction?.(btn.actionType, btn.actionTarget)}
                      className="px-3.5 py-1.5 rounded-full bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] border border-slate-200 dark:border-[#2A3942] text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] whitespace-nowrap shrink-0 min-h-[34px] flex items-center gap-1.5 transition-colors"
                    >
                      <DynamicIcon
                        name={btn.iconName}
                        className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]"
                      />
                      <span>{btn.label}</span>
                      {btn.badgeText && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#25D366]/20 text-[#008069] dark:text-[#25D366] text-[10px] font-bold">
                          {btn.badgeText}
                        </span>
                      )}
                    </button>
                  ))}
                  {visibleCustomFeatureShortcuts.map((cf) => (
                    <button
                      key={cf.id}
                      type="button"
                      onClick={() =>
                        onTriggerDynamicAction?.(cf.destinationType, cf.destinationValue)
                      }
                      className="px-3.5 py-1.5 rounded-full bg-[#25D366]/10 hover:bg-[#25D366]/20 border border-[#25D366]/30 text-xs font-semibold text-[#008069] dark:text-[#25D366] whitespace-nowrap shrink-0 min-h-[34px] flex items-center gap-1.5 transition-colors"
                    >
                      <DynamicIcon name={cf.iconName} className="w-3.5 h-3.5" />
                      <span>{cf.label}</span>
                    </button>
                  ))}
                </div>
              );
            }

            case 'home_top_sections': {
              if (showArchived || dynamicUiConfig.showCustomActions === false) return null;
              const topCards = visibleDynamicItems.filter(
                (i) => i.placement === 'home_top_sections' || i.kind === 'home_section'
              );
              if (topCards.length === 0) return null;
              return (
                <div key="sec_home_top_sections" className="px-4 pb-3 space-y-2">
                  {topCards.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => onTriggerDynamicAction?.(card.actionType, card.actionTarget)}
                      className="w-full text-left rounded-2xl bg-slate-50 dark:bg-[#1F2C33] border border-slate-200 dark:border-[#2A3942] hover:border-[#25D366]/50 px-3.5 py-2.5 flex items-center gap-3 transition-colors"
                    >
                      <div className="w-8 h-8 rounded-full bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] flex items-center justify-center shrink-0">
                        <DynamicIcon name={card.iconName} className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-[13px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                            {card.label}
                          </p>
                          {card.badgeText && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#25D366]/20 text-[#008069] dark:text-[#25D366] text-[10px] font-bold shrink-0">
                              {card.badgeText}
                            </span>
                          )}
                        </div>
                        {card.subtitle && (
                          <p className="text-xs text-slate-600 dark:text-[#8696A0] truncate mt-0.5">
                            {card.subtitle}
                          </p>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              );
            }

            case 'archived_row':
              if (
                dynamicUiConfig.showArchivedRow === false ||
                showArchived ||
                searchQuery ||
                activeFilter !== 'all' ||
                archivedCount <= 0
              ) {
                return null;
              }
              return (
                <button
                  key="sec_archived_row"
                  type="button"
                  onClick={() => setShowArchived(true)}
                  className="w-full flex items-center gap-3.5 px-3.5 sm:px-4 hover:bg-slate-50 dark:hover:bg-[#202C33]/55 active:bg-slate-100 dark:active:bg-[#202C33] transition-colors duration-75"
                >
                  <div className="w-12 h-10 flex items-center justify-center text-[#00A884] dark:text-[#25D366] shrink-0">
                    <Archive className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0 flex items-center justify-between py-3 border-b border-slate-100/90 dark:border-[#222E35]/80">
                    <span className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E9EDEF]">
                      {t.archived}
                    </span>
                    <RollingNumber
                      value={archivedCount}
                      className="text-xs font-semibold text-[#00A884] dark:text-[#25D366] tabular-nums"
                    />
                  </div>
                </button>
              );

            case 'announcement_banner':
              if (!showBanner || showArchived) return null;
              return (
                <div
                  key="sec_announcement_banner"
                  className="mx-4 mb-3 rounded-2xl bg-amber-500/10 dark:bg-[#1F2C33] border border-amber-500/25 dark:border-[#2A3942] px-3.5 py-3 flex items-start gap-3"
                >
                  <div className="w-8 h-8 rounded-full bg-amber-500/15 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                    {systemConfig.maintenanceMode ? (
                      <Wrench className="w-4 h-4" />
                    ) : (
                      <Megaphone className="w-4 h-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {systemConfig.maintenanceMode
                          ? systemConfig.maintenanceTitle
                          : activeAnnouncement?.title}
                      </p>
                      <button
                        type="button"
                        onClick={() => setBannerDismissed(true)}
                        aria-label="Dismiss announcement"
                        className="text-slate-400 hover:text-slate-600 dark:text-[#8696A0] dark:hover:text-[#E9EDEF] p-1 -mr-1 rounded-lg"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-[#8696A0] leading-relaxed mt-0.5">
                      {systemConfig.maintenanceMode
                        ? systemConfig.maintenanceMessage
                        : activeAnnouncement?.message}
                    </p>
                    {systemConfig.maintenanceMode && systemConfig.maintenanceWindow && (
                      <p className="text-[11px] font-mono text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
                        Window: {systemConfig.maintenanceWindow}
                      </p>
                    )}
                  </div>
                </div>
              );

            case 'meta_ai_row': {
              if (dynamicUiConfig.showMetaAiRow === false || showArchived || activeFilter !== 'all') {
                return null;
              }
              const metaName = (metaAiConfig.displayName || 'Meta AI').trim();
              const metaBadge = (metaAiConfig.badgeText || 'AI').trim();
              const metaEnabled = metaAiConfig.enabled !== false && metaAiConfig.availability !== 'paused';
              const q = searchQuery.trim().toLowerCase();
              const metaAiMatchesSearch =
                metaEnabled &&
                (!q ||
                  metaName.toLowerCase().includes(q) ||
                  'meta ai'.includes(q) ||
                  'nexus ai pro'.includes(q) ||
                  'ai friend'.includes(q) ||
                  'assistant'.includes(q) ||
                  (metaAiLastMessage || '').toLowerCase().includes(q));
              const isMetaSelected = activeChatId === META_AI_CONTACT_ID;

              if (!metaAiMatchesSearch && q.length >= 2) {
                return metaEnabled ? (
                  <button
                    key="sec_meta_ai_ask"
                    type="button"
                    onClick={() => onSelectChat(META_AI_CONTACT_ID)}
                    className="w-full flex items-center gap-3.5 px-3.5 sm:px-4 text-left hover:bg-slate-50 dark:hover:bg-[#202C33]/55 active:bg-slate-100 dark:active:bg-[#202C33] transition-colors duration-75"
                  >
                    <MetaAiAvatar size="md" avatarUrl={metaAiConfig.avatarUrl} showOnlineDot />
                    <div className="flex-1 min-w-0 py-3 border-b border-slate-100/90 dark:border-[#222E35]/80">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[15px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                          Ask {metaName} about &ldquo;{searchQuery.trim()}&rdquo;
                        </span>
                        <AiFriendBadge label={metaBadge} size="xs" />
                      </div>
                      <p className="text-[13px] text-[#00A884] dark:text-[#38BDF8] truncate mt-0.5">
                        Get instant bilingual English &amp; বাংলা answers
                      </p>
                    </div>
                  </button>
                ) : null;
              }

              return !metaAiDeleted && metaAiMatchesSearch ? (
                <button
                  key="sec_meta_ai_row"
                  type="button"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    clearLongPressTimer();
                    setContextChatId(META_AI_CONTACT_ID);
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === 'mouse') return;
                    suppressNextClickRef.current = false;
                    clearLongPressTimer();
                    pointerStartRef.current = { x: e.clientX, y: e.clientY };
                    longPressTimerRef.current = window.setTimeout(() => {
                      suppressNextClickRef.current = true;
                      longPressTimerRef.current = null;
                      setContextChatId(META_AI_CONTACT_ID);
                    }, 430);
                  }}
                  onPointerMove={(e) => {
                    if (!pointerStartRef.current || !longPressTimerRef.current) return;
                    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
                    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
                    if (dx > 10 || dy > 10) {
                      clearLongPressTimer();
                    }
                  }}
                  onPointerUp={() => clearLongPressTimer()}
                  onPointerCancel={() => clearLongPressTimer()}
                  onClick={() => {
                    if (suppressNextClickRef.current) {
                      suppressNextClickRef.current = false;
                      return;
                    }
                    onSelectChat(META_AI_CONTACT_ID);
                  }}
                  className={`w-full flex items-center gap-3.5 px-3.5 sm:px-4 text-left transition-colors duration-75 select-none ${
                    isMetaSelected
                      ? 'bg-slate-100 dark:bg-[#2A3942]/80'
                      : 'hover:bg-slate-50 dark:hover:bg-[#202C33]/55 active:bg-slate-100 dark:active:bg-[#202C33]'
                  }`}
                >
                  <MetaAiAvatar
                    size="md"
                    avatarUrl={metaAiConfig.avatarUrl}
                    showOnlineDot={metaEnabled}
                  />
                  <div className={`flex-1 min-w-0 border-b border-slate-100/90 dark:border-[#222E35]/80 ${compactDensity ? 'py-2' : 'py-3'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                          {metaName}
                        </span>
                        <AiFriendBadge label={metaBadge} size="xs" />
                      </div>
                      {metaAiLastTime && (
                        <span className="text-[12px] tabular-nums whitespace-nowrap shrink-0 text-slate-500 dark:text-[#8696A0]">
                          {metaAiLastTime}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-[13.5px] text-slate-600 dark:text-[#8696A0] truncate">
                        {metaAiLastMessage || metaAiConfig.tagline || `Ask ${metaName} anything`}
                      </p>
                      <Pin className="w-3.5 h-3.5 text-slate-400 dark:text-[#8696A0] rotate-45 shrink-0" aria-label="Pinned" />
                    </div>
                  </div>
                </button>
              ) : null;
            }

            default:
              return null;
          }
        })}

        {/* Dedicated Home Screen Online Friends Strip (shows active online friends only) */}
        {!showArchived &&
          !searchQuery.trim() &&
          onlineGate.allowed &&
          onlineFriendsGate.allowed &&
          onlineFriendConvs.length > 0 && (
            <section
              aria-label="Online friends"
              className="px-3.5 pb-2.5 pt-1.5 border-b border-slate-100 dark:border-[#202C33]/50"
            >
              <div className="flex items-center justify-between mb-1.5 px-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#25D366]" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-[#8696A0]">
                    Online
                  </span>
                  <RollingNumber
                    value={onlineFriendConvs.length}
                    className="text-[11px] font-semibold tabular-nums text-[#00A884] dark:text-[#25D366]"
                  />
                </div>
              </div>
              <div className="flex items-start gap-3 overflow-x-auto touch-pan-x no-scrollbar py-0.5">
                {onlineFriendConvs.map((conv) => {
                  const resolved = conv.peerUid
                    ? resolveDisplayNameWithNickname(conv.peerUid, conv.name, nicknamesMap)
                    : { displayName: conv.name };
                  const peerMood =
                    friendsActivityGate.allowed && conv.peerUid
                      ? friendMoodByUid.get(conv.peerUid)
                      : undefined;
                  return (
                    <button
                      key={`online_${conv.id}`}
                      type="button"
                      onClick={() => onSelectChat(conv.id)}
                      title={
                        peerMood
                          ? `${resolved.displayName} — Mood: ${peerMood.emoji} ${peerMood.mood}`
                          : `${resolved.displayName} is online`
                      }
                      className="flex flex-col items-center gap-1 shrink-0 w-[64px] min-h-[44px] group"
                    >
                      <div className="relative">
                        <Avatar
                          name={resolved.displayName}
                          src={conv.avatar}
                          color={conv.avatarColor}
                          isOnline
                          size="md"
                        />
                        {peerMood && (
                          <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] flex items-center justify-center text-[11px] shadow">
                            {peerMood.emoji}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-slate-700 dark:text-[#E9EDEF] truncate w-full text-center">
                        {resolved.displayName.split(' ')[0]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

        {/* Instagram-Style Horizontal Stories Strip in Chat List */}
        {!showArchived &&
          !searchQuery.trim() &&
          storyViewGate.visible &&
          storyViewGate.allowed &&
          (friendStoryContacts.length > 0 ||
            (myStatusContact && myStatusContact.items.length > 0)) && (
            <div className="px-3.5 pb-3 pt-1 border-b border-slate-100 dark:border-[#202C33]/50">
              <div className="flex items-start gap-3 overflow-x-auto touch-pan-x no-scrollbar py-0.5">
                {/* Your Story Bubble */}
                <div className="flex flex-col items-center gap-1 shrink-0 w-[64px]">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        if (myStatusContact && myStatusContact.items.length > 0) {
                          setStoryViewerState({ contactId: myStatusContact.id, itemIndex: 0 });
                        } else if (onOpenUpdatesTab) {
                          onOpenUpdatesTab();
                        } else {
                          onOpenCamera();
                        }
                      }}
                      aria-label={
                        myStatusContact && myStatusContact.items.length > 0
                          ? 'View your story'
                          : 'Add your story'
                      }
                      className={`p-[2.5px] rounded-full transition-transform active:scale-95 ${
                        myStatusContact && myStatusContact.items.length > 0
                          ? 'bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888]'
                          : 'bg-slate-200 dark:bg-[#2A3942]'
                      }`}
                    >
                      <div className="p-[2px] rounded-full bg-white dark:bg-[#111B21]">
                        <Avatar
                          name={currentProfile?.name || myStatusContact?.name || 'You'}
                          src={currentProfile?.avatar || myStatusContact?.avatar}
                          color={currentProfile?.avatarColor || myStatusContact?.avatarColor || '#00A884'}
                          size="md"
                        />
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => (onOpenUpdatesTab ? onOpenUpdatesTab() : onOpenCamera())}
                      aria-label="Create story"
                      className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#25D366] text-[#0B141A] border-2 border-white dark:border-[#111B21] flex items-center justify-center shadow"
                    >
                      <Plus className="w-3 h-3 stroke-[3]" />
                    </button>
                  </div>
                  <span className="text-[11px] font-medium text-slate-600 dark:text-[#8696A0] truncate w-full text-center">
                    Your story
                  </span>
                </div>

                {/* Friends Active Stories */}
                {friendStoryContacts.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setStoryViewerState({ contactId: sc.id, itemIndex: 0 })}
                    className="flex flex-col items-center gap-1 shrink-0 w-[64px] group"
                  >
                    <div
                      className={`p-[2.5px] rounded-full transition-transform group-active:scale-95 ${
                        !sc.viewed
                          ? 'bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888]'
                          : 'bg-slate-300 dark:bg-[#2A3942]'
                      }`}
                    >
                      <div className="p-[2px] rounded-full bg-white dark:bg-[#111B21]">
                        <Avatar
                          name={sc.name}
                          src={sc.avatar}
                          color={sc.avatarColor}
                          size="md"
                        />
                      </div>
                    </div>
                    <span
                      className={`text-[11px] truncate w-full text-center ${
                        !sc.viewed
                          ? 'font-semibold text-slate-900 dark:text-[#E9EDEF]'
                          : 'font-medium text-slate-500 dark:text-[#8696A0]'
                      }`}
                    >
                      {sc.name.split(' ')[0]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

        {/* Recent Conversation List */}
        {filteredConversations.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="w-14 h-14 mx-auto mb-3 rounded-full bg-slate-100 dark:bg-[#202C33] flex items-center justify-center text-slate-400 dark:text-[#8696A0]">
              {activeFilter === 'groups' ? (
                <Users className="w-6 h-6" />
              ) : (
                <MessageSquarePlus className="w-6 h-6" />
              )}
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
              {showArchived
                ? 'No archived chats'
                : conversations.length === 0
                  ? 'No conversations yet'
                  : 'No conversations found'}
            </p>
            <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1 max-w-xs mx-auto">
              {searchQuery
                ? `No chats matching "${searchQuery}"`
                : showArchived
                  ? 'Chats you archive will appear here.'
                  : 'Tap the green chat button below to find friends by @username or phone number and start messaging.'}
            </p>
            {(searchQuery || activeFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setActiveFilter('all');
                }}
                className="mt-4 px-4 py-2 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] transition-colors"
              >
                Show all chats
              </button>
            )}
            {!searchQuery && activeFilter === 'all' && !showArchived && (
              <button
                type="button"
                onClick={onOpenNewChatModal}
                className="mt-4 px-5 py-2.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] transition-colors"
              >
                Find friends & start chatting
              </button>
            )}
          </div>
        ) : (
          <div>
            {pinnedFilteredConvs.length > 0 && (
              <div className="border-b border-slate-100/70 dark:border-[#222E35]/70 pb-0.5">
                {pinnedFilteredConvs.length > 1 && (
                  <div className="px-4 pt-1.5 pb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#8696A0]">
                    <span className="inline-flex items-center gap-1">
                      <Pin className="w-3 h-3 rotate-45 text-[#25D366]" />
                      Pinned ({pinnedFilteredConvs.length})
                    </span>
                    <span>Drag to reorder</span>
                  </div>
                )}
                <LiftReorderList
                  items={pinnedFilteredConvs}
                  onReorder={handleReorderPinned}
                  keyExtractor={(c) => c.id}
                  className="space-y-0"
                  renderItem={(conv, idx, helpers) => {
                    const isSelected = activeChatId === conv.id;
                    const isVaultLocked = Boolean(lockedChatIds?.has(conv.id));
                    const isVaultLockedHidden = Boolean(
                      isVaultLocked && !unlockedVaultChatIds?.has(conv.id)
                    );
                    const convStory =
                      !isVaultLockedHidden && !conv.isGroup && conv.peerUid && storyViewGate.allowed
                        ? storyByUid.get(conv.peerUid)
                        : undefined;
                    const showOnlineDot = Boolean(
                      onlineGate.allowed &&
                        !conv.isGroup &&
                        conv.isOnline &&
                        conv.presenceStatus !== 'invisible'
                    );
                    const isOfficialAdminChat =
                      !conv.isGroup && Boolean(conv.peerUid && isOfficialAdminUid?.(conv.peerUid));
                    const resolvedConv =
                      !conv.isGroup && conv.peerUid
                        ? resolveDisplayNameWithNickname(conv.peerUid, conv.name, nicknamesMap)
                        : {
                            displayName: conv.name,
                            originalName: conv.name,
                            nickname: '',
                            hasCustomNickname: false,
                          };
                    return (
                      <div className="flex items-center group/pinned bg-white dark:bg-[#111B21]">
                        {helpers.dragEnabled && pinnedFilteredConvs.length > 1 && (
                          <div className="pl-1.5 shrink-0 opacity-60 group-hover/pinned:opacity-100 transition-opacity">
                            <LiftDragHandle label={`Reorder pinned chat ${resolvedConv.displayName}`} />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <ChatListRow
                            conv={conv}
                            isSelected={isSelected}
                            isVaultLocked={isVaultLocked}
                            isVaultLockedHidden={isVaultLockedHidden}
                            convStory={convStory}
                            showOnlineDot={showOnlineDot}
                            isOfficialAdminChat={isOfficialAdminChat}
                            officialAdminTitle={officialAdminTitle}
                            displayName={resolvedConv.displayName}
                            compactDensity={compactDensity}
                            typingAllowed={typingGate.allowed}
                            effectiveReadReceipts={effectiveReadReceipts}
                            isVipPeer={Boolean(
                              !conv.isGroup && conv.peerUid && peerVipMap[conv.peerUid]?.vipBadge
                            )}
                            rowIndex={idx}
                            onSelectChat={onSelectChat}
                            onOpenContextMenu={handleOpenContextMenu}
                            onOpenStory={handleOpenStory}
                          />
                        </div>
                      </div>
                    );
                  }}
                />
              </div>
            )}
            {unpinnedFilteredConvs.map((conv, idx) => {
              const isSelected = activeChatId === conv.id;
              const isVaultLocked = Boolean(lockedChatIds?.has(conv.id));
              const isVaultLockedHidden = Boolean(
                isVaultLocked && !unlockedVaultChatIds?.has(conv.id)
              );
              const convStory =
                !isVaultLockedHidden && !conv.isGroup && conv.peerUid && storyViewGate.allowed
                  ? storyByUid.get(conv.peerUid)
                  : undefined;
              const showOnlineDot = Boolean(
                onlineGate.allowed &&
                  !conv.isGroup &&
                  conv.isOnline &&
                  conv.presenceStatus !== 'invisible'
              );
              const isOfficialAdminChat =
                !conv.isGroup && Boolean(conv.peerUid && isOfficialAdminUid?.(conv.peerUid));
              const resolvedConv =
                !conv.isGroup && conv.peerUid
                  ? resolveDisplayNameWithNickname(conv.peerUid, conv.name, nicknamesMap)
                  : {
                      displayName: conv.name,
                      originalName: conv.name,
                      nickname: '',
                      hasCustomNickname: false,
                    };
              return (
                <ChatListRow
                  key={conv.id}
                  conv={conv}
                  isSelected={isSelected}
                  isVaultLocked={isVaultLocked}
                  isVaultLockedHidden={isVaultLockedHidden}
                  convStory={convStory}
                  showOnlineDot={showOnlineDot}
                  isOfficialAdminChat={isOfficialAdminChat}
                  officialAdminTitle={officialAdminTitle}
                  displayName={resolvedConv.displayName}
                  compactDensity={compactDensity}
                  typingAllowed={typingGate.allowed}
                  effectiveReadReceipts={effectiveReadReceipts}
                  isVipPeer={Boolean(
                    !conv.isGroup && conv.peerUid && peerVipMap[conv.peerUid]?.vipBadge
                  )}
                  rowIndex={idx}
                  onSelectChat={onSelectChat}
                  onOpenContextMenu={handleOpenContextMenu}
                  onOpenStory={handleOpenStory}
                />
              );
            })}
          </div>
        )}
      </PullResistanceContainer>

      <FloatingBackToTop
        scrollContainerRef={chatsScrollRef}
        bottomOffsetClass="bottom-[max(6.25rem,calc(5.25rem+env(safe-area-inset-bottom,0px)))] left-4"
      />

      {/* Floating Meta AI Friend Button (iridescent ring above New Chat FAB) */}
      {metaAiConfig.enabled !== false && metaAiConfig.availability !== 'paused' && (
        <button
          type="button"
          onClick={() => onSelectChat(META_AI_CONTACT_ID)}
          title={`Ask ${metaAiConfig.displayName || 'Meta AI'}`}
          aria-label={`Open ${metaAiConfig.displayName || 'Meta AI'} chat`}
          className={`absolute right-6 w-12 h-12 rounded-2xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] shadow-lg shadow-black/25 flex items-center justify-center hover:scale-105 transition-transform z-20 ${
            userSearchGate.visible || groupGate.visible ? 'bottom-[88px]' : 'bottom-5'
          }`}
        >
          <MetaAiAvatar size="sm" animate avatarUrl={metaAiConfig.avatarUrl} />
        </button>
      )}

      {/* Floating New Chat Button */}
      {(userSearchGate.visible || groupGate.visible) && (
        <button
          type="button"
          disabled={!userSearchGate.allowed && !groupGate.allowed}
          onClick={onOpenNewChatModal}
          title={
            !userSearchGate.allowed && !groupGate.allowed
              ? userSearchGate.reason || 'Starting new chats is restricted by administrator'
              : 'Start new chat'
          }
          aria-label="Start new chat"
          className="absolute bottom-5 right-5 w-14 h-14 rounded-2xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] shadow-lg shadow-black/30 flex items-center justify-center transition-colors z-20 disabled:opacity-45"
        >
          <MessageSquarePlus className="w-6 h-6" />
        </button>
      )}

      {/* Long-Press Chat Row Action Sheet */}
      {contextConversation && (
        <div
          data-no-ripple="true"
          onPointerDown={onSheetBackdropPointerDown}
          onPointerMove={onSheetBackdropPointerMove}
          onPointerCancel={onSheetBackdropPointerCancel}
          onClick={onSheetBackdropClick}
          onContextMenu={onSheetBackdropContextMenu}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
        >
          <div
            data-no-ripple="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full max-w-sm max-h-[85dvh] flex flex-col bg-white dark:bg-[#182229] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden shadow-2xl pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#2A3942] shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  name={
                    !contextConversation.isGroup && contextConversation.peerUid
                      ? resolveDisplayNameWithNickname(
                          contextConversation.peerUid,
                          contextConversation.name,
                          nicknamesMap
                        ).displayName
                      : contextConversation.name
                  }
                  src={contextConversation.avatar}
                  color={contextConversation.avatarColor}
                  isGroup={contextConversation.isGroup}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                      {!contextConversation.isGroup && contextConversation.peerUid
                        ? resolveDisplayNameWithNickname(
                            contextConversation.peerUid,
                            contextConversation.name,
                            nicknamesMap
                          ).displayName
                        : contextConversation.name}
                    </p>
                    {!contextConversation.isGroup && contextConversation.verified && (
                      <VerifiedBadge size="xs" />
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                    {contextConversation.isGroup
                      ? 'Group actions'
                      : contextConversation.peerUid && nicknamesMap[contextConversation.peerUid]
                        ? `Original: ${contextConversation.name}`
                        : 'Profile & chat actions'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setContextChatId(null)}
                aria-label="Close chat actions"
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-1.5 overflow-y-auto custom-scrollbar">
              {onViewProfile && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextConversation;
                    setContextChatId(null);
                    onViewProfile(target);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  <UserCircle2 className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  <span>{contextConversation.isGroup ? 'View group info' : 'View profile'}</span>
                </button>
              )}
              {onOpenFriendshipHub && !contextConversation.isGroup && contextConversation.peerUid && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextConversation;
                    setContextChatId(null);
                    onOpenFriendshipHub(target);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-rose-500 dark:text-rose-400 font-semibold hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  <Heart className="w-4 h-4" />
                  <span>Open Friendship Spaces</span>
                </button>
              )}
              {onTogglePin && (
                <button
                  type="button"
                  onClick={() => {
                    onTogglePin(contextConversation.id);
                    setContextChatId(null);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  <Pin className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  <span>{contextConversation.isPinned ? 'Unpin chat' : 'Pin chat'}</span>
                </button>
              )}
              {onToggleMute && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleMute(contextConversation.id);
                    setContextChatId(null);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  {contextConversation.isMuted ? (
                    <Volume2 className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-500 dark:text-[#8696A0]" />
                  )}
                  <span>
                    {contextConversation.isMuted ? 'Unmute notifications' : 'Mute notifications'}
                  </span>
                </button>
              )}
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleFavorite(contextConversation.id);
                    setContextChatId(null);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  <Star
                    className={`w-4 h-4 ${
                      contextConversation.isFavorite
                        ? 'text-amber-400 fill-amber-400'
                        : 'text-slate-500 dark:text-[#8696A0]'
                    }`}
                  />
                  <span>
                    {contextConversation.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                  </span>
                </button>
              )}
              {onToggleMarkUnread && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleMarkUnread(contextConversation.id);
                    setContextChatId(null);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  {contextConversation.unreadCount > 0 ? (
                    <MailCheck className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  ) : (
                    <Mail className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  )}
                  <span>
                    {contextConversation.unreadCount > 0 ? 'Mark as read' : 'Mark as unread'}
                  </span>
                </button>
              )}
              {onToggleArchive && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleArchive(contextConversation.id);
                    setContextChatId(null);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  <Archive className="w-4 h-4 text-slate-500 dark:text-[#8696A0]" />
                  <span>{contextConversation.isArchived ? 'Unarchive chat' : 'Archive chat'}</span>
                </button>
              )}
              {!contextConversation.isGroup && contextConversation.peerUid && onToggleBlock && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextConversation;
                    setContextChatId(null);
                    void onToggleBlock(target);
                  }}
                  className={`w-full flex items-center gap-3.5 px-5 py-3 text-sm ${
                    contextConversation.isBlocked
                      ? 'text-[#00A884] dark:text-[#25D366] hover:bg-[#25D366]/10'
                      : 'text-rose-500 hover:bg-rose-500/10'
                  }`}
                >
                  <Ban className="w-4 h-4" />
                  <span>{contextConversation.isBlocked ? 'Unblock user' : 'Block user'}</span>
                </button>
              )}
              {!contextConversation.isGroup &&
                contextConversation.peerUid &&
                isContactUid?.(contextConversation.peerUid) &&
                onDeleteContact && (
                  <button
                    type="button"
                    onClick={() => {
                      const peerUid = contextConversation.peerUid!;
                      const name = contextConversation.name;
                      setContextChatId(null);
                      void onDeleteContact(peerUid, name);
                    }}
                    className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-rose-500 hover:bg-rose-500/10"
                  >
                    <UserMinus className="w-4 h-4" />
                    <span>Delete contact</span>
                  </button>
                )}
              {onClearChat && (
                <button
                  type="button"
                  onClick={() => {
                    const id = contextConversation.id;
                    setContextChatId(null);
                    void onClearChat(id);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-amber-500 hover:bg-amber-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Clear chat history</span>
                </button>
              )}
              {onDeleteChat && (
                <button
                  type="button"
                  onClick={() => {
                    const id = contextConversation.id;
                    setContextChatId(null);
                    void onDeleteChat(id);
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

      {/* Long-Press NEXUS AI PRO Row Action Sheet */}
      {contextChatId === META_AI_CONTACT_ID && (
        <div
          data-no-ripple="true"
          onPointerDown={onSheetBackdropPointerDown}
          onPointerMove={onSheetBackdropPointerMove}
          onPointerCancel={onSheetBackdropPointerCancel}
          onClick={onSheetBackdropClick}
          onContextMenu={onSheetBackdropContextMenu}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
        >
          <div
            data-no-ripple="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full max-w-sm bg-white dark:bg-[#182229] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden shadow-2xl pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#2A3942]">
              <div className="flex items-center gap-3 min-w-0">
                <MetaAiAvatar size="sm" animate={false} avatarUrl={metaAiConfig.avatarUrl} showOnlineDot />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                      {metaAiConfig.displayName || 'Meta AI'}
                    </p>
                    <AiFriendBadge label={metaAiConfig.badgeText || 'AI'} size="xs" />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">AI Friend actions</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setContextChatId(null)}
                aria-label="Close AI chat actions"
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="py-1.5">
              <button
                type="button"
                onClick={() => {
                  setContextChatId(null);
                  onSelectChat(META_AI_CONTACT_ID);
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <MessageSquarePlus className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                <span>Open {metaAiConfig.displayName || 'Meta AI'} chat</span>
              </button>
              {onClearMetaAi && (
                <button
                  type="button"
                  onClick={() => {
                    setContextChatId(null);
                    onClearMetaAi();
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-amber-500 hover:bg-amber-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Clear chat history</span>
                </button>
              )}
              {(onDeleteMetaAi || onDeleteChat) && (
                <button
                  type="button"
                  onClick={() => {
                    setContextChatId(null);
                    if (onDeleteMetaAi) {
                      void onDeleteMetaAi();
                    } else if (onDeleteChat) {
                      void onDeleteChat(META_AI_CONTACT_ID);
                    }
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

      {/* Embedded Instagram-style Story Viewer inside ChatsView */}
      {storyViewerState && activeStoryQueue.length > 0 && onMarkViewed && (
        <StoryViewerModal
          queue={activeStoryQueue}
          initialContactId={storyViewerState.contactId}
          initialItemIndex={storyViewerState.itemIndex}
          currentUid={currentUid || ''}
          storyReactAllowed={storyReactGate.allowed}
          storyReactVisible={storyReactGate.visible}
          storyReplyAllowed={storyReplyGate.allowed}
          storyReplyVisible={storyReplyGate.visible}
          storyReplyBlockedReason={storyReplyGate.reason}
          onClose={() => setStoryViewerState(null)}
          onMarkViewed={onMarkViewed}
          onMarkViewedItem={onMarkViewedItem}
          onReactStory={onReactStory}
          onReplyToStatus={onReplyToStatus}
          onDeleteStatusItem={onDeleteStatusItem}
          onToggleMuteUser={onToggleMuteStoryUser}
          onReportTarget={onReportTarget}
          onOpenPublicProfile={onOpenPublicProfile}
        />
      )}
    </div>
  );
};
