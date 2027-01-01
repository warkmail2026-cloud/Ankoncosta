import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Flame,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  Trophy,
  Users,
} from 'lucide-react';
import type { ChatStreakRecord, StreakAdminStats, StreakConfig } from '../types';
import { DEFAULT_CLIENT_STREAK_CONFIG } from '../types';
import {
  fetchStreakAdminOverview,
  manageStreakPairAdmin,
  saveStreakAdminConfig,
} from '../services/streakService';

interface StreakAdminPanelProps {
  onAuditLog?: (action: string, target: string, summary: string) => void;
}

export const StreakAdminPanel: React.FC<StreakAdminPanelProps> = ({ onAuditLog }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string>('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [config, setConfig] = useState<StreakConfig>(DEFAULT_CLIENT_STREAK_CONFIG);
  const [stats, setStats] = useState<StreakAdminStats | null>(null);
  const [pairs, setPairs] = useState<ChatStreakRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [editValues, setEditValues] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchStreakAdminOverview();
      setConfig(res.config);
      setStats(res.stats);
      setPairs(res.pairs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load streak overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveConfig = async (overridePatch?: Partial<StreakConfig>) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = overridePatch ? { ...config, ...overridePatch } : config;
      const saved = await saveStreakAdminConfig(payload);
      setConfig(saved);
      setNotice('Streak configuration saved and synced.');
      onAuditLog?.('update_streak_config', 'app_config/streak_config', `Updated Streak System (enabled=${saved.enabled}, leaderboard=${saved.leaderboardEnabled})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handlePairAction = async (chatId: string, action: 'reset' | 'set', newStreak?: number) => {
    setActionBusyId(chatId);
    setError('');
    setNotice('');
    try {
      const res = await manageStreakPairAdmin({ chatId, action, newStreak });
      setPairs((prev) => prev.map((p) => (p.chatId === chatId ? res.streak : p)));
      setStats(res.stats);
      setNotice(action === 'reset' ? `Reset streak for ${chatId}` : `Updated streak for ${chatId} to ${res.streak.currentStreak}d`);
      onAuditLog?.('manage_chat_streak', chatId, `Admin ${action} streak (${res.streak.currentStreak}d)`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update streak.');
    } finally {
      setActionBusyId('');
    }
  };

  const filteredPairs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return pairs;
    return pairs.filter((p) => {
      const names = Object.values(p.participantNames || {}).join(' ').toLowerCase();
      return (
        p.chatId.toLowerCase().includes(q) ||
        p.userAId.toLowerCase().includes(q) ||
        p.userBId.toLowerCase().includes(q) ||
        names.includes(q)
      );
    });
  }, [pairs, searchQuery]);

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center gap-3 text-sm text-slate-300">
        <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
        <span>Loading Chat Streak Management...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#202C33]">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-orange-600 to-amber-400 flex items-center justify-center shadow-lg shadow-orange-500/20">
            <Flame className="w-6 h-6 text-white" />
          </div>
          <div>
            <h2 className="font-display font-bold text-lg text-white">Chat Streak Management</h2>
            <p className="text-xs text-slate-400">
              Global rules ({config.timezone}), milestone rewards, leaderboard, and pair moderation
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#182229] border border-[#2A3942] text-xs font-semibold text-slate-200 hover:bg-[#202C33] flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveConfig()}
            className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 text-xs font-semibold flex items-center gap-1.5 hover:brightness-110 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Changes</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* Telemetry Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-4">
          <div className="text-xs text-slate-400">Active Streaks</div>
          <div className="text-2xl font-display font-bold tabular-nums text-white mt-1">
            {stats?.activePairs ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            of {stats?.totalTrackedPairs ?? 0} tracked pairs
          </div>
        </div>

        <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-4">
          <div className="text-xs text-slate-400">Highest Current Streak</div>
          <div className="text-2xl font-display font-bold tabular-nums text-amber-300 mt-1">
            {stats?.highestCurrentStreak ?? 0}d
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            All-time peak: {stats?.highestEverStreak ?? 0}d
          </div>
        </div>

        <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-4">
          <div className="text-xs text-slate-400">Total Mutual Days</div>
          <div className="text-2xl font-display font-bold tabular-nums text-white mt-1">
            {stats?.totalMutualDaysLogged ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Dhaka day: {stats?.dhakaDateKey || '—'}
          </div>
        </div>

        <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-4">
          <div className="text-xs text-slate-400">Ranked Users</div>
          <div className="text-2xl font-display font-bold tabular-nums text-white mt-1">
            {stats?.leaderboardUsersCount ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            Broken today: {stats?.brokenTodayCount ?? 0}
          </div>
        </div>
      </div>

      {/* Master Switches & Daily Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Settings2 className="w-4 h-4 text-amber-400" />
            <span>Global System & Rules</span>
          </div>

          <div className="flex items-center justify-between py-2 border-b border-[#1D2A33]">
            <div>
              <div className="text-sm font-medium text-white">Enable Chat Streak System</div>
              <div className="text-xs text-slate-400">Displays 🔥 streak badge in Profile / Contact Info and tracks daily mutual streaks</div>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !config.enabled;
                setConfig((c) => ({ ...c, enabled: next }));
                void handleSaveConfig({ enabled: next });
              }}
              className={`w-12 h-7 rounded-full transition-colors p-0.5 ${
                config.enabled ? 'bg-orange-500' : 'bg-slate-700'
              }`}
            >
              <span
                className={`block w-6 h-6 rounded-full bg-white transition-transform ${
                  config.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between py-2 border-b border-[#1D2A33]">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <div className="text-sm font-medium text-white">Enable Streak Leaderboard</div>
                <div className="text-xs text-slate-400">Allows Friends & Global streak rankings</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !config.leaderboardEnabled;
                setConfig((c) => ({ ...c, leaderboardEnabled: next }));
                void handleSaveConfig({ leaderboardEnabled: next });
              }}
              className={`w-12 h-7 rounded-full transition-colors p-0.5 ${
                config.leaderboardEnabled ? 'bg-orange-500' : 'bg-slate-700'
              }`}
            >
              <span
                className={`block w-6 h-6 rounded-full bg-white transition-transform ${
                  config.leaderboardEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="block space-y-1">
              <span className="text-xs text-slate-300 font-medium">Messages / User / Day</span>
              <input
                type="number"
                min={1}
                max={10}
                value={config.minMessagesPerUserPerDay}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    minMessagesPerUserPerDay: Math.min(10, Math.max(1, Number(e.target.value) || 1)),
                  }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300 font-medium">Midnight Grace (Minutes)</span>
              <input
                type="number"
                min={0}
                max={180}
                value={config.gracePeriodMinutes}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    gracePeriodMinutes: Math.min(180, Math.max(0, Number(e.target.value) || 0)),
                  }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300 font-medium">Anti-Spam Cooldown (Sec)</span>
              <input
                type="number"
                min={0}
                max={60}
                value={config.antiSpamCooldownSeconds}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    antiSpamCooldownSeconds: Math.min(60, Math.max(0, Number(e.target.value) || 0)),
                  }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300 font-medium">Timezone</span>
              <input
                type="text"
                readOnly
                value={config.timezone}
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A]/60 border border-[#22303A] text-sm text-slate-400"
              />
            </label>
          </div>
        </div>

        {/* Milestone Rewards Editor */}
        <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Award className="w-4 h-4 text-amber-400" />
            <span>Milestone Rewards (7, 30, 50, 100, 365 Days)</span>
          </div>

          <div className="space-y-2.5">
            {config.milestones.map((m, idx) => (
              <div
                key={m.days}
                className="rounded-xl border border-[#1E2B34] bg-[#0B141A] p-3 flex flex-col sm:flex-row sm:items-center gap-2.5"
              >
                <div className="flex items-center justify-between sm:w-24 shrink-0">
                  <span className="font-mono font-bold text-xs text-amber-300 tabular-nums">
                    {m.days} Days
                  </span>
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    onChange={(e) => {
                      const next = [...config.milestones];
                      next[idx] = { ...next[idx], enabled: e.target.checked };
                      setConfig((c) => ({ ...c, milestones: next }));
                    }}
                    className="accent-orange-500 w-4 h-4"
                  />
                </div>

                <input
                  type="text"
                  value={m.title}
                  onChange={(e) => {
                    const next = [...config.milestones];
                    next[idx] = { ...next[idx], title: e.target.value };
                    setConfig((c) => ({ ...c, milestones: next }));
                  }}
                  placeholder="Milestone title"
                  className="flex-1 h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#253540] text-xs text-white"
                />

                <input
                  type="text"
                  value={m.rewardText}
                  onChange={(e) => {
                    const next = [...config.milestones];
                    next[idx] = { ...next[idx], rewardText: e.target.value };
                    setConfig((c) => ({ ...c, milestones: next }));
                  }}
                  placeholder="Reward badge/text"
                  className="flex-1 h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#253540] text-xs text-white"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Pair Streak Moderation & Reset Table */}
      <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Users className="w-4 h-4 text-amber-400" />
            <span>Active & Tracked Pair Streaks</span>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search friend name, UID or chatId..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white placeholder:text-slate-500"
            />
          </div>
        </div>

        {filteredPairs.length === 0 ? (
          <div className="rounded-xl border border-[#1E2B34] bg-[#0B141A] p-6 text-center text-xs text-slate-400">
            No matching chat streaks found yet.
          </div>
        ) : (
          <div className="divide-y divide-[#1E2B34] border border-[#1E2B34] rounded-xl overflow-hidden bg-[#0B141A]">
            {filteredPairs.map((pair) => {
              const nameA = pair.participantNames?.[pair.userAId] || pair.userAId.slice(0, 8);
              const nameB = pair.participantNames?.[pair.userBId] || pair.userBId.slice(0, 8);
              const busy = actionBusyId === pair.chatId;
              const draftVal = editValues[pair.chatId] ?? String(pair.currentStreak);

              return (
                <div
                  key={pair.chatId}
                  className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[#111B21]/60"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {nameA} &amp; {nameB}
                    </div>
                    <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2 mt-0.5 tabular-nums">
                      <span>Current: <strong className="text-amber-300">{pair.currentStreak}d</strong></span>
                      <span aria-hidden="true">·</span>
                      <span>Longest: {pair.longestStreak}d</span>
                      <span aria-hidden="true">·</span>
                      <span>Last: {pair.lastCompletedDateKey || 'None'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px]">{pair.chatId.slice(0, 22)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      value={draftVal}
                      onChange={(e) =>
                        setEditValues((prev) => ({ ...prev, [pair.chatId]: e.target.value }))
                      }
                      className="w-20 h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePairAction(pair.chatId, 'set', Number(draftVal) || 0)}
                      className="h-9 px-3 rounded-lg bg-[#202C33] border border-[#2E414E] text-xs font-semibold text-white hover:bg-[#2A3942] disabled:opacity-50"
                    >
                      Apply
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePairAction(pair.chatId, 'reset')}
                      className="h-9 px-3 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 flex items-center gap-1 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
