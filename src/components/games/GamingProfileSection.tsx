import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  DollarSign,
  Edit3,
  ExternalLink,
  Flame,
  Gamepad2,
  History,
  Medal,
  RefreshCw,
  Shield,
  Sparkles,
  Star,
  Swords,
  TrendingUp,
  Trophy,
  User,
  X,
  Zap,
} from 'lucide-react';
import {
  DynamicGameDefinition,
  GameMatchHistoryRecord,
  GameUserStatsRecord,
  GamingProfile,
  TournamentTransactionRecord,
} from '../../types';
import { GAMES_CATALOG } from '../../data/gamesCatalog';
import {
  subscribeGamingProfile,
  subscribeMyGameStatsAndHistory,
  subscribeUserTournamentTransactions,
  updateGamingProfile,
} from '../../services/gamesMultiplayerService';

interface GamingProfileSectionProps {
  currentUid: string;
  currentName: string;
  currentAvatar?: string;
  dynamicGames?: DynamicGameDefinition[];
  onOpenTournament?: (tournamentId?: string) => void;
}

export const GamingProfileSection: React.FC<GamingProfileSectionProps> = ({
  currentUid,
  currentName,
  currentAvatar,
  dynamicGames = [],
  onOpenTournament,
}) => {
  const [profile, setProfile] = useState<GamingProfile | null>(null);
  const [stats, setStats] = useState<GameUserStatsRecord | null>(null);
  const [matchHistory, setMatchHistory] = useState<GameMatchHistoryRecord[]>([]);
  const [transactions, setTransactions] = useState<TournamentTransactionRecord[]>([]);
  const [activeSubTab, setActiveSubTab] = useState<'achievements' | 'history' | 'transactions'>('achievements');
  const [copiedId, setCopiedId] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Edit fields
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editFavGames, setEditFavGames] = useState<string[]>([]);

  const nexusAccountId = useMemo(() => `NXS-${currentUid.slice(0, 8).toUpperCase()}`, [currentUid]);

  // Subscribe to real-time Gaming Profile
  useEffect(() => {
    if (!currentUid) return;
    const unsub = subscribeGamingProfile(currentUid, (prof) => {
      setProfile(prof);
      if (prof) {
        setEditDisplayName(prof.displayName || currentName);
        setEditHandle(prof.gamingUsername || `Player_${currentUid.slice(0, 6)}`);
        setEditBio(prof.bio || '');
        setEditFavGames(prof.favoriteGames || []);
      }
    });
    return () => unsub();
  }, [currentUid, currentName]);

  // Subscribe to Match History & Stats
  useEffect(() => {
    if (!currentUid) return;
    const unsub = subscribeMyGameStatsAndHistory(
      currentUid,
      (s) => setStats(s),
      (h) => setMatchHistory(h)
    );
    return () => unsub();
  }, [currentUid]);

  // Subscribe to Tournament Reward Transactions
  useEffect(() => {
    if (!currentUid) return;
    const unsub = subscribeUserTournamentTransactions(currentUid, setTransactions);
    return () => unsub();
  }, [currentUid]);

  const level = profile?.level || Math.max(1, Math.floor((stats?.points || 0) / 250) + 1);
  const totalXp = profile?.xp ?? (stats?.points || 0);
  const played = stats?.totalPlayed ?? matchHistory.length;
  const wins = stats?.wins ?? matchHistory.filter((m) => m.outcome === 'win').length;
  const winRate = played > 0 ? Math.round((wins / played) * 100) : 0;
  const streak = stats?.currentStreak ?? 0;
  const bestStreak = stats?.bestStreak ?? streak;
  const tournamentsWon = profile?.tournamentsWon || 0;
  const tournamentsPlayed = profile?.tournamentsPlayed || 0;

  // Rank Tier computation
  const rankTier = useMemo(() => {
    if (level >= 100) return { label: 'Grandmaster', color: 'from-amber-400 to-rose-500', icon: '👑', border: 'border-amber-400/50' };
    if (level >= 50) return { label: 'Master', color: 'from-purple-400 to-pink-500', icon: '🔥', border: 'border-purple-400/50' };
    if (level >= 30) return { label: 'Diamond', color: 'from-cyan-400 to-blue-500', icon: '💠', border: 'border-cyan-400/50' };
    if (level >= 20) return { label: 'Platinum', color: 'from-teal-300 to-emerald-400', icon: '💎', border: 'border-teal-400/50' };
    if (level >= 10) return { label: 'Gold', color: 'from-amber-300 to-yellow-500', icon: '🥇', border: 'border-amber-400/50' };
    if (level >= 5) return { label: 'Silver', color: 'from-slate-200 to-slate-400', icon: '🥈', border: 'border-slate-300/50' };
    return { label: 'Bronze', color: 'from-amber-700 to-amber-900', icon: '🥉', border: 'border-amber-700/50' };
  }, [level]);

  // Level progress
  const xpCurrentLevel = totalXp % 250;
  const xpProgressPercent = Math.min(100, Math.round((xpCurrentLevel / 250) * 100));

  // Total cash won from transactions
  const totalCashWon = useMemo(() => {
    let sum = 0;
    transactions.forEach((tx) => {
      if (tx.moneyAwarded && tx.status === 'credited') {
        sum += tx.moneyAwarded;
      }
    });
    return sum;
  }, [transactions]);

  // All achievements with calculated unlock statuses
  const achievementsList = useMemo(() => {
    return [
      {
        id: 'first_win',
        title: 'First Victory',
        desc: 'Win your first online or AI game match',
        icon: '⚔️',
        unlocked: wins >= 1,
        progress: `${Math.min(1, wins)}/1`,
      },
      {
        id: 'streak_3',
        title: 'Hot Streak',
        desc: 'Achieve a win streak of 3 consecutive matches',
        icon: '🔥',
        unlocked: bestStreak >= 3,
        progress: `${Math.min(3, bestStreak)}/3`,
      },
      {
        id: 'streak_5',
        title: 'Unstoppable',
        desc: 'Achieve a win streak of 5 matches',
        icon: '⚡',
        unlocked: bestStreak >= 5,
        progress: `${Math.min(5, bestStreak)}/5`,
      },
      {
        id: 'xp_500',
        title: 'Rising Star',
        desc: 'Earn over 500 lifetime XP points',
        icon: '🌟',
        unlocked: totalXp >= 500,
        progress: `${Math.min(500, totalXp)}/500`,
      },
      {
        id: 'xp_2500',
        title: 'High Roller',
        desc: 'Earn over 2,500 lifetime XP points',
        icon: '💎',
        unlocked: totalXp >= 2500,
        progress: `${Math.min(2500, totalXp)}/2500`,
      },
      {
        id: 'matches_25',
        title: 'Veteran Fighter',
        desc: 'Complete 25 matches across all Nexus games',
        icon: '🛡️',
        unlocked: played >= 25,
        progress: `${Math.min(25, played)}/25`,
      },
      {
        id: 'trn_champion',
        title: 'Esports Champion',
        desc: 'Place 1st in an official Nexus Tournament',
        icon: '🏆',
        unlocked: tournamentsWon >= 1,
        progress: `${Math.min(1, tournamentsWon)}/1`,
      },
      {
        id: 'trn_veteran',
        title: 'Tournament Contender',
        desc: 'Participate in 5 competitive tournaments',
        icon: '🎯',
        unlocked: tournamentsPlayed >= 5,
        progress: `${Math.min(5, tournamentsPlayed)}/5`,
      },
    ];
  }, [wins, bestStreak, totalXp, played, tournamentsWon, tournamentsPlayed]);

  const handleCopyId = () => {
    navigator.clipboard?.writeText(nexusAccountId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleSaveProfile = async () => {
    setIsSaving(true);
    try {
      await updateGamingProfile(currentUid, {
        displayName: editDisplayName.trim() || currentName,
        gamingUsername: editHandle.trim() || `Player_${currentUid.slice(0, 6)}`,
        bio: editBio.trim(),
        favoriteGames: editFavGames,
      });
      setShowEditModal(false);
    } catch (err) {
      console.warn('Failed to update gaming profile:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const toggleFavGame = (gameId: string) => {
    setEditFavGames((prev) =>
      prev.includes(gameId) ? prev.filter((id) => id !== gameId) : [...prev, gameId]
    );
  };

  return (
    <div className="w-full max-w-5xl mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
      {/* ================= HERO PROFILE BANNER ================= */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B132B] via-[#0F1D36] to-[#0A1128] border border-emerald-500/25 p-5 md:p-8 shadow-xl shadow-black/40">
        <div className="absolute top-0 right-0 -mt-10 -mr-10 w-72 h-72 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 -mb-12 w-64 h-64 rounded-full bg-teal-500/5 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-center gap-4 md:gap-6">
            {/* Avatar & Level Crown */}
            <div className="relative flex-shrink-0">
              <div className="w-20 h-20 md:w-24 md:h-24 rounded-2xl overflow-hidden border-2 border-emerald-500/60 shadow-lg shadow-emerald-500/20 bg-[#16233B]">
                {profile?.avatarUrl || currentAvatar ? (
                  <img
                    src={profile?.avatarUrl || currentAvatar}
                    alt={profile?.displayName || currentName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-3xl font-black text-emerald-400">
                    {(profile?.displayName || currentName).charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
              <div className="absolute -bottom-2 -right-2 px-2 py-0.5 rounded-full bg-emerald-500 text-[#052E1E] text-[10px] font-black border border-emerald-300 shadow">
                LVL {level}
              </div>
            </div>

            {/* Names & Account ID */}
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl md:text-2xl font-black text-white tracking-wide">
                  {profile?.displayName || currentName}
                </h1>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-gradient-to-r ${rankTier.color} text-black border ${rankTier.border} shadow-sm flex items-center gap-1`}>
                  <span>{rankTier.icon}</span>
                  <span>{rankTier.label}</span>
                </span>
              </div>

              <p className="text-xs font-semibold text-emerald-400/90 font-mono">
                @{profile?.gamingUsername || `Player_${currentUid.slice(0, 6)}`}
              </p>

              {/* NEXUS Account ID badge */}
              <div className="flex items-center gap-2 pt-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/40 border border-emerald-500/30 text-emerald-300 text-[11px] font-mono shadow-inner">
                  <Shield className="w-3 h-3 text-emerald-400" />
                  <span className="text-slate-400 text-[10px] uppercase font-bold">NEXUS ID:</span>
                  <span className="font-bold tracking-wider">{nexusAccountId}</span>
                  <button
                    type="button"
                    onClick={handleCopyId}
                    title="Copy NEXUS ID for Tournament Payouts"
                    className="ml-1 text-slate-400 hover:text-emerald-400 transition"
                  >
                    {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {copiedId && (
                  <span className="text-[10px] text-emerald-400 font-bold animate-pulse">Copied!</span>
                )}
              </div>

              {profile?.bio && (
                <p className="text-xs text-slate-300/80 pt-1 max-w-md line-clamp-2">
                  {profile.bio}
                </p>
              )}
            </div>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex items-center gap-2.5 w-full md:w-auto">
            <button
              type="button"
              onClick={() => setShowEditModal(true)}
              className="flex-1 md:flex-none px-4 py-2.5 rounded-xl bg-[#16233B] hover:bg-[#1E2E4E] border border-emerald-500/30 text-white text-xs font-bold transition flex items-center justify-center gap-2"
            >
              <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Edit Profile</span>
            </button>
            {onOpenTournament && (
              <button
                type="button"
                onClick={() => onOpenTournament()}
                className="flex-1 md:flex-none px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-black shadow-lg shadow-emerald-500/25 transition flex items-center justify-center gap-1.5"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>Tournaments</span>
              </button>
            )}
          </div>
        </div>

        {/* Level XP Progress Bar */}
        <div className="mt-6 pt-5 border-t border-emerald-500/15">
          <div className="flex items-center justify-between text-xs font-bold mb-1.5">
            <span className="text-slate-300 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              <span>Level Progress</span>
            </span>
            <span className="text-emerald-400 font-mono">
              {xpCurrentLevel} / 250 XP <span className="text-slate-400">({xpProgressPercent}%)</span>
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-black/50 border border-emerald-500/20 overflow-hidden p-0.5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400 transition-all duration-700 ease-out shadow-sm"
              style={{ width: `${Math.max(4, xpProgressPercent)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold mt-1">
            <span>Level {level} ({rankTier.label})</span>
            <span>Level {level + 1} ({250 - xpCurrentLevel} XP needed)</span>
          </div>
        </div>
      </div>

      {/* ================= CAREER STATS GRID ================= */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Total XP */}
        <div className="p-4 rounded-2xl bg-[#0B132B] border border-emerald-500/20 shadow-md flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 flex-shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Total XP</div>
            <div className="text-lg font-black text-amber-400 font-mono">{totalXp.toLocaleString()}</div>
          </div>
        </div>

        {/* Matches Won */}
        <div className="p-4 rounded-2xl bg-[#0B132B] border border-emerald-500/20 shadow-md flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 flex-shrink-0">
            <Swords className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Victories</div>
            <div className="text-lg font-black text-emerald-400 font-mono">
              {wins} <span className="text-xs text-slate-400 font-normal">/ {played}</span>
            </div>
          </div>
        </div>

        {/* Win Rate */}
        <div className="p-4 rounded-2xl bg-[#0B132B] border border-emerald-500/20 shadow-md flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-500/10 border border-teal-500/30 flex items-center justify-center text-teal-400 flex-shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Win Rate</div>
            <div className="text-lg font-black text-teal-400 font-mono">{winRate}%</div>
          </div>
        </div>

        {/* Best Streak */}
        <div className="p-4 rounded-2xl bg-[#0B132B] border border-emerald-500/20 shadow-md flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 flex-shrink-0">
            <Flame className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Best Streak</div>
            <div className="text-lg font-black text-rose-400 font-mono">{bestStreak}🔥</div>
          </div>
        </div>

        {/* Tournaments Played */}
        <div className="p-4 rounded-2xl bg-[#0B132B] border border-emerald-500/20 shadow-md flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400 flex-shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Tournaments</div>
            <div className="text-lg font-black text-indigo-400 font-mono">
              {tournamentsPlayed} <span className="text-xs text-slate-400 font-normal">played</span>
            </div>
          </div>
        </div>

        {/* Tournaments Won */}
        <div className="p-4 rounded-2xl bg-[#0B132B] border border-emerald-500/20 shadow-md flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-yellow-500/10 border border-yellow-500/30 flex items-center justify-center text-yellow-400 flex-shrink-0">
            <Crown className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Championships</div>
            <div className="text-lg font-black text-yellow-400 font-mono">{tournamentsWon} 🏆</div>
          </div>
        </div>

        {/* Cash Prize Won */}
        <div className="p-4 rounded-2xl bg-[#0B132B] border border-emerald-500/20 shadow-md flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 flex-shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Cash Won</div>
            <div className="text-lg font-black text-emerald-400 font-mono">${totalCashWon.toFixed(2)}</div>
          </div>
        </div>

        {/* Verified Rewards */}
        <div className="p-4 rounded-2xl bg-[#0B132B] border border-emerald-500/20 shadow-md flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400 flex-shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Rewards</div>
            <div className="text-lg font-black text-blue-400 font-mono">{transactions.length} Payouts</div>
          </div>
        </div>
      </div>

      {/* ================= SUB-TABS NAVIGATION ================= */}
      <div className="flex border-b border-emerald-500/20 gap-3">
        <button
          type="button"
          onClick={() => setActiveSubTab('achievements')}
          className={`pb-3 px-3 text-xs font-bold transition flex items-center gap-2 border-b-2 ${
            activeSubTab === 'achievements'
              ? 'border-emerald-400 text-emerald-400'
              : 'border-transparent text-slate-400 hover:text-white'
          }`}
        >
          <Award className="w-4 h-4" />
          <span>Badges & Achievements</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('history')}
          className={`pb-3 px-3 text-xs font-bold transition flex items-center gap-2 border-b-2 ${
            activeSubTab === 'history'
              ? 'border-emerald-400 text-emerald-400'
              : 'border-transparent text-slate-400 hover:text-white'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Match History ({matchHistory.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('transactions')}
          className={`pb-3 px-3 text-xs font-bold transition flex items-center gap-2 border-b-2 ${
            activeSubTab === 'transactions'
              ? 'border-emerald-400 text-emerald-400'
              : 'border-transparent text-slate-400 hover:text-white'
          }`}
        >
          <Shield className="w-4 h-4" />
          <span>Reward Ledger ({transactions.length})</span>
        </button>
      </div>

      {/* ================= SUB-TAB 1: ACHIEVEMENTS & BADGES ================= */}
      {activeSubTab === 'achievements' && (
        <div className="space-y-4 animate-in fade-in duration-200">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            {achievementsList.map((ach) => (
              <div
                key={ach.id}
                className={`p-4 rounded-2xl border transition-all ${
                  ach.unlocked
                    ? 'bg-[#0B132B] border-emerald-500/40 shadow-sm shadow-emerald-500/10'
                    : 'bg-[#0B132B]/50 border-slate-800 opacity-60'
                }`}
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 rounded-xl bg-black/40 border border-emerald-500/20 flex items-center justify-center text-2xl">
                    {ach.icon}
                  </div>
                  {ach.unlocked ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[10px] font-black uppercase">
                      Unlocked
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono text-slate-400">
                      {ach.progress}
                    </span>
                  )}
                </div>
                <h4 className="text-xs font-bold text-white mb-0.5">{ach.title}</h4>
                <p className="text-[11px] text-slate-400 leading-snug">{ach.desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 2: MATCH HISTORY ================= */}
      {activeSubTab === 'history' && (
        <div className="space-y-2 animate-in fade-in duration-200">
          {matchHistory.length === 0 ? (
            <div className="py-12 text-center rounded-2xl bg-[#0B132B] border border-emerald-500/15">
              <Gamepad2 className="w-10 h-10 text-slate-500 mx-auto mb-2 opacity-60" />
              <p className="text-xs font-bold text-slate-300">No match records yet</p>
              <p className="text-[11px] text-slate-500">Play multiplayer games or solo arcade to build your history!</p>
            </div>
          ) : (
            <div className="space-y-2">
              {matchHistory.slice(0, 30).map((m) => {
                const isWin = m.outcome === 'win';
                const isDraw = m.outcome === 'draw';
                return (
                  <div
                    key={m.id}
                    className="p-3.5 rounded-2xl bg-[#0B132B] border border-emerald-500/20 flex items-center justify-between gap-3 hover:border-emerald-500/40 transition"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-black ${
                          isWin
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            : isDraw
                            ? 'bg-slate-700/50 text-slate-300 border border-slate-600'
                            : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                        }`}
                      >
                        {isWin ? 'W' : isDraw ? 'D' : 'L'}
                      </div>
                      <div>
                        <div className="text-xs font-black text-white flex items-center gap-2">
                          <span>{m.gameName || m.gameId}</span>
                          <span className="text-[10px] font-mono text-slate-400">
                            {m.mode?.toUpperCase() || 'VERSUS'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-2">
                          <span>vs {m.opponentName || 'Opponent'}</span>
                          <span>•</span>
                          <span>{new Date(m.playedAtMs || Date.now()).toLocaleDateString()}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-xs font-mono font-bold text-emerald-400">
                        +{m.pointsAwarded || (isWin ? 25 : 5)} XP
                      </div>
                      <div className="text-[10px] text-slate-400 font-semibold uppercase">
                        {isWin ? 'Victory' : isDraw ? 'Draw' : 'Defeat'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= SUB-TAB 3: REWARD TRANSACTIONS LEDGER ================= */}
      {activeSubTab === 'transactions' && (
        <div className="space-y-3 animate-in fade-in duration-200">
          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span className="text-emerald-300 font-semibold">
                All tournament winnings are cryptographically verified and bound to your NEXUS ID.
              </span>
            </div>
            <span className="text-slate-400 font-mono text-[11px] hidden sm:inline">
              ID: {nexusAccountId}
            </span>
          </div>

          {transactions.length === 0 ? (
            <div className="py-12 text-center rounded-2xl bg-[#0B132B] border border-emerald-500/15">
              <Trophy className="w-10 h-10 text-slate-500 mx-auto mb-2 opacity-60" />
              <p className="text-xs font-bold text-slate-300">No tournament reward transactions</p>
              <p className="text-[11px] text-slate-500">
                Compete in official NEXUS tournaments to win verified cash and XP rewards!
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {transactions.map((tx) => (
                <div
                  key={tx.id || tx.txId}
                  className="p-3.5 rounded-2xl bg-[#0B132B] border border-emerald-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-white">{tx.tournamentTitle}</span>
                      <span className="px-2 py-0.5 rounded text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-black uppercase">
                        {tx.status}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono flex flex-wrap items-center gap-2">
                      <span>Tx: {tx.txId || tx.id}</span>
                      <span>•</span>
                      <span>Rank #{tx.rank || 1}</span>
                      <span>•</span>
                      <span>{new Date(tx.timestamp || Date.now()).toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-auto">
                    {tx.pointsAwarded ? (
                      <span className="px-3 py-1 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 font-mono text-xs font-black">
                        +{tx.pointsAwarded} XP
                      </span>
                    ) : null}
                    {tx.moneyAwarded ? (
                      <span className="px-3 py-1 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono text-xs font-black">
                        +${tx.moneyAwarded.toFixed(2)} {tx.moneyCurrency || 'USD'}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================= EDIT PROFILE MODAL ================= */}
      {showEditModal && (
        <div className="fixed inset-0 z-[1250] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl bg-[#0B132B] border border-emerald-500/40 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-emerald-500/20 pb-3">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-emerald-400" />
                <span>Edit Gaming Profile</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Display Name</label>
                <input
                  type="text"
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  maxLength={30}
                  className="w-full px-3 py-2 rounded-xl bg-[#0F1D36] border border-emerald-500/30 text-white text-xs font-bold"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Gaming Handle</label>
                <div className="flex items-center rounded-xl bg-[#0F1D36] border border-emerald-500/30 px-3">
                  <span className="text-slate-400 text-xs font-bold">@</span>
                  <input
                    type="text"
                    value={editHandle}
                    onChange={(e) => setEditHandle(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                    maxLength={20}
                    className="w-full py-2 pl-1 bg-transparent text-white text-xs font-bold font-mono outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Bio</label>
                <textarea
                  rows={2}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  maxLength={160}
                  placeholder="Share your competitive gaming style or team status..."
                  className="w-full px-3 py-2 rounded-xl bg-[#0F1D36] border border-emerald-500/30 text-white text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Favorite Games</label>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-1">
                  {GAMES_CATALOG.slice(0, 10).map((g) => {
                    const isSelected = editFavGames.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => toggleFavGame(g.id)}
                        className={`px-2.5 py-1 rounded-xl text-[10px] font-bold transition flex items-center gap-1 border ${
                          isSelected
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                            : 'bg-[#0F1D36] border-slate-700 text-slate-400 hover:text-white'
                        }`}
                      >
                        <span>{g.name}</span>
                        {isSelected && <Check className="w-3 h-3 text-emerald-400" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-emerald-500/20">
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveProfile}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black shadow-lg shadow-emerald-500/25 disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
