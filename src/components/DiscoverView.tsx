import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Bell,
  Bookmark,
  Check,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  Eye,
  Film,
  Flame,
  Flag,
  Globe,
  Grid,
  Hash,
  Heart,
  Image as ImageIcon,
  LayoutList,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  MessageSquareOff,
  MoreHorizontal,
  Music,
  Play,
  Plus,
  QrCode,
  Repeat2,
  Reply,
  Search,
  Send,
  Settings2,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { usePreservedScroll } from '../hooks/useScrollRestoration';
import { FloatingBackToTop } from './ScrollNavPrimitives';
import { useBackOverlay, useNavigation } from '../contexts/NavigationContext';
import { ResumableUploadProgressBar } from './ResumableUploadProgress';
import {
  clampVideoPostMaxSizeMb,
  formatBytesCompact,
  MEDIA_UPLOAD_LIMITS_MB,
  validateMediaUpload,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from '../services/resumableMediaUpload';
import {
  Community,
  ContactRecord,
  Conversation,
  DEFAULT_DISCOVER_MODULE_CONFIG,
  DEFAULT_DISCOVER_NOTIFICATION_PREFS,
  DiscoverComment,
  DiscoverFollowRecord,
  DiscoverModuleConfig,
  DiscoverNotificationPrefs,
  DiscoverNotificationRecord,
  DiscoverPost,
  DiscoverProfile,
  DiscoverUserPrefs,
  DiscoverVideo,
  LocationData,
  PublicUserRecord,
  SpotifyTrackAttachment,
  SuggestedFriendItem,
  UserMusicPrefsRecord,
} from '../types';
import {
  addDiscoverComment,
  approveFollowRequest,
  buildSuggestedFriendsList,
  createDiscoverPost,
  declineFollowRequest,
  deleteOwnDiscoverPost,
  deletePostComment,
  fetchCommunityMemberProfiles,
  fetchDiscoverPeoplePage,
  fetchDiscoverPostById,
  fetchDiscoverPostsPage,
  fetchMyFollowEdges,
  fetchPostComments,
  fetchSavedDiscoverPosts,
  fetchSuggestedFriends,
  followUser,
  incrementPostShareCount,
  parseFriendlyFirestoreError,
  recordUniquePostView,
  resolveUsernameToUid,
  searchDiscoverAll,
  toggleLikeDiscoverPost,
  toggleLikePostComment,
  toggleSaveDiscoverPost,
  unfollowOrCancelFollow,
  updateOwnDiscoverPost,
} from '../services/discoverService';
import {
  fetchDiscoverVideos,
  fetchSavedDiscoverVideos,
} from '../services/discoverVideoService';
import { toggleRepostDiscoverPost } from '../services/profileSocialService';
import {
  clearDiscoverSearchHistory,
  getDiscoverSearchHistory,
  hideDiscoverPost,
  markDiscoverNotInterested,
  muteDiscoverAuthor,
  saveDiscoverSearchQuery,
  subscribeDiscoverUserPrefs,
  subscribeToDiscoverNotifications,
  unmuteDiscoverAuthor,
} from '../services/discoverSocialExtrasService';
import {
  subscribeToUserMusicPrefs,
  updateDiscoverNotificationPrefs,
} from '../services/spotifyMusicService';
import {
  createCommunityInFirestore,
  kickCommunityMemberInFirestore,
  toggleCommunityAdminInFirestore,
  toggleJoinCommunityInFirestore,
  updateCommunityMetadataInFirestore,
} from '../services/chatService';
import { Avatar } from './Avatar';
import { OverflowMenu } from './OverflowMenu';
import { VerifiedBadge } from './VerifiedBadge';
import { DiscoverVideosTab } from './discover/DiscoverVideosTab';
import { DiscoverMusicTab, SpotifyTrackPickerModal } from './discover/DiscoverMusicTab';
import { NexusGoogleMapsExplorer } from './maps/NexusGoogleMapsExplorer';
import { DiscoverNotificationsModal } from './discover/DiscoverNotificationsModal';
import { MentionAutocompleteInput, RichDiscoverText } from './discover/DiscoverRichText';
import { DiscoverOptionsMenu, EditDiscoverContentModal } from './discover/DiscoverOptionsMenu';
import { DiscoverPostDetailModal } from './discover/DiscoverPostDetailModal';
import { FacebookFriendsHub, MutualFriendsStack } from './discover/FacebookFriendsHub';
import {
  FacebookFriendEdge,
  MutualFriendsSummary,
  acceptFacebookFriendRequest,
  buildAcceptedFriendsMap,
  computeMutualFriendsBatch,
  getFriendRelationship,
  removeFacebookFriendEdge,
  sendFacebookFriendRequest,
  subscribeMyFriendEdges,
} from '../services/facebookFriendsService';

type DiscoverSubTab =
  | 'trending'
  | 'maps'
  | 'videos'
  | 'saved'
  | 'music'
  | 'people'
  | 'friends'
  | 'communities'
  | 'requests';

interface DiscoverViewProps {
  currentUser: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  moduleConfig?: DiscoverModuleConfig;
  communities: Community[];
  contacts: ContactRecord[];
  conversations: Conversation[];
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  incomingRequests: DiscoverFollowRecord[];
  discoverRestrictedReason?: string;
  onOpenPublicProfile: (uid: string, initial?: DiscoverProfile | null) => void;
  onMessageUser: (profile: DiscoverProfile) => void;
  onSharePostToChat: (post: DiscoverPost, conversationId: string) => Promise<void>;
  onShareVideoToChat?: (video: DiscoverVideo, conversationId: string) => Promise<void>;
  onShareTrackToChat?: (track: SpotifyTrackAttachment, conversationId: string) => Promise<void>;
  onShareLocationToChat?: (location: LocationData, conversationId: string) => Promise<void>;
  onReportPost: (post: DiscoverPost) => void;
  onReportVideo?: (video: DiscoverVideo) => void;
  onReportComment?: (
    comment: DiscoverComment,
    parentType: 'post' | 'reel',
    parentId: string
  ) => void;
  onReportAccount?: (profile: DiscoverProfile) => void;
  onReportCommunity: (community: Community) => void;
  onBlockUser?: (uid: string, name?: string) => Promise<void>;
  initialDeepLink?: { type: 'post' | 'reel'; id: string } | null;
  onConsumeDeepLink?: () => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
  onOpenNewGroup: () => void;
  onOpenStarred: () => void;
  onOpenAdmin: () => void;
  onOpenQrConnect?: () => void;
  onLogout: () => void;
  isAdminUser?: boolean;
  hasDynamicBackground?: boolean;
  peerVerifiedMap?: Record<string, boolean>;
}

const COMMUNITY_CATEGORIES = ['All', 'General', 'Tech', 'Design', 'Gaming', 'Campus', 'Business', 'Lifestyle'];

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  currentUser,
  moduleConfig = DEFAULT_DISCOVER_MODULE_CONFIG,
  communities,
  contacts,
  conversations,
  blockedUids,
  blockedByPeerUids,
  incomingRequests,
  discoverRestrictedReason,
  onOpenPublicProfile,
  onMessageUser,
  onSharePostToChat,
  onShareVideoToChat,
  onShareTrackToChat,
  onShareLocationToChat,
  onReportPost,
  onReportVideo,
  onReportComment,
  onReportAccount,
  onReportCommunity,
  onBlockUser,
  initialDeepLink,
  onConsumeDeepLink,
  onOpenSettings,
  onOpenProfile,
  onOpenNewGroup,
  onOpenStarred,
  onOpenAdmin,
  onOpenQrConnect,
  onLogout,
  isAdminUser = false,
  hasDynamicBackground = false,
  peerVerifiedMap,
}) => {
  const nav = useNavigation();
  const subTab: DiscoverSubTab =
    nav.currentRoute.surface === 'main' && nav.currentRoute.tab === 'discover'
      ? (nav.currentRoute.discoverTab as DiscoverSubTab) || 'trending'
      : 'trending';
  const setSubTab = useCallback(
    (nextTab: DiscoverSubTab) => {
      nav.navigate({ surface: 'main', tab: 'discover', discoverTab: nextTab });
    },
    [nav]
  );
  const discoverScrollRef = useRef<HTMLDivElement>(null);
  usePreservedScroll(discoverScrollRef, `discover:${subTab}`);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHistory, setSearchHistory] = useState<string[]>(() =>
    getDiscoverSearchHistory(currentUser.uid)
  );
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<{
    people: DiscoverProfile[];
    communities: Community[];
    posts: DiscoverPost[];
  } | null>(null);

  // Follow edges for currentUser
  const [myFollows, setMyFollows] = useState<DiscoverFollowRecord[]>([]);
  const [followBusyUids, setFollowBusyUids] = useState<Set<string>>(new Set());

  // Facebook-style Friends graph & real mutual friends
  const [friendEdges, setFriendEdges] = useState<FacebookFriendEdge[]>([]);
  const [friendBusyUids, setFriendBusyUids] = useState<Set<string>>(new Set());
  const [mutualMap, setMutualMap] = useState<Record<string, MutualFriendsSummary>>({});
  const [mutualLoading, setMutualLoading] = useState(false);

  // People & Suggested Friends
  const [people, setPeople] = useState<DiscoverProfile[]>([]);
  const [peopleFilter, setPeopleFilter] = useState<'all' | 'verified' | 'public'>('all');
  const [peopleCursor, setPeopleCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [peopleHasMore, setPeopleHasMore] = useState(false);
  const [peopleLoading, setPeopleLoading] = useState(true);
  const [loadingMorePeople, setLoadingMorePeople] = useState(false);
  const [suggestedFriends, setSuggestedFriends] = useState<SuggestedFriendItem[]>([]);

  // Posts, Explore Grid & Pagination
  const [sortMode, setSortMode] = useState<'recommended' | 'trending' | 'latest'>('recommended');
  const [exploreLayout, setExploreLayout] = useState<'grid' | 'feed'>('feed');
  const [activeHashtag, setActiveHashtag] = useState<string>('');
  const [posts, setPosts] = useState<DiscoverPost[]>([]);
  const [exploreReels, setExploreReels] = useState<DiscoverVideo[]>([]);
  const [postsCursor, setPostsCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [postsHasMore, setPostsHasMore] = useState(false);
  const [postsLoading, setPostsLoading] = useState(true);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [focusVideoId, setFocusVideoId] = useState<string | null>(null);
  const [heartBurstPostId, setHeartBurstPostId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState('');

  // Saved Tab State
  const [savedPosts, setSavedPosts] = useState<DiscoverPost[]>([]);
  const [savedVideos, setSavedVideos] = useState<DiscoverVideo[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);

  // User Discover Preferences (hidden, muted, not-interested tags)
  const [userPrefs, setUserPrefs] = useState<DiscoverUserPrefs>({
    uid: currentUser.uid,
    hiddenPostIds: [],
    hiddenVideoIds: [],
    mutedUids: [],
    notInterestedPostIds: [],
    notInterestedTags: [],
    notInterestedAuthorUids: [],
    updatedAtMs: 0,
  });

  // Post Detail, Three-Dot Menu, Edit Post
  const [detailPost, setDetailPost] = useState<DiscoverPost | null>(null);
  const [optionsPost, setOptionsPost] = useState<DiscoverPost | null>(null);
  const [editingPost, setEditingPost] = useState<DiscoverPost | null>(null);

  // Error banner
  const [bannerError, setBannerError] = useState('');

  // Composer Modal
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerCaption, setComposerCaption] = useState('');
  const [composerFile, setComposerFile] = useState<File | null>(null);
  const [composerPreviewUrl, setComposerPreviewUrl] = useState<string>('');
  const [composerVisibility, setComposerVisibility] = useState<'public' | 'followers'>('public');
  const [composerCommunityId, setComposerCommunityId] = useState('');
  const [composerTrack, setComposerTrack] = useState<SpotifyTrackAttachment | null>(null);
  const [composerSubmitting, setComposerSubmitting] = useState(false);
  const [composerUploadProgress, setComposerUploadProgress] =
    useState<ResumableUploadProgress | null>(null);
  const [composerUploadController, setComposerUploadController] =
    useState<ResumableUploadController | null>(null);
  const postFileInputRef = useRef<HTMLInputElement>(null);

  // Spotify Track Picker Modal
  const [spotifyPickerOpen, setSpotifyPickerOpen] = useState(false);
  const spotifyPickerCbRef = useRef<((track: SpotifyTrackAttachment) => void) | null>(null);

  // Discover Activity Notifications Modal
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [discoverNotifications, setDiscoverNotifications] = useState<DiscoverNotificationRecord[]>([]);
  const [musicPrefs, setMusicPrefs] = useState<UserMusicPrefsRecord>({
    uid: currentUser.uid,
    favoriteTracks: [],
    recentTracks: [],
    discoverNotificationPrefs: { ...DEFAULT_DISCOVER_NOTIFICATION_PREFS },
    updatedAtMs: 0,
  });

  // Comments Modal
  const [commentsPost, setCommentsPost] = useState<DiscoverPost | null>(null);
  const [commentsList, setCommentsList] = useState<DiscoverComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [replyTarget, setReplyTarget] = useState<{
    commentId: string;
    authorUid: string;
    authorName: string;
  } | null>(null);
  const [commentSaving, setCommentSaving] = useState(false);

  // Share-to-Chat Modal
  const [sharePost, setSharePost] = useState<DiscoverPost | null>(null);
  const [sharingToChatId, setSharingToChatId] = useState('');

  // Communities Tab States
  const [communityCategory, setCommunityCategory] = useState('All');
  const [createComOpen, setCreateComOpen] = useState(false);
  const [comName, setComName] = useState('');
  const [comDesc, setComDesc] = useState('');
  const [comGroup, setComGroup] = useState('General Hangout');
  const [comCategory, setComCategory] = useState('General');
  const [comIsPublic, setComIsPublic] = useState(true);
  const [creatingCom, setCreatingCom] = useState(false);
  const [joiningComId, setJoiningComId] = useState('');

  // Community Members / Admin Modal
  const [inspectCommunity, setInspectCommunity] = useState<Community | null>(null);
  const [communityMembers, setCommunityMembers] = useState<PublicUserRecord[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [editingComMode, setEditingComMode] = useState(false);
  const [editComName, setEditComName] = useState('');
  const [editComDesc, setEditComDesc] = useState('');
  const [editComCategory, setEditComCategory] = useState('General');
  const [editComPublic, setEditComPublic] = useState(true);
  const [savingComMeta, setSavingComMeta] = useState(false);

  const openSpotifyPicker = useCallback((cb: (track: SpotifyTrackAttachment) => void) => {
    spotifyPickerCbRef.current = cb;
    setSpotifyPickerOpen(true);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 2400);
  }, []);

  useEffect(() => {
    setSearchHistory(getDiscoverSearchHistory(currentUser.uid));
    const unsubNotifs = subscribeToDiscoverNotifications(currentUser.uid, setDiscoverNotifications);
    const unsubPrefs = subscribeToUserMusicPrefs(currentUser.uid, setMusicPrefs);
    const unsubUserPrefs = subscribeDiscoverUserPrefs(currentUser.uid, setUserPrefs);
    return () => {
      unsubNotifs();
      unsubPrefs();
      unsubUserPrefs();
    };
  }, [currentUser.uid]);

  useEffect(() => {
    if (!initialDeepLink) return;
    if (initialDeepLink.type === 'post') {
      void fetchDiscoverPostById(initialDeepLink.id, currentUser.uid).then((found) => {
        if (found) {
          setDetailPost(found);
        } else {
          showToast('Post is unavailable or private.');
        }
        onConsumeDeepLink?.();
      });
    } else if (initialDeepLink.type === 'reel') {
      setFocusVideoId(initialDeepLink.id);
      setSubTab('videos');
      onConsumeDeepLink?.();
    }
  }, [initialDeepLink, currentUser.uid, onConsumeDeepLink, setSubTab, showToast]);

  useBackOverlay(
    searchOpen,
    () => {
      setSearchOpen(false);
      setSearchQuery('');
    },
    'discover-search'
  );
  useBackOverlay(
    composerOpen && !composerSubmitting,
    () => setComposerOpen(false),
    'discover-composer'
  );
  useBackOverlay(
    spotifyPickerOpen,
    () => setSpotifyPickerOpen(false),
    'discover-spotify-picker'
  );
  useBackOverlay(
    notificationsOpen,
    () => setNotificationsOpen(false),
    'discover-notifications'
  );
  useBackOverlay(Boolean(detailPost), () => setDetailPost(null), 'discover-post-detail');
  useBackOverlay(Boolean(optionsPost), () => setOptionsPost(null), 'discover-post-options');
  useBackOverlay(Boolean(editingPost), () => setEditingPost(null), 'discover-post-edit');
  useBackOverlay(
    Boolean(commentsPost),
    () => setCommentsPost(null),
    'discover-comments'
  );
  useBackOverlay(Boolean(sharePost), () => setSharePost(null), 'discover-share');
  useBackOverlay(
    createComOpen && !creatingCom,
    () => setCreateComOpen(false),
    'discover-create-community'
  );
  useBackOverlay(
    Boolean(inspectCommunity),
    () => {
      setInspectCommunity(null);
      setEditingComMode(false);
    },
    'discover-inspect-community'
  );

  useEffect(() => {
    if (subTab === 'videos' && !moduleConfig.videoUploadEnabled) {
      nav.navigate(
        { surface: 'main', tab: 'discover', discoverTab: 'trending' },
        { replace: true }
      );
    } else if (subTab === 'music' && !moduleConfig.musicEnabled) {
      nav.navigate(
        { surface: 'main', tab: 'discover', discoverTab: 'trending' },
        { replace: true }
      );
    }
  }, [subTab, moduleConfig.videoUploadEnabled, moduleConfig.musicEnabled, nav]);

  const peopleMap = useMemo(() => {
    const map = new Map<string, DiscoverProfile>();
    people.forEach((p) => map.set(p.uid, p));
    return map;
  }, [people]);

  // Live Facebook-style friend edges subscription
  useEffect(() => {
    if (!currentUser.uid) return;
    return subscribeMyFriendEdges(currentUser.uid, (edges) => {
      setFriendEdges(edges);
    });
  }, [currentUser.uid]);

  const incomingFriendRequests = useMemo(
    () =>
      friendEdges.filter(
        (e) => e.status === 'pending' && e.targetUid === currentUser.uid
      ),
    [friendEdges, currentUser.uid]
  );

  const myAcceptedFriendsMap = useMemo(
    () => buildAcceptedFriendsMap(currentUser.uid, friendEdges),
    [currentUser.uid, friendEdges]
  );

  const mutualCandidateUids = useMemo(() => {
    const set = new Set<string>();
    people.forEach((p) => {
      if (p.uid && p.uid !== currentUser.uid) set.add(p.uid);
    });
    friendEdges.forEach((e) => {
      if (e.followerUid && e.followerUid !== currentUser.uid) set.add(e.followerUid);
      if (e.targetUid && e.targetUid !== currentUser.uid) set.add(e.targetUid);
    });
    return Array.from(set);
  }, [people, friendEdges, currentUser.uid]);

  useEffect(() => {
    if (!currentUser.uid || myAcceptedFriendsMap.size === 0 || mutualCandidateUids.length === 0) {
      setMutualMap({});
      return;
    }
    let cancelled = false;
    setMutualLoading(true);
    void computeMutualFriendsBatch(currentUser.uid, myAcceptedFriendsMap, mutualCandidateUids)
      .then((res) => {
        if (!cancelled) setMutualMap(res);
      })
      .finally(() => {
        if (!cancelled) setMutualLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser.uid, myAcceptedFriendsMap, mutualCandidateUids]);

  const unreadNotifCount = useMemo(
    () =>
      discoverNotifications.filter((n) => !n.read).length +
      incomingRequests.length +
      incomingFriendRequests.length,
    [discoverNotifications, incomingRequests.length, incomingFriendRequests.length]
  );

  const followEdgeByTarget = useMemo(() => {
    const map = new Map<string, DiscoverFollowRecord>();
    myFollows.forEach((edge) => {
      if (edge.followerUid === currentUser.uid) {
        map.set(edge.targetUid, edge);
      }
    });
    return map;
  }, [myFollows, currentUser.uid]);

  const myAcceptedFollowingUids = useMemo(() => {
    const set = new Set<string>();
    myFollows.forEach((edge) => {
      if (edge.followerUid === currentUser.uid && edge.status === 'accepted') {
        set.add(edge.targetUid);
      }
    });
    return set;
  }, [myFollows, currentUser.uid]);

  const privateAuthorUids = useMemo(() => {
    const set = new Set<string>();
    people.forEach((p) => {
      if (p.accountPrivacy === 'private') set.add(p.uid);
    });
    return set;
  }, [people]);

  const suspendedAuthorUids = useMemo(() => {
    const set = new Set<string>();
    people.forEach((p) => {
      if (p.suspended) set.add(p.uid);
    });
    return set;
  }, [people]);

  const loadInitialDiscoverData = useCallback(async () => {
    if (discoverRestrictedReason) return;
    setPeopleLoading(true);
    setPostsLoading(true);
    setBannerError('');
    try {
      const [edges, peoplePage, postsPage, reelsRes] = await Promise.all([
        fetchMyFollowEdges(currentUser.uid).catch(() => [] as DiscoverFollowRecord[]),
        fetchDiscoverPeoplePage({
          currentUid: currentUser.uid,
          blockedUids,
          blockedByPeerUids,
          pageSize: 18,
        }),
        fetchDiscoverPostsPage({
          currentUid: currentUser.uid,
          blockedUids,
          blockedByPeerUids,
          myAcceptedFollowingUids: new Set(),
          userPrefs,
          hashtagFilter: activeHashtag || undefined,
          sortMode,
          pageSize: 15,
        }),
        moduleConfig.videoUploadEnabled !== false
          ? fetchDiscoverVideos({
              currentUid: currentUser.uid,
              blockedUids,
              blockedByPeerUids,
              myAcceptedFollowingUids: new Set(),
              userPrefs,
              hashtagFilter: activeHashtag || undefined,
              sortMode: 'recommended',
              limitCount: 18,
            }).catch(() => [] as DiscoverVideo[])
          : Promise.resolve([] as DiscoverVideo[]),
      ]);

      setMyFollows(edges);
      setPeople(peoplePage.profiles);
      setPeopleCursor(peoplePage.nextCursor);
      setPeopleHasMore(peoplePage.hasMore);

      const acceptedSet = new Set(
        edges
          .filter((e) => e.followerUid === currentUser.uid && e.status === 'accepted')
          .map((e) => e.targetUid)
      );
      const privSet = new Set(
        peoplePage.profiles.filter((p) => p.accountPrivacy === 'private').map((p) => p.uid)
      );
      setPosts(
        postsPage.posts.filter(
          (p) => !privSet.has(p.authorUid) || p.authorUid === currentUser.uid || acceptedSet.has(p.authorUid)
        )
      );
      setExploreReels(
        reelsRes.filter(
          (v) => !privSet.has(v.authorUid) || v.authorUid === currentUser.uid || acceptedSet.has(v.authorUid)
        )
      );
      setPostsCursor(postsPage.nextCursor);
      setPostsHasMore(postsPage.hasMore);

      const suggestions = await fetchSuggestedFriends({
        currentUid: currentUser.uid,
        blockedUids,
        blockedByPeerUids,
        savedContacts: contacts,
        myFollows: edges,
        candidatePool: peoplePage.profiles,
      });
      setSuggestedFriends(suggestions);
    } catch (err) {
      setBannerError(parseFriendlyFirestoreError(err, 'Unable to load Nexus Discover feed.'));
    } finally {
      setPeopleLoading(false);
      setPostsLoading(false);
    }
  }, [
    discoverRestrictedReason,
    currentUser.uid,
    blockedUids,
    blockedByPeerUids,
    userPrefs,
    activeHashtag,
    sortMode,
    moduleConfig.videoUploadEnabled,
    contacts,
  ]);

  useEffect(() => {
    void loadInitialDiscoverData();
  }, [loadInitialDiscoverData]);

  useEffect(() => {
    if (subTab !== 'saved') return;
    let cancelled = false;
    setSavedLoading(true);
    void Promise.all([
      fetchSavedDiscoverPosts(currentUser.uid).catch(() => [] as DiscoverPost[]),
      fetchSavedDiscoverVideos(currentUser.uid).catch(() => [] as DiscoverVideo[]),
    ])
      .then(([sPosts, sVideos]) => {
        if (!cancelled) {
          setSavedPosts(sPosts);
          setSavedVideos(sVideos);
        }
      })
      .finally(() => {
        if (!cancelled) setSavedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subTab, currentUser.uid]);

  // Re-compute suggestions cleanly whenever follow edges change locally
  useEffect(() => {
    if (people.length === 0) return;
    setSuggestedFriends(
      buildSuggestedFriendsList({
        currentUid: currentUser.uid,
        candidates: people,
        myFollows,
        secondDegreeEdges: [],
        savedContacts: contacts,
        blockedUids,
        blockedByPeerUids,
      })
    );
  }, [people, myFollows, contacts, blockedUids, blockedByPeerUids, currentUser.uid]);

  // Debounced Search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults(null);
      setSearchLoading(false);
      return;
    }
    setSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        if (trimmed.length >= 2) {
          setSearchHistory(saveDiscoverSearchQuery(currentUser.uid, trimmed));
        }
        const res = await searchDiscoverAll({
          queryText: trimmed,
          currentUid: currentUser.uid,
          blockedUids,
          blockedByPeerUids,
          myAcceptedFollowingUids,
          communities,
        });
        setSearchResults(res);
      } catch {
        setSearchResults({ people: [], communities: [], posts: [] });
      } finally {
        setSearchLoading(false);
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [
    searchQuery,
    currentUser.uid,
    blockedUids,
    blockedByPeerUids,
    myAcceptedFollowingUids,
    communities,
  ]);

  // Clean up object URL on unmount or file replace
  useEffect(() => {
    return () => {
      if (composerPreviewUrl) URL.revokeObjectURL(composerPreviewUrl);
    };
  }, [composerPreviewUrl]);

  const handleLoadMorePosts = async () => {
    if (!postsHasMore || !postsCursor || loadingMorePosts) return;
    setLoadingMorePosts(true);
    try {
      const page = await fetchDiscoverPostsPage({
        currentUid: currentUser.uid,
        blockedUids,
        blockedByPeerUids,
        myAcceptedFollowingUids,
        privateAuthorUids,
        suspendedAuthorUids,
        userPrefs,
        hashtagFilter: activeHashtag || undefined,
        sortMode,
        cursor: postsCursor,
        pageSize: 12,
      });
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...page.posts.filter((p) => !seen.has(p.id))];
      });
      setPostsCursor(page.nextCursor);
      setPostsHasMore(page.hasMore);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to load more posts.');
    } finally {
      setLoadingMorePosts(false);
    }
  };

  const handleLoadMorePeople = async () => {
    if (!peopleHasMore || !peopleCursor || loadingMorePeople) return;
    setLoadingMorePeople(true);
    try {
      const page = await fetchDiscoverPeoplePage({
        currentUid: currentUser.uid,
        blockedUids,
        blockedByPeerUids,
        cursor: peopleCursor,
        pageSize: 18,
      });
      setPeople((prev) => {
        const seen = new Set(prev.map((p) => p.uid));
        return [...prev, ...page.profiles.filter((p) => !seen.has(p.uid))];
      });
      setPeopleCursor(page.nextCursor);
      setPeopleHasMore(page.hasMore);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to load more people.');
    } finally {
      setLoadingMorePeople(false);
    }
  };

  const handleToggleFollow = async (target: DiscoverProfile) => {
    if (target.uid === currentUser.uid) return;
    if (followBusyUids.has(target.uid)) return;
    setFollowBusyUids((prev) => new Set(prev).add(target.uid));
    setBannerError('');
    try {
      const existing = followEdgeByTarget.get(target.uid);
      if (existing) {
        const prevStatus = await unfollowOrCancelFollow(currentUser.uid, target.uid);
        setMyFollows((prev) => prev.filter((e) => e.id !== existing.id));
        if (prevStatus === 'accepted') {
          setPeople((prev) =>
            prev.map((p) =>
              p.uid === target.uid ? { ...p, followersCount: Math.max(0, p.followersCount - 1) } : p
            )
          );
        }
      } else {
        const created = await followUser({ currentUser, targetProfile: target });
        setMyFollows((prev) => [...prev.filter((e) => e.id !== created.id), created]);
        if (created.status === 'accepted') {
          setPeople((prev) =>
            prev.map((p) =>
              p.uid === target.uid ? { ...p, followersCount: p.followersCount + 1 } : p
            )
          );
        }
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to update follow.');
    } finally {
      setFollowBusyUids((prev) => {
        const next = new Set(prev);
        next.delete(target.uid);
        return next;
      });
    }
  };

  const handleSendFriendRequest = async (target: DiscoverProfile) => {
    if (!target.uid || target.uid === currentUser.uid || friendBusyUids.has(target.uid)) return;
    setFriendBusyUids((prev) => new Set(prev).add(target.uid));
    setBannerError('');
    try {
      const edge = await sendFacebookFriendRequest({
        fromUser: currentUser,
        toProfile: target,
      });
      setToastMsg(
        edge.status === 'accepted'
          ? `You and ${target.fullName} are now friends!`
          : `Friend request sent to ${target.fullName}`
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to send friend request.');
    } finally {
      setFriendBusyUids((prev) => {
        const next = new Set(prev);
        next.delete(target.uid);
        return next;
      });
    }
  };

  const handleAcceptFriendRequest = async (edge: FacebookFriendEdge) => {
    const peerUid = edge.followerUid === currentUser.uid ? edge.targetUid : edge.followerUid;
    if (friendBusyUids.has(peerUid)) return;
    setFriendBusyUids((prev) => new Set(prev).add(peerUid));
    setBannerError('');
    try {
      await acceptFacebookFriendRequest(edge, currentUser);
      setToastMsg(`You are now friends with ${edge.followerName || 'this user'}!`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to accept friend request.');
    } finally {
      setFriendBusyUids((prev) => {
        const next = new Set(prev);
        next.delete(peerUid);
        return next;
      });
    }
  };

  const handleRemoveFriendEdge = async (
    edge: FacebookFriendEdge,
    kind: 'decline' | 'cancel' | 'unfriend'
  ) => {
    const peerUid = edge.followerUid === currentUser.uid ? edge.targetUid : edge.followerUid;
    if (friendBusyUids.has(peerUid)) return;
    setFriendBusyUids((prev) => new Set(prev).add(peerUid));
    setBannerError('');
    try {
      await removeFacebookFriendEdge(edge.id, edge.followerUid, edge.targetUid);
      setToastMsg(
        kind === 'unfriend'
          ? 'Removed from friends'
          : kind === 'cancel'
            ? 'Friend request cancelled'
            : 'Friend request deleted'
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to update friendship.');
    } finally {
      setFriendBusyUids((prev) => {
        const next = new Set(prev);
        next.delete(peerUid);
        return next;
      });
    }
  };

  const handleLikePost = async (post: DiscoverPost) => {
    const nextLiked = !post.isLiked;
    const nextCount = Math.max(0, post.likesCount + (nextLiked ? 1 : -1));
    const applyPatch = (item: DiscoverPost) =>
      item.id === post.id ? { ...item, isLiked: nextLiked, likesCount: nextCount } : item;
    setPosts((prev) => prev.map(applyPatch));
    setDetailPost((prev) => (prev ? applyPatch(prev) : null));
    setSavedPosts((prev) => prev.map(applyPatch));
    try {
      const res = await toggleLikeDiscoverPost(post.id, currentUser.uid);
      const syncServer = (item: DiscoverPost) =>
        item.id === post.id ? { ...item, isLiked: res.isLiked, likesCount: res.likesCount } : item;
      setPosts((prev) => prev.map(syncServer));
      setDetailPost((prev) => (prev ? syncServer(prev) : null));
      setSavedPosts((prev) => prev.map(syncServer));
    } catch (err) {
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
      setDetailPost((prev) => (prev && prev.id === post.id ? post : prev));
      setBannerError(parseFriendlyFirestoreError(err, 'Unable to update like.'));
    }
  };

  const handleToggleSavePost = async (post: DiscoverPost) => {
    const nextSaved = !post.isSaved;
    const nextCount = Math.max(0, (post.savesCount || 0) + (nextSaved ? 1 : -1));
    const applyPatch = (item: DiscoverPost) =>
      item.id === post.id ? { ...item, isSaved: nextSaved, savesCount: nextCount } : item;
    setPosts((prev) => prev.map(applyPatch));
    setDetailPost((prev) => (prev ? applyPatch(prev) : null));
    if (!nextSaved) {
      setSavedPosts((prev) => prev.filter((p) => p.id !== post.id));
    }
    try {
      const res = await toggleSaveDiscoverPost(post.id, currentUser.uid);
      const syncServer = (item: DiscoverPost) =>
        item.id === post.id ? { ...item, isSaved: res.isSaved, savesCount: res.savesCount } : item;
      setPosts((prev) => prev.map(syncServer));
      setDetailPost((prev) => (prev ? syncServer(prev) : null));
      showToast(res.isSaved ? 'Saved to bookmarks' : 'Removed from bookmarks');
    } catch (err) {
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
      setBannerError(parseFriendlyFirestoreError(err, 'Unable to save post.'));
    }
  };

  const handleCopyPostLink = async (post: DiscoverPost) => {
    const url = `${window.location.origin}${window.location.pathname}?post=${encodeURIComponent(post.id)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      showToast('Post link copied');
    } catch {
      showToast('Unable to copy link');
    }
  };

  const handleHidePost = async (post: DiscoverPost) => {
    setPosts((prev) => prev.filter((p) => p.id !== post.id));
    if (detailPost?.id === post.id) setDetailPost(null);
    await hideDiscoverPost(currentUser.uid, post.id);
    showToast('Post hidden from your feed');
  };

  const handleNotInterestedPost = async (post: DiscoverPost) => {
    setPosts((prev) => prev.filter((p) => p.id !== post.id));
    if (detailPost?.id === post.id) setDetailPost(null);
    await markDiscoverNotInterested({
      uid: currentUser.uid,
      postId: post.id,
      authorUid: post.authorUid,
      tags: post.tags,
    });
    showToast('We will show fewer posts like this');
  };

  const handleToggleMuteAuthor = async (authorUid: string, authorUsername: string) => {
    const muted = userPrefs.mutedUids.includes(authorUid);
    if (muted) {
      await unmuteDiscoverAuthor(currentUser.uid, authorUid);
      showToast(`Unmuted ${authorUsername}`);
    } else {
      await muteDiscoverAuthor(currentUser.uid, authorUid);
      setPosts((prev) => prev.filter((p) => p.authorUid !== authorUid));
      if (detailPost?.authorUid === authorUid) setDetailPost(null);
      showToast(`Muted ${authorUsername}`);
    }
  };

  const handleBlockDiscoverAuthor = async (authorUid: string, authorName: string) => {
    if (!onBlockUser) return;
    await onBlockUser(authorUid, authorName);
    setPosts((prev) => prev.filter((p) => p.authorUid !== authorUid));
    if (detailPost?.authorUid === authorUid) setDetailPost(null);
    showToast(`Blocked ${authorName}`);
  };

  const handleUpdateOwnPost = async (
    post: DiscoverPost,
    patch: {
      caption?: string;
      visibility?: 'public' | 'followers';
      commentsDisabled?: boolean;
    }
  ) => {
    const updatedFields = await updateOwnDiscoverPost({ postId: post.id, ...patch });
    const updatedPost: DiscoverPost = { ...post, ...updatedFields };
    setPosts((prev) => prev.map((p) => (p.id === post.id ? updatedPost : p)));
    setDetailPost((prev) => (prev?.id === post.id ? updatedPost : prev));
    showToast('Post updated');
  };

  const handleOpenMentionHandle = async (handle: string) => {
    const uid = await resolveUsernameToUid(handle);
    if (uid) {
      setDetailPost(null);
      onOpenPublicProfile(uid, peopleMap.get(uid));
    } else {
      showToast(`User ${handle} not found`);
    }
  };

  const handleOpenComments = async (post: DiscoverPost) => {
    setCommentsPost(post);
    setReplyTarget(null);
    setCommentsLoading(true);
    try {
      const list = await fetchPostComments(post.id, 60, currentUser.uid);
      setCommentsList(list);
    } catch {
      setCommentsList([]);
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsPost || !newComment.trim() || commentSaving || commentsPost.commentsDisabled) return;
    setCommentSaving(true);
    try {
      const created = await addDiscoverComment({
        postId: commentsPost.id,
        author: currentUser,
        text: newComment,
        parentCommentId: replyTarget?.commentId,
        replyToAuthorUid: replyTarget?.authorUid,
        replyToAuthorName: replyTarget?.authorName,
      });
      setCommentsList((prev) => [...prev, created]);
      setNewComment('');
      setReplyTarget(null);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === commentsPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p
        )
      );
    } catch (err) {
      setBannerError(parseFriendlyFirestoreError(err, 'Failed to post comment.'));
    } finally {
      setCommentSaving(false);
    }
  };

  const handleLikeCommentItem = async (postId: string, comment: DiscoverComment) => {
    const optimisticLiked = !comment.isLiked;
    const optimisticCount = Math.max(0, (comment.likesCount || 0) + (optimisticLiked ? 1 : -1));
    setCommentsList((prev) =>
      prev.map((c) =>
        c.id === comment.id ? { ...c, isLiked: optimisticLiked, likesCount: optimisticCount } : c
      )
    );
    try {
      const res = await toggleLikePostComment(postId, comment.id, currentUser.uid);
      setCommentsList((prev) =>
        prev.map((c) =>
          c.id === comment.id ? { ...c, isLiked: res.isLiked, likesCount: res.likesCount } : c
        )
      );
    } catch {
      setCommentsList((prev) =>
        prev.map((c) =>
          c.id === comment.id
            ? { ...c, isLiked: comment.isLiked, likesCount: comment.likesCount || 0 }
            : c
        )
      );
    }
  };

  const handleDeleteCommentItem = async (postId: string, commentId: string) => {
    try {
      const nextCount = await deletePostComment(postId, commentId);
      setCommentsList((prev) => prev.filter((c) => c.id !== commentId));
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, commentsCount: nextCount } : p))
      );
      setCommentsPost((prev) => (prev && prev.id === postId ? { ...prev, commentsCount: nextCount } : prev));
    } catch (err) {
      setBannerError(parseFriendlyFirestoreError(err, 'Unable to delete comment.'));
    }
  };

  const maxVideoPostMb = clampVideoPostMaxSizeMb(moduleConfig.maxVideoPostSizeMb);

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!composerCaption.trim() && !composerFile && !composerTrack) || composerSubmitting) return;
    setComposerSubmitting(true);
    setBannerError('');
    setComposerUploadProgress(
      composerFile
        ? {
            bytesTransferred: 0,
            totalBytes: composerFile.size,
            percent: 0,
            state: 'running',
            speedBytesPerSec: 0,
            etaSeconds: null,
            fileName: composerFile.name,
          }
        : null
    );
    try {
      const selectedCom = communities.find((c) => c.id === composerCommunityId);
      const created = await createDiscoverPost({
        author: currentUser,
        caption: composerCaption,
        mediaFile: composerFile,
        visibility: composerVisibility,
        communityId: selectedCom?.id,
        communityName: selectedCom?.name,
        spotifyTrack: composerTrack,
        maxVideoPostSizeMb: maxVideoPostMb,
        onTaskCreated: (ctrl) => setComposerUploadController(ctrl),
        onDetailedProgress: (prog) => setComposerUploadProgress(prog),
      });
      if (created.visibility === 'public') {
        setPosts((prev) => [created, ...prev]);
      }
      setComposerCaption('');
      setComposerFile(null);
      setComposerTrack(null);
      if (composerPreviewUrl) URL.revokeObjectURL(composerPreviewUrl);
      setComposerPreviewUrl('');
      setComposerCommunityId('');
      setComposerVisibility('public');
      setComposerUploadProgress(null);
      setComposerUploadController(null);
      setComposerOpen(false);
    } catch (err) {
      setBannerError(parseFriendlyFirestoreError(err, 'Failed to publish post.'));
      setComposerUploadController(null);
    } finally {
      setComposerSubmitting(false);
    }
  };

  const handleDeleteOwnPost = async (post: DiscoverPost) => {
    if (post.authorUid !== currentUser.uid) return;
    try {
      await deleteOwnDiscoverPost(post.id, currentUser.uid);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      if (detailPost?.id === post.id) setDetailPost(null);
      showToast('Post deleted');
    } catch (err) {
      setBannerError(parseFriendlyFirestoreError(err, 'Unable to delete post.'));
    }
  };

  const handleSharePostToConversation = async (convId: string) => {
    if (!sharePost || sharingToChatId) return;
    setSharingToChatId(convId);
    try {
      await onSharePostToChat(sharePost, convId);
      const nextCount = await incrementPostShareCount(sharePost.id).catch(
        () => sharePost.sharesCount + 1
      );
      setPosts((prev) =>
        prev.map((p) => (p.id === sharePost.id ? { ...p, sharesCount: nextCount } : p))
      );
      setDetailPost((prev) =>
        prev && prev.id === sharePost.id ? { ...prev, sharesCount: nextCount } : prev
      );
      setSharePost(null);
      showToast('Shared to chat');
    } catch (err) {
      setBannerError(parseFriendlyFirestoreError(err, 'Unable to share post.'));
    } finally {
      setSharingToChatId('');
    }
  };

  const handleRepostPost = async (post: DiscoverPost) => {
    const optimisticReposted = !post.isReposted;
    const optimisticCount = Math.max(0, (post.repostsCount || 0) + (optimisticReposted ? 1 : -1));
    const applyPatch = (p: DiscoverPost) =>
      p.id === post.id
        ? { ...p, isReposted: optimisticReposted, repostsCount: optimisticCount }
        : p;
    setPosts((prev) => prev.map(applyPatch));
    setDetailPost((prev) => (prev ? applyPatch(prev) : null));
    try {
      const res = await toggleRepostDiscoverPost(post.id, post.authorUid, currentUser.uid);
      const syncServer = (p: DiscoverPost) =>
        p.id === post.id ? { ...p, isReposted: res.isReposted, repostsCount: res.repostsCount } : p;
      setPosts((prev) => prev.map(syncServer));
      setDetailPost((prev) => (prev ? syncServer(prev) : null));
    } catch (err) {
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
      setDetailPost((prev) => (prev && prev.id === post.id ? post : prev));
      setBannerError(parseFriendlyFirestoreError(err, 'Unable to repost.'));
    }
  };

  const handleApproveRequest = async (req: DiscoverFollowRecord) => {
    try {
      await approveFollowRequest(req.followerUid, currentUser.uid);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to approve follow request.');
    }
  };

  const handleDeclineRequest = async (req: DiscoverFollowRecord) => {
    try {
      await declineFollowRequest(req.followerUid, currentUser.uid);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to decline request.');
    }
  };

  const handleCreateCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comName.trim() || creatingCom) return;
    setCreatingCom(true);
    try {
      await createCommunityInFirestore({
        uid: currentUser.uid,
        name: comName,
        description: comDesc,
        initialGroupName: comGroup,
        category: comCategory,
        isPublic: comIsPublic,
      });
      setComName('');
      setComDesc('');
      setComGroup('General Hangout');
      setComCategory('General');
      setComIsPublic(true);
      setCreateComOpen(false);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to create community.');
    } finally {
      setCreatingCom(false);
    }
  };

  const handleJoinLeaveCommunity = async (community: Community) => {
    if (joiningComId) return;
    setJoiningComId(community.id);
    setBannerError('');
    try {
      await toggleJoinCommunityInFirestore(community.id, currentUser.uid);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to update membership.');
    } finally {
      setJoiningComId('');
    }
  };

  const openCommunityDetail = async (community: Community, editTab = false) => {
    setInspectCommunity(community);
    setEditingComMode(editTab);
    setEditComName(community.name);
    setEditComDesc(community.description);
    setEditComCategory(community.category || 'General');
    setEditComPublic(community.isPublic !== false);
    setMembersLoading(true);
    try {
      const profiles = await fetchCommunityMemberProfiles(community.memberIds || []);
      setCommunityMembers(profiles);
    } catch {
      setCommunityMembers([]);
    } finally {
      setMembersLoading(false);
    }
  };

  const handleSaveCommunityMeta = async () => {
    if (!inspectCommunity || savingComMeta) return;
    setSavingComMeta(true);
    try {
      await updateCommunityMetadataInFirestore(inspectCommunity.id, {
        name: editComName,
        description: editComDesc,
        category: editComCategory,
        isPublic: editComPublic,
      });
      setInspectCommunity((c) =>
        c
          ? {
              ...c,
              name: editComName.trim() || c.name,
              description: editComDesc.trim(),
              category: editComCategory,
              isPublic: editComPublic,
            }
          : null
      );
      setEditingComMode(false);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to update community.');
    } finally {
      setSavingComMeta(false);
    }
  };

  const visiblePublicCommunities = useMemo(() => {
    return communities.filter((c) => {
      if (c.suspended) return false;
      if (c.isPublic === false && !c.isJoined && c.createdBy !== currentUser.uid) return false;
      if (communityCategory !== 'All' && (c.category || 'General') !== communityCategory) {
        return false;
      }
      return true;
    });
  }, [communities, communityCategory, currentUser.uid]);

  const trendingHashtags = useMemo(() => {
    const freq = new Map<string, number>();
    posts.forEach((p) =>
      (p.tags || []).forEach((t) => {
        const clean = t.toLowerCase();
        freq.set(clean, (freq.get(clean) || 0) + 1);
      })
    );
    exploreReels.forEach((v) =>
      (v.tags || []).forEach((t) => {
        const clean = t.toLowerCase();
        freq.set(clean, (freq.get(clean) || 0) + 1);
      })
    );
    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([tag]) => tag);
  }, [posts, exploreReels]);

  const exploreMosaicItems = useMemo(() => {
    type MosaicItem =
      | { kind: 'post'; id: string; score: number; post: DiscoverPost }
      | { kind: 'reel'; id: string; score: number; video: DiscoverVideo };
    const items: MosaicItem[] = [];
    posts.forEach((post) => {
      items.push({
        kind: 'post',
        id: `p_${post.id}`,
        score:
          sortMode === 'latest'
            ? post.createdAtMs
            : post.trendingScore + (post.viewsCount || 0) * 0.05,
        post,
      });
    });
    exploreReels.forEach((video) => {
      items.push({
        kind: 'reel',
        id: `r_${video.id}`,
        score:
          sortMode === 'latest'
            ? video.createdAtMs
            : video.likesCount * 3 + video.commentsCount * 4 + video.viewsCount * 0.15,
        video,
      });
    });
    return items.sort((a, b) => b.score - a.score);
  }, [posts, exploreReels, sortMode]);

  if (discoverRestrictedReason) {
    return (
      <>
        <div
          className={`h-full w-full max-w-full overflow-x-hidden flex flex-col text-slate-900 dark:text-[#E9EDEF] ${
            hasDynamicBackground
              ? 'bg-slate-50/75 dark:bg-[#0B141A]/75 backdrop-blur-[2px]'
              : 'bg-slate-50 dark:bg-[#0B141A]'
          }`}
        >
          <header
            className={`relative z-20 shrink-0 safe-header px-4 border-b border-slate-200 dark:border-[#222E35] flex items-center justify-between gap-2 ${
              hasDynamicBackground
                ? 'bg-white/85 dark:bg-[#111B21]/85 backdrop-blur-md'
                : 'bg-white dark:bg-[#111B21]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Compass className="w-5 h-5 text-emerald-600 dark:text-[#25D366] shrink-0" />
              <h1 className="text-lg font-bold tracking-tight truncate">Discover</h1>
            </div>
            <OverflowMenu
              onOpenSettings={onOpenSettings}
              onOpenProfile={onOpenProfile}
              onOpenNewGroup={onOpenNewGroup}
              onOpenStarred={onOpenStarred}
              onOpenAdmin={onOpenAdmin}
              showAdmin={isAdminUser}
              onOpenQrConnect={onOpenQrConnect}
              onLogout={onLogout}
            />
          </header>
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-sm w-full p-6 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-center space-y-3">
              <ShieldAlert className="w-10 h-10 text-amber-500 dark:text-amber-400 mx-auto" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-[#E9EDEF]">
                Nexus Discover Unavailable
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">{discoverRestrictedReason}</p>
            </div>
          </div>
        </div>

        <FloatingBackToTop
          scrollContainerRef={discoverScrollRef}
          watchKey={subTab}
          bottomOffsetClass="bottom-[max(5.5rem,calc(4.5rem+env(safe-area-inset-bottom,0px)))] right-4"
        />
      </>
    );
  }

  const renderFollowButton = (profile: DiscoverProfile, compact = false) => {
    if (profile.uid === currentUser.uid) return null;
    const edge = followEdgeByTarget.get(profile.uid);
    const busy = followBusyUids.has(profile.uid);
    const label =
      edge?.status === 'accepted'
        ? 'Following'
        : edge?.status === 'pending'
          ? 'Requested'
          : 'Follow';
    return (
      <button
        type="button"
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation();
          void handleToggleFollow(profile);
        }}
        className={`${compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'} rounded-xl font-semibold flex items-center gap-1.5 transition-colors shrink-0 ${
          edge?.status === 'accepted'
            ? 'bg-slate-100 dark:bg-[#202C33] text-slate-800 dark:text-[#E9EDEF] border border-slate-200 dark:border-[#2A3942] hover:bg-slate-200 dark:hover:bg-[#2A3942]'
            : edge?.status === 'pending'
              ? 'bg-amber-50 dark:bg-[#202C33] text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30'
              : 'bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A] hover:bg-emerald-700 dark:hover:bg-[#1FD060]'
        }`}
      >
        {busy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : edge?.status === 'accepted' ? (
          <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#25D366]" />
        ) : edge?.status === 'pending' ? (
          <Lock className="w-3.5 h-3.5" />
        ) : (
          <UserPlus className="w-3.5 h-3.5" />
        )}
        {label}
      </button>
    );
  };

  const renderFriendChipButton = (profile: DiscoverProfile) => {
    if (profile.uid === currentUser.uid) return null;
    const rel = getFriendRelationship(currentUser.uid, profile.uid, friendEdges);
    const busy = friendBusyUids.has(profile.uid);
    return (
      <button
        type="button"
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation();
          if (rel.state === 'none') {
            void handleSendFriendRequest(profile);
          } else if (rel.state === 'incoming_pending' && rel.edge) {
            void handleAcceptFriendRequest(rel.edge);
          } else if (rel.state === 'outgoing_pending' && rel.edge) {
            void handleRemoveFriendEdge(rel.edge, 'cancel');
          } else {
            setSubTab('friends');
          }
        }}
        className={`px-2.5 py-1.5 text-[11px] rounded-xl font-semibold flex items-center gap-1 transition-colors shrink-0 ${
          rel.state === 'friends'
            ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#25D366] border border-emerald-500/30'
            : rel.state === 'incoming_pending'
              ? 'bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A]'
              : rel.state === 'outgoing_pending'
                ? 'bg-slate-100 dark:bg-[#202C33] text-amber-600 dark:text-amber-300 border border-amber-400/30'
                : 'bg-slate-100 dark:bg-[#202C33] text-slate-800 dark:text-[#E9EDEF] hover:bg-emerald-600 hover:text-white dark:hover:bg-[#25D366] dark:hover:text-[#0B141A]'
        }`}
      >
        {busy ? (
          <Loader2 className="w-3 h-3 animate-spin" />
        ) : rel.state === 'friends' ? (
          <UserCheck className="w-3 h-3" />
        ) : rel.state === 'incoming_pending' ? (
          <Check className="w-3 h-3" />
        ) : rel.state === 'outgoing_pending' ? (
          <Clock className="w-3 h-3" />
        ) : (
          <UserPlus className="w-3 h-3" />
        )}
        {rel.state === 'friends'
          ? 'Friends'
          : rel.state === 'incoming_pending'
            ? 'Confirm'
            : rel.state === 'outgoing_pending'
              ? 'Sent'
              : 'Add'}
      </button>
    );
  };

  return (
    <div
      className={`h-full w-full max-w-full overflow-x-hidden flex flex-col text-slate-900 dark:text-[#E9EDEF] animate-fade-in ${
        hasDynamicBackground
          ? 'bg-slate-50/75 dark:bg-[#0B141A]/75 backdrop-blur-[2px]'
          : 'bg-slate-50 dark:bg-[#0B141A]'
      }`}
    >
      {/* Top Bar (Light & Dark aware) */}
      <header
        className={`relative z-20 shrink-0 safe-top border-b border-slate-200 dark:border-[#222E35] ${
          hasDynamicBackground
            ? 'bg-white/85 dark:bg-[#111B21]/85 backdrop-blur-md'
            : 'bg-white dark:bg-[#111B21]'
        }`}
      >
        <div className="min-h-[56px] px-3 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Compass className="w-5 h-5 text-emerald-600 dark:text-[#25D366] shrink-0" />
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-[#E9EDEF] truncate">
                Discover
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((prev) => !prev);
                if (searchOpen) setSearchQuery('');
              }}
              aria-label="Search Discover"
              className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition-colors ${
                searchOpen
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-[#25D366]'
                  : 'text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]'
              }`}
            >
              <Search className="w-5 h-5" />
            </button>

            {onOpenQrConnect && (
              <button
                type="button"
                onClick={onOpenQrConnect}
                aria-label="QR Connect"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors"
              >
                <QrCode className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              aria-label="Discover activity notifications"
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors"
            >
              <Bell className="w-5 h-5" />
              {unreadNotifCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A] text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="ml-1 px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#25D366] dark:hover:bg-[#1FD060] text-xs font-bold text-white dark:text-[#0B141A] flex items-center gap-1 transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Post</span>
            </button>

            <OverflowMenu
              onOpenSettings={onOpenSettings}
              onOpenProfile={onOpenProfile}
              onOpenNewGroup={onOpenNewGroup}
              onOpenStarred={onOpenStarred}
              onOpenAdmin={onOpenAdmin}
              showAdmin={isAdminUser}
              onOpenQrConnect={onOpenQrConnect}
              onLogout={onLogout}
            />
          </div>
        </div>

        {/* Animated Unified Search Bar + Recent Search History */}
        <div
          className={`overflow-hidden transition-all duration-200 ease-out ${
            searchOpen ? 'max-h-36 opacity-100 pb-3 px-4' : 'max-h-0 opacity-0'
          }`}
        >
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#8696A0] absolute left-3.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people, @usernames, #hashtags, reels, or posts..."
              className="w-full rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] pl-10 pr-9 py-2 text-sm text-slate-900 dark:text-[#E9EDEF] placeholder-slate-400 dark:placeholder-[#8696A0] focus:outline-none focus:border-emerald-500 dark:focus:border-[#25D366]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 p-1 text-slate-400 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {searchOpen && !searchQuery && searchHistory.length > 0 && (
            <div className="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-[#8696A0] shrink-0" />
              {searchHistory.slice(0, 6).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setSearchQuery(item)}
                  className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-[11px] text-slate-700 dark:text-[#D1D7DB] whitespace-nowrap"
                >
                  {item}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  clearDiscoverSearchHistory(currentUser.uid);
                  setSearchHistory([]);
                }}
                className="text-[10px] text-slate-400 dark:text-[#8696A0] hover:text-rose-500 px-1.5 shrink-0"
              >
                Clear
              </button>
            </div>
          )}
        </div>

        {/* Section Tabs */}
        <div className="px-4 pb-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
          {[
            { id: 'trending' as const, label: 'Explore', icon: Flame, show: true },
            { id: 'maps' as const, label: 'Maps & Places', icon: MapPin, show: true },
            {
              id: 'videos' as const,
              label: 'Reels',
              icon: Film,
              show: moduleConfig.videoUploadEnabled !== false,
            },
            { id: 'saved' as const, label: 'Saved', icon: Bookmark, show: true },
            {
              id: 'music' as const,
              label: 'Music',
              icon: Music,
              show: moduleConfig.musicEnabled !== false,
            },
            {
              id: 'friends' as const,
              label:
                incomingFriendRequests.length > 0
                  ? `Friends (${incomingFriendRequests.length})`
                  : 'Friends',
              icon: UserCheck,
              show: true,
            },
            { id: 'people' as const, label: 'People', icon: Users, show: true },
            { id: 'communities' as const, label: 'Communities', icon: Globe, show: true },
            {
              id: 'requests' as const,
              label:
                incomingRequests.length > 0
                  ? `Requests (${incomingRequests.length})`
                  : 'Requests',
              icon: UserPlus,
              show: true,
            },
          ]
            .filter((tab) => tab.show)
            .map((tab) => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSubTab(tab.id);
                    if (searchQuery) setSearchQuery('');
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${
                    active
                      ? 'bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A]'
                      : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div
        ref={discoverScrollRef}
        className="flex-1 min-h-0 overflow-y-auto scroll-gpu-list custom-scrollbar px-3 sm:px-5 pt-4 pb-[max(5.5rem,calc(4.75rem+env(safe-area-inset-bottom,0px)))] space-y-5"
      >
        <div className="max-w-3xl mx-auto space-y-5">
          {bannerError && (
            <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-2">
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError('')}
                className="text-rose-200 hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* UNIFIED SEARCH RESULTS OVERLAY */}
          {searchQuery.trim().length > 0 ? (
            <div className="space-y-5">
              {searchLoading ? (
                <div className="space-y-3 animate-pulse">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-20 rounded-2xl bg-[#111B21] border border-[#222E35]"
                    />
                  ))}
                </div>
              ) : !searchResults ||
                (searchResults.people.length === 0 &&
                  searchResults.communities.length === 0 &&
                  searchResults.posts.length === 0) ? (
                <div className="p-10 rounded-2xl bg-[#111B21] border border-[#222E35] text-center space-y-2">
                  <Search className="w-8 h-8 text-[#8696A0] mx-auto opacity-70" />
                  <p className="text-sm font-semibold text-[#E9EDEF]">
                    No matches for &ldquo;{searchQuery.trim()}&rdquo;
                  </p>
                  <p className="text-xs text-[#8696A0]">
                    Try another name, @username, community topic, or keyword.
                  </p>
                </div>
              ) : (
                <>
                  {searchResults.people.length > 0 && (
                    <section className="space-y-2.5">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-[#8696A0] px-1">
                        People ({searchResults.people.length})
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {searchResults.people.map((prof) => (
                          <div
                            key={prof.uid}
                            onClick={() => onOpenPublicProfile(prof.uid, prof)}
                            className="p-3.5 rounded-2xl bg-[#111B21] border border-[#222E35] hover:border-[#25D366]/40 cursor-pointer flex items-center justify-between gap-3 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar
                                name={prof.fullName}
                                src={prof.avatarUrl}
                                color={prof.avatarColor}
                                size="md"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1">
                                  <span className="text-sm font-semibold text-[#E9EDEF] truncate">
                                    {prof.fullName}
                                  </span>
                                  {Boolean(prof.verified || peerVerifiedMap?.[prof.uid]) && (
                                    <VerifiedBadge size="xs" />
                                  )}
                                </div>
                                <p className="text-xs text-[#8696A0] truncate">{prof.username}</p>
                              </div>
                            </div>
                            {renderFollowButton(prof, true)}
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {searchResults.communities.length > 0 && (
                    <section className="space-y-2.5">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-[#8696A0] px-1">
                        Communities ({searchResults.communities.length})
                      </h2>
                      <div className="space-y-2.5">
                        {searchResults.communities.map((com) => (
                          <div
                            key={com.id}
                            className="p-3.5 rounded-2xl bg-[#111B21] border border-[#222E35] flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar
                                name={com.name}
                                color={com.avatarColor}
                                isGroup
                                size="md"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                                  {com.name}
                                </p>
                                <p className="text-xs text-[#8696A0] truncate">
                                  {com.membersCount} members • {com.category || 'General'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleJoinLeaveCommunity(com)}
                              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                                com.isJoined
                                  ? 'bg-[#202C33] text-[#E9EDEF]'
                                  : 'bg-[#25D366] text-[#0B141A]'
                              }`}
                            >
                              {com.isJoined ? 'Joined' : 'Join'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {searchResults.posts.length > 0 && (
                    <section className="space-y-2.5">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-[#8696A0] px-1">
                        Public Posts ({searchResults.posts.length})
                      </h2>
                      <div className="space-y-3">
                        {searchResults.posts.map((post) => (
                          <div
                            key={post.id}
                            className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35] space-y-2"
                          >
                            <div
                              onClick={() => onOpenPublicProfile(post.authorUid)}
                              className="flex items-center gap-2.5 cursor-pointer"
                            >
                              <Avatar
                                name={post.authorName}
                                src={post.authorAvatarUrl}
                                color={post.authorAvatarColor}
                                size="xs"
                              />
                              <span className="text-xs font-semibold text-[#E9EDEF]">
                                {post.authorName}
                              </span>
                              {Boolean(post.authorVerified || peerVerifiedMap?.[post.authorUid]) && (
                                <VerifiedBadge size="xs" />
                              )}
                              <span className="text-xs text-[#8696A0]">
                                • {post.createdAtText}
                              </span>
                            </div>
                            <p className="text-sm text-[#D1D7DB] whitespace-pre-wrap">
                              {post.caption}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          ) : subTab === 'trending' ? (
            /* ===== EXPLORE & TRENDING FEED TAB ===== */
            <>
              {/* Suggested Friends Horizontal Strip */}
              {suggestedFriends.length > 0 && !activeHashtag && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-emerald-600 dark:text-[#25D366]" />
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                        Suggested Friends
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSubTab('people')}
                      className="text-xs font-medium text-emerald-600 dark:text-[#25D366] hover:underline"
                    >
                      See all
                    </button>
                  </div>
                  <div className="flex gap-3 overflow-x-auto pb-1 no-scrollbar">
                    {suggestedFriends.slice(0, 8).map((item) => (
                      <div
                        key={item.profile.uid}
                        onClick={() => onOpenPublicProfile(item.profile.uid, item.profile)}
                        className="w-44 shrink-0 p-3.5 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] hover:border-emerald-500/40 dark:hover:border-[#25D366]/40 cursor-pointer flex flex-col items-center text-center gap-2 transition-colors shadow-xs"
                      >
                        <Avatar
                          name={item.profile.fullName}
                          src={item.profile.avatarUrl}
                          color={item.profile.avatarColor}
                          size="lg"
                        />
                        <div className="w-full min-w-0">
                          <div className="flex items-center justify-center gap-1">
                            <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                              {item.profile.fullName}
                            </p>
                            {Boolean(item.profile.verified || peerVerifiedMap?.[item.profile.uid]) && (
                              <VerifiedBadge size="xs" />
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                            {item.profile.username}
                          </p>
                          <p className="text-[10px] text-emerald-600 dark:text-[#25D366] mt-1 line-clamp-1">
                            {item.reason}
                          </p>
                        </div>
                        <div className="w-full flex items-center justify-center pt-1">
                          {renderFollowButton(item.profile, true)}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Feed Header, Ranking Chips & Explore Grid Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-[#25D366]" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                    {activeHashtag ? `Explore ${activeHashtag}` : 'Explore'}
                  </h2>
                  {activeHashtag && (
                    <button
                      type="button"
                      onClick={() => setActiveHashtag('')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400 text-[11px] font-semibold"
                    >
                      {activeHashtag}
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-0.5">
                    {(
                      [
                        { id: 'recommended', label: 'For You' },
                        { id: 'trending', label: 'Trending' },
                        { id: 'latest', label: 'Latest' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSortMode(m.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                          sortMode === m.id
                            ? 'bg-slate-100 dark:bg-[#202C33] text-emerald-600 dark:text-[#25D366]'
                            : 'text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-0.5">
                    <button
                      type="button"
                      onClick={() => setExploreLayout('grid')}
                      className={`p-1.5 rounded-lg transition-colors ${
                        exploreLayout === 'grid'
                          ? 'bg-slate-100 dark:bg-[#202C33] text-emerald-600 dark:text-[#25D366]'
                          : 'text-slate-500 dark:text-[#8696A0]'
                      }`}
                      title="Explore Grid"
                      aria-label="Explore grid view"
                    >
                      <Grid className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setExploreLayout('feed')}
                      className={`p-1.5 rounded-lg transition-colors ${
                        exploreLayout === 'feed'
                          ? 'bg-slate-100 dark:bg-[#202C33] text-emerald-600 dark:text-[#25D366]'
                          : 'text-slate-500 dark:text-[#8696A0]'
                      }`}
                      title="Feed View"
                      aria-label="Feed view"
                    >
                      <LayoutList className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Trending Hashtag Chips */}
              {trendingHashtags.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar px-1">
                  <Hash className="w-3.5 h-3.5 text-slate-400 dark:text-[#8696A0] shrink-0" />
                  {trendingHashtags.map((tag) => {
                    const selected = activeHashtag === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setActiveHashtag((prev) => (prev === tag ? '' : tag))}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                          selected
                            ? 'bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A]'
                            : 'bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              )}

              {postsLoading ? (
                <div className="space-y-4 animate-pulse">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-52 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35]"
                    />
                  ))}
                </div>
              ) : exploreLayout === 'grid' ? (
                exploreMosaicItems.length === 0 ? (
                  <div className="p-10 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-center space-y-3">
                    <Compass className="w-10 h-10 text-emerald-600 dark:text-[#25D366] mx-auto opacity-85" />
                    <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                      Nothing in Explore yet
                    </p>
                    <button
                      type="button"
                      onClick={() => setComposerOpen(true)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A] text-xs font-bold"
                    >
                      Create First Post
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1 sm:gap-2">
                    {exploreMosaicItems.map((item) => {
                      if (item.kind === 'reel') {
                        const v = item.video;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setFocusVideoId(v.id);
                              setSubTab('videos');
                            }}
                            className="group relative aspect-square rounded-xl overflow-hidden bg-slate-900 text-left focus:outline-none"
                          >
                            {v.thumbnailUrl ? (
                              <img
                                src={v.thumbnailUrl}
                                alt={v.caption || 'Reel'}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <video
                                src={v.videoUrl}
                                muted
                                playsInline
                                preload="metadata"
                                className="w-full h-full object-cover"
                              />
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25 opacity-90" />
                            <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-black/60 text-white flex items-center gap-1 text-[10px] font-semibold">
                              <Play className="w-3 h-3 fill-white" />
                              Reel
                            </span>
                            <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white">
                              <span className="flex items-center gap-1">
                                <Eye className="w-3 h-3" />
                                {v.viewsCount || 0}
                              </span>
                              <span className="flex items-center gap-1">
                                <Heart className="w-3 h-3" />
                                {v.likesCount}
                              </span>
                            </div>
                          </button>
                        );
                      }
                      const p = item.post;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setDetailPost(p)}
                          className="group relative aspect-square rounded-xl overflow-hidden bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-left focus:outline-none"
                        >
                          {p.mediaUrl ? (
                            <img
                              src={p.mediaUrl}
                              alt={p.caption || 'Post'}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full p-2.5 flex flex-col justify-between bg-gradient-to-br from-emerald-500/10 via-white to-sky-500/10 dark:from-[#182229] dark:via-[#111B21] dark:to-[#0B141A]">
                              <span className="text-[10px] font-semibold text-emerald-600 dark:text-[#25D366] truncate">
                                {p.authorUsername}
                              </span>
                              <p className="text-[11px] sm:text-xs text-slate-800 dark:text-[#E9EDEF] line-clamp-4 leading-snug">
                                {p.caption || 'Shared update'}
                              </p>
                              <span className="text-[10px] text-slate-400 dark:text-[#8696A0]" />
                            </div>
                          )}
                          <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/70 to-transparent flex items-center justify-between text-[11px] font-semibold text-white">
                            <span className="flex items-center gap-1">
                              <Heart className={`w-3 h-3 ${p.isLiked ? 'fill-rose-500 text-rose-500' : ''}`} />
                              {p.likesCount}
                            </span>
                            <span className="flex items-center gap-1">
                              <MessageCircle className="w-3 h-3" />
                              {p.commentsCount}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : posts.length === 0 ? (
                <div className="p-10 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-center space-y-3">
                  <Compass className="w-10 h-10 text-emerald-600 dark:text-[#25D366] mx-auto opacity-85" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                      No posts found
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1">
                      Be the first to share a public update or photo with Nexus Discover.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setComposerOpen(true)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A] text-xs font-bold"
                  >
                    Create First Post
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {posts.map((post) => (
                    <article
                      key={post.id}
                      className="rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] overflow-hidden shadow-xs"
                    >
                      <div className="p-4 flex items-center justify-between gap-3">
                        <div
                          onClick={() => onOpenPublicProfile(post.authorUid, peopleMap.get(post.authorUid))}
                          className="flex items-center gap-3 min-w-0 cursor-pointer"
                        >
                          <Avatar
                            name={post.authorName}
                            src={post.authorAvatarUrl}
                            color={post.authorAvatarColor}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate hover:underline">
                                {post.authorName}
                              </span>
                              {Boolean(post.authorVerified || peerVerifiedMap?.[post.authorUid]) && (
                                <VerifiedBadge size="xs" />
                              )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                              {post.authorUsername} • {post.createdAtText}
                              {post.editedAtMs ? ' • Edited' : ''}
                              {post.communityName ? ` • ${post.communityName}` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          {post.authorUid !== currentUser.uid && (
                            <span
                              className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-[#8696A0] mr-1"
                              title="Unique views"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              {post.viewsCount || 0}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setOptionsPost(post)}
                            className="p-2 rounded-lg text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                            title="Post options"
                            aria-label="Post options"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {post.caption && (
                        <div
                          onClick={() => setDetailPost(post)}
                          className="px-4 pb-3 text-sm text-slate-800 dark:text-[#E9EDEF] whitespace-pre-wrap leading-relaxed cursor-pointer"
                        >
                          <RichDiscoverText
                            text={post.caption}
                            onClickMention={(handle) => void handleOpenMentionHandle(handle)}
                            onClickHashtag={(tag) => setActiveHashtag(tag)}
                          />
                        </div>
                      )}

                      {post.mediaUrl && (
                        <div
                          onDoubleClick={() => {
                            if (!post.isLiked) void handleLikePost(post);
                            setHeartBurstPostId(post.id);
                            window.setTimeout(
                              () => setHeartBurstPostId((prev) => (prev === post.id ? null : prev)),
                              650
                            );
                          }}
                          onClick={() => {
                            if (post.mediaType !== 'video') setDetailPost(post);
                          }}
                          className="relative cursor-pointer bg-slate-100 dark:bg-[#0B141A] select-none"
                        >
                          {post.mediaType === 'video' ? (
                            <video
                              src={post.mediaUrl}
                              controls
                              playsInline
                              preload="metadata"
                              className="w-full max-h-[28rem] bg-black object-contain"
                            />
                          ) : (
                            <img
                              src={post.mediaUrl}
                              alt="Post media"
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="w-full max-h-[28rem] object-cover"
                            />
                          )}
                          {heartBurstPostId === post.id && (
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                              <Heart className="w-16 h-16 text-rose-500 fill-rose-500 drop-shadow-2xl" />
                            </div>
                          )}
                        </div>
                      )}

                      {post.spotifyTrack && (
                        <div className="mx-4 mb-3 p-3 rounded-xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] space-y-2">
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {post.spotifyTrack.albumArtUrl ? (
                                <img
                                  src={post.spotifyTrack.albumArtUrl}
                                  alt={post.spotifyTrack.trackName}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-lg object-cover shrink-0"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-lg bg-[#1DB954]/15 flex items-center justify-center shrink-0">
                                  <Music className="w-4 h-4 text-[#1DB954]" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                                  {post.spotifyTrack.trackName}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                                  {post.spotifyTrack.artistName}
                                </p>
                              </div>
                            </div>
                            <a
                              href={post.spotifyTrack.spotifyUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-[#1DB954]/15 text-[#1DB954] text-[11px] font-semibold flex items-center gap-1 shrink-0 hover:bg-[#1DB954]/25"
                            >
                              Spotify
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                          {post.spotifyTrack.embedUrl && (
                            <iframe
                              src={post.spotifyTrack.embedUrl}
                              title={post.spotifyTrack.trackName}
                              width="100%"
                              height="80"
                              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                              loading="lazy"
                              className="rounded-lg border-0"
                            />
                          )}
                        </div>
                      )}

                      <div className="px-4 py-3 border-t border-slate-100 dark:border-[#222E35]/80 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-4 sm:gap-5">
                          <button
                            type="button"
                            onClick={() => void handleLikePost(post)}
                            className={`flex items-center gap-1.5 text-xs transition-colors ${
                              post.isLiked
                                ? 'text-rose-500 font-semibold'
                                : 'text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                            }`}
                          >
                            <Heart
                              className={`w-4 h-4 ${post.isLiked ? 'fill-rose-500 text-rose-500' : ''}`}
                            />
                            {post.likesCount}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleOpenComments(post)}
                            className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF] transition-colors"
                          >
                            {post.commentsDisabled ? (
                              <MessageSquareOff className="w-4 h-4" />
                            ) : (
                              <MessageCircle className="w-4 h-4" />
                            )}
                            {post.commentsCount}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleRepostPost(post)}
                            title={post.isReposted ? 'Remove repost' : 'Repost to profile'}
                            className={`flex items-center gap-1.5 text-xs transition-colors ${
                              post.isReposted
                                ? 'text-emerald-600 dark:text-[#25D366] font-semibold'
                                : 'text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                            }`}
                          >
                            <Repeat2 className="w-4 h-4" />
                            {post.repostsCount || 0}
                          </button>

                          <button
                            type="button"
                            onClick={() => setSharePost(post)}
                            title="Send to chat"
                            className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF] transition-colors"
                          >
                            <Share2 className="w-4 h-4" />
                            {post.sharesCount}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleCopyPostLink(post)}
                            title="Copy link"
                            className="text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF] transition-colors"
                            aria-label="Copy link"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span
                            className="flex items-center gap-1 text-[11px] text-slate-400 dark:text-[#8696A0]"
                            title="Unique views"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {post.viewsCount || 0}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleToggleSavePost(post)}
                            title={post.isSaved ? 'Remove bookmark' : 'Save post'}
                            className={`p-1 rounded-lg transition-colors ${
                              post.isSaved
                                ? 'text-amber-500'
                                : 'text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                            }`}
                            aria-label="Save post"
                          >
                            <Bookmark className={`w-4 h-4 ${post.isSaved ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}

                  {postsHasMore && (
                    <button
                      type="button"
                      disabled={loadingMorePosts}
                      onClick={handleLoadMorePosts}
                      className="w-full py-2.5 rounded-xl bg-white dark:bg-[#111B21] hover:bg-slate-100 dark:hover:bg-[#202C33] border border-slate-200 dark:border-[#222E35] text-xs font-semibold text-emerald-600 dark:text-[#25D366] flex items-center justify-center gap-2 transition-colors"
                    >
                      {loadingMorePosts ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Loading more posts...
                        </>
                      ) : (
                        'Load more posts'
                      )}
                    </button>
                  )}
                </div>
              )}
            </>
          ) : subTab === 'maps' ? (
            /* ===== GOOGLE MAPS, PLACES & ROUTES EXPLORER ===== */
            <NexusGoogleMapsExplorer
              conversations={conversations}
              onShareLocationToChat={onShareLocationToChat}
            />
          ) : subTab === 'videos' ? (
            /* ===== SHORT-FORM REELS TAB ===== */
            <DiscoverVideosTab
              currentUser={currentUser}
              moduleConfig={moduleConfig}
              blockedUids={blockedUids}
              blockedByPeerUids={blockedByPeerUids}
              myAcceptedFollowingUids={myAcceptedFollowingUids}
              peopleMap={peopleMap}
              conversations={conversations}
              contacts={contacts}
              userPrefs={userPrefs}
              focusVideoId={focusVideoId}
              onConsumeFocusVideo={() => setFocusVideoId(null)}
              onRefreshFollows={async () => {
                const edges = await fetchMyFollowEdges(currentUser.uid).catch(() => []);
                setMyFollows(edges);
              }}
              onOpenPublicProfile={(uid) => onOpenPublicProfile(uid, peopleMap.get(uid))}
              onOpenProfileHandle={(handle) => void handleOpenMentionHandle(handle)}
              onReportVideo={(video) => {
                onReportVideo?.(video);
              }}
              onReportComment={onReportComment}
              onBlockUser={onBlockUser}
              onShareVideoToChat={onShareVideoToChat}
              onOpenSpotifyPicker={moduleConfig.spotifyEnabled !== false ? openSpotifyPicker : undefined}
              initialSearchQuery={searchQuery}
            />
          ) : subTab === 'saved' ? (
            /* ===== SAVED BOOKMARKS TAB ===== */
            <div className="space-y-5">
              <div className="px-1 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                    Saved Bookmarks
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                    Posts and Reels you saved for later
                  </p>
                </div>
              </div>

              {savedLoading ? (
                <div className="py-12 flex justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-600 dark:text-[#25D366]" />
                </div>
              ) : savedPosts.length === 0 && savedVideos.length === 0 ? (
                <div className="p-10 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-center space-y-2">
                  <Bookmark className="w-8 h-8 text-slate-400 dark:text-[#8696A0] mx-auto opacity-75" />
                  <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                    No saved posts or reels yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                    Tap the bookmark icon on any post or reel to save it here.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {savedPosts.length > 0 && (
                    <section className="space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8696A0] px-1">
                        Saved Posts ({savedPosts.length})
                      </h3>
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        {savedPosts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setDetailPost(p)}
                            className="relative aspect-square rounded-xl overflow-hidden bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-left"
                          >
                            {p.mediaUrl ? (
                              <img
                                src={p.mediaUrl}
                                alt={p.caption || 'Saved post'}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full p-2.5 flex flex-col justify-between">
                                <span className="text-[10px] font-semibold text-emerald-600 dark:text-[#25D366] truncate">
                                  {p.authorUsername}
                                </span>
                                <p className="text-[11px] text-slate-700 dark:text-[#E9EDEF] line-clamp-4">
                                  {p.caption}
                                </p>
                              </div>
                            )}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {savedVideos.length > 0 && (
                    <section className="space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8696A0] px-1">
                        Saved Reels ({savedVideos.length})
                      </h3>
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        {savedVideos.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              setFocusVideoId(v.id);
                              setSubTab('videos');
                            }}
                            className="relative aspect-[9/14] rounded-xl overflow-hidden bg-slate-900 text-left"
                          >
                            {v.thumbnailUrl ? (
                              <img
                                src={v.thumbnailUrl}
                                alt={v.caption || 'Saved reel'}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <video
                                src={v.videoUrl}
                                muted
                                playsInline
                                preload="metadata"
                                className="w-full h-full object-cover"
                              />
                            )}
                            <span className="absolute top-2 right-2 p-1 rounded-full bg-black/60 text-white">
                              <Play className="w-3 h-3 fill-white" />
                            </span>
                            <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent text-white text-[10px] truncate">
                              {v.authorUsername}
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          ) : subTab === 'music' ? (
            /* ===== SPOTIFY MUSIC DISCOVERY TAB ===== */
            <DiscoverMusicTab
              currentUid={currentUser.uid}
              moduleConfig={moduleConfig}
              conversations={conversations}
              initialSearchQuery={searchQuery}
              onShareTrackToPost={(track) => {
                setComposerTrack(track);
                setComposerOpen(true);
              }}
              onShareTrackToChat={onShareTrackToChat}
            />
          ) : subTab === 'people' ? (
            /* ===== PEOPLE & SUGGESTED FRIENDS TAB ===== */
            <div className="space-y-5">
              {suggestedFriends.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2 px-1">
                    <Sparkles className="w-4 h-4 text-[#25D366]" />
                    <h2 className="text-sm font-semibold text-[#E9EDEF]">
                      Suggested Friends ({suggestedFriends.length})
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {suggestedFriends.map((item) => (
                      <div
                        key={item.profile.uid}
                        onClick={() => onOpenPublicProfile(item.profile.uid, item.profile)}
                        className="p-3.5 rounded-2xl bg-[#111B21] border border-[#222E35] hover:border-[#25D366]/40 cursor-pointer flex items-center justify-between gap-3 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            name={item.profile.fullName}
                            src={item.profile.avatarUrl}
                            color={item.profile.avatarColor}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                                {item.profile.fullName}
                              </p>
                              {Boolean(item.profile.verified || peerVerifiedMap?.[item.profile.uid]) && (
                                <VerifiedBadge size="xs" />
                              )}
                            </div>
                            <p className="text-xs text-[#8696A0] truncate">
                              {item.profile.username}
                            </p>
                            <p className="text-[11px] text-[#25D366] truncate mt-0.5">
                              {item.reason}
                            </p>
                          </div>
                        </div>
                        {renderFollowButton(item.profile, true)}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="text-sm font-semibold text-[#E9EDEF]">Discover People</h2>
                  <div className="inline-flex rounded-lg bg-[#111B21] border border-[#222E35] p-0.5">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'verified', label: 'Verified' },
                        { id: 'public', label: 'Public' },
                      ] as const
                    ).map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setPeopleFilter(chip.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                          peopleFilter === chip.id
                            ? 'bg-[#202C33] text-[#25D366]'
                            : 'text-[#8696A0] hover:text-[#E9EDEF]'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>
                {peopleLoading ? (
                  <div className="space-y-3 animate-pulse">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className="h-20 rounded-2xl bg-[#111B21] border border-[#222E35]"
                      />
                    ))}
                  </div>
                ) : people.length === 0 ? (
                  <div className="p-10 rounded-2xl bg-[#111B21] border border-[#222E35] text-center space-y-2">
                    <Users className="w-8 h-8 text-[#8696A0] mx-auto opacity-70" />
                    <p className="text-sm font-semibold text-[#E9EDEF]">No public profiles yet</p>
                    <p className="text-xs text-[#8696A0]">
                      Registered users who enable Discover visibility will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {people
                      .filter((prof) => {
                        if (peopleFilter === 'verified') {
                          return Boolean(prof.verified || peerVerifiedMap?.[prof.uid]);
                        }
                        if (peopleFilter === 'public') return prof.accountPrivacy === 'public';
                        return true;
                      })
                      .map((prof) => (
                      <div
                        key={prof.uid}
                        onClick={() => onOpenPublicProfile(prof.uid, prof)}
                        className="p-3.5 rounded-2xl bg-[#111B21] border border-[#222E35] hover:border-[#25D366]/40 cursor-pointer flex items-center justify-between gap-3 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <Avatar
                            name={prof.fullName}
                            src={prof.avatarUrl}
                            color={prof.avatarColor}
                            size="md"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold text-[#E9EDEF] truncate">
                                {prof.fullName}
                              </span>
                              {Boolean(prof.verified || peerVerifiedMap?.[prof.uid]) && (
                                <VerifiedBadge size="xs" />
                              )}
                              {prof.accountPrivacy === 'private' && (
                                <Lock className="w-3 h-3 text-[#8696A0]" />
                              )}
                            </div>
                            <p className="text-xs text-[#8696A0] truncate">{prof.username}</p>
                            <MutualFriendsStack summary={mutualMap[prof.uid]} size="xs" />
                            {prof.about && (
                              <p className="text-xs text-[#D1D7DB] truncate mt-0.5">{prof.about}</p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {renderFriendChipButton(prof)}
                          {renderFollowButton(prof, true)}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onMessageUser(prof);
                            }}
                            className="p-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF]"
                            title="Message user"
                          >
                            <MessageCircle className="w-4 h-4 text-[#25D366]" />
                          </button>
                        </div>
                      </div>
                    ))}

                    {peopleHasMore && (
                      <button
                        type="button"
                        disabled={loadingMorePeople}
                        onClick={handleLoadMorePeople}
                        className="w-full py-2.5 rounded-xl bg-[#111B21] hover:bg-[#202C33] border border-[#222E35] text-xs font-semibold text-[#25D366]"
                      >
                        {loadingMorePeople ? 'Loading...' : 'Load more people'}
                      </button>
                    )}
                  </div>
                )}
              </section>
            </div>
          ) : subTab === 'friends' ? (
            /* ===== FACEBOOK-STYLE FRIENDS HUB ===== */
            <FacebookFriendsHub
              currentUser={currentUser}
              friendEdges={friendEdges}
              mutualMap={mutualMap}
              mutualLoading={mutualLoading}
              candidates={people}
              blockedUids={blockedUids}
              blockedByPeerUids={blockedByPeerUids}
              busyUids={friendBusyUids}
              peerVerifiedMap={peerVerifiedMap}
              onSendRequest={handleSendFriendRequest}
              onAcceptRequest={handleAcceptFriendRequest}
              onRemoveEdge={handleRemoveFriendEdge}
              onOpenProfile={onOpenPublicProfile}
              onMessagePeer={onMessageUser}
            />
          ) : subTab === 'communities' ? (
            /* ===== PUBLIC COMMUNITIES TAB ===== */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div>
                  <h2 className="text-sm font-semibold text-[#E9EDEF]">Public Communities</h2>
                  <p className="text-xs text-[#8696A0]">
                    Join topic groups, meet members, and manage communities
                  </p>
                </div>
                {moduleConfig.allowUserCommunities !== false && (
                  <button
                    type="button"
                    onClick={() => setCreateComOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1FD060] text-xs font-bold text-[#0B141A] flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    New Community
                  </button>
                )}
              </div>

              <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                {COMMUNITY_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCommunityCategory(cat)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      communityCategory === cat
                        ? 'bg-[#202C33] text-[#25D366] border border-[#25D366]/40'
                        : 'bg-[#111B21] text-[#8696A0] border border-[#222E35] hover:text-[#E9EDEF]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {visiblePublicCommunities.length === 0 ? (
                <div className="p-10 rounded-2xl bg-[#111B21] border border-[#222E35] text-center space-y-2">
                  <Globe className="w-8 h-8 text-[#8696A0] mx-auto opacity-70" />
                  <p className="text-sm font-semibold text-[#E9EDEF]">No communities found</p>
                  <p className="text-xs text-[#8696A0]">
                    Create a public community in this category to bring members together.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {visiblePublicCommunities.map((com) => {
                    const isComAdmin =
                      com.createdBy === currentUser.uid ||
                      Boolean(com.adminIds?.includes(currentUser.uid));
                    return (
                      <div
                        key={com.id}
                        className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35] space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <Avatar
                              name={com.name}
                              color={com.avatarColor}
                              isGroup
                              size="md"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-sm font-semibold text-[#E9EDEF]">
                                  {com.name}
                                </h3>
                                <span className="px-2 py-0.5 rounded-md bg-[#202C33] text-[10px] font-medium text-[#25D366]">
                                  {com.category || 'General'}
                                </span>
                                {com.isPublic === false && (
                                  <span className="px-2 py-0.5 rounded-md bg-[#202C33] text-[10px] text-[#8696A0] flex items-center gap-1">
                                    <Lock className="w-2.5 h-2.5" />
                                    Private
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#8696A0] mt-0.5">
                                {com.membersCount} members • {com.groups.length} channels
                              </p>
                              {com.description && (
                                <p className="text-xs text-[#D1D7DB] mt-1.5 line-clamp-2">
                                  {com.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={joiningComId === com.id}
                            onClick={() => handleJoinLeaveCommunity(com)}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                              com.isJoined
                                ? 'bg-[#202C33] text-[#E9EDEF] border border-[#2A3942] hover:bg-rose-500/20 hover:text-rose-300'
                                : 'bg-[#25D366] text-[#0B141A] hover:bg-[#1FD060]'
                            }`}
                          >
                            {joiningComId === com.id
                              ? '...'
                              : com.isJoined
                                ? 'Leave'
                                : 'Join'}
                          </button>
                        </div>

                        <div className="pt-2 border-t border-[#222E35]/80 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openCommunityDetail(com, false)}
                              className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs text-[#E9EDEF] flex items-center gap-1.5"
                            >
                              <Users className="w-3.5 h-3.5 text-[#25D366]" />
                              Members ({com.membersCount})
                            </button>
                            {isComAdmin && (
                              <button
                                type="button"
                                onClick={() => openCommunityDetail(com, true)}
                                className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs text-[#25D366] flex items-center gap-1.5"
                              >
                                <Settings2 className="w-3.5 h-3.5" />
                                Admin Controls
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onReportCommunity(com)}
                            className="px-2 py-1 rounded-lg text-xs text-[#8696A0] hover:text-amber-400 hover:bg-[#202C33] flex items-center gap-1"
                          >
                            <Flag className="w-3.5 h-3.5" />
                            Report
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* ===== FOLLOW REQUESTS TAB ===== */
            <div className="space-y-4">
              {incomingFriendRequests.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSubTab('friends')}
                  className="w-full p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-left hover:bg-emerald-500/15 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserCheck className="w-5 h-5 text-[#25D366] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#E9EDEF]">
                        {incomingFriendRequests.length} pending Friend{' '}
                        {incomingFriendRequests.length === 1 ? 'Request' : 'Requests'}
                      </p>
                      <p className="text-[11px] text-[#8696A0]">
                        Tap to Confirm, Delete or check mutual friends
                      </p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-[#25D366] text-[#0B141A] text-[11px] font-bold shrink-0">
                    Open Friends
                  </span>
                </button>
              )}
              <div className="px-1">
                <h2 className="text-sm font-semibold text-[#E9EDEF]">Follow Requests</h2>
                <p className="text-xs text-[#8696A0]">
                  Approve or decline people requesting to follow your private profile
                </p>
              </div>
              {incomingRequests.length === 0 ? (
                <div className="p-10 rounded-2xl bg-[#111B21] border border-[#222E35] text-center space-y-2">
                  <UserPlus className="w-8 h-8 text-[#8696A0] mx-auto opacity-70" />
                  <p className="text-sm font-semibold text-[#E9EDEF]">No pending requests</p>
                  <p className="text-xs text-[#8696A0]">
                    When your account is private, incoming follow requests appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3.5 rounded-2xl bg-[#111B21] border border-[#222E35] flex items-center justify-between gap-3"
                    >
                      <div
                        onClick={() => onOpenPublicProfile(req.followerUid)}
                        className="flex items-center gap-3 min-w-0 cursor-pointer"
                      >
                        <Avatar
                          name={req.followerName || 'Nexus User'}
                          src={req.followerAvatarUrl}
                          color={req.followerAvatarColor}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                            {req.followerName || 'Nexus User'}
                          </p>
                          <p className="text-xs text-[#8696A0] truncate">
                            {req.followerUsername || '@user'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleApproveRequest(req)}
                          className="px-3 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeclineRequest(req)}
                          className="px-3 py-1.5 rounded-xl bg-[#202C33] text-[#E9EDEF] text-xs font-medium hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* CREATE POST MODAL */}
      {composerOpen && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
          <form
            onSubmit={handlePublishPost}
            className="w-full sm:max-w-lg max-h-[90dvh] flex flex-col bg-white dark:bg-[#111B21] sm:rounded-2xl rounded-t-2xl border border-slate-200 dark:border-[#222E35] overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#222E35] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                New Discover Post
              </h3>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="p-1.5 rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto flex-1">
              <MentionAutocompleteInput
                multiline
                rows={4}
                maxLength={1500}
                value={composerCaption}
                onChange={setComposerCaption}
                currentUid={currentUser.uid}
                contacts={contacts}
                blockedUids={blockedUids}
                placeholder="Share an update, thought, or photo... (type @ to mention, # for tags)"
                className="w-full rounded-xl bg-slate-100 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] p-3 text-sm text-slate-900 dark:text-[#E9EDEF] placeholder-slate-400 dark:placeholder-[#8696A0] focus:outline-none focus:border-emerald-500 dark:focus:border-[#25D366]"
              />

              {composerPreviewUrl && (
                <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-[#222E35] bg-black">
                  {composerFile && composerFile.type.startsWith('video/') ? (
                    <video
                      src={composerPreviewUrl}
                      controls
                      preload="metadata"
                      className="w-full max-h-56 object-contain"
                    />
                  ) : (
                    <img
                      src={composerPreviewUrl}
                      alt="Preview"
                      className="w-full max-h-56 object-cover"
                    />
                  )}
                  {composerFile && (
                    <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/75 text-[10px] font-mono text-white">
                      {formatBytesCompact(composerFile.size)}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={composerSubmitting}
                    onClick={() => {
                      URL.revokeObjectURL(composerPreviewUrl);
                      setComposerPreviewUrl('');
                      setComposerFile(null);
                    }}
                    className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white disabled:opacity-40"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {composerUploadProgress && (
                <ResumableUploadProgressBar
                  progress={composerUploadProgress}
                  controller={composerUploadController}
                  onDismissError={() => setComposerUploadProgress(null)}
                />
              )}

              {composerTrack && (
                <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {composerTrack.albumArtUrl ? (
                      <img
                        src={composerTrack.albumArtUrl}
                        alt={composerTrack.trackName}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-lg object-cover shrink-0"
                      />
                    ) : (
                      <Music className="w-5 h-5 text-[#1DB954] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {composerTrack.trackName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                        {composerTrack.artistName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setComposerTrack(null)}
                    className="p-1 text-slate-500 dark:text-[#8696A0] hover:text-rose-500"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8696A0] mb-1">
                    Visibility
                  </label>
                  <select
                    value={composerVisibility}
                    onChange={(e) =>
                      setComposerVisibility(e.target.value === 'followers' ? 'followers' : 'public')
                    }
                    className="w-full rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] px-3 py-2 text-xs text-slate-900 dark:text-[#E9EDEF]"
                  >
                    <option value="public">Public (Explore)</option>
                    <option value="followers">Followers Only</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8696A0] mb-1">
                    Community (Optional)
                  </label>
                  <select
                    value={composerCommunityId}
                    onChange={(e) => setComposerCommunityId(e.target.value)}
                    className="w-full rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] px-3 py-2 text-xs text-slate-900 dark:text-[#E9EDEF]"
                  >
                    <option value="">None</option>
                    {visiblePublicCommunities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="px-4 py-3 safe-bottom-bar border-t border-slate-200 dark:border-[#222E35] bg-slate-50 dark:bg-[#0B141A] flex items-center justify-between gap-2 shrink-0">
              <input
                ref={postFileInputRef}
                type="file"
                accept="image/*,video/mp4,video/webm,video/quicktime,video/x-matroska,video/ogg,video/3gpp,video/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.currentTarget.value = '';
                  if (!f) return;
                  const isVid =
                    f.type.startsWith('video/') ||
                    /\.(mp4|m4v|webm|mov|mkv|ogv|ogg|3gp|3g2|avi|mpeg|mpg)$/i.test(f.name || '');
                  const validation = validateMediaUpload({
                    fileName: f.name,
                    mimeType: f.type,
                    sizeBytes: f.size,
                    category: isVid ? 'video_post' : 'photo',
                    maxSizeMbOverride: isVid ? maxVideoPostMb : MEDIA_UPLOAD_LIMITS_MB.PHOTO_MAX,
                    ownerUid: currentUser.uid,
                    currentAuthUid: currentUser.uid,
                  });
                  if (!validation.ok) {
                    setBannerError(validation.error || 'Selected media file is invalid.');
                    return;
                  }
                  setBannerError('');
                  if (composerPreviewUrl) URL.revokeObjectURL(composerPreviewUrl);
                  setComposerFile(f);
                  setComposerPreviewUrl(URL.createObjectURL(f));
                }}
                className="hidden"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={composerSubmitting}
                  onClick={() => postFileInputRef.current?.click()}
                  title={`Photos up to ${MEDIA_UPLOAD_LIMITS_MB.PHOTO_MAX} MB · Videos up to ${maxVideoPostMb} MB`}
                  className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-[#202C33] hover:bg-slate-300 dark:hover:bg-[#2A3942] text-xs font-medium text-slate-800 dark:text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-[#25D366]" />
                  Photo / Video
                </button>
                {moduleConfig.spotifyEnabled !== false && (
                  <button
                    type="button"
                    onClick={() => openSpotifyPicker((track) => setComposerTrack(track))}
                    className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-[#202C33] hover:bg-slate-300 dark:hover:bg-[#2A3942] text-xs font-medium text-slate-800 dark:text-[#E9EDEF] flex items-center gap-1.5"
                  >
                    <Music className="w-4 h-4 text-[#1DB954]" />
                    Spotify Track
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={
                  composerSubmitting ||
                  (!composerCaption.trim() && !composerFile && !composerTrack)
                }
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#25D366] dark:hover:bg-[#1FD060] text-xs font-bold text-white dark:text-[#0B141A] disabled:opacity-40 flex items-center gap-1.5"
              >
                {composerSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {composerSubmitting ? 'Publishing...' : 'Publish'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* COMMENTS MODAL */}
      {commentsPost && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-white dark:bg-[#111B21] sm:rounded-2xl rounded-t-2xl border border-slate-200 dark:border-[#222E35] overflow-hidden shadow-2xl flex flex-col max-h-[85dvh]">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#222E35] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                Comments on {commentsPost.authorName}&apos;s post
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCommentsPost(null);
                  setReplyTarget(null);
                }}
                className="p-1.5 rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {commentsLoading ? (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-[#8696A0]">
                  Loading comments...
                </div>
              ) : commentsPost.commentsDisabled && commentsList.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-[#8696A0] flex flex-col items-center gap-1.5">
                  <MessageSquareOff className="w-5 h-5" />
                  <span>Comments are turned off for this post.</span>
                </div>
              ) : commentsList.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-[#8696A0]">
                  No comments yet. Be the first to reply!
                </div>
              ) : (
                commentsList.map((c) => {
                  const canDeleteComment =
                    c.authorUid === currentUser.uid || commentsPost.authorUid === currentUser.uid;
                  return (
                    <div
                      key={c.id}
                      className={`flex items-start gap-2.5 ${c.parentCommentId ? 'ml-6' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setCommentsPost(null);
                          onOpenPublicProfile(c.authorUid, peopleMap.get(c.authorUid));
                        }}
                      >
                        <Avatar
                          name={c.authorName}
                          src={c.authorAvatarUrl}
                          color={c.authorAvatarColor}
                          size="xs"
                        />
                      </button>
                      <div className="flex-1 bg-slate-100 dark:bg-[#202C33] rounded-xl px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] flex items-center gap-1">
                            {c.authorName}
                            {Boolean(c.authorVerified || peerVerifiedMap?.[c.authorUid]) && (
                              <VerifiedBadge size="xs" />
                            )}
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-[#8696A0]">
                            {c.createdAtText}
                          </span>
                        </div>
                        {c.replyToAuthorName && (
                          <p className="text-[10px] text-emerald-600 dark:text-[#25D366] mt-0.5">
                            Replying to @{c.replyToAuthorName}
                          </p>
                        )}
                        <div className="text-xs text-slate-700 dark:text-[#D1D7DB] mt-1 whitespace-pre-wrap">
                          <RichDiscoverText
                            text={c.text}
                            onClickMention={(handle) => {
                              setCommentsPost(null);
                              void handleOpenMentionHandle(handle);
                            }}
                            onClickHashtag={(tag) => {
                              setCommentsPost(null);
                              setActiveHashtag(tag);
                            }}
                          />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => void handleLikeCommentItem(commentsPost.id, c)}
                              className={`inline-flex items-center gap-1 text-[10px] ${
                                c.isLiked
                                  ? 'text-rose-500 font-semibold'
                                  : 'text-slate-500 dark:text-[#8696A0] hover:text-rose-500'
                              }`}
                            >
                              <Heart className={`w-3 h-3 ${c.isLiked ? 'fill-current' : ''}`} />
                              {(c.likesCount || 0) > 0 && c.likesCount}
                            </button>
                            {!commentsPost.commentsDisabled && (
                              <button
                                type="button"
                                onClick={() =>
                                  setReplyTarget({
                                    commentId: c.parentCommentId || c.id,
                                    authorUid: c.authorUid,
                                    authorName: c.authorName,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-[#8696A0] hover:text-emerald-600 dark:hover:text-[#25D366]"
                              >
                                <Reply className="w-3 h-3" />
                                Reply
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {c.authorUid !== currentUser.uid && onReportComment && (
                              <button
                                type="button"
                                onClick={() => onReportComment(c, 'post', commentsPost.id)}
                                className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 dark:text-[#8696A0] hover:text-rose-500"
                              >
                                <Flag className="w-3 h-3" />
                                Report
                              </button>
                            )}
                            {canDeleteComment && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteCommentItem(commentsPost.id, c.id)}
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
                })
              )}
            </div>
            {replyTarget && (
              <div className="px-4 py-1.5 bg-slate-100 dark:bg-[#182229] border-t border-slate-200 dark:border-[#222E35] flex items-center justify-between text-[11px] text-emerald-600 dark:text-[#25D366]">
                <span>Replying to {replyTarget.authorName}</span>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  className="text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]"
                >
                  Cancel
                </button>
              </div>
            )}
            {commentsPost.commentsDisabled ? (
              <div className="p-3 safe-bottom-bar border-t border-slate-200 dark:border-[#222E35] bg-slate-50 dark:bg-[#0B141A] text-center text-xs text-slate-500 dark:text-[#8696A0]">
                Comments are disabled on this post.
              </div>
            ) : (
              <form
                onSubmit={handleSubmitComment}
                className="p-3 safe-bottom-bar border-t border-slate-200 dark:border-[#222E35] bg-slate-50 dark:bg-[#0B141A] flex items-center gap-2 shrink-0"
              >
                <MentionAutocompleteInput
                  value={newComment}
                  onChange={setNewComment}
                  currentUid={currentUser.uid}
                  contacts={contacts}
                  blockedUids={blockedUids}
                  maxLength={500}
                  dropdownPosition="top"
                  placeholder={
                    replyTarget
                      ? `Reply to ${replyTarget.authorName}...`
                      : 'Write a comment... (@ to mention)'
                  }
                  className="w-full rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] px-3.5 py-2 text-sm text-slate-900 dark:text-[#E9EDEF] placeholder-slate-400 dark:placeholder-[#8696A0] focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:focus:ring-[#25D366]"
                />
                <button
                  type="submit"
                  disabled={commentSaving || !newComment.trim()}
                  className="p-2.5 rounded-xl bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A] disabled:opacity-40 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* SHARE POST TO CHAT MODAL */}
      {sharePost && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[85dvh] flex flex-col bg-[#111B21] rounded-2xl border border-[#222E35] overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#E9EDEF]">Share Post to Chat</h3>
              <button
                type="button"
                onClick={() => setSharePost(null)}
                className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-[#222E35]">
              {conversations.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#8696A0]">
                  Start a chat first to share Discover posts with friends.
                </div>
              ) : (
                conversations.slice(0, 25).map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    disabled={sharingToChatId === conv.id}
                    onClick={() => handleSharePostToConversation(conv.id)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#202C33] text-left transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        name={conv.name}
                        src={conv.avatar}
                        color={conv.avatarColor}
                        isGroup={conv.isGroup}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#E9EDEF] truncate">{conv.name}</p>
                        <p className="text-xs text-[#8696A0] truncate">
                          {conv.isGroup ? 'Group chat' : conv.peerUsername || 'Direct chat'}
                        </p>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold">
                      {sharingToChatId === conv.id ? 'Sending...' : 'Send'}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREATE COMMUNITY MODAL */}
      {createComOpen && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateCommunity}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#111B21] rounded-2xl border border-[#222E35] shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#E9EDEF]">Create Public Community</h3>
              <button
                type="button"
                onClick={() => setCreateComOpen(false)}
                className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Community Name</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={comName}
                  onChange={(e) => setComName(e.target.value)}
                  placeholder="e.g. Nexus Builders Club"
                  className="w-full rounded-xl bg-[#0B141A] border border-[#222E35] px-3 py-2 text-sm text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Description</label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={comDesc}
                  onChange={(e) => setComDesc(e.target.value)}
                  placeholder="What is this community about?"
                  className="w-full rounded-xl bg-[#0B141A] border border-[#222E35] px-3 py-2 text-sm text-[#E9EDEF]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs text-[#8696A0] mb-1">Category</label>
                  <select
                    value={comCategory}
                    onChange={(e) => setComCategory(e.target.value)}
                    className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-xs text-[#E9EDEF]"
                  >
                    {COMMUNITY_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#8696A0] mb-1">Initial Group</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={comGroup}
                    onChange={(e) => setComGroup(e.target.value)}
                    className="w-full rounded-xl bg-[#0B141A] border border-[#222E35] px-3 py-2 text-xs text-[#E9EDEF]"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-[#E9EDEF]">Publicly discoverable community</span>
                <button
                  type="button"
                  onClick={() => setComIsPublic((v) => !v)}
                  className={`w-10 h-5 rounded-full p-0.5 transition-colors ${
                    comIsPublic ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                      comIsPublic ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
            <div className="px-4 py-3 border-t border-[#222E35] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateComOpen(false)}
                className="px-3.5 py-2 rounded-xl bg-[#202C33] text-xs font-medium text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingCom || !comName.trim()}
                className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-40"
              >
                {creatingCom ? 'Creating...' : 'Create Community'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* COMMUNITY MEMBERS & ADMIN CONTROLS MODAL */}
      {inspectCommunity && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111B21] rounded-2xl border border-[#222E35] overflow-hidden shadow-2xl flex flex-col max-h-[85dvh]">
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#E9EDEF] truncate">
                  {inspectCommunity.name}
                </h3>
                <p className="text-[11px] text-[#8696A0]">
                  {inspectCommunity.membersCount} members • {inspectCommunity.category || 'General'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectCommunity(null)}
                className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(inspectCommunity.createdBy === currentUser.uid ||
              inspectCommunity.adminIds?.includes(currentUser.uid)) && (
              <div className="px-4 py-2 border-b border-[#222E35] flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingComMode(false)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium ${
                    !editingComMode ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#8696A0]'
                  }`}
                >
                  Members
                </button>
                <button
                  type="button"
                  onClick={() => setEditingComMode(true)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium ${
                    editingComMode ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#8696A0]'
                  }`}
                >
                  Admin Settings
                </button>
              </div>
            )}

            {editingComMode ? (
              <div className="p-4 space-y-3 overflow-y-auto">
                <div>
                  <label className="block text-xs text-[#8696A0] mb-1">Community Name</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={editComName}
                    onChange={(e) => setEditComName(e.target.value)}
                    className="w-full rounded-xl bg-[#0B141A] border border-[#222E35] px-3 py-2 text-sm text-[#E9EDEF]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8696A0] mb-1">Description</label>
                  <textarea
                    rows={3}
                    maxLength={300}
                    value={editComDesc}
                    onChange={(e) => setEditComDesc(e.target.value)}
                    className="w-full rounded-xl bg-[#0B141A] border border-[#222E35] px-3 py-2 text-sm text-[#E9EDEF]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-[#8696A0] mb-1">Category</label>
                    <select
                      value={editComCategory}
                      onChange={(e) => setEditComCategory(e.target.value)}
                      className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-xs text-[#E9EDEF]"
                    >
                      {COMMUNITY_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col justify-end pb-1">
                    <label className="flex items-center justify-between text-xs text-[#E9EDEF]">
                      <span>Public</span>
                      <input
                        type="checkbox"
                        checked={editComPublic}
                        onChange={(e) => setEditComPublic(e.target.checked)}
                        className="accent-[#25D366] w-4 h-4"
                      />
                    </label>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingComMeta}
                  onClick={handleSaveCommunityMeta}
                  className="w-full py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
                >
                  {savingComMeta ? 'Saving...' : 'Save Community Settings'}
                </button>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto divide-y divide-[#222E35]">
                {membersLoading ? (
                  <div className="p-6 text-center text-xs text-[#8696A0]">Loading members...</div>
                ) : communityMembers.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#8696A0]">
                    No member profiles available.
                  </div>
                ) : (
                  communityMembers.map((member) => {
                    const isOwner = inspectCommunity.createdBy === member.uid;
                    const isAdminMember =
                      isOwner || Boolean(inspectCommunity.adminIds?.includes(member.uid));
                    const viewerIsAdmin =
                      inspectCommunity.createdBy === currentUser.uid ||
                      Boolean(inspectCommunity.adminIds?.includes(currentUser.uid));
                    return (
                      <div
                        key={member.uid}
                        className="px-4 py-3 flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setInspectCommunity(null);
                            onOpenPublicProfile(member.uid);
                          }}
                          className="flex items-center gap-3 min-w-0 text-left flex-1"
                        >
                          <Avatar
                            name={member.fullName}
                            src={member.avatarUrl}
                            color={member.avatarColor}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-medium text-[#E9EDEF] truncate">
                                {member.fullName}
                              </span>
                              {Boolean(member.verified || peerVerifiedMap?.[member.uid]) && (
                                <VerifiedBadge size="xs" />
                              )}
                              {isAdminMember && (
                                <span className="px-1.5 py-0.5 rounded bg-[#202C33] text-[10px] font-semibold text-[#25D366]">
                                  {isOwner ? 'Owner' : 'Admin'}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#8696A0] truncate">{member.username}</p>
                          </div>
                        </button>

                        {viewerIsAdmin && !isOwner && member.uid !== currentUser.uid && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await toggleCommunityAdminInFirestore(
                                  inspectCommunity.id,
                                  member.uid
                                );
                                setInspectCommunity((c) => {
                                  if (!c) return null;
                                  const curr = c.adminIds || [];
                                  const next = curr.includes(member.uid)
                                    ? curr.filter((x) => x !== member.uid)
                                    : [...curr, member.uid];
                                  return { ...c, adminIds: next };
                                });
                              }}
                              className="px-2 py-1 rounded-lg bg-[#202C33] text-[11px] text-[#E9EDEF] hover:text-[#25D366]"
                            >
                              {isAdminMember ? 'Demote' : 'Make Admin'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await kickCommunityMemberInFirestore(
                                  inspectCommunity.id,
                                  member.uid
                                );
                                setCommunityMembers((prev) =>
                                  prev.filter((m) => m.uid !== member.uid)
                                );
                              }}
                              className="p-1.5 rounded-lg bg-[#202C33] text-rose-400 hover:bg-rose-500/20"
                              title="Remove member"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SPOTIFY TRACK PICKER MODAL */}
      <SpotifyTrackPickerModal
        isOpen={spotifyPickerOpen}
        onClose={() => setSpotifyPickerOpen(false)}
        onSelectTrack={(track) => {
          spotifyPickerCbRef.current?.(track);
          spotifyPickerCbRef.current = null;
        }}
      />

      {/* DISCOVER ACTIVITY NOTIFICATIONS MODAL */}
      <DiscoverNotificationsModal
        isOpen={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        notifications={discoverNotifications}
        prefs={musicPrefs.discoverNotificationPrefs}
        onUpdatePrefs={async (patch: Partial<DiscoverNotificationPrefs>) => {
          const updated = await updateDiscoverNotificationPrefs(musicPrefs, patch);
          setMusicPrefs(updated);
        }}
        onOpenProfile={(uid) => {
          setNotificationsOpen(false);
          onOpenPublicProfile(uid, peopleMap.get(uid));
        }}
        onSelectNotification={(n) => {
          setNotificationsOpen(false);
          if (n.targetKind === 'video' && n.targetId) {
            setFocusVideoId(n.targetId);
            setSubTab('videos');
            return;
          }
          if (n.targetKind === 'post' && n.targetId) {
            void fetchDiscoverPostById(n.targetId, currentUser.uid).then((found) => {
              if (found) setDetailPost(found);
              else if (n.actorUid) onOpenPublicProfile(n.actorUid, peopleMap.get(n.actorUid));
            });
            return;
          }
          if (n.actorUid) {
            onOpenPublicProfile(n.actorUid, peopleMap.get(n.actorUid));
          }
        }}
      />

      {/* POST DETAIL VIEWER MODAL */}
      <DiscoverPostDetailModal
        post={detailPost}
        currentUser={currentUser}
        contacts={contacts}
        blockedUids={blockedUids}
        isFollowingAuthor={
          detailPost ? myAcceptedFollowingUids.has(detailPost.authorUid) : false
        }
        onClose={() => setDetailPost(null)}
        onToggleLike={(p) => void handleLikePost(p)}
        onToggleSave={(p) => void handleToggleSavePost(p)}
        onToggleRepost={(p) => void handleRepostPost(p)}
        onShareToChat={(p) => setSharePost(p)}
        onCopyLink={(p) => void handleCopyPostLink(p)}
        onOpenOptions={(p) => setOptionsPost(p)}
        onOpenProfileUid={(uid) => {
          setDetailPost(null);
          onOpenPublicProfile(uid, peopleMap.get(uid));
        }}
        onOpenProfileHandle={(handle) => void handleOpenMentionHandle(handle)}
        onClickHashtag={(tag) => setActiveHashtag(tag)}
        onFollowAuthor={(authorUid) => {
          const prof = peopleMap.get(authorUid);
          if (prof) void handleToggleFollow(prof);
        }}
        onUpdatePostCounts={(postId, patch) => {
          setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)));
          setDetailPost((prev) => (prev && prev.id === postId ? { ...prev, ...patch } : prev));
        }}
        onReportComment={(comment, postId) => {
          onReportComment?.(comment, 'post', postId);
        }}
      />

      {/* THREE-DOT OPTIONS MENU FOR POSTS */}
      <DiscoverOptionsMenu
        target={
          optionsPost
            ? {
                kind: 'post',
                id: optionsPost.id,
                authorUid: optionsPost.authorUid,
                authorName: optionsPost.authorName,
                authorUsername: optionsPost.authorUsername,
                caption: optionsPost.caption,
                visibility: optionsPost.visibility,
                tags: optionsPost.tags || [],
                isSaved: Boolean(optionsPost.isSaved),
                commentsDisabled: Boolean(optionsPost.commentsDisabled),
              }
            : null
        }
        currentUid={currentUser.uid}
        isMutedAuthor={
          optionsPost ? userPrefs.mutedUids.includes(optionsPost.authorUid) : false
        }
        isBlockedAuthor={optionsPost ? blockedUids.has(optionsPost.authorUid) : false}
        onClose={() => setOptionsPost(null)}
        onToggleSave={() => {
          if (optionsPost) void handleToggleSavePost(optionsPost);
        }}
        onCopyLink={() => {
          if (optionsPost) void handleCopyPostLink(optionsPost);
        }}
        onShareToChat={() => {
          if (optionsPost) setSharePost(optionsPost);
        }}
        onHide={() => {
          if (optionsPost) void handleHidePost(optionsPost);
        }}
        onNotInterested={() => {
          if (optionsPost) void handleNotInterestedPost(optionsPost);
        }}
        onToggleMuteAuthor={() => {
          if (optionsPost) {
            void handleToggleMuteAuthor(optionsPost.authorUid, optionsPost.authorUsername);
          }
        }}
        onBlockAuthor={() => {
          if (optionsPost) {
            void handleBlockDiscoverAuthor(optionsPost.authorUid, optionsPost.authorName);
          }
        }}
        onReport={() => {
          if (optionsPost) onReportPost(optionsPost);
        }}
        onOpenEdit={
          optionsPost && optionsPost.authorUid === currentUser.uid
            ? () => setEditingPost(optionsPost)
            : undefined
        }
        onToggleCommentsDisabled={
          optionsPost && optionsPost.authorUid === currentUser.uid
            ? () =>
                void handleUpdateOwnPost(optionsPost, {
                  commentsDisabled: !optionsPost.commentsDisabled,
                })
            : undefined
        }
        onDelete={
          optionsPost && optionsPost.authorUid === currentUser.uid
            ? () => void handleDeleteOwnPost(optionsPost)
            : undefined
        }
      />

      {/* EDIT POST MODAL */}
      <EditDiscoverContentModal
        open={Boolean(editingPost)}
        kind="post"
        initialCaption={editingPost?.caption || ''}
        initialVisibility={editingPost?.visibility || 'public'}
        initialCommentsDisabled={Boolean(editingPost?.commentsDisabled)}
        currentUid={currentUser.uid}
        contacts={contacts}
        blockedUids={blockedUids}
        onClose={() => setEditingPost(null)}
        onSave={async (patch) => {
          if (!editingPost) return;
          await handleUpdateOwnPost(editingPost, {
            caption: patch.caption,
            visibility: patch.visibility,
            commentsDisabled: patch.commentsDisabled,
          });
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
