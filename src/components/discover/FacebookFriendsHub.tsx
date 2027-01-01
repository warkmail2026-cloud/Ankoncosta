import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Loader2,
  MessageCircle,
  Search,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { DiscoverProfile } from '../../types';
import {
  FacebookFriendEdge,
  FriendProfileLite,
  MutualFriendsSummary,
  getPeerFromEdge,
} from '../../services/facebookFriendsService';
import { Avatar } from '../Avatar';
import { VerifiedBadge } from '../VerifiedBadge';

function formatShortAge(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w`;
  return new Date(ms).toLocaleDateString();
}

export const MutualFriendsStack: React.FC<{
  summary?: MutualFriendsSummary | null;
  onClick?: () => void;
  size?: 'xs' | 'sm';
}> = ({ summary, onClick, size = 'xs' }) => {
  if (!summary || summary.count <= 0) return null;
  const preview = summary.friends.slice(0, 3);
  const label =
    summary.count === 1 ? '1 mutual friend' : `${summary.count} mutual friends`;
  const dotCls = size === 'sm' ? 'w-5 h-5 text-[9px]' : 'w-4 h-4 text-[8px]';

  const inner = (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8696A0] hover:text-emerald-600 dark:hover:text-[#25D366] transition-colors">
      <span className="inline-flex -space-x-1.5 shrink-0">
        {preview.map((mf) => (
          <span
            key={mf.uid}
            className={`${dotCls} rounded-full ring-1 ring-white dark:ring-[#111B21] overflow-hidden inline-flex items-center justify-center font-bold text-white shrink-0`}
            style={{ backgroundColor: mf.avatarColor || '#00A884' }}
          >
            {mf.avatarUrl ? (
              <img
                src={mf.avatarUrl}
                alt={mf.fullName}
                className="w-full h-full object-cover"
              />
            ) : (
              mf.fullName.charAt(0).toUpperCase()
            )}
          </span>
        ))}
      </span>
      <span className="truncate font-medium">{label}</span>
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        className="mt-0.5 text-left"
        title="View mutual friends"
      >
        {inner}
      </button>
    );
  }
  return <div className="mt-0.5">{inner}</div>;
};

export const MutualFriendsModal: React.FC<{
  targetName: string;
  friends: FriendProfileLite[];
  loading?: boolean;
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
}> = ({ targetName, friends, loading = false, onClose, onOpenProfile }) => {
  return (
    <div
      className="fixed inset-0 z-[160] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[75vh] flex flex-col rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] shadow-2xl overflow-hidden animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#222E35] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
              Mutual Friends
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
              {loading
                ? `Checking connections with ${targetName}...`
                : `${friends.length} mutual ${friends.length === 1 ? 'friend' : 'friends'} with ${targetName}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {loading ? (
            <div className="py-10 flex items-center justify-center text-slate-500 dark:text-[#8696A0] gap-2 text-xs">
              <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
              Loading mutual friends...
            </div>
          ) : friends.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <Users className="w-7 h-7 mx-auto text-slate-400 dark:text-[#8696A0] opacity-70" />
              <p className="text-xs font-medium text-slate-700 dark:text-[#E9EDEF]">
                No mutual friends yet
              </p>
            </div>
          ) : (
            friends.map((mf) => (
              <button
                key={mf.uid}
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProfile(mf.uid);
                }}
                className="w-full p-2.5 rounded-xl flex items-center gap-3 hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors text-left"
              >
                <Avatar
                  name={mf.fullName}
                  src={mf.avatarUrl}
                  color={mf.avatarColor}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                    {mf.fullName}
                  </p>
                  {mf.username && (
                    <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                      {mf.username}
                    </p>
                  )}
                </div>
                <span className="text-[11px] font-medium text-emerald-600 dark:text-[#25D366] shrink-0">
                  View
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface FacebookFriendsHubProps {
  currentUser: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
  };
  friendEdges: FacebookFriendEdge[];
  mutualMap: Record<string, MutualFriendsSummary>;
  mutualLoading?: boolean;
  candidates: DiscoverProfile[];
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  busyUids: Set<string>;
  peerVerifiedMap?: Record<string, boolean>;
  initialSection?: 'requests' | 'suggestions' | 'all' | 'sent';
  onSendRequest: (profile: DiscoverProfile) => Promise<void> | void;
  onAcceptRequest: (edge: FacebookFriendEdge) => Promise<void> | void;
  onRemoveEdge: (edge: FacebookFriendEdge, kind: 'decline' | 'cancel' | 'unfriend') => Promise<void> | void;
  onOpenProfile: (uid: string, initial?: DiscoverProfile | null) => void;
  onMessagePeer: (profile: DiscoverProfile) => void;
}

export const FacebookFriendsHub: React.FC<FacebookFriendsHubProps> = ({
  currentUser,
  friendEdges,
  mutualMap,
  mutualLoading = false,
  candidates,
  blockedUids,
  blockedByPeerUids,
  busyUids,
  peerVerifiedMap,
  initialSection,
  onSendRequest,
  onAcceptRequest,
  onRemoveEdge,
  onOpenProfile,
  onMessagePeer,
}) => {
  const incomingRequests = useMemo(
    () =>
      friendEdges
        .filter((e) => e.status === 'pending' && e.targetUid === currentUser.uid)
        .sort((a, b) => b.createdAtMs - a.createdAtMs),
    [friendEdges, currentUser.uid]
  );

  const sentRequests = useMemo(
    () =>
      friendEdges
        .filter((e) => e.status === 'pending' && e.followerUid === currentUser.uid)
        .sort((a, b) => b.createdAtMs - a.createdAtMs),
    [friendEdges, currentUser.uid]
  );

  const acceptedFriends = useMemo(
    () =>
      friendEdges
        .filter((e) => e.status === 'accepted')
        .map((edge) => ({ edge, peer: getPeerFromEdge(edge, currentUser.uid) }))
        .sort((a, b) => a.peer.fullName.localeCompare(b.peer.fullName)),
    [friendEdges, currentUser.uid]
  );

  const connectedUidSet = useMemo(() => {
    const s = new Set<string>([currentUser.uid]);
    friendEdges.forEach((e) => {
      s.add(e.followerUid);
      s.add(e.targetUid);
    });
    return s;
  }, [friendEdges, currentUser.uid]);

  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(() => new Set());
  const [section, setSection] = useState<'requests' | 'suggestions' | 'all' | 'sent'>(
    initialSection || (incomingRequests.length > 0 ? 'requests' : 'suggestions')
  );
  const [friendsSearch, setFriendsSearch] = useState('');
  const [unfriendConfirmEdgeId, setUnfriendConfirmEdgeId] = useState<string | null>(null);
  const [activeMutualTarget, setActiveMutualTarget] = useState<{
    name: string;
    friends: FriendProfileLite[];
  } | null>(null);

  const suggestions = useMemo(() => {
    return candidates
      .filter((p) => {
        if (!p.uid || connectedUidSet.has(p.uid)) return false;
        if (blockedUids.has(p.uid) || blockedByPeerUids.has(p.uid)) return false;
        if (dismissedSuggestions.has(p.uid)) return false;
        return true;
      })
      .sort((a, b) => {
        const ma = mutualMap[a.uid]?.count || 0;
        const mb = mutualMap[b.uid]?.count || 0;
        if (mb !== ma) return mb - ma;
        return a.fullName.localeCompare(b.fullName);
      });
  }, [candidates, connectedUidSet, blockedUids, blockedByPeerUids, dismissedSuggestions, mutualMap]);

  const filteredFriends = useMemo(() => {
    const q = friendsSearch.trim().toLowerCase();
    if (!q) return acceptedFriends;
    return acceptedFriends.filter(
      ({ peer }) =>
        peer.fullName.toLowerCase().includes(q) ||
        peer.username.toLowerCase().includes(q)
    );
  }, [acceptedFriends, friendsSearch]);

  const toDiscoverProfile = (peer: FriendProfileLite): DiscoverProfile => ({
    uid: peer.uid,
    fullName: peer.fullName,
    username: peer.username,
    usernameLower: peer.username.replace(/^@/, '').toLowerCase(),
    avatarUrl: peer.avatarUrl,
    avatarColor: peer.avatarColor,
    about: '',
    verified: Boolean(peerVerifiedMap?.[peer.uid]),
    accountPrivacy: 'public',
    discoverable: true,
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
  });

  return (
    <div className="space-y-4">
      {/* Header + Facebook-style sub-navigation pills */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-[#E9EDEF] flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600 dark:text-[#25D366]" />
              Friends
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">
              Friend requests, mutual friends &amp; people you may know
            </p>
          </div>
          {mutualLoading && (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-[#8696A0]">
              <Loader2 className="w-3 h-3 animate-spin text-[#25D366]" />
              Syncing mutuals
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {[
            {
              id: 'requests' as const,
              label: 'Friend Requests',
              count: incomingRequests.length,
              highlight: incomingRequests.length > 0,
            },
            {
              id: 'suggestions' as const,
              label: 'Suggestions',
              count: suggestions.length,
              highlight: false,
            },
            {
              id: 'all' as const,
              label: 'All Friends',
              count: acceptedFriends.length,
              highlight: false,
            },
            {
              id: 'sent' as const,
              label: 'Sent',
              count: sentRequests.length,
              highlight: false,
            },
          ].map((pill) => {
            const active = section === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setSection(pill.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${
                  active
                    ? 'bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A]'
                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#D1D7DB] hover:bg-slate-200 dark:hover:bg-[#2A3942]'
                }`}
              >
                <span>{pill.label}</span>
                {pill.count > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                      active
                        ? 'bg-white/25 dark:bg-[#0B141A]/20 text-white dark:text-[#0B141A]'
                        : pill.highlight
                          ? 'bg-rose-500 text-white'
                          : 'bg-slate-200 dark:bg-[#111B21] text-slate-700 dark:text-[#8696A0]'
                    }`}
                  >
                    {pill.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ===== FRIEND REQUESTS SECTION ===== */}
      {section === 'requests' && (
        <div className="space-y-2.5">
          {incomingRequests.length === 0 ? (
            <div className="p-10 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-center space-y-2">
              <UserPlus className="w-8 h-8 text-slate-400 dark:text-[#8696A0] mx-auto opacity-75" />
              <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                No new friend requests
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                When someone sends you a friend request, it will appear here.
              </p>
              {suggestions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSection('suggestions')}
                  className="mt-2 px-4 py-2 rounded-xl bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A] text-xs font-bold hover:opacity-90"
                >
                  Browse Suggestions
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {incomingRequests.map((req) => {
                const mutual = mutualMap[req.followerUid];
                const busy = busyUids.has(req.followerUid);
                return (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] flex flex-col gap-3"
                  >
                    <div
                      onClick={() => onOpenProfile(req.followerUid)}
                      className="flex items-start gap-3 cursor-pointer min-w-0"
                    >
                      <Avatar
                        name={req.followerName || 'Nexus User'}
                        src={req.followerAvatarUrl}
                        color={req.followerAvatarColor}
                        size="lg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                              {req.followerName || 'Nexus User'}
                            </p>
                            {peerVerifiedMap?.[req.followerUid] && <VerifiedBadge size="xs" />}
                          </div>
                          <span className="text-[11px] text-slate-400 dark:text-[#8696A0] shrink-0">
                            {formatShortAge(req.createdAtMs)}
                          </span>
                        </div>
                        {req.followerUsername && (
                          <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                            {req.followerUsername}
                          </p>
                        )}
                        <MutualFriendsStack
                          summary={mutual}
                          size="xs"
                          onClick={
                            mutual && mutual.count > 0
                              ? () =>
                                  setActiveMutualTarget({
                                    name: req.followerName || 'Nexus User',
                                    friends: mutual.friends,
                                  })
                              : undefined
                          }
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onAcceptRequest(req)}
                        className="py-2 rounded-xl bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-60 transition-opacity"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        Confirm
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onRemoveEdge(req, 'decline')}
                        className="py-2 rounded-xl bg-slate-100 dark:bg-[#202C33] text-slate-800 dark:text-[#E9EDEF] text-xs font-semibold hover:bg-rose-500/15 hover:text-rose-500 dark:hover:text-rose-300 disabled:opacity-60 transition-colors"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===== PEOPLE YOU MAY KNOW (SUGGESTIONS) ===== */}
      {section === 'suggestions' && (
        <div className="space-y-3">
          {suggestions.length === 0 ? (
            <div className="p-10 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-center space-y-2">
              <Sparkles className="w-8 h-8 text-slate-400 dark:text-[#8696A0] mx-auto opacity-75" />
              <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                No more suggestions right now
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                New members who join Discover will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {suggestions.map((prof) => {
                const mutual = mutualMap[prof.uid];
                const busy = busyUids.has(prof.uid);
                return (
                  <div
                    key={prof.uid}
                    className="p-3.5 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] hover:border-emerald-500/40 dark:hover:border-[#25D366]/40 flex flex-col gap-3 transition-colors"
                  >
                    <div
                      onClick={() => onOpenProfile(prof.uid, prof)}
                      className="flex items-start gap-3 cursor-pointer min-w-0"
                    >
                      <Avatar
                        name={prof.fullName}
                        src={prof.avatarUrl}
                        color={prof.avatarColor}
                        size="lg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                            {prof.fullName}
                          </p>
                          {(prof.verified || peerVerifiedMap?.[prof.uid]) && (
                            <VerifiedBadge size="xs" />
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                          {prof.username}
                        </p>
                        <MutualFriendsStack
                          summary={mutual}
                          size="xs"
                          onClick={
                            mutual && mutual.count > 0
                              ? () =>
                                  setActiveMutualTarget({
                                    name: prof.fullName,
                                    friends: mutual.friends,
                                  })
                              : undefined
                          }
                        />
                        {(!mutual || mutual.count === 0) && prof.about && (
                          <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate mt-0.5">
                            {prof.about}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onSendRequest(prof)}
                        className="py-2 rounded-xl bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-60 transition-opacity"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <UserPlus className="w-3.5 h-3.5" />
                        )}
                        Add Friend
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDismissedSuggestions((prev) => {
                            const next = new Set(prev);
                            next.add(prof.uid);
                            return next;
                          })
                        }
                        className="py-2 rounded-xl bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#D1D7DB] text-xs font-semibold hover:bg-slate-200 dark:hover:bg-[#2A3942] transition-colors"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===== ALL FRIENDS SECTION ===== */}
      {section === 'all' && (
        <div className="space-y-3">
          {acceptedFriends.length > 0 && (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 dark:text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={friendsSearch}
                onChange={(e) => setFriendsSearch(e.target.value)}
                placeholder={`Search ${acceptedFriends.length} friends...`}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-xs text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0] focus:outline-none focus:border-emerald-500 dark:focus:border-[#25D366]"
              />
            </div>
          )}

          {filteredFriends.length === 0 ? (
            <div className="p-10 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-center space-y-2">
              <Users className="w-8 h-8 text-slate-400 dark:text-[#8696A0] mx-auto opacity-75" />
              <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                {acceptedFriends.length === 0
                  ? 'No friends added yet'
                  : 'No friends match your search'}
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                {acceptedFriends.length === 0
                  ? 'Send a friend request in Suggestions to start building your circle.'
                  : 'Try another name or @username.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredFriends.map(({ edge, peer }) => {
                const mutual = mutualMap[peer.uid];
                const busy = busyUids.has(peer.uid);
                const confirming = unfriendConfirmEdgeId === edge.id;
                return (
                  <div
                    key={edge.id}
                    className="p-3 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] flex items-center justify-between gap-3"
                  >
                    <div
                      onClick={() => onOpenProfile(peer.uid)}
                      className="flex items-center gap-3 min-w-0 cursor-pointer flex-1"
                    >
                      <Avatar
                        name={peer.fullName}
                        src={peer.avatarUrl}
                        color={peer.avatarColor}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                            {peer.fullName}
                          </p>
                          {peerVerifiedMap?.[peer.uid] && <VerifiedBadge size="xs" />}
                        </div>
                        {peer.username && (
                          <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                            {peer.username}
                          </p>
                        )}
                        <MutualFriendsStack
                          summary={mutual}
                          size="xs"
                          onClick={
                            mutual && mutual.count > 0
                              ? () =>
                                  setActiveMutualTarget({
                                    name: peer.fullName,
                                    friends: mutual.friends,
                                  })
                              : undefined
                          }
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onMessagePeer(toDiscoverProfile(peer))}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-emerald-600 dark:text-[#25D366]"
                        title="Message"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>

                      {confirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setUnfriendConfirmEdgeId(null);
                              await onRemoveEdge(edge, 'unfriend');
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-rose-500 text-white text-[11px] font-bold hover:bg-rose-600 disabled:opacity-60"
                          >
                            {busy ? '...' : 'Remove'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setUnfriendConfirmEdgeId(null)}
                            className="px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-[#8696A0] text-[11px] font-semibold"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setUnfriendConfirmEdgeId(edge.id)}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-rose-500/15 text-slate-700 dark:text-[#D1D7DB] hover:text-rose-500 dark:hover:text-rose-300 text-xs font-semibold flex items-center gap-1 transition-colors"
                          title="Unfriend"
                        >
                          <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#25D366]" />
                          <span className="hidden sm:inline">Friends</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===== SENT REQUESTS SECTION ===== */}
      {section === 'sent' && (
        <div className="space-y-2.5">
          {sentRequests.length === 0 ? (
            <div className="p-10 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] text-center space-y-2">
              <Clock className="w-8 h-8 text-slate-400 dark:text-[#8696A0] mx-auto opacity-75" />
              <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                No sent friend requests
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                Requests you send will show up here until they are accepted.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {sentRequests.map((req) => {
                const mutual = mutualMap[req.targetUid];
                const busy = busyUids.has(req.targetUid);
                return (
                  <div
                    key={req.id}
                    className="p-3 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] flex items-center justify-between gap-3"
                  >
                    <div
                      onClick={() => onOpenProfile(req.targetUid)}
                      className="flex items-center gap-3 min-w-0 cursor-pointer flex-1"
                    >
                      <Avatar
                        name={req.targetName || 'Nexus User'}
                        src={req.targetAvatarUrl}
                        color={req.targetAvatarColor}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                          {req.targetName || 'Nexus User'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                          Sent {formatShortAge(req.createdAtMs)}
                          {req.targetUsername ? ` · ${req.targetUsername}` : ''}
                        </p>
                        <MutualFriendsStack
                          summary={mutual}
                          size="xs"
                          onClick={
                            mutual && mutual.count > 0
                              ? () =>
                                  setActiveMutualTarget({
                                    name: req.targetName || 'Nexus User',
                                    friends: mutual.friends,
                                  })
                              : undefined
                          }
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onRemoveEdge(req, 'cancel')}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-rose-500/15 text-slate-700 dark:text-[#E9EDEF] hover:text-rose-500 dark:hover:text-rose-300 text-xs font-semibold flex items-center gap-1 shrink-0 disabled:opacity-60 transition-colors"
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserMinus className="w-3.5 h-3.5" />
                      )}
                      Cancel
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeMutualTarget && (
        <MutualFriendsModal
          targetName={activeMutualTarget.name}
          friends={activeMutualTarget.friends}
          onClose={() => setActiveMutualTarget(null)}
          onOpenProfile={(uid) => onOpenProfile(uid)}
        />
      )}
    </div>
  );
};
