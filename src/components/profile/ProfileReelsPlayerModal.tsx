import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Edit3,
  Heart,
  Lock,
  MapPin,
  MessageCircle,
  Play,
  Send,
  Share2,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { DiscoverVideoComment } from '../../types';
import {
  addDiscoverVideoComment,
  deleteVideoComment,
  fetchVideoComments,
  recordUniqueVideoView,
  toggleLikeDiscoverVideo,
  toggleLikeVideoComment,
  toggleSaveDiscoverVideo,
} from '../../services/discoverVideoService';
import {
  deleteProfileReelWithMedia,
  trackProfileMediaBandwidth,
  updateProfileReelMetadata,
  type ProfileMediaVisibility,
  type ProfileVideoRecord,
} from '../../services/profileMediaService';
import { Avatar } from '../Avatar';

// In-memory playback position cache so returning to a Reel resumes smoothly
const playbackPositionCache = new Map<string, number>();

interface ProfileReelsPlayerModalProps {
  reels: ProfileVideoRecord[];
  initialIndex: number;
  currentUser: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  onClose: () => void;
  onUpdateReel: (updated: ProfileVideoRecord) => void;
  onDeleteReel: (videoId: string) => void;
  onShareLink?: (reel: ProfileVideoRecord) => void;
}

export const ProfileReelsPlayerModal: React.FC<ProfileReelsPlayerModalProps> = ({
  reels,
  initialIndex,
  currentUser,
  onClose,
  onUpdateReel,
  onDeleteReel,
  onShareLink,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const lastTapRef = useRef<Record<string, number>>({});
  const [activeIndex, setActiveIndex] = useState(Math.max(0, Math.min(initialIndex, reels.length - 1)));
  const [muted, setMuted] = useState(false);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [progressMap, setProgressMap] = useState<Record<string, { cur: number; dur: number }>>({});
  const [heartBurstId, setHeartBurstId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  // Comments drawer
  const [commentsReel, setCommentsReel] = useState<ProfileVideoRecord | null>(null);
  const [comments, setComments] = useState<DiscoverVideoComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<DiscoverVideoComment | null>(null);
  const [commentBusy, setCommentBusy] = useState(false);

  // Edit modal (owner only)
  const [editReel, setEditReel] = useState<ProfileVideoRecord | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editVisibility, setEditVisibility] = useState<ProfileMediaVisibility>('public');
  const [editBusy, setEditBusy] = useState(false);

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 2200);
  }, []);

  // Scroll to initial slide on mount
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTop = activeIndex * el.clientHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Observe active vertical slide for smooth autoplay/pause
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = Number((entry.target as HTMLElement).dataset.index);
            if (Number.isFinite(idx)) setActiveIndex(idx);
          }
        }
      },
      { root, threshold: [0.6] }
    );
    const children = root.querySelectorAll('[data-reel-slide]');
    children.forEach((c) => observer.observe(c));
    return () => observer.disconnect();
  }, [reels.length]);

  // Play active video, pause & remember position for inactive videos
  useEffect(() => {
    const current = reels[activeIndex];
    reels.forEach((r, idx) => {
      const v = videoRefs.current[r.id];
      if (!v) return;
      if (idx === activeIndex) {
        const savedPos = playbackPositionCache.get(r.id);
        if (savedPos && Number.isFinite(savedPos) && savedPos > 0.5 && v.currentTime < 0.5) {
          try {
            v.currentTime = savedPos;
          } catch {
            // ignore seek before metadata
          }
        }
        v.muted = muted;
        void v.play().catch(() => {
          // Browser autoplay policy fallback
          v.muted = true;
          setMuted(true);
          void v.play().catch(() => {});
        });
        setPausedMap((prev) => ({ ...prev, [r.id]: false }));
        if (r.visibilityMode !== 'private') {
          void recordUniqueVideoView(r.id, currentUser.uid).then((nextViews) => {
            if (typeof nextViews === 'number') {
              onUpdateReel({ ...r, viewsCount: nextViews });
            }
          });
        }
        // Conservative session bandwidth estimate on active playback
        if (r.fileSizeBytes) {
          trackProfileMediaBandwidth(currentUser.uid, Math.min(r.fileSizeBytes, 5 * 1024 * 1024));
        }
      } else {
        if (v.currentTime > 0) playbackPositionCache.set(r.id, v.currentTime);
        v.pause();
      }
    });
    return () => {
      if (current) {
        const v = videoRefs.current[current.id];
        if (v && v.currentTime > 0) playbackPositionCache.set(current.id, v.currentTime);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, muted, reels.length]);

  // Keyboard navigation (ArrowUp / ArrowDown / Escape)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (commentsReel || editReel) return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowDown' && activeIndex < reels.length - 1) {
        e.preventDefault();
        scrollToSlide(activeIndex + 1);
      } else if (e.key === 'ArrowUp' && activeIndex > 0) {
        e.preventDefault();
        scrollToSlide(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, reels.length, commentsReel, editReel]);

  const scrollToSlide = (idx: number) => {
    const root = containerRef.current;
    if (!root) return;
    const targetIdx = Math.max(0, Math.min(idx, reels.length - 1));
    root.scrollTo({ top: targetIdx * root.clientHeight, behavior: 'smooth' });
    setActiveIndex(targetIdx);
  };

  const handleToggleLike = async (reel: ProfileVideoRecord, forceLike = false) => {
    if (forceLike && reel.isLiked) return;
    const optimisticLiked = !reel.isLiked;
    const optimisticCount = Math.max(0, reel.likesCount + (optimisticLiked ? 1 : -1));
    onUpdateReel({ ...reel, isLiked: optimisticLiked, likesCount: optimisticCount });
    try {
      const res = await toggleLikeDiscoverVideo({ videoId: reel.id, actor: currentUser });
      onUpdateReel({ ...reel, isLiked: res.isLiked, likesCount: res.likesCount });
    } catch {
      onUpdateReel(reel);
      flash('Could not update like.');
    }
  };

  const handleToggleSave = async (reel: ProfileVideoRecord) => {
    const optimisticSaved = !reel.isSaved;
    const optimisticCount = Math.max(0, (reel.savesCount || 0) + (optimisticSaved ? 1 : -1));
    onUpdateReel({ ...reel, isSaved: optimisticSaved, savesCount: optimisticCount });
    try {
      const res = await toggleSaveDiscoverVideo(reel.id, currentUser.uid);
      onUpdateReel({ ...reel, isSaved: res.isSaved, savesCount: res.savesCount });
      flash(res.isSaved ? 'Saved to your profile' : 'Removed from saved');
    } catch {
      onUpdateReel(reel);
      flash('Could not update bookmark.');
    }
  };

  const handleStageTap = (reel: ProfileVideoRecord) => {
    const now = Date.now();
    const last = lastTapRef.current[reel.id] || 0;
    lastTapRef.current[reel.id] = now;
    if (now - last < 280) {
      setHeartBurstId(reel.id);
      window.setTimeout(() => setHeartBurstId((p) => (p === reel.id ? null : p)), 650);
      void handleToggleLike(reel, true);
      return;
    }
    const v = videoRefs.current[reel.id];
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => {});
      setPausedMap((prev) => ({ ...prev, [reel.id]: false }));
    } else {
      playbackPositionCache.set(reel.id, v.currentTime);
      v.pause();
      setPausedMap((prev) => ({ ...prev, [reel.id]: true }));
    }
  };

  const openComments = async (reel: ProfileVideoRecord) => {
    setCommentsReel(reel);
    setReplyTo(null);
    setCommentsLoading(true);
    try {
      const list = await fetchVideoComments(reel.id, 60, currentUser.uid);
      setComments(list);
    } catch {
      setComments([]);
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsReel || !commentText.trim() || commentBusy) return;
    setCommentBusy(true);
    try {
      const created = await addDiscoverVideoComment({
        videoId: commentsReel.id,
        author: currentUser,
        text: commentText,
        parentCommentId: replyTo ? replyTo.parentCommentId || replyTo.id : undefined,
        replyToAuthorUid: replyTo?.authorUid,
        replyToAuthorName: replyTo?.authorName,
      });
      setComments((prev) => [...prev, created]);
      setCommentText('');
      setReplyTo(null);
      onUpdateReel({ ...commentsReel, commentsCount: commentsReel.commentsCount + 1 });
      setCommentsReel((prev) => (prev ? { ...prev, commentsCount: prev.commentsCount + 1 } : prev));
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Comment failed.');
    } finally {
      setCommentBusy(false);
    }
  };

  const handleLikeComment = async (c: DiscoverVideoComment) => {
    if (!commentsReel) return;
    setComments((prev) =>
      prev.map((x) =>
        x.id === c.id
          ? { ...x, isLiked: !x.isLiked, likesCount: Math.max(0, x.likesCount + (!x.isLiked ? 1 : -1)) }
          : x
      )
    );
    try {
      const res = await toggleLikeVideoComment(commentsReel.id, c.id, currentUser.uid);
      setComments((prev) =>
        prev.map((x) => (x.id === c.id ? { ...x, isLiked: res.isLiked, likesCount: res.likesCount } : x))
      );
    } catch {
      // keep silent
    }
  };

  const handleDeleteComment = async (c: DiscoverVideoComment) => {
    if (!commentsReel) return;
    try {
      const nextCount = await deleteVideoComment(commentsReel.id, c.id);
      setComments((prev) => prev.filter((x) => x.id !== c.id));
      onUpdateReel({ ...commentsReel, commentsCount: nextCount });
      setCommentsReel((prev) => (prev ? { ...prev, commentsCount: nextCount } : prev));
    } catch {
      flash('Could not delete comment.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editReel || editBusy) return;
    setEditBusy(true);
    try {
      const res = await updateProfileReelMetadata({
        videoId: editReel.id,
        caption: editCaption,
        location: editLocation,
        visibility: editVisibility,
      });
      onUpdateReel({
        ...editReel,
        caption: res.caption,
        location: res.location || undefined,
        visibilityMode: res.visibilityMode,
        visibility: res.visibilityMode === 'followers' ? 'followers' : 'public',
        tags: res.tags,
      });
      setEditReel(null);
      flash('Reel updated');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleDeleteReel = async (reel: ProfileVideoRecord) => {
    try {
      await deleteProfileReelWithMedia(reel);
      onDeleteReel(reel.id);
      if (reels.length <= 1) onClose();
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  if (reels.length === 0) return null;

  return (
    <div className="fixed inset-0 z-[95] bg-black text-white flex flex-col">
      {/* Top Overlay Header */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-3 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent">
        <div className="pointer-events-auto flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md text-[11px] font-semibold border border-white/15">
            {activeIndex + 1} / {reels.length}
          </span>
          {notice && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-600/90 text-[11px] font-semibold">
              {notice}
            </span>
          )}
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center"
            aria-label={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center"
            aria-label="Close Reels player"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Vertical Swipe Feed */}
      <div
        ref={containerRef}
        className="flex-1 overflow-y-scroll snap-y snap-mandatory overscroll-contain scrollbar-none"
      >
        {reels.map((reel, idx) => {
          // Intelligent bandwidth-saving preload: auto ONLY for active, metadata for adjacent, none for others
          const dist = Math.abs(idx - activeIndex);
          const preloadMode: 'auto' | 'metadata' | 'none' =
            dist === 0 ? 'auto' : dist === 1 ? 'metadata' : 'none';
          const isOwner = reel.authorUid === currentUser.uid;
          const prog = progressMap[reel.id] || { cur: 0, dur: reel.durationSec || 0 };
          const pct = prog.dur > 0 ? Math.min(100, (prog.cur / prog.dur) * 100) : 0;

          return (
            <div
              key={reel.id}
              data-reel-slide
              data-index={idx}
              className="relative w-full h-[100dvh] snap-start shrink-0 bg-black flex items-center justify-center overflow-hidden select-none"
            >
              <video
                ref={(el) => {
                  videoRefs.current[reel.id] = el;
                }}
                src={dist <= 2 ? reel.videoUrl : undefined}
                poster={reel.thumbnailUrl}
                playsInline
                loop
                muted={muted}
                preload={preloadMode}
                onClick={() => handleStageTap(reel)}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (Math.abs((progressMap[reel.id]?.cur || 0) - v.currentTime) >= 0.25) {
                    setProgressMap((prev) => ({
                      ...prev,
                      [reel.id]: { cur: v.currentTime, dur: Number.isFinite(v.duration) ? v.duration : reel.durationSec || 0 },
                    }));
                  }
                }}
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) {
                    setProgressMap((prev) => ({ ...prev, [reel.id]: { cur: e.currentTarget.currentTime, dur: d } }));
                  }
                }}
                className="w-full h-full object-contain cursor-pointer"
              />

              {pausedMap[reel.id] && (
                <button
                  type="button"
                  onClick={() => handleStageTap(reel)}
                  className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/55 backdrop-blur-md border border-white/20 flex items-center justify-center"
                >
                  <Play className="w-7 h-7 fill-white ml-0.5" />
                </button>
              )}

              {heartBurstId === reel.id && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
                  <Heart className="w-20 h-20 text-rose-500 fill-rose-500 drop-shadow-2xl" />
                </div>
              )}

              {/* Bottom gradient & info */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
              <div className="absolute left-3 right-16 bottom-[max(2.2rem,env(safe-area-inset-bottom,0px))] z-10 space-y-1.5">
                <div className="flex items-center gap-2">
                  <Avatar name={reel.authorName} src={reel.authorAvatarUrl} color={reel.authorAvatarColor} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">{reel.authorName}</p>
                    <div className="flex items-center gap-1.5 text-[11px] text-white/75">
                      <span>{reel.authorUsername}</span>
                      {reel.visibilityMode === 'private' && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/60 text-amber-300 text-[10px]">
                          <Lock className="w-2.5 h-2.5" /> Private
                        </span>
                      )}
                      {reel.visibilityMode === 'followers' && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/60 text-emerald-300 text-[10px]">
                          <Users className="w-2.5 h-2.5" /> Followers
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {reel.caption && <p className="text-xs text-white/95 line-clamp-3">{reel.caption}</p>}
                {reel.location && (
                  <p className="text-[11px] text-white/75 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#25D366]" /> {reel.location}
                  </p>
                )}
              </div>

              {/* Right vertical action rail */}
              <div className="absolute right-2.5 bottom-[max(2.4rem,env(safe-area-inset-bottom,0px))] z-20 flex flex-col items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => void handleToggleLike(reel)}
                  className="flex flex-col items-center gap-0.5"
                >
                  <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center">
                    <Heart className={`w-5 h-5 ${reel.isLiked ? 'text-rose-500 fill-rose-500' : 'text-white'}`} />
                  </span>
                  <span className="text-[10px] font-semibold">{reel.likesCount}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void openComments(reel)}
                  className="flex flex-col items-center gap-0.5"
                >
                  <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center">
                    <MessageCircle className="w-5 h-5 text-white" />
                  </span>
                  <span className="text-[10px] font-semibold">{reel.commentsCount}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleSave(reel)}
                  className="flex flex-col items-center gap-0.5"
                >
                  <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center">
                    <Bookmark className={`w-5 h-5 ${reel.isSaved ? 'text-[#25D366] fill-[#25D366]' : 'text-white'}`} />
                  </span>
                  <span className="text-[10px] font-semibold">{reel.savesCount || 0}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (onShareLink) onShareLink(reel);
                    else if (navigator.clipboard) {
                      void navigator.clipboard.writeText(reel.videoUrl).then(() => flash('Link copied'));
                    }
                  }}
                  className="flex flex-col items-center gap-0.5"
                >
                  <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center">
                    <Share2 className="w-5 h-5 text-white" />
                  </span>
                  <span className="text-[10px] font-semibold">Share</span>
                </button>

                {isOwner && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditReel(reel);
                        setEditCaption(reel.caption);
                        setEditLocation(reel.location || '');
                        setEditVisibility(reel.visibilityMode);
                      }}
                      className="w-10 h-10 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center"
                      aria-label="Edit Reel"
                    >
                      <Edit3 className="w-4 h-4 text-white" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteReel(reel)}
                      className="w-10 h-10 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center"
                      aria-label="Delete Reel"
                    >
                      <Trash2 className="w-4 h-4 text-rose-400" />
                    </button>
                  </>
                )}
              </div>

              {/* Desktop prev/next arrows */}
              {reels.length > 1 && (
                <div className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 flex-col gap-2">
                  <button
                    type="button"
                    disabled={activeIndex === 0}
                    onClick={() => scrollToSlide(activeIndex - 1)}
                    className="w-9 h-9 rounded-full bg-black/50 border border-white/15 flex items-center justify-center disabled:opacity-30"
                  >
                    <ChevronUp className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex === reels.length - 1}
                    onClick={() => scrollToSlide(activeIndex + 1)}
                    className="w-9 h-9 rounded-full bg-black/50 border border-white/15 flex items-center justify-center disabled:opacity-30"
                  >
                    <ChevronDown className="w-5 h-5" />
                  </button>
                </div>
              )}

              {/* Bottom playback scrubber */}
              <div className="absolute inset-x-0 bottom-[max(0.5rem,env(safe-area-inset-bottom,0px))] px-3 z-20">
                <input
                  type="range"
                  min={0}
                  max={prog.dur > 0 ? prog.dur : 1}
                  step={0.1}
                  value={Math.min(prog.cur, prog.dur || 1)}
                  onChange={(e) => {
                    const v = videoRefs.current[reel.id];
                    const next = Number(e.target.value);
                    if (v && Number.isFinite(next)) {
                      v.currentTime = next;
                      setProgressMap((prev) => ({ ...prev, [reel.id]: { cur: next, dur: prog.dur } }));
                    }
                  }}
                  aria-label="Playback progress"
                  className="w-full h-1 accent-[#25D366] cursor-pointer"
                  style={{
                    background: `linear-gradient(to right, #25D366 ${pct}%, rgba(255,255,255,0.25) ${pct}%)`,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Comments Drawer */}
      {commentsReel && (
        <div
          className="fixed inset-0 z-[100] bg-black/65 flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setCommentsReel(null)}
        >
          <div
            className="w-full sm:max-w-md max-h-[75dvh] bg-[#111B21] border border-[#222E35] rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between">
              <h3 className="text-sm font-bold">Comments ({commentsReel.commentsCount})</h3>
              <button type="button" onClick={() => setCommentsReel(null)} className="p-1 text-[#8696A0]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {commentsLoading ? (
                <p className="text-xs text-[#8696A0] text-center py-6">Loading comments...</p>
              ) : comments.length === 0 ? (
                <p className="text-xs text-[#8696A0] text-center py-6">No comments yet. Say hello!</p>
              ) : (
                comments.map((cm) => (
                  <div key={cm.id} className={`flex items-start gap-2.5 ${cm.parentCommentId ? 'ml-8' : ''}`}>
                    <Avatar name={cm.authorName} src={cm.authorAvatarUrl} color={cm.authorAvatarColor} size="xs" />
                    <div className="flex-1 min-w-0 bg-[#202C33] rounded-xl px-3 py-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold truncate">{cm.authorName}</span>
                        <span className="text-[#8696A0]">{cm.createdAtText}</span>
                      </div>
                      <p className="text-xs text-[#E9EDEF] mt-0.5 break-words">{cm.text}</p>
                      <div className="mt-1.5 flex items-center gap-3 text-[10px] text-[#8696A0]">
                        <button type="button" onClick={() => void handleLikeComment(cm)} className={cm.isLiked ? 'text-rose-400 font-semibold' : ''}>
                          ♥ {cm.likesCount}
                        </button>
                        <button type="button" onClick={() => setReplyTo(cm)}>Reply</button>
                        {(cm.authorUid === currentUser.uid || commentsReel.authorUid === currentUser.uid) && (
                          <button type="button" onClick={() => void handleDeleteComment(cm)} className="text-rose-400">
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleSubmitComment} className="p-3 border-t border-[#222E35] space-y-1.5">
              {replyTo && (
                <div className="flex items-center justify-between text-[11px] text-[#25D366] px-2">
                  <span>Replying to {replyTo.authorName}</span>
                  <button type="button" onClick={() => setReplyTo(null)} className="text-[#8696A0]">Cancel</button>
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a comment..."
                  className="flex-1 h-10 px-3.5 rounded-full bg-[#202C33] text-xs focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
                <button
                  type="submit"
                  disabled={commentBusy || !commentText.trim()}
                  className="w-10 h-10 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Owner Edit Modal */}
      {editReel && (
        <div
          className="fixed inset-0 z-[105] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setEditReel(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#111B21] border border-[#222E35] rounded-2xl p-4 space-y-3"
          >
            <h3 className="text-sm font-bold">Edit Reel</h3>
            <textarea
              rows={3}
              maxLength={1500}
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value)}
              className="w-full p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs resize-none"
              placeholder="Caption, #hashtags, @mentions"
            />
            <input
              type="text"
              maxLength={80}
              value={editLocation}
              onChange={(e) => setEditLocation(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs"
              placeholder="Location (optional)"
            />
            <select
              value={editVisibility}
              onChange={(e) => setEditVisibility(e.target.value as ProfileMediaVisibility)}
              className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs"
            >
              <option value="public">Public</option>
              <option value="followers">Followers only</option>
              <option value="private">Private (Only me)</option>
            </select>
            <div className="flex gap-2 justify-end pt-1">
              <button type="button" onClick={() => setEditReel(null)} className="px-3 py-1.5 rounded-lg bg-[#202C33] text-xs">
                Cancel
              </button>
              <button type="submit" disabled={editBusy} className="px-4 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50">
                {editBusy ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
