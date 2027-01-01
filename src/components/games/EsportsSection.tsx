import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Crown,
  DollarSign,
  Eye,
  EyeOff,
  FileText,
  Filter,
  History,
  Info,
  KeyRound,
  Medal,
  MessageSquare,
  Play,
  Plus,
  Radio,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  DynamicGameDefinition,
  EsportsGameMode,
  EsportsRewardPayout,
  EsportsScoringRules,
  GameRoomState,
  GameTournamentRecord,
  GamingTeam,
  TournamentChatMessage,
} from '../../types';
import { GAMES_CATALOG, getGameCatalogMeta } from '../../data/gamesCatalog';
import {
  closeTournamentRegistration,
  createTournament,
  creditPlayerNexusXp,
  fetchEsportsRewardHistory,
  joinTournament,
  launchTournamentMatchRoom,
  sendTournamentMessage,
  spectateEsportsGroup,
  startEsportsTournament,
  submitEsportsDispute,
  subscribeTournamentMessages,
  withdrawTournament,
} from '../../services/gamesMultiplayerService';
import { subscribeGamingTeams } from '../../services/gamingCommunityService';
import { triggerDrawWinToast } from '../../motion/MotionContext';
import { DrawWinCheckmark, RollingNumber } from '../../motion/motionPrimitives';

interface EsportsSectionProps {
  currentUid: string;
  currentName: string;
  currentAvatar?: string;
  isAdmin?: boolean;
  tournaments: GameTournamentRecord[];
  dynamicGames: DynamicGameDefinition[];
  allowTournaments: boolean;
  onLaunchMatchRoom: (room: GameRoomState) => void;
  onOpenPlayerProfile?: (uid: string) => void;
}

type EsportsTopPage = 'discover' | 'my' | 'history' | 'details';
type DetailsSubTab =
  | 'overview'
  | 'registration'
  | 'groups'
  | 'leaderboard'
  | 'results'
  | 'chat'
  | 'final'
  | 'winner';

function formatCountdown(targetMs?: number, nowMs = Date.now()): string {
  if (!targetMs || !Number.isFinite(targetMs)) return 'Starts on Organizer Start';
  const diff = targetMs - nowMs;
  if (diff <= 0) return 'Schedule Reached';
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

function getGameMetaFlexible(gameId: string, dynamicGames: DynamicGameDefinition[]) {
  const dyn = dynamicGames.find((g) => g.id === gameId);
  if (dyn) {
    return {
      name: dyn.name,
      emoji: dyn.emoji || dyn.iconEmoji || '🎮',
      bannerUrl: dyn.bannerUrl,
    };
  }
  const cat = getGameCatalogMeta(gameId);
  return { name: cat.name, emoji: cat.emoji, bannerUrl: '' };
}

function getModeBadge(mode?: EsportsGameMode): string {
  if (mode === 'duo') return 'DUO (2v2)';
  if (mode === 'trio') return 'TRIO (3P)';
  if (mode === 'squad') return 'SQUAD (4P)';
  return 'SOLO (1v1)';
}

function getStatusColor(status: string): string {
  switch (status) {
    case 'live':
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
    case 'open':
    case 'published':
      return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
    case 'paused':
      return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
    case 'completed':
      return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
    case 'cancelled':
      return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
    default:
      return 'bg-slate-600/25 text-slate-300 border-slate-500/35';
  }
}

export const EsportsSection: React.FC<EsportsSectionProps> = ({
  currentUid,
  currentName,
  currentAvatar,
  isAdmin = false,
  tournaments,
  dynamicGames,
  allowTournaments,
  onLaunchMatchRoom,
  onOpenPlayerProfile,
}) => {
  const [page, setPage] = useState<EsportsTopPage>('discover');
  const [selectedTrnId, setSelectedTrnId] = useState<string>('');
  const [detailsTab, setDetailsTab] = useState<DetailsSubTab>('overview');
  const [selectedRoundIdx, setSelectedRoundIdx] = useState<number>(0);

  // Filters & search
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | EsportsGameMode>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'live' | 'completed'>('all');
  const [privateCodeInput, setPrivateCodeInput] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());

  // State & modals
  const [errorMsg, setErrorMsg] = useState('');
  const [busyId, setBusyId] = useState('');
  const [rewardHistory, setRewardHistory] = useState<EsportsRewardPayout[]>([]);
  const [gamingTeams, setGamingTeams] = useState<GamingTeam[]>([]);

  // Tournament Chat State
  const [tournamentMessages, setTournamentMessages] = useState<TournamentChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatRoomCodeInput, setChatRoomCodeInput] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Tournament Reward Configuration (Money, XP or Both)
  const [newRewardType, setNewRewardType] = useState<'xp' | 'money' | 'both'>('xp');
  const [newMoneyAmount, setNewMoneyAmount] = useState(50);
  const [newMoneyCurrency, setNewMoneyCurrency] = useState('USD');
  const [newIsOfficialAdmin, setNewIsOfficialAdmin] = useState(false);

  // Join modal state (Duo / Trio / Squad)
  const [joinTargetTrn, setJoinTargetTrn] = useState<GameTournamentRecord | null>(null);
  const [joinTeamMode, setJoinTeamMode] = useState<'create' | 'join' | 'linked'>('create');
  const [joinTeamName, setJoinTeamName] = useState(`${currentName}'s Squad`);
  const [joinTeamTag, setJoinTeamTag] = useState('NXS');
  const [joinExistingTeamId, setJoinExistingTeamId] = useState('');
  const [joinLinkedTeamId, setJoinLinkedTeamId] = useState('');
  const [joinPasscode, setJoinPasscode] = useState('');

  // Create tournament modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newGameId, setNewGameId] = useState<string>(GAMES_CATALOG[0]?.id || 'chess');
  const [newMode, setNewMode] = useState<EsportsGameMode>('solo');
  const [newMaxPlayers, setNewMaxPlayers] = useState(16);
  const [newTotalRounds, setNewTotalRounds] = useState(3);
  const [newQualifyPerRound, setNewQualifyPerRound] = useState(4);
  const [newVisibility, setNewVisibility] = useState<'public' | 'private'>('public');
  const [newJoinCode, setNewJoinCode] = useState('');
  const [newPrizePts, setNewPrizePts] = useState(250);
  const [newRulesText, setNewRulesText] = useState('');
  const [newKillPts, setNewKillPts] = useState(2);
  const [newFirstPlacePts, setNewFirstPlacePts] = useState(15);
  const [newSurvPtsPerMin, setNewSurvPtsPerMin] = useState(1);

  // Dispute modal
  const [disputeTarget, setDisputeTarget] = useState<{ roundIndex: number; groupId: string } | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  // Real Spectator Inspector modal
  const [spectateState, setSpectateState] = useState<{
    open: boolean;
    groupName: string;
    loading: boolean;
    supported: boolean;
    roomActive?: boolean;
    room?: GameRoomState;
    reason?: string;
  } | null>(null);

  useEffect(() => {
    if (!selectedTrnId) {
      setTournamentMessages([]);
      return;
    }
    const unsub = subscribeTournamentMessages(selectedTrnId, setTournamentMessages);
    return () => unsub();
  }, [selectedTrnId]);

  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    void fetchEsportsRewardHistory().then(setRewardHistory);
  }, [tournaments.length]);

  useEffect(() => {
    const unsub = subscribeGamingTeams(setGamingTeams, false);
    return () => unsub();
  }, []);

  const visibleTournaments = useMemo(
    () => tournaments.filter((t) => t.status !== 'draft'),
    [tournaments]
  );

  const selectedTrn = useMemo(
    () => visibleTournaments.find((t) => t.id === selectedTrnId) || null,
    [visibleTournaments, selectedTrnId]
  );

  useEffect(() => {
    if (selectedTrn) {
      setSelectedRoundIdx(selectedTrn.currentRoundIndex || 0);
    }
  }, [selectedTrn?.id, selectedTrn?.currentRoundIndex]);

  const filteredDiscover = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleTournaments.filter((t) => {
      if (modeFilter !== 'all' && (t.mode || 'solo') !== modeFilter) return false;
      if (statusFilter === 'open' && t.status !== 'open' && t.status !== 'published') return false;
      if (statusFilter === 'live' && t.status !== 'live' && t.status !== 'paused') return false;
      if (statusFilter === 'completed' && t.status !== 'completed') return false;
      if (!q) return true;
      const gMeta = getGameMetaFlexible(t.gameId, dynamicGames);
      return (
        t.title.toLowerCase().includes(q) ||
        gMeta.name.toLowerCase().includes(q) ||
        (t.createdByName || '').toLowerCase().includes(q)
      );
    });
  }, [visibleTournaments, search, modeFilter, statusFilter, dynamicGames]);

  const myTournaments = useMemo(
    () =>
      visibleTournaments.filter(
        (t) => Boolean(t.participants?.[currentUid]) || t.createdByUid === currentUid
      ),
    [visibleTournaments, currentUid]
  );

  const completedHistory = useMemo(
    () => visibleTournaments.filter((t) => t.status === 'completed' || t.status === 'cancelled'),
    [visibleTournaments]
  );

  const myRewards = useMemo(
    () => rewardHistory.filter((r) => r.recipientUid === currentUid),
    [rewardHistory, currentUid]
  );

  const openDetails = (trn: GameTournamentRecord, initialSubTab: DetailsSubTab = 'overview') => {
    setSelectedTrnId(trn.id);
    setDetailsTab(initialSubTab);
    setPage('details');
    setErrorMsg('');
  };

  const handleOpenJoinFlow = (trn: GameTournamentRecord) => {
    setErrorMsg('');
    if ((trn.mode || 'solo') === 'solo' && trn.visibility !== 'private') {
      void executeQuickSoloJoin(trn);
      return;
    }
    setJoinTeamMode('create');
    setJoinTeamName(`${currentName}'s Squad`);
    setJoinTeamTag((currentName.slice(0, 3) || 'NXS').toUpperCase());
    const openSquads = Object.values(trn.teams || {}).filter(
      (tm) => tm.memberUids.length < (trn.teamSize || 2)
    );
    setJoinExistingTeamId(openSquads[0]?.teamId || '');
    setJoinLinkedTeamId(gamingTeams[0]?.id || '');
    setJoinPasscode(trn.joinCode || '');
    setJoinTargetTrn(trn);
  };

  const executeQuickSoloJoin = async (trn: GameTournamentRecord) => {
    setBusyId(trn.id);
    setErrorMsg('');
    try {
      await joinTournament(trn.id, currentUid, currentName, {
        joinCode: trn.joinCode,
        avatar: currentAvatar,
      });
      triggerDrawWinToast(`Registered for "${trn.title}"!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to register.');
    } finally {
      setBusyId('');
    }
  };

  const executeTeamJoinSubmit = async () => {
    if (!joinTargetTrn) return;
    setBusyId(joinTargetTrn.id);
    setErrorMsg('');
    try {
      const mode = joinTargetTrn.mode || 'solo';
      if (mode === 'solo') {
        await joinTournament(joinTargetTrn.id, currentUid, currentName, {
          joinCode: joinPasscode || joinTargetTrn.joinCode,
          avatar: currentAvatar,
        });
      } else if (joinTeamMode === 'join' && joinExistingTeamId) {
        await joinTournament(joinTargetTrn.id, currentUid, currentName, {
          joinCode: joinPasscode || joinTargetTrn.joinCode,
          avatar: currentAvatar,
          teamAction: 'join',
          teamId: joinExistingTeamId,
        });
      } else if (joinTeamMode === 'linked' && joinLinkedTeamId) {
        const linked = gamingTeams.find((g) => g.id === joinLinkedTeamId);
        await joinTournament(joinTargetTrn.id, currentUid, currentName, {
          joinCode: joinPasscode || joinTargetTrn.joinCode,
          avatar: currentAvatar,
          teamAction: 'create',
          externalTeamId: linked?.id,
          teamName: linked?.name || joinTeamName,
          teamTag: linked?.tag || joinTeamTag,
        });
      } else {
        await joinTournament(joinTargetTrn.id, currentUid, currentName, {
          joinCode: joinPasscode || joinTargetTrn.joinCode,
          avatar: currentAvatar,
          teamAction: 'create',
          teamName: joinTeamName.trim() || `${currentName}'s Squad`,
          teamTag: joinTeamTag.trim() || 'NXS',
        });
      }
      triggerDrawWinToast(`Successfully joined "${joinTargetTrn.title}"!`);
      setJoinTargetTrn(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusyId('');
    }
  };

  const handleSpectateGroup = async (trn: GameTournamentRecord, groupId: string, groupName: string) => {
    setSpectateState({
      open: true,
      groupName,
      loading: true,
      supported: true,
    });
    try {
      const res = await spectateEsportsGroup(trn.id, groupId);
      setSpectateState({
        open: true,
        groupName,
        loading: false,
        supported: res.supported,
        roomActive: res.roomActive,
        room: res.room,
        reason: res.reason,
      });
    } catch (err) {
      setSpectateState({
        open: true,
        groupName,
        loading: false,
        supported: false,
        reason: err instanceof Error ? err.message : 'Unable to inspect live room.',
      });
    }
  };

  if (!allowTournaments) {
    return (
      <div className="max-w-2xl mx-auto p-6 rounded-2xl bg-[#182229] border border-[#2A3942] text-center space-y-2">
        <Trophy className="w-8 h-8 text-slate-500 mx-auto" />
        <p className="text-sm font-bold text-white">Esports Tournaments Temporarily Unavailable</p>
        <p className="text-xs text-slate-400">Tournaments are currently paused by the administrator.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {/* Top Esports Sub-Navigation Bar */}
      <div className="p-3.5 rounded-2xl bg-[#182229] border border-[#2A3942] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {[
            { id: 'discover', label: 'Discover', icon: Trophy },
            { id: 'my', label: `My Tournaments (${myTournaments.length})`, icon: Swords },
            { id: 'history', label: 'History & Rewards', icon: History },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = page === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPage(tab.id as EsportsTopPage);
                  setErrorMsg('');
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                  active
                    ? 'bg-emerald-500 text-[#052E1E]'
                    : 'bg-[#0B141A] text-slate-300 border border-[#2A3942] hover:border-emerald-500/40'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black shadow transition-all active:scale-95 shrink-0"
        >
          <Plus className="w-4 h-4" /> Host Tournament
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg('')} className="text-rose-300">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* === PAGE 1: TOURNAMENT DISCOVER === */}
      {page === 'discover' && (
        <div className="space-y-4">
          {/* Private Join Code + Filters */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className="p-3 rounded-2xl bg-[#182229] border border-purple-500/30 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-purple-400 shrink-0" />
              <input
                type="text"
                placeholder="Private Join Code (e.g. A1B2C3)"
                value={privateCodeInput}
                onChange={(e) =>
                  setPrivateCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                }
                maxLength={8}
                className="flex-1 min-w-0 bg-[#0B141A] border border-[#2A3942] rounded-xl px-2.5 py-1.5 text-xs text-white font-mono uppercase focus:outline-none focus:border-purple-400"
              />
              <button
                type="button"
                disabled={!privateCodeInput.trim() || Boolean(busyId)}
                onClick={async () => {
                  const code = privateCodeInput.trim().toUpperCase();
                  const hit = visibleTournaments.find(
                    (t) => t.visibility === 'private' && t.joinCode?.toUpperCase() === code
                  );
                  if (!hit) {
                    setErrorMsg(`No private tournament found for code "${code}".`);
                    return;
                  }
                  setPrivateCodeInput('');
                  if ((hit.mode || 'solo') === 'solo') {
                    await executeQuickSoloJoin({ ...hit, joinCode: code });
                  } else {
                    setJoinPasscode(code);
                    handleOpenJoinFlow(hit);
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-purple-500 hover:bg-purple-400 text-white text-xs font-bold shrink-0 disabled:opacity-45"
              >
                Join
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-[#182229] border border-[#2A3942] flex items-center gap-2">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tournaments, games, organizers..."
                className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-1" />
              {(['all', 'solo', 'duo', 'trio', 'squad'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModeFilter(m)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase shrink-0 ${
                    modeFilter === m
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                      : 'bg-[#182229] text-slate-400 border border-[#2A3942]'
                  }`}
                >
                  {m === 'all' ? 'All Modes' : m}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {(['all', 'open', 'live', 'completed'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize ${
                    statusFilter === s
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-400/50'
                      : 'bg-[#182229] text-slate-400 border border-[#2A3942]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {filteredDiscover.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#182229] border border-[#2A3942] text-center space-y-2">
              <Medal className="w-9 h-9 text-amber-400 mx-auto" />
              <p className="text-sm font-bold text-white">No Matching Tournaments</p>
              <p className="text-xs text-slate-400">
                Try clearing filters or click &ldquo;Host Tournament&rdquo; to launch your own!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredDiscover.map((trn) => {
                const gm = getGameMetaFlexible(trn.gameId, dynamicGames);
                const count = Object.keys(trn.participants || {}).length;
                const teamCount = Object.keys(trn.teams || {}).length;
                const joined = Boolean(trn.participants?.[currentUid]);
                const banner = trn.bannerUrl || gm.bannerUrl;
                return (
                  <div
                    key={trn.id}
                    className={`rounded-2xl overflow-hidden flex flex-col justify-between transition-all duration-200 ${
                      trn.isOfficialAdmin
                        ? 'bg-gradient-to-b from-[#18283E] via-[#0F1E36] to-[#0A1324] border-2 border-amber-400/80 shadow-[0_0_24px_rgba(245,158,11,0.22)] hover:border-amber-300'
                        : 'bg-[#0F1D36] border border-[#1E3A5F] hover:border-emerald-400/60 shadow-lg'
                    }`}
                  >
                    {trn.isOfficialAdmin && (
                      <div className="px-3.5 py-1.5 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 flex items-center justify-between shadow-sm">
                        <div className="flex items-center gap-1.5 text-slate-950 font-black text-[10px] tracking-wider uppercase">
                          <Crown className="w-3.5 h-3.5 fill-current" />
                          <span>CREATED BY ADMIN</span>
                        </div>
                        <span className="text-[10px] font-bold text-slate-900 bg-black/15 px-2 py-0.2 rounded-full">
                          OFFICIAL
                        </span>
                      </div>
                    )}
                    {banner && (
                      <div className="h-24 w-full relative overflow-hidden bg-[#070D1E]">
                        <img src={banner} alt={trn.title} className="w-full h-full object-cover opacity-85" />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#0F1D36] via-transparent to-transparent" />
                      </div>
                    )}
                    <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-2xl shrink-0">{gm.emoji}</span>
                            <div className="min-w-0">
                              <h3 className="text-sm font-black text-white truncate">{trn.title}</h3>
                              <p className="text-[11px] text-slate-400 truncate">{gm.name}</p>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase shrink-0 ${getStatusColor(
                              trn.status
                            )}`}
                          >
                            {trn.status.replace(/_/g, ' ')}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                            {getModeBadge(trn.mode)}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#070D1E] text-slate-300 border border-[#1E3A5F]">
                            {trn.totalRounds || 3} Rounds
                          </span>
                          {(trn.entryFeePts || 0) > 0 ? (
                            <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300">
                              Fee: {trn.entryFeePts} pts
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              Free Entry
                            </span>
                          )}
                          {trn.visibility === 'private' && (
                            <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300">
                              PRIVATE
                            </span>
                          )}
                        </div>

                        {trn.description && (
                          <p className="text-xs text-slate-300 line-clamp-2">{trn.description}</p>
                        )}
                      </div>

                      <div className="space-y-2.5 pt-2 border-t border-white/5">
                        <div className="flex items-center justify-between text-xs">
                          {trn.rewardType === 'money' ? (
                            <span className="text-emerald-400 font-bold inline-flex items-center gap-1">
                              <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                              {trn.moneyPrizeAmount || trn.prizePoolPts} {trn.moneyCurrency || 'USD'} Prize
                            </span>
                          ) : trn.rewardType === 'both' ? (
                            <span className="text-amber-300 font-bold inline-flex items-center gap-1">
                              <Coins className="w-3.5 h-3.5 text-amber-400" />
                              {trn.moneyPrizeAmount} {trn.moneyCurrency || 'USD'} + {trn.prizePoolPts} XP
                            </span>
                          ) : (
                            <span className="text-emerald-300 font-bold inline-flex items-center gap-1">
                              <Sparkles className="w-3.5 h-3.5 text-emerald-400" /> {trn.prizeLabel}
                            </span>
                          )}
                          <span className="text-slate-300 tabular-nums">
                            {count}/{trn.maxPlayers} players
                            {(trn.mode || 'solo') !== 'solo' ? ` (${teamCount} squads)` : ''}
                          </span>
                        </div>

                        {trn.scheduledStartAtMs && trn.status === 'open' && (
                          <p className="text-[11px] text-sky-300 inline-flex items-center gap-1 tabular-nums">
                            <Clock className="w-3 h-3" /> {formatCountdown(trn.scheduledStartAtMs, nowTick)}
                          </p>
                        )}

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openDetails(trn, trn.status === 'completed' ? 'final' : 'overview')}
                            className="flex-1 min-h-[38px] px-3 py-2 rounded-xl bg-[#0B141A] hover:bg-[#202C33] border border-[#2A3942] text-xs font-bold text-slate-200"
                          >
                            View Details & Bracket
                          </button>
                          {(trn.status === 'open' || trn.status === 'published') &&
                            !joined &&
                            !trn.suspendedUids?.[currentUid] && (
                              <button
                                type="button"
                                disabled={busyId === trn.id || count >= trn.maxPlayers}
                                onClick={() => handleOpenJoinFlow(trn)}
                                className="min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-black disabled:opacity-50"
                              >
                                {busyId === trn.id ? 'Joining...' : 'Join'}
                              </button>
                            )}
                          {joined && (
                            <span className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-300 text-[11px] font-bold">
                              Joined ✓
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* === PAGE 4: MY TOURNAMENTS === */}
      {page === 'my' && (
        <div className="space-y-3">
          {myTournaments.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#182229] border border-[#2A3942] text-center space-y-2">
              <Swords className="w-8 h-8 text-emerald-400 mx-auto" />
              <p className="text-sm font-bold text-white">You haven&apos;t joined or hosted a tournament yet</p>
              <button
                type="button"
                onClick={() => setPage('discover')}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-bold"
              >
                Browse Open Tournaments
              </button>
            </div>
          ) : (
            myTournaments.map((trn) => {
              const gm = getGameMetaFlexible(trn.gameId, dynamicGames);
              const myPart = trn.participants?.[currentUid];
              const myStanding = (trn.standings || []).find(
                (s) => s.participantId === (myPart?.teamId || currentUid)
              );
              return (
                <div
                  key={trn.id}
                  className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg">{gm.emoji}</span>
                      <h4 className="text-sm font-bold text-white">{trn.title}</h4>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${getStatusColor(trn.status)}`}>
                        {trn.status.replace(/_/g, ' ')}
                      </span>
                      {trn.createdByUid === currentUid && (
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                          HOST
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400">
                      {myPart?.teamName ? `Squad: ${myPart.teamName} · ` : ''}
                      {myStanding
                        ? `Rank #${myStanding.rank} · ${myStanding.totalXp} Verified XP`
                        : 'Pending Match Start'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(trn.status === 'open' || trn.status === 'published') && myPart && (
                      <button
                        type="button"
                        disabled={busyId === trn.id}
                        onClick={async () => {
                          setBusyId(trn.id);
                          try {
                            await withdrawTournament(trn.id);
                            triggerDrawWinToast('Withdrew from tournament.');
                          } catch (err) {
                            setErrorMsg(err instanceof Error ? err.message : 'Unable to withdraw.');
                          } finally {
                            setBusyId('');
                          }
                        }}
                        className="px-3 py-2 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/35 text-xs font-bold"
                      >
                        Withdraw
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openDetails(trn, trn.status === 'live' ? 'groups' : 'overview')}
                      className="px-3.5 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-bold"
                    >
                      Open Hub
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* === PAGE 10: TOURNAMENT HISTORY & REWARDS === */}
      {page === 'history' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-[#182229] border border-amber-500/35 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" /> My Earned Tournament Rewards ({myRewards.length})
            </h3>
            {myRewards.length === 0 ? (
              <p className="text-xs text-slate-400">
                Complete verified tournaments on the podium to receive points and trophy payouts!
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {myRewards.map((rw) => (
                  <div
                    key={rw.payoutId}
                    className="p-3 rounded-xl bg-[#0B141A] border border-amber-500/30 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{rw.tournamentTitle}</p>
                      <p className="text-[11px] text-amber-300">{rw.rewardTitle} (Rank #{rw.rank})</p>
                      <p className="text-[10px] text-slate-500">
                        {new Date(rw.issuedAtMs).toLocaleDateString()}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-black tabular-nums shrink-0">
                      +{rw.pointsAwarded} pts
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-[#182229] border border-[#2A3942] divide-y divide-[#222E35]">
            <div className="px-4 py-3 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Past Tournaments Archive
              </h3>
              <span className="text-[11px] text-slate-400">{completedHistory.length} total</span>
            </div>
            {completedHistory.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">No completed tournaments yet.</p>
            ) : (
              completedHistory.map((trn) => {
                const gm = getGameMetaFlexible(trn.gameId, dynamicGames);
                return (
                  <div
                    key={trn.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-[#202C33]/40"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">
                        {gm.emoji} {trn.title}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {trn.winnerName ? `Champion: ${trn.winnerName} · ` : ''}
                        {trn.completedAtMs ? new Date(trn.completedAtMs).toLocaleDateString() : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openDetails(trn, trn.status === 'completed' ? 'final' : 'overview')}
                      className="px-3 py-1.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-emerald-300 font-bold shrink-0"
                    >
                      View Results
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* === PAGES 2, 5, 6, 7, 8, 9: TOURNAMENT DETAILS WORKSPACE === */}
      {page === 'details' && selectedTrn && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setPage('discover')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#182229] border border-[#2A3942] text-xs font-bold text-slate-200 hover:text-white"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> All Tournaments
            </button>

            <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold uppercase ${getStatusColor(selectedTrn.status)}`}>
              {selectedTrn.status.replace(/_/g, ' ')}
            </span>
          </div>

          {/* Hero Banner Card */}
          <div
            className={`rounded-3xl overflow-hidden transition-all duration-200 ${
              selectedTrn.isOfficialAdmin
                ? 'bg-gradient-to-b from-[#18283E] via-[#0F1E36] to-[#0A1324] border-2 border-amber-400/80 shadow-[0_0_30px_rgba(245,158,11,0.25)]'
                : 'bg-[#0F1D36] border border-[#1E3A5F] shadow-xl'
            }`}
          >
            {selectedTrn.isOfficialAdmin && (
              <div className="px-4 py-2 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 flex items-center justify-between shadow-md">
                <div className="flex items-center gap-2 text-slate-950 font-black text-xs tracking-wider uppercase">
                  <Crown className="w-4 h-4 fill-current" />
                  <span>CREATED BY ADMIN — OFFICIAL TOURNAMENT</span>
                </div>
                <span className="text-[11px] font-black text-slate-950 bg-black/15 px-2.5 py-0.5 rounded-full">
                  VERIFIED ESPORTS
                </span>
              </div>
            )}
            {selectedTrn.bannerUrl && (
              <div className="h-36 sm:h-44 w-full relative overflow-hidden bg-[#070D1E]">
                <img
                  src={selectedTrn.bannerUrl}
                  alt={selectedTrn.title}
                  className="w-full h-full object-cover opacity-85"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0F1D36] via-[#0F1D36]/40 to-transparent" />
              </div>
            )}
            <div className="p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-2xl">
                      {getGameMetaFlexible(selectedTrn.gameId, dynamicGames).emoji}
                    </span>
                    <h2 className="text-lg font-black text-white">{selectedTrn.title}</h2>
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                      {getModeBadge(selectedTrn.mode)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    {getGameMetaFlexible(selectedTrn.gameId, dynamicGames).name} · Hosted by{' '}
                    <span className="text-white font-semibold">{selectedTrn.createdByName || 'Nexus Admin'}</span>
                    {selectedTrn.visibility === 'private' && selectedTrn.joinCode
                      ? ` · Join Code: ${selectedTrn.joinCode}`
                      : ''}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-bold">
                    {selectedTrn.rewardType === 'money' && (
                      <span className="px-3 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 inline-flex items-center gap-1.5">
                        <DollarSign className="w-4 h-4 text-emerald-400" />
                        {selectedTrn.moneyPrizeAmount || selectedTrn.prizePoolPts} {selectedTrn.moneyCurrency || 'USD'} Cash Prize
                      </span>
                    )}
                    {selectedTrn.rewardType === 'both' && (
                      <span className="px-3 py-1 rounded-lg bg-gradient-to-r from-amber-500/25 to-emerald-500/25 text-amber-200 border border-amber-400/40 inline-flex items-center gap-1.5">
                        <Coins className="w-4 h-4 text-amber-400" />
                        {selectedTrn.moneyPrizeAmount} {selectedTrn.moneyCurrency || 'USD'} + {selectedTrn.prizePoolPts} XP Reward
                      </span>
                    )}
                    {(!selectedTrn.rewardType || selectedTrn.rewardType === 'xp') && (
                      <span className="px-3 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 inline-flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-emerald-400" />
                        {selectedTrn.prizePoolPts || 250} XP Pool Reward
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(selectedTrn.status === 'open' || selectedTrn.status === 'published') &&
                    !selectedTrn.participants?.[currentUid] &&
                    !selectedTrn.suspendedUids?.[currentUid] && (
                      <button
                        type="button"
                        onClick={() => handleOpenJoinFlow(selectedTrn)}
                        className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-black shadow-lg"
                      >
                        Register / Join Now
                      </button>
                    )}
                  {(selectedTrn.status === 'open' || selectedTrn.status === 'published') &&
                    selectedTrn.participants?.[currentUid] && (
                      <button
                        type="button"
                        disabled={busyId === selectedTrn.id}
                        onClick={async () => {
                          setBusyId(selectedTrn.id);
                          try {
                            await withdrawTournament(selectedTrn.id);
                            triggerDrawWinToast('Withdrew from tournament.');
                          } catch (err) {
                            setErrorMsg(err instanceof Error ? err.message : 'Unable to withdraw.');
                          } finally {
                            setBusyId('');
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/35 text-xs font-bold"
                      >
                        Withdraw
                      </button>
                    )}
                </div>
              </div>

              {/* Creator quick start controls */}
              {selectedTrn.createdByUid === currentUid &&
                (selectedTrn.status === 'open' || selectedTrn.status === 'registration_closed') && (
                  <div className="p-3 rounded-xl bg-[#0B141A] border border-amber-500/30 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold text-amber-300">Host Controls:</span>
                    {selectedTrn.status === 'open' && (
                      <button
                        type="button"
                        onClick={() => void closeTournamentRegistration(selectedTrn.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#202C33] text-xs font-bold text-slate-200"
                      >
                        Close Registration
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={Object.keys(selectedTrn.participants || {}).length < 2}
                      onClick={async () => {
                        try {
                          await startEsportsTournament(selectedTrn.id, 2);
                          triggerDrawWinToast('Groups divided automatically! Round 1 is LIVE!');
                          setDetailsTab('groups');
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Unable to start tournament.');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 text-[#052E1E] text-xs font-bold disabled:opacity-45"
                    >
                      Start & Divide Into Groups
                    </button>
                  </div>
                )}

              {/* Integration Truth Notice */}
              {selectedTrn.integrationInfo && (
                <div className="px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center gap-2 text-[11px] text-slate-300">
                  <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>{selectedTrn.integrationInfo.integrationLabel}</span>
                </div>
              )}

              {/* Details Sub-Navigation */}
              <div className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-white/5">
                {[
                  { id: 'overview', label: 'Details & Rules', icon: FileText },
                  { id: 'registration', label: 'Registration & Roster', icon: UserPlus },
                  { id: 'groups', label: 'Teams & Groups', icon: Users },
                  { id: 'leaderboard', label: 'Live Leaderboard', icon: Trophy },
                  { id: 'results', label: 'Round Results', icon: ShieldCheck },
                  { id: 'chat', label: 'Tournament Chat', icon: MessageSquare },
                  { id: 'final', label: 'Final Rankings', icon: Medal },
                  { id: 'winner', label: 'Winner Podium', icon: Crown },
                ].map((sub) => {
                  const Icon = sub.icon;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setDetailsTab(sub.id as DetailsSubTab)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 ${
                        detailsTab === sub.id
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                          : 'bg-[#0B141A] text-slate-400 border border-[#2A3942]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" /> {sub.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* SUB-PAGE 2: DETAILS & SCORING RULES */}
          {detailsTab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  XP Scoring System
                </h4>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942]">
                    <p className="text-[10px] text-slate-400">Kill / Elimination</p>
                    <p className="font-black text-white text-sm">
                      +{selectedTrn.scoringRules?.killPoints ?? 2} XP
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942]">
                    <p className="text-[10px] text-slate-400">Survival Time</p>
                    <p className="font-black text-white text-sm">
                      +{selectedTrn.scoringRules?.survivalPointsPerMin ?? 1} XP/min
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] col-span-2">
                    <p className="text-[10px] text-slate-400 mb-1">Placement Points</p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(
                        selectedTrn.scoringRules?.placementPoints || { '1': 15, '2': 10, '3': 7 }
                      ).map(([rankKey, pts]) => (
                        <span
                          key={rankKey}
                          className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[11px] font-bold"
                        >
                          #{rankKey}: +{pts} XP
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                {selectedTrn.rulesText && (
                  <div className="space-y-1 pt-2 border-t border-white/5">
                    <p className="text-[11px] font-bold text-slate-300">Official Tournament Rules</p>
                    <p className="text-xs text-slate-300 whitespace-pre-wrap">{selectedTrn.rulesText}</p>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Prize Pool Breakdown & Roster ({Object.keys(selectedTrn.participants || {}).length}/
                  {selectedTrn.maxPlayers})
                </h4>
                <div className="space-y-1.5">
                  {(selectedTrn.prizeBreakdown && selectedTrn.prizeBreakdown.length > 0
                    ? selectedTrn.prizeBreakdown
                    : [{ rank: 1, label: selectedTrn.prizeLabel, points: selectedTrn.prizePoolPts || 250 }]
                  ).map((tier) => (
                    <div
                      key={tier.rank}
                      className="px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-slate-200">
                        #{tier.rank} · {tier.label}
                      </span>
                      <span className="font-black text-amber-300 tabular-nums">{tier.points} pts</span>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-white/5 max-h-44 overflow-y-auto space-y-1">
                  {Object.values(selectedTrn.participants || {}).map((p) => (
                    <div
                      key={p.uid}
                      className="flex items-center justify-between text-xs px-2 py-1 rounded-lg bg-[#0B141A]/70"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenPlayerProfile?.(p.uid)}
                        className="font-semibold text-white hover:text-emerald-300 truncate"
                      >
                        {p.name}
                      </button>
                      {p.teamName && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">
                          {p.teamName}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* SUB-PAGE: REGISTRATION & ROSTER */}
          {detailsTab === 'registration' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#0F1D36] border border-[#1E3A5F] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
                <div className="space-y-1">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Registration & Participant Capacity
                  </h4>
                  <p className="text-xs text-slate-300">
                    Registered: <span className="font-bold text-white tabular-nums">{Object.keys(selectedTrn.participants || {}).length}</span> / {selectedTrn.maxPlayers} players
                    {(selectedTrn.mode || 'solo') !== 'solo' ? ` (${Object.keys(selectedTrn.teams || {}).length} squads)` : ''}
                  </p>
                  <div className="w-full sm:w-64 h-2 rounded-full bg-[#070D1E] overflow-hidden mt-1.5">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-green-400 rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, (Object.keys(selectedTrn.participants || {}).length / selectedTrn.maxPlayers) * 100)}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {(selectedTrn.status === 'open' || selectedTrn.status === 'published') &&
                    !selectedTrn.participants?.[currentUid] &&
                    !selectedTrn.suspendedUids?.[currentUid] && (
                      <button
                        type="button"
                        disabled={Object.keys(selectedTrn.participants || {}).length >= selectedTrn.maxPlayers}
                        onClick={() => handleOpenJoinFlow(selectedTrn)}
                        className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs shadow-lg shadow-emerald-500/20 disabled:opacity-40"
                      >
                        {Object.keys(selectedTrn.participants || {}).length >= selectedTrn.maxPlayers ? 'Tournament Full' : 'Register Now'}
                      </button>
                    )}
                  {selectedTrn.participants?.[currentUid] && (
                    <span className="px-3.5 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-bold inline-flex items-center gap-1.5">
                      <Check className="w-4 h-4 text-emerald-400" /> You Are Registered
                    </span>
                  )}
                </div>
              </div>

              {/* Confirmed Participants Grid */}
              <div className="p-4 rounded-2xl bg-[#0F1D36] border border-[#1E3A5F] space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-bold text-white">
                    Confirmed Roster ({Object.keys(selectedTrn.participants || {}).length})
                  </h5>
                  <span className="text-[11px] text-slate-400">Mode: {getModeBadge(selectedTrn.mode)}</span>
                </div>
                {Object.keys(selectedTrn.participants || {}).length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">No players registered yet. Be the first to join!</div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {Object.values(selectedTrn.participants || {}).map((part, idx) => (
                      <div
                        key={part.uid}
                        className="p-3 rounded-xl bg-[#070D1E] border border-[#1E3A5F] flex items-center gap-3"
                      >
                        <div className="w-9 h-9 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-xs font-black text-emerald-300 shrink-0 overflow-hidden">
                          {part.avatar ? (
                            <img src={part.avatar} alt={part.name} className="w-full h-full object-cover" />
                          ) : (
                            part.name.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenPlayerProfile?.(part.uid)}
                              className="text-xs font-bold text-white hover:text-emerald-300 truncate"
                            >
                              {part.name}
                            </button>
                            {part.uid === selectedTrn.createdByUid && (
                              <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                                HOST
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-400 truncate">
                            {part.teamName ? `Squad: ${part.teamName}` : `Seed #${idx + 1} · NEXUS: ${part.uid.slice(0, 6)}`}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUB-PAGE: REAL-TIME TOURNAMENT CHAT */}
          {detailsTab === 'chat' && (
            <div className="p-4 rounded-2xl bg-[#0F1D36] border border-[#1E3A5F] space-y-3">
              <div className="flex items-center justify-between border-b border-[#1E3A5F] pb-2.5">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-emerald-400" />
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                    Live Tournament Strategy & Coordination Chat
                  </h4>
                </div>
                <span className="text-[10px] text-slate-400 font-mono">
                  {tournamentMessages.length} msgs
                </span>
              </div>

              {/* Message Feed */}
              <div className="h-72 overflow-y-auto space-y-2.5 p-3 rounded-xl bg-[#070D1E] border border-[#1E3A5F]">
                {tournamentMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-1.5">
                    <MessageSquare className="w-8 h-8 text-slate-600" />
                    <p className="text-xs font-bold text-slate-400">No messages yet in this tournament room</p>
                    <p className="text-[11px] text-slate-500 max-w-xs">
                      Say hello, coordinate match start times, or share multiplayer room codes!
                    </p>
                  </div>
                ) : (
                  tournamentMessages.map((msg) => {
                    const isMe = msg.senderUid === currentUid;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} space-y-0.5`}
                      >
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 px-1">
                          <span className="font-bold text-slate-200">{msg.senderName}</span>
                          {msg.isAdmin && (
                            <span className="px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[9px]">
                              ADMIN
                            </span>
                          )}
                          {msg.isOrganizer && !msg.isAdmin && (
                            <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold text-[9px]">
                              HOST
                            </span>
                          )}
                          <span>
                            {new Date(msg.createdAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div
                          className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-xs ${
                            isMe
                              ? 'bg-emerald-600 text-white rounded-br-none'
                              : 'bg-[#132238] border border-[#1E3A5F] text-slate-200 rounded-bl-none'
                          }`}
                        >
                          <p className="break-words">{msg.text}</p>
                          {msg.roomCode && (
                            <div className="mt-1.5 pt-1.5 border-t border-white/15 flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-black text-amber-300 tracking-wider">
                                Code: {msg.roomCode}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setPrivateCodeInput(msg.roomCode || '');
                                  triggerDrawWinToast(`Room code ${msg.roomCode} ready!`);
                                }}
                                className="px-2 py-0.5 rounded bg-black/40 hover:bg-black/60 text-[10px] font-bold text-white transition-colors"
                              >
                                Use Code
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Input Form */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!chatInput.trim() || sendingMsg) return;
                  setSendingMsg(true);
                  try {
                    await sendTournamentMessage(selectedTrn.id, {
                      senderUid: currentUid,
                      senderName: currentName,
                      senderAvatar: currentAvatar,
                      isOrganizer: selectedTrn.createdByUid === currentUid,
                      isAdmin,
                      text: chatInput.trim(),
                      roomCode: chatRoomCodeInput.trim() || undefined,
                    });
                    setChatInput('');
                    setChatRoomCodeInput('');
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Failed to send message.');
                  } finally {
                    setSendingMsg(false);
                  }
                }}
                className="space-y-2 pt-1"
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Type tournament message or coordination..."
                    maxLength={500}
                    className="flex-1 px-3 py-2 rounded-xl bg-[#070D1E] border border-[#1E3A5F] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                  />
                  <input
                    type="text"
                    value={chatRoomCodeInput}
                    onChange={(e) => setChatRoomCodeInput(e.target.value.toUpperCase().slice(0, 8))}
                    placeholder="Code (optional)"
                    className="w-28 px-2 py-2 rounded-xl bg-[#070D1E] border border-[#1E3A5F] text-xs text-white placeholder-slate-500 font-mono text-center uppercase focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || sendingMsg}
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" /> Send
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* SUB-PAGE 5: TEAM & GROUP DETAILS */}
          {detailsTab === 'groups' && (
            <div className="space-y-4">
              {selectedTrn.esportsRounds && selectedTrn.esportsRounds.length > 0 ? (
                <>
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {selectedTrn.esportsRounds.map((r) => (
                      <button
                        key={r.roundIndex}
                        type="button"
                        onClick={() => setSelectedRoundIdx(r.roundIndex)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 ${
                          selectedRoundIdx === r.roundIndex
                            ? 'bg-emerald-500 text-[#052E1E]'
                            : 'bg-[#182229] text-slate-300 border border-[#2A3942]'
                        }`}
                      >
                        {r.label} ({r.status})
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {(selectedTrn.esportsRounds[selectedRoundIdx]?.groups || []).map((grp) => {
                      const amInGroup = grp.participantIds.some((pid) => {
                        if (pid === currentUid) return true;
                        return selectedTrn.teams?.[pid]?.memberUids?.includes(currentUid);
                      });
                      return (
                        <div
                          key={grp.groupId}
                          className={`p-4 rounded-2xl bg-[#182229] border space-y-3 ${
                            amInGroup ? 'border-emerald-400/60' : 'border-[#2A3942]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <h4 className="text-sm font-black text-white">{grp.groupName}</h4>
                              <p className="text-[11px] text-slate-400">{grp.roundLabel}</p>
                            </div>
                            <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-bold uppercase">
                              {grp.status}
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            {grp.participantIds.map((pid, idx) => {
                              const team = selectedTrn.teams?.[pid];
                              const solo = selectedTrn.participants?.[pid];
                              const isQual = grp.qualifiedIds.includes(pid);
                              const isElim = grp.eliminatedIds.includes(pid);
                              return (
                                <div
                                  key={pid}
                                  className="px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="font-bold text-white truncate">
                                      #{idx + 1} {team ? `[${team.teamTag}] ${team.teamName}` : solo?.name || 'Player'}
                                    </p>
                                    {team && (
                                      <p className="text-[10px] text-slate-400 truncate">
                                        {team.members.map((m) => m.name).join(', ')}
                                      </p>
                                    )}
                                  </div>
                                  {isQual && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                      QUALIFIED
                                    </span>
                                  )}
                                  {isElim && (
                                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                                      ELIMINATED
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {amInGroup &&
                              selectedTrn.status === 'live' &&
                              selectedTrn.integrationInfo?.supportsOfficialResultApi &&
                              grp.participantIds.length >= 2 && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const res = await launchTournamentMatchRoom(
                                        selectedTrn.id,
                                        grp.groupId
                                      );
                                      onLaunchMatchRoom(res.room);
                                    } catch (err) {
                                      setErrorMsg(err instanceof Error ? err.message : 'Unable to launch match.');
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black inline-flex items-center gap-1"
                                >
                                  <Play className="w-3.5 h-3.5" /> Launch Match Room
                                </button>
                              )}

                            <button
                              type="button"
                              onClick={() => void handleSpectateGroup(selectedTrn, grp.groupId, grp.groupName)}
                              className="px-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs font-bold text-slate-200 inline-flex items-center gap-1"
                            >
                              {selectedTrn.integrationInfo?.supportsSpectatorRoom ? (
                                <>
                                  <Eye className="w-3.5 h-3.5 text-sky-400" /> Inspect Live Room
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3.5 h-3.5 text-slate-400" /> Spectator Info
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="p-6 rounded-2xl bg-[#182229] border border-[#2A3942] text-center space-y-2">
                  <Users className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-sm font-bold text-white">Groups Not Divided Yet</p>
                  <p className="text-xs text-slate-400">
                    When the Admin/Organizer clicks Start, all registered players and teams are automatically
                    balanced and divided into groups.
                  </p>
                </div>
              )}

              {/* Legacy 1v1 knockout bracket if present */}
              {selectedTrn.rounds && selectedTrn.rounds.length > 0 && (
                <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Direct Matchups Bracket
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {selectedTrn.rounds.map((rNodes, rIdx) => (
                      <div key={rIdx} className="space-y-2">
                        <p className="text-[11px] font-bold text-slate-300">
                          {rNodes[0]?.roundLabel || `Round ${rIdx + 1}`}
                        </p>
                        {rNodes.map((node) => {
                          const mine = node.player1Uid === currentUid || node.player2Uid === currentUid;
                          return (
                            <div
                              key={node.matchId}
                              className={`p-2.5 rounded-xl bg-[#0B141A] border text-xs space-y-1 ${
                                mine ? 'border-emerald-400/60' : 'border-[#2A3942]'
                              }`}
                            >
                              <div className="flex justify-between text-[10px] text-slate-400">
                                <span>#{node.slotIndex + 1}</span>
                                <span className="uppercase">{node.status}</span>
                              </div>
                              <p className={node.winnerUid === node.player1Uid ? 'text-emerald-300 font-bold' : 'text-white'}>
                                {node.player1Name || 'TBD'}
                              </p>
                              <p className={node.winnerUid === node.player2Uid ? 'text-emerald-300 font-bold' : 'text-slate-400'}>
                                {node.player2Name || (node.status === 'bye' ? '— BYE —' : 'TBD')}
                              </p>
                              {mine &&
                                (node.status === 'ready' || node.status === 'live') &&
                                node.player1Uid &&
                                node.player2Uid && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        const res = await launchTournamentMatchRoom(
                                          selectedTrn.id,
                                          node.matchId
                                        );
                                        onLaunchMatchRoom(res.room);
                                      } catch (err) {
                                        setErrorMsg(err instanceof Error ? err.message : 'Unable to launch room.');
                                      }
                                    }}
                                    className="mt-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-[#052E1E] text-[11px] font-bold inline-flex items-center gap-1"
                                  >
                                    <Play className="w-3 h-3" /> Play Match
                                  </button>
                                )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SUB-PAGE 6: LIVE LEADERBOARD */}
          {detailsTab === 'leaderboard' && (
            <div className="rounded-2xl bg-[#182229] border border-[#2A3942] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#2A3942] flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Verified Tournament Standings
                </h4>
                <span className="text-[11px] text-slate-400">Only verified match XP counted</span>
              </div>
              {!selectedTrn.standings || selectedTrn.standings.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">
                  Standings populate automatically as verified round results arrive.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0B141A] text-slate-400 text-[11px]">
                      <tr>
                        <th className="px-3 py-2.5">Rank</th>
                        <th className="px-3 py-2.5">Competitor</th>
                        <th className="px-3 py-2.5 text-right">Kills</th>
                        <th className="px-3 py-2.5 text-right">Best Place</th>
                        <th className="px-3 py-2.5 text-right">Verified XP</th>
                        <th className="px-3 py-2.5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#222E35]">
                      {selectedTrn.standings.map((row) => (
                        <tr key={row.participantId} className="hover:bg-[#202C33]/40">
                          <td className="px-3 py-2.5 font-black text-amber-300 tabular-nums">#{row.rank}</td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => onOpenPlayerProfile?.(row.memberUids[0] || row.participantId)}
                              className="font-bold text-white hover:text-emerald-300 text-left"
                            >
                              {row.name}
                            </button>
                            {row.groupName && (
                              <span className="block text-[10px] text-slate-400">{row.groupName}</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{row.kills}</td>
                          <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">
                            {row.bestPlacement < 999 ? `#${row.bestPlacement}` : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-black text-emerald-300 tabular-nums">
                            <RollingNumber value={row.totalXp} /> XP
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {row.eliminated ? (
                              <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                                Eliminated
                              </span>
                            ) : row.qualified ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                Qualified
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-bold">
                                Active
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* SUB-PAGE 7: ROUND RESULTS */}
          {detailsTab === 'results' && (
            <div className="space-y-3">
              {!selectedTrn.esportsRounds || selectedTrn.esportsRounds.length === 0 ? (
                <p className="p-6 rounded-2xl bg-[#182229] border border-[#2A3942] text-center text-xs text-slate-400">
                  No round results recorded yet.
                </p>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {selectedTrn.esportsRounds.map((r) => (
                      <button
                        key={r.roundIndex}
                        type="button"
                        onClick={() => setSelectedRoundIdx(r.roundIndex)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 ${
                          selectedRoundIdx === r.roundIndex
                            ? 'bg-emerald-500 text-[#052E1E]'
                            : 'bg-[#182229] text-slate-300 border border-[#2A3942]'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                  {(selectedTrn.esportsRounds[selectedRoundIdx]?.groups || []).map((grp) => {
                    const resList = Object.values(grp.results || {}).sort(
                      (a, b) => b.calculatedXp - a.calculatedXp
                    );
                    const amRegistered = Boolean(selectedTrn.participants?.[currentUid]);
                    return (
                      <div
                        key={grp.groupId}
                        className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                            {grp.groupName} Results
                          </h4>
                          {amRegistered && (
                            <button
                              type="button"
                              onClick={() => {
                                setDisputeTarget({
                                  roundIndex: selectedRoundIdx,
                                  groupId: grp.groupId,
                                });
                                setDisputeReason('');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 text-[11px] font-bold"
                            >
                              Report / Dispute
                            </button>
                          )}
                        </div>
                        {resList.length === 0 ? (
                          <p className="text-xs text-slate-400">
                            Awaiting verified scores for {grp.groupName}.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {resList.map((r) => (
                              <div
                                key={r.resultId}
                                className="px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div>
                                  <p className="font-bold text-white">{r.participantName}</p>
                                  <p className="text-[10px] text-slate-400">
                                    Place #{r.placement} · {r.kills} Kills · {r.survivalMinutes}m Surv · +
                                    {r.bonusPoints} Bonus
                                  </p>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      r.verificationStatus === 'verified' ||
                                      r.verificationStatus === 'corrected'
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : r.verificationStatus === 'disputed'
                                          ? 'bg-rose-500/20 text-rose-300'
                                          : 'bg-amber-500/20 text-amber-300'
                                    }`}
                                  >
                                    {r.verificationStatus.replace(/_/g, ' ')}
                                  </span>
                                  <span className="font-black text-emerald-300 tabular-nums">
                                    {r.calculatedXp} XP
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {/* SUB-PAGE 8: FINAL RESULTS */}
          {detailsTab === 'final' && (
            <div className="space-y-4">
              {selectedTrn.status !== 'completed' ? (
                <div className="p-6 rounded-2xl bg-[#182229] border border-[#2A3942] text-center text-xs text-slate-400">
                  Final verified results and payouts will appear here once the tournament completes.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {(selectedTrn.standings || []).slice(0, 3).map((row) => (
                      <div
                        key={row.participantId}
                        className={`p-4 rounded-2xl border text-center space-y-1 ${
                          row.rank === 1
                            ? 'bg-gradient-to-b from-amber-500/20 to-[#182229] border-amber-400/60'
                            : row.rank === 2
                              ? 'bg-[#182229] border-slate-400/50'
                              : 'bg-[#182229] border-amber-700/50'
                        }`}
                      >
                        <p className="text-xs font-black text-amber-300">#{row.rank} PLACE</p>
                        <p className="text-sm font-black text-white truncate">{row.name}</p>
                        <p className="text-xs text-emerald-300 font-bold tabular-nums">{row.totalXp} XP</p>
                      </div>
                    ))}
                  </div>

                  {selectedTrn.rewards && selectedTrn.rewards.length > 0 && (
                    <div className="p-4 rounded-2xl bg-[#182229] border border-emerald-500/35 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                        Verified Reward Payouts
                      </h4>
                      {selectedTrn.rewards.map((rw) => (
                        <div
                          key={rw.payoutId}
                          className="px-3 py-2 rounded-xl bg-[#0B141A] flex items-center justify-between text-xs"
                        >
                          <span className="text-white font-semibold">
                            #{rw.rank} {rw.recipientName} — {rw.rewardTitle}
                          </span>
                          <span className="text-emerald-300 font-black tabular-nums">
                            +{rw.pointsAwarded} pts ({rw.status})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* SUB-PAGE 9: WINNER PROFILE */}
          {detailsTab === 'winner' && (
            <div className="p-6 rounded-2xl bg-[#182229] border border-amber-500/40 text-center space-y-3">
              {selectedTrn.winnerName ? (
                <>
                  <div className="flex justify-center">
                    <DrawWinCheckmark size={48} color="#FBBF24" />
                  </div>
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Official Verified Champion
                  </p>
                  <h3 className="text-xl font-black text-white">{selectedTrn.winnerName}</h3>
                  <p className="text-xs text-slate-300">
                    Prize: {selectedTrn.prizeLabel} · Mode: {getModeBadge(selectedTrn.mode)}
                  </p>
                  {selectedTrn.winnerUid && onOpenPlayerProfile && (
                    <button
                      type="button"
                      onClick={() => onOpenPlayerProfile(selectedTrn.winnerUid!)}
                      className="px-4 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black"
                    >
                      Open Champion Gaming Profile
                    </button>
                  )}
                </>
              ) : (
                <>
                  <Crown className="w-10 h-10 text-slate-500 mx-auto" />
                  <p className="text-sm font-bold text-white">Champion Not Yet Crowned</p>
                  <p className="text-xs text-slate-400">
                    Follow the Live Leaderboard as verified rounds progress to the Grand Final.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* === PAGE 3: JOIN TOURNAMENT MODAL (SOLO / CREATE TEAM / JOIN TEAM / IMPORT TEAM) === */}
      {joinTargetTrn && (
        <div className="fixed inset-0 z-[1220] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-emerald-500/35 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#2A3942] pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-emerald-400" />
                <h3 className="font-bold text-white text-sm truncate">Join {joinTargetTrn.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setJoinTargetTrn(null)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {joinTargetTrn.visibility === 'private' && (
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Private Passcode
                </label>
                <input
                  type="text"
                  value={joinPasscode}
                  onChange={(e) => setJoinPasscode(e.target.value.toUpperCase())}
                  placeholder="Enter join code"
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white font-mono uppercase"
                />
              </div>
            )}

            {(joinTargetTrn.mode || 'solo') !== 'solo' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'create', label: 'Create Squad' },
                    { id: 'join', label: 'Open Squads' },
                    { id: 'linked', label: 'My Team' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setJoinTeamMode(opt.id as 'create' | 'join' | 'linked')}
                      className={`py-2 rounded-xl font-bold border ${
                        joinTeamMode === opt.id
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400'
                          : 'bg-[#182229] text-slate-300 border-[#2A3942]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {joinTeamMode === 'create' && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-300 mb-1">Squad Name</label>
                      <input
                        type="text"
                        value={joinTeamName}
                        onChange={(e) => setJoinTeamName(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">Tag</label>
                      <input
                        type="text"
                        value={joinTeamTag}
                        maxLength={5}
                        onChange={(e) => setJoinTeamTag(e.target.value.toUpperCase())}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white uppercase font-mono"
                      />
                    </div>
                  </div>
                )}

                {joinTeamMode === 'join' && (
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">
                      Select an Open Squad ({joinTargetTrn.teamSize || 2} players max)
                    </label>
                    {Object.values(joinTargetTrn.teams || {}).filter(
                      (t) => t.memberUids.length < (joinTargetTrn.teamSize || 2)
                    ).length === 0 ? (
                      <p className="text-[11px] text-amber-300 p-2 rounded-xl bg-[#0B141A]">
                        No open squads with free slots right now — switch to &ldquo;Create Squad&rdquo;!
                      </p>
                    ) : (
                      <select
                        value={joinExistingTeamId}
                        onChange={(e) => setJoinExistingTeamId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      >
                        {Object.values(joinTargetTrn.teams || {})
                          .filter((t) => t.memberUids.length < (joinTargetTrn.teamSize || 2))
                          .map((t) => (
                            <option key={t.teamId} value={t.teamId}>
                              [{t.teamTag}] {t.teamName} ({t.memberUids.length}/{joinTargetTrn.teamSize || 2})
                            </option>
                          ))}
                      </select>
                    )}
                  </div>
                )}

                {joinTeamMode === 'linked' && (
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">
                      Select Gaming Team
                    </label>
                    {gamingTeams.length === 0 ? (
                      <p className="text-[11px] text-slate-400 p-2 rounded-xl bg-[#0B141A]">
                        No Gaming Teams found yet. Create one in the Community &amp; Squads tab!
                      </p>
                    ) : (
                      <select
                        value={joinLinkedTeamId}
                        onChange={(e) => setJoinLinkedTeamId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      >
                        {gamingTeams.map((gt) => (
                          <option key={gt.id} value={gt.id}>
                            [{gt.tag}] {gt.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2A3942]">
              <button
                type="button"
                onClick={() => setJoinTargetTrn(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => void executeTeamJoinSubmit()}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black disabled:opacity-50"
              >
                {busyId ? 'Registering...' : 'Confirm Entry'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === HOST TOURNAMENT MODAL === */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[1220] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-[#111B21] border border-emerald-500/35 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#2A3942] pb-3">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-400" />
                <h3 className="font-bold text-white text-base">Host Esports Tournament</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Tournament Name *
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Nexus Friday Championship"
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Game</label>
                  <select
                    value={newGameId}
                    onChange={(e) => setNewGameId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                  >
                    {dynamicGames.length > 0 && (
                      <optgroup label="Dynamic Games">
                        {dynamicGames.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Built-in 22 Games">
                      {GAMES_CATALOG.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Game Mode</label>
                  <select
                    value={newMode}
                    onChange={(e) => setNewMode(e.target.value as EsportsGameMode)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                  >
                    <option value="solo">Solo (1 Player)</option>
                    <option value="duo">Duo (2 Players)</option>
                    <option value="trio">Trio (3 Players)</option>
                    <option value="squad">Squad (4 Players)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Max Players</label>
                  <input
                    type="number"
                    min={2}
                    max={128}
                    value={newMaxPlayers}
                    onChange={(e) => setNewMaxPlayers(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Rounds</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={newTotalRounds}
                    onChange={(e) => setNewTotalRounds(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Advance / Rd</label>
                  <input
                    type="number"
                    min={1}
                    max={32}
                    value={newQualifyPerRound}
                    onChange={(e) => setNewQualifyPerRound(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942]">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">XP / Kill</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={newKillPts}
                    onChange={(e) => setNewKillPts(Number(e.target.value))}
                    className="w-full px-2 py-1 rounded bg-[#182229] text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">1st Place XP</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newFirstPlacePts}
                    onChange={(e) => setNewFirstPlacePts(Number(e.target.value))}
                    className="w-full px-2 py-1 rounded bg-[#182229] text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">XP / Min</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={newSurvPtsPerMin}
                    onChange={(e) => setNewSurvPtsPerMin(Number(e.target.value))}
                    className="w-full px-2 py-1 rounded bg-[#182229] text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Visibility</label>
                  <select
                    value={newVisibility}
                    onChange={(e) => setNewVisibility(e.target.value as 'public' | 'private')}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                  >
                    <option value="public">Public</option>
                    <option value="private">Private Code</option>
                  </select>
                </div>

                {/* Reward Type Selection */}
                <div className="col-span-2">
                  <label className="block text-[11px] font-bold text-slate-300 mb-1.5 flex items-center justify-between">
                    <span>Reward Prize Structure</span>
                    <span className="text-[10px] text-emerald-400 font-semibold">Automatic NEXUS ID Credit</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewRewardType('xp')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                        newRewardType === 'xp'
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 shadow-sm shadow-emerald-500/20'
                          : 'bg-[#0B141A] border-[#2A3942] text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>🏆</span>
                      <span>XP Points</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewRewardType('money')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                        newRewardType === 'money'
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 shadow-sm shadow-emerald-500/20'
                          : 'bg-[#0B141A] border-[#2A3942] text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>💵</span>
                      <span>Money Prize</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewRewardType('both')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                        newRewardType === 'both'
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 shadow-sm shadow-emerald-500/20'
                          : 'bg-[#0B141A] border-[#2A3942] text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>🌟</span>
                      <span>Money + XP</span>
                    </button>
                  </div>
                </div>

                {/* XP Prize Pool */}
                {(newRewardType === 'xp' || newRewardType === 'both') && (
                  <div className={newRewardType === 'both' ? 'col-span-1' : 'col-span-2'}>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">XP Prize Pool (pts)</label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={newPrizePts}
                      onChange={(e) => setNewPrizePts(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                    />
                  </div>
                )}

                {/* Money Prize Pool */}
                {(newRewardType === 'money' || newRewardType === 'both') && (
                  <div className={newRewardType === 'both' ? 'col-span-1' : 'col-span-2'}>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">Money Prize Pool</label>
                    <div className="flex gap-2">
                      <select
                        value={newMoneyCurrency}
                        onChange={(e) => setNewMoneyCurrency(e.target.value)}
                        className="w-24 px-2 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white text-xs font-bold"
                      >
                        <option value="USD">USD ($)</option>
                        <option value="EUR">EUR (€)</option>
                        <option value="GBP">GBP (£)</option>
                        <option value="BDT">BDT (৳)</option>
                        <option value="INR">INR (₹)</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={newMoneyAmount}
                        onChange={(e) => setNewMoneyAmount(Number(e.target.value))}
                        className="flex-1 px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Admin Official Tournament Option */}
              {isAdmin && (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xl">👑</span>
                    <div>
                      <div className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                        <span>Official Admin Tournament</span>
                        <span className="px-1.5 py-0.5 rounded text-[9px] bg-amber-400 text-black font-black uppercase tracking-wider">
                          CREATED BY ADMIN
                        </span>
                      </div>
                      <p className="text-[10px] text-amber-200/80">
                        Display distinctive Gold styling, crown watermark, and official badge.
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={newIsOfficialAdmin}
                    onChange={(e) => setNewIsOfficialAdmin(e.target.checked)}
                    className="w-5 h-5 rounded border-amber-500 text-amber-500 focus:ring-amber-400 cursor-pointer"
                  />
                </div>
              )}

              {newVisibility === 'private' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Custom Join Code (optional)
                  </label>
                  <input
                    type="text"
                    value={newJoinCode}
                    maxLength={8}
                    onChange={(e) => setNewJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white font-mono uppercase"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Rules Summary</label>
                <textarea
                  rows={2}
                  value={newRulesText}
                  onChange={(e) => setNewRulesText(e.target.value)}
                  placeholder="Fair play rules, verification guidelines..."
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#2A3942]">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!newTitle.trim() || Boolean(busyId)}
                onClick={async () => {
                  setBusyId('create');
                  setErrorMsg('');
                  try {
                    const rules: EsportsScoringRules = {
                      killPoints: newKillPts,
                      placementPoints: {
                        '1': newFirstPlacePts,
                        '2': Math.round(newFirstPlacePts * 0.65),
                        '3': Math.round(newFirstPlacePts * 0.45),
                        '4': Math.round(newFirstPlacePts * 0.3),
                      },
                      survivalPointsPerMin: newSurvPtsPerMin,
                      bonusPoints: 0,
                    };
                    const prizeText =
                      newRewardType === 'money'
                        ? `${newMoneyCurrency} ${newMoneyAmount} Cash Prize`
                        : newRewardType === 'both'
                        ? `${newMoneyCurrency} ${newMoneyAmount} + ${newPrizePts} XP`
                        : `${newPrizePts} XP Points Pool`;

                    const created = await createTournament({
                      title: newTitle.trim(),
                      gameId: newGameId,
                      mode: newMode,
                      maxPlayers: newMaxPlayers,
                      totalRounds: newTotalRounds,
                      qualifyPerRound: newQualifyPerRound,
                      scoringRules: rules,
                      rulesText: newRulesText,
                      visibility: newVisibility,
                      joinCode: newJoinCode || undefined,
                      prizePoolPts: (newRewardType === 'xp' || newRewardType === 'both') ? newPrizePts : 0,
                      prizeLabel: prizeText,
                      rewardType: newRewardType,
                      moneyPrizeAmount: (newRewardType === 'money' || newRewardType === 'both') ? Number(newMoneyAmount) : 0,
                      moneyCurrency: newMoneyCurrency,
                      isOfficialAdmin: Boolean(isAdmin && newIsOfficialAdmin),
                      tournamentChatEnabled: true,
                      createdByName: currentName,
                      creatorAvatar: currentAvatar,
                    });
                    triggerDrawWinToast(`Tournament "${created.title}" hosted!`);
                    setShowCreateModal(false);
                    setNewTitle('');
                    openDetails(created, 'overview');
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Unable to host tournament.');
                  } finally {
                    setBusyId('');
                  }
                }}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-black disabled:opacity-50"
              >
                {busyId === 'create' ? 'Creating...' : 'Launch Tournament'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === DISPUTE MODAL === */}
      {disputeTarget && selectedTrn && (
        <div className="fixed inset-0 z-[1230] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-rose-500/40 p-5 space-y-4">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400" /> Submit Score Dispute
            </h3>
            <textarea
              rows={3}
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              placeholder="Explain score discrepancy or screenshot details..."
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisputeTarget(null)}
                className="px-3 py-2 rounded-xl text-xs font-bold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!disputeReason.trim()}
                onClick={async () => {
                  try {
                    await submitEsportsDispute(selectedTrn.id, {
                      roundIndex: disputeTarget.roundIndex,
                      groupId: disputeTarget.groupId,
                      reason: disputeReason.trim(),
                    });
                    triggerDrawWinToast('Dispute logged for Admin review.');
                    setDisputeTarget(null);
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Failed to submit dispute.');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold disabled:opacity-45"
              >
                Submit Dispute
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === REAL SPECTATOR VIEW MODAL (NO FAKE GAMEPLAY) === */}
      {spectateState?.open && (
        <div className="fixed inset-0 z-[1230] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-sky-500/40 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#2A3942] pb-2">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Radio className="w-4 h-4 text-sky-400" /> {spectateState.groupName} — Room Feed
              </h3>
              <button
                type="button"
                onClick={() => setSpectateState(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {spectateState.loading ? (
              <p className="text-xs text-slate-400 py-4 text-center">Connecting to room API...</p>
            ) : !spectateState.supported || !spectateState.roomActive || !spectateState.room ? (
              <div className="p-3.5 rounded-2xl bg-[#0B141A] border border-[#2A3942] text-xs text-slate-300 space-y-1.5">
                <p className="font-bold text-amber-300">
                  {spectateState.supported ? 'Room Not Active Yet' : 'Live Spectating Unavailable'}
                </p>
                <p>{spectateState.reason}</p>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <div className="p-3 rounded-xl bg-[#0B141A] border border-emerald-500/30 flex justify-between">
                  <span className="text-slate-400">Room Code: {spectateState.room.code}</span>
                  <span className="text-emerald-300 font-bold uppercase">{spectateState.room.status}</span>
                </div>
                <div className="space-y-1.5">
                  {Object.values(spectateState.room.players || {}).map((pl) => (
                    <div
                      key={pl.uid}
                      className="px-3 py-2 rounded-xl bg-[#182229] flex items-center justify-between"
                    >
                      <span className="font-bold text-white">{pl.name}</span>
                      <span className="text-emerald-300 font-black tabular-nums">{pl.score} pts</span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400">
                  Moves Recorded: {spectateState.room.moveSeq || 0}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
