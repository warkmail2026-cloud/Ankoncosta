import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Copy,
  Eye,
  Film,
  Flag,
  Grid,
  Hash,
  Heart,
  Loader2,
  MessageCircle,
  MessageSquareOff,
  MoreHorizontal,
  Music,
  Play,
  Plus,
  Reply,
  Send,
  Share2,
  Smartphone,
  Trash2,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ContactRecord,
  Conversation,
  DiscoverComment,
  DiscoverModuleConfig,
  DiscoverProfile,
  DiscoverUserPrefs,
  DiscoverVideo,
  DiscoverVideoComment,
  SpotifyTrackAttachment,
} from '../../types';
import {
  addDiscoverVideoComment,
  deleteOwnOrAdminDiscoverVideo,
  deleteVideoComment,
  fetchDiscoverVideoById,
  fetchDiscoverVideos,
  fetchVideoComments,
  incrementVideoShare,
  recordUniqueVideoView,
  toggleLikeDiscoverVideo,
  toggleLikeVideoComment,
  toggleSaveDiscoverVideo,
  updateOwnDiscoverVideo,
  uploadDiscoverVideo,
} from '../../services/discoverVideoService';
import {
  followUser,
  parseFriendlyFirestoreError,
  unfollowOrCancelFollow,
} from '../../services/discoverService';
import {
  hideDiscoverVideo,
  markDiscoverNotInterested,
  muteDiscoverAuthor,
  unmuteDiscoverAuthor,
} from '../../services/discoverSocialExtrasService';
import { useBackOverlay } from '../../contexts/NavigationContext';
import { MentionAutocompleteInput, RichDiscoverText } from './DiscoverRichText';
import { DiscoverOptionsMenu, EditDiscoverContentModal } from './DiscoverOptionsMenu';
import { ResumableUploadProgressBar } from '../ResumableUploadProgress';
import {
  clampReelMaxSizeMb,
  formatBytesCompact,
  validateMediaUpload,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from '../../services/resumableMediaUpload';
import { getSafeSpotifyEmbedUrl } from '../../services/spotifyMusicService';

interface DiscoverVideosTabProps {
  currentUser: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  moduleConfig: DiscoverModuleConfig;
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  myAcceptedFollowingUids: Set<string>;
  peopleMap: Map<string, DiscoverProfile>;
  conversations: Conversation[];
  contacts?: ContactRecord[];
  userPrefs?: DiscoverUserPrefs;
  focusVideoId?: string | null;
  onConsumeFocusVideo?: () => void;
  onRefreshFollows: () => Promise<void>;
  onOpenPublicProfile: (uid: string) => void;
  onOpenProfileHandle?: (handle: string) => void;
  onReportVideo: (video: DiscoverVideo) => void;
  onReportComment?: (
    comment: DiscoverComment,
    parentType: 'post' | 'reel',
    parentId: string
  ) => void;
  onBlockUser?: (uid: string, name?: string) => Promise<void>;
  onShareVideoToChat?: (video: DiscoverVideo, convId: string) => Promise<void>;
  onOpenSpotifyPicker?: (onPick: (track: SpotifyTrackAttachment) => void) => void;
  initialSearchQuery?: string;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface ReelSlideProps {
  video: DiscoverVideo;
  isOwner: boolean;
  isFollowingCreator: boolean;
  globalMuted: boolean;
  onToggleGlobalMute: () => void;
  onToggleFollowCreator: () => Promise<void>;
  onToggleLike: (forceLikeOnly?: boolean) => void;
  onToggleSave: () => void;
  onOpenComments: () => void;
  onShare: () => void;
  onCopyLink: () => void;
  onOpenOptions: () => void;
  onOpenCreator: () => void;
  onClickMention?: (handle: string) => void;
  onClickHashtag?: (tag: string) => void;
  onViewed: () => void;
  registerNode?: (el: HTMLDivElement | null) => void;
}

const ReelSlide: React.FC<ReelSlideProps> = ({
  video,
  isOwner,
  isFollowingCreator,
  globalMuted,
  onToggleGlobalMute,
  onToggleFollowCreator,
  onToggleLike,
  onToggleSave,
  onOpenComments,
  onShare,
  onCopyLink,
  onOpenOptions,
  onOpenCreator,
  onClickMention,
  onClickHashtag,
  onViewed,
  registerNode,
}) => {
  const slideRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewedFiredRef = useRef(false);
  const tapTimerRef = useRef<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.durationSec || 0);
  const [showSpotifyEmbed, setShowSpotifyEmbed] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [heartBurst, setHeartBurst] = useState(false);

  useEffect(() => {
    const vid = videoRef.current;
    if (vid) vid.muted = globalMuted;
  }, [globalMuted]);

  useEffect(() => {
    const el = slideRef.current;
    const vid = videoRef.current;
    if (!el || !vid) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
          vid.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
          if (!viewedFiredRef.current) {
            viewedFiredRef.current = true;
            onViewed();
          }
        } else {
          vid.pause();
          setPlaying(false);
        }
      },
      { threshold: [0.25, 0.65] }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onViewed]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      vid.pause();
      setPlaying(false);
    }
  };

  const handleStageTap = () => {
    if (tapTimerRef.current) {
      window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
      if (!video.isLiked) onToggleLike(true);
      setHeartBurst(true);
      window.setTimeout(() => setHeartBurst(false), 650);
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      togglePlay();
    }, 220);
  };

  const handleSeek = (val: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = val;
    setCurrentTime(val);
  };

  return (
    <div
      ref={(el) => {
        slideRef.current = el;
        registerNode?.(el);
      }}
      className="relative w-full h-full snap-start shrink-0 bg-black overflow-hidden flex items-center justify-center select-none"
    >
      <video
        ref={videoRef}
        src={video.videoUrl}
        poster={video.thumbnailUrl}
        muted={globalMuted}
        loop
        playsInline
        preload="metadata"
        onClick={handleStageTap}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        className="w-full h-full object-contain cursor-pointer"
      />

      {/* Play indicator when paused */}
      {!playing && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label="Play Reel"
          className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/55 backdrop-blur-md border border-white/25 text-white flex items-center justify-center hover:scale-105 transition-transform"
        >
          <Play className="w-7 h-7 fill-current ml-0.5" />
        </button>
      )}

      {/* Double-tap heart burst */}
      {heartBurst && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
          <Heart className="w-20 h-20 text-rose-500 fill-rose-500 drop-shadow-2xl" />
        </div>
      )}

      {/* Top Gradient Scrim + Quick Audio/Category Indicator */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/70 to-transparent" />
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 z-10">
        <span className="px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-md text-[11px] font-semibold text-white border border-white/15">
          {video.category}
          {video.featured ? ' · Featured' : ''}
        </span>
        <button
          type="button"
          onClick={onToggleGlobalMute}
          className="w-11 h-11 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white flex items-center justify-center hover:bg-black/75"
          aria-label={globalMuted ? 'Unmute reels' : 'Mute reels'}
        >
          {globalMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>
      </div>

      {/* Right Vertical Action Rail (>=44px targets) */}
      <div className="absolute right-2.5 bottom-20 z-20 flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => onToggleLike(false)}
          className="flex flex-col items-center gap-0.5 text-white"
          aria-label="Like Reel"
        >
          <span
            className={`w-11 h-11 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
              video.isLiked
                ? 'bg-rose-500/25 border-rose-400/50 text-rose-500'
                : 'bg-black/50 border-white/20 text-white hover:bg-black/70'
            }`}
          >
            <Heart className={`w-5 h-5 ${video.isLiked ? 'fill-rose-500 text-rose-500' : ''}`} />
          </span>
          <span className="text-[11px] font-semibold drop-shadow">{video.likesCount}</span>
        </button>

        <button
          type="button"
          onClick={onOpenComments}
          className="flex flex-col items-center gap-0.5 text-white"
          aria-label="Comments"
        >
          <span className="w-11 h-11 rounded-full bg-black/50 backdrop-blur-md border border-white/20 flex items-center justify-center hover:bg-black/70">
            {video.commentsDisabled ? (
              <MessageSquareOff className="w-5 h-5" />
            ) : (
              <MessageCircle className="w-5 h-5" />
            )}
          </span>
          <span className="text-[11px] font-semibold drop-shadow">{video.commentsCount}</span>
        </button>

        <button
          type="button"
          onClick={onShare}
          className="flex flex-col items-center gap-0.5 text-white"
          aria-label="Share to chat"
        >
          <span className="w-11 h-11 rounded-full bg-black/50 backdrop-blur-md border border-white/20 flex items-center justify-center hover:bg-black/70">
            <Send className="w-5 h-5" />
          </span>
          <span className="text-[11px] font-semibold drop-shadow">{video.sharesCount}</span>
        </button>

        <button
          type="button"
          onClick={onCopyLink}
          className="flex flex-col items-center gap-0.5 text-white"
          aria-label="Copy link"
        >
          <span className="w-11 h-11 rounded-full bg-black/50 backdrop-blur-md border border-white/20 flex items-center justify-center hover:bg-black/70">
            <Copy className="w-5 h-5" />
          </span>
          <span className="text-[10px] font-medium drop-shadow">Link</span>
        </button>

        <button
          type="button"
          onClick={onToggleSave}
          className="flex flex-col items-center gap-0.5 text-white"
          aria-label="Save Reel"
        >
          <span
            className={`w-11 h-11 rounded-full backdrop-blur-md border flex items-center justify-center ${
              video.isSaved
                ? 'bg-amber-500/25 border-amber-400/50 text-amber-400'
                : 'bg-black/50 border-white/20 text-white hover:bg-black/70'
            }`}
          >
            <Bookmark className={`w-5 h-5 ${video.isSaved ? 'fill-current' : ''}`} />
          </span>
          <span className="text-[10px] font-medium drop-shadow">
            {(video.savesCount || 0) > 0 ? video.savesCount : 'Save'}
          </span>
        </button>

        <div className="flex flex-col items-center text-white/90" title="Unique views">
          <Eye className="w-4 h-4 drop-shadow" />
          <span className="text-[10px] font-semibold drop-shadow">{video.viewsCount || 0}</span>
        </div>

        <button
          type="button"
          onClick={onOpenOptions}
          className="w-11 h-11 rounded-full bg-black/50 backdrop-blur-md border border-white/20 text-white flex items-center justify-center hover:bg-black/70"
          aria-label="Reel options"
        >
          <MoreHorizontal className="w-5 h-5" />
        </button>
      </div>

      {/* Bottom Creator & Caption Scrim */}
      <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-4 pt-12 pb-3 pr-16 space-y-2.5 text-white">
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={onOpenCreator}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold overflow-hidden shrink-0 border border-white/25"
              style={{ backgroundColor: video.authorAvatarColor || '#00A884' }}
            >
              {video.authorAvatarUrl ? (
                <img
                  src={video.authorAvatarUrl}
                  alt={video.authorName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                video.authorName.slice(0, 2).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="text-xs font-bold text-white truncate">{video.authorName}</span>
                {video.authorVerified && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#1D9BF0] shrink-0" />
                )}
              </div>
              <span className="text-[11px] text-white/80 block truncate">
                {video.authorUsername} · {video.createdAtText}
                {video.editedAtMs ? ' · Edited' : ''}
              </span>
            </div>
          </button>

          {!isOwner && (
            <button
              type="button"
              disabled={followBusy}
              onClick={async () => {
                setFollowBusy(true);
                try {
                  await onToggleFollowCreator();
                } finally {
                  setFollowBusy(false);
                }
              }}
              className={`px-3 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                isFollowingCreator
                  ? 'bg-white/20 text-white border border-white/25'
                  : 'bg-[#25D366] text-[#0B141A]'
              }`}
            >
              {isFollowingCreator ? (
                <>
                  <UserCheck className="w-3 h-3" />
                  Following
                </>
              ) : (
                <>
                  <UserPlus className="w-3 h-3" />
                  Follow
                </>
              )}
            </button>
          )}
        </div>

        {video.caption && (
          <div className="text-xs text-white/95 leading-relaxed whitespace-pre-wrap break-words line-clamp-3">
            <RichDiscoverText
              text={video.caption}
              mentionClassName="text-emerald-300 font-semibold hover:underline cursor-pointer"
              hashtagClassName="text-sky-300 font-semibold hover:underline cursor-pointer"
              onClickMention={onClickMention}
              onClickHashtag={onClickHashtag}
            />
          </div>
        )}

        {video.spotifyTrack && (
          <div className="rounded-xl bg-black/55 backdrop-blur-md border border-white/15 p-2 space-y-2 max-w-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Music className="w-3.5 h-3.5 text-[#1DB954] shrink-0" />
                <span className="text-[11px] font-medium text-white truncate">
                  {video.spotifyTrack.trackName} — {video.spotifyTrack.artistName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowSpotifyEmbed((p) => !p)}
                className="px-2 py-0.5 rounded-md bg-[#1DB954]/25 text-[#1DB954] text-[10px] font-bold shrink-0"
              >
                {showSpotifyEmbed ? 'Hide' : 'Play'}
              </button>
            </div>
            {showSpotifyEmbed && (() => {
              const safeEmbedUrl = getSafeSpotifyEmbedUrl(video.spotifyTrack);
              return safeEmbedUrl ? (
                <iframe
                  title={`Spotify player for ${video.spotifyTrack.trackName}`}
                  src={safeEmbedUrl}
                  width="100%"
                  height="80"
                  allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                  loading="lazy"
                  className="rounded-lg border-0 bg-black/60"
                />
              ) : video.spotifyTrack.previewUrl ? (
                <audio controls src={video.spotifyTrack.previewUrl} className="w-full h-8" />
              ) : (
                <a
                  href={video.spotifyTrack.spotifyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-[11px] font-semibold text-[#1DB954] hover:underline"
                >
                  Embedded player unavailable — Open track link
                </a>
              );
            })()}
          </div>
        )}

        {/* Scrubber */}
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={Math.max(1, duration)}
            step={0.1}
            value={Math.min(currentTime, Math.max(1, duration))}
            onChange={(e) => handleSeek(Number(e.target.value))}
            aria-label="Seek reel progress"
            className="flex-1 h-1 accent-[#25D366] cursor-pointer"
          />
          <span className="font-mono tabular-nums text-[10px] text-white/85 shrink-0">
            {formatDuration(currentTime)} / {formatDuration(duration)}
          </span>
        </div>
      </div>
    </div>
  );
};

export const DiscoverVideosTab: React.FC<DiscoverVideosTabProps> = ({
  currentUser,
  moduleConfig,
  blockedUids,
  blockedByPeerUids,
  myAcceptedFollowingUids,
  peopleMap,
  conversations,
  contacts,
  userPrefs,
  focusVideoId,
  onConsumeFocusVideo,
  onRefreshFollows,
  onOpenPublicProfile,
  onOpenProfileHandle,
  onReportVideo,
  onReportComment,
  onBlockUser,
  onShareVideoToChat,
  onOpenSpotifyPicker,
  initialSearchQuery = '',
}) => {
  const [videos, setVideos] = useState<DiscoverVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [sortMode, setSortMode] = useState<'recommended' | 'trending' | 'latest'>('recommended');
  const [viewMode, setViewMode] = useState<'reels' | 'grid'>('reels');
  const [activeHashtag, setActiveHashtag] = useState('');
  const [globalMuted, setGlobalMuted] = useState(true);
  const [toastMsg, setToastMsg] = useState('');

  const slideRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Upload Reel Modal State
  const [uploadOpen, setUploadOpen] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [category, setCategory] = useState(
    moduleConfig.videoCategories?.[0] || 'Entertainment'
  );
  const [tagsText, setTagsText] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'followers'>('public');
  const [attachedTrack, setAttachedTrack] = useState<SpotifyTrackAttachment | null>(null);
  const [uploadProgress, setUploadProgress] = useState<ResumableUploadProgress | null>(null);
  const [uploadController, setUploadController] = useState<ResumableUploadController | null>(null);
  const [uploading, setUploading] = useState(false);

  // Options & Edit Reel Modal
  const [optionsVideo, setOptionsVideo] = useState<DiscoverVideo | null>(null);
  const [editingVideo, setEditingVideo] = useState<DiscoverVideo | null>(null);

  // Comments + Nested Replies Modal
  const [commentTarget, setCommentTarget] = useState<DiscoverVideo | null>(null);
  const [comments, setComments] = useState<DiscoverVideoComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentInput, setCommentInput] = useState('');
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    authorUid: string;
    authorName: string;
  } | null>(null);
  const [postingComment, setPostingComment] = useState(false);

  // Share to Chat Modal
  const [shareTarget, setShareTarget] = useState<DiscoverVideo | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 2200);
  }, []);

  useBackOverlay(
    uploadOpen && !uploading,
    () => setUploadOpen(false),
    'discover-videos-upload'
  );
  useBackOverlay(Boolean(optionsVideo), () => setOptionsVideo(null), 'discover-videos-options');
  useBackOverlay(Boolean(editingVideo), () => setEditingVideo(null), 'discover-videos-edit');
  useBackOverlay(
    Boolean(commentTarget),
    () => setCommentTarget(null),
    'discover-videos-comments'
  );
  useBackOverlay(
    Boolean(shareTarget),
    () => setShareTarget(null),
    'discover-videos-share'
  );

  const loadVideos = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const list = await fetchDiscoverVideos({
        currentUid: currentUser.uid,
        blockedUids,
        blockedByPeerUids,
        myAcceptedFollowingUids,
        category: selectedCategory,
        sortMode,
        userPrefs,
        hashtagFilter: activeHashtag || undefined,
      });
      setVideos(list);
    } catch (err) {
      setErrorMsg(parseFriendlyFirestoreError(err, 'Unable to load Discover Reels.'));
    } finally {
      setLoading(false);
    }
  }, [
    currentUser.uid,
    blockedUids,
    blockedByPeerUids,
    myAcceptedFollowingUids,
    selectedCategory,
    sortMode,
    userPrefs,
    activeHashtag,
  ]);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  // Handle jumping to a specific Reel from Explore Grid, Saved, Notifications, or ?reel= deep link
  useEffect(() => {
    if (!focusVideoId || loading) return;
    setViewMode('reels');
    const exists = videos.some((v) => v.id === focusVideoId);
    const scrollTarget = () => {
      window.requestAnimationFrame(() => {
        const node = slideRefs.current[focusVideoId];
        if (node) {
          node.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        onConsumeFocusVideo?.();
      });
    };

    if (exists) {
      scrollTarget();
    } else {
      void fetchDiscoverVideoById(focusVideoId, currentUser.uid).then((found) => {
        if (found) {
          setVideos((prev) => [found, ...prev.filter((x) => x.id !== found.id)]);
          window.setTimeout(scrollTarget, 80);
        } else {
          showToast('Reel is unavailable or private.');
          onConsumeFocusVideo?.();
        }
      });
    }
  }, [focusVideoId, loading, videos, currentUser.uid, onConsumeFocusVideo, showToast]);

  const filteredVideos = useMemo(() => {
    const q = initialSearchQuery.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter(
      (v) =>
        v.caption.toLowerCase().includes(q) ||
        v.authorName.toLowerCase().includes(q) ||
        v.authorUsername.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        v.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [videos, initialSearchQuery]);

  const reelMaxMb = clampReelMaxSizeMb(moduleConfig.maxVideoSizeMb);

  const handleSelectReelFile = (file: File | null) => {
    setErrorMsg('');
    if (!file) {
      setVideoFile(null);
      return;
    }
    const validation = validateMediaUpload({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      category: 'reel',
      maxSizeMbOverride: reelMaxMb,
      ownerUid: currentUser.uid,
      currentAuthUid: currentUser.uid,
    });
    if (!validation.ok) {
      setVideoFile(null);
      setErrorMsg(validation.error || `Reel must be a valid video up to ${reelMaxMb} MB.`);
      return;
    }
    setVideoFile(file);
  };

  const handlePublishVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoFile) {
      setErrorMsg('Please choose a video file to upload.');
      return;
    }
    setUploading(true);
    setUploadProgress({
      bytesTransferred: 0,
      totalBytes: videoFile.size,
      percent: 0,
      state: 'running',
      speedBytesPerSec: 0,
      etaSeconds: null,
      fileName: videoFile.name,
    });
    setErrorMsg('');
    try {
      const parsedTags = tagsText
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const created = await uploadDiscoverVideo({
        author: currentUser,
        file: videoFile,
        caption,
        category,
        tags: parsedTags,
        visibility,
        spotifyTrack: attachedTrack,
        maxVideoSizeMb: reelMaxMb,
        onTaskCreated: (ctrl) => setUploadController(ctrl),
        onDetailedProgress: (prog) => setUploadProgress(prog),
      });
      setVideos((prev) => [created, ...prev]);
      setUploadOpen(false);
      setVideoFile(null);
      setCaption('');
      setTagsText('');
      setAttachedTrack(null);
      setUploadProgress(null);
      setUploadController(null);
      showToast('Reel published');
    } catch (err) {
      setErrorMsg(parseFriendlyFirestoreError(err, 'Reel upload failed.'));
      setUploadController(null);
    } finally {
      setUploading(false);
    }
  };

  const handleLikeReel = async (vid: DiscoverVideo, forceLikeOnly = false) => {
    if (forceLikeOnly && vid.isLiked) return;
    try {
      const res = await toggleLikeDiscoverVideo({
        videoId: vid.id,
        actor: currentUser,
      });
      setVideos((prev) =>
        prev.map((item) =>
          item.id === vid.id
            ? { ...item, isLiked: res.isLiked, likesCount: res.likesCount }
            : item
        )
      );
    } catch (err) {
      setErrorMsg(parseFriendlyFirestoreError(err));
    }
  };

  const handleSaveReel = async (vid: DiscoverVideo) => {
    try {
      const res = await toggleSaveDiscoverVideo(vid.id, currentUser.uid);
      setVideos((prev) =>
        prev.map((item) =>
          item.id === vid.id
            ? { ...item, isSaved: res.isSaved, savesCount: res.savesCount }
            : item
        )
      );
      showToast(res.isSaved ? 'Reel saved to bookmarks' : 'Removed from bookmarks');
    } catch (err) {
      setErrorMsg(parseFriendlyFirestoreError(err));
    }
  };

  const handleCopyReelLink = async (vid: DiscoverVideo) => {
    const url = `${window.location.origin}${window.location.pathname}?reel=${encodeURIComponent(vid.id)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      showToast('Reel link copied');
    } catch {
      showToast('Unable to copy link');
    }
  };

  const openComments = async (video: DiscoverVideo) => {
    setCommentTarget(video);
    setReplyingTo(null);
    setCommentInput('');
    setLoadingComments(true);
    try {
      const list = await fetchVideoComments(video.id, 60, currentUser.uid);
      setComments(list);
    } catch {
      setComments([]);
    } finally {
      setLoadingComments(false);
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentTarget || !commentInput.trim() || postingComment || commentTarget.commentsDisabled) {
      return;
    }
    setPostingComment(true);
    try {
      const created = await addDiscoverVideoComment({
        videoId: commentTarget.id,
        author: currentUser,
        text: commentInput,
        parentCommentId: replyingTo?.id,
        replyToAuthorUid: replyingTo?.authorUid,
        replyToAuthorName: replyingTo?.authorName,
      });
      setComments((prev) => [...prev, created]);
      setVideos((prev) =>
        prev.map((v) =>
          v.id === commentTarget.id ? { ...v, commentsCount: v.commentsCount + 1 } : v
        )
      );
      setCommentTarget((prev) =>
        prev && prev.id === commentTarget.id
          ? { ...prev, commentsCount: prev.commentsCount + 1 }
          : prev
      );
      setCommentInput('');
      setReplyingTo(null);
    } catch (err) {
      setErrorMsg(parseFriendlyFirestoreError(err, 'Failed to post comment.'));
    } finally {
      setPostingComment(false);
    }
  };

  const handleLikeComment = async (comment: DiscoverVideoComment) => {
    if (!commentTarget) return;
    const optimisticLiked = !comment.isLiked;
    const optimisticCount = Math.max(0, (comment.likesCount || 0) + (optimisticLiked ? 1 : -1));
    setComments((prev) =>
      prev.map((c) =>
        c.id === comment.id ? { ...c, isLiked: optimisticLiked, likesCount: optimisticCount } : c
      )
    );
    try {
      const res = await toggleLikeVideoComment(commentTarget.id, comment.id, currentUser.uid);
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id ? { ...c, isLiked: res.isLiked, likesCount: res.likesCount } : c
        )
      );
    } catch {
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id
            ? { ...c, isLiked: comment.isLiked, likesCount: comment.likesCount || 0 }
            : c
        )
      );
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!commentTarget) return;
    try {
      const nextCount = await deleteVideoComment(commentTarget.id, commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setVideos((prev) =>
        prev.map((v) => (v.id === commentTarget.id ? { ...v, commentsCount: nextCount } : v))
      );
      setCommentTarget((prev) => (prev ? { ...prev, commentsCount: nextCount } : null));
    } catch (err) {
      setErrorMsg(parseFriendlyFirestoreError(err, 'Unable to delete comment.'));
    }
  };

  const topComments = useMemo(
    () => comments.filter((c) => !c.parentCommentId),
    [comments]
  );
  const repliesByParent = useMemo(() => {
    const map = new Map<string, DiscoverVideoComment[]>();
    comments.forEach((c) => {
      if (!c.parentCommentId) return;
      const arr = map.get(c.parentCommentId) || [];
      arr.push(c);
      map.set(c.parentCommentId, arr);
    });
    return map;
  }, [comments]);

  const categories = [
    'All',
    ...(moduleConfig.videoCategories || [
      'Music',
      'Comedy',
      'Tech',
      'Gaming',
      'Education',
      'Lifestyle',
    ]),
  ];

  return (
    <div className="space-y-3">
      {/* Header Controls & Upload Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                selectedCategory === cat
                  ? 'bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A]'
                  : 'bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeHashtag && (
            <button
              type="button"
              onClick={() => setActiveHashtag('')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 text-xs font-semibold"
            >
              <Hash className="w-3 h-3" />
              {activeHashtag.replace(/^#/, '')}
              <X className="w-3 h-3" />
            </button>
          )}

          <select
            value={sortMode}
            onChange={(e) =>
              setSortMode(e.target.value as 'recommended' | 'trending' | 'latest')
            }
            className="h-8 px-2.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-xs text-slate-800 dark:text-[#E9EDEF]"
          >
            <option value="recommended">For You</option>
            <option value="trending">Trending</option>
            <option value="latest">Latest</option>
          </select>

          <div className="inline-flex rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('reels')}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'reels'
                  ? 'bg-slate-100 dark:bg-[#202C33] text-emerald-600 dark:text-[#25D366]'
                  : 'text-slate-500 dark:text-[#8696A0]'
              }`}
              title="Reels Vertical Player"
              aria-label="Reels player mode"
            >
              <Smartphone className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'grid'
                  ? 'bg-slate-100 dark:bg-[#202C33] text-emerald-600 dark:text-[#25D366]'
                  : 'text-slate-500 dark:text-[#8696A0]'
              }`}
              title="Reels Grid"
              aria-label="Reels grid mode"
            >
              <Grid className="w-4 h-4" />
            </button>
          </div>

          {moduleConfig.videoUploadEnabled && (
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#25D366] dark:hover:bg-[#1ebe5d] text-white dark:text-[#0B141A] text-xs font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Upload Reel</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="hover:underline">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-[#8696A0]">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-[#25D366]" />
          <span>Loading Reels...</span>
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-8 text-center space-y-2.5">
          <Film className="w-9 h-9 text-emerald-600 dark:text-[#25D366] mx-auto opacity-80" />
          <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
            No Reels yet in {selectedCategory}
          </p>
          <p className="text-xs text-slate-500 dark:text-[#8696A0]">
            Be the first creator to share a vertical reel or clip with the community.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          {filteredVideos.map((vid) => (
            <button
              key={vid.id}
              type="button"
              onClick={() => {
                setViewMode('reels');
                window.setTimeout(() => {
                  slideRefs.current[vid.id]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 60);
              }}
              className="group relative aspect-[9/14] rounded-xl overflow-hidden bg-slate-900 text-left"
            >
              {vid.thumbnailUrl ? (
                <img
                  src={vid.thumbnailUrl}
                  alt={vid.caption || 'Reel'}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <video
                  src={vid.videoUrl}
                  muted
                  playsInline
                  preload="metadata"
                  className="w-full h-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20" />
              <span className="absolute top-2 right-2 p-1 rounded-full bg-black/55 text-white">
                <Play className="w-3 h-3 fill-white" />
              </span>
              <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white">
                <span className="flex items-center gap-1">
                  <Eye className="w-3 h-3" />
                  {vid.viewsCount || 0}
                </span>
                <span className="flex items-center gap-1">
                  <Heart className={`w-3 h-3 ${vid.isLiked ? 'fill-rose-500 text-rose-500' : ''}`} />
                  {vid.likesCount}
                </span>
              </div>
            </button>
          ))}
        </div>
      ) : (
        /* Instagram-style Vertical Snap-Scrolling Reels Player */
        <div className="h-[calc(100dvh-215px)] min-h-[500px] max-h-[780px] w-full max-w-md mx-auto rounded-2xl overflow-y-auto snap-y snap-mandatory bg-black border border-slate-200 dark:border-[#222E35] shadow-2xl no-scrollbar">
          {filteredVideos.map((vid) => {
            const isFollowing = myAcceptedFollowingUids.has(vid.authorUid);
            return (
              <ReelSlide
                key={vid.id}
                video={vid}
                isOwner={vid.authorUid === currentUser.uid}
                isFollowingCreator={isFollowing}
                globalMuted={globalMuted}
                onToggleGlobalMute={() => setGlobalMuted((m) => !m)}
                registerNode={(el) => {
                  slideRefs.current[vid.id] = el;
                }}
                onToggleFollowCreator={async () => {
                  try {
                    if (isFollowing) {
                      await unfollowOrCancelFollow(currentUser.uid, vid.authorUid);
                    } else {
                      const creatorProf: DiscoverProfile = peopleMap.get(vid.authorUid) || {
                        uid: vid.authorUid,
                        fullName: vid.authorName,
                        username: vid.authorUsername,
                        usernameLower: vid.authorUsername.replace(/^@/, '').toLowerCase(),
                        avatarUrl: vid.authorAvatarUrl,
                        avatarColor: vid.authorAvatarColor,
                        about: '',
                        verified: Boolean(vid.authorVerified),
                        accountPrivacy: 'public',
                        discoverable: true,
                        followersCount: 0,
                        followingCount: 0,
                        postsCount: 0,
                        suspended: false,
                        updatedAtMs: Date.now(),
                      };
                      await followUser({ currentUser, targetProfile: creatorProf });
                    }
                    await onRefreshFollows();
                  } catch (err) {
                    setErrorMsg(parseFriendlyFirestoreError(err, 'Follow action failed.'));
                  }
                }}
                onToggleLike={(forceLikeOnly) => void handleLikeReel(vid, forceLikeOnly)}
                onToggleSave={() => void handleSaveReel(vid)}
                onOpenComments={() => void openComments(vid)}
                onShare={() => setShareTarget(vid)}
                onCopyLink={() => void handleCopyReelLink(vid)}
                onOpenOptions={() => setOptionsVideo(vid)}
                onOpenCreator={() => onOpenPublicProfile(vid.authorUid)}
                onClickMention={onOpenProfileHandle}
                onClickHashtag={(tag) => setActiveHashtag(tag)}
                onViewed={() => {
                  void recordUniqueVideoView(vid.id, currentUser.uid).then((nextViews) => {
                    if (typeof nextViews === 'number') {
                      setVideos((prev) =>
                        prev.map((x) => (x.id === vid.id ? { ...x, viewsCount: nextViews } : x))
                      );
                    }
                  });
                }}
              />
            );
          })}
        </div>
      )}

      {/* Upload Reel Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handlePublishVideo}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-5 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                Upload Discover Reel
              </h3>
              <button
                type="button"
                onClick={() => !uploading && setUploadOpen(false)}
                className="p-1 text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block p-4 rounded-xl border border-dashed border-slate-300 dark:border-[#2A3942] bg-slate-50 dark:bg-[#0B141A] text-center cursor-pointer hover:border-emerald-500 dark:hover:border-[#25D366]">
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/ogg,video/3gpp,video/*"
                disabled={uploading}
                onChange={(e) => {
                  handleSelectReelFile(e.target.files?.[0] || null);
                  e.currentTarget.value = '';
                }}
                className="hidden"
              />
              <Film className="w-6 h-6 text-emerald-600 dark:text-[#25D366] mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF]">
                {videoFile
                  ? `${videoFile.name} (${formatBytesCompact(videoFile.size)})`
                  : 'Choose Video File (MP4, WebM, MOV, MKV)'}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-[#8696A0] mt-0.5">
                Max {reelMaxMb} MB · Resumable direct upload (Pause / Resume / Cancel)
              </p>
            </label>

            <MentionAutocompleteInput
              multiline
              rows={3}
              value={caption}
              onChange={setCaption}
              currentUid={currentUser.uid}
              contacts={contacts}
              blockedUids={blockedUids}
              placeholder="Write a caption... (type @ to mention, # for hashtags)"
              className="w-full p-3 rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF] resize-none"
            />

            <div className="grid grid-cols-2 gap-3">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
              >
                {(moduleConfig.videoCategories || ['Entertainment', 'Music', 'Comedy', 'Tech']).map(
                  (c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  )
                )}
              </select>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'followers')}
                className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
              >
                <option value="public">Public (Explore)</option>
                <option value="followers">Followers Only</option>
              </select>
            </div>

            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="Tags (comma or space separated, e.g. music, vlog)"
              className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
            />

            {onOpenSpotifyPicker && (
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35]">
                <span className="text-xs text-slate-600 dark:text-[#8696A0] truncate">
                  {attachedTrack
                    ? `Track: ${attachedTrack.trackName} — ${attachedTrack.artistName}`
                    : 'Attach Spotify Soundtrack (optional)'}
                </span>
                {attachedTrack ? (
                  <button
                    type="button"
                    onClick={() => setAttachedTrack(null)}
                    className="text-xs text-rose-500 font-semibold shrink-0"
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenSpotifyPicker((t) => setAttachedTrack(t))}
                    className="px-2.5 py-1 rounded-lg bg-[#1DB954]/20 text-[#1DB954] text-[11px] font-bold shrink-0"
                  >
                    Pick Track
                  </button>
                )}
              </div>
            )}

            {uploadProgress && (
              <ResumableUploadProgressBar
                progress={uploadProgress}
                controller={uploadController}
                onDismissError={() => setUploadProgress(null)}
              />
            )}

            <button
              type="submit"
              disabled={uploading || !videoFile}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#25D366] dark:hover:bg-[#1ebe5d] text-white dark:text-[#0B141A] text-xs font-bold disabled:opacity-50"
            >
              {uploading ? 'Uploading Reel...' : 'Publish Reel'}
            </button>
          </form>
        </div>
      )}

      {/* Reel Comments + Likes + Nested Replies + Delete/Report Modal */}
      {commentTarget && (
        <div className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] flex flex-col max-h-[82vh] shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#222E35] flex items-center justify-between">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                Comments ({commentTarget.commentsCount})
              </h3>
              <button
                type="button"
                onClick={() => setCommentTarget(null)}
                className="p-1 text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {loadingComments ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-600 dark:text-[#25D366]" />
                </div>
              ) : commentTarget.commentsDisabled && topComments.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-[#8696A0] flex flex-col items-center gap-1.5">
                  <MessageSquareOff className="w-5 h-5" />
                  <span>Comments are turned off for this Reel.</span>
                </div>
              ) : topComments.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-[#8696A0] text-center py-6">
                  No comments yet. Start the conversation!
                </p>
              ) : (
                topComments.map((c) => {
                  const childReplies = repliesByParent.get(c.id) || [];
                  const renderCommentCard = (item: DiscoverVideoComment, isReply = false) => {
                    const canDelete =
                      item.authorUid === currentUser.uid ||
                      commentTarget.authorUid === currentUser.uid;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-start gap-2.5 ${isReply ? 'ml-8' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCommentTarget(null);
                            onOpenPublicProfile(item.authorUid);
                          }}
                          className="w-7 h-7 rounded-full flex items-center justify-center text-white text-[10px] font-bold shrink-0"
                          style={{ backgroundColor: item.authorAvatarColor || '#00A884' }}
                        >
                          {item.authorName.slice(0, 2).toUpperCase()}
                        </button>
                        <div className="flex-1 min-w-0 bg-slate-100 dark:bg-[#0B141A] rounded-xl px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-900 dark:text-[#E9EDEF]">
                              {item.authorName}
                            </span>
                            <span className="text-[10px] text-slate-500 dark:text-[#8696A0]">
                              {item.createdAtText}
                            </span>
                          </div>
                          {item.replyToAuthorName && (
                            <span className="text-[10px] text-emerald-600 dark:text-[#25D366] mr-1">
                              @{item.replyToAuthorName}
                            </span>
                          )}
                          <div className="text-xs text-slate-800 dark:text-[#E9EDEF]/90 mt-0.5 break-words">
                            <RichDiscoverText
                              text={item.text}
                              onClickMention={(handle) => {
                                setCommentTarget(null);
                                onOpenProfileHandle?.(handle);
                              }}
                              onClickHashtag={(tag) => {
                                setCommentTarget(null);
                                setActiveHashtag(tag);
                              }}
                            />
                          </div>
                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => void handleLikeComment(item)}
                                className={`inline-flex items-center gap-1 text-[10px] ${
                                  item.isLiked
                                    ? 'text-rose-500 font-semibold'
                                    : 'text-slate-500 dark:text-[#8696A0] hover:text-rose-500'
                                }`}
                              >
                                <Heart className={`w-3 h-3 ${item.isLiked ? 'fill-current' : ''}`} />
                                {(item.likesCount || 0) > 0 && item.likesCount}
                              </button>
                              {!commentTarget.commentsDisabled && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplyingTo({
                                      id: item.parentCommentId || item.id,
                                      authorUid: item.authorUid,
                                      authorName: item.authorName,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-[#25D366]"
                                >
                                  <Reply className="w-3 h-3" />
                                  Reply
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              {item.authorUid !== currentUser.uid && onReportComment && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onReportComment(
                                      { ...item, postId: commentTarget.id },
                                      'reel',
                                      commentTarget.id
                                    )
                                  }
                                  className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 dark:text-[#8696A0] hover:text-rose-500"
                                >
                                  <Flag className="w-3 h-3" />
                                  Report
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteComment(item.id)}
                                  className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 dark:text-[#8696A0] hover:text-rose-500"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  };
                  return (
                    <div key={c.id} className="space-y-2">
                      {renderCommentCard(c, false)}
                      {childReplies.map((r) => renderCommentCard(r, true))}
                    </div>
                  );
                })
              )}
            </div>

            {commentTarget.commentsDisabled ? (
              <div className="p-3 border-t border-slate-200 dark:border-[#222E35] text-center text-xs text-slate-500 dark:text-[#8696A0] bg-slate-50 dark:bg-[#0B141A]">
                Comments are disabled on this Reel.
              </div>
            ) : (
              <form
                onSubmit={handleSendComment}
                className="p-3 border-t border-slate-200 dark:border-[#222E35] space-y-2 bg-slate-50 dark:bg-[#0B141A]"
              >
                {replyingTo && (
                  <div className="flex items-center justify-between px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#182229] text-[11px] text-emerald-600 dark:text-[#25D366]">
                    <span>Replying to {replyingTo.authorName}</span>
                    <button type="button" onClick={() => setReplyingTo(null)}>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <MentionAutocompleteInput
                    value={commentInput}
                    onChange={setCommentInput}
                    currentUid={currentUser.uid}
                    contacts={contacts}
                    blockedUids={blockedUids}
                    maxLength={500}
                    dropdownPosition="top"
                    placeholder={
                      replyingTo
                        ? `Reply to ${replyingTo.authorName}...`
                        : 'Add a comment... (@ to mention)'
                    }
                    className="w-full h-9 px-3 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                  />
                  <button
                    type="submit"
                    disabled={postingComment || !commentInput.trim()}
                    className="w-9 h-9 rounded-xl bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A] flex items-center justify-center disabled:opacity-50 shrink-0"
                  >
                    {postingComment ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Share Reel to Chat Modal */}
      {shareTarget && (
        <div className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                Share Reel to Chat
              </h3>
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                className="text-slate-500 dark:text-[#8696A0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {conversations.slice(0, 15).map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={async () => {
                    if (onShareVideoToChat) {
                      await onShareVideoToChat(shareTarget, conv.id);
                    }
                    const nextShares = await incrementVideoShare({
                      videoId: shareTarget.id,
                      actor: currentUser,
                    });
                    setVideos((prev) =>
                      prev.map((v) =>
                        v.id === shareTarget.id ? { ...v, sharesCount: nextShares } : v
                      )
                    );
                    setShareTarget(null);
                    showToast('Reel shared to chat');
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#0B141A] hover:bg-slate-200 dark:hover:bg-[#202C33] text-left text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] flex items-center justify-between"
                >
                  <span className="truncate">{conv.name}</span>
                  <Send className="w-3.5 h-3.5 text-emerald-600 dark:text-[#25D366] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Three-Dot Options Menu for Reels */}
      <DiscoverOptionsMenu
        target={
          optionsVideo
            ? {
                kind: 'video',
                id: optionsVideo.id,
                authorUid: optionsVideo.authorUid,
                authorName: optionsVideo.authorName,
                authorUsername: optionsVideo.authorUsername,
                caption: optionsVideo.caption,
                visibility: optionsVideo.visibility,
                category: optionsVideo.category,
                tags: optionsVideo.tags || [],
                isSaved: Boolean(optionsVideo.isSaved),
                commentsDisabled: Boolean(optionsVideo.commentsDisabled),
              }
            : null
        }
        currentUid={currentUser.uid}
        isMutedAuthor={
          optionsVideo ? Boolean(userPrefs?.mutedUids.includes(optionsVideo.authorUid)) : false
        }
        isBlockedAuthor={optionsVideo ? blockedUids.has(optionsVideo.authorUid) : false}
        onClose={() => setOptionsVideo(null)}
        onToggleSave={() => {
          if (optionsVideo) void handleSaveReel(optionsVideo);
        }}
        onCopyLink={() => {
          if (optionsVideo) void handleCopyReelLink(optionsVideo);
        }}
        onShareToChat={() => {
          if (optionsVideo) setShareTarget(optionsVideo);
        }}
        onHide={() => {
          if (!optionsVideo) return;
          setVideos((prev) => prev.filter((v) => v.id !== optionsVideo.id));
          void hideDiscoverVideo(currentUser.uid, optionsVideo.id);
          showToast('Reel hidden');
        }}
        onNotInterested={() => {
          if (!optionsVideo) return;
          setVideos((prev) => prev.filter((v) => v.id !== optionsVideo.id));
          void markDiscoverNotInterested({
            uid: currentUser.uid,
            videoId: optionsVideo.id,
            authorUid: optionsVideo.authorUid,
            tags: optionsVideo.tags,
          });
          showToast('We will show fewer reels like this');
        }}
        onToggleMuteAuthor={() => {
          if (!optionsVideo) return;
          const muted = Boolean(userPrefs?.mutedUids.includes(optionsVideo.authorUid));
          if (muted) {
            void unmuteDiscoverAuthor(currentUser.uid, optionsVideo.authorUid);
            showToast(`Unmuted ${optionsVideo.authorUsername}`);
          } else {
            void muteDiscoverAuthor(currentUser.uid, optionsVideo.authorUid);
            setVideos((prev) => prev.filter((v) => v.authorUid !== optionsVideo.authorUid));
            showToast(`Muted ${optionsVideo.authorUsername}`);
          }
        }}
        onBlockAuthor={() => {
          if (!optionsVideo || !onBlockUser) return;
          void onBlockUser(optionsVideo.authorUid, optionsVideo.authorName).then(() => {
            setVideos((prev) => prev.filter((v) => v.authorUid !== optionsVideo.authorUid));
            showToast(`Blocked ${optionsVideo.authorName}`);
          });
        }}
        onReport={() => {
          if (optionsVideo) onReportVideo(optionsVideo);
        }}
        onOpenEdit={
          optionsVideo && optionsVideo.authorUid === currentUser.uid
            ? () => setEditingVideo(optionsVideo)
            : undefined
        }
        onToggleCommentsDisabled={
          optionsVideo && optionsVideo.authorUid === currentUser.uid
            ? async () => {
                const updated = await updateOwnDiscoverVideo({
                  videoId: optionsVideo.id,
                  commentsDisabled: !optionsVideo.commentsDisabled,
                });
                setVideos((prev) =>
                  prev.map((v) => (v.id === optionsVideo.id ? { ...v, ...updated } : v))
                );
                showToast(
                  updated.commentsDisabled ? 'Commenting turned off' : 'Commenting turned on'
                );
              }
            : undefined
        }
        onDelete={
          optionsVideo && optionsVideo.authorUid === currentUser.uid
            ? async () => {
                await deleteOwnOrAdminDiscoverVideo(optionsVideo.id);
                setVideos((prev) => prev.filter((v) => v.id !== optionsVideo.id));
                showToast('Reel deleted');
              }
            : undefined
        }
      />

      {/* Edit Reel Modal */}
      <EditDiscoverContentModal
        open={Boolean(editingVideo)}
        kind="video"
        initialCaption={editingVideo?.caption || ''}
        initialVisibility={editingVideo?.visibility || 'public'}
        initialCommentsDisabled={Boolean(editingVideo?.commentsDisabled)}
        initialCategory={editingVideo?.category || 'Entertainment'}
        categories={moduleConfig.videoCategories || ['Entertainment', 'Music', 'Comedy', 'Tech']}
        currentUid={currentUser.uid}
        contacts={contacts}
        blockedUids={blockedUids}
        onClose={() => setEditingVideo(null)}
        onSave={async (patch) => {
          if (!editingVideo) return;
          const updated = await updateOwnDiscoverVideo({
            videoId: editingVideo.id,
            caption: patch.caption,
            category: patch.category,
            visibility: patch.visibility,
            commentsDisabled: patch.commentsDisabled,
          });
          setVideos((prev) =>
            prev.map((v) => (v.id === editingVideo.id ? { ...v, ...updated } : v))
          );
          showToast('Reel updated');
        }}
      />

      {toastMsg && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[130] px-4 py-2 rounded-xl bg-slate-900/90 dark:bg-[#202C33] text-white text-xs font-medium shadow-xl border border-slate-700 dark:border-[#2A3942]">
          {toastMsg}
        </div>
      )}
    </div>
  );
};
