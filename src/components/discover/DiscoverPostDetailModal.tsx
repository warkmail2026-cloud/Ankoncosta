import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Copy,
  Eye,
  Flag,
  Heart,
  Loader2,
  MessageCircle,
  MessageSquareOff,
  MoreHorizontal,
  Music2,
  Repeat2,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { ContactRecord, DiscoverComment, DiscoverPost } from '../../types';
import { VerifiedBadge } from '../VerifiedBadge';
import {
  addDiscoverComment,
  deletePostComment,
  fetchPostComments,
  parseFriendlyFirestoreError,
  recordUniquePostView,
  toggleLikePostComment,
} from '../../services/discoverService';
import { MentionAutocompleteInput, RichDiscoverText } from './DiscoverRichText';

interface DiscoverPostDetailModalProps {
  post: DiscoverPost | null;
  currentUser: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  contacts?: ContactRecord[];
  blockedUids?: Set<string>;
  isFollowingAuthor: boolean;
  onClose: () => void;
  onToggleLike: (post: DiscoverPost) => void;
  onToggleSave: (post: DiscoverPost) => void;
  onToggleRepost?: (post: DiscoverPost) => void;
  onShareToChat: (post: DiscoverPost) => void;
  onCopyLink: (post: DiscoverPost) => void;
  onOpenOptions: (post: DiscoverPost) => void;
  onOpenProfileUid?: (uid: string) => void;
  onOpenProfileHandle?: (handle: string) => void;
  onClickHashtag?: (tag: string) => void;
  onFollowAuthor?: (authorUid: string) => void;
  onUpdatePostCounts: (
    postId: string,
    patch: Partial<Pick<DiscoverPost, 'commentsCount' | 'viewsCount'>>
  ) => void;
  onReportComment: (comment: DiscoverComment, postId: string) => void;
}

export const DiscoverPostDetailModal: React.FC<DiscoverPostDetailModalProps> = ({
  post,
  currentUser,
  contacts,
  blockedUids,
  isFollowingAuthor,
  onClose,
  onToggleLike,
  onToggleSave,
  onToggleRepost,
  onShareToChat,
  onCopyLink,
  onOpenOptions,
  onOpenProfileUid,
  onOpenProfileHandle,
  onClickHashtag,
  onFollowAuthor,
  onUpdatePostCounts,
  onReportComment,
}) => {
  const [comments, setComments] = useState<DiscoverComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [replyingTo, setReplyingTo] = useState<DiscoverComment | null>(null);
  const [error, setError] = useState('');
  const [heartBurst, setHeartBurst] = useState(false);

  useEffect(() => {
    if (!post) {
      setComments([]);
      setReplyingTo(null);
      setCommentText('');
      setError('');
      return;
    }
    let cancelled = false;
    setLoadingComments(true);
    setError('');
    void fetchPostComments(post.id, 80, currentUser.uid)
      .then((list) => {
        if (!cancelled) setComments(list);
      })
      .catch(() => {
        if (!cancelled) setComments([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingComments(false);
      });

    void recordUniquePostView(post.id, currentUser.uid).then((nextViews) => {
      if (!cancelled && typeof nextViews === 'number') {
        onUpdatePostCounts(post.id, { viewsCount: nextViews });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [post?.id, currentUser.uid]);

  if (!post) return null;

  const isOwnPost = post.authorUid === currentUser.uid;
  const topComments = comments.filter((c) => !c.parentCommentId);
  const repliesByParent = new Map<string, DiscoverComment[]>();
  comments.forEach((c) => {
    if (c.parentCommentId) {
      const list = repliesByParent.get(c.parentCommentId) || [];
      list.push(c);
      repliesByParent.set(c.parentCommentId, list);
    }
  });

  const handleDoubleTapMedia = () => {
    if (!post.isLiked) {
      onToggleLike(post);
    }
    setHeartBurst(true);
    window.setTimeout(() => setHeartBurst(false), 650);
  };

  const handleSubmitComment = async () => {
    const clean = commentText.trim();
    if (!clean || submitting || post.commentsDisabled) return;
    setSubmitting(true);
    setError('');
    try {
      const created = await addDiscoverComment({
        postId: post.id,
        author: {
          uid: currentUser.uid,
          name: currentUser.name,
          username: currentUser.username,
          avatar: currentUser.avatar,
          avatarColor: currentUser.avatarColor,
          verified: currentUser.verified,
        },
        text: clean,
        parentCommentId: replyingTo ? replyingTo.parentCommentId || replyingTo.id : undefined,
        replyToAuthorUid: replyingTo?.authorUid,
        replyToAuthorName: replyingTo?.authorName,
      });
      setComments((prev) => [...prev, created]);
      setCommentText('');
      setReplyingTo(null);
      onUpdatePostCounts(post.id, { commentsCount: post.commentsCount + 1 });
    } catch (err) {
      setError(parseFriendlyFirestoreError(err, 'Failed to post comment.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLikeComment = async (c: DiscoverComment) => {
    const optimisticLiked = !c.isLiked;
    const optimisticCount = Math.max(0, (c.likesCount || 0) + (optimisticLiked ? 1 : -1));
    setComments((prev) =>
      prev.map((item) =>
        item.id === c.id ? { ...item, isLiked: optimisticLiked, likesCount: optimisticCount } : item
      )
    );
    try {
      const res = await toggleLikePostComment(post.id, c.id, currentUser.uid);
      setComments((prev) =>
        prev.map((item) =>
          item.id === c.id ? { ...item, isLiked: res.isLiked, likesCount: res.likesCount } : item
        )
      );
    } catch {
      setComments((prev) =>
        prev.map((item) =>
          item.id === c.id ? { ...item, isLiked: c.isLiked, likesCount: c.likesCount || 0 } : item
        )
      );
    }
  };

  const handleDeleteComment = async (c: DiscoverComment) => {
    try {
      const nextCount = await deletePostComment(post.id, c.id);
      setComments((prev) => prev.filter((item) => item.id !== c.id));
      onUpdatePostCounts(post.id, { commentsCount: nextCount });
    } catch (err) {
      setError(parseFriendlyFirestoreError(err, 'Unable to delete comment.'));
    }
  };

  const renderCommentRow = (c: DiscoverComment, isReply = false) => {
    const canDelete = c.authorUid === currentUser.uid || isOwnPost;
    return (
      <div key={c.id} className={`flex items-start gap-2.5 ${isReply ? 'ml-9 mt-2' : ''}`}>
        {c.authorAvatarUrl ? (
          <img
            src={c.authorAvatarUrl}
            alt={c.authorName}
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-full object-cover shrink-0 mt-0.5 cursor-pointer"
            onClick={() => onOpenProfileUid?.(c.authorUid)}
          />
        ) : (
          <div
            onClick={() => onOpenProfileUid?.(c.authorUid)}
            className="w-7 h-7 rounded-full flex items-center justify-center text-white text-[11px] font-semibold shrink-0 mt-0.5 cursor-pointer"
            style={{ backgroundColor: c.authorAvatarColor || '#00A884' }}
          >
            {c.authorName.charAt(0).toUpperCase()}
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="text-xs text-slate-800 dark:text-[#E9EDEF] leading-relaxed break-words">
            <button
              type="button"
              onClick={() => onOpenProfileUid?.(c.authorUid)}
              className="font-semibold mr-1.5 hover:underline inline-flex items-center gap-1 align-middle"
            >
              <span>{c.authorName}</span>
              {c.authorVerified && <VerifiedBadge size="xs" />}
            </button>
            {c.replyToAuthorName && (
              <span className="text-[11px] text-emerald-600 dark:text-[#00A884] mr-1">
                @{c.replyToAuthorName}
              </span>
            )}
            <RichDiscoverText
              text={c.text}
              onClickMention={onOpenProfileHandle}
              onClickHashtag={(tag) => {
                onClose();
                onClickHashtag?.(tag);
              }}
            />
          </div>
          <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-500 dark:text-[#8696A0]">
            <span>{c.createdAtText}</span>
            {(c.likesCount || 0) > 0 && (
              <span>
                {c.likesCount} {c.likesCount === 1 ? 'like' : 'likes'}
              </span>
            )}
            {!post.commentsDisabled && (
              <button
                type="button"
                onClick={() => setReplyingTo(c)}
                className="font-medium hover:text-slate-900 dark:hover:text-[#E9EDEF]"
              >
                Reply
              </button>
            )}
            {c.authorUid !== currentUser.uid && (
              <button
                type="button"
                onClick={() => onReportComment(c, post.id)}
                className="hover:text-rose-500 flex items-center gap-0.5"
                title="Report comment"
              >
                <Flag size={10} />
                Report
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => handleDeleteComment(c)}
                className="hover:text-rose-500 flex items-center gap-0.5"
                title="Delete comment"
              >
                <Trash2 size={10} />
                Delete
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleLikeComment(c)}
          className={`p-1.5 rounded-full shrink-0 ${
            c.isLiked
              ? 'text-rose-500'
              : 'text-slate-400 dark:text-[#8696A0] hover:text-rose-500'
          }`}
          aria-label="Like comment"
        >
          <Heart size={13} className={c.isLiked ? 'fill-current' : ''} />
        </button>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92dvh] bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] rounded-2xl shadow-2xl overflow-hidden flex flex-col md:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left: Visual / Media / Spotify stage */}
        <div
          onDoubleClick={handleDoubleTapMedia}
          className="relative md:w-[56%] bg-slate-950 flex items-center justify-center min-h-[260px] max-h-[48dvh] md:max-h-[90dvh] select-none overflow-hidden"
        >
          {post.mediaUrl ? (
            post.mediaType === 'video' ? (
              <video
                src={post.mediaUrl}
                controls
                playsInline
                preload="metadata"
                className="w-full h-full object-contain max-h-[48vh] md:max-h-[88vh] bg-black"
              />
            ) : (
              <img
                src={post.mediaUrl}
                alt={post.caption || 'Post'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain max-h-[48vh] md:max-h-[88vh]"
              />
            )
          ) : (
            <div className="p-8 max-w-md text-center space-y-4">
              <p className="text-lg sm:text-xl font-medium text-white leading-relaxed whitespace-pre-wrap">
                <RichDiscoverText
                  text={post.caption}
                  mentionClassName="text-emerald-400 font-semibold hover:underline cursor-pointer"
                  hashtagClassName="text-sky-400 font-semibold hover:underline cursor-pointer"
                  onClickMention={onOpenProfileHandle}
                  onClickHashtag={(tag) => {
                    onClose();
                    onClickHashtag?.(tag);
                  }}
                />
              </p>
            </div>
          )}

          {heartBurst && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <Heart size={72} className="text-rose-500 fill-rose-500 drop-shadow-2xl" />
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="md:hidden absolute top-3 right-3 w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center"
            aria-label="Close detail"
          >
            <X size={18} />
          </button>
        </div>

        {/* Right: Author, Caption, Actions, Comments */}
        <div className="flex-1 flex flex-col min-h-0 max-h-[44vh] md:max-h-[90vh]">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-[#222E35] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              {post.authorAvatarUrl ? (
                <img
                  src={post.authorAvatarUrl}
                  alt={post.authorName}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover cursor-pointer shrink-0"
                  onClick={() => onOpenProfileUid?.(post.authorUid)}
                />
              ) : (
                <div
                  onClick={() => onOpenProfileUid?.(post.authorUid)}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-semibold cursor-pointer shrink-0"
                  style={{ backgroundColor: post.authorAvatarColor || '#00A884' }}
                >
                  {post.authorName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onOpenProfileUid?.(post.authorUid)}
                    className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate hover:underline"
                  >
                    {post.authorName}
                  </button>
                  {post.authorVerified && <VerifiedBadge size="xs" />}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                  {post.authorUsername} · {post.createdAtText}
                  {post.editedAtMs ? ' · Edited' : ''}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {!isOwnPost && onFollowAuthor && (
                <button
                  type="button"
                  onClick={() => onFollowAuthor(post.authorUid)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    isFollowingAuthor
                      ? 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF]'
                      : 'bg-emerald-600 dark:bg-[#00A884] text-white dark:text-[#111B21]'
                  }`}
                >
                  {isFollowingAuthor ? 'Following' : 'Follow'}
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenOptions(post)}
                className="p-2 rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                aria-label="Post options"
              >
                <MoreHorizontal size={18} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="hidden md:flex p-2 rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                aria-label="Close post"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Scrollable Caption + Comments */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
            {post.mediaUrl && post.caption && (
              <div className="text-sm text-slate-800 dark:text-[#E9EDEF] leading-relaxed whitespace-pre-wrap">
                <button
                  type="button"
                  onClick={() => onOpenProfileUid?.(post.authorUid)}
                  className="font-semibold mr-1.5 hover:underline"
                >
                  {post.authorUsername}
                </button>
                <RichDiscoverText
                  text={post.caption}
                  onClickMention={onOpenProfileHandle}
                  onClickHashtag={(tag) => {
                    onClose();
                    onClickHashtag?.(tag);
                  }}
                />
              </div>
            )}

            {post.spotifyTrack && (
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942]">
                {post.spotifyTrack.albumArtUrl ? (
                  <img
                    src={post.spotifyTrack.albumArtUrl}
                    alt={post.spotifyTrack.trackName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-lg object-cover shrink-0"
                  />
                ) : (
                  <Music2 size={18} className="text-emerald-500 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                    {post.spotifyTrack.trackName}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                    {post.spotifyTrack.artistName}
                  </div>
                </div>
              </div>
            )}

            <div className="border-t border-slate-100 dark:border-[#222E35] pt-3">
              {loadingComments ? (
                <div className="py-8 flex justify-center">
                  <Loader2 size={20} className="animate-spin text-emerald-500" />
                </div>
              ) : post.commentsDisabled && topComments.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-[#8696A0] flex flex-col items-center gap-1.5">
                  <MessageSquareOff size={20} />
                  <span>Comments are turned off for this post.</span>
                </div>
              ) : topComments.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-[#8696A0]">
                  No comments yet. Be the first to comment.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {topComments.map((c) => (
                    <div key={c.id}>
                      {renderCommentRow(c, false)}
                      {(repliesByParent.get(c.id) || []).map((reply) => renderCommentRow(reply, true))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Action Bar & Composer */}
          <div className="border-t border-slate-200 dark:border-[#222E35] px-4 py-2.5 space-y-2 shrink-0 bg-white dark:bg-[#111B21]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleLike(post)}
                  className={`p-2 rounded-full transition-colors ${
                    post.isLiked
                      ? 'text-rose-500'
                      : 'text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]'
                  }`}
                  aria-label="Like"
                >
                  <Heart size={20} className={post.isLiked ? 'fill-current' : ''} />
                </button>
                <span className="text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] mr-1">
                  {post.likesCount}
                </span>
                <span className="p-2 text-slate-700 dark:text-[#E9EDEF] flex items-center gap-1">
                  <MessageCircle size={19} />
                  <span className="text-xs font-semibold">{post.commentsCount}</span>
                </span>
                {onToggleRepost && (
                  <button
                    type="button"
                    onClick={() => onToggleRepost(post)}
                    className={`p-2 rounded-full ${
                      post.isReposted
                        ? 'text-emerald-600 dark:text-[#00A884]'
                        : 'text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]'
                    }`}
                    aria-label="Repost"
                  >
                    <Repeat2 size={19} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onShareToChat(post)}
                  className="p-2 rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                  aria-label="Share to chat"
                  title="Send to Nexus Chat"
                >
                  <Send size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => onCopyLink(post)}
                  className="p-2 rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                  aria-label="Copy link"
                  title="Copy post link"
                >
                  <Copy size={17} />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-[#8696A0]"
                  title="Unique views"
                >
                  <Eye size={14} />
                  {post.viewsCount || 0}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleSave(post)}
                  className={`p-2 rounded-full ${
                    post.isSaved
                      ? 'text-amber-500'
                      : 'text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]'
                  }`}
                  aria-label="Save post"
                >
                  <Bookmark size={19} className={post.isSaved ? 'fill-current' : ''} />
                </button>
              </div>
            </div>

            {error && (
              <div className="text-[11px] text-rose-500">{error}</div>
            )}

            {post.commentsDisabled ? (
              <div className="py-2 text-center text-xs text-slate-500 dark:text-[#8696A0] bg-slate-100 dark:bg-[#202C33] rounded-xl">
                Comments are disabled on this post.
              </div>
            ) : (
              <div>
                {replyingTo && (
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-emerald-600 dark:text-[#00A884] px-1">
                    <span>Replying to {replyingTo.authorName}</span>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(null)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <MentionAutocompleteInput
                    value={commentText}
                    onChange={setCommentText}
                    currentUid={currentUser.uid}
                    contacts={contacts}
                    blockedUids={blockedUids}
                    maxLength={500}
                    dropdownPosition="top"
                    placeholder="Add a comment... (@ to mention)"
                    onSubmitEnter={handleSubmitComment}
                    className="w-full rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] px-3 py-2 text-xs text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0] focus:outline-none focus:border-emerald-500 dark:focus:border-[#00A884]"
                  />
                  <button
                    type="button"
                    disabled={submitting || !commentText.trim()}
                    onClick={handleSubmitComment}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 dark:bg-[#00A884] text-white dark:text-[#111B21] text-xs font-semibold disabled:opacity-50 shrink-0"
                  >
                    {submitting ? <Loader2 size={14} className="animate-spin" /> : 'Post'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
