import React, { useEffect, useRef, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Music2,
  Play,
  Pause,
  Volume2,
  VolumeX,
  CheckCircle2,
  Plus,
  Check,
  X,
  Send,
  ChevronUp,
  ChevronDown,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import { Conversation, FeatureFlagsConfig, TikTokVideo } from '../types';
import { canUseFeature } from '../services/featureService';
import { getOfficialTikTokPlayerSrc, isDirectVideoFileUrl } from '../services/tiktokService';
import { Avatar } from './Avatar';

interface TikTokViewProps {
  videos: TikTokVideo[];
  conversations: Conversation[];
  featureFlags?: FeatureFlagsConfig;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
  onToggleLike: (videoId: string) => void;
  onToggleSave: (videoId: string) => void;
  onToggleFollow: (videoId: string) => void;
  onAddComment: (videoId: string, text: string) => void;
  onShareToChat: (video: TikTokVideo, conversationId: string) => void;
}

const formatCount = (n: number): string => {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
};

export const TikTokView: React.FC<TikTokViewProps> = ({
  videos,
  conversations,
  featureFlags,
  isAdminUser = false,
  isVerifiedUser = false,
  onToggleLike,
  onToggleSave,
  onToggleFollow,
  onAddComment,
  onShareToChat,
}) => {
  const fCtx = { isAdmin: isAdminUser, isVerified: isVerifiedUser };
  const feedGate = canUseFeature(featureFlags, 'social', 'tiktokFeed', fCtx);
  const likeGate = canUseFeature(featureFlags, 'social', 'videoLikes', fCtx);
  const commentGate = canUseFeature(featureFlags, 'social', 'videoComments', fCtx);
  const followGate = canUseFeature(featureFlags, 'social', 'followingSystem', fCtx);

  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const activeVideoElRef = useRef<HTMLVideoElement | null>(null);
  const swipeStartYRef = useRef<number | null>(null);
  const wheelLockRef = useRef<number>(0);
  const lastTapRef = useRef<{ time: number; videoId: string }>({ time: 0, videoId: '' });
  const singleTapTimerRef = useRef<number | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [heartBursts, setHeartBursts] = useState<Array<{ id: string; x: number; y: number }>>([]);
  const [commentsVideoId, setCommentsVideoId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [shareVideo, setShareVideo] = useState<TikTokVideo | null>(null);
  const [shareConfirmed, setShareConfirmed] = useState<string | null>(null);
  const [embedErrors, setEmbedErrors] = useState<Record<string, string>>({});
  const [retryTokens, setRetryTokens] = useState<Record<string, number>>({});

  const publishedVideos = videos.filter((v) => v.status === 'published');
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, publishedVideos.length - 1));
  const currentVideo = publishedVideos[safeActiveIndex] || publishedVideos[0];
  const activeCommentsVideo = publishedVideos.find((v) => v.id === commentsVideoId);

  useEffect(() => {
    const vid = activeVideoElRef.current;
    if (!vid) return;
    vid.muted = isMuted;
    if (isPaused) {
      vid.pause();
    } else {
      void vid.play().catch(() => {});
    }
  }, [isMuted, isPaused, safeActiveIndex]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (activeIndex >= publishedVideos.length && publishedVideos.length > 0) {
      setActiveIndex(publishedVideos.length - 1);
    }
  }, [activeIndex, publishedVideos.length]);

  const scrollToVideoIndex = (nextIdx: number) => {
    const el = containerRef.current;
    if (!el || nextIdx < 0 || nextIdx >= publishedVideos.length) return;
    setActiveIndex(nextIdx);
    el.scrollTo({
      top: nextIdx * el.clientHeight,
      behavior: 'smooth',
    });
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (commentsVideoId || shareVideo) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToVideoIndex(safeActiveIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToVideoIndex(safeActiveIndex - 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  useEffect(() => {
    setProgress(0);
    setIsPaused(false);
  }, [safeActiveIndex]);

  // Official TikTok Embed Player v1 postMessage bridge for mute/play state & inline error detection
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        { 'x-tiktok-player': true, type: isMuted ? 'mute' : 'unMute' },
        'https://www.tiktok.com'
      );
      win.postMessage(
        { 'x-tiktok-player': true, type: isPaused ? 'pause' : 'play' },
        'https://www.tiktok.com'
      );
    } catch {
      // Ignore cross-origin timing before player initialization
    }
  }, [isMuted, isPaused, safeActiveIndex]);

  useEffect(() => {
    const handlePlayerMessage = (event: MessageEvent) => {
      if (!event.origin.includes('tiktok.com')) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      const payload = data as { 'x-tiktok-player'?: boolean; type?: string; value?: unknown };
      if (payload['x-tiktok-player'] && payload.type === 'onError' && currentVideo) {
        setEmbedErrors((prev) => ({
          ...prev,
          [currentVideo.id]:
            'This TikTok video cannot be played inside the embedded player.',
        }));
      }
    };
    window.addEventListener('message', handlePlayerMessage);
    return () => window.removeEventListener('message', handlePlayerMessage);
  }, [currentVideo]);

  useEffect(() => {
    if (isPaused || !currentVideo) return;
    const interval = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) return 0;
        return prev + 100 / (currentVideo.durationSec * 10);
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [isPaused, currentVideo]);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el || el.clientHeight === 0) return;
    const index = Math.round(el.scrollTop / el.clientHeight);
    if (index !== activeIndex && index >= 0 && index < publishedVideos.length) {
      setActiveIndex(index);
    }
  };

  const handleSwipeTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      swipeStartYRef.current = e.touches[0].clientY;
    }
  };

  const handleSwipeTouchEnd = (e: React.TouchEvent) => {
    if (swipeStartYRef.current === null || e.changedTouches.length === 0) return;
    const deltaY = swipeStartYRef.current - e.changedTouches[0].clientY;
    swipeStartYRef.current = null;
    if (Math.abs(deltaY) < 42) return;
    if (deltaY > 0) {
      scrollToVideoIndex(safeActiveIndex + 1);
    } else {
      scrollToVideoIndex(safeActiveIndex - 1);
    }
  };

  const handleWheelNavigation = (e: React.WheelEvent) => {
    if (commentsVideoId || shareVideo) return;
    const now = Date.now();
    if (now - wheelLockRef.current < 450) return;
    if (Math.abs(e.deltaY) < 28) return;
    wheelLockRef.current = now;
    if (e.deltaY > 0) {
      scrollToVideoIndex(safeActiveIndex + 1);
    } else {
      scrollToVideoIndex(safeActiveIndex - 1);
    }
  };

  const handlePostComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsVideoId || !commentDraft.trim()) return;
    onAddComment(commentsVideoId, commentDraft.trim());
    setCommentDraft('');
  };

  const handleSharePick = (convId: string, convName: string) => {
    if (!shareVideo) return;
    onShareToChat(shareVideo, convId);
    setShareConfirmed(convName);
    window.setTimeout(() => {
      setShareConfirmed(null);
      setShareVideo(null);
    }, 1200);
  };

  if (!feedGate.allowed) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-[#0B141A] text-[#E9EDEF] px-6 text-center">
        <AlertCircle className="w-10 h-10 text-amber-400 mb-3" />
        <p className="text-lg font-display font-semibold">TikTok Feed Unavailable</p>
        <p className="text-sm text-[#8696A0] mt-1 max-w-xs">
          {feedGate.reason || 'This feed is temporarily suspended by administrator.'}
        </p>
      </div>
    );
  }

  if (publishedVideos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-[#0B141A] text-[#E9EDEF] px-6 text-center">
        <p className="text-lg font-display font-semibold">No videos available</p>
        <p className="text-sm text-[#8696A0] mt-1">
          Videos published in the Admin Video Manager will appear here.
        </p>
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full bg-black flex items-center justify-center overflow-hidden"
      onWheel={handleWheelNavigation}
    >
      {/* Top Overlay Header */}
      <div className="absolute top-0 left-0 right-0 z-20 flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-3 bg-gradient-to-b from-black/75 to-transparent pointer-events-none">
        <div className="flex items-center gap-4 pointer-events-auto">
          <span className="text-sm font-display font-bold text-white border-b-2 border-[#25D366] pb-0.5">
            For You
          </span>
          <span className="text-sm font-medium text-white/65">Following</span>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          {publishedVideos.length > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => scrollToVideoIndex(safeActiveIndex - 1)}
                disabled={safeActiveIndex === 0}
                aria-label="Previous video"
                className="min-w-[36px] min-h-[36px] rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/65 disabled:opacity-35"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollToVideoIndex(safeActiveIndex + 1)}
                disabled={safeActiveIndex >= publishedVideos.length - 1}
                aria-label="Next video"
                className="min-w-[36px] min-h-[36px] rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/65 disabled:opacity-35"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setIsMuted((prev) => !prev)}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            title={isMuted ? 'Unmute audio' : 'Mute audio'}
            className={`min-w-[40px] min-h-[40px] px-2.5 rounded-full backdrop-blur-md text-white flex items-center justify-center gap-1.5 transition-colors ${
              isMuted ? 'bg-rose-500/75 hover:bg-rose-500/90' : 'bg-black/45 hover:bg-black/65'
            }`}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span className="text-[11px] font-semibold hidden sm:inline">
              {isMuted ? 'Muted' : 'Sound'}
            </span>
          </button>
        </div>
      </div>

      {/* Vertical Snap Feed Container */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="w-full h-full max-w-[480px] mx-auto overflow-y-scroll snap-y snap-mandatory no-scrollbar relative touch-pan-y"
      >
        {publishedVideos.map((video, idx) => {
          const isCurrent = idx === safeActiveIndex;
          const isDirectStream = Boolean(video.embedUrl && isDirectVideoFileUrl(video.embedUrl));
          const officialPlayerSrc = isDirectStream
            ? ''
            : getOfficialTikTokPlayerSrc(video, {
                autoplay: isCurrent && !isPaused,
                muted: isMuted,
              });
          const hasEmbedError = Boolean(embedErrors[video.id]);
          const isTikTokEmbed = Boolean(officialPlayerSrc && !hasEmbedError);
          const showPlaybackError =
            !isDirectStream && (!officialPlayerSrc || hasEmbedError);

          return (
            <section
              key={video.id}
              onTouchStart={handleSwipeTouchStart}
              onTouchEnd={handleSwipeTouchEnd}
              className="relative w-full h-full snap-start snap-always overflow-hidden bg-black select-none"
            >
              {/* Video Canvas (Official TikTok Player v1 iframe / Direct video / Error state) */}
              <div
                onClick={(e) => {
                  const now = Date.now();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const isDoubleTap =
                    lastTapRef.current.videoId === video.id &&
                    now - lastTapRef.current.time < 290;
                  lastTapRef.current = { time: now, videoId: video.id };

                  if (isDoubleTap) {
                    if (singleTapTimerRef.current) {
                      window.clearTimeout(singleTapTimerRef.current);
                      singleTapTimerRef.current = null;
                    }
                    if (likeGate.allowed) {
                      const burstId = `hb_${now}_${Math.random().toString(36).slice(2, 6)}`;
                      setHeartBursts((prev) => [
                        ...prev.slice(-4),
                        {
                          id: burstId,
                          x: e.clientX - rect.left,
                          y: e.clientY - rect.top,
                        },
                      ]);
                      window.setTimeout(() => {
                        setHeartBursts((prev) => prev.filter((b) => b.id !== burstId));
                      }, 750);
                      if (!video.isLiked) {
                        onToggleLike(video.id);
                      }
                    }
                    return;
                  }

                  if (!isTikTokEmbed && !showPlaybackError) {
                    if (singleTapTimerRef.current) {
                      window.clearTimeout(singleTapTimerRef.current);
                    }
                    singleTapTimerRef.current = window.setTimeout(() => {
                      setIsPaused((prev) => !prev);
                      singleTapTimerRef.current = null;
                    }, 260);
                  }
                }}
                className="absolute inset-0 cursor-pointer"
              >
                {video.posterUrl ? (
                  <img
                    src={video.posterUrl}
                    alt={video.caption}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-cover transition-opacity duration-300 ${
                      isCurrent && !isPaused && !isTikTokEmbed && !isDirectStream && !showPlaybackError
                        ? 'animate-ken-burns'
                        : ''
                    }`}
                  />
                ) : (
                  <div className={`w-full h-full bg-gradient-to-br ${video.accentGradient}`} />
                )}

                {isDirectStream && video.embedUrl && (
                  <video
                    ref={isCurrent ? activeVideoElRef : undefined}
                    src={video.embedUrl}
                    poster={video.posterUrl}
                    autoPlay={isCurrent && !isPaused}
                    loop
                    playsInline
                    muted={isMuted}
                    onError={() =>
                      setEmbedErrors((prev) => ({
                        ...prev,
                        [video.id]: 'Unable to play this video stream inside the app.',
                      }))
                    }
                    className="absolute inset-0 w-full h-full object-cover z-10"
                  />
                )}

                {/* Double-Tap Heart Burst Overlays */}
                {isCurrent &&
                  heartBursts.map((burst) => (
                    <div
                      key={burst.id}
                      style={{ left: burst.x, top: burst.y }}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-30 animate-ping"
                    >
                      <Heart className="w-20 h-20 text-rose-500 fill-rose-500 drop-shadow-[0_4px_16px_rgba(244,63,94,0.65)]" />
                    </div>
                  ))}

                {isTikTokEmbed && isCurrent && officialPlayerSrc && (
                  <iframe
                    ref={isCurrent ? iframeRef : undefined}
                    key={`${video.id}-${retryTokens[video.id] || 0}-${isMuted ? 'muted' : 'sound'}`}
                    src={officialPlayerSrc}
                    title={video.caption || video.creatorHandle}
                    allow="autoplay; encrypted-media; picture-in-picture"
                    sandbox="allow-scripts allow-same-origin allow-presentation"
                    referrerPolicy="strict-origin-when-cross-origin"
                    onError={() =>
                      setEmbedErrors((prev) => ({
                        ...prev,
                        [video.id]: 'Unable to load the TikTok embedded player for this video.',
                      }))
                    }
                    className="absolute inset-0 w-full h-full border-0 z-10 bg-black"
                  />
                )}

                {/* Edge Vertical Swipe Capture Strips so mobile touch swipe works even with iframe active */}
                <div
                  onTouchStart={handleSwipeTouchStart}
                  onTouchEnd={handleSwipeTouchEnd}
                  className="absolute left-0 top-14 bottom-28 w-10 z-20 touch-pan-y"
                />

                {/* Contrast Scrim */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-black/35 pointer-events-none z-10" />

                {/* Inline Embedding Unavailable Error Card (Zero Redirects) */}
                {showPlaybackError && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center px-6 text-center pointer-events-none">
                    <div className="pointer-events-auto rounded-3xl bg-black/80 backdrop-blur-md border border-white/15 px-6 py-5 max-w-xs space-y-3 shadow-2xl">
                      <div className="w-11 h-11 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto">
                        <AlertCircle className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-semibold text-white">
                        Video playback unavailable
                      </p>
                      <p className="text-xs text-white/75 leading-relaxed">
                        {embedErrors[video.id] ||
                          'Embedding is unavailable for this TikTok URL. Please check the link or try another video.'}
                      </p>
                      <div className="flex items-center justify-center gap-2 pt-1">
                        {officialPlayerSrc && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEmbedErrors((prev) => {
                                const copy = { ...prev };
                                delete copy[video.id];
                                return copy;
                              });
                              setRetryTokens((prev) => ({
                                ...prev,
                                [video.id]: (prev[video.id] || 0) + 1,
                              }));
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Retry</span>
                          </button>
                        )}
                        {publishedVideos.length > 1 && idx < publishedVideos.length - 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              scrollToVideoIndex(idx + 1);
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold transition-colors"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>Next video</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Pause Indicator */}
                {isCurrent && isPaused && !showPlaybackError && (
                  <div
                    onClick={() => setIsPaused(false)}
                    className="absolute inset-0 z-20 flex items-center justify-center bg-black/25"
                  >
                    <div className="w-16 h-16 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center text-white">
                      <Play className="w-8 h-8 fill-current ml-1" />
                    </div>
                  </div>
                )}
              </div>

              {/* Right Vertical Action Rail */}
              <div
                onTouchStart={handleSwipeTouchStart}
                onTouchEnd={handleSwipeTouchEnd}
                className="absolute right-3 bottom-20 z-20 flex flex-col items-center gap-5"
              >
                {/* Creator Avatar + Quick Follow */}
                <div className="relative mb-1">
                  <Avatar
                    name={video.creatorName}
                    src={video.creatorAvatar}
                    color={video.creatorAvatarColor}
                    size="md"
                    className="ring-2 ring-white"
                  />
                  {followGate.visible && (
                    <button
                      type="button"
                      disabled={!followGate.allowed}
                      onClick={() => onToggleFollow(video.id)}
                      aria-label={video.isFollowing ? 'Unfollow creator' : 'Follow creator'}
                      className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full flex items-center justify-center shadow-md transition-colors disabled:opacity-45 ${
                        video.isFollowing
                          ? 'bg-white text-[#0B141A]'
                          : 'bg-[#25D366] text-[#0B141A]'
                      }`}
                    >
                      {video.isFollowing ? (
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      ) : (
                        <Plus className="w-3.5 h-3.5 stroke-[3]" />
                      )}
                    </button>
                  )}
                </div>

                {/* Like */}
                {likeGate.visible && (
                  <button
                    type="button"
                    disabled={!likeGate.allowed}
                    onClick={() => onToggleLike(video.id)}
                    aria-label="Like video"
                    className="flex flex-col items-center gap-1 text-white group disabled:opacity-45"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center group-active:scale-90 transition-transform">
                      <Heart
                        className={`w-6 h-6 transition-colors ${
                          video.isLiked ? 'text-rose-500 fill-rose-500' : 'text-white'
                        }`}
                      />
                    </span>
                    <span className="text-xs font-semibold tabular-nums">
                      {formatCount(video.likes)}
                    </span>
                  </button>
                )}

                {/* Comment */}
                {commentGate.visible && (
                  <button
                    type="button"
                    disabled={!commentGate.allowed}
                    onClick={() => setCommentsVideoId(video.id)}
                    aria-label="Open comments"
                    className="flex flex-col items-center gap-1 text-white disabled:opacity-45"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center">
                      <MessageCircle className="w-6 h-6" />
                    </span>
                    <span className="text-xs font-semibold tabular-nums">
                      {video.comments.length}
                    </span>
                  </button>
                )}

                {/* Save */}
                <button
                  type="button"
                  onClick={() => onToggleSave(video.id)}
                  aria-label="Save video"
                  className="flex flex-col items-center gap-1 text-white"
                >
                  <span className="w-11 h-11 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center">
                    <Bookmark
                      className={`w-6 h-6 ${
                        video.isSaved ? 'text-[#25D366] fill-[#25D366]' : 'text-white'
                      }`}
                    />
                  </span>
                  <span className="text-xs font-semibold">Save</span>
                </button>

                {/* Share */}
                <button
                  type="button"
                  onClick={() => setShareVideo(video)}
                  aria-label="Share video"
                  className="flex flex-col items-center gap-1 text-white"
                >
                  <span className="w-11 h-11 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center">
                    <Share2 className="w-6 h-6" />
                  </span>
                  <span className="text-xs font-semibold tabular-nums">
                    {formatCount(video.shares)}
                  </span>
                </button>

                {/* Spinning Vinyl Disc */}
                <div
                  className={`w-10 h-10 rounded-full bg-zinc-900 border-4 border-zinc-700 flex items-center justify-center shadow-lg ${
                    isCurrent && !isPaused ? 'animate-spin-slow' : ''
                  }`}
                >
                  <div className="w-3.5 h-3.5 rounded-full bg-[#25D366]" />
                </div>
              </div>

              {/* Bottom Left Creator + Caption + Music Info */}
              <div
                onTouchStart={handleSwipeTouchStart}
                onTouchEnd={handleSwipeTouchEnd}
                className="absolute left-4 right-20 bottom-6 z-20 text-white space-y-2.5"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[15.5px] font-display font-bold">
                    {video.creatorHandle}
                  </span>
                  {video.verified && (
                    <CheckCircle2 className="w-4 h-4 text-[#25D366] fill-[#25D366]/20 shrink-0" />
                  )}
                  {followGate.visible && (
                    <button
                      type="button"
                      disabled={!followGate.allowed}
                      onClick={() => onToggleFollow(video.id)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors disabled:opacity-45 ${
                        video.isFollowing
                          ? 'bg-white/20 text-white hover:bg-white/30'
                          : 'bg-[#25D366] text-[#0B141A] hover:bg-[#1ebe5d]'
                      }`}
                    >
                      {video.isFollowing ? 'Following' : 'Follow'}
                    </button>
                  )}
                </div>

                <p className="text-[13.5px] leading-snug text-white/95 line-clamp-3">
                  {video.caption}{' '}
                  <span className="text-[#25D366] font-medium">
                    {video.hashtags.join(' ')}
                  </span>
                </p>

                <div className="flex items-center gap-2 text-xs text-white/85 min-w-0">
                  <Music2 className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                  <span className="truncate font-medium">
                    {video.musicTitle} · {video.musicArtist}
                  </span>
                </div>
              </div>

              {/* Playback Progress Bar */}
              <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-white/20 z-30">
                <div
                  className="h-full bg-[#25D366] transition-all duration-100"
                  style={{ width: isCurrent ? `${progress}%` : '0%' }}
                />
              </div>

              {/* Play/Pause subtle bottom-right status */}
              <button
                type="button"
                onClick={() => setIsPaused((prev) => !prev)}
                aria-label={isPaused ? 'Resume video' : 'Pause video'}
                className="absolute right-4 bottom-6 z-20 w-8 h-8 rounded-full bg-black/40 text-white/80 flex items-center justify-center hover:bg-black/60"
              >
                {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
            </section>
          );
        })}
      </div>

      {/* Comments Slide-Up Drawer */}
      {activeCommentsVideo && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end justify-center">
          <div className="w-full max-w-lg bg-white dark:bg-[#111B21] rounded-t-3xl border-t border-slate-200 dark:border-[#2A3942] max-h-[82dvh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-[#202C33]">
              <span className="text-sm font-display font-bold text-slate-900 dark:text-[#E9EDEF] tabular-nums">
                {activeCommentsVideo.comments.length} Comments
              </span>
              <button
                type="button"
                onClick={() => setCommentsVideoId(null)}
                aria-label="Close comments"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
              {activeCommentsVideo.comments.map((cm) => (
                <div key={cm.id} className="flex items-start gap-3">
                  <Avatar name={cm.author} color={cm.avatarColor} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-[#E9EDEF]">
                        {cm.author}
                      </span>
                      <span className="text-slate-400 dark:text-[#8696A0]">{cm.time}</span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-[#E9EDEF]/90 mt-0.5">
                      {cm.text}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={handlePostComment}
              className="p-3 safe-bottom-bar border-t border-slate-200 dark:border-[#202C33] flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Add a comment..."
                className="flex-1 min-w-0 h-11 px-4 rounded-full bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
              <button
                type="submit"
                disabled={!commentDraft.trim()}
                aria-label="Post comment"
                className="w-11 h-11 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Share to Chat Sheet */}
      {shareVideo && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md max-h-[85dvh] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] flex flex-col bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[#202C33]">
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                Share reel to friend
              </h3>
              <button
                type="button"
                onClick={() => setShareVideo(null)}
                aria-label="Close share sheet"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {shareConfirmed ? (
              <div className="p-8 text-center">
                <div className="w-12 h-12 rounded-full bg-[#25D366]/20 text-[#25D366] flex items-center justify-center mx-auto mb-3">
                  <Check className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                  Shared to {shareConfirmed}
                </p>
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-[#202C33]">
                {conversations.map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => handleSharePick(conv.id, conv.name)}
                    className="w-full flex items-center justify-between px-5 py-3 hover:bg-slate-50 dark:hover:bg-[#202C33] transition-colors text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        name={conv.name}
                        src={conv.avatar}
                        color={conv.avatarColor}
                        isGroup={conv.isGroup}
                        size="sm"
                      />
                      <span className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF] truncate">
                        {conv.name}
                      </span>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-xs font-semibold">
                      Send
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
