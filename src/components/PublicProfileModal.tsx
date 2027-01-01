import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Flag,
  Grid3X3,
  Heart,
  Image as ImageIcon,
  Link2,
  List,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Music,
  Play,
  Repeat2,
  Reply,
  Send,
  Share2,
  ShieldAlert,
  ShieldBan,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  DiscoverAccountPrivacy,
  DiscoverComment,
  DiscoverFollowRecord,
  DiscoverPost,
  DiscoverProfile,
  DiscoverVideo,
  PlanTierConfig,
  StoryHighlight,
  SubscriptionPlanId,
} from '../types';
import {
  isPublicPlanBadgeActive,
  PublicPlanBadgeEntry,
  subscribePublicPlanBadgeForUser,
} from '../services/planPaymentService';
import { SubscriptionPlanTag } from './SubscriptionPlanTag';
import {
  addDiscoverComment,
  deleteOwnDiscoverPost,
  fetchFollowEdge,
  fetchPostComments,
  fetchProfileFollowConnections,
  fetchPublicUserProfileFull,
  fetchUserDiscoverPosts,
  followUser,
  parseFriendlyFirestoreError,
  toggleLikeDiscoverPost,
  unfollowOrCancelFollow,
  updateDiscoverPrivacySettings,
  uploadDiscoverMedia,
} from '../services/discoverService';
import {
  fetchUserDiscoverVideos,
  fetchUserHighlights,
  fetchUserRepostedPosts,
  fetchUserTaggedPosts,
  toggleRepostDiscoverPost,
} from '../services/profileSocialService';
import { Avatar } from './Avatar';
import { SlidingProfileAvatar } from './SlidingProfileAvatar';
import { VerifiedBadge, VipBadge } from './VerifiedBadge';
import { MarketplaceIdentityBadges } from './marketplace/MarketplaceIdentityBadges';
import { ProfileMarketplaceSection } from './marketplace/ProfileMarketplaceSection';
import {
  OfficialAdminAvatarRing,
  OfficialAdminBadges,
  OfficialAdminOnlineDot,
  OfficialAdminProfileBackdrop,
  OfficialAdminSubtitle,
} from './OfficialAdminBadges';
import { useScrollRestoration } from '../hooks/useScrollRestoration';
import {
  MAX_NICKNAME_LENGTH,
  resolveDisplayNameWithNickname,
  sanitizeNicknameInput,
} from '../services/nicknameService';
import {
  WinterFreezeAvatarFrame,
  WinterFreezeProfileBackdrop,
  WinterFreezeScreenOverlay,
} from './SeasonalAnimationSystem';
import {
  FacebookFriendEdge,
  MutualFriendsSummary,
  acceptFacebookFriendRequest,
  computeMutualFriendsForTarget,
  fetchFriendEdgeBetween,
  removeFacebookFriendEdge,
  sendFacebookFriendRequest,
} from '../services/facebookFriendsService';
import { MutualFriendsModal, MutualFriendsStack } from './discover/FacebookFriendsHub';

interface PublicProfileModalProps {
  targetUid: string;
  initialProfile?: DiscoverProfile | null;
  currentUser: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  viewerLastSeen?: 'Everyone' | 'My contacts' | 'Nobody';
  onClose: () => void;
  onMessageUser: (profile: DiscoverProfile) => void;
  onBlockToggle: (profile: DiscoverProfile, currentlyBlocked: boolean) => Promise<void> | void;
  onReportUser: (profile: DiscoverProfile) => void;
  onReportPost: (post: DiscoverPost) => void;
  onSharePost?: (post: DiscoverPost) => void;
  onFollowStateChanged?: () => void;
  onOpenOtherProfile?: (uid: string) => void;
  isAdminProfileHidden?: boolean;
  isAdminChatHidden?: boolean;
  isOfficialAdmin?: boolean;
  officialAdminTitle?: string;
  onOpenSupportChat?: () => void;
  customNickname?: string;
  onSetNickname?: (targetUid: string, nickname: string) => Promise<void>;
  isVerifiedPeer?: boolean;
  isVipPeer?: boolean;
  peerPlanBadge?: PublicPlanBadgeEntry | null;
  planConfigs?: Record<SubscriptionPlanId, PlanTierConfig>;
  peerVerifiedMap?: Record<string, boolean>;
}

export const PublicProfileModal: React.FC<PublicProfileModalProps> = ({
  targetUid,
  initialProfile,
  currentUser,
  blockedUids,
  blockedByPeerUids,
  viewerLastSeen,
  onClose,
  onMessageUser,
  onBlockToggle,
  onReportUser,
  onReportPost,
  onSharePost,
  onFollowStateChanged,
  onOpenOtherProfile,
  isAdminProfileHidden = false,
  isAdminChatHidden = false,
  isOfficialAdmin = false,
  officialAdminTitle = 'OFFICIAL NEXUS ADMIN',
  onOpenSupportChat,
  customNickname = '',
  onSetNickname,
  isVerifiedPeer = false,
  isVipPeer = false,
  peerPlanBadge = null,
  planConfigs,
  peerVerifiedMap,
}) => {
  const isOwnProfile = targetUid === currentUser.uid;
  const isBlockedByMe = blockedUids.has(targetUid);
  const isBlockedByPeer = blockedByPeerUids.has(targetUid);
  const isEitherBlocked = !isOwnProfile && (isBlockedByMe || isBlockedByPeer);

  const [livePeerBadge, setLivePeerBadge] = useState<PublicPlanBadgeEntry | null>(peerPlanBadge);
  const [subNowMs, setSubNowMs] = useState(() => Date.now());

  useEffect(() => {
    setLivePeerBadge(peerPlanBadge);
  }, [peerPlanBadge, targetUid]);

  useEffect(() => {
    if (!targetUid || isAdminProfileHidden || isEitherBlocked) return;
    return subscribePublicPlanBadgeForUser(targetUid, (entry) => {
      setLivePeerBadge(entry);
    });
  }, [targetUid, isAdminProfileHidden, isEitherBlocked]);

  const effectiveBadgeRaw = livePeerBadge ?? peerPlanBadge;
  useEffect(() => {
    setSubNowMs(Date.now());
    const exp = Number(effectiveBadgeRaw?.expiresAtMs || 0);
    if (!exp || exp <= 0) return;
    const remaining = exp - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(
      () => setSubNowMs(Date.now()),
      Math.min(2_147_000_000, remaining + 40)
    );
    return () => window.clearTimeout(timer);
  }, [effectiveBadgeRaw?.expiresAtMs, effectiveBadgeRaw?.planId]);

  const activePeerBadge =
    !isAdminProfileHidden && !isEitherBlocked && isPublicPlanBadgeActive(effectiveBadgeRaw, subNowMs)
      ? effectiveBadgeRaw
      : null;
  const activePeerPlanName = activePeerBadge
    ? activePeerBadge.planName || planConfigs?.[activePeerBadge.planId]?.name
    : undefined;
  const effectiveIsVipPeer = Boolean(
    activePeerBadge?.vipBadge || (isVipPeer && !effectiveBadgeRaw?.expiresAtMs)
  );
  const effectiveIsVerifiedPeer = Boolean(
    activePeerBadge?.blueVerified || isVerifiedPeer || peerVerifiedMap?.[targetUid]
  );

  const [profile, setProfile] = useState<DiscoverProfile | null>(initialProfile || null);
  const [followEdge, setFollowEdge] = useState<DiscoverFollowRecord | null>(null);
  const [posts, setPosts] = useState<DiscoverPost[]>([]);
  const [reels, setReels] = useState<DiscoverVideo[]>([]);
  const [reposts, setReposts] = useState<DiscoverPost[]>([]);
  const [taggedPosts, setTaggedPosts] = useState<DiscoverPost[]>([]);
  const [highlights, setHighlights] = useState<StoryHighlight[]>([]);
  const [activeContentTab, setActiveContentTab] = useState<'posts' | 'reels' | 'reposts' | 'tagged'>('posts');
  const [postsLayout, setPostsLayout] = useState<'feed' | 'grid'>('feed');
  const [activeHighlight, setActiveHighlight] = useState<StoryHighlight | null>(null);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [selectedReel, setSelectedReel] = useState<DiscoverVideo | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [followBusy, setFollowBusy] = useState(false);
  const [friendEdge, setFriendEdge] = useState<FacebookFriendEdge | null>(null);
  const [friendBusy, setFriendBusy] = useState(false);
  const [unfriendConfirm, setUnfriendConfirm] = useState(false);
  const [mutualSummary, setMutualSummary] = useState<MutualFriendsSummary>({
    count: 0,
    friends: [],
  });
  const [mutualModalOpen, setMutualModalOpen] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState(customNickname || '');
  const [nicknameBusy, setNicknameBusy] = useState(false);
  const [nicknameSaved, setNicknameSaved] = useState(false);
  const [nicknameError, setNicknameError] = useState('');

  // Edit own Discover bio/privacy modal state
  const [editingPrivacy, setEditingPrivacy] = useState(false);
  const [draftPrivacy, setDraftPrivacy] = useState<DiscoverAccountPrivacy>('public');
  const [draftDiscoverable, setDraftDiscoverable] = useState(true);
  const [draftAbout, setDraftAbout] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);

  // Followers/Following modal list
  const [connectionsModal, setConnectionsModal] = useState<'followers' | 'following' | null>(null);
  const [connectionsList, setConnectionsList] = useState<DiscoverFollowRecord[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsError, setConnectionsError] = useState('');

  // Post comments drawer
  const [activeCommentsPost, setActiveCommentsPost] = useState<DiscoverPost | null>(null);
  const [comments, setComments] = useState<DiscoverComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [replyTarget, setReplyTarget] = useState<{
    commentId: string;
    authorUid: string;
    authorName: string;
  } | null>(null);
  const [commentSubmitting, setCommentSubmitting] = useState(false);

  const coverInputRef = useRef<HTMLInputElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  useScrollRestoration([targetUid, activeContentTab], bodyScrollRef);

  useEffect(() => {
    setNicknameDraft(customNickname || '');
    setNicknameSaved(false);
    setNicknameError('');
  }, [targetUid, customNickname]);

  const resolvedProfileName =
    profile && !isOwnProfile && !isAdminProfileHidden
      ? resolveDisplayNameWithNickname(
          profile.uid,
          profile.fullName,
          customNickname ? { [profile.uid]: customNickname } : undefined
        )
      : {
          displayName: isAdminProfileHidden ? 'Administrator' : profile?.fullName || 'Public Profile',
          originalName: profile?.fullName || 'Public Profile',
          nickname: '',
          hasCustomNickname: false,
        };

  const loadProfileData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [loadedProfile, edge, fbEdge, mutual] = await Promise.all([
        fetchPublicUserProfileFull(targetUid, viewerLastSeen),
        !isOwnProfile && !isEitherBlocked
          ? fetchFollowEdge(currentUser.uid, targetUid).catch(() => null)
          : Promise.resolve(null),
        !isOwnProfile && !isEitherBlocked
          ? fetchFriendEdgeBetween(currentUser.uid, targetUid).catch(() => null)
          : Promise.resolve(null),
        !isOwnProfile && !isEitherBlocked
          ? computeMutualFriendsForTarget(currentUser.uid, targetUid).catch(() => ({
              count: 0,
              friends: [],
            }))
          : Promise.resolve({ count: 0, friends: [] }),
      ]);

      if (!loadedProfile) {
        setError('This public profile is unavailable or has been restricted.');
        setLoading(false);
        return;
      }

      setProfile(loadedProfile);
      setFollowEdge(edge);
      setFriendEdge(fbEdge);
      setMutualSummary(mutual);
      setUnfriendConfirm(false);
      setDraftPrivacy(loadedProfile.accountPrivacy);
      setDraftDiscoverable(loadedProfile.discoverable);
      setDraftAbout(loadedProfile.about || '');

      const isApprovedFollower = edge?.status === 'accepted';
      const isPrivateAcc = loadedProfile.accountPrivacy === 'private';
      if (!isEitherBlocked && !loadedProfile.suspended) {
        const [userPosts, userReels, userReposts, userTagged, userHighlights] = await Promise.all([
          fetchUserDiscoverPosts({
            targetUid,
            currentUid: currentUser.uid,
            isApprovedFollower,
            isPrivateAccount: isPrivateAcc,
          }).catch(() => []),
          fetchUserDiscoverVideos({
            targetUid,
            currentUid: currentUser.uid,
            isApprovedFollower,
            isPrivateAccount: isPrivateAcc,
          }).catch(() => []),
          fetchUserRepostedPosts({
            targetUid,
            currentUid: currentUser.uid,
            isApprovedFollower,
            isPrivateAccount: isPrivateAcc,
            blockedUids,
            blockedByPeerUids,
          }).catch(() => []),
          fetchUserTaggedPosts({
            targetUid,
            currentUid: currentUser.uid,
            isApprovedFollower,
            isPrivateAccount: isPrivateAcc,
            blockedUids,
            blockedByPeerUids,
          }).catch(() => []),
          !isPrivateAcc || isOwnProfile || isApprovedFollower
            ? fetchUserHighlights(targetUid).catch(() => [])
            : Promise.resolve([]),
        ]);
        setPosts(userPosts);
        setReels(userReels);
        setReposts(userReposts);
        setTaggedPosts(userTagged);
        setHighlights(userHighlights);
      } else {
        setPosts([]);
        setReels([]);
        setReposts([]);
        setTaggedPosts([]);
        setHighlights([]);
      }
    } catch (err) {
      setError(parseFriendlyFirestoreError(err, 'Unable to load public profile.'));
    } finally {
      setLoading(false);
    }
  }, [targetUid, viewerLastSeen, isOwnProfile, isEitherBlocked, currentUser.uid, blockedUids, blockedByPeerUids]);

  useEffect(() => {
    void loadProfileData();
  }, [loadProfileData]);

  const isPrivateLocked =
    !isOwnProfile &&
    profile?.accountPrivacy === 'private' &&
    followEdge?.status !== 'accepted';

  const handleFollowAction = async () => {
    if (!profile || isOwnProfile || isEitherBlocked || followBusy) return;
    setFollowBusy(true);
    setError('');
    try {
      if (followEdge) {
        const prev = await unfollowOrCancelFollow(currentUser.uid, profile.uid);
        setFollowEdge(null);
        if (prev === 'accepted') {
          setProfile((p) =>
            p ? { ...p, followersCount: Math.max(0, p.followersCount - 1) } : p
          );
        }
      } else {
        const created = await followUser({
          currentUser,
          targetProfile: profile,
        });
        setFollowEdge(created);
        if (created.status === 'accepted') {
          setProfile((p) => (p ? { ...p, followersCount: p.followersCount + 1 } : p));
        }
      }
      onFollowStateChanged?.();
    } catch (err) {
      setError(parseFriendlyFirestoreError(err, 'Unable to update follow status.'));
    } finally {
      setFollowBusy(false);
    }
  };

  const handleFriendAction = async (
    action: 'send' | 'accept' | 'cancel' | 'decline' | 'unfriend'
  ) => {
    if (!profile || isOwnProfile || isEitherBlocked || friendBusy) return;
    setFriendBusy(true);
    setError('');
    try {
      if (action === 'send') {
        const created = await sendFacebookFriendRequest({
          fromUser: currentUser,
          toProfile: profile,
        });
        setFriendEdge(created);
      } else if (action === 'accept' && friendEdge) {
        const updated = await acceptFacebookFriendRequest(friendEdge, currentUser);
        setFriendEdge(updated);
      } else if (friendEdge) {
        await removeFacebookFriendEdge(
          friendEdge.id,
          friendEdge.followerUid,
          friendEdge.targetUid
        );
        setFriendEdge(null);
        setUnfriendConfirm(false);
      }
      onFollowStateChanged?.();
    } catch (err) {
      setError(parseFriendlyFirestoreError(err, 'Unable to update friend status.'));
    } finally {
      setFriendBusy(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isOwnProfile) return;
    setCoverUploading(true);
    setError('');
    try {
      const url = await uploadDiscoverMedia(currentUser.uid, 'cover', file, 'cover');
      await updateDiscoverPrivacySettings(currentUser.uid, { coverUrl: url });
      setProfile((p) => (p ? { ...p, coverUrl: url } : p));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cover upload failed.');
    } finally {
      setCoverUploading(false);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const handleSavePrivacy = async () => {
    if (!isOwnProfile || savingSettings) return;
    setSavingSettings(true);
    try {
      await updateDiscoverPrivacySettings(currentUser.uid, {
        accountPrivacy: draftPrivacy,
        discoverable: draftDiscoverable,
        about: draftAbout,
      });
      setProfile((p) =>
        p
          ? {
              ...p,
              accountPrivacy: draftPrivacy,
              discoverable: draftDiscoverable,
              about: draftAbout.trim(),
            }
          : p
      );
      setEditingPrivacy(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Discover settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const openConnections = async (direction: 'followers' | 'following') => {
    if (!profile || isEitherBlocked || isPrivateLocked) return;
    setConnectionsModal(direction);
    setConnectionsLoading(true);
    setConnectionsError('');
    try {
      const list = await fetchProfileFollowConnections(profile.uid, direction);
      setConnectionsList(list);
    } catch (err) {
      setConnectionsList([]);
      setConnectionsError(parseFriendlyFirestoreError(err, `Unable to load ${direction}.`));
    } finally {
      setConnectionsLoading(false);
    }
  };

  const handleLikePost = async (post: DiscoverPost) => {
    if (isEitherBlocked) return;
    const optimisticLiked = !post.isLiked;
    const optimisticCount = Math.max(0, post.likesCount + (optimisticLiked ? 1 : -1));
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id ? { ...p, isLiked: optimisticLiked, likesCount: optimisticCount } : p
      )
    );
    try {
      const res = await toggleLikeDiscoverPost(post.id, currentUser.uid);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id ? { ...p, isLiked: res.isLiked, likesCount: res.likesCount } : p
        )
      );
    } catch {
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
    }
  };

  const handleOpenComments = async (post: DiscoverPost) => {
    setActiveCommentsPost(post);
    setReplyTarget(null);
    setCommentsLoading(true);
    try {
      const list = await fetchPostComments(post.id);
      setComments(list);
    } catch {
      setComments([]);
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCommentsPost || !commentText.trim() || commentSubmitting) return;
    setCommentSubmitting(true);
    try {
      const added = await addDiscoverComment({
        postId: activeCommentsPost.id,
        author: currentUser,
        text: commentText,
        parentCommentId: replyTarget?.commentId,
        replyToAuthorUid: replyTarget?.authorUid,
        replyToAuthorName: replyTarget?.authorName,
      });
      setComments((prev) => [...prev, added]);
      setCommentText('');
      setReplyTarget(null);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === activeCommentsPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p
        )
      );
    } catch (err) {
      setError(parseFriendlyFirestoreError(err, 'Unable to post comment.'));
    } finally {
      setCommentSubmitting(false);
    }
  };

  const handleDeletePost = async (post: DiscoverPost) => {
    if (post.authorUid !== currentUser.uid) return;
    try {
      await deleteOwnDiscoverPost(post.id, currentUser.uid);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      setProfile((p) => (p ? { ...p, postsCount: Math.max(0, p.postsCount - 1) } : p));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete post.');
    }
  };

  const handleRepostPost = async (post: DiscoverPost) => {
    if (isEitherBlocked) return;
    try {
      const res = await toggleRepostDiscoverPost(post.id, post.authorUid, currentUser.uid);
      const patch = (list: DiscoverPost[]) =>
        list.map((p) =>
          p.id === post.id
            ? { ...p, isReposted: res.isReposted, repostsCount: res.repostsCount }
            : p
        );
      setPosts(patch);
      setReposts(patch);
      setTaggedPosts(patch);
    } catch (err) {
      setError(parseFriendlyFirestoreError(err, 'Unable to update repost.'));
    }
  };

  const handleShareProfile = async () => {
    if (!profile) return;
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?user=${encodeURIComponent(profile.username.replace(/^@/, ''))}`
        : profile.username;
    const text = `View ${profile.fullName} (${profile.username}) on Nexus Chat Pro`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: profile.fullName, text, url });
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center sm:p-4 animate-fade-in">
      <div className="relative w-full h-full sm:h-auto sm:max-h-[92dvh] sm:max-w-xl bg-[#0B141A] sm:rounded-2xl border border-[#222E35] shadow-2xl flex flex-col overflow-hidden">
        <WinterFreezeScreenOverlay />
        {/* Top Header */}
        <div className="shrink-0 safe-header px-4 bg-[#111B21] border-b border-[#222E35] flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#E9EDEF] hover:bg-[#202C33] transition-colors"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2
                  className={`text-base font-semibold truncate ${
                    isOfficialAdmin && !isAdminProfileHidden
                      ? 'text-[#34D399]'
                      : 'text-[#E9EDEF]'
                  }`}
                >
                  {isAdminProfileHidden
                    ? 'Administrator'
                    : profile
                      ? resolvedProfileName.displayName
                      : 'Public Profile'}
                </h2>
                {!isAdminProfileHidden &&
                  (isOfficialAdmin ? (
                    <OfficialAdminBadges size="xs" showPill />
                  ) : (
                    <>
                      {Boolean(profile?.verified || isVerifiedPeer || peerVerifiedMap?.[targetUid] || (isOwnProfile && currentUser.verified)) && (
                        <VerifiedBadge size="sm" />
                      )}
                      {isVipPeer && <VipBadge size="sm" />}
                    </>
                  ))}
              </div>
              {profile && (
                <p className="text-xs text-[#8696A0] truncate">
                  {isAdminProfileHidden ? 'Protected Super Admin Account' : profile.username}
                </p>
              )}
            </div>
          </div>
          {profile && !isOwnProfile && (
            <button
              type="button"
              onClick={() => onReportUser(profile)}
              className="px-2.5 py-1.5 rounded-lg text-xs text-[#8696A0] hover:text-amber-400 hover:bg-[#202C33] flex items-center gap-1 transition-colors"
            >
              <Flag className="w-3.5 h-3.5" />
              Report
            </button>
          )}
        </div>

        {/* Body */}
        <div
          ref={bodyScrollRef}
          className="flex-1 overflow-y-auto"
          onScroll={(e) => {
            const img = e.currentTarget.querySelector<HTMLElement>('[data-cover-parallax="true"]');
            if (img) {
              const offset = Math.min(34, Math.max(0, e.currentTarget.scrollTop * 0.25));
              img.style.transform = `translate3d(0, ${offset}px, 0) scale(1.06)`;
            }
          }}
        >
          {loading ? (
            <div className="p-5 space-y-4 animate-pulse">
              <div className="h-36 rounded-xl bg-[#111B21]" />
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-full bg-[#202C33]" />
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-40 bg-[#202C33] rounded" />
                  <div className="h-3 w-28 bg-[#111B21] rounded" />
                </div>
              </div>
              <div className="h-24 rounded-xl bg-[#111B21]" />
            </div>
          ) : !profile ? (
            <div className="p-10 text-center space-y-3">
              <ShieldAlert className="w-10 h-10 text-amber-400 mx-auto" />
              <p className="text-sm text-[#E9EDEF]">{error || 'Profile not found.'}</p>
            </div>
          ) : (
            <div>
              {/* Cover Photo */}
              <div className="animate-cover-reveal relative h-36 sm:h-44 bg-gradient-to-br from-[#06382E] via-[#111B21] to-[#0E2430] overflow-hidden">
                {profile.coverUrl && !isEitherBlocked && (
                  <img
                    data-cover-parallax="true"
                    src={profile.coverUrl}
                    alt={`${profile.fullName} cover`}
                    className="w-full h-full object-cover will-change-transform"
                  />
                )}
                <WinterFreezeProfileBackdrop variant="cover" />
                {isOwnProfile && (
                  <>
                    <input
                      ref={coverInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleCoverUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={coverUploading}
                      onClick={() => coverInputRef.current?.click()}
                      className="z-20 absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-[#111B21]/85 hover:bg-[#111B21] border border-[#222E35] text-xs font-medium text-[#E9EDEF] flex items-center gap-1.5 backdrop-blur-sm transition-colors"
                    >
                      {coverUploading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25D366]" />
                      ) : (
                        <Camera className="w-3.5 h-3.5 text-[#25D366]" />
                      )}
                      {coverUploading ? 'Uploading...' : 'Change cover'}
                    </button>
                  </>
                )}
              </div>

              {/* Avatar & Identity Header */}
              <div
                className={`relative overflow-hidden px-5 pb-5 border-b border-[#222E35] ${
                  isOfficialAdmin && !isAdminProfileHidden
                    ? 'official-admin-spotlight-card'
                    : 'bg-[#111B21]/60'
                }`}
              >
                {isOfficialAdmin && !isAdminProfileHidden && <OfficialAdminProfileBackdrop />}
                <WinterFreezeProfileBackdrop variant="header" />
                <div className="relative z-10 mt-3 flex items-end justify-between gap-3">
                  <WinterFreezeAvatarFrame>
                    <div className="animate-avatar-zoom rounded-full p-1 bg-[#040B10] inline-block relative z-10">
                      {isOfficialAdmin && !isAdminProfileHidden ? (
                        <OfficialAdminAvatarRing size="xl">
                          <SlidingProfileAvatar
                            uid={profile.uid}
                            name={profile.fullName}
                            src={isEitherBlocked ? undefined : profile.avatarUrl}
                            color={profile.avatarColor}
                            size="xl"
                            isOnline={!isEitherBlocked && Boolean(profile.online)}
                            enabled={!isOwnProfile && !isEitherBlocked && !isAdminProfileHidden}
                          />
                        </OfficialAdminAvatarRing>
                      ) : !isAdminProfileHidden &&
                        Boolean(
                          profile.verified ||
                            effectiveIsVerifiedPeer ||
                            (isOwnProfile && currentUser.verified)
                        ) ? (
                        <div
                          className={
                            effectiveIsVipPeer ? 'nx-vip-verified-frame' : 'nx-blue-verified-frame'
                          }
                        >
                          <SlidingProfileAvatar
                            uid={profile.uid}
                            name={profile.fullName}
                            src={isEitherBlocked ? undefined : profile.avatarUrl}
                            color={profile.avatarColor}
                            size="xl"
                            isOnline={!isEitherBlocked && Boolean(profile.online)}
                            enabled={!isOwnProfile && !isEitherBlocked && !isAdminProfileHidden}
                          />
                        </div>
                      ) : (
                        <SlidingProfileAvatar
                          uid={profile.uid}
                          name={profile.fullName}
                          src={isEitherBlocked ? undefined : profile.avatarUrl}
                          color={profile.avatarColor}
                          size="xl"
                          isOnline={!isEitherBlocked && Boolean(profile.online)}
                          enabled={!isOwnProfile && !isEitherBlocked && !isAdminProfileHidden}
                        />
                      )}
                    </div>
                  </WinterFreezeAvatarFrame>
                  <div className="flex items-center gap-2 pt-2">
                    {profile.accountPrivacy === 'private' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202C33] border border-[#2A3942] text-[11px] font-medium text-[#E9EDEF]">
                        <Lock className="w-3 h-3 text-[#25D366]" />
                        Private
                      </span>
                    )}
                    {profile.suspended && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-[11px] font-semibold text-rose-400">
                        Suspended
                      </span>
                    )}
                  </div>
                </div>

                <div className="relative z-10 mt-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3
                      className={`text-xl font-bold ${
                        isOfficialAdmin && !isAdminProfileHidden
                          ? 'text-[#6EE7B7]'
                          : 'text-[#E9EDEF]'
                      }`}
                    >
                      {isAdminProfileHidden ? 'Administrator' : resolvedProfileName.displayName}
                    </h3>
                    {!isAdminProfileHidden &&
                      (isOfficialAdmin ? (
                        <OfficialAdminBadges size="md" showPill />
                      ) : (
                        <>
                          {Boolean(profile.verified || effectiveIsVerifiedPeer || (isOwnProfile && currentUser.verified)) && (
                            <VerifiedBadge size="md" />
                          )}
                          {effectiveIsVipPeer && <VipBadge size="md" />}
                        </>
                      ))}
                    {!isAdminProfileHidden && !isEitherBlocked && (
                      <MarketplaceIdentityBadges
                        uid={targetUid}
                        displayName={resolvedProfileName.displayName}
                        avatar={profile.avatarUrl}
                        username={profile.username}
                        size="sm"
                        forceShowHidden={isOwnProfile}
                      />
                    )}
                    {!isAdminProfileHidden && !isEitherBlocked && profile.category && (
                      <span className="px-2 py-0.5 rounded-md bg-[#25D366]/15 text-[#25D366] text-[11px] font-semibold">
                        {profile.category}
                      </span>
                    )}
                  </div>
                  {!isAdminProfileHidden && resolvedProfileName.hasCustomNickname && (
                    <p className="text-xs text-[#8696A0]">Original: {profile.fullName}</p>
                  )}
                  <p className="text-sm text-[#8696A0]">
                    {isAdminProfileHidden ? 'Protected Super Admin Account' : profile.username}
                  </p>
                  {!isAdminProfileHidden && !isEitherBlocked && (
                    <ProfileMarketplaceSection
                      uid={targetUid}
                      displayName={resolvedProfileName.displayName}
                      avatar={profile.avatarUrl}
                      username={profile.username}
                      isOwner={isOwnProfile}
                      className="mt-3"
                    />
                  )}
                  {!isAdminProfileHidden && !isEitherBlocked && activePeerBadge && (
                    <div className="mt-1">
                      <SubscriptionPlanTag
                        planId={activePeerBadge.planId}
                        planName={activePeerPlanName}
                        expiresAtMs={activePeerBadge.expiresAtMs}
                      />
                    </div>
                  )}
                  {isOfficialAdmin && !isAdminProfileHidden && (
                    <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#051B14]/85 border border-[#25D366]/45">
                      <OfficialAdminOnlineDot online={!isEitherBlocked && Boolean(profile.online)} />
                      <OfficialAdminSubtitle title={officialAdminTitle} />
                    </div>
                  )}
                  {!isAdminProfileHidden && !isEitherBlocked && profile.online && (
                    <div className="mt-1.5">
                      <OfficialAdminOnlineDot online label="Online now" />
                    </div>
                  )}
                  {!isAdminProfileHidden && !isEitherBlocked && !profile.online && profile.lastSeenText && (
                    <p className="text-xs text-[#8696A0] mt-1">{profile.lastSeenText}</p>
                  )}
                </div>

                {!isEitherBlocked && (isAdminProfileHidden || profile.about) && (
                  <p className="mt-3 text-sm text-[#D1D7DB] leading-relaxed whitespace-pre-wrap">
                    {isAdminProfileHidden
                      ? 'Profile details hidden by Administrator.'
                      : profile.about}
                  </p>
                )}

                {!isAdminProfileHidden &&
                  !isEitherBlocked &&
                  (profile.location || profile.websiteUrl) && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      {profile.location && (
                        <span className="inline-flex items-center gap-1 text-[#8696A0]">
                          <MapPin className="w-3.5 h-3.5 text-[#25D366]" />
                          <span>{profile.location}</span>
                        </span>
                      )}
                      {profile.websiteUrl && (
                        <a
                          href={
                            /^https?:\/\//i.test(profile.websiteUrl)
                              ? profile.websiteUrl
                              : `https://${profile.websiteUrl}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#25D366] hover:underline font-medium truncate max-w-full"
                        >
                          <Link2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {profile.websiteUrl.replace(/^https?:\/\//i, '')}
                          </span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      )}
                    </div>
                  )}

                {error && (
                  <div className="mt-3 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
                    {error}
                  </div>
                )}

                {/* Counts */}
                {!isEitherBlocked && (
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => openConnections('followers')}
                      className="card-hover-lift p-2.5 rounded-xl bg-[#111B21] border border-[#222E35] hover:border-[#25D366]/50 text-center transition-all active:scale-95"
                    >
                      <div className="text-base font-bold text-[#E9EDEF]">
                        {profile.followersCount}
                      </div>
                      <div className="text-[11px] text-[#8696A0]">Followers</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => openConnections('following')}
                      className="card-hover-lift p-2.5 rounded-xl bg-[#111B21] border border-[#222E35] hover:border-[#25D366]/50 text-center transition-all active:scale-95"
                    >
                      <div className="text-base font-bold text-[#E9EDEF]">
                        {profile.followingCount}
                      </div>
                      <div className="text-[11px] text-[#8696A0]">Following</div>
                    </button>
                    <div className="card-hover-lift p-2.5 rounded-xl bg-[#111B21] border border-[#222E35] text-center">
                      <div className="text-base font-bold text-[#E9EDEF]">
                        {isPrivateLocked ? '—' : posts.length || profile.postsCount}
                      </div>
                      <div className="text-[11px] text-[#8696A0]">Posts</div>
                    </div>
                  </div>
                )}

                {!isOwnProfile && !isEitherBlocked && !isAdminProfileHidden && mutualSummary.count > 0 && (
                  <div className="mt-3 px-3 py-2 rounded-xl bg-[#111B21] border border-[#222E35] flex items-center justify-between gap-2">
                    <MutualFriendsStack
                      summary={mutualSummary}
                      size="sm"
                      onClick={() => setMutualModalOpen(true)}
                    />
                    <button
                      type="button"
                      onClick={() => setMutualModalOpen(true)}
                      className="text-[11px] font-semibold text-[#25D366] hover:underline shrink-0"
                    >
                      See all
                    </button>
                  </div>
                )}

                {/* Actions */}
                <div className="mt-4 flex flex-wrap gap-2">
                  {isOwnProfile ? (
                    <button
                      type="button"
                      onClick={() => setEditingPrivacy((prev) => !prev)}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-sm font-medium text-[#E9EDEF] transition-colors"
                    >
                      {editingPrivacy ? 'Close Discover Settings' : 'Edit Discover Bio & Privacy'}
                    </button>
                  ) : isEitherBlocked ? (
                    <div className="w-full p-3.5 rounded-xl bg-[#111B21] border border-[#222E35] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 text-xs text-[#8696A0]">
                        <ShieldBan className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>
                          {isBlockedByMe
                            ? 'You blocked this user. Unblock to interact or follow.'
                            : 'This profile is restricted due to privacy settings.'}
                        </span>
                      </div>
                      {isBlockedByMe && (
                        <button
                          type="button"
                          onClick={() => onBlockToggle(profile, true)}
                          className="px-3 py-1.5 rounded-lg bg-[#202C33] text-xs font-semibold text-[#E9EDEF] hover:bg-[#2A3942]"
                        >
                          Unblock
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Facebook-style Friend Request / Friends Control */}
                      {friendEdge?.status === 'pending' && friendEdge.targetUid === currentUser.uid ? (
                        <div className="w-full flex gap-2">
                          <button
                            type="button"
                            disabled={friendBusy}
                            onClick={() => void handleFriendAction('accept')}
                            className="flex-1 py-2.5 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#1FD060] disabled:opacity-60"
                          >
                            {friendBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Check className="w-4 h-4" />
                            )}
                            Confirm Friend
                          </button>
                          <button
                            type="button"
                            disabled={friendBusy}
                            onClick={() => void handleFriendAction('decline')}
                            className="flex-1 py-2.5 px-4 rounded-xl bg-[#202C33] hover:bg-rose-500/20 text-[#E9EDEF] hover:text-rose-300 text-sm font-semibold disabled:opacity-60"
                          >
                            Delete Request
                          </button>
                        </div>
                      ) : friendEdge?.status === 'accepted' ? (
                        unfriendConfirm ? (
                          <div className="flex-1 min-w-[160px] flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={friendBusy}
                              onClick={() => void handleFriendAction('unfriend')}
                              className="flex-1 py-2.5 px-3 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold disabled:opacity-60"
                            >
                              {friendBusy ? '...' : 'Confirm Unfriend'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setUnfriendConfirm(false)}
                              className="py-2.5 px-3 rounded-xl bg-[#202C33] text-[#8696A0] text-xs font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={friendBusy}
                            onClick={() => setUnfriendConfirm(true)}
                            className="flex-1 min-w-[130px] py-2.5 px-4 rounded-xl bg-emerald-500/15 text-[#25D366] border border-[#25D366]/35 hover:bg-rose-500/15 hover:text-rose-300 hover:border-rose-500/30 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                            title="Tap to unfriend"
                          >
                            <UserCheck className="w-4 h-4" />
                            Friends
                          </button>
                        )
                      ) : friendEdge?.status === 'pending' ? (
                        <button
                          type="button"
                          disabled={friendBusy}
                          onClick={() => void handleFriendAction('cancel')}
                          className="flex-1 min-w-[140px] py-2.5 px-4 rounded-xl bg-[#202C33] text-amber-300 border border-amber-500/30 hover:bg-rose-500/15 hover:text-rose-300 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                        >
                          {friendBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <X className="w-4 h-4" />
                          )}
                          Cancel Request
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={friendBusy || Boolean(profile.suspended)}
                          onClick={() => void handleFriendAction('send')}
                          className="flex-1 min-w-[135px] py-2.5 px-4 rounded-xl bg-[#25D366] text-[#0B141A] hover:bg-[#1FD060] text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                        >
                          {friendBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <UserPlus className="w-4 h-4" />
                          )}
                          Add Friend
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={followBusy || Boolean(profile.suspended)}
                        onClick={handleFollowAction}
                        className={`flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                          followEdge?.status === 'accepted'
                            ? 'bg-[#202C33] text-[#E9EDEF] hover:bg-[#2A3942] border border-[#2A3942]'
                            : followEdge?.status === 'pending'
                              ? 'bg-[#202C33] text-amber-300 border border-amber-500/30 hover:bg-[#2A3942]'
                              : 'bg-[#202C33] text-[#E9EDEF] hover:bg-[#2A3942] border border-[#2A3942]'
                        }`}
                      >
                        {followBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : followEdge?.status === 'accepted' ? (
                          <>
                            <UserCheck className="w-4 h-4 text-[#25D366]" />
                            Following
                          </>
                        ) : followEdge?.status === 'pending' ? (
                          <>
                            <Lock className="w-4 h-4" />
                            Requested
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-4 h-4" />
                            Follow
                          </>
                        )}
                      </button>

                      {isAdminChatHidden ? (
                        onOpenSupportChat && (
                          <button
                            type="button"
                            onClick={() => {
                              onOpenSupportChat();
                              onClose();
                            }}
                            className="py-2.5 px-4 rounded-xl bg-[#00A884] hover:bg-[#008F72] text-white text-sm font-medium flex items-center gap-2 transition-colors"
                          >
                            <MessageCircle className="w-4 h-4" />
                            Support AI
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={() => onMessageUser(profile)}
                          className="flex-1 min-w-[120px] py-2.5 px-4 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-sm font-semibold text-[#E9EDEF] flex items-center justify-center gap-2 transition-colors"
                        >
                          <MessageCircle className="w-4 h-4 text-[#25D366]" />
                          Message
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleShareProfile()}
                        className="py-2.5 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-medium text-[#E9EDEF] flex items-center gap-1.5 transition-colors"
                        title="Share profile"
                      >
                        {shareCopied ? (
                          <Check className="w-4 h-4 text-[#25D366]" />
                        ) : (
                          <Share2 className="w-4 h-4 text-[#25D366]" />
                        )}
                        {shareCopied ? 'Copied' : 'Share'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onBlockToggle(profile, isBlockedByMe)}
                        className="py-2.5 px-3 rounded-xl bg-[#202C33] hover:bg-rose-500/20 text-xs font-medium text-[#8696A0] hover:text-rose-300 flex items-center gap-1.5 transition-colors"
                        title="Block user"
                      >
                        <ShieldBan className="w-4 h-4" />
                        Block
                      </button>
                    </>
                  )}
                </div>

                {!isOwnProfile && !isAdminProfileHidden && !isEitherBlocked && onSetNickname && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (nicknameBusy) return;
                      setNicknameBusy(true);
                      setNicknameError('');
                      setNicknameSaved(false);
                      try {
                        const cleaned = sanitizeNicknameInput(nicknameDraft);
                        await onSetNickname(profile.uid, cleaned);
                        setNicknameDraft(cleaned);
                        setNicknameSaved(true);
                        window.setTimeout(() => setNicknameSaved(false), 1800);
                      } catch (err) {
                        setNicknameError(
                          err instanceof Error ? err.message : 'Could not save nickname.'
                        );
                      } finally {
                        setNicknameBusy(false);
                      }
                    }}
                    className="mt-3 p-3 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="public-profile-nickname-input"
                        className="text-xs font-semibold text-[#8696A0] flex items-center gap-1.5"
                      >
                        <Tag className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>Local Nickname</span>
                      </label>
                      {nicknameSaved && (
                        <span className="text-[11px] font-semibold text-[#25D366] flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          Saved
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        id="public-profile-nickname-input"
                        type="text"
                        maxLength={MAX_NICKNAME_LENGTH}
                        value={nicknameDraft}
                        onChange={(e) => {
                          setNicknameDraft(e.target.value);
                          setNicknameError('');
                        }}
                        placeholder={`Set local nickname for ${profile.fullName}...`}
                        className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[#111B21] border border-[#222E35] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                      />
                      <button
                        type="submit"
                        disabled={nicknameBusy}
                        className="h-9 px-3 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-semibold shrink-0 disabled:opacity-50"
                      >
                        {nicknameBusy ? '...' : 'Save'}
                      </button>
                      {resolvedProfileName.hasCustomNickname && (
                        <button
                          type="button"
                          disabled={nicknameBusy}
                          onClick={async () => {
                            if (nicknameBusy) return;
                            setNicknameBusy(true);
                            setNicknameError('');
                            try {
                              await onSetNickname(profile.uid, '');
                              setNicknameDraft('');
                              setNicknameSaved(true);
                              window.setTimeout(() => setNicknameSaved(false), 1800);
                            } catch (err) {
                              setNicknameError(
                                err instanceof Error ? err.message : 'Could not clear nickname.'
                              );
                            } finally {
                              setNicknameBusy(false);
                            }
                          }}
                          className="h-9 px-2.5 rounded-lg bg-[#202C33] text-xs font-medium text-rose-400 hover:bg-rose-500/15 shrink-0 disabled:opacity-50"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    {nicknameError && <p className="text-[11px] text-rose-400">{nicknameError}</p>}
                  </form>
                )}

                {/* Circular Story Highlights Bar */}
                {!isEitherBlocked && !isPrivateLocked && highlights.length > 0 && (
                  <div className="mt-4 flex items-center gap-3 overflow-x-auto no-scrollbar py-1">
                    {highlights.map((hl) => (
                      <button
                        key={hl.id}
                        type="button"
                        onClick={() => {
                          setActiveHighlight(hl);
                          setActiveSlideIdx(0);
                        }}
                        className="flex flex-col items-center gap-1 shrink-0 w-14 group"
                      >
                        <div className="w-12 h-12 rounded-full p-0.5 bg-gradient-to-tr from-[#25D366] to-[#00A884]">
                          <div className="w-full h-full rounded-full overflow-hidden bg-[#0B141A] border-2 border-[#111B21] flex items-center justify-center">
                            {hl.coverUrl ? (
                              <img
                                src={hl.coverUrl}
                                alt={hl.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Sparkles className="w-4 h-4 text-[#25D366]" />
                            )}
                          </div>
                        </div>
                        <span className="text-[10px] text-[#E9EDEF] truncate w-full text-center">
                          {hl.title}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Own Profile Discover Settings Editor */}
                {isOwnProfile && editingPrivacy && (
                  <div className="mt-4 p-4 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-[#8696A0] mb-1">
                        Public About Bio
                      </label>
                      <textarea
                        rows={2}
                        maxLength={200}
                        value={draftAbout}
                        onChange={(e) => setDraftAbout(e.target.value)}
                        className="w-full rounded-lg bg-[#111B21] border border-[#222E35] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-[#E9EDEF]">Private account</p>
                        <p className="text-xs text-[#8696A0]">
                          Require approval before users can follow and view posts
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftPrivacy((p) => (p === 'private' ? 'public' : 'private'))
                        }
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 ${
                          draftPrivacy === 'private' ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            draftPrivacy === 'private' ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-[#E9EDEF]">Show in Discover</p>
                        <p className="text-xs text-[#8696A0]">
                          Appear in People & Suggested Friends search results
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDraftDiscoverable((d) => !d)}
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 ${
                          draftDiscoverable ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            draftDiscoverable ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={handleSavePrivacy}
                      className="w-full py-2 rounded-xl bg-[#25D366] hover:bg-[#1FD060] text-sm font-semibold text-[#0B141A] transition-colors"
                    >
                      {savingSettings ? 'Saving...' : 'Save Discover Privacy'}
                    </button>
                  </div>
                )}
              </div>

              {/* 4 Content Tabs + Posts / Reels / Reposts / Tagged */}
              {!isEitherBlocked && (
                <div>
                  <div className="sticky top-0 z-10 bg-[#0B141A] border-b border-[#222E35] grid grid-cols-4">
                    {(
                      [
                        { id: 'posts', label: 'Posts', icon: Grid3X3, count: posts.length },
                        { id: 'reels', label: 'Reels', icon: Film, count: reels.length },
                        { id: 'reposts', label: 'Reposts', icon: Repeat2, count: reposts.length },
                        { id: 'tagged', label: 'Tagged', icon: Tag, count: taggedPosts.length },
                      ] as const
                    ).map((t) => {
                      const Icon = t.icon;
                      const isActive = activeContentTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setActiveContentTab(t.id)}
                          className={`py-2.5 flex flex-col items-center justify-center gap-0.5 border-b-2 transition-colors ${
                            isActive
                              ? 'border-[#25D366] text-[#25D366]'
                              : 'border-transparent text-[#8696A0] hover:text-[#E9EDEF]'
                          }`}
                        >
                          <div className="flex items-center gap-1">
                            <Icon className="w-4 h-4" />
                            <span className="text-[11px] font-semibold tabular-nums">
                              {isPrivateLocked ? '—' : t.count}
                            </span>
                          </div>
                          <span className="text-[10px] font-medium">{t.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="p-4 space-y-3">
                    {isPrivateLocked ? (
                      <div className="p-8 rounded-2xl bg-[#111B21] border border-[#222E35] text-center space-y-2">
                        <Lock className="w-8 h-8 text-[#25D366] mx-auto" />
                        <p className="text-sm font-semibold text-[#E9EDEF]">This account is private</p>
                        <p className="text-xs text-[#8696A0]">
                          Follow this user and wait for approval to see their posts, reels, and lists.
                        </p>
                      </div>
                    ) : activeContentTab === 'reels' ? (
                      reels.length === 0 ? (
                        <div className="p-8 rounded-2xl bg-[#111B21] border border-[#222E35] text-center space-y-1.5">
                          <Film className="w-7 h-7 text-[#8696A0] mx-auto opacity-70" />
                          <p className="text-sm text-[#E9EDEF]">No reels shared yet</p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-1.5">
                          {reels.map((reel) => (
                            <button
                              key={reel.id}
                              type="button"
                              onClick={() => setSelectedReel(reel)}
                              className="group relative aspect-[9/14] rounded-lg overflow-hidden bg-black border border-[#222E35] text-left"
                            >
                              {reel.thumbnailUrl ? (
                                <img
                                  src={reel.thumbnailUrl}
                                  alt={reel.caption || 'Reel'}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                              ) : (
                                <video
                                  src={reel.videoUrl}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="w-full h-full object-cover"
                                />
                              )}
                              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                              <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between text-[10px] font-semibold text-white">
                                <span className="inline-flex items-center gap-0.5">
                                  <Play className="w-3 h-3 fill-white" />
                                  {reel.viewsCount}
                                </span>
                                <span>{reel.likesCount} ♥</span>
                              </div>
                            </button>
                          ))}
                        </div>
                      )
                    ) : (
                      (() => {
                        const listToShow =
                          activeContentTab === 'reposts'
                            ? reposts
                            : activeContentTab === 'tagged'
                              ? taggedPosts
                              : posts;

                        if (listToShow.length === 0) {
                          return (
                            <div className="p-8 rounded-2xl bg-[#111B21] border border-[#222E35] text-center space-y-1.5">
                              <ImageIcon className="w-7 h-7 text-[#8696A0] mx-auto opacity-70" />
                              <p className="text-sm text-[#E9EDEF]">
                                {activeContentTab === 'reposts'
                                  ? 'No reposts yet'
                                  : activeContentTab === 'tagged'
                                    ? 'No tagged posts yet'
                                    : 'No posts shared yet'}
                              </p>
                            </div>
                          );
                        }

                        return (
                          <>
                            {activeContentTab === 'posts' && (
                              <div className="flex items-center justify-between px-1">
                                <span className="text-xs font-semibold uppercase tracking-wider text-[#8696A0]">
                                  Public Posts ({posts.length})
                                </span>
                                <div className="flex items-center gap-1 bg-[#111B21] border border-[#222E35] rounded-lg p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setPostsLayout('feed')}
                                    className={`p-1 rounded-md ${
                                      postsLayout === 'feed'
                                        ? 'bg-[#202C33] text-[#25D366]'
                                        : 'text-[#8696A0]'
                                    }`}
                                    aria-label="Feed layout"
                                  >
                                    <List className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPostsLayout('grid')}
                                    className={`p-1 rounded-md ${
                                      postsLayout === 'grid'
                                        ? 'bg-[#202C33] text-[#25D366]'
                                        : 'text-[#8696A0]'
                                    }`}
                                    aria-label="Grid layout"
                                  >
                                    <Grid3X3 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}

                            {activeContentTab === 'posts' && postsLayout === 'grid' ? (
                              <div className="grid grid-cols-3 gap-1">
                                {listToShow.map((post) => (
                                  <button
                                    key={post.id}
                                    type="button"
                                    onClick={() => setPostsLayout('feed')}
                                    className="relative aspect-square rounded-md overflow-hidden bg-[#111B21] border border-[#222E35]"
                                  >
                                    {post.mediaUrl ? (
                                      <img
                                        src={post.mediaUrl}
                                        alt={post.caption || 'Post'}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <div className="w-full h-full p-2 flex items-center justify-center text-[10px] text-[#D1D7DB] line-clamp-4">
                                        {post.caption}
                                      </div>
                                    )}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              listToShow.map((post) => (
                                <article
                                  key={post.id}
                                  className="rounded-2xl bg-[#111B21] border border-[#222E35] overflow-hidden"
                                >
                                  <div className="p-3.5 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <Avatar
                                        name={post.authorName}
                                        src={post.authorAvatarUrl}
                                        color={post.authorAvatarColor}
                                        size="sm"
                                      />
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1">
                                          <span className="text-sm font-semibold text-[#E9EDEF] truncate">
                                            {post.authorName}
                                          </span>
                                          {Boolean(post.authorVerified || peerVerifiedMap?.[post.authorUid]) && (
                                            <VerifiedBadge size="xs" />
                                          )}
                                        </div>
                                        <p className="text-[11px] text-[#8696A0]">
                                          {post.authorUsername} • {post.createdAtText}
                                        </p>
                                      </div>
                                    </div>
                                    {post.authorUid === currentUser.uid ? (
                                      <button
                                        type="button"
                                        onClick={() => handleDeletePost(post)}
                                        className="p-1.5 rounded-lg text-[#8696A0] hover:text-rose-400 hover:bg-[#202C33]"
                                        title="Delete post"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => onReportPost(post)}
                                        className="p-1.5 rounded-lg text-[#8696A0] hover:text-amber-400 hover:bg-[#202C33]"
                                        title="Report post"
                                      >
                                        <Flag className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>

                                  {post.caption && (
                                    <p className="px-3.5 pb-3 text-sm text-[#E9EDEF] whitespace-pre-wrap leading-relaxed">
                                      {post.caption}
                                    </p>
                                  )}
                                  {post.mediaUrl && (
                                    <img
                                      src={post.mediaUrl}
                                      alt="Post attachment"
                                      loading="lazy"
                                      className="w-full max-h-80 object-cover bg-[#0B141A]"
                                    />
                                  )}
                                  {post.spotifyTrack && (
                                    <div className="mx-3.5 mb-3 p-2.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-2.5">
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        {post.spotifyTrack.albumArtUrl ? (
                                          <img
                                            src={post.spotifyTrack.albumArtUrl}
                                            alt={post.spotifyTrack.trackName}
                                            className="w-9 h-9 rounded-lg object-cover shrink-0"
                                          />
                                        ) : (
                                          <div className="w-9 h-9 rounded-lg bg-[#1DB954]/15 flex items-center justify-center shrink-0">
                                            <Music className="w-4 h-4 text-[#1DB954]" />
                                          </div>
                                        )}
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                                            {post.spotifyTrack.trackName}
                                          </p>
                                          <p className="text-[11px] text-[#8696A0] truncate">
                                            {post.spotifyTrack.artistName}
                                          </p>
                                        </div>
                                      </div>
                                      <a
                                        href={post.spotifyTrack.spotifyUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-2.5 py-1 rounded-lg bg-[#1DB954]/15 text-[#1DB954] text-[11px] font-semibold flex items-center gap-1 shrink-0"
                                      >
                                        Spotify
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    </div>
                                  )}
                                  <div className="px-3.5 py-2.5 border-t border-[#222E35]/80 flex items-center gap-5 text-xs text-[#8696A0]">
                                    <button
                                      type="button"
                                      onClick={() => handleLikePost(post)}
                                      className={`flex items-center gap-1.5 transition-colors ${
                                        post.isLiked
                                          ? 'text-[#25D366] font-semibold'
                                          : 'hover:text-[#E9EDEF]'
                                      }`}
                                    >
                                      <Heart
                                        className={`w-4 h-4 ${
                                          post.isLiked ? 'fill-[#25D366]' : ''
                                        }`}
                                      />
                                      {post.likesCount}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenComments(post)}
                                      className="flex items-center gap-1.5 hover:text-[#E9EDEF] transition-colors"
                                    >
                                      <MessageCircle className="w-4 h-4" />
                                      {post.commentsCount}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleRepostPost(post)}
                                      className={`flex items-center gap-1.5 transition-colors ${
                                        post.isReposted
                                          ? 'text-[#25D366] font-semibold'
                                          : 'hover:text-[#E9EDEF]'
                                      }`}
                                    >
                                      <Repeat2 className="w-4 h-4" />
                                      {post.repostsCount || 0}
                                    </button>
                                    {onSharePost && (
                                      <button
                                        type="button"
                                        onClick={() => onSharePost(post)}
                                        className="flex items-center gap-1.5 hover:text-[#E9EDEF] transition-colors"
                                      >
                                        <Share2 className="w-4 h-4" />
                                        {post.sharesCount}
                                      </button>
                                    )}
                                  </div>
                                </article>
                              ))
                            )}
                          </>
                        );
                      })()
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Story Highlight Viewer Modal */}
      {activeHighlight && (
        <div className="fixed inset-0 z-[85] bg-black flex flex-col justify-between text-white">
          <div className="px-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-3 bg-gradient-to-b from-black/80 to-transparent z-20 space-y-2.5">
            {activeHighlight.slides.length > 0 && (
              <div className="flex gap-1">
                {activeHighlight.slides.map((s, idx) => (
                  <div key={s.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
                    <div
                      className={`h-full bg-[#25D366] ${
                        idx <= activeSlideIdx ? 'w-full' : 'w-0'
                      }`}
                    />
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold truncate">{activeHighlight.title}</span>
              <button
                type="button"
                onClick={() => setActiveHighlight(null)}
                className="p-2 rounded-full hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <div className="relative flex-1 flex items-center justify-center overflow-hidden">
            {activeHighlight.slides.length > 0 &&
              (() => {
                const slide = activeHighlight.slides[activeSlideIdx] || activeHighlight.slides[0];
                return slide.mediaType === 'video' ? (
                  <video
                    key={slide.id}
                    src={slide.mediaUrl}
                    controls
                    autoPlay
                    playsInline
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <img
                    src={slide.mediaUrl}
                    alt={activeHighlight.title}
                    className="max-h-full max-w-full object-contain"
                  />
                );
              })()}
            {activeSlideIdx > 0 && (
              <button
                type="button"
                onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 flex items-center justify-center"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {activeSlideIdx < activeHighlight.slides.length - 1 && (
              <button
                type="button"
                onClick={() =>
                  setActiveSlideIdx((i) => Math.min(activeHighlight.slides.length - 1, i + 1))
                }
                className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 flex items-center justify-center"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Reel Player Modal */}
      {selectedReel && (
        <div className="fixed inset-0 z-[85] bg-black/95 flex flex-col text-white">
          <div className="px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-3 flex items-center justify-between">
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{selectedReel.authorName}</p>
              <p className="text-xs text-white/70 truncate">{selectedReel.caption}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedReel(null)}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 flex items-center justify-center p-2">
            <video
              src={selectedReel.videoUrl}
              poster={selectedReel.thumbnailUrl}
              controls
              autoPlay
              playsInline
              className="max-h-[78dvh] max-w-full rounded-xl"
            />
          </div>
        </div>
      )}

      {/* Followers / Following List Sub-Modal */}
      {connectionsModal && (
        <div className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111B21] rounded-2xl border border-[#222E35] overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#25D366]" />
                <h3 className="text-sm font-semibold text-[#E9EDEF] capitalize">
                  {connectionsModal}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConnectionsModal(null)}
                className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-[#222E35]">
              {connectionsLoading ? (
                <div className="p-6 text-center text-xs text-[#8696A0]">Loading connections...</div>
              ) : connectionsError ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs text-rose-300">{connectionsError}</p>
                </div>
              ) : connectionsList.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#8696A0]">
                  No {connectionsModal} to show yet.
                </div>
              ) : (
                connectionsList.map((edge) => {
                  const uid =
                    connectionsModal === 'followers' ? edge.followerUid : edge.targetUid;
                  const name =
                    connectionsModal === 'followers'
                      ? edge.followerName || 'Nexus User'
                      : edge.targetName || 'Nexus User';
                  const username =
                    connectionsModal === 'followers'
                      ? edge.followerUsername || '@user'
                      : edge.targetUsername || '@user';
                  const avatarUrl =
                    connectionsModal === 'followers'
                      ? edge.followerAvatarUrl
                      : edge.targetAvatarUrl;
                  const avatarColor =
                    connectionsModal === 'followers'
                      ? edge.followerAvatarColor
                      : edge.targetAvatarColor;
                  return (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => {
                        setConnectionsModal(null);
                        onOpenOtherProfile?.(uid);
                      }}
                      className="w-full px-4 py-3 flex items-center gap-3 hover:bg-[#202C33]/70 text-left transition-colors"
                    >
                      <Avatar name={name} src={avatarUrl} color={avatarColor} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#E9EDEF] truncate">{name}</p>
                        <p className="text-xs text-[#8696A0] truncate">{username}</p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Comments Sub-Modal */}
      {activeCommentsPost && (
        <div className="fixed inset-0 z-[80] bg-black/70 flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-[#111B21] sm:rounded-2xl rounded-t-2xl border border-[#222E35] overflow-hidden shadow-2xl flex flex-col max-h-[82dvh]">
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#E9EDEF]">Comments</h3>
              <button
                type="button"
                onClick={() => {
                  setActiveCommentsPost(null);
                  setReplyTarget(null);
                }}
                className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {commentsLoading ? (
                <div className="py-6 text-center text-xs text-[#8696A0]">Loading comments...</div>
              ) : comments.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#8696A0]">
                  No comments yet. Start the conversation!
                </div>
              ) : (
                comments.map((c) => (
                  <div
                    key={c.id}
                    className={`flex items-start gap-2.5 ${c.parentCommentId ? 'ml-6' : ''}`}
                  >
                    <Avatar
                      name={c.authorName}
                      src={c.authorAvatarUrl}
                      color={c.authorAvatarColor}
                      size="xs"
                    />
                    <div className="flex-1 bg-[#202C33] rounded-xl px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1">
                          {c.authorName}
                          {Boolean(c.authorVerified || peerVerifiedMap?.[c.authorUid]) && (
                            <VerifiedBadge size="xs" />
                          )}
                        </span>
                        <span className="text-[10px] text-[#8696A0]">{c.createdAtText}</span>
                      </div>
                      {c.replyToAuthorName && (
                        <p className="text-[10px] text-[#25D366] mt-0.5">
                          Replying to @{c.replyToAuthorName}
                        </p>
                      )}
                      <p className="text-xs text-[#D1D7DB] mt-1 whitespace-pre-wrap">{c.text}</p>
                      <div className="mt-1.5 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTarget({
                              commentId: c.parentCommentId || c.id,
                              authorUid: c.authorUid,
                              authorName: c.authorName,
                            })
                          }
                          className="inline-flex items-center gap-1 text-[10px] text-[#8696A0] hover:text-[#25D366]"
                        >
                          <Reply className="w-3 h-3" />
                          Reply
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            {replyTarget && (
              <div className="px-4 py-1.5 bg-[#182229] border-t border-[#222E35] flex items-center justify-between text-[11px] text-[#25D366]">
                <span>Replying to {replyTarget.authorName}</span>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  className="text-[#8696A0] hover:text-[#E9EDEF]"
                >
                  Cancel
                </button>
              </div>
            )}
            <form
              onSubmit={handleAddComment}
              className="p-3 safe-bottom-bar border-t border-[#222E35] bg-[#0B141A] flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                maxLength={500}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={
                  replyTarget ? `Reply to ${replyTarget.authorName}...` : 'Write a comment...'
                }
                className="flex-1 min-w-0 rounded-xl bg-[#202C33] px-3.5 py-2 text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:ring-1 focus:ring-[#25D366]"
              />
              <button
                type="submit"
                disabled={commentSubmitting || !commentText.trim()}
                className="p-2.5 rounded-xl bg-[#25D366] text-[#0B141A] disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {mutualModalOpen && profile && (
        <MutualFriendsModal
          targetName={resolvedProfileName.displayName}
          friends={mutualSummary.friends}
          onClose={() => setMutualModalOpen(false)}
          onOpenProfile={(uid) => {
            setMutualModalOpen(false);
            if (onOpenOtherProfile) {
              onOpenOtherProfile(uid);
            }
          }}
        />
      )}
    </div>
  );
};
