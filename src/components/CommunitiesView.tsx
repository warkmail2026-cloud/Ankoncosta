import React, { useCallback, useRef, useState } from 'react';
import {
  Users,
  Plus,
  Megaphone,
  ChevronRight,
  X,
  Link2,
  Check,
  Shield,
  ArrowLeft,
  AlertCircle,
} from 'lucide-react';
import { Community, FeatureFlagsConfig } from '../types';
import { canUseFeature } from '../services/featureService';
import { OverflowMenu } from './OverflowMenu';
import { usePreservedScroll } from '../hooks/useScrollRestoration';
import { useBackOverlay, useNavigation } from '../contexts/NavigationContext';

interface CommunitiesViewProps {
  communities: Community[];
  featureFlags?: FeatureFlagsConfig;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
  onCreateCommunity: (name: string, description: string, initialGroupName: string) => void;
  onToggleJoinCommunity: (communityId: string) => void;
  onOpenGroupChat: (groupId: string, groupName: string, color: string) => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
  onOpenNewGroup: () => void;
  onOpenStarred: () => void;
  onOpenAdmin: () => void;
  onOpenQrConnect?: () => void;
  onLogout?: () => void;
  hasDynamicBackground?: boolean;
}

export const CommunitiesView: React.FC<CommunitiesViewProps> = ({
  communities,
  featureFlags,
  isAdminUser = false,
  isVerifiedUser = false,
  onCreateCommunity,
  onToggleJoinCommunity,
  onOpenGroupChat,
  onOpenSettings,
  onOpenProfile,
  onOpenNewGroup,
  onOpenStarred,
  onOpenAdmin,
  onOpenQrConnect,
  onLogout,
  hasDynamicBackground = false,
}) => {
  const nav = useNavigation();
  const selectedCommunityId =
    nav.currentRoute.surface === 'main' && nav.currentRoute.tab === 'communities'
      ? nav.currentRoute.communityId ?? null
      : null;
  const setSelectedCommunityId = useCallback(
    (id: string | null) => {
      nav.navigate({ surface: 'main', tab: 'communities', communityId: id });
    },
    [nav]
  );
  const detailScrollRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  usePreservedScroll(listScrollRef, 'communities:list', { disabled: Boolean(selectedCommunityId) });
  usePreservedScroll(detailScrollRef, `communities:detail:${selectedCommunityId || 'none'}`, {
    disabled: !selectedCommunityId,
  });
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newGroupName, setNewGroupName] = useState('General Hangout');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useBackOverlay(
    createOpen,
    () => setCreateOpen(false),
    'communities-create-modal'
  );

  const commGate = canUseFeature(featureFlags, 'social', 'communities', {
    isAdmin: isAdminUser,
    isVerified: isVerifiedUser,
  });

  const activeProfileCommunity = communities.find((c) => c.id === selectedCommunityId);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateCommunity(
      newName.trim(),
      newDesc.trim() || 'Community group space for friends and collaborators.',
      newGroupName.trim() || 'General Hangout'
    );
    setNewName('');
    setNewDesc('');
    setNewGroupName('General Hangout');
    setCreateOpen(false);
  };

  const handleCopyInvite = (community: Community) => {
    navigator.clipboard?.writeText(community.inviteLink).catch(() => {});
    setCopiedId(community.id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  if (activeProfileCommunity) {
    return (
      <div className="flex flex-col h-full w-full max-w-full overflow-x-hidden bg-white dark:bg-[#111B21]">
        {/* Community Profile Header */}
        <header className="safe-header flex items-center gap-2 sm:gap-3 px-3 bg-white dark:bg-[#202C33] border-b border-slate-200 dark:border-[#2A3942] shrink-0">
          <button
            type="button"
            onClick={() => nav.goBack()}
            aria-label="Back to communities"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-[17px] font-display font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
            Community info
          </h2>
        </header>

        <div key="community-detail-scroll" ref={detailScrollRef} className="flex-1 min-h-0 overflow-y-auto scroll-gpu-list custom-scrollbar pb-24">
          {/* Hero Profile Card */}
          <div className="px-6 py-7 flex flex-col items-center text-center border-b border-slate-100 dark:border-[#202C33]">
            <div
              className="w-20 h-20 rounded-2xl flex items-center justify-center text-white shadow-md mb-4"
              style={{ backgroundColor: activeProfileCommunity.avatarColor }}
            >
              <Users className="w-10 h-10" />
            </div>
            <h3 className="text-xl font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
              {activeProfileCommunity.name}
            </h3>
            <p className="text-sm text-slate-500 dark:text-[#8696A0] mt-1 tabular-nums">
              Community · {activeProfileCommunity.membersCount} members · {activeProfileCommunity.groups.length} groups
            </p>

            <div className="flex items-center gap-3 mt-5">
              <button
                type="button"
                disabled={!commGate.allowed}
                onClick={() => onToggleJoinCommunity(activeProfileCommunity.id)}
                className={`px-5 py-2.5 rounded-full text-sm font-semibold transition-colors disabled:opacity-45 ${
                  activeProfileCommunity.isJoined
                    ? 'bg-slate-100 dark:bg-[#202C33] text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942]'
                    : 'bg-[#25D366] text-[#0B141A] hover:bg-[#1ebe5d]'
                }`}
              >
                {activeProfileCommunity.isJoined ? 'Joined' : 'Join community'}
              </button>
              <button
                type="button"
                onClick={() => handleCopyInvite(activeProfileCommunity)}
                className="px-4 py-2.5 rounded-full bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF] text-sm font-medium flex items-center gap-2 hover:bg-slate-200 dark:hover:bg-[#2A3942]"
              >
                {copiedId === activeProfileCommunity.id ? (
                  <>
                    <Check className="w-4 h-4 text-[#25D366]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" />
                    <span>Invite link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Description */}
          <div className="px-5 py-4 border-b border-slate-100 dark:border-[#202C33]">
            <p className="text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1">
              Description
            </p>
            <p className="text-sm text-slate-800 dark:text-[#E9EDEF] leading-relaxed">
              {activeProfileCommunity.description}
            </p>
            <p className="text-xs text-slate-400 dark:text-[#8696A0] mt-2">
              Created {activeProfileCommunity.createdAt}
            </p>
          </div>

          {/* Groups inside Community */}
          <div className="pt-3">
            <h4 className="px-5 py-2 text-xs font-semibold text-slate-500 dark:text-[#8696A0]">
              Groups in this community
            </h4>
            <div className="divide-y divide-slate-100 dark:divide-[#202C33]/50">
              {activeProfileCommunity.groups.map((grp) => (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() =>
                    onOpenGroupChat(grp.id, grp.name, grp.avatarColor)
                  }
                  className="w-full flex items-center gap-3.5 px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-[#202C33]/60 text-left transition-colors"
                >
                  <div
                    className="w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0"
                    style={{
                      backgroundColor: grp.isAnnouncement
                        ? 'rgba(37, 211, 102, 0.16)'
                        : grp.avatarColor,
                    }}
                  >
                    {grp.isAnnouncement ? (
                      <Megaphone className="w-5 h-5 text-[#25D366]" />
                    ) : (
                      <Users className="w-5 h-5" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {grp.name}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-[#8696A0] tabular-nums">
                        {grp.lastMessageTime}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate mt-0.5">
                      {grp.lastMessage}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative flex flex-col h-full w-full max-w-full overflow-x-hidden ${
        hasDynamicBackground
          ? 'bg-white/75 dark:bg-[#111B21]/75 backdrop-blur-[2px]'
          : 'bg-white dark:bg-[#111B21]'
      }`}
    >
      {/* Header */}
      <header
        className={`relative z-20 safe-header flex items-center justify-between gap-2 px-3.5 sm:px-4 border-b border-slate-100 dark:border-[#202C33] shrink-0 ${
          hasDynamicBackground
            ? 'bg-white/85 dark:bg-[#111B21]/85 backdrop-blur-md'
            : 'bg-white dark:bg-[#111B21]'
        }`}
      >
        <h1 className="text-[20px] font-display font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
          Communities
        </h1>
        <div className="flex items-center gap-1 shrink-0">
          {commGate.allowed && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-3 py-1.5 rounded-full bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#25D366]/25 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Create</span>
            </button>
          )}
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
      </header>

      {/* Scrollable Communities List */}
      <div
        key="communities-list-scroll"
        ref={listScrollRef}
        className={`flex-1 min-h-0 overflow-y-auto scroll-gpu-list custom-scrollbar pb-[max(6rem,calc(5rem+env(safe-area-inset-bottom,0px)))] space-y-2.5 ${
          hasDynamicBackground ? 'bg-slate-50/70 dark:bg-[#0B141A]/70' : 'bg-slate-50 dark:bg-[#0B141A]'
        }`}
      >
        {!commGate.allowed && (
          <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center gap-2 text-xs text-amber-400">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{commGate.reason || 'Communities are temporarily restricted by administrator.'}</span>
          </div>
        )}

        {/* New Community CTA Row */}
        {commGate.allowed && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="w-full flex items-center gap-3.5 px-4 py-4 bg-white dark:bg-[#111B21] hover:bg-slate-50 dark:hover:bg-[#202C33]/60 transition-colors text-left"
          >
            <div className="relative w-12 h-12 rounded-2xl bg-slate-200 dark:bg-[#202C33] flex items-center justify-center text-slate-600 dark:text-[#8696A0]">
              <Users className="w-6 h-6" />
              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#25D366] text-[#0B141A] border-2 border-white dark:border-[#111B21] flex items-center justify-center">
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
              </span>
            </div>
            <div>
              <p className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E9EDEF]">
                New community
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                Bring related groups and announcements together
              </p>
            </div>
          </button>
        )}

        {/* Community Cards */}
        {communities.map((community) => (
          <section
            key={community.id}
            className="bg-white dark:bg-[#111B21] border-y border-slate-100 dark:border-[#202C33]"
          >
            {/* Community Profile Header */}
            <button
              type="button"
              onClick={() => setSelectedCommunityId(community.id)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-[#202C33]/80 hover:bg-slate-50 dark:hover:bg-[#202C33]/40 text-left transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: community.avatarColor }}
                >
                  <Users className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[16px] font-display font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                      {community.name}
                    </h2>
                    {community.isJoined && (
                      <Shield className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0] tabular-nums mt-0.5">
                    {community.membersCount} members · Tap for community profile
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 dark:text-[#8696A0] shrink-0" />
            </button>

            {/* Groups Inside Community */}
            <div className="divide-y divide-slate-100 dark:divide-[#202C33]/40">
              {community.groups.map((grp) => (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() =>
                    onOpenGroupChat(grp.id, grp.name, grp.avatarColor)
                  }
                  className="w-full flex items-center gap-3.5 px-4 py-3 hover:bg-slate-50 dark:hover:bg-[#202C33]/50 text-left transition-colors"
                >
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
                    style={{
                      backgroundColor: grp.isAnnouncement
                        ? 'rgba(37, 211, 102, 0.16)'
                        : grp.avatarColor,
                    }}
                  >
                    {grp.isAnnouncement ? (
                      <Megaphone className="w-4 h-4 text-[#25D366]" />
                    ) : (
                      <Users className="w-4 h-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14.5px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {grp.name}
                      </span>
                      <span className="text-[11.5px] tabular-nums text-slate-500 dark:text-[#8696A0]">
                        {grp.lastMessageTime}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-[13px] text-slate-500 dark:text-[#8696A0] truncate">
                        {grp.lastMessage}
                      </p>
                      {grp.unreadCount > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-[10.5px] font-bold flex items-center justify-center tabular-nums">
                          {grp.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Create Community Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleCreateSubmit}
            className="w-full max-w-md bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                Create community
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-[#8696A0] mb-1.5">
                Community name
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Weekend Photographers"
                className="w-full h-11 px-4 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-[#8696A0] mb-1.5">
                Description
              </label>
              <textarea
                rows={3}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="What is this community about?"
                className="w-full p-3.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-[#8696A0] mb-1.5">
                First group name
              </label>
              <input
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="General Hangout"
                className="w-full h-11 px-4 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2.5 rounded-full text-sm font-medium text-slate-600 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-6 py-2.5 rounded-full bg-[#25D366] text-[#0B141A] text-sm font-semibold hover:bg-[#1ebe5d]"
              >
                Create community
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
