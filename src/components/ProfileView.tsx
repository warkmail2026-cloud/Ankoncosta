import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  AtSign,
  Briefcase,
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  ExternalLink,
  Film,
  Fingerprint,
  Globe,
  Grid3X3,
  Heart,
  Image as ImageIcon,
  Info,
  Link2,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Play,
  Plus,
  QrCode,
  Radio,
  Repeat2,
  Send,
  Settings,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  User,
  Users,
  X,
  BookHeart,
  Bookmark,
  Edit3,
  Eye,
  Layers,
  RefreshCw,
} from 'lucide-react';
import {
  Avatar3DProfile,
  Conversation,
  CustomBadgeDefinition,
  DiscoverAccountPrivacy,
  DiscoverComment,
  DiscoverFollowRecord,
  DiscoverPost,
  DiscoverProfile,
  ExpansionTabId,
  ProfileKudosRecord,
  ProfileVisitorRecord,
  StoryHighlight,
  StoryHighlightSlide,
  SubscriptionPlanId,
  UserAchievementProgress,
  UserProfile,
} from '../types';
import { SubscriptionPlanTag } from './SubscriptionPlanTag';
import type { PersonalSanctuaryTab } from './PersonalSanctuaryModal';
import { Avatar3DPreview } from './expansion/Avatar3DStudio';
import {
  playExpansionSfx,
  sendProfileCheer,
  subscribeProfileKudos,
  subscribeUserAchievements,
  subscribeUserAvatar3D,
} from '../services/expansionService';
import { ResumableUploadProgressBar } from './ResumableUploadProgress';
import {
  formatBytesCompact,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from '../services/resumableMediaUpload';
import {
  addDiscoverComment,
  fetchPostComments,
  fetchProfileFollowConnections,
  parseFriendlyFirestoreError,
  toggleLikeDiscoverPost,
  toggleSaveDiscoverPost,
  unfollowOrCancelFollow,
} from '../services/discoverService';
import {
  createProfileHighlight,
  deleteProfileHighlight,
  fetchUserHighlights,
  fetchUserRepostedPosts,
  removeFollowerEdge,
  toggleRepostDiscoverPost,
  updateProfileHighlight,
  uploadHighlightSlideMedia,
  uploadProfileCoverMedia,
} from '../services/profileSocialService';
import {
  compressImageFileForProfile,
  deleteProfilePostWithMedia,
  fetchAllProfileTabData,
  getProfileQuotaSummary,
  PROFILE_MEDIA_LIMITS_MB,
  updateProfilePostMetadata,
  uploadProfileAvatarCompressed,
  validateProfileFile,
  type ProfileMediaVisibility,
  type ProfilePostRecord,
  type ProfileVideoRecord,
} from '../services/profileMediaService';
import { ProfileComposerModal } from './profile/ProfileComposerModal';
import { ProfileReelsPlayerModal } from './profile/ProfileReelsPlayerModal';
import { Avatar } from './Avatar';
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
import { usePreservedScroll } from '../hooks/useScrollRestoration';
import { FloatingBackToTop } from './ScrollNavPrimitives';
import { useBackOverlay, useNavigation } from '../contexts/NavigationContext';
import {
  WinterFreezeAvatarFrame,
  WinterFreezeProfileBackdrop,
  WinterFreezeScreenOverlay,
} from './SeasonalAnimationSystem';

interface ProfileViewProps {
  profile: UserProfile;
  isVerified?: boolean;
  isOfficialAdmin?: boolean;
  officialAdminTitle?: string;
  discoverProfile?: DiscoverProfile | null;
  blockedUids?: Set<string>;
  blockedByPeerUids?: Set<string>;
  conversations?: Conversation[];
  onUpdateProfile: (updated: UserProfile) => Promise<void>;
  onUpdateDiscoverPrivacy?: (patch: {
    accountPrivacy?: DiscoverAccountPrivacy;
    discoverable?: boolean;
    about?: string;
    coverUrl?: string;
    websiteUrl?: string;
    category?: string;
    location?: string;
  }) => Promise<void>;
  onShareToChat?: (convId: string, text: string) => Promise<void>;
  onOpenQrConnect?: () => void;
  onOpenNameDrop?: () => void;
  onOpenSettings?: () => void;
  onOpenPublicProfile?: (uid: string) => void;
  onBack: () => void;
  customBadges?: CustomBadgeDefinition[];
  myBadgeIds?: string[];
  profileVisitors?: ProfileVisitorRecord[];
  onClearVisitor?: (visitorUid: string) => Promise<void> | void;
  onOpenPersonalSanctuary?: (tab?: PersonalSanctuaryTab) => void;
  onOpenExpansionHub?: (tab?: ExpansionTabId) => void;
  isVip?: boolean;
  activePlanId?: SubscriptionPlanId;
  activePlanName?: string;
  blueVerified?: boolean;
  planExpiresAtMs?: number;
  onOpenSubscription?: () => void;
  onOpenBlueBadgePurchase?: () => void;
}

const AVATAR_COLORS = ['#00A884', '#2563EB', '#7C3AED', '#D97706', '#DB2777', '#059669'];
const PROFILE_CATEGORIES = [
  '',
  'Creator',
  'Developer',
  'Designer',
  'Artist',
  'Photographer',
  'Musician',
  'Entrepreneur',
  'Gamer',
  'Educator',
  'Community',
];

type ProfileContentTab = 'posts' | 'reels' | 'private' | 'reposts' | 'saved' | 'liked';

function sanitizeExternalHref(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  isVerified = false,
  isOfficialAdmin = false,
  officialAdminTitle = 'OFFICIAL NEXUS ADMIN',
  discoverProfile,
  blockedUids,
  blockedByPeerUids,
  conversations = [],
  onUpdateProfile,
  onUpdateDiscoverPrivacy,
  onShareToChat,
  onOpenQrConnect,
  onOpenNameDrop,
  onOpenSettings,
  onOpenPublicProfile,
  onBack,
  customBadges = [],
  myBadgeIds = [],
  profileVisitors = [],
  onClearVisitor,
  onOpenPersonalSanctuary,
  onOpenExpansionHub,
  isVip = false,
  activePlanId,
  activePlanName,
  blueVerified = false,
  planExpiresAtMs = 0,
  onOpenSubscription,
  onOpenBlueBadgePurchase,
}) => {
  const uid = profile.uid || profile.id;
  const [subNowMs, setSubNowMs] = useState(() => Date.now());
  useEffect(() => {
    setSubNowMs(Date.now());
    if (!planExpiresAtMs || planExpiresAtMs <= 0) return;
    const remaining = planExpiresAtMs - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(
      () => setSubNowMs(Date.now()),
      Math.min(2_147_000_000, remaining + 40)
    );
    return () => window.clearTimeout(timer);
  }, [planExpiresAtMs, activePlanId, activePlanName]);

  const resolvedActivePlanId: SubscriptionPlanId | undefined =
    activePlanId && activePlanId !== 'free'
      ? activePlanId
      : activePlanName && activePlanName.trim().toLowerCase() !== 'free'
        ? isVip
          ? 'vip'
          : blueVerified
            ? 'blue_badge'
            : 'paid'
        : undefined;
  const isSubExpiredNow =
    Boolean(planExpiresAtMs && planExpiresAtMs > 0 && subNowMs >= planExpiresAtMs);
  const effectivePlanId: SubscriptionPlanId | undefined =
    resolvedActivePlanId && !isSubExpiredNow ? resolvedActivePlanId : undefined;
  const effectiveBlueVerified = Boolean(blueVerified && !isSubExpiredNow);
  const effectiveVip = Boolean(isVip && !isSubExpiredNow);

  const [avatar3d, setAvatar3d] = useState<Avatar3DProfile | null>(null);
  const [profileKudos, setProfileKudos] = useState<ProfileKudosRecord>({
    uid,
    cheersCount: 0,
    recentCheeredBy: [],
    updatedAtMs: 0,
  });
  const [achievementProgress, setAchievementProgress] = useState<UserAchievementProgress>({
    uid,
    unlockedIds: [],
    updatedAtMs: 0,
  });

  useEffect(() => {
    if (!uid) return;
    const u1 = subscribeUserAvatar3D(uid, setAvatar3d);
    const u2 = subscribeProfileKudos(uid, setProfileKudos);
    const u3 = subscribeUserAchievements(uid, setAchievementProgress);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [uid]);
  const nav = useNavigation();
  const viewMode: 'profile' | 'edit' =
    nav.currentRoute.surface === 'profile'
      ? nav.currentRoute.profileMode === 'edit'
        ? 'edit'
        : 'profile'
      : 'profile';
  const setViewMode = useCallback(
    (nextMode: 'profile' | 'edit') => {
      nav.navigate({ surface: 'profile', profileMode: nextMode });
    },
    [nav]
  );
  const [mechPulseSignal, setMechPulseSignal] = useState(0);
  const triggerMechPulse = useCallback(() => {
    setMechPulseSignal((n) => n + 1);
  }, []);

  // Edit profile form states (preserves all existing editable fields + additive social metadata)
  const [name, setName] = useState(profile.name);
  const [username, setUsername] = useState(profile.username);
  const [about, setAbout] = useState(profile.about);
  const [email, setEmail] = useState(profile.email);
  const [avatarColor, setAvatarColor] = useState(profile.avatarColor);
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(profile.avatar);
  const [coverUrl, setCoverUrl] = useState<string | undefined>(
    profile.coverUrl || discoverProfile?.coverUrl
  );
  const [websiteUrl, setWebsiteUrl] = useState(
    profile.websiteUrl || discoverProfile?.websiteUrl || ''
  );
  const [category, setCategory] = useState(profile.category || discoverProfile?.category || '');
  const [location, setLocation] = useState(profile.location || discoverProfile?.location || '');
  const [accountPrivacy, setAccountPrivacy] = useState<DiscoverAccountPrivacy>(
    discoverProfile?.accountPrivacy || profile.accountPrivacy || 'public'
  );
  const [discoverable, setDiscoverable] = useState<boolean>(
    discoverProfile?.discoverable ?? profile.discoverable ?? true
  );
  const [saving, setSaving] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [avatarUploadProgress, setAvatarUploadProgress] =
    useState<ResumableUploadProgress | null>(null);
  const [avatarUploadController, setAvatarUploadController] =
    useState<ResumableUploadController | null>(null);
  const [avatarRetryFile, setAvatarRetryFile] = useState<File | null>(null);
  const [coverUploadProgress, setCoverUploadProgress] =
    useState<ResumableUploadProgress | null>(null);
  const [coverUploadController, setCoverUploadController] =
    useState<ResumableUploadController | null>(null);
  const [coverRetryFile, setCoverRetryFile] = useState<File | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  // Sync incoming profile/discoverProfile updates when not actively editing
  useEffect(() => {
    setName(profile.name);
    setUsername(profile.username);
    setAbout(profile.about);
    setEmail(profile.email);
    setAvatarColor(profile.avatarColor);
    setAvatarUrl(profile.avatar);
    setCoverUrl(profile.coverUrl || discoverProfile?.coverUrl);
    setWebsiteUrl(profile.websiteUrl || discoverProfile?.websiteUrl || '');
    setCategory(profile.category || discoverProfile?.category || '');
    setLocation(profile.location || discoverProfile?.location || '');
    if (discoverProfile) {
      setAccountPrivacy(discoverProfile.accountPrivacy);
      setDiscoverable(discoverProfile.discoverable);
    }
  }, [profile, discoverProfile]);

  // Social content & stats
  const [activeTab, setActiveTab] = useState<ProfileContentTab>('posts');
  const profileScrollRef = useRef<HTMLDivElement>(null);
  const editScrollRef = useRef<HTMLFormElement>(null);
  usePreservedScroll(profileScrollRef, `profile:${uid}`, {
    disabled: viewMode !== 'profile',
  });
  usePreservedScroll(editScrollRef, `profile:edit:${uid}`, {
    disabled: viewMode !== 'edit',
  });
  const [highlights, setHighlights] = useState<StoryHighlight[]>([]);
  const [posts, setPosts] = useState<ProfilePostRecord[]>([]);
  const [reels, setReels] = useState<ProfileVideoRecord[]>([]);
  const [privateVideos, setPrivateVideos] = useState<ProfileVideoRecord[]>([]);
  const [reposts, setReposts] = useState<ProfilePostRecord[]>([]);
  const [savedPosts, setSavedPosts] = useState<ProfilePostRecord[]>([]);
  const [savedReels, setSavedReels] = useState<ProfileVideoRecord[]>([]);
  const [likedPosts, setLikedPosts] = useState<ProfilePostRecord[]>([]);
  const [likedReels, setLikedReels] = useState<ProfileVideoRecord[]>([]);
  const [contentLoading, setContentLoading] = useState(true);
  const [socialBanner, setSocialBanner] = useState<string | null>(null);

  // Highlight Creator & Viewer state
  const [createHlOpen, setCreateHlOpen] = useState(false);
  const [hlTitleDraft, setHlTitleDraft] = useState('');
  const [hlFileDraft, setHlFileDraft] = useState<File | null>(null);
  const [hlCreating, setHlCreating] = useState(false);
  const [activeHighlight, setActiveHighlight] = useState<StoryHighlight | null>(null);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [hlSlideBusy, setHlSlideBusy] = useState(false);
  const [hlEditOpen, setHlEditOpen] = useState(false);
  const [hlEditTitle, setHlEditTitle] = useState('');
  const hlSlideInputRef = useRef<HTMLInputElement>(null);
  const hlCoverEditInputRef = useRef<HTMLInputElement>(null);

  // Profile Composer Modal state (Posts, Carousel, Videos, Reels, Drafts)
  const [composerOpenMode, setComposerOpenMode] = useState<'post' | 'reel' | null>(null);

  // Post Detail Lightbox + Carousel + Edit + Comments
  const [selectedPost, setSelectedPost] = useState<ProfilePostRecord | null>(null);
  const [carouselSlideIdx, setCarouselSlideIdx] = useState(0);
  const [editingPost, setEditingPost] = useState(false);
  const [editPostCaption, setEditPostCaption] = useState('');
  const [editPostLocation, setEditPostLocation] = useState('');
  const [editPostVisibility, setEditPostVisibility] = useState<ProfileMediaVisibility>('public');
  const [editPostBusy, setEditPostBusy] = useState(false);
  const [postComments, setPostComments] = useState<DiscoverComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);

  // Full-Screen Vertical Reels Player state
  const [reelsPlayerState, setReelsPlayerState] = useState<{
    list: ProfileVideoRecord[];
    index: number;
  } | null>(null);

  // Followers / Following Modal
  const [connectionsModal, setConnectionsModal] = useState<'followers' | 'following' | null>(null);
  const [connectionsList, setConnectionsList] = useState<DiscoverFollowRecord[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [followerCountDelta, setFollowerCountDelta] = useState(0);
  const [followingCountDelta, setFollowingCountDelta] = useState(0);

  // Share Profile Modal
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareSentId, setShareSentId] = useState<string | null>(null);

  useBackOverlay(showQrModal, () => setShowQrModal(false), 'profile-qr-modal');
  useBackOverlay(shareOpen, () => setShareOpen(false), 'profile-share-modal');
  useBackOverlay(
    Boolean(connectionsModal),
    () => setConnectionsModal(null),
    'profile-connections-modal'
  );
  useBackOverlay(
    Boolean(reelsPlayerState),
    () => setReelsPlayerState(null),
    'profile-reel-modal'
  );
  useBackOverlay(
    Boolean(selectedPost),
    () => {
      setSelectedPost(null);
      setEditingPost(false);
    },
    'profile-post-modal'
  );
  useBackOverlay(
    Boolean(composerOpenMode),
    () => setComposerOpenMode(null),
    'profile-create-post'
  );
  useBackOverlay(
    createHlOpen && !hlCreating,
    () => setCreateHlOpen(false),
    'profile-create-highlight'
  );
  useBackOverlay(
    Boolean(activeHighlight) && !hlEditOpen,
    () => setActiveHighlight(null),
    'profile-highlight-viewer'
  );
  useBackOverlay(
    hlEditOpen && !hlSlideBusy,
    () => setHlEditOpen(false),
    'profile-highlight-edit'
  );

  const loadSocialData = useCallback(async () => {
    if (!uid) return;
    setContentLoading(true);
    try {
      const [hlList, tabData, repostRaw] = await Promise.all([
        fetchUserHighlights(uid).catch(() => []),
        fetchAllProfileTabData(uid).catch(() => ({
          posts: [] as ProfilePostRecord[],
          reels: [] as ProfileVideoRecord[],
          privateVideos: [] as ProfileVideoRecord[],
          savedPosts: [] as ProfilePostRecord[],
          savedReels: [] as ProfileVideoRecord[],
          likedPosts: [] as ProfilePostRecord[],
          likedReels: [] as ProfileVideoRecord[],
        })),
        fetchUserRepostedPosts({
          targetUid: uid,
          currentUid: uid,
          isApprovedFollower: true,
          isPrivateAccount: false,
          blockedUids,
          blockedByPeerUids,
        }).catch(() => [] as DiscoverPost[]),
      ]);
      setHighlights(hlList);
      setPosts(tabData.posts);
      setReels(tabData.reels);
      setPrivateVideos(tabData.privateVideos);
      setSavedPosts(tabData.savedPosts);
      setSavedReels(tabData.savedReels);
      setLikedPosts(tabData.likedPosts);
      setLikedReels(tabData.likedReels);
      setReposts(
        repostRaw.map((rp) => ({
          ...rp,
          visibilityMode:
            (rp.visibility as string) === 'private'
              ? 'private'
              : rp.visibility === 'followers'
                ? 'followers'
                : 'public',
        }))
      );
    } finally {
      setContentLoading(false);
    }
  }, [uid, blockedUids, blockedByPeerUids]);

  useEffect(() => {
    void loadSocialData();
  }, [loadSocialData]);

  const startAvatarUpload = async (file: File) => {
    if (!uid) return;
    setError(null);
    const validation = validateProfileFile(file, 'avatar', uid);
    if (!validation.ok) {
      setError(
        validation.error ||
          `Profile photo must be an image up to ${PROFILE_MEDIA_LIMITS_MB.AVATAR} MB.`
      );
      return;
    }
    setAvatarRetryFile(file);
    setAvatarUploadProgress({
      bytesTransferred: 0,
      totalBytes: file.size,
      percent: 0,
      state: 'running',
      speedBytesPerSec: 0,
      etaSeconds: null,
      fileName: file.name,
    });
    try {
      const res = await uploadProfileAvatarCompressed(uid, file, {
        onTaskCreated: (ctrl) => setAvatarUploadController(ctrl),
        onDetailedProgress: (prog) => setAvatarUploadProgress(prog),
      });
      setAvatarUrl(res.downloadUrl);
      setAvatarRetryFile(null);
      setAvatarUploadController(null);
      window.setTimeout(() => setAvatarUploadProgress(null), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload profile picture.');
      setAvatarUploadController(null);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    await startAvatarUpload(file);
  };

  const startCoverUpload = async (file: File) => {
    if (!uid) return;
    setError(null);
    setSocialBanner(null);
    const validation = validateProfileFile(file, 'cover', uid);
    if (!validation.ok) {
      setError(
        validation.error ||
          `Cover photo must be an image up to ${PROFILE_MEDIA_LIMITS_MB.COVER} MB.`
      );
      return;
    }
    setCoverBusy(true);
    setCoverRetryFile(file);
    setCoverUploadProgress({
      bytesTransferred: 0,
      totalBytes: file.size,
      percent: 0,
      state: 'running',
      speedBytesPerSec: 0,
      etaSeconds: null,
      fileName: file.name,
    });
    try {
      const compressed = await compressImageFileForProfile(file, 1440, 0.8);
      const uploadFile = new File([compressed.blob], compressed.fileName, {
        type: compressed.contentType,
      });
      const url = await uploadProfileCoverMedia(uid, uploadFile, {
        onTaskCreated: (ctrl) => setCoverUploadController(ctrl),
        onDetailedProgress: (prog) => setCoverUploadProgress(prog),
      });
      setCoverUrl(url);
      await onUpdateProfile({
        ...profile,
        name: name.trim() || profile.name,
        username: username.trim() || profile.username,
        about: about.trim(),
        email: email.trim(),
        avatarColor,
        avatar: avatarUrl,
        coverUrl: url,
        websiteUrl,
        category,
        location,
      });
      if (onUpdateDiscoverPrivacy) {
        await onUpdateDiscoverPrivacy({ coverUrl: url }).catch(() => {});
      }
      setCoverRetryFile(null);
      setSocialBanner('Cover photo updated.');
      setCoverUploadController(null);
      window.setTimeout(() => setCoverUploadProgress(null), 1800);
      window.setTimeout(() => setSocialBanner(null), 2400);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cover upload failed.');
      setCoverUploadController(null);
    } finally {
      setCoverBusy(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    await startCoverUpload(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const normalizedWebsite = websiteUrl.trim()
        ? sanitizeExternalHref(websiteUrl.trim())
        : '';
      await onUpdateProfile({
        ...profile,
        name: name.trim() || profile.name,
        username: username.trim() || profile.username,
        about: about.trim(),
        email: email.trim(),
        avatarColor,
        avatar: avatarUrl,
        coverUrl,
        websiteUrl: normalizedWebsite,
        category: category.trim(),
        location: location.trim(),
        accountPrivacy,
        discoverable,
      });
      if (onUpdateDiscoverPrivacy) {
        await onUpdateDiscoverPrivacy({
          accountPrivacy,
          discoverable,
          about: about.trim(),
          coverUrl: coverUrl || '',
          websiteUrl: normalizedWebsite,
          category: category.trim(),
          location: location.trim(),
        });
      }
      triggerMechPulse();
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid || !hlTitleDraft.trim() || hlCreating) return;
    setHlCreating(true);
    setSocialBanner(null);
    try {
      const created = await createProfileHighlight({
        uid,
        title: hlTitleDraft,
        coverFile: hlFileDraft,
        coverUrl: !hlFileDraft ? avatarUrl : undefined,
      });
      setHighlights((prev) => [created, ...prev]);
      setHlTitleDraft('');
      setHlFileDraft(null);
      setCreateHlOpen(false);
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Could not create highlight.'));
    } finally {
      setHlCreating(false);
    }
  };

  const handleAddHighlightSlide = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeHighlight || !uid || hlSlideBusy) return;
    setHlSlideBusy(true);
    try {
      const uploaded = await uploadHighlightSlideMedia(uid, activeHighlight.id, file);
      const nextSlide: StoryHighlightSlide = {
        id: `hls_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mediaUrl: uploaded.mediaUrl,
        mediaType: uploaded.mediaType,
        createdAtMs: Date.now(),
      };
      const nextSlides = [...activeHighlight.slides, nextSlide];
      const nextCover = activeHighlight.coverUrl || uploaded.mediaUrl;
      await updateProfileHighlight({
        highlightId: activeHighlight.id,
        uid,
        slides: nextSlides,
        coverUrl: nextCover,
      });
      const updatedHl: StoryHighlight = {
        ...activeHighlight,
        slides: nextSlides,
        coverUrl: nextCover,
        updatedAtMs: Date.now(),
      };
      setActiveHighlight(updatedHl);
      setActiveSlideIdx(nextSlides.length - 1);
      setHighlights((prev) => prev.map((h) => (h.id === updatedHl.id ? updatedHl : h)));
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Failed to add slide.'));
    } finally {
      setHlSlideBusy(false);
      if (hlSlideInputRef.current) hlSlideInputRef.current.value = '';
    }
  };

  const handleChangeHighlightCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeHighlight || !uid || hlSlideBusy) return;
    setHlSlideBusy(true);
    try {
      const uploaded = await uploadHighlightSlideMedia(uid, activeHighlight.id, file);
      await updateProfileHighlight({
        highlightId: activeHighlight.id,
        uid,
        coverUrl: uploaded.mediaUrl,
      });
      const updatedHl: StoryHighlight = {
        ...activeHighlight,
        coverUrl: uploaded.mediaUrl,
        updatedAtMs: Date.now(),
      };
      setActiveHighlight(updatedHl);
      setHighlights((prev) => prev.map((h) => (h.id === updatedHl.id ? updatedHl : h)));
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Failed to update highlight cover.'));
    } finally {
      setHlSlideBusy(false);
      if (hlCoverEditInputRef.current) hlCoverEditInputRef.current.value = '';
    }
  };

  const handleSaveHighlightTitle = async () => {
    if (!activeHighlight || !uid || !hlEditTitle.trim()) return;
    const clean = hlEditTitle.trim().slice(0, 32);
    try {
      await updateProfileHighlight({
        highlightId: activeHighlight.id,
        uid,
        title: clean,
      });
      const updatedHl = { ...activeHighlight, title: clean, updatedAtMs: Date.now() };
      setActiveHighlight(updatedHl);
      setHighlights((prev) => prev.map((h) => (h.id === updatedHl.id ? updatedHl : h)));
      setHlEditOpen(false);
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Failed to rename highlight.'));
    }
  };

  const handleDeleteCurrentSlide = async () => {
    if (!activeHighlight || !uid) return;
    const nextSlides = activeHighlight.slides.filter((_, i) => i !== activeSlideIdx);
    try {
      if (nextSlides.length === 0) {
        await deleteProfileHighlight(activeHighlight.id);
        setHighlights((prev) => prev.filter((h) => h.id !== activeHighlight.id));
        setActiveHighlight(null);
        return;
      }
      await updateProfileHighlight({
        highlightId: activeHighlight.id,
        uid,
        slides: nextSlides,
      });
      const updatedHl = { ...activeHighlight, slides: nextSlides, updatedAtMs: Date.now() };
      setActiveHighlight(updatedHl);
      setActiveSlideIdx((i) => Math.max(0, Math.min(i, nextSlides.length - 1)));
      setHighlights((prev) => prev.map((h) => (h.id === updatedHl.id ? updatedHl : h)));
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Unable to delete slide.'));
    }
  };

  const handleDeleteHighlight = async () => {
    if (!activeHighlight) return;
    try {
      await deleteProfileHighlight(activeHighlight.id);
      setHighlights((prev) => prev.filter((h) => h.id !== activeHighlight.id));
      setActiveHighlight(null);
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Unable to delete highlight.'));
    }
  };

  const openPostDetail = async (post: ProfilePostRecord) => {
    setSelectedPost(post);
    setCarouselSlideIdx(0);
    setEditingPost(false);
    setEditPostCaption(post.caption);
    setEditPostLocation(post.location || '');
    setEditPostVisibility(post.visibilityMode || 'public');
    setCommentsLoading(true);
    try {
      const list = await fetchPostComments(post.id);
      setPostComments(list);
    } catch {
      setPostComments([]);
    } finally {
      setCommentsLoading(false);
    }
  };

  const patchAllPostLists = (updater: (list: ProfilePostRecord[]) => ProfilePostRecord[]) => {
    setPosts(updater);
    setReposts(updater);
    setSavedPosts(updater);
    setLikedPosts(updater);
  };

  const handleTogglePostLike = async (post: ProfilePostRecord) => {
    const optimisticLiked = !post.isLiked;
    const optimisticCount = Math.max(0, post.likesCount + (optimisticLiked ? 1 : -1));
    const applyUpdate = (list: ProfilePostRecord[]) =>
      list.map((p) =>
        p.id === post.id ? { ...p, isLiked: optimisticLiked, likesCount: optimisticCount } : p
      );
    patchAllPostLists(applyUpdate);
    if (selectedPost?.id === post.id) {
      setSelectedPost({ ...post, isLiked: optimisticLiked, likesCount: optimisticCount });
    }
    try {
      const res = await toggleLikeDiscoverPost(post.id, uid);
      const syncUpdate = (list: ProfilePostRecord[]) =>
        list.map((p) =>
          p.id === post.id ? { ...p, isLiked: res.isLiked, likesCount: res.likesCount } : p
        );
      patchAllPostLists(syncUpdate);
      if (res.isLiked) {
        setLikedPosts((prev) =>
          prev.some((p) => p.id === post.id)
            ? syncUpdate(prev)
            : [{ ...post, isLiked: true, likesCount: res.likesCount }, ...prev]
        );
      } else {
        setLikedPosts((prev) => prev.filter((p) => p.id !== post.id));
      }
      if (selectedPost?.id === post.id) {
        setSelectedPost((prev) =>
          prev ? { ...prev, isLiked: res.isLiked, likesCount: res.likesCount } : prev
        );
      }
    } catch {
      // revert silently if failed
    }
  };

  const handleTogglePostSave = async (post: ProfilePostRecord) => {
    try {
      const res = await toggleSaveDiscoverPost(post.id, uid);
      const patch = (list: ProfilePostRecord[]) =>
        list.map((p) =>
          p.id === post.id ? { ...p, isSaved: res.isSaved, savesCount: res.savesCount } : p
        );
      patchAllPostLists(patch);
      if (res.isSaved) {
        setSavedPosts((prev) =>
          prev.some((p) => p.id === post.id)
            ? patch(prev)
            : [{ ...post, isSaved: true, savesCount: res.savesCount }, ...prev]
        );
      } else {
        setSavedPosts((prev) => prev.filter((p) => p.id !== post.id));
      }
      if (selectedPost?.id === post.id) {
        setSelectedPost((prev) =>
          prev ? { ...prev, isSaved: res.isSaved, savesCount: res.savesCount } : prev
        );
      }
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Unable to update saved post.'));
    }
  };

  const handleTogglePostRepost = async (post: ProfilePostRecord) => {
    try {
      const res = await toggleRepostDiscoverPost(post.id, post.authorUid, uid);
      const patch = (list: ProfilePostRecord[]) =>
        list.map((p) =>
          p.id === post.id
            ? { ...p, isReposted: res.isReposted, repostsCount: res.repostsCount }
            : p
        );
      patchAllPostLists(patch);
      if (res.isReposted) {
        setReposts((prev) =>
          prev.some((p) => p.id === post.id)
            ? patch(prev)
            : [{ ...post, isReposted: true, repostsCount: res.repostsCount }, ...prev]
        );
      } else {
        setReposts((prev) => prev.filter((p) => p.id !== post.id));
      }
      if (selectedPost?.id === post.id) {
        setSelectedPost((prev) =>
          prev ? { ...prev, isReposted: res.isReposted, repostsCount: res.repostsCount } : prev
        );
      }
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Unable to update repost.'));
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPost || !commentDraft.trim() || commentBusy) return;
    setCommentBusy(true);
    try {
      const added = await addDiscoverComment({
        postId: selectedPost.id,
        author: {
          uid,
          name: profile.name,
          username: profile.username,
          avatar: profile.avatar,
          avatarColor: profile.avatarColor,
          verified: profile.verified || isVerified,
        },
        text: commentDraft,
      });
      setPostComments((prev) => [...prev, added]);
      setCommentDraft('');
      const bump = (list: ProfilePostRecord[]) =>
        list.map((p) =>
          p.id === selectedPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p
        );
      patchAllPostLists(bump);
      setSelectedPost((prev) =>
        prev ? { ...prev, commentsCount: prev.commentsCount + 1 } : prev
      );
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Unable to add comment.'));
    } finally {
      setCommentBusy(false);
    }
  };

  const handleSavePostEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPost || selectedPost.authorUid !== uid || editPostBusy) return;
    setEditPostBusy(true);
    try {
      const res = await updateProfilePostMetadata({
        postId: selectedPost.id,
        caption: editPostCaption,
        location: editPostLocation,
        visibility: editPostVisibility,
      });
      const updatedPost: ProfilePostRecord = {
        ...selectedPost,
        caption: res.caption,
        location: res.location || undefined,
        tags: res.tags,
        visibilityMode: res.visibilityMode,
        visibility: res.visibilityMode === 'followers' ? 'followers' : 'public',
      };
      patchAllPostLists((list) => list.map((p) => (p.id === updatedPost.id ? updatedPost : p)));
      setSelectedPost(updatedPost);
      setEditingPost(false);
      // Move private video post into Private tab if visibility changed to private
      if (updatedPost.mediaType === 'video' && updatedPost.visibilityMode === 'private') {
        void loadSocialData();
      }
      setSocialBanner('Post updated.');
      window.setTimeout(() => setSocialBanner(null), 2000);
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Unable to update post.'));
    } finally {
      setEditPostBusy(false);
    }
  };

  const handleDeleteOwnPost = async (post: ProfilePostRecord) => {
    if (post.authorUid !== uid) return;
    try {
      await deleteProfilePostWithMedia(post);
      patchAllPostLists((prev) => prev.filter((p) => p.id !== post.id));
      setSelectedPost(null);
      setEditingPost(false);
      setSocialBanner('Post deleted.');
      window.setTimeout(() => setSocialBanner(null), 2000);
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Unable to delete post.'));
    }
  };

  const handleReelUpdated = (updated: ProfileVideoRecord) => {
    const syncList = (list: ProfileVideoRecord[]) =>
      list.map((r) => (r.id === updated.id ? updated : r));
    setReels((prev) =>
      updated.visibilityMode === 'private'
        ? prev.filter((r) => r.id !== updated.id)
        : prev.some((r) => r.id === updated.id)
          ? syncList(prev)
          : [updated, ...prev]
    );
    setPrivateVideos((prev) =>
      updated.visibilityMode === 'private'
        ? prev.some((r) => r.id === updated.id)
          ? syncList(prev)
          : [updated, ...prev]
        : prev.filter((r) => r.id !== updated.id)
    );
    setSavedReels((prev) =>
      updated.isSaved
        ? prev.some((r) => r.id === updated.id)
          ? syncList(prev)
          : [updated, ...prev]
        : prev.filter((r) => r.id !== updated.id)
    );
    setLikedReels((prev) =>
      updated.isLiked
        ? prev.some((r) => r.id === updated.id)
          ? syncList(prev)
          : [updated, ...prev]
        : prev.filter((r) => r.id !== updated.id)
    );
    setReelsPlayerState((prev) =>
      prev ? { ...prev, list: syncList(prev.list) } : null
    );
  };

  const handleReelDeleted = (videoId: string) => {
    setReels((prev) => prev.filter((r) => r.id !== videoId));
    setPrivateVideos((prev) => prev.filter((r) => r.id !== videoId));
    setSavedReels((prev) => prev.filter((r) => r.id !== videoId));
    setLikedReels((prev) => prev.filter((r) => r.id !== videoId));
    setReelsPlayerState(null);
  };

  const openConnections = async (direction: 'followers' | 'following') => {
    if (!uid) return;
    setConnectionsModal(direction);
    setConnectionsLoading(true);
    try {
      const list = await fetchProfileFollowConnections(uid, direction);
      setConnectionsList(list);
    } catch {
      setConnectionsList([]);
    } finally {
      setConnectionsLoading(false);
    }
  };

  const handleRemoveConnection = async (edge: DiscoverFollowRecord) => {
    if (!connectionsModal) return;
    try {
      if (connectionsModal === 'followers') {
        const removed = await removeFollowerEdge(edge.followerUid, uid);
        if (removed) {
          setConnectionsList((prev) => prev.filter((e) => e.id !== edge.id));
          setFollowerCountDelta((d) => d - 1);
        }
      } else {
        const res = await unfollowOrCancelFollow(uid, edge.targetUid);
        setConnectionsList((prev) => prev.filter((e) => e.id !== edge.id));
        if (res === 'accepted') setFollowingCountDelta((d) => d - 1);
      }
    } catch (err) {
      setSocialBanner(parseFriendlyFirestoreError(err, 'Unable to update connection.'));
    }
  };

  const handleNativeShareProfile = async () => {
    const profileUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?user=${encodeURIComponent(profile.username.replace(/^@/, ''))}`
        : profile.username;
    const shareText = `Connect with ${profile.name} (${profile.username}) on Nexus Chat Pro`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: profile.name, text: shareText, url: profileUrl });
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(`${shareText}\n${profileUrl}`);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const displayFollowersCount = Math.max(
    0,
    (discoverProfile?.followersCount ?? 0) + followerCountDelta
  );
  const displayFollowingCount = Math.max(
    0,
    (discoverProfile?.followingCount ?? 0) + followingCountDelta
  );
  const displayPostsCount = Math.max(posts.length, discoverProfile?.postsCount ?? 0);
  const totalLikesCount =
    posts.reduce((sum, p) => sum + (p.likesCount || 0), 0) +
    reels.reduce((sum, r) => sum + (r.likesCount || 0), 0) +
    privateVideos.reduce((sum, r) => sum + (r.likesCount || 0), 0);
  const quotaSummary = getProfileQuotaSummary(uid, posts, reels, privateVideos);
  const safeWebsiteHref = sanitizeExternalHref(websiteUrl);

  const renderGridItems = (items: ProfilePostRecord[], emptyLabel: string, emptyHint: string) => {
    if (contentLoading) {
      return (
        <div className="grid grid-cols-3 gap-1 p-1">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-square rounded-lg bg-slate-100 dark:bg-[#202C33] animate-pulse"
            />
          ))}
        </div>
      );
    }
    if (items.length === 0) {
      return (
        <div className="mx-3 my-4 p-8 rounded-2xl bg-slate-50 dark:bg-[#202C33]/50 border border-slate-200 dark:border-[#2A3942] text-center space-y-2">
          <ImageIcon className="w-8 h-8 text-slate-400 dark:text-[#8696A0] mx-auto opacity-75" />
          <p className="text-sm font-semibold text-slate-800 dark:text-[#E9EDEF]">{emptyLabel}</p>
          <p className="text-xs text-slate-500 dark:text-[#8696A0] max-w-xs mx-auto">{emptyHint}</p>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-3 gap-1 p-1">
        {items.map((post) => {
          const isCarousel = Boolean(post.mediaItems && post.mediaItems.length > 1);
          return (
            <button
              key={post.id}
              type="button"
              onClick={() => void openPostDetail(post)}
              className="group relative aspect-square bg-slate-100 dark:bg-[#202C33] rounded-md overflow-hidden border border-slate-200/70 dark:border-[#222E35] text-left focus:outline-none focus:ring-2 focus:ring-[#25D366]"
            >
              {post.mediaUrl ? (
                post.mediaType === 'video' ? (
                  <>
                    {post.thumbnailUrl ? (
                      <img
                        src={post.thumbnailUrl}
                        alt={post.caption || 'Video post'}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <video
                        src={post.mediaUrl}
                        preload="none"
                        muted
                        className="w-full h-full object-cover bg-black"
                      />
                    )}
                    <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-black/65 text-white flex items-center justify-center">
                      <Play className="w-2.5 h-2.5 fill-white ml-0.5" />
                    </span>
                  </>
                ) : (
                  <>
                    <img
                      src={post.mediaUrl}
                      alt={post.caption || 'Post'}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    {isCarousel && (
                      <span
                        className="absolute top-1.5 left-1.5 px-1.5 h-5 rounded-full bg-black/65 text-white flex items-center gap-0.5 text-[9px] font-bold"
                        title="Carousel"
                      >
                        <Layers className="w-2.5 h-2.5" />
                        {post.mediaItems?.length}
                      </span>
                    )}
                  </>
                )
              ) : (
                <div className="w-full h-full p-2.5 bg-gradient-to-br from-[#0B2A24] via-[#111B21] to-[#132A38] flex items-center justify-center">
                  <p className="text-[11px] leading-snug text-[#E9EDEF] line-clamp-5 text-center font-medium">
                    {post.caption}
                  </p>
                </div>
              )}
              <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3 text-white text-xs font-semibold">
                <span className="flex items-center gap-1">
                  <Heart className="w-3.5 h-3.5 fill-white" />
                  {post.likesCount}
                </span>
                <span className="flex items-center gap-1">
                  <MessageCircle className="w-3.5 h-3.5 fill-white" />
                  {post.commentsCount}
                </span>
              </div>
              {post.visibilityMode === 'private' ? (
                <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/70 text-amber-300 flex items-center justify-center">
                  <Lock className="w-2.5 h-2.5" />
                </span>
              ) : (
                post.visibilityMode === 'followers' && (
                  <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/65 text-[#25D366] flex items-center justify-center">
                    <Users className="w-2.5 h-2.5" />
                  </span>
                )
              )}
            </button>
          );
        })}
      </div>
    );
  };

  const renderVideoGrid = (
    list: ProfileVideoRecord[],
    emptyLabel: string,
    emptyHint: string,
    isPrivateTab = false
  ) => {
    if (contentLoading) {
      return (
        <div className="grid grid-cols-3 gap-1 p-1">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[9/14] rounded-lg bg-slate-100 dark:bg-[#202C33] animate-pulse"
            />
          ))}
        </div>
      );
    }
    if (list.length === 0) {
      return (
        <div className="mx-3 my-4 p-8 rounded-2xl bg-slate-50 dark:bg-[#202C33]/50 border border-slate-200 dark:border-[#2A3942] text-center space-y-2">
          {isPrivateTab ? (
            <Lock className="w-8 h-8 text-amber-400/80 mx-auto" />
          ) : (
            <Film className="w-8 h-8 text-slate-400 dark:text-[#8696A0] mx-auto opacity-75" />
          )}
          <p className="text-sm font-semibold text-slate-800 dark:text-[#E9EDEF]">{emptyLabel}</p>
          <p className="text-xs text-slate-500 dark:text-[#8696A0] max-w-xs mx-auto">{emptyHint}</p>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-3 gap-1 p-1">
        {list.map((reel, idx) => (
          <button
            key={reel.id}
            type="button"
            onClick={() => setReelsPlayerState({ list, index: idx })}
            className="group relative aspect-[9/14] rounded-md overflow-hidden bg-black border border-[#222E35] text-left"
          >
            {reel.thumbnailUrl ? (
              <img
                src={reel.thumbnailUrl}
                alt={reel.caption || 'Reel'}
                loading="lazy"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-[#1A262E] to-[#0B141A] text-white/70">
                <Film className="w-6 h-6 mb-1" />
                <span className="text-[10px]">Video</span>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
            {(reel.visibilityMode === 'private' || isPrivateTab) && (
              <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/70 text-amber-300 flex items-center justify-center">
                <Lock className="w-2.5 h-2.5" />
              </span>
            )}
            {reel.durationSec > 0 && (
              <span className="absolute top-1.5 left-1.5 px-1 py-0.5 rounded bg-black/65 text-[9px] font-mono text-white">
                {Math.floor(reel.durationSec / 60)}:{String(reel.durationSec % 60).padStart(2, '0')}
              </span>
            )}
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
    );
  };

  return (
    <div className="cwf-slot-target-profile relative flex flex-col h-full w-full max-w-full overflow-x-hidden bg-white dark:bg-[#111B21]">
      <WinterFreezeScreenOverlay />
      {/* Top Header */}
      <header className="safe-header flex items-center justify-between px-3 bg-white dark:bg-[#202C33] border-b border-slate-200 dark:border-[#2A3942] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              triggerMechPulse();
              nav.goBack();
            }}
            aria-label={viewMode === 'edit' ? 'Back to profile overview' : 'Back'}
            className="mech-press min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {accountPrivacy === 'private' && viewMode === 'profile' && (
                <Lock className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
              )}
              <h1
                className={`text-[17px] font-display font-bold truncate ${
                  isOfficialAdmin
                    ? 'text-[#059669] dark:text-[#34D399]'
                    : 'text-slate-900 dark:text-[#E9EDEF]'
                }`}
              >
                {viewMode === 'edit' ? 'Edit Profile' : profile.username || profile.name}
              </h1>
              {isOfficialAdmin ? (
                <OfficialAdminBadges size="xs" showPill />
              ) : (
                Boolean(profile.verified || isVerified) && <VerifiedBadge size="xs" />
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {viewMode === 'profile' && (
            <button
              type="button"
              onClick={() => setComposerOpenMode('post')}
              aria-label="Create new post"
              title="New Post or Reel"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942]"
            >
              <Plus className="w-5 h-5 text-[#25D366]" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (onOpenQrConnect) {
                onOpenQrConnect();
              } else {
                setShowQrModal(true);
              }
            }}
            aria-label="Open QR Connect"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[#00A884] dark:text-[#25D366] hover:bg-slate-100 dark:hover:bg-[#2A3942]"
          >
            <QrCode className="w-5 h-5" />
          </button>
          {onOpenSettings && viewMode === 'profile' && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Settings"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942]"
            >
              <Settings className="w-5 h-5" />
            </button>
          )}
        </div>
      </header>

      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        onChange={handleCoverUpload}
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handlePhotoUpload}
        className="hidden"
      />

      {viewMode === 'profile' ? (
        <div
          ref={profileScrollRef}
          className="flex-1 min-h-0 overflow-y-auto ios-scroll scroll-gpu-list custom-scrollbar pb-[max(5.5rem,calc(4.5rem+env(safe-area-inset-bottom,0px)))] max-w-2xl w-full mx-auto"
        >
          {(avatarUploadProgress || coverUploadProgress) && (
            <div className="px-4 pt-3 space-y-2">
              {avatarUploadProgress && (
                <div className="space-y-1">
                  <ResumableUploadProgressBar
                    progress={avatarUploadProgress}
                    controller={avatarUploadController}
                    label="Profile photo (max 5 MB)"
                    compact
                    onDismissError={() => setAvatarUploadProgress(null)}
                  />
                  {(avatarUploadProgress.state === 'error' || avatarUploadProgress.state === 'canceled') &&
                    avatarRetryFile && (
                      <button
                        type="button"
                        onClick={() => void startAvatarUpload(avatarRetryFile)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#25D366] text-[#0B141A] text-[11px] font-bold"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Retry photo upload
                      </button>
                    )}
                </div>
              )}
              {coverUploadProgress && (
                <div className="space-y-1">
                  <ResumableUploadProgressBar
                    progress={coverUploadProgress}
                    controller={coverUploadController}
                    label="Cover photo (max 5 MB)"
                    compact
                    onDismissError={() => setCoverUploadProgress(null)}
                  />
                  {(coverUploadProgress.state === 'error' || coverUploadProgress.state === 'canceled') &&
                    coverRetryFile && (
                      <button
                        type="button"
                        onClick={() => void startCoverUpload(coverRetryFile)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#25D366] text-[#0B141A] text-[11px] font-bold"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Retry cover upload
                      </button>
                    )}
                </div>
              )}
            </div>
          )}
          {/* Cover Banner */}
          <div className="relative h-28 sm:h-36 bg-gradient-to-br from-[#06382E] via-[#111B21] to-[#0E2430] overflow-hidden">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={`${profile.name} cover`}
                className="w-full h-full object-cover"
              />
            ) : null}
            <WinterFreezeProfileBackdrop variant="cover" />
            <button
              type="button"
              disabled={coverBusy}
              onClick={() => coverInputRef.current?.click()}
              className="mech-press z-20 absolute bottom-2.5 right-3 px-2.5 py-1 rounded-lg bg-[#111B21]/92 hover:bg-[#111B21] border border-[#222E35] text-[11px] font-medium text-[#E9EDEF] flex items-center gap-1.5"
            >
              {coverBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25D366]" />
              ) : (
                <Camera className="w-3.5 h-3.5 text-[#25D366]" />
              )}
              <span>{coverBusy ? 'Uploading...' : 'Cover'}</span>
            </button>
          </div>

          <div
            className={`relative overflow-hidden px-3 sm:px-4 pt-3 pb-4 space-y-3.5 ${
              isOfficialAdmin ? 'official-admin-spotlight-card rounded-b-3xl' : ''
            }`}
          >
            {isOfficialAdmin && <OfficialAdminProfileBackdrop />}
            <WinterFreezeProfileBackdrop variant="header" />
            {/* Avatar + 3-Stat Row */}
            <div className="relative z-10 mt-3 flex items-end gap-2.5 sm:gap-4 min-w-0">
              <WinterFreezeAvatarFrame>
                <div
                  className={`relative rounded-full p-1 bg-white dark:bg-[#040B10] shrink-0 ${
                    !isOfficialAdmin
                      ? effectiveVip
                        ? 'nx-vip-verified-frame'
                        : Boolean(profile.verified || isVerified || effectiveBlueVerified)
                          ? 'nx-blue-verified-frame'
                          : ''
                      : ''
                  }`}
                >
                  {isOfficialAdmin ? (
                    <OfficialAdminAvatarRing size="xl">
                      <Avatar
                        name={profile.name}
                        src={avatarUrl}
                        color={avatarColor}
                        isOnline={profile.online ?? true}
                        size="xl"
                      />
                    </OfficialAdminAvatarRing>
                  ) : (
                    <Avatar
                      name={profile.name}
                      src={avatarUrl}
                      color={avatarColor}
                      isOnline={profile.online ?? true}
                      size="xl"
                    />
                  )}
                </div>
              </WinterFreezeAvatarFrame>

              <div className="flex-1 min-w-0 grid grid-cols-4 gap-0.5 sm:gap-1 pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setActiveTab('posts')}
                  className="py-1.5 px-0.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-white/5 transition-colors min-w-0"
                >
                  <p className={`text-sm sm:text-base font-bold tabular-nums ${isOfficialAdmin ? 'text-[#E9EDEF]' : 'text-slate-900 dark:text-[#E9EDEF]'}`}>
                    {displayPostsCount}
                  </p>
                  <p className={`text-[9.5px] xs:text-[10px] sm:text-[11px] truncate ${isOfficialAdmin ? 'text-[#8696A0]' : 'text-slate-500 dark:text-[#8696A0]'}`}>Posts</p>
                </button>
                <button
                  type="button"
                  onClick={() => void openConnections('followers')}
                  className="py-1.5 px-0.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-white/5 transition-colors min-w-0"
                >
                  <p className={`text-sm sm:text-base font-bold tabular-nums ${isOfficialAdmin ? 'text-[#E9EDEF]' : 'text-slate-900 dark:text-[#E9EDEF]'}`}>
                    {displayFollowersCount}
                  </p>
                  <p className={`text-[9.5px] xs:text-[10px] sm:text-[11px] truncate ${isOfficialAdmin ? 'text-[#8696A0]' : 'text-slate-500 dark:text-[#8696A0]'}`}>Followers</p>
                </button>
                <button
                  type="button"
                  onClick={() => void openConnections('following')}
                  className="py-1.5 px-0.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-white/5 transition-colors min-w-0"
                >
                  <p className={`text-sm sm:text-base font-bold tabular-nums ${isOfficialAdmin ? 'text-[#E9EDEF]' : 'text-slate-900 dark:text-[#E9EDEF]'}`}>
                    {displayFollowingCount}
                  </p>
                  <p className={`text-[9.5px] xs:text-[10px] sm:text-[11px] truncate ${isOfficialAdmin ? 'text-[#8696A0]' : 'text-slate-500 dark:text-[#8696A0]'}`}>Following</p>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('liked')}
                  className="py-1.5 px-0.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-white/5 transition-colors min-w-0"
                >
                  <p className={`text-sm sm:text-base font-bold tabular-nums ${isOfficialAdmin ? 'text-[#E9EDEF]' : 'text-slate-900 dark:text-[#E9EDEF]'}`}>
                    {totalLikesCount}
                  </p>
                  <p className={`text-[9.5px] xs:text-[10px] sm:text-[11px] truncate ${isOfficialAdmin ? 'text-[#8696A0]' : 'text-slate-500 dark:text-[#8696A0]'}`}>Likes</p>
                </button>
              </div>
            </div>

            {/* Name, Category, Bio, Website & Location */}
            <div className="relative z-10 space-y-1.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2
                  className={`text-lg font-display font-bold ${
                    isOfficialAdmin
                      ? 'text-[#6EE7B7]'
                      : 'text-slate-900 dark:text-[#E9EDEF]'
                  }`}
                >
                  {profile.name}
                </h2>
                {isOfficialAdmin ? (
                  <OfficialAdminBadges size="sm" showPill />
                ) : (
                  Boolean(profile.verified || isVerified || effectiveBlueVerified) && <VerifiedBadge size="sm" />
                )}
                {effectiveVip && <VipBadge size="sm" />}
                <MarketplaceIdentityBadges
                  uid={uid}
                  displayName={profile.name}
                  avatar={profile.avatar}
                  size="sm"
                  forceShowHidden
                />
                {category && (
                  <span className="px-2 py-0.5 rounded-md bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-[11px] font-semibold">
                    {category}
                  </span>
                )}
              </div>
              {effectivePlanId && (
                <div className="pt-0.5">
                  <SubscriptionPlanTag
                    planId={effectivePlanId}
                    planName={activePlanName}
                    expiresAtMs={planExpiresAtMs}
                    onClick={onOpenSubscription}
                  />
                </div>
              )}
              {isOfficialAdmin && (
                <div className="inline-flex items-center gap-2 px-3 py-0.5 rounded-full bg-[#051B14]/85 border border-[#25D366]/45">
                  <OfficialAdminOnlineDot online={profile.online ?? true} />
                  <OfficialAdminSubtitle title={officialAdminTitle} />
                </div>
              )}

              {myBadgeIds.length > 0 && customBadges.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {myBadgeIds
                    .map((bid) => customBadges.find((b) => b.id === bid))
                    .filter((b): b is CustomBadgeDefinition => Boolean(b))
                    .map((badge) => (
                      <span
                        key={badge.id}
                        title={badge.description || badge.label}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-semibold border"
                        style={{
                          backgroundColor: `${badge.color || '#25D366'}18`,
                          borderColor: `${badge.color || '#25D366'}45`,
                          color: badge.color || '#25D366',
                        }}
                      >
                        <span>{badge.emoji}</span>
                        <span>{badge.label}</span>
                      </span>
                    ))}
                </div>
              )}

              {profile.about && (
                <p className="text-sm text-slate-700 dark:text-[#D1D7DB] leading-relaxed whitespace-pre-wrap">
                  {profile.about}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                {location && (
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-[#8696A0]">
                    <MapPin className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>{location}</span>
                  </span>
                )}
                {safeWebsiteHref && (
                  <a
                    href={safeWebsiteHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#00A884] dark:text-[#25D366] hover:underline font-medium max-w-full truncate"
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {safeWebsiteHref.replace(/^https?:\/\//i, '')}
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                )}
              </div>
            </div>

            {/* Action Buttons Row */}
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  triggerMechPulse();
                  setViewMode('edit');
                }}
                className="mech-press flex-1 py-2 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs sm:text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] flex items-center justify-center gap-1.5 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Edit Profile</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerMechPulse();
                  setShareOpen(true);
                }}
                className="mech-press flex-1 py-2 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs sm:text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] flex items-center justify-center gap-1.5 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Share Profile</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerMechPulse();
                  if (onOpenQrConnect) {
                    onOpenQrConnect();
                  } else {
                    setShowQrModal(true);
                  }
                }}
                aria-label="Profile QR code"
                className="mech-press py-2 px-3 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 text-xs sm:text-sm font-semibold text-[#00A884] dark:text-[#25D366] flex items-center justify-center transition-colors"
              >
                <QrCode className="w-4 h-4" />
              </button>
              {onOpenNameDrop && (
                <button
                  type="button"
                  onClick={() => {
                    triggerMechPulse();
                    onOpenNameDrop();
                  }}
                  aria-label="NEXUS NameDrop Pro"
                  title="NEXUS NameDrop Pro"
                  className="mech-press py-2 px-3 rounded-xl bg-gradient-to-r from-[#25D366]/20 to-[#F59E0B]/20 border border-[#25D366]/35 hover:border-[#25D366]/60 text-xs sm:text-sm font-semibold text-[#25D366] flex items-center justify-center transition-colors"
                >
                  <Radio className="w-4 h-4" />
                </button>
              )}
            </div>

            {onOpenBlueBadgePurchase && !isOfficialAdmin && (
              <button
                type="button"
                onClick={onOpenBlueBadgePurchase}
                className={`w-full py-2.5 px-4 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-between transition-colors ${
                  effectiveBlueVerified
                    ? 'bg-[#1877F2]/10 hover:bg-[#1877F2]/18 border-[#1877F2]/35 text-slate-900 dark:text-[#E9EDEF]'
                    : 'bg-gradient-to-r from-[#1877F2]/15 via-sky-500/12 to-[#00A884]/15 hover:from-[#1877F2]/25 hover:to-[#00A884]/25 border-[#1877F2]/40 text-slate-900 dark:text-[#E9EDEF]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <VerifiedBadge size="sm" />
                  <span className="truncate">
                    {effectiveBlueVerified
                      ? `Blue Verified Active${planExpiresAtMs > 0 ? ` · Expires ${new Date(planExpiresAtMs).toLocaleDateString()}` : ''}`
                      : 'Purchase Blue Badge · Get Verified & Premium Perks'}
                  </span>
                </span>
                <span className="text-[11px] font-bold text-[#1877F2] dark:text-[#60A5FA] shrink-0 ml-2">
                  {effectiveBlueVerified ? 'Renew' : 'Upgrade'}
                </span>
              </button>
            )}

            {onOpenPersonalSanctuary && (
              <button
                type="button"
                onClick={() => onOpenPersonalSanctuary('scrapbook')}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#25D366]/12 via-sky-500/12 to-violet-500/12 hover:from-[#25D366]/20 hover:to-violet-500/20 border border-[#25D366]/30 text-xs sm:text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] flex items-center justify-between transition-colors"
              >
                <span className="flex items-center gap-2">
                  <BookHeart className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  <span>Personal Sanctuary · Scrapbook, Mood &amp; Diaries</span>
                </span>
                <ChevronRight className="w-4 h-4 text-slate-500 dark:text-[#8696A0]" />
              </button>
            )}

            <ProfileMarketplaceSection
              uid={uid}
              displayName={profile.name}
              avatar={profile.avatar}
              isOwner
            />

            {/* 3D Avatar Showcase, Interactive Profile Cheers & Expansion Studio */}
            <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar3DPreview avatar={avatar3d} size="sm" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                    3D Digital Identity &amp; Trophy Showcase
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                    {achievementProgress.unlockedIds.length} Badges · {profileKudos.cheersCount} Profile Cheers
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void sendProfileCheer(uid, uid);
                    playExpansionSfx('cheer');
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 dark:text-rose-300 text-xs font-bold flex items-center gap-1"
                  aria-label="Cheer profile"
                >
                  <Heart className="w-3.5 h-3.5" />
                  <span>{profileKudos.cheersCount}</span>
                </button>
                {onOpenExpansionHub && (
                  <button
                    type="button"
                    onClick={() => onOpenExpansionHub('avatarStudio')}
                    className="px-2.5 py-1.5 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold"
                  >
                    Studio
                  </button>
                )}
              </div>
            </div>

            {profileVisitors.length > 0 && (
              <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">
                    <Eye className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]" />
                    <span>Recent Profile Visitors ({profileVisitors.length})</span>
                  </div>
                  <span className="text-[10.5px] text-slate-500 dark:text-[#8696A0]">
                    Privacy in Settings
                  </span>
                </div>
                <div className="flex items-center gap-2.5 overflow-x-auto touch-pan-x no-scrollbar py-0.5">
                  {profileVisitors.slice(0, 12).map((visitor) => (
                    <div
                      key={visitor.visitorUid}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenPublicProfile?.(visitor.visitorUid)}
                        className="flex items-center gap-2 text-left min-w-0"
                      >
                        <Avatar
                          name={visitor.visitorName}
                          src={visitor.visitorAvatarUrl}
                          size="xs"
                        />
                        <div className="min-w-0 max-w-[110px]">
                          <p className="text-[11.5px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                            {visitor.visitorName}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-[#8696A0] truncate">
                            {new Date(visitor.visitedAtMs).toLocaleDateString()}
                          </p>
                        </div>
                      </button>
                      {onClearVisitor && (
                        <button
                          type="button"
                          onClick={() => void onClearVisitor(visitor.visitorUid)}
                          aria-label={`Remove ${visitor.visitorName} from visitors`}
                          className="p-1 rounded-full text-slate-400 hover:text-rose-400"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}


            {socialBanner && (
              <div className="px-3 py-2 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 text-xs text-[#25D366] flex items-center justify-between">
                <span>{socialBanner}</span>
                <button type="button" onClick={() => setSocialBanner(null)}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Circular Story Highlights Bar */}
            <div className="pt-1">
              <div className="flex items-center gap-3.5 overflow-x-auto touch-pan-x no-scrollbar py-1">
                <button
                  type="button"
                  onClick={() => setCreateHlOpen(true)}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
                >
                  <div className="w-14 h-14 rounded-full border-2 border-dashed border-[#25D366]/60 bg-slate-50 dark:bg-[#202C33]/60 flex items-center justify-center group-hover:border-[#25D366] transition-colors">
                    <Plus className="w-5 h-5 text-[#25D366]" />
                  </div>
                  <span className="text-[11px] font-medium text-slate-600 dark:text-[#8696A0] truncate w-full text-center">
                    New
                  </span>
                </button>

                {highlights.map((hl) => (
                  <button
                    key={hl.id}
                    type="button"
                    onClick={() => {
                      setActiveHighlight(hl);
                      setActiveSlideIdx(0);
                      setHlEditTitle(hl.title);
                      setHlEditOpen(false);
                    }}
                    className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
                  >
                    <div className="w-14 h-14 rounded-full p-0.5 bg-gradient-to-tr from-[#25D366] to-[#00A884]">
                      <div className="w-full h-full rounded-full overflow-hidden bg-[#111B21] border-2 border-white dark:border-[#111B21] flex items-center justify-center">
                        {hl.coverUrl ? (
                          <img
                            src={hl.coverUrl}
                            alt={hl.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Sparkles className="w-5 h-5 text-[#25D366]" />
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-slate-700 dark:text-[#E9EDEF] truncate w-full text-center">
                      {hl.title}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 6 TikTok-style Content Tabs */}
          <div className="sticky top-0 z-10 bg-white dark:bg-[#111B21] border-y border-slate-200 dark:border-[#222E35] grid grid-cols-6">
            {(
              [
                { id: 'posts', label: 'Posts', icon: Grid3X3, count: posts.length },
                { id: 'reels', label: 'Reels', icon: Film, count: reels.length },
                { id: 'private', label: 'Private', icon: Lock, count: privateVideos.length },
                { id: 'reposts', label: 'Reposts', icon: Repeat2, count: reposts.length },
                { id: 'saved', label: 'Saved', icon: Bookmark, count: savedPosts.length + savedReels.length },
                { id: 'liked', label: 'Liked', icon: Heart, count: likedPosts.length + likedReels.length },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    triggerMechPulse();
                    setActiveTab(t.id);
                  }}
                  className={`mech-press py-2 px-0.5 flex flex-col items-center justify-center gap-0.5 border-b-2 transition-colors ${
                    active
                      ? 'border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                      : 'border-transparent text-slate-500 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF]'
                  }`}
                >
                  <div className="flex items-center gap-0.5">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[10px] font-semibold tabular-nums">{t.count}</span>
                  </div>
                  <span className="text-[9px] font-medium truncate max-w-full">{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Free-Tier Firebase Storage & Bandwidth Guard */}
          <div className="px-3 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-2 text-slate-500 dark:text-[#8696A0]">
              <span
                className={`px-2 py-0.5 rounded-md font-mono font-semibold border ${
                  quotaSummary.status === 'critical'
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                    : quotaSummary.status === 'warning'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                      : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-[#9CB0B9] border-slate-200 dark:border-[#2A3942]'
                }`}
              >
                Storage {formatBytesCompact(quotaSummary.storedBytes)} / 5 GB
              </span>
              <span className="hidden sm:inline font-mono">
                Today {formatBytesCompact(quotaSummary.sessionDownloadBytes)} / 1 GB
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setComposerOpenMode('post')}
                className="px-2.5 py-1 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-[11px] font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                Post
              </button>
              <button
                type="button"
                onClick={() => setComposerOpenMode('reel')}
                className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-[#202C33] hover:bg-slate-300 dark:hover:bg-[#2A3942] text-slate-800 dark:text-[#E9EDEF] text-[11px] font-bold inline-flex items-center gap-1"
              >
                <Film className="w-3 h-3 text-[#25D366]" />
                Reel
              </button>
            </div>
          </div>

          {/* Tab Panels */}
          <div className="min-h-[240px]">
            {activeTab === 'posts' &&
              renderGridItems(
                posts,
                'No posts yet',
                'Share a photo, carousel (up to 10), video (max 50 MB), or text update to start your grid.'
              )}

            {activeTab === 'reels' &&
              renderVideoGrid(
                reels,
                'No Reels uploaded yet',
                'Upload a vertical Reel (max 50 MB, Firebase Storage) to launch your full-screen feed.'
              )}

            {activeTab === 'private' &&
              renderVideoGrid(
                privateVideos,
                'No private videos',
                'Videos and Reels set to Private visibility stay here and are visible only to you.',
                true
              )}

            {activeTab === 'reposts' &&
              renderGridItems(
                reposts,
                'No reposts yet',
                'Repost posts from Nexus Discover to collect and share them on your profile.'
              )}

            {activeTab === 'saved' && (
              <div className="space-y-3 pb-3">
                {savedReels.length > 0 && (
                  <div>
                    <p className="px-3 pt-2 text-[11px] font-semibold text-slate-500 dark:text-[#8696A0]">
                      Saved Reels ({savedReels.length})
                    </p>
                    {renderVideoGrid(savedReels, 'No saved Reels', '')}
                  </div>
                )}
                <div>
                  {savedReels.length > 0 && (
                    <p className="px-3 pt-1 text-[11px] font-semibold text-slate-500 dark:text-[#8696A0]">
                      Saved Posts ({savedPosts.length})
                    </p>
                  )}
                  {renderGridItems(
                    savedPosts,
                    savedReels.length > 0 ? 'No saved posts' : 'Nothing saved yet',
                    'Tap the bookmark icon on posts or Reels to keep them here.'
                  )}
                </div>
              </div>
            )}

            {activeTab === 'liked' && (
              <div className="space-y-3 pb-3">
                {likedReels.length > 0 && (
                  <div>
                    <p className="px-3 pt-2 text-[11px] font-semibold text-slate-500 dark:text-[#8696A0]">
                      Liked Reels ({likedReels.length})
                    </p>
                    {renderVideoGrid(likedReels, 'No liked Reels', '')}
                  </div>
                )}
                <div>
                  {likedReels.length > 0 && (
                    <p className="px-3 pt-1 text-[11px] font-semibold text-slate-500 dark:text-[#8696A0]">
                      Liked Posts ({likedPosts.length})
                    </p>
                  )}
                  {renderGridItems(
                    likedPosts,
                    likedReels.length > 0 ? 'No liked posts' : 'No liked content yet',
                    'Posts and Reels you like will appear here automatically.'
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* PRESERVED EDIT PROFILE SCREEN + ADDITIVE SOCIAL PROFILE FIELDS */
        <form
          ref={editScrollRef}
          onSubmit={handleSave}
          className="flex-1 min-h-0 overflow-y-auto ios-scroll scroll-gpu-list custom-scrollbar p-4 sm:p-5 space-y-6 pb-[max(6rem,calc(5rem+env(safe-area-inset-bottom,0px)))] max-w-2xl w-full mx-auto"
        >
          {/* Avatar Picker + Rotating Corner Bolts */}
          <div className="mech-glass-panel relative rounded-3xl p-4 sm:p-5 flex flex-col items-center animate-panel-slide overflow-hidden">
            <div className="relative animate-avatar-zoom">
              <Avatar
                name={name || profile.name}
                src={avatarUrl}
                color={avatarColor}
                isOnline={profile.online ?? true}
                size="xl"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload new profile photo"
                className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[#25D366] text-[#0B141A] border-2 border-white dark:border-[#111B21] flex items-center justify-center shadow-md hover:bg-[#1ebe5d] active:scale-90 transition-transform"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942] active:scale-95 transition-all"
              >
                <Upload className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Change photo</span>
              </button>
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942]"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#25D366]" />
                <span>{coverBusy ? 'Uploading...' : 'Cover photo'}</span>
              </button>
              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => setAvatarUrl(undefined)}
                  className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-slate-500 dark:text-[#8696A0]"
                >
                  Use monogram
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5 mt-3">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setAvatarColor(c);
                    setAvatarUrl(undefined);
                  }}
                  aria-label={`Select color ${c}`}
                  className={`w-6 h-6 rounded-full transition-transform ${
                    !avatarUrl && avatarColor === c
                      ? 'ring-2 ring-offset-2 ring-[#25D366] scale-110 dark:ring-offset-[#111B21]'
                      : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            {(profile.verified || isVerified) && (
              <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#1877F2]/10 border border-[#1877F2]/25 text-xs font-semibold text-[#1877F2]">
                <VerifiedBadge size="xs" />
                <span>Verified account</span>
              </div>
            )}
          </div>

          {/* Editable Fields */}
          <div className="space-y-4">
            <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/60 border border-slate-200 dark:border-[#2A3942] p-4 space-y-4">
              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1.5">
                  <User className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Display name</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                  maxLength={60}
                  className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
              </div>

              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1.5">
                  <AtSign className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Username</span>
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                  required
                  className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
              </div>

              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1.5">
                  <Info className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>About</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={160}
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  className="w-full p-3.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>Category</span>
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  >
                    <option value="">None</option>
                    {PROFILE_CATEGORIES.filter(Boolean).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>Location</span>
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    maxLength={64}
                    placeholder="City, Country"
                    className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                </div>
              </div>

              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Website URL</span>
                </label>
                <input
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  maxLength={220}
                  placeholder="https://yoursite.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
              </div>
            </div>

            {/* Privacy & Discovery Card */}
            <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/60 border border-slate-200 dark:border-[#2A3942] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF]">
                    Private account
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                    Only approved followers can view your posts, reels, and lists
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAccountPrivacy((p) => (p === 'private' ? 'public' : 'private'))
                  }
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                    accountPrivacy === 'private' ? 'bg-[#25D366]' : 'bg-slate-300 dark:bg-[#2A3942]'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                      accountPrivacy === 'private' ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF]">
                    Show in Discover
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                    Appear in People search and friend suggestions
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDiscoverable((d) => !d)}
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                    discoverable ? 'bg-[#25D366]' : 'bg-slate-300 dark:bg-[#2A3942]'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                      discoverable ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/60 border border-slate-200 dark:border-[#2A3942] p-4 space-y-4">
              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Verified phone number</span>
                </label>
                <input
                  type="text"
                  readOnly
                  value={profile.phone}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-[#111B21]/60 border border-slate-200 dark:border-[#2A3942] text-sm font-mono tabular-nums text-slate-600 dark:text-[#8696A0] cursor-not-allowed"
                />
              </div>

              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Recovery email</span>
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Optional recovery email"
                  className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                <div className="p-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942]">
                  <p className="flex items-center gap-1.5 text-slate-500 dark:text-[#8696A0]">
                    <Calendar className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>Account created</span>
                  </p>
                  <p className="font-medium text-slate-900 dark:text-[#E9EDEF] mt-1 tabular-nums">
                    {profile.createdAt || 'Today'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942]">
                  <p className="flex items-center gap-1.5 text-slate-500 dark:text-[#8696A0]">
                    <Fingerprint className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>User ID</span>
                  </p>
                  <p className="font-mono text-slate-900 dark:text-[#E9EDEF] truncate mt-1">
                    {profile.uid || profile.id}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 flex items-start gap-2 text-xs text-rose-400"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Save Action */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {savedNotice ? (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#25D366]">
                <Check className="w-4 h-4" />
                Profile saved to Firestore
              </span>
            ) : (
              <button
                type="button"
                onClick={() => nav.goBack()}
                className="px-4 py-2.5 rounded-full bg-slate-100 dark:bg-[#202C33] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF]"
              >
                Back to Profile
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-3 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-[#0B141A] text-sm font-semibold transition-colors shadow-sm"
            >
              {saving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      )}

      {/* Create Highlight Modal */}
      {createHlOpen && (
        <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateHighlight}
            className="w-full max-w-sm bg-[#111B21] rounded-2xl border border-[#222E35] p-5 space-y-4 text-[#E9EDEF]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">New Story Highlight</h3>
              <button
                type="button"
                onClick={() => setCreateHlOpen(false)}
                className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs text-[#8696A0] mb-1">Highlight Title</label>
              <input
                type="text"
                required
                maxLength={32}
                value={hlTitleDraft}
                onChange={(e) => setHlTitleDraft(e.target.value)}
                placeholder="e.g. Travel, Favorites, Builds"
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm focus:outline-none focus:border-[#25D366]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#8696A0] mb-1">
                Cover & First Slide (Photo or Video)
              </label>
              <input
                type="file"
                accept="image/*,video/*"
                onChange={(e) => setHlFileDraft(e.target.files?.[0] || null)}
                className="w-full text-xs text-[#8696A0] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[#202C33] file:text-[#25D366] file:font-semibold"
              />
            </div>
            <button
              type="submit"
              disabled={hlCreating || !hlTitleDraft.trim()}
              className="w-full py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2"
            >
              {hlCreating && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{hlCreating ? 'Creating...' : 'Create Highlight'}</span>
            </button>
          </form>
        </div>
      )}

      {/* Highlight Viewer Modal */}
      {activeHighlight && (
        <div className="fixed inset-0 z-[85] bg-black flex flex-col justify-between text-white">
          <input
            ref={hlSlideInputRef}
            type="file"
            accept="image/*,video/*"
            onChange={handleAddHighlightSlide}
            className="hidden"
          />
          <input
            ref={hlCoverEditInputRef}
            type="file"
            accept="image/*"
            onChange={handleChangeHighlightCover}
            className="hidden"
          />
          {/* Top Bar */}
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
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveHighlight(null)}
                  className="p-2 rounded-full hover:bg-white/15"
                >
                  <X className="w-5 h-5" />
                </button>
                <span className="text-sm font-bold truncate">{activeHighlight.title}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={hlSlideBusy}
                  onClick={() => hlSlideInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {hlSlideBusy ? 'Uploading...' : 'Add Slide'}
                </button>
                <button
                  type="button"
                  onClick={() => setHlEditOpen((v) => !v)}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20"
                  title="Edit Highlight"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleDeleteCurrentSlide}
                  className="p-2 rounded-full bg-white/10 hover:bg-rose-500/40 text-rose-300"
                  title="Delete Slide"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
            {hlEditOpen && (
              <div className="p-3 rounded-xl bg-[#111B21] border border-[#2A3942] flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={hlEditTitle}
                  maxLength={32}
                  onChange={(e) => setHlEditTitle(e.target.value)}
                  className="flex-1 min-w-[140px] h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
                />
                <button
                  type="button"
                  onClick={handleSaveHighlightTitle}
                  className="px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => hlCoverEditInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-[#202C33] text-xs font-medium"
                >
                  Change Cover
                </button>
                <button
                  type="button"
                  onClick={handleDeleteHighlight}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 text-xs font-medium"
                >
                  Delete All
                </button>
              </div>
            )}
          </div>

          {/* Highlight Media Stage */}
          <div className="relative flex-1 flex items-center justify-center overflow-hidden">
            {activeHighlight.slides.length === 0 ? (
              <div className="text-center space-y-3 p-6">
                <Sparkles className="w-10 h-10 text-[#25D366] mx-auto" />
                <p className="text-sm text-white/80">No slides in this highlight yet.</p>
                <button
                  type="button"
                  onClick={() => hlSlideInputRef.current?.click()}
                  className="px-4 py-2 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-bold"
                >
                  Upload Photo or Video
                </button>
              </div>
            ) : (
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
              })()
            )}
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

      {/* Profile Composer Modal (Single/Carousel Photos, Video Posts, Vertical Reels, Drafts) */}
      {viewMode === 'profile' && (
        <FloatingBackToTop
          scrollContainerRef={profileScrollRef}
          watchKey={activeTab}
          bottomOffsetClass="bottom-[max(5.5rem,calc(4.5rem+env(safe-area-inset-bottom,0px)))] right-4"
        />
      )}

      {composerOpenMode && (
        <ProfileComposerModal
          initialMode={composerOpenMode}
          author={{
            uid,
            name: profile.name,
            username: profile.username,
            avatar: profile.avatar,
            avatarColor: profile.avatarColor,
            verified: profile.verified || isVerified,
          }}
          onClose={() => setComposerOpenMode(null)}
          onPostPublished={(created) => {
            if (created.mediaType === 'video' && created.visibilityMode === 'private') {
              void loadSocialData();
              setActiveTab('private');
            } else {
              setPosts((prev) => [created, ...prev]);
              setActiveTab('posts');
            }
          }}
          onReelPublished={(created) => {
            if (created.visibilityMode === 'private') {
              setPrivateVideos((prev) => [created, ...prev]);
              setActiveTab('private');
            } else {
              setReels((prev) => [created, ...prev]);
              setActiveTab('reels');
            }
          }}
        />
      )}

      {/* Post Lightbox Modal with Carousel, Save, Edit & Delete */}
      {selectedPost && (
        <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-xs flex items-center justify-center sm:p-4">
          <div className="w-full h-full sm:h-auto sm:max-h-[90dvh] sm:max-w-lg bg-[#111B21] sm:rounded-2xl border border-[#222E35] flex flex-col overflow-hidden text-[#E9EDEF]">
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar
                  name={selectedPost.authorName}
                  src={selectedPost.authorAvatarUrl}
                  color={selectedPost.authorAvatarColor}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{selectedPost.authorName}</p>
                  <p className="text-[11px] text-[#8696A0] flex items-center gap-1 flex-wrap">
                    <span>{selectedPost.authorUsername} · {selectedPost.createdAtText}</span>
                    {selectedPost.visibilityMode === 'private' && (
                      <span className="inline-flex items-center gap-0.5 text-amber-300">
                        <Lock className="w-2.5 h-2.5" /> Private
                      </span>
                    )}
                    {selectedPost.visibilityMode === 'followers' && (
                      <span className="inline-flex items-center gap-0.5 text-[#25D366]">
                        <Users className="w-2.5 h-2.5" /> Followers
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {selectedPost.authorUid === uid && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditPostCaption(selectedPost.caption);
                        setEditPostLocation(selectedPost.location || '');
                        setEditPostVisibility(selectedPost.visibilityMode || 'public');
                        setEditingPost((v) => !v);
                      }}
                      className="p-2 rounded-full text-[#8696A0] hover:text-white hover:bg-[#202C33]"
                      title="Edit post"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteOwnPost(selectedPost)}
                      className="p-2 rounded-full text-rose-400 hover:bg-[#202C33]"
                      title="Delete post"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPost(null);
                    setEditingPost(false);
                  }}
                  className="p-2 rounded-full text-[#8696A0] hover:bg-[#202C33]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {/* Carousel or Single Media */}
              {selectedPost.mediaItems && selectedPost.mediaItems.length > 1 ? (
                <div className="relative bg-black">
                  <img
                    src={
                      selectedPost.mediaItems[
                        Math.min(carouselSlideIdx, selectedPost.mediaItems.length - 1)
                      ].url
                    }
                    alt={`Slide ${carouselSlideIdx + 1}`}
                    className="w-full max-h-96 object-contain bg-black"
                  />
                  {carouselSlideIdx > 0 && (
                    <button
                      type="button"
                      onClick={() => setCarouselSlideIdx((i) => Math.max(0, i - 1))}
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                      aria-label="Previous photo"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  )}
                  {carouselSlideIdx < selectedPost.mediaItems.length - 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setCarouselSlideIdx((i) =>
                          Math.min(selectedPost.mediaItems!.length - 1, i + 1)
                        )
                      }
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                      aria-label="Next photo"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                  <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/60">
                    {selectedPost.mediaItems.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setCarouselSlideIdx(idx)}
                        className={`w-1.5 h-1.5 rounded-full transition-all ${
                          idx === carouselSlideIdx ? 'bg-[#25D366] w-3' : 'bg-white/50'
                        }`}
                        aria-label={`Slide ${idx + 1}`}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                selectedPost.mediaUrl &&
                (selectedPost.mediaType === 'video' ? (
                  <video
                    src={selectedPost.mediaUrl}
                    poster={selectedPost.thumbnailUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-96 object-contain bg-black"
                  />
                ) : (
                  <img
                    src={selectedPost.mediaUrl}
                    alt={selectedPost.caption || 'Post media'}
                    className="w-full max-h-96 object-contain bg-black"
                  />
                ))
              )}

              {/* Owner Inline Edit Form */}
              {editingPost ? (
                <form onSubmit={handleSavePostEdit} className="p-4 space-y-2.5 bg-[#0B141A]/60 border-b border-[#222E35]">
                  <textarea
                    rows={3}
                    maxLength={1500}
                    value={editPostCaption}
                    onChange={(e) => setEditPostCaption(e.target.value)}
                    placeholder="Edit caption..."
                    className="w-full p-2.5 rounded-xl bg-[#202C33] text-xs focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={editPostLocation}
                      onChange={(e) => setEditPostLocation(e.target.value)}
                      placeholder="Location"
                      className="flex-1 h-9 px-3 rounded-xl bg-[#202C33] text-xs focus:outline-none"
                    />
                    <select
                      value={editPostVisibility}
                      onChange={(e) =>
                        setEditPostVisibility(e.target.value as ProfileMediaVisibility)
                      }
                      className="h-9 px-2.5 rounded-xl bg-[#202C33] text-xs"
                    >
                      <option value="public">Public</option>
                      <option value="followers">Followers</option>
                      <option value="private">Private</option>
                    </select>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingPost(false)}
                      className="px-3 py-1.5 rounded-lg bg-[#202C33] text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={editPostBusy}
                      className="px-3.5 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50"
                    >
                      {editPostBusy ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {selectedPost.caption && (
                    <p className="px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed">
                      {selectedPost.caption}
                    </p>
                  )}
                  {selectedPost.location && (
                    <p className="px-4 pb-2 text-xs text-[#8696A0] inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#25D366]" />
                      {selectedPost.location}
                    </p>
                  )}
                  {selectedPost.taggedUsernames && selectedPost.taggedUsernames.length > 0 && (
                    <div className="px-4 pb-2 flex flex-wrap gap-1.5">
                      {selectedPost.taggedUsernames.map((tagHandle) => (
                        <span
                          key={tagHandle}
                          className="px-2 py-0.5 rounded-md bg-[#202C33] text-[#25D366] text-[11px] font-medium"
                        >
                          {tagHandle}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              )}

              <div className="px-4 py-2.5 border-y border-[#222E35] flex items-center justify-between text-xs">
                <div className="flex items-center gap-5">
                  <button
                    type="button"
                    onClick={() => void handleTogglePostLike(selectedPost)}
                    className={`flex items-center gap-1.5 ${
                      selectedPost.isLiked ? 'text-[#25D366] font-semibold' : 'text-[#8696A0]'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${selectedPost.isLiked ? 'fill-[#25D366]' : ''}`} />
                    {selectedPost.likesCount}
                  </button>
                  <span className="flex items-center gap-1.5 text-[#8696A0]">
                    <MessageCircle className="w-4 h-4" />
                    {selectedPost.commentsCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleTogglePostRepost(selectedPost)}
                    className={`flex items-center gap-1.5 ${
                      selectedPost.isReposted ? 'text-[#25D366] font-semibold' : 'text-[#8696A0]'
                    }`}
                  >
                    <Repeat2 className="w-4 h-4" />
                    {selectedPost.repostsCount || 0}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleTogglePostSave(selectedPost)}
                  className={`flex items-center gap-1 ${
                    selectedPost.isSaved ? 'text-amber-300 font-semibold' : 'text-[#8696A0]'
                  }`}
                  title={selectedPost.isSaved ? 'Remove from Saved' : 'Save post'}
                >
                  <Bookmark className={`w-4 h-4 ${selectedPost.isSaved ? 'fill-amber-300' : ''}`} />
                  {selectedPost.isSaved ? 'Saved' : 'Save'}
                </button>
              </div>

              <div className="p-4 space-y-3">
                {commentsLoading ? (
                  <p className="text-xs text-[#8696A0] text-center py-4">Loading comments...</p>
                ) : postComments.length === 0 ? (
                  <p className="text-xs text-[#8696A0] text-center py-4">No comments yet.</p>
                ) : (
                  postComments.map((cm) => (
                    <div key={cm.id} className="flex items-start gap-2.5">
                      <Avatar
                        name={cm.authorName}
                        src={cm.authorAvatarUrl}
                        color={cm.authorAvatarColor}
                        size="xs"
                      />
                      <div className="flex-1 bg-[#202C33] rounded-xl px-3 py-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">{cm.authorName}</span>
                          <span className="text-[10px] text-[#8696A0]">{cm.createdAtText}</span>
                        </div>
                        <p className="text-xs text-[#D1D7DB] mt-0.5">{cm.text}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <form
              onSubmit={handleSubmitComment}
              className="p-3 border-t border-[#222E35] flex items-center gap-2"
            >
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Write a comment..."
                className="flex-1 h-10 px-3.5 rounded-full bg-[#202C33] text-xs focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
              <button
                type="submit"
                disabled={commentBusy || !commentDraft.trim()}
                className="w-10 h-10 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Full-Screen TikTok-Style Vertical Reels Player */}
      {reelsPlayerState && (
        <ProfileReelsPlayerModal
          reels={reelsPlayerState.list}
          initialIndex={reelsPlayerState.index}
          currentUser={{
            uid,
            name: profile.name,
            username: profile.username,
            avatar: profile.avatar,
            avatarColor: profile.avatarColor,
            verified: profile.verified || isVerified,
          }}
          onClose={() => setReelsPlayerState(null)}
          onUpdateReel={handleReelUpdated}
          onDeleteReel={handleReelDeleted}
        />
      )}

      {/* Followers / Following Management Modal */}
      {connectionsModal && (
        <div className="fixed inset-0 z-[80] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111B21] rounded-2xl border border-[#222E35] overflow-hidden text-[#E9EDEF]">
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#25D366]" />
                <h3 className="text-sm font-semibold capitalize">{connectionsModal}</h3>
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
                <div className="p-6 text-center text-xs text-[#8696A0]">Loading...</div>
              ) : connectionsList.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#8696A0]">
                  No {connectionsModal} yet.
                </div>
              ) : (
                connectionsList.map((edge) => {
                  const peerUid =
                    connectionsModal === 'followers' ? edge.followerUid : edge.targetUid;
                  const peerName =
                    connectionsModal === 'followers'
                      ? edge.followerName || 'Nexus User'
                      : edge.targetName || 'Nexus User';
                  const peerHandle =
                    connectionsModal === 'followers'
                      ? edge.followerUsername || '@user'
                      : edge.targetUsername || '@user';
                  const peerAvatar =
                    connectionsModal === 'followers'
                      ? edge.followerAvatarUrl
                      : edge.targetAvatarUrl;
                  const peerColor =
                    connectionsModal === 'followers'
                      ? edge.followerAvatarColor
                      : edge.targetAvatarColor;

                  return (
                    <div
                      key={edge.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-[#202C33]/50"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setConnectionsModal(null);
                          onOpenPublicProfile?.(peerUid);
                        }}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <Avatar name={peerName} src={peerAvatar} color={peerColor} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{peerName}</p>
                          <p className="text-xs text-[#8696A0] truncate">{peerHandle}</p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoveConnection(edge)}
                        className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-rose-500/20 text-[11px] font-semibold text-[#8696A0] hover:text-rose-300"
                      >
                        {connectionsModal === 'followers' ? 'Remove' : 'Unfollow'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Share Profile Modal */}
      {shareOpen && (
        <div className="fixed inset-0 z-[80] bg-black/75 flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-[#111B21] sm:rounded-2xl rounded-t-2xl border border-[#222E35] overflow-hidden text-[#E9EDEF]">
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between">
              <h3 className="text-sm font-semibold">Share Profile</h3>
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                className="p-1.5 rounded-full text-[#8696A0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <button
                type="button"
                onClick={() => void handleNativeShareProfile()}
                className="w-full py-2.5 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2"
              >
                {shareCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{shareCopied ? 'Profile link copied' : 'Copy or Share Profile Link'}</span>
              </button>

              {onShareToChat && conversations.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-[#8696A0] mb-2">Send to chat</p>
                  <div className="max-h-56 overflow-y-auto divide-y divide-[#222E35] rounded-xl border border-[#222E35]">
                    {conversations.slice(0, 15).map((conv) => (
                      <div
                        key={conv.id}
                        className="px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            name={conv.name}
                            src={conv.avatar}
                            color={conv.avatarColor}
                            isGroup={conv.isGroup}
                            size="xs"
                          />
                          <span className="text-xs font-medium truncate">{conv.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await onShareToChat(
                              conv.id,
                              `Check out ${profile.name} (${profile.username}) on Nexus Chat Pro!`
                            );
                            setShareSentId(conv.id);
                            window.setTimeout(() => setShareSentId(null), 1600);
                          }}
                          className="px-3 py-1 rounded-lg bg-[#25D366]/15 text-[#25D366] text-[11px] font-semibold"
                        >
                          {shareSentId === conv.id ? 'Sent' : 'Send'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* QR Code Modal (Preserved fallback) */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-xs max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#202C33] rounded-3xl p-6 text-center border border-slate-200 dark:border-[#2A3942]">
            <div className="flex justify-end -mt-2 -mr-2">
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                aria-label="Close QR modal"
                className="p-2 rounded-full text-slate-500 dark:text-[#8696A0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <Avatar
              name={name || profile.name}
              src={avatarUrl}
              color={avatarColor}
              size="lg"
              className="mx-auto mb-3"
            />
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF] inline-flex items-center justify-center gap-1.5">
              <span>{name || profile.name}</span>
              {Boolean(profile.verified || isVerified) && <VerifiedBadge size="sm" />}
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">{username}</p>

            <div className="my-5 p-4 bg-white rounded-2xl inline-block border border-slate-200">
              <svg width="144" height="144" viewBox="0 0 24 24" fill="#0B141A" aria-label="Profile QR code">
                <rect x="2" y="2" width="6" height="6" rx="1" />
                <rect x="3.5" y="3.5" width="3" height="3" fill="#ffffff" />
                <rect x="4.5" y="4.5" width="1" height="1" />
                <rect x="16" y="2" width="6" height="6" rx="1" />
                <rect x="17.5" y="3.5" width="3" height="3" fill="#ffffff" />
                <rect x="18.5" y="4.5" width="1" height="1" />
                <rect x="2" y="16" width="6" height="6" rx="1" />
                <rect x="3.5" y="17.5" width="3" height="3" fill="#ffffff" />
                <rect x="4.5" y="18.5" width="1" height="1" />
                <rect x="10" y="3" width="2" height="2" />
                <rect x="13" y="4" width="2" height="3" />
                <rect x="9" y="7" width="4" height="2" />
                <rect x="10" y="10" width="4" height="4" rx="1" fill="#00A884" />
                <rect x="3" y="10" width="3" height="2" />
                <rect x="7" y="11" width="2" height="3" />
                <rect x="15" y="10" width="2" height="4" />
                <rect x="19" y="10" width="3" height="2" />
                <rect x="17" y="13" width="4" height="2" />
                <rect x="10" y="16" width="3" height="2" />
                <rect x="14" y="16" width="3" height="3" />
                <rect x="18" y="17" width="4" height="2" />
                <rect x="11" y="19" width="2" height="3" />
                <rect x="16" y="20" width="5" height="2" />
              </svg>
            </div>
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">
              Friends can scan this code to find you on NEXUS CHAT PRO
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
