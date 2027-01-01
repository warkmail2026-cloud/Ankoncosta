import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Loader2,
  MessageCircle,
  MoreVertical,
  Music,
  Pause,
  Play,
  Send,
  Shield,
  Trash2,
  UserCircle2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  StatusContact,
  StoryFontStyle,
  StoryTextAlign,
  StoryViewRecord,
} from '../types';
import {
  advanceStoryQueue,
  fetchStoryViewers,
  rewindStoryQueue,
  StoryQueuePosition,
} from '../services/storyService';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import { PortalDropdown } from './PortalDropdown';

interface StoryViewerModalProps {
  queue: StatusContact[];
  initialContactId: string;
  initialItemIndex?: number;
  currentUid: string;
  storyReactAllowed: boolean;
  storyReactVisible: boolean;
  storyReplyAllowed: boolean;
  storyReplyVisible: boolean;
  storyReplyBlockedReason?: string;
  onClose: () => void;
  onMarkViewed: (contactId: string) => void;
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
  onToggleMuteUser?: (targetUid: string, mute: boolean) => Promise<void> | void;
  onReportTarget?: (target: {
    targetType: 'Story' | 'User';
    targetId: string;
    targetName: string;
  }) => void;
  onOpenPublicProfile?: (uid: string) => void;
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🔥', '👏'];

function formatRemainingHours(expiresAtMs?: number): string {
  if (!expiresAtMs) return '';
  const diffMs = Math.max(0, expiresAtMs - Date.now());
  const hrs = Math.ceil(diffMs / 3600000);
  if (hrs <= 1) {
    const mins = Math.max(1, Math.ceil(diffMs / 60000));
    return `${mins}m left`;
  }
  return `${hrs}h left`;
}

export function getStoryFontClass(fontStyle?: StoryFontStyle): string {
  switch (fontStyle) {
    case 'display':
      return 'font-display font-bold tracking-tight';
    case 'mono':
      return 'font-mono font-medium';
    case 'serif':
      return 'font-serif font-semibold italic';
    default:
      return 'font-display font-semibold';
  }
}

export function getStoryAlignClass(textAlign?: StoryTextAlign): string {
  switch (textAlign) {
    case 'left':
      return 'text-left items-start';
    case 'right':
      return 'text-right items-end';
    default:
      return 'text-center items-center';
  }
}

export const StoryViewerModal: React.FC<StoryViewerModalProps> = ({
  queue,
  initialContactId,
  initialItemIndex = 0,
  currentUid,
  storyReactAllowed,
  storyReactVisible,
  storyReplyAllowed,
  storyReplyVisible,
  storyReplyBlockedReason,
  onClose,
  onMarkViewed,
  onMarkViewedItem,
  onReactStory,
  onReplyToStatus,
  onDeleteStatusItem,
  onToggleMuteUser,
  onReportTarget,
  onOpenPublicProfile,
}) => {
  const initialContactIdx = Math.max(
    0,
    queue.findIndex((c) => c.id === initialContactId)
  );
  const [pos, setPos] = useState<StoryQueuePosition>({
    contactIndex: initialContactIdx,
    itemIndex: Math.max(0, initialItemIndex),
  });

  const [progress, setProgress] = useState(0); // 0..1
  const [isPausedManual, setIsPausedManual] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [replyFocused, setReplyFocused] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [replySentToast, setReplySentToast] = useState(false);
  const [mediaMuted, setMediaMuted] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [viewersDrawerOpen, setViewersDrawerOpen] = useState(false);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [viewersList, setViewersList] = useState<StoryViewRecord[]>([]);
  const [floatingBursts, setFloatingBursts] = useState<Array<{ id: string; emoji: string }>>([]);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [mediaLoaded, setMediaLoaded] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const elapsedMsRef = useRef(0);
  const lastFrameMsRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{
    x: number;
    y: number;
    at: number;
    holdTimer: number | null;
    held: boolean;
  } | null>(null);

  const currentContact = queue[pos.contactIndex];
  const currentItem = currentContact?.items[pos.itemIndex];

  // Ensure position remains valid when queue changes (e.g., item deleted or story expired)
  useEffect(() => {
    if (!currentContact || !currentItem) {
      if (queue.length === 0) {
        onClose();
        return;
      }
      const next = advanceStoryQueue(queue, {
        contactIndex: Math.min(pos.contactIndex, queue.length - 1),
        itemIndex: -1,
      });
      if (next) {
        setPos(next);
      } else {
        onClose();
      }
    }
  }, [queue, currentContact, currentItem, pos.contactIndex, onClose]);

  const effectivePaused =
    isPausedManual ||
    isHolding ||
    replyFocused ||
    replyText.trim().length > 0 ||
    moreMenuOpen ||
    viewersDrawerOpen;

  const handleNext = useCallback(() => {
    setViewersDrawerOpen(false);
    setMoreMenuOpen(false);
    const next = advanceStoryQueue(queue, pos, Date.now());
    if (!next) {
      onClose();
      return;
    }
    elapsedMsRef.current = 0;
    lastFrameMsRef.current = null;
    setProgress(0);
    setMediaLoaded(false);
    setPos(next);
  }, [queue, pos, onClose]);

  const handlePrev = useCallback(() => {
    setViewersDrawerOpen(false);
    setMoreMenuOpen(false);
    const prev = rewindStoryQueue(queue, pos, Date.now());
    if (!prev) {
      elapsedMsRef.current = 0;
      lastFrameMsRef.current = null;
      setProgress(0);
      if (videoRef.current) videoRef.current.currentTime = 0;
      if (audioRef.current) audioRef.current.currentTime = 0;
      return;
    }
    elapsedMsRef.current = 0;
    lastFrameMsRef.current = null;
    setProgress(0);
    setMediaLoaded(false);
    setPos(prev);
  }, [queue, pos]);

  const handleJumpContact = useCallback(
    (delta: 1 | -1) => {
      setViewersDrawerOpen(false);
      setMoreMenuOpen(false);
      const targetIdx = pos.contactIndex + delta;
      if (targetIdx < 0) {
        setPos({ contactIndex: 0, itemIndex: 0 });
        elapsedMsRef.current = 0;
        setProgress(0);
        return;
      }
      if (targetIdx >= queue.length) {
        onClose();
        return;
      }
      const targetContact = queue[targetIdx];
      const now = Date.now();
      const firstValidIdx = targetContact.items.findIndex(
        (it) => !it.expiresAtMs || it.expiresAtMs > now
      );
      if (firstValidIdx >= 0) {
        elapsedMsRef.current = 0;
        lastFrameMsRef.current = null;
        setProgress(0);
        setMediaLoaded(false);
        setPos({ contactIndex: targetIdx, itemIndex: firstValidIdx });
      } else if (delta > 0) {
        handleNext();
      } else {
        handlePrev();
      }
    },
    [pos.contactIndex, queue, onClose, handleNext, handlePrev]
  );

  // Reset elapsed progress when switching story item
  useEffect(() => {
    elapsedMsRef.current = 0;
    lastFrameMsRef.current = null;
    setProgress(0);
    setMediaLoaded(false);
    setIsPausedManual(false);
  }, [currentItem?.id]);

  // Mark story viewed whenever active item changes
  useEffect(() => {
    if (!currentContact || !currentItem) return;
    onMarkViewed(currentContact.id);
    if (!currentContact.isMe && onMarkViewedItem) {
      onMarkViewedItem(currentItem.id, currentContact.id);
    }
  }, [currentContact, currentItem, onMarkViewed, onMarkViewedItem]);

  // Timer loop for image / text (and fallback for audio before duration metadata)
  useEffect(() => {
    if (!currentItem) return;
    if (currentItem.type === 'video') return; // driven by video timeupdate/ended
    if (effectivePaused) {
      lastFrameMsRef.current = null;
      return;
    }

    const durationMs =
      currentItem.type === 'audio'
        ? Math.max(5000, (currentItem.displayDurationSec || 10) * 1000)
        : (currentItem.displayDurationSec || 5) * 1000;

    let rafId = 0;
    const step = (now: number) => {
      // If audio element has finite duration > 0, let audio drive progress cleanly
      if (
        currentItem.type === 'audio' &&
        audioRef.current &&
        Number.isFinite(audioRef.current.duration) &&
        audioRef.current.duration > 0
      ) {
        const pct = Math.min(1, audioRef.current.currentTime / audioRef.current.duration);
        setProgress(pct);
        rafId = window.requestAnimationFrame(step);
        return;
      }

      if (lastFrameMsRef.current === null) {
        lastFrameMsRef.current = now;
      }
      const delta = now - lastFrameMsRef.current;
      lastFrameMsRef.current = now;
      elapsedMsRef.current += delta;

      const pct = Math.min(1, elapsedMsRef.current / durationMs);
      setProgress(pct);

      if (elapsedMsRef.current >= durationMs) {
        handleNext();
        return;
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
      lastFrameMsRef.current = null;
    };
  }, [currentItem, effectivePaused, handleNext]);

  // Sync <video> / <audio> play & pause with effectivePaused
  useEffect(() => {
    if (currentItem?.type === 'video' && videoRef.current) {
      const vid = videoRef.current;
      if (effectivePaused) {
        if (!vid.paused) vid.pause();
      } else {
        vid.play().catch(() => {
          // Autoplay with audio blocked -> fallback muted play
          vid.muted = true;
          setMediaMuted(true);
          vid.play().catch(() => {});
        });
      }
    }
    if (currentItem?.type === 'audio' && audioRef.current) {
      const aud = audioRef.current;
      if (effectivePaused) {
        if (!aud.paused) aud.pause();
      } else {
        aud.play().catch(() => {});
      }
    }
  }, [currentItem?.id, currentItem?.type, effectivePaused]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Escape') {
          (e.target as HTMLElement).blur();
        }
        return;
      }
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        handlePrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPausedManual((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, handleNext, handlePrev]);

  const clearHoldTimer = () => {
    if (pointerDownRef.current?.holdTimer) {
      window.clearTimeout(pointerDownRef.current.holdTimer);
      pointerDownRef.current.holdTimer = null;
    }
  };

  useEffect(() => {
    return () => clearHoldTimer();
  }, []);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore pointer events starting on interactive buttons or inputs
    if ((e.target as HTMLElement).closest('button, input, textarea, form, a, video[controls]')) {
      return;
    }
    clearHoldTimer();
    const holdTimer = window.setTimeout(() => {
      if (pointerDownRef.current) {
        pointerDownRef.current.held = true;
      }
      setIsHolding(true);
    }, 150);

    pointerDownRef.current = {
      x: e.clientX,
      y: e.clientY,
      at: Date.now(),
      holdTimer,
      held: false,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerDownRef.current) return;
    const dy = e.clientY - pointerDownRef.current.y;
    const dx = e.clientX - pointerDownRef.current.x;
    if (dy > 14 && dy > Math.abs(dx) * 1.2) {
      clearHoldTimer();
      setDragOffsetY(Math.min(220, dy));
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerDownRef.current;
    clearHoldTimer();
    pointerDownRef.current = null;
    setIsHolding(false);
    setDragOffsetY(0);

    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    // Swipe down to close
    if (dy > 90 && dy > Math.abs(dx) * 1.15) {
      onClose();
      return;
    }

    // Horizontal swipe across user stacks
    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) {
        handleJumpContact(1);
      } else {
        handleJumpContact(-1);
      }
      return;
    }

    // Long press release resumes without advancing
    if (start.held || Math.abs(dx) > 16 || Math.abs(dy) > 16) {
      return;
    }

    // Tap left 35% vs right 65%
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    if (relX < 0.35) {
      handlePrev();
    } else {
      handleNext();
    }
  };

  const handleStagePointerCancel = () => {
    clearHoldTimer();
    pointerDownRef.current = null;
    setIsHolding(false);
    setDragOffsetY(0);
  };

  const handleTriggerReaction = async (emoji: string) => {
    if (!currentItem || !onReactStory) return;
    const id = `burst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setFloatingBursts((prev) => [...prev.slice(-5), { id, emoji }]);
    window.setTimeout(() => {
      setFloatingBursts((prev) => prev.filter((b) => b.id !== id));
    }, 980);
    await onReactStory(currentItem.id, emoji);
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed || !currentContact || !currentItem || replySending || !onReplyToStatus) return;
    setReplySending(true);
    try {
      await onReplyToStatus(
        currentContact.id,
        currentContact.name,
        trimmed,
        currentItem.text || currentItem.caption || `${currentItem.type} story`,
        currentItem.id
      );
      setReplyText('');
      setReplyFocused(false);
      setReplySentToast(true);
      window.setTimeout(() => setReplySentToast(false), 2200);
    } finally {
      setReplySending(false);
    }
  };

  const handleOpenViewers = async () => {
    if (!currentItem) return;
    setViewersDrawerOpen(true);
    setViewersLoading(true);
    try {
      const list = await fetchStoryViewers(currentItem.id);
      setViewersList(list);
    } catch {
      setViewersList([]);
    } finally {
      setViewersLoading(false);
    }
  };

  const reactionsEntries = useMemo(() => {
    if (!currentItem?.reactions) return [];
    return Object.entries(currentItem.reactions).filter(([, list]) => list.length > 0);
  }, [currentItem?.reactions]);

  if (!currentContact || !currentItem) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Story viewer for ${currentContact.name}`}
      style={
        dragOffsetY > 0
          ? {
              transform: `translate3d(0, ${dragOffsetY}px, 0) scale(${Math.max(
                0.92,
                1 - dragOffsetY / 1100
              )})`,
              opacity: Math.max(0.45, 1 - dragOffsetY / 380),
            }
          : undefined
      }
      className="fixed inset-0 z-[70] bg-black flex flex-col justify-between text-white select-none animate-story-open transition-opacity"
    >
      {/* Top Progress Segments & Author Header */}
      <div className="px-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-4 safe-x space-y-2.5 bg-gradient-to-b from-black/85 via-black/45 to-transparent z-30">
        {/* Segmented Progress Bars */}
        <div className="flex gap-1.5">
          {currentContact.items.map((item, idx) => {
            const widthPct =
              idx < pos.itemIndex
                ? 100
                : idx === pos.itemIndex
                  ? Math.round(progress * 1000) / 10
                  : 0;
            return (
              <div
                key={item.id}
                className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden"
              >
                <div
                  className="h-full bg-white rounded-full"
                  style={{ width: `${Math.max(0, Math.min(100, widthPct))}%` }}
                />
              </div>
            );
          })}
        </div>

        {/* Author Row & Controls */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close story viewer"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-white/15 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (!currentContact.isMe && onOpenPublicProfile) {
                  onClose();
                  onOpenPublicProfile(currentContact.id);
                }
              }}
              className="flex items-center gap-2.5 min-w-0 text-left group"
            >
              <Avatar
                name={currentContact.name}
                src={currentContact.avatar}
                color={currentContact.avatarColor}
                size="sm"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1 min-w-0">
                  <p className="text-sm font-semibold truncate group-hover:underline">
                    {currentContact.name}
                  </p>
                  {currentContact.verified && <VerifiedBadge size="xs" />}
                  {isHolding && (
                    <span className="ml-1 px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-medium">
                      Paused
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-white/75 truncate flex items-center gap-1.5">
                  <span>{currentItem.timestamp}</span>
                  {currentItem.expiresAtMs && (
                    <span>· {formatRemainingHours(currentItem.expiresAtMs)}</span>
                  )}
                  {currentItem.privacy && currentItem.privacy !== 'Everyone' && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-[#25D366]/20 text-[#25D366] text-[10px] font-semibold">
                      <Shield className="w-2.5 h-2.5" />
                      {currentItem.privacy === 'Close Friends' ? 'Close Friends' : currentItem.privacy}
                    </span>
                  )}
                </p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0 relative">
            <button
              type="button"
              onClick={() => setIsPausedManual((p) => !p)}
              aria-label={isPausedManual ? 'Resume story' : 'Pause story'}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              {effectivePaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>

            {(currentItem.type === 'video' || currentItem.type === 'audio') && (
              <button
                type="button"
                onClick={() => {
                  const nextMuted = !mediaMuted;
                  setMediaMuted(nextMuted);
                  if (videoRef.current) videoRef.current.muted = nextMuted;
                  if (audioRef.current) audioRef.current.muted = nextMuted;
                }}
                aria-label={mediaMuted ? 'Unmute media' : 'Mute media'}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
              >
                {mediaMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            )}

            {currentContact.isMe && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleOpenViewers()}
                  aria-label="View story viewers"
                  className="px-2.5 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center gap-1.5 text-xs text-white tabular-nums transition-colors"
                >
                  <Eye className="w-4 h-4 text-[#25D366]" />
                  <span>{currentItem.viewsCount}</span>
                </button>
                <span
                  title="Story replies"
                  className="px-2.5 h-9 rounded-full bg-white/10 flex items-center gap-1.5 text-xs text-white tabular-nums"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>{currentItem.repliesCount || 0}</span>
                </span>
              </div>
            )}

            <button
              ref={moreBtnRef}
              type="button"
              data-no-ripple="true"
              data-no-sink="true"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setMoreMenuOpen((prev) => !prev);
              }}
              aria-label="More story options"
              aria-expanded={moreMenuOpen}
              aria-haspopup="menu"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            <PortalDropdown
              open={moreMenuOpen}
              onClose={() => setMoreMenuOpen(false)}
              anchorRef={moreBtnRef}
              stopClickPropagation={true}
              className="w-52 rounded-2xl bg-[#111B21] border border-[#2A3942] shadow-2xl py-1.5 text-xs"
            >
              {!currentContact.isMe && onOpenPublicProfile && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onClose();
                    onOpenPublicProfile(currentContact.id);
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-[#E9EDEF] hover:bg-[#202C33]"
                >
                  <UserCircle2 className="w-4 h-4 text-[#25D366]" />
                  <span>View Public Profile</span>
                </button>
              )}

              {!currentContact.isMe && onToggleMuteUser && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const nextMute = !currentContact.muted;
                    setMoreMenuOpen(false);
                    void onToggleMuteUser(currentContact.id, nextMute);
                    if (nextMute) handleJumpContact(1);
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-[#E9EDEF] hover:bg-[#202C33]"
                >
                  <VolumeX className="w-4 h-4 text-amber-400" />
                  <span>
                    {currentContact.muted
                      ? `Unmute ${currentContact.name}`
                      : `Mute ${currentContact.name}'s stories`}
                  </span>
                </button>
              )}

              {!currentContact.isMe && onReportTarget && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onClose();
                    onReportTarget({
                      targetType: 'Story',
                      targetId: currentItem.id,
                      targetName: `${currentContact.name}'s story`,
                    });
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-rose-400 hover:bg-[#202C33]"
                >
                  <Flag className="w-4 h-4" />
                  <span>Report story</span>
                </button>
              )}

              {currentContact.isMe && onDeleteStatusItem && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const deletingId = currentItem.id;
                    setMoreMenuOpen(false);
                    void onDeleteStatusItem(deletingId);
                    if (currentContact.items.length <= 1) {
                      handleJumpContact(1);
                    } else if (pos.itemIndex >= currentContact.items.length - 1) {
                      setPos((p) => ({
                        ...p,
                        itemIndex: Math.max(0, currentContact.items.length - 2),
                      }));
                    }
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-rose-400 hover:bg-[#202C33]"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete this story</span>
                </button>
              )}
            </PortalDropdown>
          </div>
        </div>
      </div>

      {/* Main Interactive Story Stage */}
      <div
        key={currentItem.id}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerCancel}
        className="relative flex-1 flex items-center justify-center overflow-hidden touch-none animate-story-card"
      >
        {currentItem.type === 'image' && currentItem.mediaUrl ? (
          <div className="relative w-full h-full flex items-center justify-center bg-black px-2">
            {!mediaLoaded && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2 className="w-7 h-7 animate-spin text-[#25D366]" />
              </div>
            )}
            <img
              src={currentItem.mediaUrl}
              alt={currentItem.caption || currentContact.name}
              referrerPolicy="no-referrer"
              onLoad={() => setMediaLoaded(true)}
              className="max-h-full max-w-full object-contain pointer-events-none"
            />
            {currentItem.stickerEmoji && (
              <span className="absolute top-8 right-6 text-5xl drop-shadow-lg pointer-events-none">
                {currentItem.stickerEmoji}
              </span>
            )}
          </div>
        ) : currentItem.type === 'video' && currentItem.mediaUrl ? (
          <div className="relative w-full h-full flex items-center justify-center bg-black">
            {!mediaLoaded && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <Loader2 className="w-7 h-7 animate-spin text-[#25D366]" />
              </div>
            )}
            <video
              ref={videoRef}
              key={currentItem.id}
              src={currentItem.mediaUrl}
              autoPlay
              playsInline
              muted={mediaMuted}
              onLoadedData={() => setMediaLoaded(true)}
              onTimeUpdate={(e) => {
                const vid = e.currentTarget;
                if (vid.duration && Number.isFinite(vid.duration) && vid.duration > 0) {
                  setProgress(Math.min(1, vid.currentTime / vid.duration));
                }
              }}
              onEnded={handleNext}
              className="max-h-full max-w-full object-contain pointer-events-none"
            />
            {currentItem.stickerEmoji && (
              <span className="absolute top-8 right-6 text-5xl drop-shadow-lg pointer-events-none">
                {currentItem.stickerEmoji}
              </span>
            )}
          </div>
        ) : currentItem.type === 'audio' && currentItem.mediaUrl ? (
          <div
            className="w-[calc(100%-32px)] max-w-sm rounded-3xl p-6 text-center space-y-5 shadow-2xl border border-white/15"
            style={{ backgroundColor: currentItem.bgColor || '#005C4B' }}
          >
            <div className="w-20 h-20 rounded-full bg-black/25 mx-auto flex items-center justify-center">
              <Music className="w-10 h-10 text-[#25D366]" />
            </div>
            <div className="flex items-end justify-center gap-1 h-8">
              {[0.5, 0.9, 0.6, 1, 0.7, 0.85, 0.45, 0.8].map((h, i) => (
                <span
                  key={i}
                  className={`w-1.5 rounded-full bg-[#25D366] ${
                    effectivePaused ? '' : 'animate-wave-bar'
                  }`}
                  style={{
                    height: `${Math.round(h * 100)}%`,
                    animationDelay: `${i * 90}ms`,
                  }}
                />
              ))}
            </div>
            <div>
              <p className="text-base font-display font-bold flex items-center justify-center gap-1.5">
                {currentItem.stickerEmoji && <span>{currentItem.stickerEmoji}</span>}
                <span>Voice Story</span>
              </p>
              {currentItem.caption && (
                <p className="text-xs text-white/85 mt-1">{currentItem.caption}</p>
              )}
            </div>
            <audio
              ref={audioRef}
              key={currentItem.id}
              src={currentItem.mediaUrl}
              controls
              autoPlay
              muted={mediaMuted}
              onEnded={handleNext}
              className="w-full"
            />
          </div>
        ) : (
          <div
            className={`w-full h-full flex flex-col justify-center px-8 sm:px-14 ${getStoryAlignClass(
              currentItem.textAlign
            )}`}
            style={{ backgroundColor: currentItem.bgColor || '#005C4B' }}
          >
            {currentItem.stickerEmoji && (
              <span className="text-5xl sm:text-6xl mb-4 drop-shadow-md">
                {currentItem.stickerEmoji}
              </span>
            )}
            <p
              className={`text-2xl sm:text-3xl max-w-lg leading-snug whitespace-pre-wrap break-words ${getStoryFontClass(
                currentItem.fontStyle
              )}`}
            >
              {currentItem.text}
            </p>
          </div>
        )}

        {/* Desktop Arrow Navigation Buttons */}
        <button
          type="button"
          aria-label="Previous story"
          onClick={(e) => {
            e.stopPropagation();
            handlePrev();
          }}
          className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 items-center justify-center transition-colors z-20"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button
          type="button"
          aria-label="Next story"
          onClick={(e) => {
            e.stopPropagation();
            handleNext();
          }}
          className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 items-center justify-center transition-colors z-20"
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        {/* Floating Reaction Bursts */}
        <div className="pointer-events-none absolute inset-x-0 bottom-8 flex justify-center z-30">
          {floatingBursts.map((burst) => (
            <span
              key={burst.id}
              className="text-4xl animate-reaction-float mx-1 drop-shadow-lg"
            >
              {burst.emoji}
            </span>
          ))}
        </div>
      </div>

      {/* Bottom Overlay: Caption, Reactions & Reply Input */}
      <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] safe-x bg-gradient-to-t from-black/95 via-black/65 to-transparent z-30 space-y-3">
        {currentItem.caption && currentItem.type !== 'audio' && (
          <p className="text-center text-sm text-white/95 max-w-lg mx-auto">
            {currentItem.caption}
          </p>
        )}

        {reactionsEntries.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {reactionsEntries.map(([emoji, users]) => (
              <button
                key={emoji}
                type="button"
                onClick={() => void handleTriggerReaction(emoji)}
                className={`px-2.5 py-0.5 rounded-full text-xs font-medium flex items-center gap-1 border transition-transform active:scale-95 ${
                  users.includes(currentUid)
                    ? 'bg-[#25D366]/25 border-[#25D366] text-white'
                    : 'bg-white/10 border-white/15 text-white/90'
                }`}
              >
                <span>{emoji}</span>
                <span className="tabular-nums">{users.length}</span>
              </button>
            ))}
          </div>
        )}

        {replySentToast && (
          <p className="text-center text-xs text-[#25D366] font-medium">
            Reply delivered to {currentContact.name}
          </p>
        )}

        {!currentContact.isMe && (
          <div className="max-w-md mx-auto space-y-2.5">
            {onReactStory && storyReactVisible && storyReactAllowed && (
              <div className="flex items-center justify-center gap-2">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => void handleTriggerReaction(emoji)}
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/25 hover:scale-110 transition-all text-lg flex items-center justify-center"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {storyReplyVisible &&
              (storyReplyAllowed ? (
                <form onSubmit={handleSendReply} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onFocus={() => setReplyFocused(true)}
                    onBlur={() => setReplyFocused(false)}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Reply to ${currentContact.name}...`}
                    className="flex-1 min-w-0 h-11 px-4 rounded-full bg-white/15 backdrop-blur-md text-sm text-white placeholder:text-white/60 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                  <button
                    type="submit"
                    disabled={!replyText.trim() || replySending}
                    aria-label="Send story reply"
                    className="w-11 h-11 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] flex items-center justify-center shrink-0 transition-colors"
                  >
                    {replySending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </button>
                </form>
              ) : (
                <p className="text-center text-[11px] text-amber-300">
                  {storyReplyBlockedReason || 'Story replies are disabled by administrator.'}
                </p>
              ))}
          </div>
        )}
      </div>

      {/* Story Viewers Drawer (Owner Only) */}
      {viewersDrawerOpen && (
        <div
          onClick={() => setViewersDrawerOpen(false)}
          className="fixed inset-0 z-[80] bg-black/70 flex items-end sm:items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#111B21] border border-[#2A3942] rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] max-h-[75dvh] flex flex-col animate-sheet-up"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#202C33]">
              <p className="text-sm font-display font-bold text-[#E9EDEF] flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#25D366]" />
                <span>Viewed by ({viewersList.length})</span>
              </p>
              <button
                type="button"
                onClick={() => setViewersDrawerOpen(false)}
                aria-label="Close viewers list"
                className="p-1.5 rounded-full text-[#8696A0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto pt-3 space-y-2.5">
              {viewersLoading ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#25D366]" />
                </div>
              ) : viewersList.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#8696A0]">
                  No views yet. Views from real users appear here automatically.
                </p>
              ) : (
                viewersList.map((v) => {
                  const viewerReaction = currentItem.reactions?.[v.viewerUid];
                  return (
                    <div
                      key={v.viewerUid}
                      onClick={() => {
                        if (onOpenPublicProfile) {
                          setViewersDrawerOpen(false);
                          onClose();
                          onOpenPublicProfile(v.viewerUid);
                        }
                      }}
                      className="flex items-center gap-3 p-1.5 rounded-xl hover:bg-[#202C33]/60 cursor-pointer"
                    >
                      <Avatar
                        name={v.viewerName}
                        src={v.viewerAvatarUrl}
                        color={v.viewerAvatarColor || '#00A884'}
                        size="sm"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-[#E9EDEF] truncate">
                          {v.viewerName}
                        </p>
                        <p className="text-xs text-[#8696A0] truncate">
                          {v.viewerUsername ? `${v.viewerUsername} · ` : ''}
                          {v.viewedAtText}
                        </p>
                      </div>
                      {viewerReaction && (
                        <span
                          className="shrink-0 w-7 h-7 rounded-full bg-[#202C33] border border-[#2A3942] flex items-center justify-center text-sm"
                          aria-label={`Reacted ${viewerReaction}`}
                        >
                          {viewerReaction}
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
