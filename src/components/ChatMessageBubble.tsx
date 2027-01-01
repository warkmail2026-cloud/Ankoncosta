import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  BarChart3,
  BellRing,
  Bookmark,
  Calendar,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  Clapperboard,
  Clock,
  CornerUpRight,
  Copy,
  Download,
  Edit3,
  FileText,
  Flag,
  Forward,
  Image as ImageIcon,
  Info,
  Languages,
  Loader2,
  MapPin,
  MessageSquareText,
  Navigation,
  Pause,
  Pin,
  Play,
  Plus,
  Reply,
  ShieldAlert,
  ShoppingBag,
  Star,
  Trash2,
} from 'lucide-react';
import { AppSettings, ChatCustomizationPrefs, GroupMemberInfo, LocationData, Message } from '../types';
import { formatFileSize } from '../services/chatMediaService';
import { resolveChatThemeAppearance } from '../services/experienceCenterService';
import { shouldAutoDownloadMedia } from '../services/networkUsageService';
import {
  getCachedVoiceTranscript,
  TRANSLATION_LANGUAGES,
  transcribeVoiceAudio,
  translateMessageText,
} from '../services/nextGenService';
import {
  EMOJI_FONT_STACK,
  analyzeEmojiMessage,
  getEmojiAnimationClass,
  splitTextAroundEmojis,
} from '../utils/emojiUtils';
import { VerifiedBadge } from './VerifiedBadge';
import { OfficialGreenShieldBadge } from './OfficialAdminBadges';
import { NicknameMap, resolveDisplayNameWithNickname } from '../services/nicknameService';
import {
  analyzeMessageToxicity,
  analyzeReceivedMessageWithAi,
  HarassmentAnalysisResult,
} from '../services/ai360Service';
import { useSafeBackdropDismiss } from '../hooks/useSafeBackdropDismiss';

const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];

export interface ChatMessageBubbleProps {
  msg: Message;
  conversationId: string;
  conversationName: string;
  isGroup: boolean;
  members?: GroupMemberInfo[];
  pinnedMessageId?: string | null;
  currentUid: string;
  appSettings: AppSettings;
  effectiveReadReceipts: boolean;
  isFirstInRun: boolean;
  isLastInRun: boolean;
  isMatched: boolean;
  isMentionHighlighted: boolean;
  isActionOpen: boolean;
  isCopiedToast: boolean;
  isPlayingAudio: boolean;
  isManuallyDownloaded: boolean;
  isHiddenMediaRevealed: boolean;
  animType: 'send' | 'receive' | 'none';
  messageTextSizeClass: string;
  reactionAllowed: boolean;
  forwardAllowed: boolean;
  editAllowed: boolean;
  deleteAllowed: boolean;
  renderTextWithMentions: (text: string, isMeBubble: boolean) => React.ReactNode;
  onRegisterRef: (msgId: string, el: HTMLDivElement | null) => void;
  onOpenActionMenu: (msgId: string | null) => void;
  onReply: (msg: Message) => void;
  onForward: (msg: Message) => void;
  onCopy: (msg: Message) => void;
  onShowInfo: (msg: Message) => void;
  onToggleStar: (msgId: string) => void;
  onTogglePin?: (msg: Message) => void;
  onEdit: (msg: Message) => void;
  onDelete: (msgId: string, forEveryone: boolean) => void;
  onReact: (msgId: string, emoji: string) => void;
  onVotePoll?: (msgId: string, optionId: string) => void;
  onRetryPending?: (msg: Message) => void;
  onOpenTikTokTab: () => void;
  onOpenMarketplaceProduct?: (productId: string) => void;
  onToggleVoicePlayback: (msg: Message) => void;
  onMarkManuallyDownloaded: (msgId: string, bytes: number) => void;
  onRevealHiddenMedia: (msgId: string) => void;
  onOpenLightbox: (url: string) => void;
  onOpenLocationModal?: (location: LocationData) => void;
  onOpenSenderProfile: (member: GroupMemberInfo) => void;
  onScrollToReply: (replyId: string) => void;
  onRestrictedAction: (reason: string) => void;
  chatCustomization?: ChatCustomizationPrefs;
  translatorAllowed?: boolean;
  preferredLanguage?: string;
  voiceToTextAllowed?: boolean;
  memoryLaneAllowed?: boolean;
  isBookmarked?: boolean;
  onToggleBookmark?: (msg: Message) => void;
  onRsvpEvent?: (msgId: string, choice: 'going' | 'maybe' | 'declined') => void;
  isOfficialSender?: boolean;
  officialAdminTitle?: string;
  nicknamesMap?: NicknameMap;
  hologramEnabled?: boolean;
  isSelectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (msgId: string) => void;
  onEnterSelectionMode?: (msgId: string) => void;
  onOpenMoreReactionPicker?: (msg: Message) => void;
  doubleTapReactionEmoji?: string;
  onReportMessage?: (msg: Message) => void;
  peerVerified?: boolean;
  peerVerifiedMap?: Record<string, boolean>;
  onViewReactions?: (msg: Message, initialEmoji?: string) => void;
}

const ChatMessageBubbleComponent: React.FC<ChatMessageBubbleProps> = ({
  msg,
  conversationId,
  conversationName: _conversationName,
  isGroup,
  members,
  pinnedMessageId,
  currentUid,
  appSettings,
  effectiveReadReceipts,
  isFirstInRun,
  isLastInRun,
  isMatched,
  isMentionHighlighted,
  isActionOpen,
  isCopiedToast,
  isPlayingAudio,
  isManuallyDownloaded,
  isHiddenMediaRevealed,
  animType,
  messageTextSizeClass,
  reactionAllowed,
  forwardAllowed,
  editAllowed,
  deleteAllowed,
  renderTextWithMentions,
  onRegisterRef,
  onOpenActionMenu,
  onReply,
  onForward,
  onCopy,
  onShowInfo,
  onToggleStar,
  onTogglePin,
  onEdit,
  onDelete,
  onReact,
  onVotePoll,
  onRetryPending,
  onOpenTikTokTab,
  onOpenMarketplaceProduct,
  onToggleVoicePlayback,
  onMarkManuallyDownloaded,
  onRevealHiddenMedia,
  onOpenLightbox,
  onOpenLocationModal,
  onOpenSenderProfile,
  onScrollToReply,
  onRestrictedAction,
  chatCustomization,
  translatorAllowed = false,
  preferredLanguage = 'en',
  voiceToTextAllowed = false,
  memoryLaneAllowed = false,
  isBookmarked = false,
  onToggleBookmark,
  onRsvpEvent,
  isOfficialSender = false,
  officialAdminTitle: _officialAdminTitle = 'OFFICIAL NEXUS ADMIN',
  nicknamesMap,
  hologramEnabled = false,
  isSelectionMode = false,
  isSelected = false,
  onToggleSelect,
  onEnterSelectionMode,
  onOpenMoreReactionPicker,
  doubleTapReactionEmoji = '❤️',
  onReportMessage,
  peerVerified: _peerVerified = false,
  peerVerifiedMap,
  onViewReactions,
}) => {
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{
    left?: number;
    right?: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
    origin: string;
  } | null>(null);
  const [isPressingHold, setIsPressingHold] = useState(false);
  const [translationState, setTranslationState] = useState<{
    translatedText: string;
    detectedSourceLang: string;
    targetLang: string;
  } | null>(null);
  const [showTranslation, setShowTranslation] = useState(true);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState<{
    text: string;
    detectedLanguage: string;
  } | null>(() => getCachedVoiceTranscript(msg.id));
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [transcriptError, setTranscriptError] = useState('');
  const [reminderSaved, setReminderSaved] = useState(false);
  const [revealToxicMsg, setRevealToxicMsg] = useState(false);

  const [aiHarassmentVerdict, setAiHarassmentVerdict] = useState<HarassmentAnalysisResult | null>(null);

  const shieldEnabled = appSettings.privacy.aiHarassmentShieldEnabled !== false;
  const localToxicity = useMemo(() => {
    if (!shieldEnabled || msg.isMe || msg.deletedForAll || !msg.text) {
      return { flagged: false, category: 'clean' as const, score: 0, label: '' };
    }
    return analyzeMessageToxicity(msg.text);
  }, [shieldEnabled, msg.isMe, msg.deletedForAll, msg.text]);

  useEffect(() => {
    if (!shieldEnabled || msg.isMe || msg.deletedForAll || !msg.text) {
      setAiHarassmentVerdict(null);
      return;
    }
    const trimmed = msg.text.trim();
    if (trimmed.length < 4) return;
    const isFresh =
      typeof msg.createdAtMs === 'number' &&
      Date.now() - msg.createdAtMs < 2 * 60 * 1000;
    if (!localToxicity.flagged && !isFresh) return;

    let cancelled = false;
    void analyzeReceivedMessageWithAi({
      messageId: msg.id,
      chatId: conversationId,
      text: trimmed,
    }).then((res) => {
      if (!cancelled && res && res.detectionSource === 'gemini_ai') {
        setAiHarassmentVerdict(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [shieldEnabled, msg.id, msg.isMe, msg.deletedForAll, msg.text, msg.createdAtMs, conversationId, localToxicity.flagged]);

  const toxicityCheck = useMemo(() => {
    if (!shieldEnabled || msg.isMe || msg.deletedForAll || !msg.text) {
      return { flagged: false, category: 'clean' as const, score: 0, label: '' };
    }
    if (aiHarassmentVerdict && aiHarassmentVerdict.detectionSource === 'gemini_ai') {
      if (!aiHarassmentVerdict.flagged || aiHarassmentVerdict.isFriendlyJokeOrBenign) {
        return { flagged: false, category: 'clean' as const, score: aiHarassmentVerdict.confidence, label: '' };
      }
      return {
        flagged: true,
        category: aiHarassmentVerdict.category,
        score: aiHarassmentVerdict.confidence,
        label: `AI (${aiHarassmentVerdict.language.toUpperCase()} · ${aiHarassmentVerdict.confidence}%): ${aiHarassmentVerdict.explanation}`,
      };
    }
    return localToxicity;
  }, [shieldEnabled, msg.isMe, msg.deletedForAll, msg.text, aiHarassmentVerdict, localToxicity]);

  const handleRunTranslate = async () => {
    if (!msg.text?.trim() || translating) return;
    setTranslating(true);
    setTranslateError('');
    try {
      const targetLang = preferredLanguage || 'en';
      const targetLabel =
        TRANSLATION_LANGUAGES.find((l) => l.code === targetLang)?.label || targetLang;
      const res = await translateMessageText({
        cacheKey: msg.id,
        text: msg.text,
        targetLang: targetLabel,
      });
      setTranslationState({ ...res, targetLang: targetLabel });
      setShowTranslation(true);
    } catch (err) {
      setTranslateError(err instanceof Error ? err.message : 'Unable to translate.');
    } finally {
      setTranslating(false);
    }
  };

  const handleRunTranscribe = async () => {
    if (!msg.mediaUrl || transcribing) return;
    setTranscribing(true);
    setTranscriptError('');
    try {
      const res = await transcribeVoiceAudio({
        messageId: msg.id,
        mediaUrl: msg.mediaUrl,
        mimeType: msg.mimeType,
      });
      setVoiceTranscript(res);
      setTranscriptOpen(true);
    } catch (err) {
      setTranscriptError(err instanceof Error ? err.message : 'Voice transcription failed.');
    } finally {
      setTranscribing(false);
    }
  };

  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const senderHoldTimerRef = useRef<number | null>(null);
  const suppressSenderClickRef = useRef(false);
  const pointerHoldRef = useRef<{
    timer: number | null;
    startX: number;
    startY: number;
    suppressClick: boolean;
  }>({
    timer: null,
    startX: 0,
    startY: 0,
    suppressClick: false,
  });
  const touchStateRef = useRef<{
    startX: number;
    startY: number;
    timer: number | null;
    triggeredReply: boolean;
    verticalScrollLock: boolean;
    horizontalActive: boolean;
    suppressClickUntil: number;
  }>({
    startX: 0,
    startY: 0,
    timer: null,
    triggeredReply: false,
    verticalScrollLock: false,
    horizontalActive: false,
    suppressClickUntil: 0,
  });

  const triggerHapticPulse = () => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(18);
      }
    } catch {
      // haptic feedback optional
    }
  };

  const {
    onBackdropPointerDown,
    onBackdropPointerMove,
    onBackdropPointerCancel,
    onBackdropClick,
    onBackdropContextMenu,
  } = useSafeBackdropDismiss(isActionOpen, () => onOpenActionMenu(null), 320);

  useEffect(() => {
    if (!isPressingHold || typeof window === 'undefined') return;
    const cancelHold = () => {
      setIsPressingHold(false);
      if (pointerHoldRef.current.timer) {
        window.clearTimeout(pointerHoldRef.current.timer);
        pointerHoldRef.current.timer = null;
      }
    };
    window.addEventListener('pointerup', cancelHold);
    window.addEventListener('blur', cancelHold);
    return () => {
      window.removeEventListener('pointerup', cancelHold);
      window.removeEventListener('blur', cancelHold);
    };
  }, [isPressingHold]);

  useEffect(() => {
    if (!isActionOpen || !bubbleRef.current || typeof window === 'undefined') {
      setMenuPosition(null);
      return;
    }
    const computePosition = () => {
      const el = bubbleRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pad = 12;
      const pillReserve = !msg.deletedForAll && reactionAllowed ? 58 : 0;

      // Align container to bubble's right edge (outgoing) or left edge (incoming), clamped inside viewport
      const maxWidth = Math.min(324, vw - pad * 2);
      const useRightAlign = msg.isMe;
      let left: number | undefined;
      let right: number | undefined;
      if (useRightAlign) {
        right = Math.max(pad, Math.min(vw - rect.right, vw - maxWidth - pad));
      } else {
        left = Math.max(pad, Math.min(rect.left, vw - maxWidth - pad));
      }

      const spaceBelow = vh - rect.bottom - pad;
      const spaceAbove = rect.top - pad;
      const openUpward = spaceBelow < 240 + pillReserve && spaceAbove > spaceBelow;

      if (openUpward) {
        const bottom = Math.max(pad, Math.min(vh - rect.top + 8, vh - 180));
        const availableAbove = Math.max(180, vh - bottom - pad);
        setMenuPosition({
          left,
          right,
          bottom,
          maxHeight: Math.max(150, Math.min(360, availableAbove - pillReserve)),
          origin: useRightAlign ? 'origin-bottom-right' : 'origin-bottom-left',
        });
      } else if (spaceBelow < 160 && spaceAbove < 160) {
        const top = Math.max(pad, Math.round(vh * 0.16));
        const availableBelow = Math.max(180, vh - top - pad);
        setMenuPosition({
          left,
          right,
          top,
          maxHeight: Math.max(150, Math.min(360, availableBelow - pillReserve)),
          origin: 'origin-center',
        });
      } else {
        const top = Math.max(pad, Math.min(rect.top, vh - 220 - pillReserve));
        const availableBelow = Math.max(180, vh - top - pad);
        setMenuPosition({
          left,
          right,
          top,
          maxHeight: Math.max(150, Math.min(360, availableBelow - pillReserve)),
          origin: useRightAlign ? 'origin-top-right' : 'origin-top-left',
        });
      }
    };
    computePosition();
    window.addEventListener('resize', computePosition);
    return () => window.removeEventListener('resize', computePosition);
  }, [isActionOpen, msg.isMe, msg.deletedForAll, reactionAllowed]);

  const reactionEntries = useMemo(
    () =>
      Object.entries(msg.reactions || {}).filter(
        ([, uids]) => Array.isArray(uids) && uids.length > 0
      ),
    [msg.reactions]
  );

  const totalPollVotes = useMemo(
    () =>
      msg.pollData
        ? msg.pollData.options.reduce((sum, opt) => sum + (opt.votes?.length || 0), 0)
        : 0,
    [msg.pollData]
  );

  const isPlainTextMsg =
    !msg.deletedForAll &&
    (msg.type === 'text' || !msg.type) &&
    Boolean(msg.text) &&
    !msg.forwarded &&
    !msg.replyTo;

  const emojiAnalysis = useMemo(() => {
    if (msg.deletedForAll || !msg.text || (msg.type && msg.type !== 'text')) {
      return { isEmojiOnly: false, emojiCount: 0, emojis: [] };
    }
    return analyzeEmojiMessage(msg.text);
  }, [msg.deletedForAll, msg.text, msg.type]);

  // Render inline text with 28-32px color emojis while preserving @mentions
  const renderRichText = (text: string, isMeBubble: boolean) => {
    const segments = splitTextAroundEmojis(text);
    return segments.map((seg, idx) => {
      if (seg.kind === 'emoji') {
        const animCls = getEmojiAnimationClass(seg.value, false);
        return (
          <span
            key={`em_${idx}`}
            style={{ fontFamily: EMOJI_FONT_STACK }}
            className={`chat-inline-emoji inline-block align-middle mx-[1px] select-text ${animCls}`}
          >
            {seg.value}
          </span>
        );
      }
      return (
        <React.Fragment key={`tx_${idx}`}>
          {renderTextWithMentions(seg.value, isMeBubble)}
        </React.Fragment>
      );
    });
  };

  const renderEmojiOnlyContent = () => {
    const isFresh = animType !== 'none';
    const count = emojiAnalysis.emojiCount;
    const sizeCls =
      count === 1
        ? 'text-[52px] sm:text-[56px]'
        : count === 2
          ? 'text-[44px] sm:text-[48px]'
          : count === 3
            ? 'text-[40px] sm:text-[44px]'
            : count === 4
              ? 'text-[34px] sm:text-[36px]'
              : count === 5
                ? 'text-[28px] sm:text-[32px]'
                : 'text-[24px] sm:text-[26px]';
    return (
      <div
        className={`flex flex-wrap items-center gap-1.5 py-0.5 ${
          isPlainTextMsg ? 'px-0.5' : 'pr-3'
        } select-text`}
        style={{ fontFamily: EMOJI_FONT_STACK }}
      >
        {emojiAnalysis.emojis.map((em, idx) => {
          const animCls = getEmojiAnimationClass(em, isFresh);
          return (
            <span
              key={`big_${idx}`}
              className={`inline-block ${sizeCls} leading-[1.12] ${animCls}`}
            >
              {em}
            </span>
          );
        })}
      </div>
    );
  };

  const entryAnimClass =
    animType === 'send'
      ? 'animate-msg-send'
      : animType === 'receive'
        ? 'animate-whatsapp-in'
        : '';

  const cornerStyle = chatCustomization?.cornerStyle || 'rounded';
  const baseRadius =
    cornerStyle === 'sharp'
      ? 'rounded-lg'
      : cornerStyle === 'soft'
        ? 'rounded-2xl'
        : 'rounded-[12px]';
  const cornerClass = msg.isMe
    ? isFirstInRun
      ? `${baseRadius} rounded-tr-[2px] whatsapp-tail-out`
      : baseRadius
    : isFirstInRun
      ? `${baseRadius} rounded-tl-[2px] whatsapp-tail-in`
      : baseRadius;

  const customBubbleColors = useMemo(() => {
    const resolved = resolveChatThemeAppearance(chatCustomization);
    const bgHex = msg.isMe ? resolved.sentBubbleColor : resolved.receivedBubbleColor;
    if (!bgHex) return { bgHex: undefined, isLightBg: undefined };
    const clean = bgHex.replace('#', '');
    if (clean.length === 6) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return { bgHex, isLightBg: lum > 0.62 };
    }
    return { bgHex, isLightBg: undefined };
  }, [chatCustomization, msg.isMe]);

  const bubbleStyleMode = chatCustomization?.bubbleStyle || 'classic';
  const bubbleSurfaceClass =
    bubbleStyleMode === 'glass'
      ? 'border border-slate-300/35 dark:border-white/12 shadow-[0_1px_1px_rgba(0,0,0,0.16)]'
      : bubbleStyleMode === 'pill'
        ? 'rounded-[20px] shadow-sm'
        : bubbleStyleMode === 'minimal'
          ? 'shadow-none border border-slate-200/40 dark:border-white/10'
          : 'shadow-[0_1px_1px_rgba(0,0,0,0.18)]';

  const useInlineTextMeta = Boolean(
    !msg.deletedForAll &&
      (!msg.type || msg.type === 'text') &&
      msg.text &&
      !emojiAnalysis.isEmojiOnly &&
      !translationState &&
      !translating &&
      !translateError
  );

  const renderMetaContent = (inline = false) => (
    <span
      className={`inline-flex items-center justify-end gap-1 select-none ${
        inline
          ? 'float-right ml-2.5 mt-[5px] -mb-[1px] align-bottom'
          : 'flex mt-1 -mb-0.5'
      }`}
    >
      {isCopiedToast && (
        <span className="text-[10px] text-[#25D366] font-semibold mr-0.5">Copied</span>
      )}
      {msg.edited && !msg.deletedForAll && (
        <span
          className={`text-[10px] ${
            msg.isMe
              ? 'text-slate-600/80 dark:text-[#E9EDEF]/60'
              : 'text-slate-500 dark:text-[#8696A0]'
          }`}
        >
          edited
        </span>
      )}
      {msg.starred && <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400" />}
      <span
        className={`text-[10.5px] leading-none tabular-nums ${
          msg.isMe
            ? 'text-slate-600/85 dark:text-[#E9EDEF]/65'
            : 'text-slate-500 dark:text-[#8696A0]'
        }`}
      >
        {msg.timestamp}
      </span>
      {msg.isMe &&
        (msg.failed || msg.syncStatus === 'failed' ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRetryPending?.(msg);
            }}
            title="Failed — tap to retry sending"
            className="inline-flex items-center gap-0.5 text-[10px] text-rose-400 hover:underline"
          >
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        ) : msg.pending || msg.syncStatus === 'pending' || msg.syncStatus === 'sending' ? (
          <span
            title={msg.syncStatus === 'sending' ? 'Sending...' : 'Pending offline queue'}
            className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 dark:text-[#E9EDEF]/60"
          >
            <Clock
              className="w-3 h-3 animate-pulse"
              aria-label={msg.syncStatus === 'sending' ? 'Sending' : 'Pending'}
            />
          </span>
        ) : msg.status === 'read' && effectiveReadReceipts ? (
          <CheckCheck
            key="read"
            className="w-[15px] h-[15px] text-[#53BDEB] animate-status-tick transition-colors duration-200"
            aria-label="Read"
          />
        ) : msg.status === 'delivered' || msg.status === 'read' ? (
          <CheckCheck
            key="delivered"
            className="w-[15px] h-[15px] text-slate-500 dark:text-[#E9EDEF]/65 animate-status-tick transition-colors duration-200"
            aria-label="Delivered"
          />
        ) : (
          <Check
            key="sent"
            className="w-[15px] h-[15px] text-slate-500 dark:text-[#E9EDEF]/65 animate-status-tick transition-colors duration-200"
            aria-label="Sent"
          />
        ))}
    </span>
  );

  return (
    <div
      ref={(el) => onRegisterRef(msg.id, el)}
      onClick={(e) => {
        if (!isSelectionMode || !onToggleSelect) return;
        e.stopPropagation();
        onToggleSelect(msg.id);
      }}
      className={`cwf-msg-row-cv touch-pan-y flex items-center gap-2 rounded-lg px-1 transition-colors duration-150 ${
        isSelectionMode ? 'cursor-pointer select-none py-0.5' : ''
      } ${
        isSelected
          ? 'bg-[#00A884]/15 dark:bg-[#25D366]/16'
          : ''
      } ${isLastInRun ? 'mb-1.5' : 'mb-[2px]'}`}
    >
      {isSelectionMode && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect?.(msg.id);
          }}
          aria-label={isSelected ? 'Deselect message' : 'Select message'}
          aria-pressed={isSelected}
          className={`shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all duration-150 ${
            isSelected
              ? 'bg-[#25D366] border-[#25D366] text-[#0B141A] scale-105 shadow-xs'
              : 'border-slate-400/75 dark:border-[#8696A0]/80 bg-white/40 dark:bg-[#111B21]/60'
          }`}
        >
          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
        </button>
      )}
      <div className={`flex-1 min-w-0 flex flex-col ${msg.isMe ? 'items-end' : 'items-start'}`}>
      <div
        ref={bubbleRef}
        data-no-ripple="true"
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsPressingHold(false);
          if (pointerHoldRef.current.timer) {
            window.clearTimeout(pointerHoldRef.current.timer);
            pointerHoldRef.current.timer = null;
          }
          if (touchStateRef.current.timer) {
            window.clearTimeout(touchStateRef.current.timer);
            touchStateRef.current.timer = null;
          }
          try {
            window.getSelection()?.removeAllRanges?.();
          } catch {
            // ignore
          }
          triggerHapticPulse();
          if (isSelectionMode && onToggleSelect) {
            onToggleSelect(msg.id);
          } else {
            onOpenActionMenu(msg.id);
          }
        }}
        onClickCapture={(e) => {
          if (isSelectionMode && onToggleSelect) {
            e.preventDefault();
            e.stopPropagation();
            onToggleSelect(msg.id);
            return;
          }
          if (pointerHoldRef.current.suppressClick || touchStateRef.current.suppressClickUntil > Date.now()) {
            pointerHoldRef.current.suppressClick = false;
            touchStateRef.current.suppressClickUntil = 0;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onPointerDown={(e) => {
          if (isActionOpen) return;
          if (e.pointerType === 'touch') return;
          if (e.button !== 0) return;
          const targetEl = e.target as HTMLElement | null;
          if (targetEl?.closest('input, select, textarea, [data-no-hold="true"]')) return;
          if (targetEl?.closest('button, a') && !targetEl.closest('[data-allow-bubble-hold="true"]')) return;
          if (pointerHoldRef.current.timer) {
            window.clearTimeout(pointerHoldRef.current.timer);
          }
          pointerHoldRef.current.startX = e.clientX;
          pointerHoldRef.current.startY = e.clientY;
          pointerHoldRef.current.suppressClick = false;
          setIsPressingHold(true);
          pointerHoldRef.current.timer = window.setTimeout(() => {
            pointerHoldRef.current.timer = null;
            pointerHoldRef.current.suppressClick = true;
            touchStateRef.current.suppressClickUntil = Date.now() + 700;
            setIsPressingHold(false);
            try {
              window.getSelection()?.removeAllRanges?.();
            } catch {
              // ignore selection clear errors
            }
            triggerHapticPulse();
            if (isSelectionMode && onToggleSelect) {
              onToggleSelect(msg.id);
            } else {
              onOpenActionMenu(msg.id);
            }
          }, 380);
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch' || !pointerHoldRef.current.timer) return;
          const dx = Math.abs(e.clientX - pointerHoldRef.current.startX);
          const dy = Math.abs(e.clientY - pointerHoldRef.current.startY);
          if (dx > 14 || dy > 14) {
            window.clearTimeout(pointerHoldRef.current.timer);
            pointerHoldRef.current.timer = null;
            setIsPressingHold(false);
          }
        }}
        onPointerUp={() => {
          setIsPressingHold(false);
          if (pointerHoldRef.current.timer) {
            window.clearTimeout(pointerHoldRef.current.timer);
            pointerHoldRef.current.timer = null;
          }
        }}
        onPointerCancel={() => {
          setIsPressingHold(false);
          if (pointerHoldRef.current.timer) {
            window.clearTimeout(pointerHoldRef.current.timer);
            pointerHoldRef.current.timer = null;
          }
        }}
        onTouchStart={(e) => {
          if (isActionOpen) return;
          const touch = e.touches[0];
          if (!touch) return;
          const targetEl = e.target as HTMLElement | null;
          if (targetEl?.closest('input, select, textarea, [data-no-hold="true"]')) return;
          if (targetEl?.closest('button, a') && !targetEl.closest('[data-allow-bubble-hold="true"]')) return;
          if (touchStateRef.current.timer) {
            window.clearTimeout(touchStateRef.current.timer);
          }
          setIsPressingHold(true);
          touchStateRef.current = {
            startX: touch.clientX,
            startY: touch.clientY,
            triggeredReply: false,
            verticalScrollLock: false,
            horizontalActive: false,
            suppressClickUntil: 0,
            timer: window.setTimeout(() => {
              touchStateRef.current.timer = null;
              touchStateRef.current.suppressClickUntil = Date.now() + 700;
              setIsPressingHold(false);
              try {
                window.getSelection()?.removeAllRanges?.();
              } catch {
                // ignore selection clear errors
              }
              triggerHapticPulse();
              if (isSelectionMode && onToggleSelect) {
                onToggleSelect(msg.id);
              } else {
                onOpenActionMenu(msg.id);
              }
            }, 380),
          };
        }}
        onTouchMove={(e) => {
          const touch = e.touches[0];
          const state = touchStateRef.current;
          if (!touch) return;
          const dx = touch.clientX - state.startX;
          const dy = touch.clientY - state.startY;
          if (Math.abs(dx) > 14 || Math.abs(dy) > 14) {
            setIsPressingHold(false);
            if (state.timer) {
              window.clearTimeout(state.timer);
              state.timer = null;
            }
          }
          if (isSelectionMode) return;
          if (!state.horizontalActive) {
            if (Math.abs(dy) > 8 && Math.abs(dx) < Math.abs(dy)) {
              state.verticalScrollLock = true;
            }
          }
          if (state.verticalScrollLock) return;
          if (dx > 12 && Math.abs(dy) < 28 && !msg.deletedForAll) {
            state.horizontalActive = true;
            const clamped = Math.min(56, dx - 12);
            if (bubbleRef.current) {
              bubbleRef.current.style.transition = 'none';
              bubbleRef.current.style.transform = `translate3d(${clamped}px, 0, 0)`;
            }
            if (clamped >= 44 && !state.triggeredReply) {
              state.triggeredReply = true;
              triggerHapticPulse();
              onReply(msg);
            }
          }
        }}
        onTouchEnd={() => {
          setIsPressingHold(false);
          if (touchStateRef.current.timer) {
            window.clearTimeout(touchStateRef.current.timer);
            touchStateRef.current.timer = null;
          }
          touchStateRef.current.verticalScrollLock = false;
          touchStateRef.current.horizontalActive = false;
          if (bubbleRef.current) {
            bubbleRef.current.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
            bubbleRef.current.style.transform = '';
          }
        }}
        onTouchCancel={() => {
          setIsPressingHold(false);
          if (touchStateRef.current.timer) {
            window.clearTimeout(touchStateRef.current.timer);
            touchStateRef.current.timer = null;
          }
          touchStateRef.current.verticalScrollLock = false;
          touchStateRef.current.horizontalActive = false;
          if (bubbleRef.current) {
            bubbleRef.current.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
            bubbleRef.current.style.transform = '';
          }
        }}
        onDoubleClick={() => {
          if (isSelectionMode || msg.deletedForAll) return;
          if (!doubleTapReactionEmoji || doubleTapReactionEmoji === '★') {
            onToggleStar(msg.id);
            return;
          }
          if (!reactionAllowed) {
            onRestrictedAction('Reactions are disabled by admin.');
            return;
          }
          onReact(msg.id, doubleTapReactionEmoji);
        }}
        style={{
          WebkitTouchCallout: 'none',
          ...(customBubbleColors.bgHex
            ? {
                backgroundColor:
                  bubbleStyleMode === 'glass'
                    ? `${customBubbleColors.bgHex}CC`
                    : customBubbleColors.bgHex,
                color:
                  customBubbleColors.isLightBg !== undefined
                    ? customBubbleColors.isLightBg
                      ? '#0F172A'
                      : '#E9EDEF'
                    : undefined,
              }
            : undefined),
        }}
        className={`${entryAnimClass} chat-message-bubble group relative max-w-[84%] sm:max-w-[66%] min-w-[74px] ${cornerClass} ${
          emojiAnalysis.isEmojiOnly && isPlainTextMsg
            ? 'px-2.5 py-1.5 bg-[#D9FDD3]/95 dark:bg-[#005C4B]/95'
            : appSettings.appearance.compactDensity
              ? 'px-2.5 py-[5px]'
              : 'px-3 py-[6px]'
        } ${bubbleSurfaceClass} transition-[box-shadow,background-color,transform] duration-150 ${
          isPressingHold ? 'scale-[0.985] select-none' : isActionOpen ? 'select-none' : ''
        } ${
          isActionOpen
            ? 'ring-2 ring-[#25D366]/75 shadow-lg z-30'
            : isSelected
              ? 'ring-2 ring-[#25D366]/70'
              : isMatched
                ? 'ring-2 ring-[#25D366]'
                : !msg.isMe && !msg.deletedForAll && isMentionHighlighted
                  ? 'ring-1 ring-[#25D366]/65'
                  : ''
        } ${
          !customBubbleColors.bgHex
            ? !(emojiAnalysis.isEmojiOnly && isPlainTextMsg)
              ? msg.isMe
                ? 'bg-[#D9FDD3] dark:bg-[#005C4B] text-slate-900 dark:text-[#E9EDEF]'
                : 'bg-white dark:bg-[#202C33] text-slate-900 dark:text-[#E9EDEF]'
              : msg.isMe
                ? 'text-slate-900 dark:text-[#E9EDEF]'
                : 'bg-white/90 dark:bg-[#202C33]/90 text-slate-900 dark:text-[#E9EDEF]'
            : ''
        } ${
          hologramEnabled && !msg.deletedForAll
            ? 'ring-1 ring-cyan-400/50'
            : ''
        }`}
      >
        {/* Subtle WhatsApp-style Hover Action Chevron */}
        {!isSelectionMode && (
          <button
            type="button"
            data-no-hold="true"
            data-no-ripple="true"
            data-no-sink="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenActionMenu(isActionOpen ? null : msg.id);
            }}
            aria-label="Message actions"
            className={`absolute top-1 right-1 w-6 h-6 rounded-full ${
              msg.isMe
                ? 'bg-[#D9FDD3]/90 dark:bg-[#005C4B]/90'
                : 'bg-white/90 dark:bg-[#202C33]/90'
            } text-slate-600 dark:text-[#AEBAC1] ${
              isActionOpen
                ? 'opacity-100 pointer-events-auto'
                : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus:opacity-100 focus:pointer-events-auto'
            } flex items-center justify-center transition-opacity duration-150 z-10`}
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        )}

        {msg.forwarded && (
          <p className="text-[11px] italic text-slate-500 dark:text-[#8696A0] flex items-center gap-1 mb-0.5">
            <CornerUpRight className="w-3 h-3" />
            <span>Forwarded</span>
          </p>
        )}

        {msg.aiAutoReply && !msg.deletedForAll && (
          <p className="text-[10.5px] font-medium text-slate-500 dark:text-[#8696A0] mb-0.5 leading-tight">
            {msg.assistantLabel ? `${msg.assistantLabel} · Auto-reply` : 'Auto-reply'}
          </p>
        )}

        {!msg.isMe &&
          isGroup &&
          isFirstInRun &&
          msg.senderName &&
          (() => {
            const matchedMember = members?.find((m) => m.uid === msg.senderId);
            const isMemberVerified = Boolean(
              (msg.senderId && peerVerifiedMap?.[msg.senderId]) || matchedMember?.verified
            );
            const senderMember: GroupMemberInfo = matchedMember
              ? { ...matchedMember, verified: isMemberVerified }
              : {
                  uid: msg.senderId || '',
                  fullName: msg.senderName,
                  username: `@${msg.senderName.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
                  avatarColor: '#25D366',
                  verified: isMemberVerified,
                  isAdmin: false,
                };
            return (
              <button
                type="button"
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (senderMember.uid) onOpenSenderProfile(senderMember);
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  suppressSenderClickRef.current = false;
                  if (senderHoldTimerRef.current) window.clearTimeout(senderHoldTimerRef.current);
                  if (!senderMember.uid) return;
                  senderHoldTimerRef.current = window.setTimeout(() => {
                    suppressSenderClickRef.current = true;
                    senderHoldTimerRef.current = null;
                    onOpenSenderProfile(senderMember);
                  }, 420);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  if (senderHoldTimerRef.current) {
                    window.clearTimeout(senderHoldTimerRef.current);
                    senderHoldTimerRef.current = null;
                  }
                }}
                onPointerCancel={() => {
                  if (senderHoldTimerRef.current) {
                    window.clearTimeout(senderHoldTimerRef.current);
                    senderHoldTimerRef.current = null;
                  }
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressSenderClickRef.current) {
                    suppressSenderClickRef.current = false;
                    return;
                  }
                  if (senderMember.uid) onOpenSenderProfile(senderMember);
                }}
                className="text-[12.5px] font-semibold text-[#00A884] dark:text-[#25D366] mb-0.5 flex items-center gap-1 hover:underline select-none text-left leading-tight"
              >
                <span className="truncate">
                  {resolveDisplayNameWithNickname(msg.senderId, msg.senderName, nicknamesMap).displayName}
                </span>
                {isOfficialSender ? (
                  <OfficialGreenShieldBadge size="xs" />
                ) : (
                  isMemberVerified && <VerifiedBadge size="xs" />
                )}
              </button>
            );
          })()}

        {/* WhatsApp-Style Quoted Reply Reference */}
        {msg.replyTo && !msg.deletedForAll && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (msg.replyTo) onScrollToReply(msg.replyTo.id);
            }}
            className="animate-reply-slide w-full mb-1.5 rounded-lg overflow-hidden flex items-stretch bg-black/[0.07] dark:bg-black/25 hover:bg-black/[0.11] dark:hover:bg-black/35 transition-colors text-left"
          >
            <span
              className={`w-[3.5px] shrink-0 ${
                msg.replyTo.senderId === currentUid ? 'bg-[#06CF9C]' : 'bg-[#53BDEB]'
              }`}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 px-2.5 py-1.5">
              <span
                className={`block text-[11.5px] font-semibold truncate leading-tight ${
                  msg.replyTo.senderId === currentUid
                    ? 'text-[#008069] dark:text-[#06CF9C]'
                    : 'text-[#0284C7] dark:text-[#53BDEB]'
                }`}
              >
                {msg.replyTo.senderId === currentUid
                  ? 'You'
                  : resolveDisplayNameWithNickname(
                      msg.replyTo.senderId,
                      msg.replyTo.senderName,
                      nicknamesMap
                    ).displayName}
              </span>
              <span className="block text-[12px] text-slate-600 dark:text-[#AEBAC1] line-clamp-2 mt-0.5 leading-snug">
                {msg.replyTo.text || msg.replyTo.type}
              </span>
            </span>
          </button>
        )}

        {/* Message Content by Type */}
        {msg.deletedForAll ? (
          <p className="text-[14px] italic text-slate-500 dark:text-[#8696A0] pr-4">
            This message was deleted
          </p>
        ) : (
          <>
            {msg.type === 'tiktok_share' && (
              <button
                type="button"
                onClick={onOpenTikTokTab}
                className="w-full mb-2 p-2.5 rounded-xl bg-black/10 dark:bg-[#111B21]/70 border border-black/5 dark:border-white/10 flex items-center gap-3 text-left hover:bg-black/15 dark:hover:bg-[#111B21] transition-colors"
              >
                <div className="w-10 h-12 rounded-lg bg-[#25D366]/20 text-[#25D366] flex items-center justify-center shrink-0">
                  <Clapperboard className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold truncate">
                    {msg.sharedVideoTitle || 'Shared TikTok Reel'}
                  </p>
                  <p className="text-[11px] opacity-75 truncate mt-0.5">
                    {msg.sharedVideoCreator || '@creator'} · Tap to watch
                  </p>
                </div>
              </button>
            )}

            {msg.marketplaceProduct && (
              <div className="w-full min-w-[225px] max-w-[300px] mb-2 overflow-hidden rounded-xl border border-black/10 bg-white/85 dark:border-white/10 dark:bg-[#111B21]/85 shadow-sm">
                <div className="flex items-center gap-3 p-2.5">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-orange-50 dark:bg-[#1F2C33] flex items-center justify-center">
                    {msg.marketplaceProduct.image ? (
                      <img
                        src={msg.marketplaceProduct.image}
                        alt={msg.marketplaceProduct.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ShoppingBag className="h-6 w-6 text-[#F85606]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {msg.marketplaceProduct.storeName && (
                      <p className="truncate text-[10px] font-bold text-[#00A884] dark:text-[#25D366]">
                        {msg.marketplaceProduct.storeName}
                      </p>
                    )}
                    <p className="line-clamp-2 text-xs font-bold text-slate-900 dark:text-white leading-snug">
                      {msg.marketplaceProduct.name}
                    </p>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="text-xs font-extrabold text-[#F85606] tabular-nums">
                        ৳{Number(msg.marketplaceProduct.priceBdt || 0).toLocaleString()}
                      </span>
                      {msg.marketplaceProduct.originalPriceBdt &&
                        msg.marketplaceProduct.originalPriceBdt > msg.marketplaceProduct.priceBdt && (
                          <span className="text-[10px] line-through text-slate-400 tabular-nums">
                            ৳{Number(msg.marketplaceProduct.originalPriceBdt).toLocaleString()}
                          </span>
                        )}
                    </div>
                    <p className="mt-0.5 font-mono text-[9.5px] text-slate-400 truncate">
                      ID: {msg.marketplaceProduct.productId}
                    </p>
                  </div>
                </div>
                {onOpenMarketplaceProduct && msg.marketplaceProduct.productId && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenMarketplaceProduct(msg.marketplaceProduct!.productId);
                    }}
                    className="w-full border-t border-black/5 dark:border-white/10 bg-[#F85606]/10 hover:bg-[#F85606]/20 px-3 py-1.5 text-[11px] font-bold text-[#F85606] transition-colors"
                  >
                    View Product
                  </button>
                )}
              </div>
            )}

            {msg.type === 'poll' && msg.pollData && (() => {
              const isPollExpired = Boolean(
                msg.pollData.closed ||
                  (msg.pollData.expiresAtMs && Date.now() >= msg.pollData.expiresAtMs)
              );
              return (
              <div className="min-w-[235px] sm:min-w-[270px] space-y-2 py-0.5 pr-2">
                <div className="flex items-start gap-2">
                  <BarChart3 className="w-4 h-4 text-[#00A884] dark:text-[#25D366] shrink-0 mt-0.5" />
                  <p className="chat-selectable text-[14.5px] font-semibold leading-snug">
                    {msg.pollData.question}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#8696A0]">
                  <span>{msg.pollData.allowMultiple ? 'Select one or more' : 'Select one'}</span>
                  {msg.pollData.expiresAtMs ? (
                    <span className={isPollExpired ? 'text-rose-400 font-semibold' : ''}>
                      {isPollExpired
                        ? 'Poll closed'
                        : `Ends ${new Date(msg.pollData.expiresAtMs).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`}
                    </span>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  {msg.pollData.options.map((opt) => {
                    const votes = Array.isArray(opt.votes) ? opt.votes : [];
                    const votedByMe = votes.includes(currentUid);
                    const pct =
                      totalPollVotes > 0 ? Math.round((votes.length / totalPollVotes) * 100) : 0;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isPollExpired}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isPollExpired) return;
                          onVotePoll?.(msg.id, opt.id);
                        }}
                        className="w-full text-left rounded-xl bg-black/8 dark:bg-[#111B21]/60 p-2.5 hover:bg-black/12 dark:hover:bg-[#111B21]/80 disabled:opacity-70 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-2 font-medium">
                            <span
                              className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                votedByMe
                                  ? 'bg-[#25D366] border-[#25D366] text-[#0B141A]'
                                  : 'border-slate-400 dark:border-[#8696A0]'
                              }`}
                            >
                              {votedByMe && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </span>
                            <span>{opt.text}</span>
                          </span>
                          <span className="tabular-nums text-[11px] text-slate-500 dark:text-[#8696A0]">
                            {votes.length}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-[#25D366] transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                  {totalPollVotes} total vote{totalPollVotes === 1 ? '' : 's'}
                </p>
              </div>
              );
            })()}

            {msg.type === 'event' && msg.eventData && (() => {
              const ev = msg.eventData;
              const going = ev.rsvps?.going || [];
              const maybe = ev.rsvps?.maybe || [];
              const declined = ev.rsvps?.declined || [];
              const myChoice = going.includes(currentUid)
                ? 'going'
                : maybe.includes(currentUid)
                  ? 'maybe'
                  : declined.includes(currentUid)
                    ? 'declined'
                    : null;
              return (
                <div className="min-w-[235px] sm:min-w-[275px] space-y-2.5 py-0.5 pr-2">
                  <div className="flex items-start gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] flex items-center justify-center shrink-0">
                      <Calendar className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="chat-selectable text-[14.5px] font-semibold leading-snug">
                        {ev.title}
                      </p>
                      <p className="text-[11px] text-[#00A884] dark:text-[#25D366] font-medium mt-0.5 tabular-nums">
                        {new Date(ev.eventAtMs).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  </div>
                  {ev.location && (
                    <p className="text-xs text-slate-600 dark:text-[#8696A0] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{ev.location}</span>
                    </p>
                  )}
                  {ev.description && (
                    <p className="text-xs opacity-90 whitespace-pre-wrap break-words">{ev.description}</p>
                  )}
                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    {(
                      [
                        { id: 'going', label: 'Going', count: going.length },
                        { id: 'maybe', label: 'Maybe', count: maybe.length },
                        { id: 'declined', label: 'Decline', count: declined.length },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRsvpEvent?.(msg.id, opt.id);
                        }}
                        className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold border transition-colors ${
                          myChoice === opt.id
                            ? 'bg-[#25D366] border-[#25D366] text-[#0B141A]'
                            : 'bg-black/8 dark:bg-[#111B21]/60 border-transparent hover:border-[#25D366]/40'
                        }`}
                      >
                        {opt.label} ({opt.count})
                      </button>
                    ))}
                  </div>
                  {ev.eventAtMs > Date.now() && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setReminderSaved(true);
                        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
                          void Notification.requestPermission();
                        }
                        const delay = Math.max(1000, ev.eventAtMs - (ev.reminderMinutesBefore || 15) * 60000 - Date.now());
                        if (delay < 24 * 60 * 60 * 1000) {
                          window.setTimeout(() => {
                            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                              new Notification(`Event Reminder: ${ev.title}`, {
                                body: ev.location || 'Starting soon in your group chat',
                              });
                            }
                          }, delay);
                        }
                      }}
                      className="w-full py-1.5 rounded-xl bg-black/8 dark:bg-[#111B21]/60 text-[11px] font-medium flex items-center justify-center gap-1.5 text-[#00A884] dark:text-[#25D366]"
                    >
                      <BellRing className="w-3.5 h-3.5" />
                      <span>{reminderSaved ? 'Reminder armed for this event' : 'Remind me'}</span>
                    </button>
                  )}
                </div>
              );
            })()}

            {msg.type === 'location' && msg.locationData && (
              <div className="min-w-[230px] rounded-xl overflow-hidden bg-black/8 dark:bg-[#111B21]/70 border border-black/5 dark:border-white/10 mb-1">
                <div className="h-24 bg-gradient-to-br from-emerald-900/70 via-[#182229] to-teal-900/70 flex flex-col items-center justify-center px-3 text-center">
                  <div className="w-9 h-9 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center shadow-md mb-1">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-mono text-[#E9EDEF] tabular-nums">
                    {msg.locationData.lat.toFixed(5)}, {msg.locationData.lng.toFixed(5)}
                  </span>
                </div>
                <div className="p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="chat-selectable text-xs font-semibold truncate">
                      {msg.locationData.label}
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-[#8696A0]">
                      Shared location pin
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onOpenLocationModal && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenLocationModal(msg.locationData!);
                        }}
                        className="px-2.5 py-1 rounded-full bg-[#25D366] text-[#0B141A] text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                      >
                        <Navigation className="w-3 h-3" />
                        <span>Map</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCopy(msg);
                      }}
                      className="px-2 py-1 rounded-full bg-[#25D366]/20 text-[#00A884] dark:text-[#25D366] text-[11px] font-semibold shrink-0"
                    >
                      Copy
                    </button>
                  </div>
                </div>
              </div>
            )}

            {msg.type === 'image' && msg.mediaUrl && (
              <div className="mb-1.5">
                {!msg.isMe &&
                !shouldAutoDownloadMedia('image', appSettings.storage) &&
                !isManuallyDownloaded ? (
                  <button
                    type="button"
                    data-allow-bubble-hold="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMarkManuallyDownloaded(msg.id, msg.fileSize || 120000);
                    }}
                    className="w-56 p-3 rounded-xl bg-black/10 dark:bg-[#111B21]/75 border border-black/10 dark:border-white/10 flex items-center gap-2.5 text-left"
                  >
                    <Download className="w-4 h-4 text-[#25D366] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Tap to download photo</p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        {formatFileSize(msg.fileSize)}
                        {(appSettings.storage.dataSaverEnabled || appSettings.storage.loadMediaOnTapOnly) ? ' · Data Saver' : ''}
                      </p>
                    </div>
                  </button>
                ) : !msg.isMe &&
                  !appSettings.chats.mediaVisibility &&
                  !isHiddenMediaRevealed ? (
                  <button
                    type="button"
                    data-allow-bubble-hold="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRevealHiddenMedia(msg.id);
                    }}
                    className="w-56 p-3 rounded-xl bg-black/10 dark:bg-[#111B21]/75 border border-black/10 dark:border-white/10 flex items-center gap-2.5 text-left"
                  >
                    <ImageIcon className="w-4 h-4 text-[#8696A0] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Photo hidden (Media visibility off)</p>
                      <p className="text-[11px] text-[#00A884] dark:text-[#25D366]">Tap to view</p>
                    </div>
                  </button>
                ) : (
                  <img
                    src={msg.mediaUrl}
                    alt={msg.fileName || 'Shared image'}
                    loading="lazy"
                    draggable={false}
                    style={{ WebkitTouchCallout: 'none' }}
                    onLoad={() => setMediaLoaded(true)}
                    onClick={(e) => {
                      if (
                        pointerHoldRef.current.suppressClick ||
                        touchStateRef.current.suppressClickUntil > Date.now()
                      ) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      e.stopPropagation();
                      if (msg.mediaUrl) onOpenLightbox(msg.mediaUrl);
                    }}
                    className={`animate-media-reveal max-h-72 w-full rounded-xl object-cover cursor-pointer select-none bg-black/20 transition-opacity duration-300 ${
                      mediaLoaded ? 'opacity-100' : 'opacity-85'
                    }`}
                  />
                )}
              </div>
            )}

            {msg.type === 'video' && msg.mediaUrl && (
              <div className="mb-1.5">
                {!msg.isMe &&
                !shouldAutoDownloadMedia('video', appSettings.storage) &&
                !isManuallyDownloaded ? (
                  <button
                    type="button"
                    data-allow-bubble-hold="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMarkManuallyDownloaded(msg.id, msg.fileSize || 480000);
                    }}
                    className="w-56 p-3 rounded-xl bg-black/10 dark:bg-[#111B21]/75 border border-black/10 dark:border-white/10 flex items-center gap-2.5 text-left"
                  >
                    <Download className="w-4 h-4 text-[#25D366] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Tap to download video</p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        {formatFileSize(msg.fileSize)}
                        {(appSettings.storage.dataSaverEnabled || appSettings.storage.loadMediaOnTapOnly) ? ' · Data Saver' : ''}
                      </p>
                    </div>
                  </button>
                ) : !msg.isMe &&
                  !appSettings.chats.mediaVisibility &&
                  !isHiddenMediaRevealed ? (
                  <button
                    type="button"
                    data-allow-bubble-hold="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRevealHiddenMedia(msg.id);
                    }}
                    className="w-56 p-3 rounded-xl bg-black/10 dark:bg-[#111B21]/75 border border-black/10 dark:border-white/10 flex items-center gap-2.5 text-left"
                  >
                    <Play className="w-4 h-4 text-[#8696A0] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Video hidden (Media visibility off)</p>
                      <p className="text-[11px] text-[#00A884] dark:text-[#25D366]">Tap to view</p>
                    </div>
                  </button>
                ) : (
                  <video
                    src={msg.mediaUrl}
                    controls
                    preload="metadata"
                    className="animate-media-reveal max-h-72 w-full rounded-xl bg-black"
                  />
                )}
              </div>
            )}

            {msg.type === 'document' && (
              <a
                href={msg.mediaUrl || '#'}
                download={msg.fileName || 'document'}
                target="_blank"
                rel="noreferrer"
                data-allow-bubble-hold="true"
                onClick={() => {
                  onMarkManuallyDownloaded(msg.id, msg.fileSize || 64000);
                }}
                className="mb-1.5 p-2.5 rounded-xl bg-black/8 dark:bg-[#111B21]/70 border border-black/5 dark:border-white/10 flex items-center gap-3 hover:bg-black/15 transition-colors"
              >
                <div className="w-10 h-10 rounded-xl bg-[#25D366]/20 text-[#25D366] flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold truncate">{msg.fileName || 'Document'}</p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    {formatFileSize(msg.fileSize)}
                  </p>
                </div>
                <Download className="w-4 h-4 text-[#25D366] shrink-0" />
              </a>
            )}

            {msg.type === 'audio' && (
              <div className="mb-1.5 p-2.5 rounded-xl bg-black/8 dark:bg-[#111B21]/70 border border-black/5 dark:border-white/10 space-y-2 min-w-[230px]">
                {!msg.isMe &&
                !shouldAutoDownloadMedia('audio', appSettings.storage) &&
                !isManuallyDownloaded ? (
                  <button
                    type="button"
                    data-allow-bubble-hold="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMarkManuallyDownloaded(msg.id, msg.fileSize || 48000);
                    }}
                    className="w-full flex items-center gap-2.5 text-left"
                  >
                    <Download className="w-4 h-4 text-[#25D366] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">
                        Tap to download {msg.fileName || 'audio'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        {formatFileSize(msg.fileSize)}
                        {(appSettings.storage.dataSaverEnabled || appSettings.storage.loadMediaOnTapOnly) ? ' · Data Saver' : ''}
                      </p>
                    </div>
                  </button>
                ) : (
                  <>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        data-allow-bubble-hold="true"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleVoicePlayback(msg);
                        }}
                        aria-label={isPlayingAudio ? 'Pause audio' : 'Play audio'}
                        className="w-9 h-9 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center shrink-0 active:scale-90 transition-transform"
                      >
                        {isPlayingAudio ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold truncate">
                          {msg.fileName || 'Audio track'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                          {formatFileSize(msg.fileSize)}
                        </p>
                      </div>
                      {msg.mediaUrl && (
                        <a
                          href={msg.mediaUrl}
                          download={msg.fileName || 'audio'}
                          onClick={(e) => {
                            e.stopPropagation();
                            onMarkManuallyDownloaded(msg.id, msg.fileSize || 48000);
                          }}
                          aria-label="Download audio"
                          className="p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-[#25D366]"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                    {msg.mediaUrl && (
                      <audio controls preload="metadata" src={msg.mediaUrl} className="w-full h-8" />
                    )}
                    {voiceToTextAllowed && msg.mediaUrl && (
                      <div className="pt-1">
                        {voiceTranscript && transcriptOpen ? (
                          <div className="rounded-xl bg-black/10 dark:bg-[#0B141A]/75 p-2.5 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-[#00A884] dark:text-[#25D366]">
                              <span>Transcript ({voiceTranscript.detectedLanguage})</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setTranscriptOpen(false);
                                }}
                                className="hover:underline"
                              >
                                Hide
                              </button>
                            </div>
                            <p className="leading-relaxed whitespace-pre-wrap break-words">
                              {voiceTranscript.text}
                            </p>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={transcribing}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (voiceTranscript) {
                                setTranscriptOpen(true);
                              } else {
                                void handleRunTranscribe();
                              }
                            }}
                            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#00A884] dark:text-[#25D366] hover:underline disabled:opacity-60"
                          >
                            {transcribing ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <MessageSquareText className="w-3 h-3" />
                            )}
                            <span>
                              {transcribing
                                ? 'Transcribing...'
                                : voiceTranscript
                                  ? 'Show transcript'
                                  : 'Transcribe'}
                            </span>
                          </button>
                        )}
                        {transcriptError && (
                          <p className="text-[10px] text-rose-400 mt-1">{transcriptError}</p>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {msg.type === 'voice' ? (
              !msg.isMe &&
              !shouldAutoDownloadMedia('voice', appSettings.storage) &&
              !isManuallyDownloaded ? (
                <button
                  type="button"
                  data-allow-bubble-hold="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMarkManuallyDownloaded(msg.id, msg.fileSize || 24000);
                  }}
                  className="flex items-center gap-2.5 py-1.5 pr-3 min-w-[175px] max-w-full text-left"
                >
                  <Download className="w-4 h-4 text-[#25D366] shrink-0" />
                  <span className="text-xs font-semibold">
                    Download voice ({msg.duration || '0:05'})
                  </span>
                </button>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-3 py-1 pr-3 min-w-[175px] max-w-full">
                    <button
                      type="button"
                      data-allow-bubble-hold="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleVoicePlayback(msg);
                      }}
                      aria-label={isPlayingAudio ? 'Pause voice message' : 'Play voice message'}
                      className="w-9 h-9 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center shrink-0 active:scale-90 transition-transform"
                    >
                      {isPlayingAudio ? (
                        <Pause className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      )}
                    </button>
                    <div className="flex-1 flex items-center gap-1 h-7">
                      {[10, 18, 12, 22, 16, 24, 14, 20, 12, 16, 10, 14].map((h, idx) => (
                        <span
                          key={idx}
                          className={`w-1 rounded-full ${
                            isPlayingAudio
                              ? 'bg-[#25D366] animate-wave-bar'
                              : 'bg-slate-500/50 dark:bg-[#8696A0]/70'
                          }`}
                          style={{
                            height: `${h}px`,
                            animationDelay: isPlayingAudio ? `${idx * 65}ms` : undefined,
                          }}
                        />
                      ))}
                    </div>
                    <span className="text-[11px] font-mono tabular-nums opacity-75">
                      {msg.duration || '0:05'}
                    </span>
                  </div>
                  {voiceToTextAllowed && msg.mediaUrl && (
                    <div className="pt-0.5">
                      {voiceTranscript && transcriptOpen ? (
                        <div className="rounded-xl bg-black/10 dark:bg-[#0B141A]/70 p-2 text-xs space-y-1 max-w-[260px]">
                          <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-[#00A884] dark:text-[#25D366]">
                            <span>Transcript ({voiceTranscript.detectedLanguage})</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setTranscriptOpen(false);
                              }}
                              className="hover:underline"
                            >
                              Hide
                            </button>
                          </div>
                          <p className="leading-relaxed whitespace-pre-wrap break-words">
                            {voiceTranscript.text}
                          </p>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={transcribing}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (voiceTranscript) {
                              setTranscriptOpen(true);
                            } else {
                              void handleRunTranscribe();
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#00A884] dark:text-[#25D366] hover:underline disabled:opacity-60"
                        >
                          {transcribing ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <MessageSquareText className="w-3 h-3" />
                          )}
                          <span>
                            {transcribing
                              ? 'Transcribing...'
                              : voiceTranscript
                                ? 'Show transcript'
                                : 'Transcribe'}
                          </span>
                        </button>
                      )}
                      {transcriptError && (
                        <p className="text-[10px] text-rose-400 mt-0.5">{transcriptError}</p>
                      )}
                    </div>
                  )}
                </div>
              )
            ) : (
              msg.type !== 'poll' &&
              msg.type !== 'event' &&
              msg.type !== 'location' &&
              msg.text &&
              !(msg.type === 'image' && msg.text === 'Photo') &&
              !(msg.type === 'video' && msg.text === 'Video') &&
              !(msg.type === 'audio' && msg.text === msg.fileName) &&
              (emojiAnalysis.isEmojiOnly ? (
                renderEmojiOnlyContent()
              ) : toxicityCheck.flagged && !revealToxicMsg ? (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2.5 text-xs space-y-2 max-w-[280px]">
                  <div className="flex items-start gap-2 text-amber-700 dark:text-amber-300">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="min-w-0 leading-snug">
                      <p className="font-semibold">Hidden by AI Harassment Shield</p>
                      <p className="text-[11px] opacity-85 mt-0.5">{toxicityCheck.label}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRevealToxicMsg(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-900/10 dark:bg-white/10 hover:bg-slate-900/15 dark:hover:bg-white/15 text-[11px] font-semibold text-slate-800 dark:text-[#E9EDEF] transition-colors"
                    >
                      Show message
                    </button>
                    {onReportMessage && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onReportMessage(msg);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-[11px] font-semibold text-rose-600 dark:text-rose-300 transition-colors"
                      >
                        Report
                      </button>
                    )}
                  </div>
                  {useInlineTextMeta && renderMetaContent(true)}
                </div>
              ) : (
                <div className="flow-root">
                  {toxicityCheck.flagged && revealToxicMsg && (
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                      <span className="inline-flex items-center gap-1">
                        <ShieldAlert className="w-3 h-3" />
                        AI Shield warning · {toxicityCheck.label}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRevealToxicMsg(false);
                        }}
                        className="hover:underline"
                      >
                        Hide
                      </button>
                    </div>
                  )}
                  <p
                    className={`chat-selectable ${messageTextSizeClass} leading-[1.38] whitespace-pre-wrap break-words`}
                  >
                    {renderRichText(msg.text, msg.isMe)}
                    {useInlineTextMeta && renderMetaContent(true)}
                  </p>
                  {translationState && showTranslation && (
                    <div className="mt-1.5 pt-1.5 border-t border-black/10 dark:border-white/10 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-[#00A884] dark:text-[#25D366]">
                        <span>
                          Translated ({translationState.detectedSourceLang} → {translationState.targetLang})
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowTranslation(false);
                          }}
                          className="hover:underline"
                        >
                          Hide
                        </button>
                      </div>
                      <p className="leading-relaxed whitespace-pre-wrap break-words opacity-95">
                        {translationState.translatedText}
                      </p>
                    </div>
                  )}
                  {translating && (
                    <p className="mt-1 text-[11px] text-[#00A884] dark:text-[#25D366] flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Translating...</span>
                    </p>
                  )}
                  {translateError && (
                    <p className="mt-1 text-[10px] text-rose-400">{translateError}</p>
                  )}
                </div>
              ))
            )}
          </>
        )}

        {/* Meta Footer (Media / Polls / Translated / Deleted / Emoji-only) */}
        {!useInlineTextMeta && renderMetaContent(false)}

        {/* Floating Context Action Menu (Portaled above message stacking contexts) */}
        {isActionOpen &&
          menuPosition &&
          typeof document !== 'undefined' &&
          createPortal(
            <>
              <div
                data-no-ripple="true"
                onPointerDown={onBackdropPointerDown}
                onPointerMove={onBackdropPointerMove}
                onPointerCancel={onBackdropPointerCancel}
                onClick={onBackdropClick}
                onContextMenu={onBackdropContextMenu}
                className="fixed inset-0 z-[145] bg-black/15 dark:bg-black/35 backdrop-blur-[1px]"
                aria-hidden="true"
              />
              <div
                data-no-ripple="true"
                data-no-sink="true"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onMouseUp={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onTouchEnd={(e) => e.stopPropagation()}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  left: menuPosition.left !== undefined ? `${menuPosition.left}px` : undefined,
                  right: menuPosition.right !== undefined ? `${menuPosition.right}px` : undefined,
                  top: menuPosition.top !== undefined ? `${menuPosition.top}px` : undefined,
                  bottom: menuPosition.bottom !== undefined ? `${menuPosition.bottom}px` : undefined,
                }}
                className={`fixed z-[155] flex flex-col gap-2 max-w-[calc(100vw-24px)] ${
                  msg.isMe ? 'items-end' : 'items-start'
                }`}
              >
                {/* WhatsApp-Style Floating Emoji Reaction Pill Bar */}
                {!msg.deletedForAll && reactionAllowed && (
                  <div
                    role="toolbar"
                    aria-label="Quick emoji reactions"
                    className={`animate-react-pop ${menuPosition.origin} flex items-center gap-0.5 px-2 py-1.5 rounded-full bg-white dark:bg-[#233138] border border-slate-200 dark:border-[#2A3942] shadow-2xl max-w-[calc(100vw-24px)] overflow-x-auto no-scrollbar`}
                  >
                    {REACTION_EMOJIS.map((emoji, idx) => {
                      const isMyReaction = Boolean(msg.reactions?.[emoji]?.includes(currentUid));
                      return (
                        <button
                          key={emoji}
                          type="button"
                          aria-pressed={isMyReaction}
                          aria-label={isMyReaction ? `Remove ${emoji} reaction` : `React with ${emoji}`}
                          title={isMyReaction ? `Remove ${emoji}` : `React ${emoji}`}
                          onClick={() => {
                            onReact(msg.id, emoji);
                            onOpenActionMenu(null);
                          }}
                          style={{
                            fontFamily: EMOJI_FONT_STACK,
                            animationDelay: `${idx * 25}ms`,
                          }}
                          className={`animate-react-pop touch-manipulation w-9 h-9 rounded-full flex items-center justify-center text-[22px] leading-none transition-all duration-150 hover:scale-125 active:scale-90 shrink-0 ${
                            isMyReaction
                              ? 'bg-[#25D366]/20 ring-2 ring-[#25D366] scale-105'
                              : 'hover:bg-slate-100 dark:hover:bg-[#182229]'
                          }`}
                        >
                          {emoji}
                        </button>
                      );
                    })}
                    {onOpenMoreReactionPicker && (
                      <button
                        type="button"
                        aria-label="More emojis"
                        title="More emojis"
                        onClick={() => {
                          onOpenActionMenu(null);
                          onOpenMoreReactionPicker(msg);
                        }}
                        className="touch-manipulation w-8 h-8 ml-0.5 rounded-full bg-slate-100 dark:bg-[#182229] text-slate-600 dark:text-[#AEBAC1] hover:text-[#00A884] dark:hover:text-[#25D366] hover:scale-110 active:scale-90 flex items-center justify-center transition-all shrink-0"
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                      </button>
                    )}
                  </div>
                )}

                <div
                  role="menu"
                  aria-label="Message actions"
                  style={{ maxHeight: `${menuPosition.maxHeight}px` }}
                  className={`animate-menu-scale ${menuPosition.origin} w-[232px] max-w-[calc(100vw-24px)] overflow-y-auto custom-scrollbar py-1.5 rounded-2xl bg-white dark:bg-[#233138] border border-slate-200 dark:border-[#2A3942] shadow-2xl`}
                >

                {!msg.deletedForAll && (
                  <button
                    type="button"
                    onClick={() => {
                      onReply(msg);
                      onOpenActionMenu(null);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span>Reply</span>
                  </button>
                )}

                {!msg.deletedForAll && forwardAllowed && (
                  <button
                    type="button"
                    onClick={() => {
                      onForward(msg);
                      onOpenActionMenu(null);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                  >
                    <Forward className="w-3.5 h-3.5" />
                    <span>Forward</span>
                  </button>
                )}

                {!msg.deletedForAll && (
                  <button
                    type="button"
                    onClick={() => onCopy(msg)}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onShowInfo(msg);
                    onOpenActionMenu(null);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>Message info</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onToggleStar(msg.id);
                    onOpenActionMenu(null);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  <Star className="w-3.5 h-3.5" />
                  <span>{msg.starred ? 'Unstar' : 'Star message'}</span>
                </button>

                {!msg.deletedForAll && translatorAllowed && msg.text && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActionMenu(null);
                      if (translationState) {
                        setShowTranslation((prev) => !prev);
                      } else {
                        void handleRunTranslate();
                      }
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#00A884] dark:text-[#25D366] hover:bg-slate-100 dark:hover:bg-[#182229]"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>{translationState && showTranslation ? 'Hide translation' : 'Translate'}</span>
                  </button>
                )}

                {!msg.deletedForAll && memoryLaneAllowed && onToggleBookmark && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleBookmark(msg);
                      onOpenActionMenu(null);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                  >
                    <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'text-amber-400 fill-amber-400' : ''}`} />
                    <span>{isBookmarked ? 'Remove bookmark' : 'Bookmark memory'}</span>
                  </button>
                )}

                {!msg.deletedForAll && onTogglePin && (
                  <button
                    type="button"
                    onClick={() => {
                      onTogglePin(msg);
                      onOpenActionMenu(null);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                  >
                    <Pin className="w-3.5 h-3.5" />
                    <span>{pinnedMessageId === msg.id ? 'Unpin message' : 'Pin message'}</span>
                  </button>
                )}

                {msg.isMe && !msg.deletedForAll && (msg.type === 'text' || !msg.type) && editAllowed && (
                  <button
                    type="button"
                    onClick={() => {
                      onEdit(msg);
                      onOpenActionMenu(null);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                )}

                {onEnterSelectionMode && (
                  <button
                    type="button"
                    onClick={() => {
                      onEnterSelectionMode(msg.id);
                      onOpenActionMenu(null);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229]"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]" />
                    <span>Select</span>
                  </button>
                )}

                {!msg.deletedForAll && onReportMessage && (
                  <button
                    type="button"
                    onClick={() => {
                      onReportMessage(msg);
                      onOpenActionMenu(null);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Report message</span>
                  </button>
                )}

                {deleteAllowed && (
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(msg.id, false);
                      onOpenActionMenu(null);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-rose-500 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete for me</span>
                  </button>
                )}

                {msg.isMe && !msg.deletedForAll && !msg.pending && !msg.failed && deleteAllowed && (
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(msg.id, true);
                      onOpenActionMenu(null);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-rose-500 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete for everyone</span>
                  </button>
                )}
              </div>
              </div>
            </>,
            document.body
          )}
      </div>

      {/* WhatsApp-Style Reactions Pill Strip directly below the message bubble */}
      {reactionEntries.length > 0 && !msg.deletedForAll && (
        <div
          className={`flex flex-wrap items-center gap-1 -mt-1.5 relative z-10 px-1.5 ${
            msg.isMe ? 'justify-end' : 'justify-start'
          }`}
        >
          {reactionEntries.map(([emoji, uids]) => {
            const reactedByMe = uids.includes(currentUid);
            const reactionAnim = getEmojiAnimationClass(emoji, false);
            return (
              <button
                key={emoji}
                type="button"
                aria-label={`${emoji} ${uids.length} reaction${uids.length === 1 ? '' : 's'}. Tap to see who reacted.`}
                title="View reactions"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onViewReactions) {
                    onViewReactions(msg, emoji);
                    return;
                  }
                  if (!reactionAllowed) {
                    onRestrictedAction('Reactions are disabled by admin.');
                    return;
                  }
                  onReact(msg.id, emoji);
                }}
                className={`animate-react-pop touch-manipulation min-h-[24px] px-2 py-0.5 rounded-full text-[13px] flex items-center gap-1 border shadow-sm hover:scale-105 active:scale-95 transition-all duration-150 ${
                  reactedByMe
                    ? 'bg-[#E7FCEB] dark:bg-[#0D3B2E] border-[#25D366]/60 text-[#008069] dark:text-[#25D366]'
                    : 'bg-white dark:bg-[#202C33] border-slate-200/90 dark:border-[#2A3942] text-slate-700 dark:text-[#E9EDEF]'
                }`}
              >
                <span style={{ fontFamily: EMOJI_FONT_STACK }} className={`inline-block leading-none ${reactionAnim}`}>
                  {emoji}
                </span>
                <span className="text-[11px] font-semibold tabular-nums leading-none">
                  {uids.length}
                </span>
              </button>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
};

export const ChatMessageBubble = React.memo(ChatMessageBubbleComponent);
