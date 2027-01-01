import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Crown,
  Gift,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import {
  distributeLeaderboardRewardsAdmin,
  fetchLeaderboardAdminOverview,
  LbProAdminOverview,
  LbProConfig,
  resolveLeaderboardDisputeAdmin,
  saveLeaderboardAdminConfig,
  startNewLeaderboardSeason,
} from '../services/leaderboardProService';

interface GameLeaderboardControlPanelProps {
  onNotifyToast: (msg: string, isError?: boolean) => void;
}

export const GameLeaderboardControlPanel: React.FC<GameLeaderboardControlPanelProps> = ({
  onNotifyToast,
}) => {
  const [data, setData] = useState<LbProAdminOverview | null>(null);
  const [draft, setDraft] = useState<LbProConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [distributing, setDistributing] = useState(false);
  const [newSeasonName, setNewSeasonName] = useState('');
  const [newSeasonDays, setNewSeasonDays] = useState('30');
  const [startingSeason, setStartingSeason] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchLeaderboardAdminOverview();
      if (res.ok) {
        setData(res);
        setDraft(res.config);
      }
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Failed to load leaderboard control.', true);
    } finally {
      setLoading(false);
    }
  }, [onNotifyToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const res = await saveLeaderboardAdminConfig(draft);
      if (res.ok) {
        setDraft(res.config);
        onNotifyToast('Game Leaderboard Pro settings saved.');
        await load();
      }
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Failed to save settings.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleStartSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSeasonName.trim() || startingSeason) return;
    setStartingSeason(true);
    try {
      const res = await startNewLeaderboardSeason({
        name: newSeasonName.trim(),
        durationDays: Number(newSeasonDays) || 30,
      });
      if (res.ok) {
        onNotifyToast(`Started season "${res.activeSeason.name}".`);
        setNewSeasonName('');
        await load();
      }
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to start season.', true);
    } finally {
      setStartingSeason(false);
    }
  };

  const handleDistributeRewards = async () => {
    if (distributing) return;
    setDistributing(true);
    try {
      const res = await distributeLeaderboardRewardsAdmin();
      const credited = (res.awarded || []).filter((a) => a.status === 'credited').length;
      onNotifyToast(`Reward distribution complete (${credited} Top-3 players credited, duplicates skipped).`);
      await load();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Reward distribution failed.', true);
    } finally {
      setDistributing(false);
    }
  };

  const handleResolveDispute = async (id: string, status: 'resolved' | 'dismissed') => {
    try {
      await resolveLeaderboardDisputeAdmin(id, status, `Marked ${status} by Admin`);
      onNotifyToast(`Dispute ${status}.`);
      await load();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Failed to update dispute.', true);
    }
  };

  if (loading && !draft) {
    return (
      <div className="p-10 flex items-center justify-center gap-2 text-xs text-[#8696A0]">
        <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
        Loading Game Leaderboard Control...
      </div>
    );
  }

  if (!data || !draft) {
    return (
      <div className="p-6 rounded-2xl bg-[#111B21] border border-[#2A3942] text-center space-y-2">
        <p className="text-sm font-semibold text-[#E9EDEF]">Unable to load leaderboard configuration</p>
        <button
          type="button"
          onClick={() => void load()}
          className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300">
            <Crown className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#E9EDEF]">GAME LEADERBOARD CONTROL</h2>
            <p className="text-xs text-[#8696A0]">
              Active Season: <strong className="text-[#25D366]">{draft.activeSeason.name}</strong> · Ends{' '}
              {new Date(draft.activeSeason.endsAtMs).toLocaleDateString()}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="h-9 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs text-[#E9EDEF] flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="h-9 px-4 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* Live Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Ranked Players', val: data.stats.rankedPlayers, icon: Users, color: 'text-[#25D366]' },
          { label: 'Verified Matches', val: data.stats.totalMatchesRecorded, icon: Trophy, color: 'text-amber-300' },
          { label: 'Suspicious Alerts', val: data.stats.suspiciousAlerts, icon: ShieldAlert, color: 'text-rose-400' },
          { label: 'Open Disputes', val: data.stats.activeDisputes, icon: AlertTriangle, color: 'text-sky-300' },
        ].map((item) => (
          <div key={item.label} className="p-3.5 rounded-2xl bg-[#111B21] border border-[#2A3942]">
            <div className="flex items-center gap-1.5 text-[11px] text-[#8696A0]">
              <item.icon className={`w-3.5 h-3.5 ${item.color}`} />
              <span>{item.label}</span>
            </div>
            <p className={`text-lg font-bold tabular-nums mt-1 ${item.color}`}>{item.val}</p>
          </div>
        ))}
      </div>

      {/* Toggles: Leaderboards & Ranking Periods */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#E9EDEF]">
            Leaderboard Visibility &amp; Periods
          </h3>
          <div className="space-y-2 text-xs">
            {(
              [
                ['Global Leaderboard System', draft.enabled, (v: boolean) => setDraft({ ...draft, enabled: v })],
                ['Global Scope', draft.scopes.global, (v: boolean) => setDraft({ ...draft, scopes: { ...draft.scopes, global: v } })],
                ['Friends Scope', draft.scopes.friends, (v: boolean) => setDraft({ ...draft, scopes: { ...draft.scopes, friends: v } })],
                ['Game-wise Scope', draft.scopes.gameWise, (v: boolean) => setDraft({ ...draft, scopes: { ...draft.scopes, gameWise: v } })],
                ['Daily Rankings', draft.rankingPeriods.daily, (v: boolean) => setDraft({ ...draft, rankingPeriods: { ...draft.rankingPeriods, daily: v } })],
                ['Weekly Rankings', draft.rankingPeriods.weekly, (v: boolean) => setDraft({ ...draft, rankingPeriods: { ...draft.rankingPeriods, weekly: v } })],
                ['Monthly Rankings', draft.rankingPeriods.monthly, (v: boolean) => setDraft({ ...draft, rankingPeriods: { ...draft.rankingPeriods, monthly: v } })],
                ['Seasonal Rankings', draft.rankingPeriods.seasonal, (v: boolean) => setDraft({ ...draft, rankingPeriods: { ...draft.rankingPeriods, seasonal: v } })],
                ['Tournament Rewards', draft.tournamentRewardsEnabled, (v: boolean) => setDraft({ ...draft, tournamentRewardsEnabled: v })],
                ['Reward Distribution Enabled', draft.rewardDistributionEnabled, (v: boolean) => setDraft({ ...draft, rewardDistributionEnabled: v })],
              ] as Array<[string, boolean, (v: boolean) => void]>
            ).map(([label, checked, setter]) => (
              <label key={label} className="flex items-center justify-between gap-2 py-1 border-b border-[#202C33] last:border-0 cursor-pointer">
                <span className="text-[#E9EDEF]">{label}</span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setter(e.target.checked)}
                  className="w-4 h-4 accent-[#25D366]"
                />
              </label>
            ))}
          </div>
        </div>

        {/* XP Rewards & Anti-Cheat Thresholds */}
        <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#E9EDEF]">
            Verified XP Rewards &amp; Anti-Cheat Rules
          </h3>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            {(
              [
                ['Win XP', draft.xpRewards.win, (n: number) => setDraft({ ...draft, xpRewards: { ...draft.xpRewards, win: n } })],
                ['Draw XP', draft.xpRewards.draw, (n: number) => setDraft({ ...draft, xpRewards: { ...draft.xpRewards, draw: n } })],
                ['Participation XP', draft.xpRewards.loss, (n: number) => setDraft({ ...draft, xpRewards: { ...draft.xpRewards, loss: n } })],
                ['Tournament Win XP', draft.xpRewards.tournamentWin, (n: number) => setDraft({ ...draft, xpRewards: { ...draft.xpRewards, tournamentWin: n } })],
                ['Rank #1 Bonus XP', draft.xpRewards.rank1Bonus, (n: number) => setDraft({ ...draft, xpRewards: { ...draft.xpRewards, rank1Bonus: n } })],
                ['Rank #2 Bonus XP', draft.xpRewards.rank2Bonus, (n: number) => setDraft({ ...draft, xpRewards: { ...draft.xpRewards, rank2Bonus: n } })],
                ['Rank #3 Bonus XP', draft.xpRewards.rank3Bonus, (n: number) => setDraft({ ...draft, xpRewards: { ...draft.xpRewards, rank3Bonus: n } })],
                ['Max Wins / Hour', draft.suspiciousThresholds.maxWinsPerHour, (n: number) => setDraft({ ...draft, suspiciousThresholds: { ...draft.suspiciousThresholds, maxWinsPerHour: n } })],
              ] as Array<[string, number, (n: number) => void]>
            ).map(([label, val, setter]) => (
              <label key={label} className="space-y-1">
                <span className="text-[11px] text-[#8696A0]">{label}</span>
                <input
                  type="number"
                  min={0}
                  value={val}
                  onChange={(e) => setter(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-9 px-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-[#E9EDEF] font-mono tabular-nums"
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            disabled={distributing || !draft.rewardDistributionEnabled}
            onClick={() => void handleDistributeRewards()}
            className="w-full h-10 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Gift className="w-4 h-4" />
            {distributing ? 'Distributing Top-3 Rewards...' : 'Distribute Top-3 Rewards to NEXUS BANK (Idempotent)'}
          </button>
        </div>
      </div>

      {/* Season Management */}
      <form onSubmit={handleStartSeason} className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#E9EDEF] flex items-center gap-1.5">
            <Award className="w-4 h-4 text-amber-300" /> Season Management
          </h3>
          <span className="text-[11px] text-[#8696A0]">
            Past seasons archived: {draft.pastSeasons.length}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newSeasonName}
            onChange={(e) => setNewSeasonName(e.target.value)}
            placeholder="New season name (e.g. Season 2 — Champions)"
            className="flex-1 min-w-[200px] h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
          />
          <input
            type="number"
            min={1}
            max={365}
            value={newSeasonDays}
            onChange={(e) => setNewSeasonDays(e.target.value)}
            className="w-24 h-9 px-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
            aria-label="Season duration in days"
          />
          <button
            type="submit"
            disabled={startingSeason || !newSeasonName.trim()}
            className="h-9 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50"
          >
            {startingSeason ? 'Starting...' : 'Start New Season'}
          </button>
        </div>
      </form>

      {/* Suspicious Activity & Disputed Results */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#E9EDEF] flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-rose-400" /> Suspicious Score Monitor ({data.suspiciousFlags.length})
          </h3>
          {data.suspiciousFlags.length === 0 ? (
            <p className="text-xs text-[#8696A0]">No suspicious score anomalies detected from verified match history.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.suspiciousFlags.map((flag) => (
                <div key={flag.id} className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs">
                  <p className="font-bold text-rose-200">{flag.name} · {flag.gameId}</p>
                  <p className="text-[11px] text-rose-300/90">{flag.reason}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#E9EDEF] flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-300" /> Disputed Results Queue ({data.disputes.length})
          </h3>
          {data.disputes.length === 0 ? (
            <p className="text-xs text-[#8696A0]">No disputed match results submitted.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.disputes.map((d) => (
                <div key={d.id} className="p-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#E9EDEF]">{d.reporterName} · {d.gameId}</span>
                    <span className="uppercase text-[10px] font-bold text-amber-300">{d.status}</span>
                  </div>
                  <p className="text-[11px] text-[#AEBAC1]">{d.reason}</p>
                  {d.status === 'open' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleResolveDispute(d.id, 'resolved')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[10.5px] font-semibold flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleResolveDispute(d.id, 'dismissed')}
                        className="px-2.5 py-1 rounded-lg bg-slate-500/20 text-slate-300 text-[10.5px] font-semibold flex items-center gap-1"
                      >
                        <XCircle className="w-3 h-3" /> Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
