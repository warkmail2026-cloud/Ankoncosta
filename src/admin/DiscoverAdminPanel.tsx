import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  Film,
  Flag,
  Globe,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  AdminUser,
  Community,
  ContentReport,
  DEFAULT_DISCOVER_MODULE_CONFIG,
  DiscoverModuleConfig,
  DiscoverPost,
  DiscoverProfile,
  DiscoverVideo,
} from '../types';
import {
  deleteDiscoverPostAdmin,
  deletePostComment,
  fetchAdminDiscoverPosts,
  fetchAdminDiscoverProfiles,
  setDiscoverPostModerationStatus,
} from '../services/discoverService';
import {
  deleteOwnOrAdminDiscoverVideo,
  deleteVideoComment,
  fetchAdminDiscoverVideos,
  updateDiscoverVideoAdmin,
} from '../services/discoverVideoService';
import {
  resolveReportInFirestore,
  subscribeReportsForAdmin,
} from '../services/firebaseUserService';
import {
  DiscoverAdminAnalyticsSummary,
  fetchDiscoverAnalyticsSummary,
  saveDiscoverModuleConfig,
} from '../services/discoverSocialExtrasService';
import {
  deleteCommunityFromFirestore,
  setCommunitySuspendedInFirestore,
} from '../services/chatService';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface DiscoverAdminPanelProps {
  discoverEnabled: boolean;
  onToggleDiscoverGlobal: (enabled: boolean) => Promise<void>;
  moduleConfig?: DiscoverModuleConfig;
  onSaveModuleConfig?: (next: DiscoverModuleConfig) => Promise<void>;
  communities: Community[];
  reports?: ContentReport[];
  onResolveReport?: (id: string, status: 'Resolved' | 'Dismissed') => Promise<void> | void;
  onUpdateUserModeration: (
    uid: string,
    patch: { status: AdminUser['status']; verified: boolean; role: AdminUser['role'] }
  ) => Promise<void>;
  onAuditLog: (action: string, target: string, details: string) => void;
}

export const DiscoverAdminPanel: React.FC<DiscoverAdminPanelProps> = ({
  discoverEnabled,
  onToggleDiscoverGlobal,
  moduleConfig = DEFAULT_DISCOVER_MODULE_CONFIG,
  onSaveModuleConfig,
  communities,
  reports,
  onResolveReport,
  onUpdateUserModeration,
  onAuditLog,
}) => {
  const [subTab, setSubTab] = useState<'posts' | 'videos' | 'reports' | 'communities' | 'people' | 'settings'>('posts');
  const [posts, setPosts] = useState<DiscoverPost[]>([]);
  const [videos, setVideos] = useState<DiscoverVideo[]>([]);
  const [profiles, setProfiles] = useState<DiscoverProfile[]>([]);
  const [fallbackReports, setFallbackReports] = useState<ContentReport[]>([]);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<DiscoverAdminAnalyticsSummary | null>(null);
  const [draftConfig, setDraftConfig] = useState<DiscoverModuleConfig>(moduleConfig);
  const [newCategory, setNewCategory] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [configSavedNotice, setConfigSavedNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [togglingGlobal, setTogglingGlobal] = useState(false);
  const [actionError, setActionError] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'warning' | 'primary';
    run: () => Promise<void>;
  } | null>(null);

  useEffect(() => {
    setDraftConfig(moduleConfig);
  }, [moduleConfig]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [postList, videoList, profileList, summary] = await Promise.all([
        fetchAdminDiscoverPosts(100),
        fetchAdminDiscoverVideos(80),
        fetchAdminDiscoverProfiles(120),
        fetchDiscoverAnalyticsSummary().catch(() => null),
      ]);
      setPosts(postList);
      setVideos(videoList);
      setProfiles(profileList);
      setAnalytics(summary);
    } catch (err) {
      console.error('Failed to load Discover admin datasets:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (reports) return;
    return subscribeReportsForAdmin(setFallbackReports);
  }, [reports]);

  const effectiveReports = reports ?? fallbackReports;

  const resolveReportItem = async (id: string, status: 'Resolved' | 'Dismissed') => {
    if (onResolveReport) {
      await onResolveReport(id, status);
    } else {
      await resolveReportInFirestore(id, status);
      setFallbackReports((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      onAuditLog('resolve_report', `reports/${id}`, `Marked report ${status}`);
    }
  };

  const handleGlobalToggle = async () => {
    if (togglingGlobal) return;
    setTogglingGlobal(true);
    setActionError('');
    try {
      const next = !discoverEnabled;
      await onToggleDiscoverGlobal(next);
      setDraftConfig((prev) => ({ ...prev, discoverEnabled: next }));
      onAuditLog(
        next ? 'DISCOVER_ENABLED' : 'DISCOVER_DISABLED',
        'app_config/system',
        `Toggled Nexus Discover module ${next ? 'ON' : 'OFF'}`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to toggle Discover module.');
    } finally {
      setTogglingGlobal(false);
    }
  };

  const handlePostStatus = async (
    post: DiscoverPost,
    status: 'published' | 'hidden' | 'removed'
  ) => {
    setActionError('');
    try {
      await setDiscoverPostModerationStatus(post.id, status);
      setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, status } : p)));
      onAuditLog(
        'DISCOVER_POST_MODERATED',
        post.id,
        `Set post by ${post.authorUsername} to "${status}"`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update post status.');
    }
  };

  const handleDeletePost = (post: DiscoverPost) => {
    setPendingAction({
      title: 'Delete Discover post?',
      description: `Permanently remove this post by ${post.authorUsername}? This cannot be undone.`,
      confirmLabel: 'Delete Post',
      tone: 'danger',
      run: async () => {
        await deleteDiscoverPostAdmin(post.id);
        setPosts((prev) => prev.filter((p) => p.id !== post.id));
        onAuditLog(
          'DISCOVER_POST_DELETED',
          post.id,
          `Permanently deleted Discover post by ${post.authorUsername}`
        );
      },
    });
  };

  const handleVideoModeration = async (
    video: DiscoverVideo,
    patch: { status?: 'published' | 'hidden' | 'removed'; featured?: boolean }
  ) => {
    try {
      setActionError('');
      await updateDiscoverVideoAdmin(video.id, patch);
      setVideos((prev) => prev.map((v) => (v.id === video.id ? { ...v, ...patch } : v)));
      onAuditLog(
        'DISCOVER_VIDEO_MODERATED',
        video.id,
        `Updated video by ${video.authorUsername}: ${JSON.stringify(patch)}`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update video.');
    }
  };

  const handleDeleteVideo = (video: DiscoverVideo) => {
    setPendingAction({
      title: 'Delete Discover video?',
      description: `Permanently delete this short video by ${video.authorUsername}?`,
      confirmLabel: 'Delete Video',
      tone: 'danger',
      run: async () => {
        await deleteOwnOrAdminDiscoverVideo(video.id);
        setVideos((prev) => prev.filter((v) => v.id !== video.id));
        onAuditLog(
          'DISCOVER_VIDEO_DELETED',
          video.id,
          `Permanently deleted Discover video by ${video.authorUsername}`
        );
      },
    });
  };

  const handleCommunitySuspend = async (com: Community) => {
    const next = !com.suspended;
    try {
      setActionError('');
      await setCommunitySuspendedInFirestore(com.id, next);
      onAuditLog(
        next ? 'COMMUNITY_SUSPENDED' : 'COMMUNITY_RESTORED',
        com.id,
        `${next ? 'Suspended' : 'Restored'} community "${com.name}"`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update community status.');
    }
  };

  const handleCommunityDelete = (com: Community) => {
    setPendingAction({
      title: `Delete community "${com.name}"?`,
      description: 'This permanently deletes the community and its metadata for all members.',
      confirmLabel: 'Delete Community',
      tone: 'danger',
      run: async () => {
        await deleteCommunityFromFirestore(com.id);
        onAuditLog('COMMUNITY_DELETED', com.id, `Deleted community "${com.name}"`);
      },
    });
  };

  const handleProfileModeration = async (
    prof: DiscoverProfile,
    nextSuspended: boolean,
    nextVerified: boolean
  ) => {
    setActionError('');
    try {
      await onUpdateUserModeration(prof.uid, {
        status: nextSuspended ? 'Suspended' : 'Active',
        verified: nextVerified,
        role: 'User',
      });
      setProfiles((prev) =>
        prev.map((p) =>
          p.uid === prof.uid ? { ...p, suspended: nextSuspended, verified: nextVerified } : p
        )
      );
      onAuditLog(
        'DISCOVER_ACCOUNT_MODERATED',
        prof.uid,
        `Updated ${prof.username}: suspended=${nextSuspended}, verified=${nextVerified}`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to moderate Discover profile.');
    }
  };

  const handleSaveModuleConfig = async () => {
    if (savingConfig) return;
    setSavingConfig(true);
    setConfigSavedNotice('');
    setActionError('');
    try {
      const payload: DiscoverModuleConfig = {
        ...draftConfig,
        discoverEnabled,
        updatedAtMs: Date.now(),
      };
      if (onSaveModuleConfig) {
        await onSaveModuleConfig(payload);
      } else {
        await saveDiscoverModuleConfig(payload);
      }
      onAuditLog(
        'DISCOVER_SETTINGS_UPDATED',
        'app_config/discover_settings',
        `Updated Discover controls (videos=${payload.videoUploadEnabled}, music=${payload.musicEnabled}, spotify=${payload.spotifyEnabled}, maxVideoMb=${payload.maxVideoSizeMb})`
      );
      setConfigSavedNotice('Discover module configuration saved and synced live.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save Discover module config.');
    } finally {
      setSavingConfig(false);
    }
  };

  const needle = search.trim().toLowerCase();
  const filteredPosts = posts.filter(
    (p) =>
      !needle ||
      p.caption.toLowerCase().includes(needle) ||
      p.authorName.toLowerCase().includes(needle) ||
      p.authorUsername.toLowerCase().includes(needle)
  );
  const filteredVideos = videos.filter(
    (v) =>
      !needle ||
      v.caption.toLowerCase().includes(needle) ||
      v.category.toLowerCase().includes(needle) ||
      v.authorName.toLowerCase().includes(needle) ||
      v.authorUsername.toLowerCase().includes(needle)
  );
  const filteredCommunities = communities.filter(
    (c) =>
      !needle ||
      c.name.toLowerCase().includes(needle) ||
      (c.category || '').toLowerCase().includes(needle)
  );
  const filteredProfiles = profiles.filter(
    (p) =>
      !needle ||
      p.fullName.toLowerCase().includes(needle) ||
      p.username.toLowerCase().includes(needle)
  );
  const discoverReports = effectiveReports.filter((r) => {
    const isDiscoverType =
      r.targetType === 'Post' ||
      r.targetType === 'Reel' ||
      r.targetType === 'Video' ||
      r.targetType === 'Comment' ||
      r.targetType === 'User' ||
      r.targetType === 'Community';
    if (!isDiscoverType) return false;
    if (!needle) return true;
    return (
      r.targetName.toLowerCase().includes(needle) ||
      r.reason.toLowerCase().includes(needle) ||
      (r.targetPreview || '').toLowerCase().includes(needle) ||
      r.reporterHandle.toLowerCase().includes(needle)
    );
  });
  const pendingDiscoverReportsCount = discoverReports.filter((r) => r.status === 'Pending').length;

  return (
    <div className="space-y-5">
      {/* Header & Global Switch */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 flex items-center justify-center shrink-0">
            <Compass className="w-5 h-5 text-[#25D366]" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#E9EDEF]">Nexus Discover Governance</h2>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Control Discover tabs (Explore, Reels, Music & Spotify), moderate posts/reels/comments, and resolve user reports.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={togglingGlobal}
            onClick={handleGlobalToggle}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
              discoverEnabled
                ? 'bg-[#25D366] text-[#0B141A] hover:bg-[#1FD060]'
                : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
            }`}
          >
            {togglingGlobal
              ? 'Updating...'
              : discoverEnabled
                ? 'Discover: Enabled'
                : 'Discover: Disabled'}
          </button>
          <button
            type="button"
            onClick={loadData}
            className="p-2 rounded-xl bg-[#202C33] text-[#E9EDEF] hover:bg-[#2A3942]"
            title="Refresh Discover datasets"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35]">
          <p className="text-xs text-[#8696A0]">Public Posts</p>
          <p className="text-xl font-bold text-[#E9EDEF] mt-1">
            {analytics ? analytics.totalPosts : posts.length}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35]">
          <p className="text-xs text-[#8696A0]">Reels / Videos</p>
          <p className="text-xl font-bold text-[#E9EDEF] mt-1">
            {analytics ? analytics.totalVideos : videos.length}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35]">
          <p className="text-xs text-[#8696A0]">Pending Reports</p>
          <p className="text-xl font-bold text-amber-400 mt-1">{pendingDiscoverReportsCount}</p>
        </div>
        <div className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35]">
          <p className="text-xs text-[#8696A0]">Discover Profiles</p>
          <p className="text-xl font-bold text-[#E9EDEF] mt-1">
            {analytics ? analytics.totalProfiles : profiles.length}
          </p>
        </div>
      </div>

      {/* Sub-tabs & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          {(
            [
              { id: 'posts', label: `Posts (${filteredPosts.length})` },
              { id: 'videos', label: `Reels (${filteredVideos.length})` },
              { id: 'reports', label: `Reports (${pendingDiscoverReportsCount})` },
              { id: 'communities', label: `Communities (${filteredCommunities.length})` },
              { id: 'people', label: `Accounts (${filteredProfiles.length})` },
              { id: 'settings', label: 'Controls & Config' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                subTab === t.id
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-[#111B21] text-[#8696A0] border border-[#222E35] hover:text-[#E9EDEF]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter posts, reels, reports..."
            className="w-full rounded-xl bg-[#111B21] border border-[#222E35] pl-9 pr-3 py-2 text-xs text-[#E9EDEF] placeholder-[#8696A0]"
          />
        </div>
      </div>

      {loading && subTab !== 'settings' ? (
        <div className="p-8 rounded-2xl bg-[#111B21] border border-[#222E35] text-center text-xs text-[#8696A0]">
          Loading Discover moderation data...
        </div>
      ) : subTab === 'posts' ? (
        <div className="space-y-3">
          {filteredPosts.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#111B21] border border-[#222E35] text-center text-xs text-[#8696A0]">
              No Discover posts found.
            </div>
          ) : (
            filteredPosts.map((post) => (
              <div
                key={post.id}
                className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-[#E9EDEF]">{post.authorName}</span>
                    <span className="text-xs text-[#8696A0]">{post.authorUsername}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        post.status === 'published'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-amber-500/15 text-amber-400'
                      }`}
                    >
                      {post.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#D1D7DB] line-clamp-2">
                    {post.caption || '[Media / Track post]'}
                  </p>
                  <p className="text-[11px] text-[#8696A0]">
                    {post.likesCount} likes • {post.commentsCount} comments • {post.sharesCount} shares
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {post.status === 'published' ? (
                    <button
                      type="button"
                      onClick={() => handlePostStatus(post, 'hidden')}
                      className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-amber-500/20 text-xs text-amber-300 flex items-center gap-1"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      Hide
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handlePostStatus(post, 'published')}
                      className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-emerald-500/20 text-xs text-emerald-300 flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Restore
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeletePost(post)}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs text-rose-300 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : subTab === 'videos' ? (
        <div className="space-y-3">
          {filteredVideos.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#111B21] border border-[#222E35] text-center text-xs text-[#8696A0]">
              No short-form Discover videos uploaded yet.
            </div>
          ) : (
            filteredVideos.map((vid) => (
              <div
                key={vid.id}
                className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Film className="w-4 h-4 text-[#25D366]" />
                    <span className="text-sm font-semibold text-[#E9EDEF]">{vid.authorName}</span>
                    <span className="text-xs text-[#8696A0]">{vid.authorUsername}</span>
                    <span className="px-2 py-0.5 rounded bg-[#202C33] text-[10px] font-medium text-[#25D366]">
                      {vid.category}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        vid.status === 'published'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-amber-500/15 text-amber-400'
                      }`}
                    >
                      {vid.status}
                    </span>
                    {vid.featured && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-[10px] font-semibold text-amber-300">
                        Featured
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#D1D7DB] line-clamp-2">
                    {vid.caption || '[Video clip]'}
                  </p>
                  <p className="text-[11px] text-[#8696A0]">
                    {vid.viewsCount} views • {vid.likesCount} likes • {vid.commentsCount} comments •{' '}
                    {vid.sharesCount} shares
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <button
                    type="button"
                    onClick={() => handleVideoModeration(vid, { featured: !vid.featured })}
                    className={`px-3 py-1.5 rounded-lg text-xs flex items-center gap-1 ${
                      vid.featured
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-[#202C33] text-[#E9EDEF] hover:text-amber-300'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" />
                    {vid.featured ? 'Unfeature' : 'Feature'}
                  </button>
                  {vid.status === 'published' ? (
                    <button
                      type="button"
                      onClick={() => handleVideoModeration(vid, { status: 'hidden' })}
                      className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-amber-500/20 text-xs text-amber-300 flex items-center gap-1"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      Hide
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleVideoModeration(vid, { status: 'published' })}
                      className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-emerald-500/20 text-xs text-emerald-300 flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Restore
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteVideo(vid)}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs text-rose-300 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : subTab === 'reports' ? (
        <div className="space-y-3">
          {discoverReports.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#111B21] border border-[#222E35] text-center space-y-2">
              <Flag className="w-8 h-8 text-[#25D366] mx-auto" />
              <p className="text-xs font-semibold text-[#E9EDEF]">No Discover reports match your filter</p>
              <p className="text-[11px] text-[#8696A0]">
                User reports for posts, reels, comments, and accounts appear here in real time.
              </p>
            </div>
          ) : (
            discoverReports.map((rep) => {
              const busy = busyReportId === rep.id;
              const isPostReport = rep.targetType === 'Post' && Boolean(rep.targetId);
              const isReelReport =
                (rep.targetType === 'Reel' || rep.targetType === 'Video') && Boolean(rep.targetId);
              const isCommentReport =
                rep.targetType === 'Comment' && Boolean(rep.targetId) && Boolean(rep.targetParentId);
              const targetUidToSuspend =
                rep.targetAuthorUid || (rep.targetType === 'User' ? rep.targetId : undefined);
              return (
                <div
                  key={rep.id}
                  className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#202C33] text-[10px] font-bold uppercase text-[#53BDEB]">
                        {rep.targetType === 'Comment' ? (
                          <MessageSquare className="w-3 h-3" />
                        ) : (
                          <Flag className="w-3 h-3" />
                        )}
                        {rep.targetType}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          rep.severity === 'High'
                            ? 'bg-rose-500/20 text-rose-300'
                            : rep.severity === 'Medium'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {rep.severity}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          rep.status === 'Pending'
                            ? 'bg-amber-500/15 text-amber-300'
                            : rep.status === 'Resolved'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-[#202C33] text-[#8696A0]'
                        }`}
                      >
                        {rep.status}
                      </span>
                      <span className="text-[11px] text-[#8696A0]">{rep.createdAt}</span>
                    </div>

                    <p className="text-sm font-semibold text-[#E9EDEF] truncate">{rep.targetName}</p>
                    <p className="text-xs text-[#D1D7DB]">{rep.reason}</p>
                    {rep.targetPreview && (
                      <div className="rounded-lg bg-[#0B141A] border border-[#222E35] px-3 py-1.5 text-xs text-[#8696A0] line-clamp-2">
                        “{rep.targetPreview}”
                      </div>
                    )}
                    <p className="text-[11px] text-[#8696A0]">Reported by {rep.reporterHandle}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isPostReport && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusyReportId(rep.id);
                            setActionError('');
                            try {
                              await setDiscoverPostModerationStatus(rep.targetId!, 'hidden');
                              setPosts((prev) =>
                                prev.map((p) => (p.id === rep.targetId ? { ...p, status: 'hidden' } : p))
                              );
                              await resolveReportItem(rep.id, 'Resolved');
                              onAuditLog(
                                'DISCOVER_REPORT_POST_HIDDEN',
                                rep.targetId!,
                                `Hidden reported post "${rep.targetName}"`
                              );
                            } catch (err) {
                              setActionError(err instanceof Error ? err.message : 'Unable to hide post.');
                            } finally {
                              setBusyReportId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-xs text-amber-300 flex items-center gap-1 disabled:opacity-50"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          Hide Post
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setPendingAction({
                              title: 'Delete reported post?',
                              description: `Permanently delete post "${rep.targetName}" and resolve this report?`,
                              confirmLabel: 'Delete Post',
                              tone: 'danger',
                              run: async () => {
                                await deleteDiscoverPostAdmin(rep.targetId!);
                                setPosts((prev) => prev.filter((p) => p.id !== rep.targetId));
                                await resolveReportItem(rep.id, 'Resolved');
                                onAuditLog(
                                  'DISCOVER_REPORT_POST_DELETED',
                                  rep.targetId!,
                                  `Deleted reported post "${rep.targetName}"`
                                );
                              },
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs text-rose-300 flex items-center gap-1 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete Post
                        </button>
                      </>
                    )}

                    {isReelReport && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusyReportId(rep.id);
                            setActionError('');
                            try {
                              await updateDiscoverVideoAdmin(rep.targetId!, { status: 'hidden' });
                              setVideos((prev) =>
                                prev.map((v) => (v.id === rep.targetId ? { ...v, status: 'hidden' } : v))
                              );
                              await resolveReportItem(rep.id, 'Resolved');
                              onAuditLog(
                                'DISCOVER_REPORT_REEL_HIDDEN',
                                rep.targetId!,
                                `Hidden reported reel "${rep.targetName}"`
                              );
                            } catch (err) {
                              setActionError(err instanceof Error ? err.message : 'Unable to hide reel.');
                            } finally {
                              setBusyReportId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-xs text-amber-300 flex items-center gap-1 disabled:opacity-50"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          Hide Reel
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setPendingAction({
                              title: 'Delete reported reel?',
                              description: `Permanently delete reel "${rep.targetName}" and resolve this report?`,
                              confirmLabel: 'Delete Reel',
                              tone: 'danger',
                              run: async () => {
                                await deleteOwnOrAdminDiscoverVideo(rep.targetId!);
                                setVideos((prev) => prev.filter((v) => v.id !== rep.targetId));
                                await resolveReportItem(rep.id, 'Resolved');
                                onAuditLog(
                                  'DISCOVER_REPORT_REEL_DELETED',
                                  rep.targetId!,
                                  `Deleted reported reel "${rep.targetName}"`
                                );
                              },
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs text-rose-300 flex items-center gap-1 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete Reel
                        </button>
                      </>
                    )}

                    {isCommentReport && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setPendingAction({
                            title: 'Delete reported comment?',
                            description: `Remove this comment from ${rep.targetKind === 'video' ? 'Reel' : 'Post'} and mark report resolved?`,
                            confirmLabel: 'Delete Comment',
                            tone: 'danger',
                            run: async () => {
                              if (rep.targetKind === 'video') {
                                await deleteVideoComment(rep.targetParentId!, rep.targetId!);
                              } else {
                                await deletePostComment(rep.targetParentId!, rep.targetId!);
                              }
                              await resolveReportItem(rep.id, 'Resolved');
                              onAuditLog(
                                'DISCOVER_REPORT_COMMENT_DELETED',
                                `${rep.targetParentId}/${rep.targetId}`,
                                `Deleted reported comment by "${rep.targetName}"`
                              );
                            },
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs text-rose-300 flex items-center gap-1 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Comment
                      </button>
                    )}

                    {targetUidToSuspend && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setPendingAction({
                            title: 'Suspend user account?',
                            description: `Suspend account ${targetUidToSuspend} and resolve this report?`,
                            confirmLabel: 'Suspend Account',
                            tone: 'warning',
                            run: async () => {
                              await onUpdateUserModeration(targetUidToSuspend, {
                                status: 'Suspended',
                                verified: false,
                                role: 'User',
                              });
                              setProfiles((prev) =>
                                prev.map((p) =>
                                  p.uid === targetUidToSuspend ? { ...p, suspended: true } : p
                                )
                              );
                              await resolveReportItem(rep.id, 'Resolved');
                              onAuditLog(
                                'DISCOVER_REPORT_USER_SUSPENDED',
                                targetUidToSuspend,
                                `Suspended account from report ${rep.id}`
                              );
                            },
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-xs text-amber-300 flex items-center gap-1 disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Suspend Account
                      </button>
                    )}

                    {rep.status === 'Pending' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusyReportId(rep.id);
                            try {
                              await resolveReportItem(rep.id, 'Resolved');
                            } finally {
                              setBusyReportId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1FD060] disabled:opacity-50"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusyReportId(rep.id);
                            try {
                              await resolveReportItem(rep.id, 'Dismissed');
                            } finally {
                              setBusyReportId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#202C33] text-[#E9EDEF] text-xs hover:bg-[#2A3942] disabled:opacity-50"
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : subTab === 'communities' ? (
        <div className="space-y-3">
          {filteredCommunities.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#111B21] border border-[#222E35] text-center text-xs text-[#8696A0]">
              No communities match your filter.
            </div>
          ) : (
            filteredCommunities.map((com) => (
              <div
                key={com.id}
                className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-[#25D366]" />
                    <span className="text-sm font-semibold text-[#E9EDEF]">{com.name}</span>
                    {com.suspended && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-[10px] font-semibold text-rose-400">
                        SUSPENDED
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#8696A0] mt-1">
                    {com.membersCount} members • {com.category || 'General'} •{' '}
                    {com.isPublic === false ? 'Private' : 'Public'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCommunitySuspend(com)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                      com.suspended
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {com.suspended ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Restore
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" />
                        Suspend
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCommunityDelete(com)}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-300 text-xs flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : subTab === 'people' ? (
        <div className="space-y-3">
          {filteredProfiles.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#111B21] border border-[#222E35] text-center text-xs text-[#8696A0]">
              No Discover profiles match your search.
            </div>
          ) : (
            filteredProfiles.map((prof) => (
              <div
                key={prof.uid}
                className="p-4 rounded-2xl bg-[#111B21] border border-[#222E35] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#25D366]" />
                    <span className="text-sm font-semibold text-[#E9EDEF]">{prof.fullName}</span>
                    {prof.verified && <VerifiedBadge size="xs" />}
                    {prof.suspended && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-[10px] font-semibold text-rose-400">
                        SUSPENDED
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#8696A0] mt-0.5">
                    {prof.username} • {prof.followersCount} followers • Privacy: {prof.accountPrivacy}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      handleProfileModeration(prof, Boolean(prof.suspended), !prof.verified)
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#202C33] text-xs text-[#E9EDEF] flex items-center gap-1 hover:text-[#25D366]"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#25D366]" />
                    {prof.verified ? 'Remove Badge' : 'Verify'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleProfileModeration(prof, !prof.suspended, Boolean(prof.verified))
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                      prof.suspended
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {prof.suspended ? 'Activate' : 'Suspend'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-5">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#25D366]" />
            <h3 className="text-sm font-bold text-[#E9EDEF]">Discover Module & Media Controls</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                {
                  key: 'videoUploadEnabled',
                  label: 'Short-Form Video Tab & Uploads',
                  desc: 'Show Videos tab and allow users to publish short videos',
                },
                {
                  key: 'musicEnabled',
                  label: 'Music Discovery Tab',
                  desc: 'Show Music tab inside Nexus Discover',
                },
                {
                  key: 'spotifyEnabled',
                  label: 'Spotify Search & Track Attachments',
                  desc: 'Allow users to search Spotify and attach tracks to posts & videos',
                },
                {
                  key: 'allowUserCommunities',
                  label: 'User Community Creation',
                  desc: 'Allow members to create public topic communities',
                },
              ] as const
            ).map((item) => {
              const checked = Boolean(draftConfig[item.key]);
              return (
                <div
                  key={item.key}
                  className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#E9EDEF]">{item.label}</p>
                    <p className="text-[11px] text-[#8696A0] mt-0.5">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftConfig((prev) => ({
                        ...prev,
                        [item.key]: !checked,
                      }))
                    }
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      checked ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                        checked ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#E9EDEF]">
                    Max Reel Upload Size
                  </label>
                  <span className="text-xs font-mono text-[#25D366]">
                    {draftConfig.maxVideoSizeMb} MB
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={300}
                  step={5}
                  value={Math.min(300, Math.max(5, draftConfig.maxVideoSizeMb || 300))}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      maxVideoSizeMb: Number(e.target.value) || 300,
                    }))
                  }
                  className="w-full accent-[#25D366]"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[100, 250, 300].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setDraftConfig((prev) => ({ ...prev, maxVideoSizeMb: preset }))
                      }
                      className={`px-2 py-0.5 rounded-md text-[10px] font-mono border ${
                        draftConfig.maxVideoSizeMb === preset
                          ? 'border-[#25D366] bg-[#25D366]/15 text-[#25D366]'
                          : 'border-[#2A3942] bg-[#111B21] text-[#8696A0]'
                      }`}
                    >
                      {preset} MB
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-[#222E35] space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#E9EDEF]">
                    Max Video Post Size
                  </label>
                  <span className="text-xs font-mono text-[#53BDEB]">
                    {(draftConfig.maxVideoPostSizeMb || 2000) >= 1000
                      ? `${((draftConfig.maxVideoPostSizeMb || 2000) / 1000).toFixed(
                          (draftConfig.maxVideoPostSizeMb || 2000) % 1000 === 0 ? 0 : 1
                        )} GB`
                      : `${draftConfig.maxVideoPostSizeMb || 2000} MB`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[500, 1000, 2000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setDraftConfig((prev) => ({ ...prev, maxVideoPostSizeMb: preset }))
                      }
                      className={`px-2.5 py-1 rounded-md text-[11px] font-mono border ${
                        (draftConfig.maxVideoPostSizeMb || 2000) === preset
                          ? 'border-[#53BDEB] bg-[#53BDEB]/15 text-[#53BDEB]'
                          : 'border-[#2A3942] bg-[#111B21] text-[#8696A0]'
                      }`}
                    >
                      {preset >= 1000 ? `${preset / 1000} GB (${preset} MB)` : `${preset} MB`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-2.5">
              <label className="text-xs font-semibold text-[#E9EDEF] block">
                Video Categories
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(draftConfig.videoCategories || []).map((cat) => (
                  <span
                    key={cat}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202C33] text-xs text-[#E9EDEF]"
                  >
                    {cat}
                    <button
                      type="button"
                      onClick={() =>
                        setDraftConfig((prev) => ({
                          ...prev,
                          videoCategories: prev.videoCategories.filter((c) => c !== cat),
                        }))
                      }
                      className="text-[#8696A0] hover:text-rose-300"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={28}
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="Add category..."
                  className="flex-1 rounded-xl bg-[#111B21] border border-[#222E35] px-3 py-1.5 text-xs text-[#E9EDEF]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = newCategory.trim();
                    if (!clean || draftConfig.videoCategories.includes(clean)) return;
                    setDraftConfig((prev) => ({
                      ...prev,
                      videoCategories: [...prev.videoCategories, clean].slice(0, 15),
                    }));
                    setNewCategory('');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#202C33] text-xs font-semibold text-[#25D366] flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
            </div>
          </div>

          {configSavedNotice && (
            <div className="px-3.5 py-2 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 text-xs text-[#25D366]">
              {configSavedNotice}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingConfig}
              onClick={handleSaveModuleConfig}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1FD060] text-xs font-bold text-[#0B141A] flex items-center gap-1.5 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {savingConfig ? 'Saving...' : 'Save Discover Settings'}
            </button>
          </div>
        </div>
      )}
      {actionError && (
        <div className="px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
          {actionError}
        </div>
      )}
      <AdminConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.title || 'Confirm action'}
        description={pendingAction?.description || ''}
        confirmLabel={pendingAction?.confirmLabel || 'Confirm'}
        tone={pendingAction?.tone || 'danger'}
        busy={confirmBusy}
        onConfirm={async () => {
          if (!pendingAction || confirmBusy) return;
          setConfirmBusy(true);
          setActionError('');
          try {
            await pendingAction.run();
            setPendingAction(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Action failed.');
            setPendingAction(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
};

