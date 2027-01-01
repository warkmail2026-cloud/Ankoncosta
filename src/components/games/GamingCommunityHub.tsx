import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  Ban,
  Bell,
  Calendar,
  Check,
  Copy,
  Crown,
  Edit3,
  EyeOff,
  Flag,
  Globe,
  Hash,
  Heart,
  Image as ImageIcon,
  KeyRound,
  Lock,
  Megaphone,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  PhoneOff,
  Plus,
  Search,
  Send,
  Shield,
  Sparkles,
  Trophy,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  DynamicGameDefinition,
  GamingChannelMessage,
  GamingComment,
  GamingCommunity,
  GamingCommunityMember,
  GamingFriendshipRecord,
  GamingNotification,
  GamingPost,
  GamingProfile,
  GamingServer,
  GamingServerChannel,
  GamingServerMember,
  GamingTeam,
  GamingTeamMember,
  GamingUserBlockMute,
} from '../../types';
import { GAMES_CATALOG } from '../../data/gamesCatalog';
import {
  addCommunityAnnouncement,
  addCommunityEvent,
  addGamingComment,
  createGamingCommunity,
  createGamingPost,
  createGamingServer,
  createGamingTeam,
  createServerChannel,
  ensureGamingProfile,
  inviteToGamingTeam,
  joinCommunityByShareCode,
  joinGamingCommunity,
  joinGamingServer,
  manageCommunityMember,
  markNotificationRead,
  moderateServerMember,
  removeTeamMember,
  respondGamingFriendRequest,
  respondTeamInvite,
  sendGamingFriendRequest,
  sendServerChannelMessage,
  setVoiceChannelPresence,
  submitGamingReport,
  subscribeChannelMessages,
  subscribeCommunityMembers,
  subscribeFollowing,
  subscribeGamingCommunities,
  subscribeGamingFriendships,
  subscribeGamingPosts,
  subscribeGamingProfiles,
  subscribeGamingServers,
  subscribeGamingTeams,
  subscribeMyBlockMute,
  subscribeMyNotifications,
  subscribePostComments,
  subscribeServerChannels,
  subscribeServerMembers,
  subscribeTeamMembers,
  toggleBlockOrMuteGamingUser,
  toggleChannelMessageReaction,
  toggleFollowPlayer,
  toggleLikeGamingPost,
  updateGamingProfile,
  updateServerPresence,
  updateTeamMemberRole,
  uploadCommunityAsset,
} from '../../services/gamingCommunityService';
import { triggerDrawWinToast } from '../../motion/MotionContext';

interface GamingCommunityHubProps {
  currentUid: string;
  currentName: string;
  currentAvatar?: string;
  dynamicGames: DynamicGameDefinition[];
  initialInspectUid?: string;
  initialTab?: CommTab;
  activeTabOverride?: CommTab;
  allowedTabs?: CommTab[];
}

export type CommTab = 'feed' | 'servers' | 'communities' | 'teams' | 'profile';

export const GamingCommunityHub: React.FC<GamingCommunityHubProps> = ({
  currentUid,
  currentName,
  currentAvatar,
  dynamicGames,
  initialInspectUid,
  initialTab,
  activeTabOverride,
  allowedTabs,
}) => {
  const [tab, setTab] = useState<CommTab>(
    activeTabOverride || initialTab || (initialInspectUid ? 'profile' : 'feed')
  );

  useEffect(() => {
    if (activeTabOverride) {
      setTab(activeTabOverride);
    }
  }, [activeTabOverride]);

  const [errorMsg, setErrorMsg] = useState('');
  const [searchPlayers, setSearchPlayers] = useState('');

  // Profiles, Social & Safety state
  const [profiles, setProfiles] = useState<GamingProfile[]>([]);
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());
  const [friendships, setFriendships] = useState<GamingFriendshipRecord[]>([]);
  const [blockMute, setBlockMute] = useState<GamingUserBlockMute>({
    uid: currentUid,
    blockedUids: [],
    mutedUids: [],
    updatedAtMs: 0,
  });
  const [notifications, setNotifications] = useState<GamingNotification[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);
  const [showSafetyModal, setShowSafetyModal] = useState(false);

  // Inspect & Edit Profile
  const [inspectUid, setInspectUid] = useState<string>(initialInspectUid || currentUid);
  const [editingProfile, setEditingProfile] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editFavGames, setEditFavGames] = useState<string[]>([]);

  // Feed state
  const [posts, setPosts] = useState<GamingPost[]>([]);
  const [postType, setPostType] = useState<GamingPost['postType']>('update');
  const [postContent, setPostContent] = useState('');
  const [postImageUrl, setPostImageUrl] = useState('');
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [comments, setComments] = useState<GamingComment[]>([]);
  const [commentInput, setCommentInput] = useState('');

  // Teams state
  const [teams, setTeams] = useState<GamingTeam[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [teamMembers, setTeamMembers] = useState<GamingTeamMember[]>([]);
  const [showCreateTeam, setShowCreateTeam] = useState(false);
  const [teamName, setTeamName] = useState('');
  const [teamTag, setTeamTag] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [teamLogoUrl, setTeamLogoUrl] = useState('');
  const [invitePlayerUid, setInvitePlayerUid] = useState('');

  // Communities state
  const [communities, setCommunities] = useState<GamingCommunity[]>([]);
  const [selectedCommId, setSelectedCommId] = useState<string>('');
  const [commMembers, setCommMembers] = useState<GamingCommunityMember[]>([]);
  const [showCreateComm, setShowCreateComm] = useState(false);
  const [commName, setCommName] = useState('');
  const [commDesc, setCommDesc] = useState('');
  const [commPrivacy, setCommPrivacy] = useState<'public' | 'private' | 'invite_only'>('public');
  const [commJoinInput, setCommJoinInput] = useState('');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [evtTitle, setEvtTitle] = useState('');
  const [evtDateStr, setEvtDateStr] = useState('');

  // Discord-style Servers state
  const [servers, setServers] = useState<GamingServer[]>([]);
  const [selectedServerId, setSelectedServerId] = useState<string>('');
  const [channels, setChannels] = useState<GamingServerChannel[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const [serverMembers, setServerMembers] = useState<GamingServerMember[]>([]);
  const [channelMessages, setChannelMessages] = useState<GamingChannelMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [chatAttachmentUrl, setChatAttachmentUrl] = useState('');
  const [chatAttachmentType, setChatAttachmentType] = useState<'image' | 'file' | undefined>(undefined);
  const [chatAttachmentName, setChatAttachmentName] = useState('');
  const [showMobileChannels, setShowMobileChannels] = useState(true);
  const [showServerMembers, setShowServerMembers] = useState(false);
  const [showCreateServer, setShowCreateServer] = useState(false);
  const [srvName, setSrvName] = useState('');
  const [srvDesc, setSrvDesc] = useState('');
  const [srvPublic, setSrvPublic] = useState(true);
  const [srvJoinInput, setSrvJoinInput] = useState('');
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelType, setNewChannelType] = useState<'text' | 'announcement' | 'voice'>('text');
  const [voiceMuted, setVoiceMuted] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Report modal
  const [reportTarget, setReportTarget] = useState<{
    targetType: 'post' | 'comment' | 'message' | 'community' | 'team' | 'server' | 'user';
    targetId: string;
    targetTitle?: string;
    targetOwnerUid?: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState('');

  useEffect(() => {
    if (initialInspectUid) {
      setInspectUid(initialInspectUid);
      setTab('profile');
    }
  }, [initialInspectUid]);

  useEffect(() => {
    if (!currentUid) return;
    void ensureGamingProfile({
      uid: currentUid,
      displayName: currentName,
      avatarUrl: currentAvatar,
    }).catch(() => {});
  }, [currentUid, currentName, currentAvatar]);

  useEffect(() => {
    const u1 = subscribeGamingProfiles(setProfiles, false);
    const u2 = subscribeFollowing(currentUid, setFollowingSet);
    const u3 = subscribeGamingFriendships(currentUid, setFriendships);
    const u4 = subscribeMyBlockMute(currentUid, setBlockMute);
    const u5 = subscribeMyNotifications(currentUid, setNotifications);
    const u6 = subscribeGamingPosts(setPosts);
    const u7 = subscribeGamingTeams(setTeams, false);
    const u8 = subscribeGamingCommunities(currentUid, false, setCommunities);
    const u9 = subscribeGamingServers(currentUid, false, setServers);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
      u8();
      u9();
    };
  }, [currentUid]);

  useEffect(() => {
    if (!openCommentsPostId) {
      setComments([]);
      return;
    }
    return subscribePostComments(openCommentsPostId, setComments);
  }, [openCommentsPostId]);

  useEffect(() => {
    if (!selectedTeamId && teams.length > 0) setSelectedTeamId(teams[0].id);
  }, [teams, selectedTeamId]);

  useEffect(() => {
    if (!selectedTeamId) {
      setTeamMembers([]);
      return;
    }
    return subscribeTeamMembers(selectedTeamId, setTeamMembers);
  }, [selectedTeamId]);

  useEffect(() => {
    if (!selectedCommId && communities.length > 0) setSelectedCommId(communities[0].id);
  }, [communities, selectedCommId]);

  useEffect(() => {
    if (!selectedCommId) {
      setCommMembers([]);
      return;
    }
    return subscribeCommunityMembers(selectedCommId, setCommMembers);
  }, [selectedCommId]);

  useEffect(() => {
    if (!selectedServerId && servers.length > 0) setSelectedServerId(servers[0].id);
  }, [servers, selectedServerId]);

  useEffect(() => {
    if (!selectedServerId) {
      setChannels([]);
      setServerMembers([]);
      return;
    }
    void updateServerPresence(selectedServerId, currentUid, true);
    const uc = subscribeServerChannels(selectedServerId, (list) => {
      setChannels(list);
      if (list.length > 0 && !list.some((c) => c.id === selectedChannelId)) {
        const def = list.find((c) => c.type === 'text') || list[0];
        setSelectedChannelId(def.id);
      }
    });
    const um = subscribeServerMembers(selectedServerId, setServerMembers);
    return () => {
      uc();
      um();
      void updateServerPresence(selectedServerId, currentUid, false);
    };
  }, [selectedServerId, currentUid]);

  useEffect(() => {
    if (!selectedServerId || !selectedChannelId) {
      setChannelMessages([]);
      return;
    }
    return subscribeChannelMessages(selectedServerId, selectedChannelId, (msgs) => {
      setChannelMessages(msgs);
      window.setTimeout(() => {
        if (chatScrollRef.current) {
          chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
        }
      }, 60);
    });
  }, [selectedServerId, selectedChannelId]);

  const hiddenUids = useMemo(
    () => new Set([...(blockMute.blockedUids || []), ...(blockMute.mutedUids || [])]),
    [blockMute]
  );

  const visiblePosts = useMemo(
    () => posts.filter((p) => !hiddenUids.has(p.authorUid)),
    [posts, hiddenUids]
  );

  const myProfile = useMemo(
    () => profiles.find((p) => p.uid === currentUid) || null,
    [profiles, currentUid]
  );

  const inspectedProfile = useMemo(
    () => profiles.find((p) => p.uid === inspectUid) || myProfile,
    [profiles, inspectUid, myProfile]
  );

  const activeTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) || null,
    [teams, selectedTeamId]
  );

  const activeCommunity = useMemo(
    () => communities.find((c) => c.id === selectedCommId) || null,
    [communities, selectedCommId]
  );

  const activeServer = useMemo(
    () => servers.find((s) => s.id === selectedServerId) || null,
    [servers, selectedServerId]
  );

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) || null,
    [channels, selectedChannelId]
  );

  const myServerMember = useMemo(
    () => serverMembers.find((m) => m.uid === currentUid) || null,
    [serverMembers, currentUid]
  );

  const myCommMember = useMemo(
    () => commMembers.find((m) => m.uid === currentUid) || null,
    [commMembers, currentUid]
  );

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const allGameChoices = useMemo(() => {
    const dyn = dynamicGames.map((d) => ({ id: d.id, name: d.name }));
    const built = GAMES_CATALOG.map((g) => ({ id: g.id, name: g.name }));
    return [...dyn, ...built];
  }, [dynamicGames]);

  const getFriendStatus = (otherUid: string): GamingFriendshipRecord | undefined =>
    friendships.find((f) => f.memberUids.includes(otherUid));

  const renderMentionsText = (txt: string) => {
    const parts = txt.split(/(@[a-zA-Z0-9_]+)/g);
    return parts.map((seg, idx) =>
      seg.startsWith('@') ? (
        <span key={idx} className="text-sky-300 font-bold bg-sky-500/15 px-1 rounded">
          {seg}
        </span>
      ) : (
        <React.Fragment key={idx}>{seg}</React.Fragment>
      )
    );
  };

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      {/* Top Community Navigation */}
      <div className="p-3 rounded-2xl bg-[#182229] border border-[#2A3942] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {[
            { id: 'feed', label: 'Social Feed', icon: Sparkles },
            { id: 'servers', label: 'Servers', icon: Hash },
            { id: 'communities', label: 'Communities', icon: Globe },
            { id: 'teams', label: 'Gaming Groups & Teams', icon: Shield },
            { id: 'profile', label: 'Players & Profile', icon: Users },
          ]
            .filter((item) => !allowedTabs || allowedTabs.includes(item.id as CommTab))
            .map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id as CommTab);
                  setErrorMsg('');
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                  tab === item.id
                    ? 'bg-emerald-500 text-[#052E1E]'
                    : 'bg-[#0B141A] text-slate-300 border border-[#2A3942] hover:border-emerald-500/40'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSafetyModal(true)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-slate-300 hover:text-white inline-flex items-center gap-1"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Blocked / Muted</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNotifs(!showNotifs)}
            className="relative min-h-[36px] min-w-[36px] px-2.5 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-slate-200 hover:text-white inline-flex items-center justify-center"
            aria-label="Community notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-[9px] font-black text-white flex items-center justify-center">
                {unreadNotifCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Notifications Dropdown Panel */}
      {showNotifs && (
        <div className="p-3.5 rounded-2xl bg-[#182229] border border-emerald-500/40 space-y-2 max-w-md ml-auto">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-white">Community Notifications</h4>
            <button type="button" onClick={() => setShowNotifs(false)} className="text-slate-400">
              <X className="w-4 h-4" />
            </button>
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">You&apos;re all caught up!</p>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void markNotificationRead(n.id)}
                  className={`w-full text-left p-2.5 rounded-xl border text-xs ${
                    n.read
                      ? 'bg-[#0B141A] border-[#2A3942] text-slate-400'
                      : 'bg-emerald-500/10 border-emerald-500/35 text-white'
                  }`}
                >
                  <p className="font-bold">{n.title}</p>
                  <p className="text-[11px] opacity-85">{n.body}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* === TAB 1: SOCIAL FEED === */}
      {tab === 'feed' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            {/* Composer */}
            <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'update', label: 'Status Update' },
                  { id: 'recruitment', label: 'Squad Recruitment' },
                  { id: 'achievement', label: 'Achievement' },
                  { id: 'tournament_result', label: 'Match Result' },
                ].map((pt) => (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => setPostType(pt.id as GamingPost['postType'])}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                      postType === pt.id
                        ? 'bg-emerald-500 text-[#052E1E]'
                        : 'bg-[#0B141A] text-slate-300 border border-[#2A3942]'
                    }`}
                  >
                    {pt.label}
                  </button>
                ))}
              </div>
              <textarea
                rows={3}
                value={postContent}
                onChange={(e) => setPostContent(e.target.value)}
                placeholder="Share a win, recruit teammates (@username), or celebrate a milestone..."
                className="w-full px-3 py-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400"
              />
              {postImageUrl && (
                <div className="relative inline-block">
                  <img src={postImageUrl} alt="Preview" className="max-h-36 rounded-xl border border-[#2A3942]" />
                  <button
                    type="button"
                    onClick={() => setPostImageUrl('')}
                    className="absolute top-1 right-1 p-1 rounded-full bg-black/70 text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-slate-300 hover:text-white">
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-400" /> Add Screenshot
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const url = await uploadCommunityAsset('gaming_profiles', currentUid, currentUid, f);
                        setPostImageUrl(url);
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Image upload failed.');
                      }
                    }}
                  />
                </label>

                <button
                  type="button"
                  disabled={!postContent.trim()}
                  onClick={async () => {
                    try {
                      const mentions = Array.from(postContent.matchAll(/@([a-zA-Z0-9_]+)/g)).map((m) => m[1]);
                      await createGamingPost({
                        authorUid: currentUid,
                        authorName: myProfile?.displayName || currentName,
                        authorAvatar: myProfile?.avatarUrl || currentAvatar,
                        postType,
                        content: postContent.trim(),
                        imageUrl: postImageUrl || undefined,
                        mentions,
                      });
                      setPostContent('');
                      setPostImageUrl('');
                      triggerDrawWinToast('Posted to Gaming Feed!');
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Could not publish post.');
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-black disabled:opacity-45"
                >
                  Publish Post
                </button>
              </div>
            </div>

            {/* Feed Stream */}
            {visiblePosts.length === 0 ? (
              <div className="p-8 rounded-2xl bg-[#182229] border border-[#2A3942] text-center text-xs text-slate-400">
                No gaming posts yet. Be the first to post an update or squad callout!
              </div>
            ) : (
              visiblePosts.map((post) => {
                const isLiked = Boolean(post.likedByUids?.[currentUid]);
                const showingComments = openCommentsPostId === post.id;
                return (
                  <div
                    key={post.id}
                    className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setInspectUid(post.authorUid);
                          setTab('profile');
                        }}
                        className="flex items-center gap-2.5 text-left"
                      >
                        <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-xs flex items-center justify-center overflow-hidden border border-emerald-500/30">
                          {post.authorAvatar ? (
                            <img src={post.authorAvatar} alt="" className="w-full h-full object-cover" />
                          ) : (
                            post.authorName.charAt(0).toUpperCase()
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-white hover:text-emerald-300">
                            {post.authorName}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {new Date(post.createdAtMs).toLocaleString()} ·{' '}
                            <span className="uppercase text-amber-300 font-bold">
                              {post.postType.replace('_', ' ')}
                            </span>
                          </p>
                        </div>
                      </button>

                      {post.authorUid !== currentUid && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setReportTarget({
                                targetType: 'post',
                                targetId: post.id,
                                targetTitle: post.content.slice(0, 40),
                                targetOwnerUid: post.authorUid,
                              })
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300"
                            title="Report post"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleBlockOrMuteGamingUser(currentUid, post.authorUid, 'mute')}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-300"
                            title="Mute player"
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="text-xs text-slate-100 whitespace-pre-wrap leading-relaxed">
                      {renderMentionsText(post.content)}
                    </p>

                    {post.imageUrl && (
                      <img
                        src={post.imageUrl}
                        alt="Post attachment"
                        className="w-full max-h-72 object-cover rounded-xl border border-[#2A3942]"
                      />
                    )}

                    <div className="flex items-center gap-3 pt-2 border-t border-white/5 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          void toggleLikeGamingPost(post.id, currentUid, myProfile?.displayName || currentName)
                        }
                        className={`inline-flex items-center gap-1 font-bold ${
                          isLiked ? 'text-rose-400' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${isLiked ? 'fill-rose-400' : ''}`} />
                        {post.likesCount}
                      </button>

                      <button
                        type="button"
                        onClick={() => setOpenCommentsPostId(showingComments ? null : post.id)}
                        className="inline-flex items-center gap-1 font-bold text-slate-400 hover:text-white"
                      >
                        <MessageSquare className="w-4 h-4" />
                        {post.commentsCount} Comments
                      </button>
                    </div>

                    {showingComments && (
                      <div className="pt-2 border-t border-white/5 space-y-2">
                        <div className="space-y-1.5 max-h-48 overflow-y-auto">
                          {comments.map((c) => (
                            <div key={c.id} className="p-2 rounded-xl bg-[#0B141A] text-xs">
                              <span className="font-bold text-emerald-300 mr-1.5">{c.authorName}:</span>
                              <span className="text-slate-200">{renderMentionsText(c.content)}</span>
                            </div>
                          ))}
                        </div>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={commentInput}
                            onChange={(e) => setCommentInput(e.target.value)}
                            placeholder="Write a reply..."
                            className="flex-1 px-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
                          />
                          <button
                            type="button"
                            disabled={!commentInput.trim()}
                            onClick={async () => {
                              await addGamingComment({
                                postId: post.id,
                                authorUid: currentUid,
                                authorName: myProfile?.displayName || currentName,
                                authorAvatar: myProfile?.avatarUrl || currentAvatar,
                                content: commentInput.trim(),
                              });
                              setCommentInput('');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-bold disabled:opacity-45"
                          >
                            Reply
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right Rail: Quick Featured Communities & Teams */}
          <div className="space-y-3">
            <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Active Gaming Servers
              </h4>
              {servers.slice(0, 4).map((srv) => (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => {
                    setSelectedServerId(srv.id);
                    setTab('servers');
                  }}
                  className="w-full p-2.5 rounded-xl bg-[#0B141A] hover:bg-[#202C33] border border-[#2A3942] flex items-center justify-between text-xs text-left"
                >
                  <span className="font-bold text-white truncate">{srv.name}</span>
                  <span className="text-[10px] text-emerald-300 shrink-0">{srv.memberCount} mem</span>
                </button>
              ))}
            </div>

            <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Featured Gaming Teams
              </h4>
              {teams.slice(0, 4).map((tm) => (
                <button
                  key={tm.id}
                  type="button"
                  onClick={() => {
                    setSelectedTeamId(tm.id);
                    setTab('teams');
                  }}
                  className="w-full p-2.5 rounded-xl bg-[#0B141A] hover:bg-[#202C33] border border-[#2A3942] flex items-center justify-between text-xs text-left"
                >
                  <span className="font-bold text-white truncate">
                    [{tm.tag}] {tm.name}
                  </span>
                  <span className="text-[10px] text-amber-300 shrink-0">{tm.memberCount}p</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* === TAB 2: DISCORD-STYLE GAMING SERVERS === */}
      {tab === 'servers' && (
        <div className="space-y-3">
          {/* Server Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-[#182229] border border-[#2A3942]">
            <div className="flex items-center gap-2 flex-1 min-w-[200px] max-w-sm">
              <input
                type="text"
                value={srvJoinInput}
                onChange={(e) => setSrvJoinInput(e.target.value)}
                placeholder="Paste Server Invite Code..."
                className="flex-1 px-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white font-mono"
              />
              <button
                type="button"
                disabled={!srvJoinInput.trim()}
                onClick={async () => {
                  try {
                    const srv = await joinGamingServer({
                      inviteCode: srvJoinInput.trim(),
                      uid: currentUid,
                      username: myProfile?.displayName || currentName,
                      avatarUrl: myProfile?.avatarUrl || currentAvatar,
                    });
                    setSelectedServerId(srv.id);
                    setSrvJoinInput('');
                    triggerDrawWinToast(`Joined server "${srv.name}"!`);
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Unable to join server.');
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-black disabled:opacity-45"
              >
                Join
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateServer(true)}
              className="px-3.5 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black inline-flex items-center gap-1"
            >
              <Plus className="w-4 h-4" /> Create Server
            </button>
          </div>

          <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] overflow-hidden flex flex-col md:flex-row min-h-[540px]">
            {/* Server Icon Rail */}
            <div className="md:w-16 bg-[#0B141A] border-b md:border-b-0 md:border-r border-[#2A3942] p-2 flex md:flex-col items-center gap-2 overflow-x-auto">
              {servers.map((srv) => (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => setSelectedServerId(srv.id)}
                  title={srv.name}
                  className={`w-11 h-11 rounded-2xl shrink-0 font-black text-xs flex items-center justify-center overflow-hidden border transition-all ${
                    selectedServerId === srv.id
                      ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200 rounded-xl'
                      : 'border-[#2A3942] bg-[#182229] text-slate-300 hover:rounded-xl'
                  }`}
                >
                  {srv.iconUrl ? (
                    <img src={srv.iconUrl} alt={srv.name} className="w-full h-full object-cover" />
                  ) : (
                    srv.name.slice(0, 2).toUpperCase()
                  )}
                </button>
              ))}
            </div>

            {/* Channel Sidebar */}
            {activeServer && (
              <div
                className={`${
                  showMobileChannels ? 'flex' : 'hidden'
                } md:flex md:w-56 flex-col bg-[#182229] border-b md:border-b-0 md:border-r border-[#2A3942] shrink-0`}
              >
                <div className="p-3 border-b border-[#2A3942] space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <h3 className="text-xs font-black text-white truncate">{activeServer.name}</h3>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeServer.inviteCode);
                        triggerDrawWinToast('Server invite code copied!');
                      }}
                      className="p-1 text-slate-400 hover:text-emerald-300"
                      title="Copy invite code"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-400 truncate">
                    {activeServer.memberCount} members · Invite: {activeServer.inviteCode.split(':')[1] || activeServer.inviteCode}
                  </p>
                </div>

                {!myServerMember && (
                  <div className="p-2.5 bg-emerald-500/10 border-b border-emerald-500/30">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await joinGamingServer({
                            serverId: activeServer.id,
                            uid: currentUid,
                            username: myProfile?.displayName || currentName,
                            avatarUrl: myProfile?.avatarUrl || currentAvatar,
                          });
                          triggerDrawWinToast(`Joined ${activeServer.name}!`);
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Unable to join.');
                        }
                      }}
                      className="w-full py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black"
                    >
                      Join Server to Chat
                    </button>
                  </div>
                )}

                <div className="p-2 space-y-1 flex-1 overflow-y-auto">
                  {channels.map((ch) => {
                    const isVoice = ch.type === 'voice';
                    const isAnn = ch.type === 'announcement';
                    const voiceUsers = Object.values(ch.voiceParticipants || {});
                    return (
                      <div key={ch.id} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedChannelId(ch.id);
                            setShowMobileChannels(false);
                          }}
                          className={`w-full px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-1.5 ${
                            selectedChannelId === ch.id
                              ? 'bg-[#202C33] text-white'
                              : 'text-slate-400 hover:bg-[#202C33]/50 hover:text-slate-200'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            {isVoice ? (
                              <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : isAnn ? (
                              <Megaphone className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            ) : (
                              <Hash className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span className="truncate">{ch.name}</span>
                          </span>
                          {isVoice && voiceUsers.length > 0 && (
                            <span className="text-[10px] text-emerald-300 font-bold">{voiceUsers.length}</span>
                          )}
                        </button>
                        {isVoice && voiceUsers.length > 0 && (
                          <div className="pl-6 space-y-0.5">
                            {voiceUsers.map((vu) => (
                              <div key={vu.uid} className="text-[10px] text-slate-300 flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                <span className="truncate">{vu.username}</span>
                                {vu.muted && <MicOff className="w-2.5 h-2.5 text-rose-400" />}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {(myServerMember?.role === 'owner' ||
                    myServerMember?.role === 'admin' ||
                    myServerMember?.role === 'moderator') && (
                    <div className="pt-2 mt-2 border-t border-white/5 space-y-1.5">
                      <p className="text-[10px] font-bold text-slate-400 uppercase px-1">Add Channel</p>
                      <input
                        type="text"
                        value={newChannelName}
                        onChange={(e) => setNewChannelName(e.target.value)}
                        placeholder="channel-name"
                        className="w-full px-2 py-1 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-white"
                      />
                      <div className="flex gap-1">
                        <select
                          value={newChannelType}
                          onChange={(e) => setNewChannelType(e.target.value as 'text' | 'announcement' | 'voice')}
                          className="flex-1 px-1.5 py-1 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[10px] text-white"
                        >
                          <option value="text">Text</option>
                          <option value="voice">Voice</option>
                          <option value="announcement">News</option>
                        </select>
                        <button
                          type="button"
                          disabled={!newChannelName.trim()}
                          onClick={async () => {
                            await createServerChannel({
                              serverId: activeServer.id,
                              name: newChannelName,
                              type: newChannelType,
                              category:
                                newChannelType === 'voice'
                                  ? 'voice'
                                  : newChannelType === 'announcement'
                                    ? 'announcements'
                                    : 'general',
                            });
                            setNewChannelName('');
                          }}
                          className="px-2 py-1 rounded-lg bg-emerald-500 text-[#052E1E] text-[10px] font-black disabled:opacity-45"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Main Channel Chat / Voice Stage */}
            <div className="flex-1 flex flex-col min-w-0 bg-[#0B141A]">
              {activeServer && activeChannel ? (
                <>
                  <div className="px-4 py-2.5 bg-[#182229] border-b border-[#2A3942] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => setShowMobileChannels(!showMobileChannels)}
                        className="md:hidden px-2 py-1 rounded-lg bg-[#0B141A] text-[11px] font-bold text-slate-300"
                      >
                        Channels
                      </button>
                      <span className="text-xs font-black text-white truncate">
                        {activeChannel.type === 'voice' ? '🔊' : '#'} {activeChannel.name}
                      </span>
                      {activeChannel.topic && (
                        <span className="hidden sm:inline text-[11px] text-slate-400 truncate">
                          — {activeChannel.topic}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowServerMembers(!showServerMembers)}
                      className="px-2.5 py-1 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] font-bold text-slate-300 inline-flex items-center gap-1 shrink-0"
                    >
                      <Users className="w-3.5 h-3.5 text-emerald-400" /> {serverMembers.length}
                    </button>
                  </div>

                  {activeChannel.type === 'voice' ? (
                    <div className="flex-1 p-6 flex flex-col items-center justify-center space-y-4 text-center">
                      <Volume2 className="w-12 h-12 text-emerald-400" />
                      <div>
                        <h4 className="text-base font-black text-white">{activeChannel.name}</h4>
                        <p className="text-xs text-slate-400">
                          Squad Voice Lobby · Active connected participants
                        </p>
                      </div>
                      <div className="flex flex-wrap justify-center gap-2.5 max-w-md">
                        {Object.values(activeChannel.voiceParticipants || {}).map((vu) => (
                          <div
                            key={vu.uid}
                            className="px-3 py-2 rounded-xl bg-[#182229] border border-emerald-500/40 flex items-center gap-2 text-xs"
                          >
                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                            <span className="font-bold text-white">{vu.username}</span>
                            {vu.muted && <MicOff className="w-3.5 h-3.5 text-rose-400" />}
                          </div>
                        ))}
                      </div>
                      {myServerMember && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const nextMute = !voiceMuted;
                              setVoiceMuted(nextMute);
                              void setVoiceChannelPresence({
                                serverId: activeServer.id,
                                channelId: activeChannel.id,
                                uid: currentUid,
                                username: myProfile?.displayName || currentName,
                                avatarUrl: myProfile?.avatarUrl || currentAvatar,
                                joined: true,
                                muted: nextMute,
                              });
                            }}
                            className="px-4 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black inline-flex items-center gap-1.5"
                          >
                            {activeChannel.voiceParticipants?.[currentUid] ? (
                              voiceMuted ? (
                                <>
                                  <MicOff className="w-4 h-4" /> Unmute Mic
                                </>
                              ) : (
                                <>
                                  <Mic className="w-4 h-4" /> Mute Mic
                                </>
                              )
                            ) : (
                              <>
                                <Mic className="w-4 h-4" /> Join Voice Lobby
                              </>
                            )}
                          </button>

                          {activeChannel.voiceParticipants?.[currentUid] && (
                            <button
                              type="button"
                              onClick={() =>
                                void setVoiceChannelPresence({
                                  serverId: activeServer.id,
                                  channelId: activeChannel.id,
                                  uid: currentUid,
                                  username: currentName,
                                  joined: false,
                                  muted: voiceMuted,
                                })
                              }
                              className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1"
                            >
                              <PhoneOff className="w-4 h-4" /> Disconnect
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div ref={chatScrollRef} className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[420px]">
                        {!myServerMember ? (
                          <p className="text-xs text-slate-400 text-center py-8">
                            Join {activeServer.name} on the left panel to view and send channel messages.
                          </p>
                        ) : channelMessages.filter((m) => !hiddenUids.has(m.senderUid)).length === 0 ? (
                          <p className="text-xs text-slate-400 text-center py-8">
                            Welcome to #{activeChannel.name}. Start the conversation!
                          </p>
                        ) : (
                          channelMessages
                            .filter((m) => !hiddenUids.has(m.senderUid))
                            .map((msg) => (
                              <div key={msg.id} className="group flex items-start gap-2.5 text-xs">
                                <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center justify-center shrink-0 overflow-hidden">
                                  {msg.senderAvatar ? (
                                    <img src={msg.senderAvatar} alt="" className="w-full h-full object-cover" />
                                  ) : (
                                    msg.senderName.charAt(0).toUpperCase()
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-white">{msg.senderName}</span>
                                    {msg.senderRole && msg.senderRole !== 'member' && (
                                      <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase">
                                        {msg.senderRole}
                                      </span>
                                    )}
                                    <span className="text-[10px] text-slate-500">
                                      {new Date(msg.createdAtMs).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                  </div>
                                  {msg.text && (
                                    <p className="text-slate-200 mt-0.5 whitespace-pre-wrap break-words">
                                      {renderMentionsText(msg.text)}
                                    </p>
                                  )}
                                  {msg.attachmentUrl && (
                                    <div className="mt-1.5">
                                      {msg.attachmentType === 'image' ? (
                                        <img
                                          src={msg.attachmentUrl}
                                          alt={msg.attachmentName || 'Image'}
                                          className="max-h-48 rounded-xl border border-[#2A3942]"
                                        />
                                      ) : (
                                        <a
                                          href={msg.attachmentUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#182229] border border-[#2A3942] text-sky-300 underline"
                                        >
                                          <Paperclip className="w-3.5 h-3.5" />
                                          {msg.attachmentName || 'Download Attachment'}
                                        </a>
                                      )}
                                    </div>
                                  )}
                                  <div className="flex items-center gap-1.5 mt-1">
                                    {['🔥', '🏆', '👍'].map((em) => {
                                      const count = msg.reactions?.[em]?.length || 0;
                                      const reacted = Boolean(msg.reactions?.[em]?.includes(currentUid));
                                      return (
                                        <button
                                          key={em}
                                          type="button"
                                          onClick={() =>
                                            void toggleChannelMessageReaction({
                                              serverId: activeServer.id,
                                              channelId: activeChannel.id,
                                              messageId: msg.id,
                                              emoji: em,
                                              uid: currentUid,
                                            })
                                          }
                                          className={`px-1.5 py-0.5 rounded text-[10px] border ${
                                            reacted
                                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                                              : 'bg-[#182229] border-[#2A3942] text-slate-400 hover:text-white'
                                          }`}
                                        >
                                          {em} {count > 0 ? count : ''}
                                        </button>
                                      );
                                    })}
                                    {msg.senderUid !== currentUid && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setReportTarget({
                                            targetType: 'message',
                                            targetId: msg.id,
                                            targetTitle: msg.text.slice(0, 40),
                                            targetOwnerUid: msg.senderUid,
                                          })
                                        }
                                        className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-300 p-0.5"
                                        title="Report message"
                                      >
                                        <Flag className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))
                        )}
                      </div>

                      {myServerMember && myServerMember.status === 'active' && (
                        <div className="p-3 bg-[#182229] border-t border-[#2A3942] space-y-2">
                          {chatAttachmentUrl && (
                            <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-[#0B141A] text-xs text-emerald-300">
                              <span className="truncate">Attached: {chatAttachmentName || 'Media'}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setChatAttachmentUrl('');
                                  setChatAttachmentName('');
                                  setChatAttachmentType(undefined);
                                }}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <label className="cursor-pointer p-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-slate-300 hover:text-white">
                              <Paperclip className="w-4 h-4" />
                              <input
                                type="file"
                                accept="image/*,application/pdf,text/plain,.zip"
                                className="hidden"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  try {
                                    const url = await uploadCommunityAsset(
                                      'gaming_server_files',
                                      activeServer.id,
                                      currentUid,
                                      f,
                                      true
                                    );
                                    setChatAttachmentUrl(url);
                                    setChatAttachmentName(f.name);
                                    setChatAttachmentType(f.type.startsWith('image/') ? 'image' : 'file');
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'File upload failed.');
                                  }
                                }}
                              />
                            </label>
                            <input
                              type="text"
                              value={chatText}
                              onChange={(e) => setChatText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && (chatText.trim() || chatAttachmentUrl)) {
                                  e.preventDefault();
                                  void sendServerChannelMessage({
                                    serverId: activeServer.id,
                                    channelId: activeChannel.id,
                                    senderUid: currentUid,
                                    senderName: myProfile?.displayName || currentName,
                                    senderAvatar: myProfile?.avatarUrl || currentAvatar,
                                    senderRole: myServerMember.role,
                                    text: chatText,
                                    attachmentUrl: chatAttachmentUrl || undefined,
                                    attachmentType: chatAttachmentType,
                                    attachmentName: chatAttachmentName || undefined,
                                  });
                                  setChatText('');
                                  setChatAttachmentUrl('');
                                  setChatAttachmentName('');
                                  setChatAttachmentType(undefined);
                                }
                              }}
                              placeholder={`Message #${activeChannel.name} (type @ to mention)`}
                              className="flex-1 px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white focus:outline-none focus:border-emerald-400"
                            />
                            <button
                              type="button"
                              disabled={!chatText.trim() && !chatAttachmentUrl}
                              onClick={async () => {
                                await sendServerChannelMessage({
                                  serverId: activeServer.id,
                                  channelId: activeChannel.id,
                                  senderUid: currentUid,
                                  senderName: myProfile?.displayName || currentName,
                                  senderAvatar: myProfile?.avatarUrl || currentAvatar,
                                  senderRole: myServerMember.role,
                                  text: chatText,
                                  attachmentUrl: chatAttachmentUrl || undefined,
                                  attachmentType: chatAttachmentType,
                                  attachmentName: chatAttachmentName || undefined,
                                });
                                setChatText('');
                                setChatAttachmentUrl('');
                                setChatAttachmentName('');
                                setChatAttachmentType(undefined);
                              }}
                              className="px-3.5 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black disabled:opacity-45"
                            >
                              <Send className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )}
                      {myServerMember && myServerMember.status === 'muted' && (
                        <div className="p-2.5 bg-amber-500/15 text-amber-300 text-xs text-center font-bold">
                          You are muted in this server by a moderator.
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-400">
                  Select or create a Discord-style Gaming Server to start chatting!
                </div>
              )}
            </div>

            {/* Member Presence & Server Moderation Sidebar */}
            {showServerMembers && activeServer && (
              <div className="md:w-56 bg-[#182229] border-t md:border-t-0 md:border-l border-[#2A3942] p-3 space-y-2 overflow-y-auto max-h-[540px]">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Members ({serverMembers.length})
                </h4>
                {serverMembers.map((mem) => {
                  const canMod =
                    (myServerMember?.role === 'owner' || myServerMember?.role === 'admin') &&
                    mem.uid !== currentUid &&
                    mem.role !== 'owner';
                  return (
                    <div key={mem.uid} className="p-2 rounded-xl bg-[#0B141A] space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1.5 font-bold text-white truncate">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              mem.online ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                          {mem.username}
                        </span>
                        <span className="text-[9px] uppercase text-amber-300 font-bold">{mem.role}</span>
                      </div>
                      {canMod && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              void moderateServerMember(activeServer.id, mem.uid, {
                                role: mem.role === 'moderator' ? 'member' : 'moderator',
                              })
                            }
                            className="px-1.5 py-0.5 rounded bg-[#182229] text-[10px] text-sky-300"
                          >
                            {mem.role === 'moderator' ? 'Demote' : 'Make Mod'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void moderateServerMember(activeServer.id, mem.uid, {
                                status: mem.status === 'muted' ? 'active' : 'muted',
                              })
                            }
                            className="px-1.5 py-0.5 rounded bg-[#182229] text-[10px] text-amber-300"
                          >
                            {mem.status === 'muted' ? 'Unmute' : 'Mute'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void moderateServerMember(activeServer.id, mem.uid, { kick: true })}
                            className="px-1.5 py-0.5 rounded bg-rose-500/20 text-[10px] text-rose-300"
                          >
                            Kick
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* === TAB 3: GAMING COMMUNITIES & GROUPS === */}
      {tab === 'communities' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-[#182229] border border-[#2A3942]">
            <div className="flex items-center gap-2 flex-1 max-w-sm">
              <input
                type="text"
                value={commJoinInput}
                onChange={(e) => setCommJoinInput(e.target.value)}
                placeholder="Community Invite Code..."
                className="flex-1 px-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white font-mono"
              />
              <button
                type="button"
                disabled={!commJoinInput.trim()}
                onClick={async () => {
                  try {
                    const comm = await joinCommunityByShareCode({
                      shareInput: commJoinInput.trim(),
                      uid: currentUid,
                      username: myProfile?.displayName || currentName,
                      avatarUrl: myProfile?.avatarUrl || currentAvatar,
                    });
                    setSelectedCommId(comm.id);
                    setCommJoinInput('');
                    triggerDrawWinToast(`Joined ${comm.name}!`);
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Unable to join community.');
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-black disabled:opacity-45"
              >
                Join
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateComm(true)}
              className="px-3.5 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black inline-flex items-center gap-1"
            >
              <Plus className="w-4 h-4" /> New Community
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="space-y-2">
              {communities.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCommId(c.id)}
                  className={`w-full p-3.5 rounded-2xl border text-left space-y-1 ${
                    selectedCommId === c.id
                      ? 'bg-[#202C33] border-emerald-400/60'
                      : 'bg-[#182229] border-[#2A3942]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-white truncate">{c.name}</span>
                    <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-[#0B141A] text-sky-300">
                      {c.privacy.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-2">{c.description}</p>
                  <p className="text-[10px] text-emerald-300 font-bold">{c.memberCount} members</p>
                </button>
              ))}
            </div>

            {activeCommunity && (
              <div className="lg:col-span-2 p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/5 pb-3">
                  <div>
                    <h3 className="text-base font-black text-white">{activeCommunity.name}</h3>
                    <p className="text-xs text-slate-300">{activeCommunity.description}</p>
                    <p className="text-[10px] text-slate-400 mt-1">
                      Share Invite: <span className="font-mono text-emerald-300">{activeCommunity.id}:{activeCommunity.inviteCode}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!myCommMember ? (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await joinGamingCommunity({
                              community: activeCommunity,
                              uid: currentUid,
                              username: myProfile?.displayName || currentName,
                              avatarUrl: myProfile?.avatarUrl || currentAvatar,
                              inviteCodeInput: activeCommunity.inviteCode,
                            });
                            triggerDrawWinToast(res === 'pending' ? 'Join request sent!' : 'Joined community!');
                          } catch (err) {
                            setErrorMsg(err instanceof Error ? err.message : 'Unable to join.');
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black"
                      >
                        {activeCommunity.privacy === 'private' ? 'Request to Join' : 'Join Community'}
                      </button>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] font-bold uppercase">
                        {myCommMember.role} ({myCommMember.status})
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget({
                          targetType: 'community',
                          targetId: activeCommunity.id,
                          targetTitle: activeCommunity.name,
                          targetOwnerUid: activeCommunity.ownerUid,
                        })
                      }
                      className="p-2 rounded-xl bg-[#0B141A] text-slate-400 hover:text-rose-300"
                    >
                      <Flag className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Announcements & Events */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] space-y-2">
                    <h4 className="text-xs font-bold text-amber-300 flex items-center gap-1">
                      <Megaphone className="w-3.5 h-3.5" /> Announcements
                    </h4>
                    {(activeCommunity.announcements || []).map((a) => (
                      <div key={a.id} className="p-2 rounded-lg bg-[#182229] text-xs">
                        <p className="font-bold text-white">{a.title}</p>
                        <p className="text-slate-300 text-[11px]">{a.body}</p>
                      </div>
                    ))}
                    {(myCommMember?.role === 'owner' || myCommMember?.role === 'moderator') && (
                      <div className="space-y-1 pt-1">
                        <input
                          type="text"
                          value={annTitle}
                          onChange={(e) => setAnnTitle(e.target.value)}
                          placeholder="Announcement title"
                          className="w-full px-2 py-1 rounded bg-[#182229] text-[11px] text-white"
                        />
                        <div className="flex gap-1">
                          <input
                            type="text"
                            value={annBody}
                            onChange={(e) => setAnnBody(e.target.value)}
                            placeholder="Message..."
                            className="flex-1 px-2 py-1 rounded bg-[#182229] text-[11px] text-white"
                          />
                          <button
                            type="button"
                            disabled={!annTitle.trim() || !annBody.trim()}
                            onClick={async () => {
                              await addCommunityAnnouncement(activeCommunity.id, {
                                title: annTitle,
                                body: annBody,
                                authorUid: currentUid,
                                authorName: myProfile?.displayName || currentName,
                              });
                              setAnnTitle('');
                              setAnnBody('');
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-500 text-[#052E1E] text-[10px] font-bold"
                          >
                            Post
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] space-y-2">
                    <h4 className="text-xs font-bold text-sky-300 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" /> Community Events
                    </h4>
                    {(activeCommunity.events || []).map((ev) => (
                      <div key={ev.id} className="p-2 rounded-lg bg-[#182229] text-xs">
                        <p className="font-bold text-white">{ev.title}</p>
                        <p className="text-[10px] text-sky-300">{new Date(ev.startsAtMs).toLocaleString()}</p>
                      </div>
                    ))}
                    {(myCommMember?.role === 'owner' || myCommMember?.role === 'moderator') && (
                      <div className="space-y-1 pt-1">
                        <input
                          type="text"
                          value={evtTitle}
                          onChange={(e) => setEvtTitle(e.target.value)}
                          placeholder="Event title"
                          className="w-full px-2 py-1 rounded bg-[#182229] text-[11px] text-white"
                        />
                        <div className="flex gap-1">
                          <input
                            type="datetime-local"
                            value={evtDateStr}
                            onChange={(e) => setEvtDateStr(e.target.value)}
                            className="flex-1 px-2 py-1 rounded bg-[#182229] text-[10px] text-white"
                          />
                          <button
                            type="button"
                            disabled={!evtTitle.trim()}
                            onClick={async () => {
                              await addCommunityEvent(activeCommunity.id, {
                                title: evtTitle,
                                startsAtMs: evtDateStr ? new Date(evtDateStr).getTime() : Date.now() + 86400000,
                                description: 'Community meetup event',
                                createdByUid: currentUid,
                              });
                              setEvtTitle('');
                            }}
                            className="px-2.5 py-1 rounded bg-sky-500 text-slate-950 text-[10px] font-bold"
                          >
                            Schedule
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Members & Join Approvals */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-300">Members ({commMembers.length})</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto">
                    {commMembers.map((m) => {
                      const canManage =
                        (myCommMember?.role === 'owner' || myCommMember?.role === 'moderator') &&
                        m.uid !== currentUid;
                      return (
                        <div
                          key={m.uid}
                          className="p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">{m.username}</p>
                            <p className="text-[10px] text-slate-400">
                              {m.role} · {m.status}
                            </p>
                          </div>
                          {canManage && (
                            <div className="flex gap-1 shrink-0">
                              {m.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void manageCommunityMember(activeCommunity.id, m.uid, { status: 'active' })
                                  }
                                  className="px-2 py-1 rounded bg-emerald-500 text-[#052E1E] text-[10px] font-bold"
                                >
                                  Approve
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void manageCommunityMember(activeCommunity.id, m.uid, {
                                    role: m.role === 'moderator' ? 'member' : 'moderator',
                                  })
                                }
                                className="px-2 py-1 rounded bg-[#182229] text-sky-300 text-[10px]"
                              >
                                {m.role === 'moderator' ? 'Demote' : 'Mod'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void manageCommunityMember(activeCommunity.id, m.uid, { remove: true })
                                }
                                className="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-[10px]"
                              >
                                Kick
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* === TAB 4: GAMING TEAMS === */}
      {tab === 'teams' && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-[#182229] border border-[#2A3942] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-black text-white">Esports Gaming Teams & Squads</h3>
              <p className="text-xs text-slate-400">
                Build a persistent squad roster and import it directly into Duo/Trio/Squad tournaments!
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateTeam(true)}
              className="px-3.5 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black inline-flex items-center gap-1"
            >
              <Plus className="w-4 h-4" /> Create Team
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="space-y-2">
              {teams.map((tm) => (
                <button
                  key={tm.id}
                  type="button"
                  onClick={() => setSelectedTeamId(tm.id)}
                  className={`w-full p-3.5 rounded-2xl border text-left space-y-1 ${
                    selectedTeamId === tm.id
                      ? 'bg-[#202C33] border-emerald-400/60'
                      : 'bg-[#182229] border-[#2A3942]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-white truncate">
                      [{tm.tag}] {tm.name}
                    </span>
                    <span className="text-[10px] text-amber-300 font-bold">{tm.totalXp} XP</span>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-2">{tm.description}</p>
                </button>
              ))}
            </div>

            {activeTeam && (
              <div className="lg:col-span-2 p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-4">
                <div className="flex items-start justify-between gap-2 border-b border-white/5 pb-3">
                  <div className="flex items-center gap-3">
                    {activeTeam.logoUrl && (
                      <img
                        src={activeTeam.logoUrl}
                        alt={activeTeam.name}
                        className="w-12 h-12 rounded-2xl object-cover border border-emerald-500/40"
                      />
                    )}
                    <div>
                      <h3 className="text-base font-black text-white">
                        [{activeTeam.tag}] {activeTeam.name}
                      </h3>
                      <p className="text-xs text-slate-300">{activeTeam.description}</p>
                      <p className="text-[11px] text-emerald-300 mt-0.5">
                        {activeTeam.wins} Wins · {activeTeam.totalXp} XP · {activeTeam.memberCount} Members
                      </p>
                    </div>
                  </div>
                </div>

                {/* My Pending Invite Accept/Decline */}
                {teamMembers.find((m) => m.uid === currentUid && m.status === 'invited') && (
                  <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/50 flex items-center justify-between text-xs">
                    <span className="font-bold text-amber-200">You were invited to join {activeTeam.name}!</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void respondTeamInvite(activeTeam.id, currentUid, false)}
                        className="px-3 py-1 rounded-lg bg-[#0B141A] text-rose-300 font-bold"
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        onClick={() => void respondTeamInvite(activeTeam.id, currentUid, true)}
                        className="px-3 py-1 rounded-lg bg-emerald-500 text-[#052E1E] font-bold"
                      >
                        Accept Invite
                      </button>
                    </div>
                  </div>
                )}

                {/* Invite Member (Leader/Mod) */}
                {(activeTeam.leaderUid === currentUid ||
                  teamMembers.find((m) => m.uid === currentUid)?.role === 'moderator') && (
                  <div className="flex flex-wrap gap-2 p-3 rounded-xl bg-[#0B141A] border border-[#2A3942]">
                    <select
                      value={invitePlayerUid}
                      onChange={(e) => setInvitePlayerUid(e.target.value)}
                      className="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-white"
                    >
                      <option value="">Select player to invite...</option>
                      {profiles
                        .filter((p) => !teamMembers.some((m) => m.uid === p.uid))
                        .map((p) => (
                          <option key={p.uid} value={p.uid}>
                            {p.displayName} (@{p.gamingUsername})
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!invitePlayerUid}
                      onClick={async () => {
                        const target = profiles.find((p) => p.uid === invitePlayerUid);
                        if (!target) return;
                        await inviteToGamingTeam({
                          teamId: activeTeam.id,
                          teamName: activeTeam.name,
                          targetUid: target.uid,
                          targetName: target.displayName,
                          targetAvatar: target.avatarUrl,
                          invitedByUid: currentUid,
                          invitedByName: myProfile?.displayName || currentName,
                        });
                        setInvitePlayerUid('');
                        triggerDrawWinToast(`Invited ${target.displayName}!`);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black disabled:opacity-45"
                    >
                      Send Team Invite
                    </button>
                  </div>
                )}

                <div className="space-y-2">
                  {teamMembers.map((tm) => {
                    const amLeader = activeTeam.leaderUid === currentUid && tm.uid !== currentUid;
                    return (
                      <div
                        key={tm.uid}
                        className="p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-bold text-white">{tm.username}</p>
                          <p className="text-[10px] text-slate-400 uppercase">
                            {tm.role} · {tm.status}
                          </p>
                        </div>
                        {amLeader && (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void updateTeamMemberRole(
                                  activeTeam.id,
                                  tm.uid,
                                  tm.role === 'moderator' ? 'member' : 'moderator'
                                )
                              }
                              className="px-2 py-1 rounded bg-[#182229] text-sky-300 text-[10px]"
                            >
                              {tm.role === 'moderator' ? 'Demote' : 'Make Mod'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeTeamMember(activeTeam.id, tm.uid)}
                              className="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-[10px]"
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* === TAB 5: PLAYERS & GAMING PROFILE === */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="space-y-3">
            <div className="p-3 rounded-2xl bg-[#182229] border border-[#2A3942] flex items-center gap-2">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={searchPlayers}
                onChange={(e) => setSearchPlayers(e.target.value)}
                placeholder="Find gamers..."
                className="flex-1 bg-transparent text-xs text-white focus:outline-none"
              />
            </div>

            <div className="space-y-2 max-h-[480px] overflow-y-auto">
              {profiles
                .filter((p) => {
                  const q = searchPlayers.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    p.displayName.toLowerCase().includes(q) ||
                    p.gamingUsername.toLowerCase().includes(q)
                  );
                })
                .map((p) => (
                  <button
                    key={p.uid}
                    type="button"
                    onClick={() => {
                      setInspectUid(p.uid);
                      setEditingProfile(false);
                    }}
                    className={`w-full p-3 rounded-2xl border flex items-center justify-between text-left text-xs ${
                      inspectUid === p.uid
                        ? 'bg-[#202C33] border-emerald-400/60'
                        : 'bg-[#182229] border-[#2A3942]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">
                        {p.displayName} {p.uid === currentUid ? '(You)' : ''}
                      </p>
                      <p className="text-[10px] text-slate-400 truncate">@{p.gamingUsername}</p>
                    </div>
                    <span className="text-emerald-300 font-black tabular-nums shrink-0">{p.xp} XP</span>
                  </button>
                ))}
            </div>
          </div>

          {inspectedProfile && (
            <div className="lg:col-span-2 rounded-3xl bg-[#182229] border border-[#2A3942] overflow-hidden">
              <div className="h-32 w-full bg-gradient-to-r from-emerald-900/50 via-[#0B141A] to-sky-900/40 relative">
                {inspectedProfile.coverUrl && (
                  <img
                    src={inspectedProfile.coverUrl}
                    alt="Cover"
                    className="w-full h-full object-cover opacity-80"
                  />
                )}
              </div>

              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 -mt-10 rounded-2xl bg-[#0B141A] border-2 border-emerald-400 overflow-hidden flex items-center justify-center text-xl font-black text-emerald-300 relative z-10">
                      {inspectedProfile.avatarUrl ? (
                        <img src={inspectedProfile.avatarUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        inspectedProfile.displayName.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div>
                      <h3 className="text-base font-black text-white">{inspectedProfile.displayName}</h3>
                      <p className="text-xs text-emerald-300">
                        @{inspectedProfile.gamingUsername} · Level {inspectedProfile.level || 1}
                      </p>
                    </div>
                  </div>

                  {inspectedProfile.uid === currentUid ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditUsername(inspectedProfile.gamingUsername);
                        setEditBio(inspectedProfile.bio || '');
                        setEditFavGames(inspectedProfile.favoriteGames || []);
                        setEditingProfile(!editingProfile);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Gaming Profile
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void toggleFollowPlayer(
                            currentUid,
                            myProfile?.displayName || currentName,
                            inspectedProfile.uid
                          )
                        }
                        className={`px-3.5 py-2 rounded-xl text-xs font-black ${
                          followingSet.has(inspectedProfile.uid)
                            ? 'bg-[#0B141A] text-slate-200 border border-[#2A3942]'
                            : 'bg-emerald-500 text-[#052E1E]'
                        }`}
                      >
                        {followingSet.has(inspectedProfile.uid) ? 'Following ✓' : '+ Follow'}
                      </button>

                      {(() => {
                        const fr = getFriendStatus(inspectedProfile.uid);
                        if (!fr) {
                          return (
                            <button
                              type="button"
                              onClick={() =>
                                void sendGamingFriendRequest({
                                  requesterUid: currentUid,
                                  requesterName: myProfile?.displayName || currentName,
                                  requesterAvatar: myProfile?.avatarUrl || currentAvatar,
                                  recipientUid: inspectedProfile.uid,
                                  recipientName: inspectedProfile.displayName,
                                  recipientAvatar: inspectedProfile.avatarUrl,
                                })
                              }
                              className="px-3.5 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-black"
                            >
                              Add Friend
                            </button>
                          );
                        }
                        if (fr.status === 'pending' && fr.recipientUid === currentUid) {
                          return (
                            <button
                              type="button"
                              onClick={() => void respondGamingFriendRequest(fr.id, 'accepted')}
                              className="px-3.5 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-black"
                            >
                              Accept Friend Request
                            </button>
                          );
                        }
                        return (
                          <span className="px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs font-bold text-slate-300">
                            {fr.status === 'accepted' ? 'Friends ✓' : 'Request Sent'}
                          </span>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() =>
                          void toggleBlockOrMuteGamingUser(currentUid, inspectedProfile.uid, 'block')
                        }
                        className="px-3 py-2 rounded-xl bg-rose-500/15 text-rose-300 text-xs font-bold"
                      >
                        {blockMute.blockedUids.includes(inspectedProfile.uid) ? 'Unblock' : 'Block'}
                      </button>
                    </div>
                  )}
                </div>

                <p className="text-xs text-slate-300">{inspectedProfile.bio}</p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                  <div className="p-2.5 rounded-xl bg-[#0B141A]">
                    <p className="text-[10px] text-slate-400">Tournament XP</p>
                    <p className="font-black text-emerald-300">{inspectedProfile.xp}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0B141A]">
                    <p className="text-[10px] text-slate-400">Titles Won</p>
                    <p className="font-black text-amber-300">{inspectedProfile.tournamentsWon}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0B141A]">
                    <p className="text-[10px] text-slate-400">Followers</p>
                    <p className="font-black text-white">{inspectedProfile.followersCount}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0B141A]">
                    <p className="text-[10px] text-slate-400">Friends</p>
                    <p className="font-black text-sky-300">{inspectedProfile.friendsCount}</p>
                  </div>
                </div>

                {inspectedProfile.favoriteGames?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {inspectedProfile.favoriteGames.map((gid) => (
                      <span
                        key={gid}
                        className="px-2.5 py-1 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] font-bold text-slate-200"
                      >
                        {allGameChoices.find((g) => g.id === gid)?.name || gid}
                      </span>
                    ))}
                  </div>
                )}

                {/* Edit Profile Drawer */}
                {editingProfile && inspectedProfile.uid === currentUid && (
                  <div className="p-4 rounded-2xl bg-[#0B141A] border border-emerald-500/40 space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Gaming Username</label>
                        <input
                          type="text"
                          value={editUsername}
                          onChange={(e) => setEditUsername(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                        />
                      </div>
                      <div className="flex items-end gap-2">
                        <label className="flex-1 cursor-pointer px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-center font-bold text-emerald-300">
                          Upload Avatar
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              const url = await uploadCommunityAsset('gaming_profiles', currentUid, currentUid, f);
                              await updateGamingProfile(currentUid, { avatarUrl: url });
                              triggerDrawWinToast('Avatar updated!');
                            }}
                          />
                        </label>
                        <label className="flex-1 cursor-pointer px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-center font-bold text-sky-300">
                          Upload Cover
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              const url = await uploadCommunityAsset('gaming_profiles', currentUid, currentUid, f);
                              await updateGamingProfile(currentUid, { coverUrl: url });
                              triggerDrawWinToast('Cover updated!');
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Bio</label>
                      <textarea
                        rows={2}
                        value={editBio}
                        onChange={(e) => setEditBio(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Favorite Games</label>
                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {allGameChoices.slice(0, 18).map((g) => {
                          const picked = editFavGames.includes(g.id);
                          return (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() =>
                                setEditFavGames((prev) =>
                                  picked ? prev.filter((x) => x !== g.id) : [...prev, g.id].slice(0, 10)
                                )
                              }
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                                picked ? 'bg-emerald-500 text-[#052E1E]' : 'bg-[#182229] text-slate-300'
                              }`}
                            >
                              {g.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingProfile(false)}
                        className="px-3 py-1.5 rounded-xl text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await updateGamingProfile(currentUid, {
                            gamingUsername: editUsername,
                            bio: editBio,
                            favoriteGames: editFavGames,
                          });
                          setEditingProfile(false);
                          triggerDrawWinToast('Gaming profile saved!');
                        }}
                        className="px-4 py-1.5 rounded-xl bg-emerald-500 text-[#052E1E] font-black"
                      >
                        Save Profile
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* === MODALS: CREATE TEAM / COMMUNITY / SERVER / REPORT / SAFETY === */}
      {showCreateTeam && (
        <div className="fixed inset-0 z-[1230] flex items-center justify-center p-4 bg-black/80">
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-emerald-500/35 p-5 space-y-3 text-xs">
            <h3 className="text-sm font-black text-white">Create Gaming Team</h3>
            <input
              type="text"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Team Name (e.g. Apex Phantoms)"
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
            />
            <input
              type="text"
              value={teamTag}
              maxLength={6}
              onChange={(e) => setTeamTag(e.target.value.toUpperCase())}
              placeholder="Team Tag (e.g. APX)"
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white uppercase font-mono"
            />
            <textarea
              rows={2}
              value={teamDesc}
              onChange={(e) => setTeamDesc(e.target.value)}
              placeholder="Squad goals & recruitment info..."
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
            />
            <label className="block cursor-pointer px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-emerald-300 font-bold text-center">
              {teamLogoUrl ? 'Team Logo Uploaded ✓' : 'Upload Team Logo'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const url = await uploadCommunityAsset('gaming_teams', 'new', currentUid, f);
                  setTeamLogoUrl(url);
                }}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateTeam(false)} className="px-3 py-2 text-slate-300">
                Cancel
              </button>
              <button
                type="button"
                disabled={!teamName.trim() || !teamTag.trim()}
                onClick={async () => {
                  const created = await createGamingTeam({
                    name: teamName,
                    tag: teamTag,
                    description: teamDesc,
                    leaderUid: currentUid,
                    leaderName: myProfile?.displayName || currentName,
                    leaderAvatar: myProfile?.avatarUrl || currentAvatar,
                    logoUrl: teamLogoUrl,
                  });
                  setSelectedTeamId(created.id);
                  setShowCreateTeam(false);
                  setTeamName('');
                  setTeamTag('');
                  setTeamDesc('');
                  setTeamLogoUrl('');
                  triggerDrawWinToast(`Team [${created.tag}] created!`);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-[#052E1E] font-black disabled:opacity-45"
              >
                Create Team
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreateComm && (
        <div className="fixed inset-0 z-[1230] flex items-center justify-center p-4 bg-black/80">
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-emerald-500/35 p-5 space-y-3 text-xs">
            <h3 className="text-sm font-black text-white">Create Gaming Community</h3>
            <input
              type="text"
              value={commName}
              onChange={(e) => setCommName(e.target.value)}
              placeholder="Community Name"
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
            />
            <select
              value={commPrivacy}
              onChange={(e) => setCommPrivacy(e.target.value as 'public' | 'private' | 'invite_only')}
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
            >
              <option value="public">Public (Anyone can join)</option>
              <option value="private">Private (Join Request Approval)</option>
              <option value="invite_only">Invite-Only (Code Required)</option>
            </select>
            <textarea
              rows={2}
              value={commDesc}
              onChange={(e) => setCommDesc(e.target.value)}
              placeholder="Community description..."
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateComm(false)} className="px-3 py-2 text-slate-300">
                Cancel
              </button>
              <button
                type="button"
                disabled={!commName.trim()}
                onClick={async () => {
                  const created = await createGamingCommunity({
                    name: commName,
                    description: commDesc,
                    privacy: commPrivacy,
                    ownerUid: currentUid,
                    ownerName: myProfile?.displayName || currentName,
                    ownerAvatar: myProfile?.avatarUrl || currentAvatar,
                  });
                  setSelectedCommId(created.id);
                  setShowCreateComm(false);
                  setCommName('');
                  setCommDesc('');
                  triggerDrawWinToast(`Community "${created.name}" launched!`);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-[#052E1E] font-black disabled:opacity-45"
              >
                Create Community
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreateServer && (
        <div className="fixed inset-0 z-[1230] flex items-center justify-center p-4 bg-black/80">
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-emerald-500/35 p-5 space-y-3 text-xs">
            <h3 className="text-sm font-black text-white">Create Discord-Style Gaming Server</h3>
            <input
              type="text"
              value={srvName}
              onChange={(e) => setSrvName(e.target.value)}
              placeholder="Server Name (e.g. Nexus Pro Scrims)"
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
            />
            <textarea
              rows={2}
              value={srvDesc}
              onChange={(e) => setSrvDesc(e.target.value)}
              placeholder="Server topic & rules..."
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
            />
            <label className="flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={srvPublic}
                onChange={(e) => setSrvPublic(e.target.checked)}
              />
              List server publicly in Nexus Games Hub
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateServer(false)} className="px-3 py-2 text-slate-300">
                Cancel
              </button>
              <button
                type="button"
                disabled={!srvName.trim()}
                onClick={async () => {
                  const created = await createGamingServer({
                    name: srvName,
                    description: srvDesc,
                    isPublic: srvPublic,
                    ownerUid: currentUid,
                    ownerName: myProfile?.displayName || currentName,
                    ownerAvatar: myProfile?.avatarUrl || currentAvatar,
                  });
                  setSelectedServerId(created.id);
                  setShowCreateServer(false);
                  setSrvName('');
                  setSrvDesc('');
                  triggerDrawWinToast(`Server "${created.name}" created with 5 channels!`);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-[#052E1E] font-black disabled:opacity-45"
              >
                Create Server
              </button>
            </div>
          </div>
        </div>
      )}

      {reportTarget && (
        <div className="fixed inset-0 z-[1240] flex items-center justify-center p-4 bg-black/80">
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-rose-500/40 p-5 space-y-3 text-xs">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400" /> Report Content to Moderators
            </h3>
            <textarea
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Reason for reporting..."
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReportTarget(null)} className="px-3 py-2 text-slate-300">
                Cancel
              </button>
              <button
                type="button"
                disabled={!reportReason.trim()}
                onClick={async () => {
                  await submitGamingReport({
                    ...reportTarget,
                    reason: reportReason,
                    reportedByUid: currentUid,
                    reportedByName: myProfile?.displayName || currentName,
                  });
                  setReportTarget(null);
                  setReportReason('');
                  triggerDrawWinToast('Report submitted to Nexus Admins.');
                }}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white font-bold disabled:opacity-45"
              >
                Submit Report
              </button>
            </div>
          </div>
        </div>
      )}

      {showSafetyModal && (
        <div className="fixed inset-0 z-[1240] flex items-center justify-center p-4 bg-black/80">
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Blocked & Muted Gamers</h3>
              <button type="button" onClick={() => setShowSafetyModal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            {blockMute.blockedUids.length === 0 && blockMute.mutedUids.length === 0 ? (
              <p className="text-slate-400 py-4 text-center">No blocked or muted users.</p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {blockMute.blockedUids.map((uid) => (
                  <div key={`b_${uid}`} className="p-2 rounded-xl bg-[#0B141A] flex justify-between items-center">
                    <span className="text-rose-300 font-bold">Blocked: {profiles.find((p) => p.uid === uid)?.displayName || uid}</span>
                    <button
                      type="button"
                      onClick={() => void toggleBlockOrMuteGamingUser(currentUid, uid, 'block')}
                      className="px-2 py-1 rounded bg-[#182229] text-white"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
                {blockMute.mutedUids.map((uid) => (
                  <div key={`m_${uid}`} className="p-2 rounded-xl bg-[#0B141A] flex justify-between items-center">
                    <span className="text-amber-300 font-bold">Muted: {profiles.find((p) => p.uid === uid)?.displayName || uid}</span>
                    <button
                      type="button"
                      onClick={() => void toggleBlockOrMuteGamingUser(currentUid, uid, 'mute')}
                      className="px-2 py-1 rounded bg-[#182229] text-white"
                    >
                      Unmute
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
