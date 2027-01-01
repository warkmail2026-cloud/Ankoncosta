import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Rocket,
  TrendingUp,
  Users,
} from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { db } from '../firebase';
import {
  AdminLiveStats,
  AdminUser,
  AppUpdateReleaseRecord,
  Community,
  ContentReport,
  FeatureUsageDailyRecord,
  TikTokVideo,
  UserFeedbackRecord,
  UserUpdateReceiptRecord,
} from '../types';
import {
  FEATURE_CATALOG_META,
  fetchFeatureUsageDailyHistory,
} from '../services/featureService';
import {
  AdminUpdatePushStats,
  fetchAdminUpdatePushStats,
} from '../services/appUpdateHistoryService';

interface AnalyticsDashboardPanelProps {
  users: AdminUser[];
  liveStats?: AdminLiveStats | null;
  communities: Community[];
  videos: TikTokVideo[];
  reports: ContentReport[];
  feedbackList: UserFeedbackRecord[];
  onRefreshStats?: () => Promise<void> | void;
}

export const AnalyticsDashboardPanel: React.FC<AnalyticsDashboardPanelProps> = ({
  users,
  liveStats,
  communities,
  videos,
  reports,
  feedbackList,
  onRefreshStats,
}) => {
  const [usageHistory, setUsageHistory] = useState<FeatureUsageDailyRecord[]>([]);
  const [releases, setReleases] = useState<AppUpdateReleaseRecord[]>([]);
  const [receipts, setReceipts] = useState<UserUpdateReceiptRecord[]>([]);
  const [pushStats, setPushStats] = useState<AdminUpdatePushStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadAnalytics = async () => {
    setRefreshing(true);
    setLoadError(null);
    try {
      const [daily, relSnap, recSnap, push] = await Promise.all([
        fetchFeatureUsageDailyHistory(),
        getDocs(query(collection(db, 'app_update_releases'), limit(20))),
        getDocs(query(collection(db, 'user_update_receipts'), limit(250))),
        fetchAdminUpdatePushStats().catch(() => null),
      ]);
      setUsageHistory(daily);
      const list = relSnap.docs
        .map((d) => d.data() as AppUpdateReleaseRecord)
        .sort((a, b) => (b.publishedAtMs || 0) - (a.publishedAtMs || 0));
      setReleases(list);
      setReceipts(recSnap.docs.map((d) => d.data() as UserUpdateReceiptRecord));
      if (push) setPushStats(push);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load analytics data from Firestore.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadAnalytics();
  }, []);

  const userMetrics = useMemo(() => {
    const total = liveStats?.totalUsers ?? users.length;
    const online = liveStats?.onlineUsers ?? users.filter((u) => u.online).length;
    const verified = users.filter((u) => u.verified).length;
    const activeStatus = users.filter((u) => u.status === 'Active').length;
    const suspended = users.filter((u) => u.status === 'Suspended').length;
    const banned = users.filter((u) => u.status === 'Banned').length;
    return {
      total,
      online,
      verified,
      verifiedPct: users.length > 0 ? Math.round((verified / users.length) * 100) : 0,
      activeStatus,
      suspended,
      banned,
    };
  }, [users, liveStats]);

  const featureLeaderboard = useMemo(() => {
    const labelMap = new Map<string, string>();
    FEATURE_CATALOG_META.forEach((m) => {
      labelMap.set(m.key, m.label);
    });
    const totals = new Map<string, number>();
    let grandTotal = 0;
    for (const day of usageHistory) {
      const counts = day.counts || {};
      for (const [k, v] of Object.entries(counts)) {
        const num = Math.max(0, Number(v) || 0);
        if (num > 0) {
          totals.set(k, (totals.get(k) || 0) + num);
          grandTotal += num;
        }
      }
    }
    const ranked = Array.from(totals.entries())
      .map(([key, count]) => ({
        key,
        label: labelMap.get(key) || key.replace(/_/g, ' '),
        count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
    const maxCount = ranked[0]?.count || 1;
    return { ranked, grandTotal, maxCount };
  }, [usageHistory]);

  const updateRollout = useMemo(() => {
    const latest = releases[0] || null;
    const forLatest = latest ? receipts.filter((r) => r.releaseId === latest.id) : [];
    const delivered = forLatest.length;
    const read = forLatest.filter((r) => r.status === 'read' || r.status === 'updated').length;
    const updated = forLatest.filter((r) => r.status === 'updated').length;
    return { latest, delivered, read, updated, totalReleases: releases.length };
  }, [releases, receipts]);

  const recentDays = useMemo(() => usageHistory.slice(0, 7).reverse(), [usageHistory]);
  const maxDailyEvents = useMemo(
    () => Math.max(1, ...recentDays.map((d) => Number(d.totalEvents || 0))),
    [recentDays]
  );

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-display font-bold text-[#E9EDEF]">
            Live Platform Analytics
          </h2>
          <p className="text-xs text-[#8696A0]">
            Real-time metrics computed directly from Firestore users, daily feature telemetry, updates, and feedback.
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => {
            if (onRefreshStats) void onRefreshStats();
            void loadAnalytics();
          }}
          className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-2 self-start sm:self-auto"
        >
          {refreshing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>Refresh Live Stats</span>
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="truncate">{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 font-semibold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-1">
          <div className="flex items-center justify-between text-[#8696A0]">
            <span className="text-xs">Total Users</span>
            <Users className="w-4 h-4 text-[#25D366]" />
          </div>
          <p className="text-2xl font-display font-bold text-[#E9EDEF] tabular-nums">
            {userMetrics.total}
          </p>
          <p className="text-[11px] text-[#8696A0]">
            {userMetrics.online} online &bull; {userMetrics.verifiedPct}% verified
          </p>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-1">
          <div className="flex items-center justify-between text-[#8696A0]">
            <span className="text-xs">Feature Interactions</span>
            <Activity className="w-4 h-4 text-sky-400" />
          </div>
          <p className="text-2xl font-display font-bold text-[#E9EDEF] tabular-nums">
            {featureLeaderboard.grandTotal}
          </p>
          <p className="text-[11px] text-[#8696A0]">
            Across {usageHistory.length} tracked day(s)
          </p>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-1">
          <div className="flex items-center justify-between text-[#8696A0]">
            <span className="text-xs">Push Devices</span>
            <Rocket className="w-4 h-4 text-amber-400" />
          </div>
          <p className="text-2xl font-display font-bold text-[#E9EDEF] tabular-nums">
            {pushStats?.registeredPushDevices ?? 0}
          </p>
          <p className="text-[11px] text-[#8696A0]">
            {pushStats?.registeredPushUsers ?? 0} subscribed user(s)
          </p>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-1">
          <div className="flex items-center justify-between text-[#8696A0]">
            <span className="text-xs">Open Reports & Feedback</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-display font-bold text-[#E9EDEF] tabular-nums">
            {reports.filter((r) => r.status === 'Pending').length +
              feedbackList.filter((f) => f.status === 'pending' || f.status === 'in_review').length}
          </p>
          <p className="text-[11px] text-[#8696A0]">
            {communities.length} communities &bull; {videos.length} reels
          </p>
        </div>
      </div>

      {/* Daily Feature Usage Trend + Feature Leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-display font-bold text-[#E9EDEF] flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#25D366]" />
              <span>7-Day Activity Trend</span>
            </h3>
            <span className="text-[11px] text-[#8696A0]">feature_usage_daily</span>
          </div>

          {loading ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#25D366]" />
            </div>
          ) : recentDays.length === 0 ? (
            <p className="text-xs text-[#8696A0] py-8 text-center">
              Daily usage bars populate automatically as signed-in users open tabs, send messages, post stories, or start calls.
            </p>
          ) : (
            <div className="space-y-2.5 pt-1">
              {recentDays.map((day) => {
                const count = Number(day.totalEvents || 0);
                const pct = Math.max(4, Math.round((count / maxDailyEvents) * 100));
                return (
                  <div key={day.dateKey} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[#8696A0]">{day.dateKey}</span>
                      <span className="font-semibold text-[#E9EDEF] tabular-nums">{count}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#0B141A] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#25D366] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Account Health Breakdown */}
          <div className="pt-3 border-t border-[#222E35] grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[#0B141A] p-2.5">
              <p className="text-sm font-bold text-[#25D366] tabular-nums">{userMetrics.activeStatus}</p>
              <p className="text-[10px] text-[#8696A0]">Active</p>
            </div>
            <div className="rounded-xl bg-[#0B141A] p-2.5">
              <p className="text-sm font-bold text-amber-400 tabular-nums">{userMetrics.suspended}</p>
              <p className="text-[10px] text-[#8696A0]">Suspended</p>
            </div>
            <div className="rounded-xl bg-[#0B141A] p-2.5">
              <p className="text-sm font-bold text-rose-400 tabular-nums">{userMetrics.banned}</p>
              <p className="text-[10px] text-[#8696A0]">Banned</p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-display font-bold text-[#E9EDEF] flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#25D366]" />
              <span>Most Used Features</span>
            </h3>
            <span className="text-xs text-[#8696A0] tabular-nums">
              {featureLeaderboard.ranked.length} active modules
            </span>
          </div>

          {featureLeaderboard.ranked.length === 0 ? (
            <p className="text-xs text-[#8696A0] py-10 text-center">
              No feature events recorded yet. Interact with Chats, Discover, Calls, or Stories to start collecting live counters.
            </p>
          ) : (
            <div className="space-y-3">
              {featureLeaderboard.ranked.map((item) => {
                const pct = Math.max(4, Math.round((item.count / featureLeaderboard.maxCount) * 100));
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#E9EDEF] truncate">{item.label}</span>
                      <span className="font-mono text-[#25D366] font-semibold tabular-nums">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#0B141A] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#00A884] to-[#25D366]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Latest Update Rollout Telemetry */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
              Latest App Update Rollout
            </h3>
            <p className="text-xs text-[#8696A0]">
              {updateRollout.latest
                ? `v${updateRollout.latest.version} — ${updateRollout.latest.title}`
                : 'No releases published yet'}
            </p>
          </div>
          <span className="text-xs font-mono text-[#8696A0]">
            {updateRollout.totalReleases} total release(s)
          </span>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3">
            <p className="text-lg font-bold text-[#E9EDEF] tabular-nums">{updateRollout.delivered}</p>
            <p className="text-[11px] text-[#8696A0]">Notified / Delivered</p>
          </div>
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3">
            <p className="text-lg font-bold text-sky-400 tabular-nums">{updateRollout.read}</p>
            <p className="text-[11px] text-[#8696A0]">Changelog Viewed</p>
          </div>
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3">
            <p className="text-lg font-bold text-[#25D366] tabular-nums">{updateRollout.updated}</p>
            <p className="text-[11px] text-[#8696A0]">Updated Applied</p>
          </div>
        </div>
      </div>
    </div>
  );
};
