import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Crown,
  Loader2,
  RefreshCw,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import {
  fetchLeaderboardPro,
  LbProPeriod,
  LbProProfileSummary,
  LbProRow,
  LbProScope,
  submitLeaderboardDispute,
} from '../../services/leaderboardProService';
import { GAMES_CATALOG } from '../../data/gamesCatalog';
import {
  isRenderableGameAvatar,
  resolveLeaderboardPlayerAvatars,
} from '../../services/gamesMultiplayerService';

interface GameLeaderboardProPanelProps {
  currentUid: string;
  currentAvatar?: string;
  friendUids: string[];
  dynamicGames: Array<{ id: string; name: string; category?: string }>;
}

const PERIOD_OPTIONS: Array<{ id: LbProPeriod; label: string }> = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'seasonal', label: 'Seasonal' },
  { id: 'all_time', label: 'All-Time' },
];

export const GameLeaderboardProPanel: React.FC<GameLeaderboardProPanelProps> = ({
  currentUid,
  currentAvatar,
  friendUids,
  dynamicGames,
}) => {
  const [scope, setScope] = useState<LbProScope>('global');
  const [period, setPeriod] = useState<LbProPeriod>('all_time');
  const [gameId, setGameId] = useState<string>('overall');
  const [rows, setRows] = useState<LbProRow[]>([]);
  const [resolvedAvatars, setResolvedAvatars] = useState<Record<string, string>>({});
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [profile, setProfile] = useState<LbProProfileSummary | null>(null);
  const [seasonName, setSeasonName] = useState<string>('');
  const [disabledMsg, setDisabledMsg] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeText, setDisputeText] = useState('');
  const [disputeStatus, setDisputeStatus] = useState('');

  const markAvatarFailed = useCallback((url: string) => {
    if (!url) return;
    setFailedAvatars((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const getRowAvatar = useCallback(
    (row: Pick<LbProRow, 'uid' | 'avatar'>): string => {
      const candidates = [
        row.avatar,
        resolvedAvatars[row.uid],
        row.uid === currentUid ? currentAvatar : undefined,
      ];
      for (const c of candidates) {
        if (typeof c === 'string' && isRenderableGameAvatar(c)) {
          const clean = c.trim();
          if (!failedAvatars[clean]) return clean;
        }
      }
      return '';
    },
    [resolvedAvatars, currentUid, currentAvatar, failedAvatars]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchLeaderboardPro({
        scope,
        period,
        gameId: scope === 'game' ? gameId : 'overall',
        friendUids: scope === 'friends' ? friendUids : undefined,
      });
      if (res.disabled) {
        setDisabledMsg(res.message || 'Leaderboards are currently paused by Admin.');
        setRows([]);
      } else {
        setDisabledMsg('');
        setRows(res.rows || []);
        setProfile(res.profile || null);
        setSeasonName(res.config?.activeSeason?.name || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load leaderboard.');
    } finally {
      setLoading(false);
    }
  }, [scope, period, gameId, friendUids]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const missingUids = rows
      .slice(0, 30)
      .filter((r) => !isRenderableGameAvatar(r.avatar) && !resolvedAvatars[r.uid])
      .map((r) => r.uid);
    if (missingUids.length === 0) return;

    let cancelled = false;
    void resolveLeaderboardPlayerAvatars(missingUids).then((found) => {
      if (cancelled || Object.keys(found).length === 0) return;
      setResolvedAvatars((prev) => ({ ...prev, ...found }));
    });
    return () => {
      cancelled = true;
    };
  }, [rows, resolvedAvatars]);

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disputeText.trim().length < 5) return;
    setDisputeStatus('Submitting...');
    try {
      await submitLeaderboardDispute({
        gameId: scope === 'game' ? gameId : 'overall',
        reason: disputeText.trim(),
      });
      setDisputeText('');
      setDisputeStatus('Dispute submitted for Admin review.');
      setTimeout(() => {
        setDisputeOpen(false);
        setDisputeStatus('');
      }, 1500);
    } catch (err) {
      setDisputeStatus(err instanceof Error ? err.message : 'Could not submit dispute.');
    }
  };

  const myRow = useMemo(() => rows.find((r) => r.uid === currentUid) || null, [rows, currentUid]);

  return (
    <div className="space-y-3.5 max-w-2xl mx-auto">
      {/* Header + Scope Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
            <Trophy className="w-4 h-4 text-amber-400" />
            <span>NEXUS Game Leaderboard Pro</span>
          </h2>
          {seasonName && (
            <p className="text-[11px] text-[#8696A0]">
              Active Season: <span className="text-[#25D366] font-semibold">{seasonName}</span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDisputeOpen((v) => !v)}
            className="px-2.5 py-1.5 rounded-xl bg-[#182229] border border-[#2A3942] text-[11px] font-semibold text-amber-300 hover:bg-[#202C33] flex items-center gap-1"
          >
            <AlertTriangle className="w-3 h-3" /> Report Issue
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void load()}
            aria-label="Refresh leaderboard"
            className="p-2 rounded-xl bg-[#182229] border border-[#2A3942] text-slate-300 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#25D366]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Scope Switcher */}
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#111B21] border border-[#2A3942]">
        {(
          [
            { id: 'global', label: 'Global', icon: Crown },
            { id: 'friends', label: `Friends (${friendUids.length})`, icon: Users },
            { id: 'game', label: 'Game-wise', icon: Award },
          ] as const
        ).map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setScope(s.id)}
            className={`min-h-[36px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              scope === s.id
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'text-[#AEBAC1] hover:text-white'
            }`}
          >
            <s.icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{s.label}</span>
          </button>
        ))}
      </div>

      {/* Time-Based Period Pills + Optional Game Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {PERIOD_OPTIONS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap border transition-colors ${
                period === p.id
                  ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                  : 'bg-[#182229] border-[#2A3942] text-[#8696A0] hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {scope === 'game' && (
          <select
            value={gameId}
            onChange={(e) => setGameId(e.target.value)}
            className="bg-[#182229] border border-[#2A3942] rounded-xl px-3 py-1.5 text-xs text-white"
          >
            <option value="overall">All Games Combined</option>
            {dynamicGames.length > 0 && (
              <optgroup label="Dynamic Games">
                {dynamicGames.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Built-in Games">
              {GAMES_CATALOG.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </optgroup>
          </select>
        )}
      </div>

      {/* Dispute Form */}
      {disputeOpen && (
        <form onSubmit={handleSubmitDispute} className="p-3 rounded-2xl bg-[#111B21] border border-amber-400/35 space-y-2">
          <p className="text-xs font-bold text-amber-300">Report a Disputed Match Result</p>
          <textarea
            value={disputeText}
            onChange={(e) => setDisputeText(e.target.value)}
            rows={2}
            placeholder="Describe the match issue or suspicious score..."
            className="w-full p-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-white"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-emerald-300">{disputeStatus}</span>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-xl bg-amber-400 text-[#0B141A] text-xs font-bold"
            >
              Submit Dispute
            </button>
          </div>
        </form>
      )}

      {/* User Leaderboard Profile Summary Card */}
      {profile && !disabledMsg && (
        <div className="p-3.5 rounded-2xl bg-[#111B21] border border-[#25D366]/35 grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
          <div>
            <p className="text-[10px] text-[#8696A0]">Current Rank</p>
            <p className="text-sm font-black text-amber-300 tabular-nums">
              {profile.currentRank ? `#${profile.currentRank}` : 'Unranked'}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-[#8696A0]">Highest Rank</p>
            <p className="text-sm font-bold text-white tabular-nums">
              {profile.highestRankAchieved ? `#${profile.highestRankAchieved}` : '—'}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-[#8696A0]">Verified Game XP</p>
            <p className="text-sm font-bold text-[#25D366] tabular-nums flex items-center justify-center gap-0.5">
              <Zap className="w-3 h-3" /> {profile.totalGameXp.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-[#8696A0]">Level / Wins</p>
            <p className="text-sm font-bold text-sky-300 tabular-nums">
              Lv.{profile.level} · {profile.totalWins}W
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <p className="text-[10px] text-[#8696A0]">Tournaments Won</p>
            <p className="text-sm font-bold text-amber-300 tabular-nums">
              {profile.tournamentAchievements.length}
            </p>
          </div>
        </div>
      )}

      {disabledMsg && (
        <div className="p-6 rounded-2xl bg-amber-500/10 border border-amber-500/35 text-center text-xs text-amber-300">
          {disabledMsg}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="font-bold underline">
            Retry
          </button>
        </div>
      )}

      {/* Gold / Silver / Bronze Top 3 Podium */}
      {!disabledMsg && rows.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {[1, 0, 2].map((idx) => {
            const p = rows[idx];
            if (!p) {
              return (
                <div
                  key={idx}
                  className="rounded-2xl bg-[#182229]/40 border border-[#2A3942]/50 p-3 min-h-[104px]"
                />
              );
            }
            const isGold = idx === 0;
            const isSilver = idx === 1;
            return (
              <div
                key={p.uid}
                className={`rounded-2xl border p-3 flex flex-col items-center text-center ${
                  isGold
                    ? 'bg-gradient-to-b from-amber-500/20 via-[#182229] to-[#182229] border-amber-400/60 -translate-y-1 shadow-lg shadow-amber-500/10'
                    : isSilver
                      ? 'bg-gradient-to-b from-slate-300/15 via-[#182229] to-[#182229] border-slate-300/45'
                      : 'bg-gradient-to-b from-amber-700/20 via-[#182229] to-[#182229] border-amber-700/45'
                }`}
              >
                <div className="flex items-center gap-1 text-[10px] font-black mb-1.5">
                  <Crown
                    className={`w-3.5 h-3.5 ${
                      isGold ? 'text-amber-400' : isSilver ? 'text-slate-300' : 'text-amber-600'
                    }`}
                  />
                  <span className={isGold ? 'text-amber-300' : isSilver ? 'text-slate-200' : 'text-amber-500'}>
                    #{p.rank}
                  </span>
                </div>
                {(() => {
                  const avatarSrc = getRowAvatar(p);
                  return avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt={p.name}
                      onError={() => markAvatarFailed(avatarSrc)}
                      className={`rounded-full object-cover border mb-1.5 ${
                        isGold ? 'w-11 h-11 border-amber-400' : 'w-9 h-9 border-[#2A3942]'
                      }`}
                    />
                  ) : (
                    <div
                      className={`rounded-full bg-[#25D366]/20 text-[#25D366] font-bold flex items-center justify-center mb-1.5 border ${
                        isGold ? 'w-11 h-11 text-sm border-amber-400/60' : 'w-9 h-9 text-xs border-[#25D366]/30'
                      }`}
                    >
                      {p.name.charAt(0).toUpperCase()}
                    </div>
                  );
                })()}
                <p className="text-[11px] font-bold text-white truncate max-w-full">{p.name}</p>
                <p className="text-[10px] font-semibold text-[#25D366] tabular-nums">
                  {p.verifiedXp.toLocaleString()} XP
                </p>
                <p className="text-[9px] text-[#8696A0]">Lv.{p.level} · {p.wins}W</p>
              </div>
            );
          })}
        </div>
      )}

      {/* Your Position Banner */}
      {myRow && (
        <div className="px-3.5 py-2 rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 flex items-center justify-between text-xs">
          <span className="font-semibold text-emerald-200">
            Your Rank: <strong className="text-white">#{myRow.rank}</strong>
          </span>
          <span className="text-[#25D366] font-bold tabular-nums">
            {myRow.verifiedXp.toLocaleString()} XP · {myRow.wins}W/{myRow.losses}L/{myRow.draws}D
          </span>
        </div>
      )}

      {/* Full Rankings Table */}
      <div className="rounded-2xl bg-[#182229] border border-[#2A3942] divide-y divide-[#222E35]">
        {loading && rows.length === 0 ? (
          <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#8696A0]">
            <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
            Loading verified rankings...
          </div>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-xs text-[#8696A0]">
            No verified matches recorded yet for this scope &amp; period. Play games to climb the leaderboard!
          </p>
        ) : (
          rows.map((row) => {
            const isMe = row.uid === currentUid;
            return (
              <div
                key={row.uid}
                className={`px-4 py-3 flex items-center justify-between text-xs ${
                  isMe ? 'bg-[#25D366]/10' : 'hover:bg-[#202C33]/40'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-6 text-center font-black tabular-nums ${
                      row.rank === 1
                        ? 'text-amber-400 text-sm'
                        : row.rank === 2
                          ? 'text-slate-300'
                          : row.rank === 3
                            ? 'text-amber-600'
                            : 'text-[#8696A0]'
                    }`}
                  >
                    #{row.rank}
                  </span>
                  {(() => {
                    const rowAvatarSrc = getRowAvatar(row);
                    return rowAvatarSrc ? (
                      <img
                        src={rowAvatarSrc}
                        alt={row.name}
                        onError={() => markAvatarFailed(rowAvatarSrc)}
                        className="w-8 h-8 rounded-full object-cover border border-[#25D366]/30 shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-[#25D366]/20 text-[#25D366] font-bold text-xs flex items-center justify-center shrink-0">
                        {row.name.charAt(0).toUpperCase()}
                      </div>
                    );
                  })()}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-white truncate">{row.name}</span>
                      <span className="text-[10px] text-sky-300 font-semibold shrink-0">Lv.{row.level}</span>
                      {isMe && (
                        <span className="text-[9px] px-1.5 rounded bg-[#25D366]/20 text-[#25D366] font-bold uppercase">
                          You
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-[#8696A0] tabular-nums">
                      {row.wins}W · {row.losses}L · {row.draws}D{row.bestScore > 0 ? ` · Best ${row.bestScore}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-bold text-[#25D366] tabular-nums">{row.verifiedXp.toLocaleString()} XP</p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
