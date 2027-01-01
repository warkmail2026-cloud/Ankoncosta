import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  Crown,
  Edit2,
  Eye,
  Monitor,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  StopCircle,
  Swords,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { GAMES_CATALOG, getGameCatalogMeta } from '../data/gamesCatalog';
import {
  adminSuspendTournamentPlayer,
  advanceEsportsRound,
  cancelEsportsTournament,
  closeTournamentRegistration,
  createTournament,
  deleteEsportsTournament,
  editEsportsTournament,
  endEsportsTournament,
  fetchEsportsRewardHistory,
  issueEsportsRewards,
  pauseEsportsTournament,
  publishEsportsTournament,
  resolveEsportsDispute,
  resumeEsportsTournament,
  spectateEsportsGroup,
  startEsportsTournament,
  submitEsportsRoundResult,
  uploadTournamentBanner,
  verifyEsportsRoundResult,
} from '../services/gamesMultiplayerService';
import {
  DynamicGameDefinition,
  EsportsGameMode,
  EsportsRewardPayout,
  EsportsScoringRules,
  EsportsTeamSize,
  GameRoomState,
  GameTournamentRecord,
  TournamentEntryRequirement,
} from '../types';

interface EsportsAdminStudioProps {
  adminUid: string;
  tournaments: GameTournamentRecord[];
  dynamicGames: DynamicGameDefinition[];
  onNotify: (msg: string, isErr?: boolean) => void;
}

type StudioSubView = 'list' | 'editor' | 'monitor' | 'rewards';
type MonitorSubTab = 'groups' | 'scoring' | 'standings' | 'disputes';

const DEFAULT_SCORING: EsportsScoringRules = {
  killPoints: 10,
  placementPoints: { '1': 50, '2': 35, '3': 25, '4': 15, '5': 10 },
  survivalPointsPerMin: 2,
  bonusPoints: 10,
};

function modeToTeamSize(mode: EsportsGameMode): EsportsTeamSize {
  if (mode === 'duo') return 2;
  if (mode === 'trio') return 3;
  if (mode === 'squad') return 4;
  return 1;
}

function formatCountdown(targetMs?: number): string {
  if (!targetMs) return 'Manual start';
  const diff = targetMs - Date.now();
  if (diff <= 0) return 'Ready / Live';
  const mins = Math.floor(diff / 60000);
  const hrs = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  if (days > 0) return `${days}d ${hrs % 24}h`;
  if (hrs > 0) return `${hrs}h ${mins % 60}m`;
  return `${mins}m`;
}

export const EsportsAdminStudio: React.FC<EsportsAdminStudioProps> = ({
  adminUid,
  tournaments,
  dynamicGames,
  onNotify,
}) => {
  const [subView, setSubView] = useState<StudioSubView>('list');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyKey, setBusyKey] = useState('');

  // Editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('Nexus Pro Championship');
  const [description, setDescription] = useState(
    'Multi-round esports championship with balanced groups and automated XP rankings.'
  );
  const [rulesText, setRulesText] = useState(
    'Play fairly. No disconnects or cheating. Top performers advance automatically each round.'
  );
  const [gameId, setGameId] = useState<string>('chess');
  const [bannerUrl, setBannerUrl] = useState('');
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [mode, setMode] = useState<EsportsGameMode>('solo');
  const [teamSize, setTeamSize] = useState<EsportsTeamSize>(1);
  const [maxPlayers, setMaxPlayers] = useState(32);
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [joinCode, setJoinCode] = useState('');
  const [entryRequirement, setEntryRequirement] = useState<TournamentEntryRequirement>('none');
  const [minPoints, setMinPoints] = useState(50);
  const [entryFeePts, setEntryFeePts] = useState(0);
  const [totalRounds, setTotalRounds] = useState(3);
  const [qualifyPerRound, setQualifyPerRound] = useState(8);
  const [scoringRules, setScoringRules] = useState<EsportsScoringRules>(DEFAULT_SCORING);
  const [prizeLabel, setPrizeLabel] = useState('Champion Crown + 500 pts');
  const [prizePoolPts, setPrizePoolPts] = useState(500);
  const [scheduledDate, setScheduledDate] = useState('');

  // Preview Modal for Editor
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'mobile' | 'desktop'>('mobile');

  // Monitor state
  const [selectedTrnId, setSelectedTrnId] = useState<string>('');
  const [monitorTab, setMonitorTab] = useState<MonitorSubTab>('groups');
  const [selectedRoundIdx, setSelectedRoundIdx] = useState(0);
  const [startGroupsCount, setStartGroupsCount] = useState(2);

  // Scoring entry state
  const [scoreGroupId, setScoreGroupId] = useState('');
  const [scoreParticipantId, setScoreParticipantId] = useState('');
  const [scoreKills, setScoreKills] = useState(0);
  const [scorePlacement, setScorePlacement] = useState(1);
  const [scoreSurvivalMin, setScoreSurvivalMin] = useState(5);
  const [scoreBonusPts, setScoreBonusPts] = useState(0);

  // Spectator state
  const [spectatorData, setSpectatorData] = useState<{
    groupName: string;
    supported: boolean;
    roomActive?: boolean;
    room?: GameRoomState;
    reason?: string;
  } | null>(null);

  // Dispute resolution notes
  const [disputeNotes, setDisputeNotes] = useState<Record<string, string>>({});

  // Rewards history
  const [rewardHistory, setRewardHistory] = useState<EsportsRewardPayout[]>([]);
  const [loadingRewards, setLoadingRewards] = useState(false);

  const selectedTrn = useMemo(
    () => tournaments.find((t) => t.id === selectedTrnId) || null,
    [tournaments, selectedTrnId]
  );

  const filteredTournaments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tournaments.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        String(t.gameId || '').toLowerCase().includes(q) ||
        (t.mode || 'solo').toLowerCase().includes(q)
      );
    });
  }, [tournaments, statusFilter, searchQuery]);

  const loadRewardsHistory = async () => {
    setLoadingRewards(true);
    try {
      const list = await fetchEsportsRewardHistory();
      setRewardHistory(list);
    } finally {
      setLoadingRewards(false);
    }
  };

  useEffect(() => {
    if (subView === 'rewards') {
      void loadRewardsHistory();
    }
  }, [subView]);

  const runAction = async (key: string, fn: () => Promise<unknown>, successMsg: string) => {
    setBusyKey(key);
    try {
      await fn();
      onNotify(successMsg);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Esports operation failed.', true);
    } finally {
      setBusyKey('');
    }
  };

  const resetEditorForCreate = () => {
    setEditingId(null);
    setTitle('Nexus Pro Championship');
    setDescription('Multi-round esports championship with balanced groups and automated XP rankings.');
    setRulesText('Play fairly. No disconnects or cheating. Top performers advance automatically.');
    setGameId('chess');
    setBannerUrl('');
    setMode('solo');
    setTeamSize(1);
    setMaxPlayers(32);
    setVisibility('public');
    setJoinCode('');
    setEntryRequirement('none');
    setMinPoints(50);
    setEntryFeePts(0);
    setTotalRounds(3);
    setQualifyPerRound(8);
    setScoringRules(DEFAULT_SCORING);
    setPrizeLabel('Champion Crown + 500 pts');
    setPrizePoolPts(500);
    setScheduledDate('');
    setSubView('editor');
  };

  const openEditorForEdit = (trn: GameTournamentRecord) => {
    setEditingId(trn.id);
    setTitle(trn.title || '');
    setDescription(trn.description || '');
    setRulesText(trn.rulesText || '');
    setGameId(String(trn.gameId || 'chess'));
    setBannerUrl(trn.bannerUrl || '');
    const m = trn.mode || 'solo';
    setMode(m);
    setTeamSize(trn.teamSize || modeToTeamSize(m));
    setMaxPlayers(trn.maxPlayers || 32);
    setVisibility(trn.visibility || 'public');
    setJoinCode(trn.joinCode || '');
    setEntryRequirement(trn.entryRequirement || 'none');
    setMinPoints(trn.minPoints || 0);
    setEntryFeePts(trn.entryFeePts || 0);
    setTotalRounds(trn.totalRounds || 3);
    setQualifyPerRound(trn.qualifyPerRound || 8);
    setScoringRules(trn.scoringRules || DEFAULT_SCORING);
    setPrizeLabel(trn.prizeLabel || 'Champion Crown + 500 pts');
    setPrizePoolPts(trn.prizePoolPts ?? 500);
    if (trn.scheduledStartAtMs) {
      const d = new Date(trn.scheduledStartAtMs);
      setScheduledDate(
        new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
      );
    } else {
      setScheduledDate('');
    }
    setSubView('editor');
  };

  const handleSaveTournament = async (saveAs: 'draft' | 'open') => {
    if (!title.trim()) {
      onNotify('Tournament title is required.', true);
      return;
    }
    const payload = {
      title: title.trim(),
      description: description.trim(),
      rulesText: rulesText.trim(),
      gameId,
      bannerUrl: bannerUrl.trim(),
      mode,
      teamSize,
      maxPlayers,
      visibility,
      joinCode: visibility === 'private' ? joinCode.trim() || undefined : undefined,
      entryRequirement,
      minPoints: entryRequirement === 'min_points' ? minPoints : 0,
      entryFeePts,
      totalRounds,
      qualifyPerRound,
      scoringRules,
      prizeLabel: prizeLabel.trim() || 'Champion Crown',
      prizePoolPts,
      scheduledStartAtMs: scheduledDate ? new Date(scheduledDate).getTime() : undefined,
      status: saveAs,
      createdByUid: adminUid,
    };

    if (editingId) {
      await runAction(
        'save_edit',
        async () => {
          await editEsportsTournament(editingId, payload);
          if (saveAs === 'open') {
            await publishEsportsTournament(editingId);
          }
          setSubView('list');
        },
        saveAs === 'draft' ? 'Tournament draft updated.' : 'Tournament updated & published live!'
      );
    } else {
      await runAction(
        'save_create',
        async () => {
          const created = await createTournament(payload);
          setSelectedTrnId(created.id);
          setSubView('list');
        },
        saveAs === 'draft' ? 'Tournament saved as draft.' : 'Tournament created & published live!'
      );
    }
  };

  const handleUploadBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBanner(true);
    try {
      const url = await uploadTournamentBanner(editingId || 'new_tournament', file);
      setBannerUrl(url);
      onNotify('Tournament banner uploaded.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Banner upload failed.', true);
    } finally {
      setUploadingBanner(false);
      e.target.value = '';
    }
  };

  const activeRounds = selectedTrn?.esportsRounds || [];
  const currentMonitorRound =
    activeRounds[selectedRoundIdx] || activeRounds[selectedTrn?.currentRoundIndex || 0] || null;

  const estimatedPreviewXp = useMemo(() => {
    const r = selectedTrn?.scoringRules || DEFAULT_SCORING;
    const placementPts = r.placementPoints?.[String(scorePlacement)] ?? (scorePlacement <= 5 ? 10 : 5);
    return Math.round(
      scoreKills * (r.killPoints || 0) +
        placementPts +
        scoreSurvivalMin * (r.survivalPointsPerMin || 0) +
        scoreBonusPts
    );
  }, [selectedTrn?.scoringRules, scoreKills, scorePlacement, scoreSurvivalMin, scoreBonusPts]);

  return (
    <div className="space-y-5 text-slate-100">
      {/* Studio Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-[#182229] border border-[#2A3942]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubView('list')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
              subView === 'list'
                ? 'bg-emerald-500 text-[#052E1E]'
                : 'bg-[#0B141A] text-slate-300 hover:text-white border border-[#2A3942]'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            All Tournaments ({tournaments.length})
          </button>
          <button
            type="button"
            onClick={resetEditorForCreate}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
              subView === 'editor'
                ? 'bg-emerald-500 text-[#052E1E]'
                : 'bg-[#0B141A] text-slate-300 hover:text-white border border-[#2A3942]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Create Tournament
          </button>
          {selectedTrn && (
            <button
              type="button"
              onClick={() => setSubView('monitor')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                subView === 'monitor'
                  ? 'bg-emerald-500 text-[#052E1E]'
                  : 'bg-[#0B141A] text-slate-300 hover:text-white border border-[#2A3942]'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Live Monitor: {selectedTrn.title.slice(0, 18)}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubView('rewards')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
              subView === 'rewards'
                ? 'bg-emerald-500 text-[#052E1E]'
                : 'bg-[#0B141A] text-slate-300 hover:text-white border border-[#2A3942]'
            }`}
          >
            <Coins className="w-3.5 h-3.5" />
            Rewards Ledger
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 font-semibold">
            {tournaments.filter((t) => t.status === 'live').length} Live
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-300 font-semibold">
            {tournaments.filter((t) => t.status === 'open').length} Open
          </span>
        </div>
      </div>

      {/* VIEW 1: ALL TOURNAMENTS */}
      {subView === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tournament title, game, or mode..."
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-white placeholder-slate-400"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-white"
            >
              <option value="all">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="open">Open Registration</option>
              <option value="live">Live Match</option>
              <option value="paused">Paused</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {filteredTournaments.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#182229] border border-[#2A3942] text-center space-y-2">
              <Trophy className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-xs text-slate-400">No tournaments match your filter.</p>
              <button
                type="button"
                onClick={resetEditorForCreate}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-bold"
              >
                Create First Tournament
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredTournaments.map((trn) => {
                const partCount = Object.keys(trn.participants || {}).length;
                const teamsCount = Object.keys(trn.teams || {}).length;
                const openDisputes = (trn.disputes || []).filter((d) => d.status === 'open').length;
                const gm = getGameCatalogMeta(trn.gameId);

                return (
                  <div
                    key={trn.id}
                    className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] hover:border-emerald-500/40 transition space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-white">{trn.title}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              trn.status === 'live'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : trn.status === 'open'
                                  ? 'bg-sky-500/20 text-sky-300'
                                  : trn.status === 'draft'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : trn.status === 'completed'
                                      ? 'bg-purple-500/20 text-purple-300'
                                      : 'bg-slate-600/30 text-slate-300'
                            }`}
                          >
                            {trn.status}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#0B141A] border border-[#2A3942] text-slate-300">
                            {trn.mode || 'solo'} ({trn.teamSize || 1}v{trn.teamSize || 1})
                          </span>
                          {trn.visibility === 'private' && trn.joinCode && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-purple-500/20 text-purple-300">
                              CODE: {trn.joinCode}
                            </span>
                          )}
                          {openDisputes > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300">
                              {openDisputes} Open Dispute{openDisputes > 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">
                          {gm.emoji} <strong className="text-slate-200">{gm.name}</strong> ·{' '}
                          {partCount}/{trn.maxPlayers} Players
                          {teamsCount > 0 ? ` (${teamsCount} Teams)` : ''} · Round{' '}
                          {(trn.currentRoundIndex || 0) + 1}/{trn.totalRounds || 3} · Prize:{' '}
                          <strong className="text-amber-300">{trn.prizeLabel}</strong> ·{' '}
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {formatCountdown(trn.scheduledStartAtMs)}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTrnId(trn.id);
                            setSelectedRoundIdx(trn.currentRoundIndex || 0);
                            setSubView('monitor');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Activity className="w-3.5 h-3.5" /> Monitor
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditorForEdit(trn)}
                          className="px-2.5 py-1.5 rounded-xl bg-[#0B141A] hover:bg-[#202C33] border border-[#2A3942] text-slate-200 text-xs inline-flex items-center gap-1"
                        >
                          <Edit2 className="w-3.5 h-3.5" /> Edit
                        </button>
                        {trn.status === 'draft' && (
                          <button
                            type="button"
                            disabled={busyKey === `pub_${trn.id}`}
                            onClick={() =>
                              void runAction(
                                `pub_${trn.id}`,
                                () => publishEsportsTournament(trn.id),
                                'Tournament published live!'
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold"
                          >
                            Publish
                          </button>
                        )}
                        {(trn.status === 'open' || trn.status === 'registration_closed') && (
                          <button
                            type="button"
                            disabled={busyKey === `start_${trn.id}`}
                            onClick={() =>
                              void runAction(
                                `start_${trn.id}`,
                                () => startEsportsTournament(trn.id, startGroupsCount),
                                'Groups generated & Tournament STARTED!'
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" /> START
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey === `del_${trn.id}`}
                          onClick={() =>
                            void runAction(
                              `del_${trn.id}`,
                              () => deleteEsportsTournament(trn.id),
                              'Tournament removed.'
                            )
                          }
                          className="p-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30"
                          aria-label="Delete tournament"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: CREATE / EDIT TOURNAMENT */}
      {subView === 'editor' && (
        <div className="p-5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2A3942]">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-emerald-400" />
                {editingId ? 'Edit Esports Tournament' : 'Create Esports Tournament'}
              </h4>
              <p className="text-[11px] text-slate-400">
                Configure team mode, balanced round advancement, scoring points, and live preview before publishing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-[#0B141A] border border-emerald-500/40 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#202C33]"
            >
              <Eye className="w-3.5 h-3.5" /> Live Preview
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Tournament Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Game</label>
              <select
                value={gameId}
                onChange={(e) => setGameId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              >
                {dynamicGames.length > 0 && (
                  <optgroup label="Dynamic Games">
                    {dynamicGames.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.category})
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
              <label className="block text-[11px] text-slate-400 mb-1">Game Mode &amp; Squad Size</label>
              <select
                value={mode}
                onChange={(e) => {
                  const m = e.target.value as EsportsGameMode;
                  setMode(m);
                  setTeamSize(modeToTeamSize(m));
                }}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              >
                <option value="solo">Solo (1 Player per entry)</option>
                <option value="duo">Duo (2 Players per team)</option>
                <option value="trio">Trio (3 Players per team)</option>
                <option value="squad">Squad (4 Players per team)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Max Players (2 - 256)</label>
              <input
                type="number"
                min={2}
                max={256}
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Math.max(2, Math.min(256, Number(e.target.value) || 2)))}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Total Rounds (1 - 8)</label>
              <input
                type="number"
                min={1}
                max={8}
                value={totalRounds}
                onChange={(e) => setTotalRounds(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Advance Top N / Round</label>
              <input
                type="number"
                min={1}
                max={64}
                value={qualifyPerRound}
                onChange={(e) => setQualifyPerRound(Math.max(1, Math.min(64, Number(e.target.value) || 1)))}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Visibility</label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              >
                <option value="public">Public (Open in Hub)</option>
                <option value="private">Private (Join Code Required)</option>
              </select>
            </div>

            {visibility === 'private' && (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Join Code</label>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Auto-generated if blank"
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white uppercase font-mono"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Entry Rule</label>
              <select
                value={entryRequirement}
                onChange={(e) => setEntryRequirement(e.target.value as TournamentEntryRequirement)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              >
                <option value="none">Open to All Users</option>
                <option value="min_points">Minimum Career Points</option>
                <option value="paid_or_vip">Paid or VIP Subscription</option>
                <option value="vip_only">VIP Members Only</option>
              </select>
            </div>

            {entryRequirement === 'min_points' && (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Minimum Career Points</label>
                <input
                  type="number"
                  min={0}
                  value={minPoints}
                  onChange={(e) => setMinPoints(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Prize Label</label>
              <input
                type="text"
                value={prizeLabel}
                onChange={(e) => setPrizeLabel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Prize Pool XP Points</label>
              <input
                type="number"
                min={0}
                value={prizePoolPts}
                onChange={(e) => setPrizePoolPts(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Scheduled Start (Countdown)</label>
              <input
                type="datetime-local"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Tournament Banner</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={bannerUrl}
                  onChange={(e) => setBannerUrl(e.target.value)}
                  placeholder="https://... or upload image"
                  className="flex-1 px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                />
                <label className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-slate-200 cursor-pointer shrink-0 inline-flex items-center gap-1">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingBanner ? '...' : 'Upload'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={handleUploadBanner} />
                </label>
              </div>
            </div>

            <div className="md:col-span-2 lg:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Official Rules</label>
                <textarea
                  rows={2}
                  value={rulesText}
                  onChange={(e) => setRulesText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                />
              </div>
            </div>

            {/* Scoring Matrix */}
            <div className="md:col-span-2 lg:col-span-3 p-4 rounded-xl bg-[#0B141A] border border-[#2A3942] space-y-3">
              <p className="text-xs font-bold text-emerald-300">Automatic XP &amp; Scoring Rules</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Points per Kill</label>
                  <input
                    type="number"
                    value={scoringRules.killPoints}
                    onChange={(e) =>
                      setScoringRules((prev) => ({ ...prev, killPoints: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">1st Place Bonus</label>
                  <input
                    type="number"
                    value={scoringRules.placementPoints?.['1'] ?? 50}
                    onChange={(e) =>
                      setScoringRules((prev) => ({
                        ...prev,
                        placementPoints: { ...prev.placementPoints, '1': Number(e.target.value) || 0 },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Survival pts / min</label>
                  <input
                    type="number"
                    value={scoringRules.survivalPointsPerMin}
                    onChange={(e) =>
                      setScoringRules((prev) => ({
                        ...prev,
                        survivalPointsPerMin: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Default Bonus pts</label>
                  <input
                    type="number"
                    value={scoringRules.bonusPoints}
                    onChange={(e) =>
                      setScoringRules((prev) => ({ ...prev, bonusPoints: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#2A3942]">
            <button
              type="button"
              onClick={() => setSubView('list')}
              className="px-4 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busyKey === 'save_draft' || busyKey === 'save_create' || busyKey === 'save_edit'}
              onClick={() => void handleSaveTournament('draft')}
              className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-bold text-slate-200"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={busyKey === 'save_create' || busyKey === 'save_edit'}
              onClick={() => void handleSaveTournament('open')}
              className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              {editingId ? 'Save & Publish' : 'Create & Publish Live'}
            </button>
          </div>
        </div>
      )}

      {/* VIEW 3: LIVE TOURNAMENT MONITOR */}
      {subView === 'monitor' && selectedTrn && (
        <div className="space-y-4">
          {/* Header & Lifecycle Bar */}
          <div className="p-4 rounded-2xl bg-[#182229] border border-emerald-500/30 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Crown className="w-5 h-5 text-amber-400" />
                  <h3 className="text-base font-bold text-white">{selectedTrn.title}</h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/20 text-emerald-300">
                    {selectedTrn.status}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {getGameCatalogMeta(selectedTrn.gameId).name} · Mode: {selectedTrn.mode || 'solo'} ·{' '}
                  {Object.keys(selectedTrn.participants || {}).length}/{selectedTrn.maxPlayers} Players · Round{' '}
                  {(selectedTrn.currentRoundIndex || 0) + 1}/{selectedTrn.totalRounds || 3}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedTrn.status === 'open' && (
                  <>
                    <select
                      value={startGroupsCount}
                      onChange={(e) => setStartGroupsCount(Number(e.target.value))}
                      className="px-2.5 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
                      aria-label="Number of balanced groups"
                    >
                      <option value={1}>1 Group</option>
                      <option value={2}>2 Balanced Groups</option>
                      <option value={4}>4 Balanced Groups</option>
                      <option value={8}>8 Balanced Groups</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          'close_reg',
                          () => closeTournamentRegistration(selectedTrn.id),
                          'Registration closed.'
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-[#202C33] text-xs font-bold text-slate-200"
                    >
                      Close Reg
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          'start_trn',
                          () => startEsportsTournament(selectedTrn.id, startGroupsCount),
                          'Groups generated & tournament is now LIVE!'
                        )
                      }
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> START &amp; Divide Groups
                    </button>
                  </>
                )}

                {selectedTrn.status === 'live' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          'pause_trn',
                          () => pauseEsportsTournament(selectedTrn.id),
                          'Tournament paused.'
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Pause className="w-3.5 h-3.5" /> Pause
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          'adv_rnd',
                          () =>
                            advanceEsportsRound(selectedTrn.id, {
                              advanceCount: selectedTrn.qualifyPerRound || 4,
                            }),
                          'Qualified top performers & generated next round!'
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <ChevronRight className="w-3.5 h-3.5" /> Advance Next Round
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          'end_trn',
                          () => endEsportsTournament(selectedTrn.id),
                          'Tournament completed!'
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-purple-500/20 text-purple-300 border border-purple-500/40 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <StopCircle className="w-3.5 h-3.5" /> End
                    </button>
                  </>
                )}

                {selectedTrn.status === 'paused' && (
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(
                        'resume_trn',
                        () => resumeEsportsTournament(selectedTrn.id),
                        'Tournament resumed live!'
                      )
                    }
                    className="px-3 py-1.5 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" /> Resume Live
                  </button>
                )}

                {(selectedTrn.status === 'completed' || selectedTrn.status === 'live') && (
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(
                        'issue_rew',
                        () => issueEsportsRewards(selectedTrn.id),
                        'Championship rewards credited to winners!'
                      )
                    }
                    className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Award className="w-3.5 h-3.5" /> Issue Rewards
                  </button>
                )}

                {selectedTrn.status !== 'completed' && selectedTrn.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(
                        'cancel_trn',
                        () => cancelEsportsTournament(selectedTrn.id),
                        'Tournament cancelled.'
                      )
                    }
                    className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            {/* Monitor inner tabs */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#2A3942]">
              {[
                { id: 'groups', label: 'Groups & Spectator' },
                { id: 'scoring', label: 'Enter & Verify Scores' },
                { id: 'standings', label: 'Standings & Players' },
                {
                  id: 'disputes',
                  label: `Disputes (${(selectedTrn.disputes || []).filter((d) => d.status === 'open').length})`,
                },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMonitorTab(t.id as MonitorSubTab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    monitorTab === t.id
                      ? 'bg-emerald-500 text-[#052E1E]'
                      : 'bg-[#0B141A] text-slate-300 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* MONITOR TAB: GROUPS */}
          {monitorTab === 'groups' && (
            <div className="space-y-4">
              {activeRounds.length === 0 ? (
                <div className="p-6 rounded-2xl bg-[#182229] border border-[#2A3942] text-center text-xs text-slate-400">
                  No rounds generated yet. Click <strong>START &amp; Divide Groups</strong> once players have registered.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {activeRounds.map((rnd, idx) => (
                      <button
                        key={rnd.roundIndex}
                        type="button"
                        onClick={() => setSelectedRoundIdx(idx)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                          selectedRoundIdx === idx
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400'
                            : 'bg-[#182229] text-slate-300 border-[#2A3942]'
                        }`}
                      >
                        {rnd.label} ({rnd.status})
                      </button>
                    ))}
                  </div>

                  {currentMonitorRound && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {currentMonitorRound.groups.map((grp) => (
                        <div
                          key={grp.groupId}
                          className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <h5 className="text-sm font-bold text-white">{grp.groupName}</h5>
                              <p className="text-[11px] text-slate-400">
                                {grp.participantIds.length} Competitors · Status:{' '}
                                <span className="text-emerald-300 uppercase font-bold">{grp.status}</span>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await spectateEsportsGroup(selectedTrn.id, grp.groupId);
                                  setSpectatorData({ groupName: grp.groupName, ...res });
                                } catch (err) {
                                  setSpectatorData({
                                    groupName: grp.groupName,
                                    supported: false,
                                    reason:
                                      err instanceof Error
                                        ? err.message
                                        : 'Live spectator telemetry unavailable.',
                                  });
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs font-bold text-sky-300 inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" /> Spectate
                            </button>
                          </div>

                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {grp.participantIds.map((pid) => {
                              const res = grp.results?.[pid];
                              const team = selectedTrn.teams?.[pid];
                              const p = selectedTrn.participants?.[pid];
                              const label = team?.teamName || p?.name || pid;
                              return (
                                <div
                                  key={pid}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#0B141A] flex items-center justify-between text-xs"
                                >
                                  <span className="text-slate-200 truncate">{label}</span>
                                  {res ? (
                                    <span className="text-emerald-300 font-bold tabular-nums">
                                      {res.calculatedXp} XP ({res.verificationStatus})
                                    </span>
                                  ) : (
                                    <span className="text-slate-500 text-[11px]">No score yet</span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {spectatorData && (
                    <div className="p-4 rounded-2xl bg-[#0B141A] border border-sky-500/40 space-y-2">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-bold text-sky-300">
                          Spectator Inspection: {spectatorData.groupName}
                        </h5>
                        <button
                          type="button"
                          onClick={() => setSpectatorData(null)}
                          className="text-slate-400 hover:text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      {spectatorData.supported && spectatorData.room ? (
                        <div className="text-xs text-slate-200 space-y-1">
                          <p>
                            Live Room <strong>{spectatorData.room.code}</strong> · Status:{' '}
                            <span className="text-emerald-300">{spectatorData.room.status}</span> · Moves:{' '}
                            {spectatorData.room.moveSeq || 0}
                          </p>
                          <div className="flex flex-wrap gap-2 pt-1">
                            {Object.values(spectatorData.room.players || {}).map((pl) => (
                              <span
                                key={pl.uid}
                                className="px-2.5 py-1 rounded-lg bg-[#182229] border border-[#2A3942]"
                              >
                                {pl.name}: {pl.score || 0} pts ({pl.connected ? 'Online' : 'Offline'})
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400">
                          {spectatorData.reason ||
                            'Live spectator view is not available for this match room. Verified results and XP updates appear automatically.'}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* MONITOR TAB: SCORING */}
          {monitorTab === 'scoring' && (
            <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-4">
              <h5 className="text-sm font-bold text-white">Submit &amp; Verify Match Results</h5>
              {currentMonitorRound && currentMonitorRound.groups.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Group</label>
                      <select
                        value={scoreGroupId || currentMonitorRound.groups[0]?.groupId || ''}
                        onChange={(e) => {
                          setScoreGroupId(e.target.value);
                          setScoreParticipantId('');
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      >
                        {currentMonitorRound.groups.map((g) => (
                          <option key={g.groupId} value={g.groupId}>
                            {g.groupName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Competitor</label>
                      <select
                        value={scoreParticipantId}
                        onChange={(e) => setScoreParticipantId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      >
                        <option value="">Select participant...</option>
                        {(
                          currentMonitorRound.groups.find(
                            (g) => g.groupId === (scoreGroupId || currentMonitorRound.groups[0]?.groupId)
                          )?.participantIds || []
                        ).map((pid) => {
                          const label =
                            selectedTrn.teams?.[pid]?.teamName ||
                            selectedTrn.participants?.[pid]?.name ||
                            pid;
                          return (
                            <option key={pid} value={pid}>
                              {label}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Kills</label>
                      <input
                        type="number"
                        min={0}
                        value={scoreKills}
                        onChange={(e) => setScoreKills(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Placement Rank (1 = #1)</label>
                      <input
                        type="number"
                        min={1}
                        value={scorePlacement}
                        onChange={(e) => setScorePlacement(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Survival Minutes</label>
                      <input
                        type="number"
                        min={0}
                        value={scoreSurvivalMin}
                        onChange={(e) => setScoreSurvivalMin(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Bonus Points</label>
                      <input
                        type="number"
                        min={0}
                        value={scoreBonusPts}
                        onChange={(e) => setScoreBonusPts(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#2A3942]">
                    <span className="text-xs text-slate-300">
                      Calculated Total XP: <strong className="text-emerald-300">{estimatedPreviewXp} XP</strong>
                    </span>
                    <button
                      type="button"
                      disabled={!scoreParticipantId || busyKey === 'submit_res'}
                      onClick={() => {
                        const targetGroup =
                          scoreGroupId || currentMonitorRound.groups[0]?.groupId || '';
                        void runAction(
                          'submit_res',
                          () =>
                            submitEsportsRoundResult(selectedTrn.id, currentMonitorRound.roundIndex, {
                              groupId: targetGroup,
                              participantId: scoreParticipantId,
                              kills: scoreKills,
                              placement: scorePlacement,
                              survivalMinutes: scoreSurvivalMin,
                              bonusPoints: scoreBonusPts,
                              verifyNow: true,
                            }),
                          'Verified match result saved & leaderboard updated!'
                        );
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-bold disabled:opacity-45"
                    >
                      Save &amp; Verify Score
                    </button>
                  </div>

                  {/* Pending Verification Results */}
                  <div className="pt-3 border-t border-[#2A3942] space-y-2">
                    <p className="text-xs font-bold text-slate-300">Submitted Group Results</p>
                    {currentMonitorRound.groups.flatMap((g) =>
                      Object.values(g.results || {}).map((r) => (
                        <div
                          key={r.resultId}
                          className="p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <span>
                            <strong>{r.participantName}</strong> ({g.groupName}) · Rank #{r.placement} ·{' '}
                            {r.kills} Kills · {r.calculatedXp} XP
                          </span>
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                r.verificationStatus === 'verified'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {r.verificationStatus}
                            </span>
                            {r.verificationStatus !== 'verified' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void runAction(
                                    `ver_${r.resultId}`,
                                    () =>
                                      verifyEsportsRoundResult(
                                        selectedTrn.id,
                                        currentMonitorRound.roundIndex,
                                        { groupId: g.groupId, participantId: r.participantId }
                                      ),
                                    'Result verified!'
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-emerald-500 text-[#052E1E] font-bold text-[11px]"
                              >
                                Verify
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-400">Start the tournament first to record group scores.</p>
              )}
            </div>
          )}

          {/* MONITOR TAB: STANDINGS & PLAYERS */}
          {monitorTab === 'standings' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-2.5">
                <h5 className="text-sm font-bold text-white">Live Tournament Standings</h5>
                {(selectedTrn.standings || []).length === 0 ? (
                  <p className="text-xs text-slate-400">No verified standings yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {(selectedTrn.standings || []).map((row) => (
                      <div
                        key={row.participantId}
                        className="p-2.5 rounded-xl bg-[#0B141A] flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-black text-amber-300 w-6">#{row.rank}</span>
                          <span className="font-semibold text-white truncate">{row.name}</span>
                          {row.qualified && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                              Qualified
                            </span>
                          )}
                          {row.eliminated && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                              Eliminated
                            </span>
                          )}
                        </div>
                        <span className="font-bold text-emerald-300 tabular-nums">{row.totalXp} XP</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-2.5">
                <h5 className="text-sm font-bold text-white">
                  Registered Competitors ({Object.keys(selectedTrn.participants || {}).length})
                </h5>
                <div className="space-y-1.5 max-h-80 overflow-y-auto">
                  {Object.values(selectedTrn.participants || {}).map((p) => {
                    const isSusp = Boolean(selectedTrn.suspendedUids?.[p.uid]);
                    return (
                      <div
                        key={p.uid}
                        className="p-2.5 rounded-xl bg-[#0B141A] flex items-center justify-between text-xs gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">{p.name}</p>
                          {p.teamName && (
                            <p className="text-[10px] text-slate-400">Team: {p.teamName}</p>
                          )}
                        </div>
                        {isSusp ? (
                          <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                            Suspended
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void runAction(
                                `susp_${p.uid}`,
                                () =>
                                  adminSuspendTournamentPlayer(
                                    selectedTrn.id,
                                    p.uid,
                                    'Removed by tournament administrator'
                                  ),
                                `${p.name} removed from tournament.`
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] font-bold"
                          >
                            Suspend
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* MONITOR TAB: DISPUTES */}
          {monitorTab === 'disputes' && (
            <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
              <h5 className="text-sm font-bold text-white">Result Disputes Queue</h5>
              {(selectedTrn.disputes || []).length === 0 ? (
                <p className="text-xs text-slate-400">No disputes filed for this tournament.</p>
              ) : (
                (selectedTrn.disputes || []).map((d) => (
                  <div
                    key={d.disputeId}
                    className="p-3.5 rounded-xl bg-[#0B141A] border border-[#2A3942] space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">
                        {d.participantName} · Round {d.roundIndex + 1}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold uppercase">
                        {d.status}
                      </span>
                    </div>
                    <p className="text-slate-300">{d.reason}</p>
                    {d.status === 'open' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={disputeNotes[d.disputeId] || ''}
                          onChange={(e) =>
                            setDisputeNotes((prev) => ({ ...prev, [d.disputeId]: e.target.value }))
                          }
                          placeholder="Resolution note..."
                          className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              `res_${d.disputeId}`,
                              () =>
                                resolveEsportsDispute(selectedTrn.id, d.disputeId, {
                                  reject: false,
                                  resolutionNote:
                                    disputeNotes[d.disputeId] || 'Reviewed and verified by Admin',
                                }),
                              'Dispute resolved.'
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 text-[#052E1E] font-bold"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              `rej_${d.disputeId}`,
                              () =>
                                resolveEsportsDispute(selectedTrn.id, d.disputeId, {
                                  reject: true,
                                  resolutionNote:
                                    disputeNotes[d.disputeId] || 'Dispute rejected after review',
                                }),
                              'Dispute rejected.'
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 font-bold"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* VIEW 4: REWARDS LEDGER */}
      {subView === 'rewards' && (
        <div className="p-5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-amber-400" /> Tournament Rewards Payout Ledger
            </h4>
            <button
              type="button"
              onClick={() => void loadRewardsHistory()}
              className="px-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-slate-300 inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRewards ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>

          {rewardHistory.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No tournament rewards have been issued yet.
            </p>
          ) : (
            <div className="divide-y divide-[#222E35] rounded-xl bg-[#0B141A] border border-[#2A3942]">
              {rewardHistory.map((p) => (
                <div key={p.payoutId} className="px-4 py-3 flex items-center justify-between text-xs gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-white truncate">
                      #{p.rank} {p.recipientName} {p.teamName ? `(${p.teamName})` : ''}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {p.tournamentTitle} · {p.rewardTitle}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold shrink-0">
                    +{p.pointsAwarded} XP · {p.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* LIVE TOURNAMENT PREVIEW MODAL */}
      {previewOpen && (
        <div className="fixed inset-0 z-[1300] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-3xl bg-[#111B21] border border-[#2A3942] overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-[#182229] border-b border-[#2A3942] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-bold text-white">Tournament User-View Preview</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`p-1.5 rounded-lg text-xs ${
                    previewDevice === 'mobile' ? 'bg-emerald-500 text-[#052E1E]' : 'bg-[#0B141A] text-slate-300'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`p-1.5 rounded-lg text-xs ${
                    previewDevice === 'desktop' ? 'bg-emerald-500 text-[#052E1E]' : 'bg-[#0B141A] text-slate-300'
                  }`}
                >
                  <Monitor className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-6 flex justify-center bg-[#070E13]">
              <div
                className={`${
                  previewDevice === 'mobile' ? 'w-full max-w-[340px]' : 'w-full'
                } rounded-2xl bg-[#182229] border border-emerald-500/35 overflow-hidden text-xs`}
              >
                {bannerUrl && (
                  <img src={bannerUrl} alt={title} className="w-full h-36 object-cover" />
                )}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-[10px] uppercase">
                      {mode} · {visibility}
                    </span>
                    <span className="text-amber-300 font-bold">{prizeLabel}</span>
                  </div>
                  <h4 className="text-base font-black text-white">{title || 'Untitled Tournament'}</h4>
                  <p className="text-slate-300">{description}</p>
                  <div className="p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-[11px] text-slate-400 space-y-1">
                    <p>Game: {getGameCatalogMeta(gameId).name}</p>
                    <p>Max Competitors: {maxPlayers} · Rounds: {totalRounds}</p>
                    <p>Rules: {rulesText}</p>
                  </div>
                  <div className="w-full py-2.5 rounded-xl bg-emerald-500 text-[#052E1E] font-black text-center">
                    Join Tournament (Preview)
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
