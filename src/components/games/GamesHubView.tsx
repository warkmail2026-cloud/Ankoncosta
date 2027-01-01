import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Gamepad2,
  Globe,
  History,
  Loader2,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Swords,
  Trophy,
  User,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
  Shield,
} from 'lucide-react';
import {
  Conversation,
  DynamicGameDefinition,
  GameDifficulty,
  GameId,
  GameInviteRecord,
  GameMatchHistoryRecord,
  GameRoomState,
  GameTournamentRecord,
  GameUserStatsRecord,
  GamesHubConfig,
} from '../../types';
import {
  DEFAULT_GAMES_HUB_CONFIG,
  GAMES_CATALOG,
  GameCatalogMeta,
  getGameCatalogMeta,
} from '../../data/gamesCatalog';
import {
  LeaderboardRow,
  cancelMatchmaking,
  claimDisconnectForfeit,
  createGameRoom,
  deleteGameRoom,
  fetchLeaderboard,
  fetchMyStatsAndHistory,
  fetchTournaments,
  finishGameRoom,
  formatReadableGameError,
  joinGameRoomByCode,
  joinMatchmaking,
  pollMatchmakingStatus,
  recordCompletedGameResult,
  respondToGameInvite,
  sendGameInviteToFriend,
  setRoomReady,
  submitGameMove,
  subscribeDynamicGames,
  subscribeGameRoom,
  subscribeGamesHubConfig,
  subscribeGlobalGameLeaderboard,
  subscribeMyGameInvites,
  subscribeSentGameInvites,
  subscribeMyGameStatsAndHistory,
  subscribeTournaments,
} from '../../services/gamesMultiplayerService';
import { isGameSfxMuted, playGameSfx, setGameSfxMuted } from '../../utils/gameAudio';
import {
  DrawWinCheckmark,
  EaseOutPresence,
  EaseOutSurface,
  PullResistanceContainer,
  RollingNumber,
} from '../../motion/motionPrimitives';
import { triggerDrawWinToast } from '../../motion/MotionContext';
import { GameEngineRouter } from './GameEngineRouter';
import { DynamicHtmlGameRunner } from './DynamicHtmlGameRunner';
import { EsportsSection } from './EsportsSection';
import { GamingCommunityHub } from './GamingCommunityHub';
import { GamingProfileSection } from './GamingProfileSection';
import { GameLeaderboardProPanel } from './GameLeaderboardProPanel';
import { PlayMode } from './gameProps';

function formatGameError(err: unknown): string {
  return formatReadableGameError(err);
}

interface GamesHubViewProps {
  isOpen: boolean;
  onClose: () => void;
  currentUid: string;
  currentName: string;
  currentAvatar?: string;
  isAdmin?: boolean;
  onOpenAdminPanel?: () => void;
  conversations: Conversation[];
  initialRoomCode?: string;
  initialRoom?: GameRoomState | null;
  onSendInviteChatMessage?: (conversationId: string, text: string) => Promise<void>;
}

type HubTab = 'games' | 'profile' | 'groups' | 'community' | 'tournaments' | 'leaderboards' | 'stats';
type CatFilter = 'all' | 'board' | 'cards' | 'sports' | 'arcade' | 'puzzle';

export const GamesHubView: React.FC<GamesHubViewProps> = ({
  isOpen,
  onClose,
  currentUid,
  currentName,
  currentAvatar,
  isAdmin = false,
  onOpenAdminPanel,
  conversations,
  initialRoomCode,
  initialRoom,
  onSendInviteChatMessage,
}) => {
  const [hubConfig, setHubConfig] = useState<GamesHubConfig>(DEFAULT_GAMES_HUB_CONFIG);
  const [hubTab, setHubTab] = useState<HubTab>('games');
  const [catFilter, setCatFilter] = useState<CatFilter>('all');
  const [search, setSearch] = useState('');
  const [muted, setMuted] = useState(() => isGameSfxMuted());

  const [invites, setInvites] = useState<GameInviteRecord[]>([]);
  const [sentInvites, setSentInvites] = useState<GameInviteRecord[]>([]);
  const [myStats, setMyStats] = useState<GameUserStatsRecord | null>(null);
  const [myHistory, setMyHistory] = useState<GameMatchHistoryRecord[]>([]);
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsError, setStatsError] = useState('');
  const [tournaments, setTournaments] = useState<GameTournamentRecord[]>([]);
  const [dynamicGames, setDynamicGames] = useState<DynamicGameDefinition[]>([]);
  const [lbFilter, setLbFilter] = useState<GameId | string | 'overall'>('overall');
  const [lbRows, setLbRows] = useState<LeaderboardRow[]>([]);
  const [loadingLb, setLoadingLb] = useState(false);
  const [lbError, setLbError] = useState('');
  const [refreshingHub, setRefreshingHub] = useState(false);

  const friendUids = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations || []) {
      if (!c.isGroup && c.peerUid && c.peerUid !== currentUid) {
        set.add(c.peerUid);
      }
    }
    return Array.from(set);
  }, [conversations, currentUid]);

  // Room & Matchmaking state
  const [joinCodeInput, setJoinCodeInput] = useState(initialRoomCode || '');
  const [roomError, setRoomError] = useState('');
  const [roomSuccess, setRoomSuccess] = useState('');
  const [busyRoom, setBusyRoom] = useState(false);
  const [busyReady, setBusyReady] = useState(false);
  const [busyForfeit, setBusyForfeit] = useState(false);

  const [matchmakingGameId, setMatchmakingGameId] = useState<GameId | string | null>(null);
  const [matchmakingWaitSec, setMatchmakingWaitSec] = useState(0);

  const [setupGame, setSetupGame] = useState<GameCatalogMeta | null>(null);
  const [selectedMode, setSelectedMode] = useState<PlayMode>('bot');
  const [difficulty, setDifficulty] = useState<GameDifficulty>('medium');

  const [activeGameId, setActiveGameId] = useState<GameId | string | null>(() =>
    initialRoom ? initialRoom.gameId : null
  );
  const [activePlayMode, setActivePlayMode] = useState<PlayMode>(() =>
    initialRoom ? 'online' : 'bot'
  );
  const [activeRoomId, setActiveRoomId] = useState<string>(() =>
    initialRoom ? initialRoom.roomId : ''
  );
  const [activeRoom, setActiveRoom] = useState<GameRoomState | null>(() => initialRoom || null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [inviteFriendOpen, setInviteFriendOpen] = useState(false);
  const [invitedUids, setInvitedUids] = useState<Record<string, boolean>>({});
  const [matchResultBanner, setMatchResultBanner] = useState<{
    outcome: 'win' | 'loss' | 'draw';
    score: number;
    summary?: string;
  } | null>(null);

  const [inspectPlayerUid, setInspectPlayerUid] = useState<string | undefined>(undefined);

  const [nowTick, setNowTick] = useState(() => Date.now());
  const finishHandledForRoomRef = useRef<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setLoadingStats(true);
    setStatsError('');
    const u1 = subscribeGamesHubConfig(setHubConfig);
    const u2 = subscribeMyGameInvites(currentUid, setInvites);
    const uSent = subscribeSentGameInvites(currentUid, setSentInvites);
    const u3 = subscribeMyGameStatsAndHistory(
      currentUid,
      (st) => {
        setMyStats(st);
        setLoadingStats(false);
      },
      (hist) => {
        setMyHistory(hist);
        setLoadingStats(false);
      },
      (msg) => {
        setStatsError(msg);
        setLoadingStats(false);
      }
    );
    const u4 = subscribeTournaments(setTournaments);
    const u5 = subscribeDynamicGames(setDynamicGames, false);
    return () => {
      u1();
      u2();
      uSent();
      u3();
      u4();
      u5();
    };
  }, [isOpen, currentUid]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialRoom) {
      finishHandledForRoomRef.current = '';
      setMatchResultBanner(null);
      setRoomError('');
      setActiveRoomId(initialRoom.roomId);
      setActiveRoom(initialRoom);
      setActivePlayMode('online');
      setActiveGameId(initialRoom.gameId);
      return;
    }
    if (initialRoomCode && !activeRoomId) {
      setJoinCodeInput(initialRoomCode);
      void handleJoinRoom(initialRoomCode);
    }
  }, [initialRoom, initialRoomCode, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setLoadingLb(true);
    setLbError('');
    return subscribeGlobalGameLeaderboard(
      lbFilter,
      (rows) => {
        setLbRows(rows);
        setLoadingLb(false);
      },
      (msg) => {
        setLbError(msg);
        setLoadingLb(false);
      }
    );
  }, [isOpen, lbFilter]);

  useEffect(() => {
    if (!activeRoomId) {
      setActiveRoom(null);
      return;
    }
    return subscribeGameRoom(activeRoomId, currentUid, setActiveRoom);
  }, [activeRoomId, currentUid]);

  // 1s ticker while inside active online room for disconnect grace window
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'active') return;
    setNowTick(Date.now());
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [activeRoom?.roomId, activeRoom?.status]);

  // Watch remote finish / disconnect forfeit settlement from peer
  useEffect(() => {
    if (
      activePlayMode !== 'online' ||
      !activeRoom ||
      activeRoom.status !== 'finished' ||
      matchResultBanner
    ) {
      return;
    }
    if (finishHandledForRoomRef.current === activeRoom.roomId) return;
    finishHandledForRoomRef.current = activeRoom.roomId;

    const myScore = activeRoom.players?.[currentUid]?.score || 0;
    const outcome: 'win' | 'loss' | 'draw' =
      activeRoom.winnerUid === 'draw'
        ? 'draw'
        : activeRoom.winnerUid === currentUid
          ? 'win'
          : 'loss';

    const summary = activeRoom.forfeitByUid
      ? outcome === 'win'
        ? 'Opponent disconnected beyond 25s — Forfeit Victory awarded!'
        : 'Match ended due to disconnect forfeit.'
      : outcome === 'win'
        ? 'Verified Online Victory!'
        : outcome === 'draw'
          ? 'Match ended in a Draw!'
          : 'Opponent won the match.';

    setMatchResultBanner({ outcome, score: myScore, summary });
    if (outcome === 'win') {
      playGameSfx('win');
      triggerDrawWinToast(summary);
    }
  }, [activePlayMode, activeRoom, currentUid, matchResultBanner]);

  // Matchmaking polling loop
  useEffect(() => {
    if (!matchmakingGameId) return;
    setMatchmakingWaitSec(0);
    const secTimer = window.setInterval(() => {
      setMatchmakingWaitSec((s) => s + 1);
    }, 1000);

    const pollTimer = window.setInterval(async () => {
      try {
        const res = await pollMatchmakingStatus();
        if (res.status === 'matched' && res.room) {
          finishHandledForRoomRef.current = '';
          setMatchmakingGameId(null);
          setMatchResultBanner(null);
          setRoomError('');
          setActiveRoomId(res.room.roomId);
          setActiveRoom(res.room);
          setActivePlayMode('online');
          setActiveGameId(res.room.gameId);
          setSetupGame(null);
          playGameSfx('score');
          triggerDrawWinToast('Fair opponent matched! Ready up to begin.');
        } else if (res.status === 'idle') {
          setMatchmakingGameId(null);
        }
      } catch {
        // retry on next interval
      }
    }, 1400);

    return () => {
      window.clearInterval(secTimer);
      window.clearInterval(pollTimer);
    };
  }, [matchmakingGameId]);

  const handleRefreshHub = useCallback(async () => {
    setRefreshingHub(true);
    setLbError('');
    setStatsError('');
    try {
      const [statsRes, lb, trns] = await Promise.all([
        fetchMyStatsAndHistory(currentUid),
        fetchLeaderboard(lbFilter),
        fetchTournaments(),
      ]);
      if (statsRes.stats) setMyStats(statsRes.stats);
      setMyHistory(statsRes.history);
      setLbRows(lb);
      setTournaments(trns);
    } catch (err) {
      const msg = formatGameError(err);
      setLbError(msg);
      setStatsError(msg);
    } finally {
      setRefreshingHub(false);
    }
  }, [lbFilter, currentUid]);

  const activeDynamicGame = useMemo(
    () => dynamicGames.find((d) => d.id === activeGameId),
    [dynamicGames, activeGameId]
  );

  const enabledGames = useMemo(() => {
    const q = search.trim().toLowerCase();

    const dynCatalog: GameCatalogMeta[] = dynamicGames
      .filter((d) => d.published !== false)
      .map((d) => ({
        id: d.id as any,
        name: d.name,
        tagline: d.description || d.tagline || 'In-App Community Game',
        category: (d.category as any) || 'arcade',
        emoji: d.iconEmoji || d.emoji || '🎮',
        accentFrom: d.accentFrom && d.accentFrom.startsWith('#') ? d.accentFrom : '#059669',
        accentTo: d.accentTo && d.accentTo.startsWith('#') ? d.accentTo : '#065F46',
        minPlayers: d.minPlayers || 1,
        maxPlayers: d.maxPlayers || 2,
        supportsBot: d.supportsBot ?? false,
        supportsPassAndPlay: d.supportsPassAndPlay ?? false,
        supportsOnlineMultiplayer: d.supportsOnlineMultiplayer ?? true,
        controlsHint: d.controlsHint || 'Touch, mouse, or keyboard controls',
      }));

    const combined = [...dynCatalog, ...GAMES_CATALOG];
    return combined.filter((g) => {
      const cfg = hubConfig.games[g.id];
      if (cfg && cfg.enabled === false) return false;
      if (catFilter !== 'all' && g.category !== catFilter) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.tagline.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q)
      );
    });
  }, [dynamicGames, hubConfig.games, catFilter, search]);

  const featuredGamesList = useMemo(() => {
    return GAMES_CATALOG.filter(
      (g) =>
        hubConfig.games[g.id]?.featured ||
        ['chess', 'pool8ball', 'carrom', 'ludo', 'unocard'].includes(g.id)
    ).slice(0, 3);
  }, [hubConfig.games]);

  const directChatFriends = useMemo(
    () =>
      conversations
        .filter((c) => !c.isGroup && c.peerUid && c.peerUid !== currentUid)
        .slice(0, 20),
    [conversations, currentUid]
  );

  if (!isOpen) return null;

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setGameSfxMuted(next);
    if (!next) playGameSfx('click');
  };

  const openSetup = (meta: GameCatalogMeta) => {
    playGameSfx('click');
    const cfg = hubConfig.games[meta.id];
    setDifficulty(cfg?.defaultDifficulty || 'medium');
    setSelectedMode(
      meta.supportsBot
        ? 'bot'
        : meta.supportsPassAndPlay
          ? 'pass_and_play'
          : 'solo'
    );
    setRoomError('');
    setSetupGame(meta);
  };

  const launchLocalOrOnline = async () => {
    if (!setupGame) return;
    setRoomError('');
    setMatchResultBanner(null);
    finishHandledForRoomRef.current = '';

    if (selectedMode !== 'online') {
      setActiveRoomId('');
      setActiveRoom(null);
      setActivePlayMode(selectedMode);
      setActiveGameId(setupGame.id);
      setSetupGame(null);
      return;
    }

    setBusyRoom(true);
    try {
      const room = await createGameRoom({
        gameId: setupGame.id,
        hostUid: currentUid,
        hostName: currentName,
        hostAvatar: currentAvatar,
        difficulty,
      });
      setActiveRoomId(room.roomId);
      setActiveRoom(room);
      setActivePlayMode('online');
      setActiveGameId(setupGame.id);
      setSetupGame(null);
      setInviteFriendOpen(true);
    } catch (err) {
      setRoomError(formatGameError(err));
    } finally {
      setBusyRoom(false);
    }
  };

  const handleFindFairMatch = async (gameId: GameId | string, diff: GameDifficulty) => {
    setRoomError('');
    setBusyRoom(true);
    try {
      const res = await joinMatchmaking({
        gameId,
        difficulty: diff,
        name: currentName,
        avatar: currentAvatar,
      });
      if (res.status === 'matched' && res.room) {
        finishHandledForRoomRef.current = '';
        setMatchmakingGameId(null);
        setMatchResultBanner(null);
        setActiveRoomId(res.room.roomId);
        setActiveRoom(res.room);
        setActivePlayMode('online');
        setActiveGameId(res.room.gameId);
        setSetupGame(null);
        playGameSfx('score');
        triggerDrawWinToast('Fair match found! Ready up to begin.');
      } else {
        setMatchmakingGameId(gameId);
        setSetupGame(null);
      }
    } catch (err) {
      setRoomError(formatGameError(err));
    } finally {
      setBusyRoom(false);
    }
  };

  const handleJoinRoom = async (code: string) => {
    const cleaned = code.trim().toUpperCase();
    if (!currentUid) {
      setRoomError('Please sign in with an active Nexus account to join a room.');
      return;
    }
    if (!cleaned || cleaned.length < 4) {
      setRoomError('Please enter a valid Room Code (minimum 4 characters).');
      return;
    }
    setBusyRoom(true);
    setRoomError('');
    setRoomSuccess('');
    try {
      const room = await joinGameRoomByCode({
        codeOrRoomId: cleaned,
        uid: currentUid,
        name: currentName,
        avatar: currentAvatar,
      });
      finishHandledForRoomRef.current = '';
      setMatchResultBanner(null);
      setActiveRoomId(room.roomId);
      setActiveRoom(room);
      setActivePlayMode('online');
      setActiveGameId(room.gameId);
      setJoinCodeInput('');
      const gameMeta = getGameCatalogMeta(room.gameId);
      setRoomSuccess(`Joined ${gameMeta.name} room ${room.code}!`);
      window.setTimeout(() => setRoomSuccess(''), 4000);
      playGameSfx('score');
    } catch (err) {
      setRoomError(formatGameError(err));
    } finally {
      setBusyRoom(false);
    }
  };

  const handleAcceptInvite = async (inv: GameInviteRecord) => {
    try {
      await handleJoinRoom(inv.roomCode || inv.roomId);
      await respondToGameInvite(currentUid, inv.inviteId, 'accepted', inv.fromUid).catch(() => {});
    } catch {
      await respondToGameInvite(currentUid, inv.inviteId, 'expired', inv.fromUid).catch(() => {});
    }
  };

  const handleSendFriendInvite = async (conv: Conversation) => {
    if (!activeRoom || !conv.peerUid) return;
    const alreadyPending = sentInvites.some(
      (inv) =>
        inv.roomId === activeRoom.roomId &&
        inv.toUid === conv.peerUid &&
        inv.status === 'pending' &&
        Date.now() - (inv.createdAtMs || 0) < 15 * 60 * 1000
    );
    if (alreadyPending) {
      setRoomError(`An active invitation for ${conv.name} is already pending for this room.`);
      return;
    }
    const meta = getGameCatalogMeta(activeRoom.gameId);
    setRoomError('');
    try {
      await sendGameInviteToFriend({
        room: activeRoom,
        fromUid: currentUid,
        fromName: currentName,
        fromAvatar: currentAvatar,
        gameName: meta.name,
        toUid: conv.peerUid,
        toName: conv.name,
      });
      if (onSendInviteChatMessage) {
        await onSendInviteChatMessage(
          conv.id,
          `🎮 Join me for ${meta.name} in Nexus Games Hub!\nRoom Code: ${activeRoom.code}`
        ).catch(() => {});
      }
      setInvitedUids((prev) => ({ ...prev, [conv.peerUid!]: true }));
      playGameSfx('score');
    } catch (err) {
      setRoomError(formatGameError(err));
    }
  };

  const handleToggleReady = async () => {
    if (!activeRoom) return;
    const myReady = Boolean(activeRoom.players?.[currentUid]?.ready);
    setBusyReady(true);
    setRoomError('');
    try {
      const updated = await setRoomReady(activeRoom.roomId, !myReady);
      setActiveRoom(updated);
      playGameSfx('click');
    } catch (err) {
      setRoomError(formatGameError(err));
    } finally {
      setBusyReady(false);
    }
  };

  const handleClaimForfeit = async () => {
    if (!activeRoom) return;
    setBusyForfeit(true);
    setRoomError('');
    try {
      const res = await claimDisconnectForfeit(activeRoom.roomId);
      setActiveRoom(res.room);
      finishHandledForRoomRef.current = res.room.roomId;
      const summary = `Disconnect forfeit claimed! +${res.pointsAwarded || 20} leaderboard points`;
      setMatchResultBanner({
        outcome: 'win',
        score: res.room.players?.[currentUid]?.score || 20,
        summary,
      });
      playGameSfx('win');
      triggerDrawWinToast(summary);
    } catch (err) {
      setRoomError(formatGameError(err));
    } finally {
      setBusyForfeit(false);
    }
  };

  const exitActiveGame = async () => {
    if (
      activeRoomId &&
      activeRoom?.hostUid === currentUid &&
      activeRoom.status === 'waiting' &&
      Object.keys(activeRoom.players || {}).length <= 1
    ) {
      await deleteGameRoom(activeRoomId, activeRoom.code).catch(() => {});
    }
    finishHandledForRoomRef.current = '';
    setActiveGameId(null);
    setActiveRoomId('');
    setActiveRoom(null);
    setMatchResultBanner(null);
    setInviteFriendOpen(false);
    setRoomError('');
  };

  const peerPlayer = activeRoom
    ? Object.values(activeRoom.players || {}).find((p) => p.uid !== currentUid)
    : undefined;
  const myPlayer = activeRoom?.players?.[currentUid];

  const peerOfflineMs =
    activeRoom?.status === 'active' && peerPlayer
      ? !peerPlayer.connected || nowTick - peerPlayer.lastActiveMs > 7000
        ? Math.max(0, nowTick - (peerPlayer.lastActiveMs || nowTick))
        : 0
      : 0;
  const peerOfflineSec = Math.floor(peerOfflineMs / 1000);
  const canClaimForfeit = activeRoom?.status === 'active' && peerOfflineSec >= 25;

  const isWaitingLobby = Boolean(
    activePlayMode === 'online' && activeRoom && activeRoom.status === 'waiting'
  );

  return (
    <div className="nx-fullscreen-shell z-[1140] bg-[#0B141A] text-[#E9EDEF]">
      {/* Header */}
      <header className="nx-edge-header py-3 sm:px-5 bg-gradient-to-r from-[#071D15] via-[#0E241C] to-[#111B21] border-b border-emerald-500/25 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={activeGameId ? exitActiveGame : onClose}
            aria-label="Back"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white/10 text-slate-200"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
            <Gamepad2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-[16px] font-bold text-white truncate">
              {activeGameId ? getGameCatalogMeta(activeGameId).name : 'Nexus Games Hub (22 Games)'}
            </h1>
            <p className="text-[11px] text-emerald-300/90 truncate tabular-nums flex items-center gap-1">
              {activeGameId ? (
                activePlayMode === 'online' ? (
                  `Online Room ${activeRoom?.code || ''}`
                ) : activePlayMode === 'bot' ? (
                  `Bot (${difficulty})`
                ) : activePlayMode === 'pass_and_play' ? (
                  'Local Pass & Play'
                ) : (
                  'Solo Challenge'
                )
              ) : (
                <>
                  <RollingNumber value={myStats?.points || 0} /> pts ·{' '}
                  <RollingNumber value={myStats?.wins || 0} /> wins · Streak{' '}
                  <RollingNumber value={myStats?.currentStreak || 0} />
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isAdmin && onOpenAdminPanel && (
            <button
              type="button"
              onClick={onOpenAdminPanel}
              className="min-h-[44px] px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-black flex items-center gap-1.5 shadow-sm transition"
              title="Open Admin Controls"
            >
              <Shield className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">Admin Controls</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute SFX' : 'Mute SFX'}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-slate-200"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Games Hub"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Hub Maintenance / Disabled Gate */}
      {!hubConfig.hubEnabled ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <Gamepad2 className="w-12 h-12 text-amber-400" />
          <h2 className="text-lg font-bold text-white">Games Hub Temporarily Paused</h2>
          <p className="text-xs text-slate-400 max-w-sm">
            The Nexus administrator has temporarily paused access to the Games Hub. Check back shortly!
          </p>
        </div>
      ) : activeGameId ? (
        /* ACTIVE GAME ARENA OR PRE-MATCH READY LOBBY */
        <div className="nx-fullscreen-scroll p-3 sm:p-4 space-y-3 custom-scrollbar">
          {/* Online Multiplayer Room Header */}
          {activePlayMode === 'online' && activeRoom && (
            <div className="max-w-md mx-auto p-3 rounded-2xl bg-[#182229] border border-emerald-500/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-mono text-xs font-black tracking-wider">
                    {activeRoom.code}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeRoom.code).catch(() => {});
                      setCopiedCode(true);
                      window.setTimeout(() => setCopiedCode(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#202C33] text-[11px] text-slate-200"
                  >
                    {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                {activeRoom.status === 'waiting' && (
                  <button
                    type="button"
                    onClick={() => setInviteFriendOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-[#052E1E] text-[11px] font-bold"
                  >
                    <Send className="w-3 h-3" /> Invite Friend
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-white/10">
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <Wifi className="w-3.5 h-3.5" /> You ({currentName})
                  {activeRoom.status === 'waiting' && (
                    <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-[10px]">
                      {myPlayer?.ready ? 'Ready' : 'Not Ready'}
                    </span>
                  )}
                </span>
                {peerPlayer ? (
                  <span
                    className={`inline-flex items-center gap-1 ${
                      peerPlayer.connected ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {peerPlayer.connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                    {peerPlayer.name} ({peerPlayer.connected ? 'Connected' : 'Disconnected'})
                  </span>
                ) : (
                  <span className="text-slate-400 animate-pulse">Waiting for opponent...</span>
                )}
              </div>

              {/* Disconnect grace & forfeit button */}
              {activeRoom.status === 'active' && peerPlayer && peerOfflineSec >= 7 && (
                <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-between gap-2 text-xs">
                  <span className="text-amber-200 inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    {canClaimForfeit
                      ? `${peerPlayer.name} disconnected for ${peerOfflineSec}s`
                      : `Opponent disconnected — reconnect window ${Math.max(0, 25 - peerOfflineSec)}s`}
                  </span>
                  {canClaimForfeit && (
                    <button
                      type="button"
                      disabled={busyForfeit}
                      onClick={() => void handleClaimForfeit()}
                      className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] shrink-0 disabled:opacity-50"
                    >
                      {busyForfeit ? 'Claiming...' : 'Claim Forfeit Win'}
                    </button>
                  )}
                </div>
              )}

              {/* Live Invite Status (Visible while waiting for opponent) */}
              {activeRoom.status === 'waiting' &&
                sentInvites.filter((inv) => inv.roomId === activeRoom.roomId).length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-1">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Live Invite Status
                    </p>
                    {sentInvites
                      .filter((inv) => inv.roomId === activeRoom.roomId)
                      .map((inv) => (
                        <div
                          key={inv.inviteId}
                          className="flex items-center justify-between text-xs py-1 px-2.5 rounded-xl bg-white/5 border border-white/5"
                        >
                          <span className="text-slate-200 font-medium truncate">
                            {inv.toName || 'Invited Friend'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                              inv.status === 'accepted'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : inv.status === 'declined'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : inv.status === 'expired'
                                    ? 'bg-slate-500/20 text-slate-400'
                                    : 'bg-amber-500/20 text-amber-300 animate-pulse'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </div>
                      ))}
                  </div>
                )}

              {inviteFriendOpen && (
                <div className="pt-2 border-t border-white/10 space-y-1.5 max-h-40 overflow-y-auto">
                  {directChatFriends.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Share Room Code {activeRoom.code} with any friend!</p>
                  ) : (
                    directChatFriends.map((c) => {
                      const alreadyPending = Boolean(
                        c.peerUid &&
                          (invitedUids[c.peerUid] ||
                            sentInvites.some(
                              (inv) =>
                                inv.roomId === activeRoom.roomId &&
                                inv.toUid === c.peerUid &&
                                inv.status === 'pending' &&
                                Date.now() - (inv.createdAtMs || 0) < 15 * 60 * 1000
                            ))
                      );
                      return (
                        <div key={c.id} className="flex items-center justify-between gap-2 text-xs py-1">
                          <span className="truncate text-slate-200">{c.name}</span>
                          <button
                            type="button"
                            disabled={alreadyPending}
                            onClick={() => void handleSendFriendInvite(c)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[11px] font-semibold disabled:opacity-50"
                          >
                            {alreadyPending ? 'Invited ✓' : 'Send Invite'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {roomError && (
            <div className="max-w-md mx-auto p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300">
              {roomError}
            </div>
          )}

          {/* Match Result Banner */}
          {matchResultBanner && (
            <EaseOutSurface
              motionKey="match-result"
              className="max-w-md mx-auto p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/90 to-[#182229] border border-emerald-400/50 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                {matchResultBanner.outcome === 'win' && <DrawWinCheckmark size={38} />}
                <div className="min-w-0">
                  <p className="text-sm font-black text-white">
                    {matchResultBanner.outcome === 'win'
                      ? '🏆 Victory Confirmed!'
                      : matchResultBanner.outcome === 'draw'
                        ? '🤝 Match Draw!'
                        : 'Match Finished'}
                  </p>
                  <p className="text-xs text-emerald-300 truncate">
                    {matchResultBanner.summary || `Score: ${matchResultBanner.score}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={exitActiveGame}
                className="px-3 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-bold shrink-0"
              >
                Back to Hub
              </button>
            </EaseOutSurface>
          )}

          {/* PRE-MATCH READY LOBBY OR ACTIVE GAME ENGINE */}
          {isWaitingLobby && activeRoom ? (
            <EaseOutSurface
              motionKey="waiting-lobby"
              className="max-w-md mx-auto p-5 rounded-3xl bg-[#111B21] border border-emerald-500/35 space-y-4 shadow-2xl"
            >
              <div className="text-center space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Pre-Match Lobby
                </p>
                <h2 className="text-lg font-black text-white">
                  {getGameCatalogMeta(activeRoom.gameId).emoji} {getGameCatalogMeta(activeRoom.gameId).name}
                </h2>
                <p className="text-xs text-slate-400">
                  Match starts automatically once both players tap Ready
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-2xl bg-[#182229] border border-emerald-500/40 space-y-1">
                  <p className="text-[10px] uppercase text-slate-400">You</p>
                  <p className="font-bold text-white truncate">{currentName}</p>
                  <p className={`text-[11px] font-semibold ${myPlayer?.ready ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {myPlayer?.ready ? '✓ Ready' : 'Waiting to Ready'}
                  </p>
                </div>

                <div className="p-3 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-1">
                  <p className="text-[10px] uppercase text-slate-400">Opponent</p>
                  {peerPlayer ? (
                    <>
                      <p className="font-bold text-white truncate">{peerPlayer.name}</p>
                      <p className={`text-[11px] font-semibold ${peerPlayer.ready ? 'text-emerald-400' : 'text-amber-300'}`}>
                        {peerPlayer.ready ? '✓ Ready' : 'Not Ready Yet'}
                      </p>
                    </>
                  ) : (
                    <p className="text-slate-400 italic py-1">Waiting for friend...</p>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={busyReady}
                onClick={() => void handleToggleReady()}
                className={`w-full min-h-[46px] py-3 rounded-2xl font-black text-sm transition-colors ${
                  myPlayer?.ready
                    ? 'bg-[#202C33] text-amber-300 border border-amber-400/40'
                    : 'bg-gradient-to-r from-emerald-500 to-teal-500 text-[#052E1E] shadow-lg'
                } disabled:opacity-50`}
              >
                {busyReady
                  ? 'Updating Status...'
                  : myPlayer?.ready
                    ? 'Cancel Ready'
                    : 'I Am Ready!'}
              </button>
            </EaseOutSurface>
          ) : activeDynamicGame ? (
            <DynamicHtmlGameRunner
              game={activeDynamicGame}
              mode={activePlayMode}
              difficulty={difficulty}
              roomState={activeRoom}
              currentUid={currentUid}
              currentName={currentName}
              onFinish={async (res) => {
                setMatchResultBanner(res);
                if (activePlayMode === 'online' && activeRoomId) {
                  finishHandledForRoomRef.current = activeRoomId;
                  const winnerUid =
                    res.outcome === 'draw'
                      ? 'draw'
                      : res.outcome === 'win'
                        ? currentUid
                        : peerPlayer?.uid || 'opponent';
                  const settledRoom = await finishGameRoom(
                    activeRoomId,
                    winnerUid,
                    undefined,
                    res.scores
                  );
                  if (settledRoom) setActiveRoom(settledRoom);
                  if (res.outcome === 'win') {
                    triggerDrawWinToast(
                      `Victory in ${activeDynamicGame.name}! +${activeDynamicGame.pointsPerWin || 25} pts`
                    );
                  }
                  void handleRefreshHub();
                  return;
                }

                const rec = await recordCompletedGameResult({
                  uid: currentUid,
                  playerName: currentName,
                  playerAvatar: currentAvatar,
                  gameId: activeGameId,
                  mode:
                    activePlayMode === 'bot'
                      ? 'bot'
                      : activePlayMode === 'pass_and_play'
                        ? 'pass_and_play'
                        : 'solo',
                  outcome: res.outcome,
                  score: res.score,
                  pointsPerWin: activeDynamicGame.pointsPerWin || 25,
                  opponentName: activePlayMode === 'bot' ? 'Nexus Bot' : undefined,
                });
                if (res.outcome === 'win') {
                  triggerDrawWinToast(
                    rec?.pointsAwarded
                      ? `Victory! +${rec.pointsAwarded} pts awarded`
                      : res.summary || 'Victory!'
                  );
                }
                void handleRefreshHub();
              }}
            />
          ) : (
            <GameEngineRouter
              gameId={activeGameId as GameId}
              mode={activePlayMode}
              difficulty={difficulty}
              roomState={activeRoom}
              currentUid={currentUid}
              currentName={currentName}
              peerUid={peerPlayer?.uid}
              peerName={peerPlayer?.name}
              isOnlineHost={Boolean(activeRoom && activeRoom.hostUid === currentUid)}
              seed={activeRoom?.seed}
              onSyncState={async (boardState, nextTurnUid) => {
                if (!activeRoomId) return;
                try {
                  await submitGameMove(activeRoomId, { boardState, nextTurnUid });
                } catch (err) {
                  setRoomError(formatGameError(err));
                }
              }}
              onPatchState={async (boardStatePatch, nextTurnUid, playerScore) => {
                if (!activeRoomId) return;
                await submitGameMove(activeRoomId, {
                  boardStatePatch,
                  nextTurnUid,
                  playerScore,
                  enforceTurn: false,
                }).catch(() => {});
              }}
              onFinish={async (res) => {
                setMatchResultBanner(res);
                if (activePlayMode === 'online' && activeRoomId) {
                  finishHandledForRoomRef.current = activeRoomId;
                  const winnerUid =
                    res.winnerUid ||
                    (res.outcome === 'draw'
                      ? 'draw'
                      : res.outcome === 'win'
                        ? currentUid
                        : peerPlayer?.uid || 'opponent');
                  const settledRoom = await finishGameRoom(
                    activeRoomId,
                    winnerUid,
                    undefined,
                    res.scores
                  );
                  if (settledRoom) setActiveRoom(settledRoom);
                  if (res.outcome === 'win') {
                    triggerDrawWinToast(res.summary || 'Match Won!');
                  }
                  void handleRefreshHub();
                  return;
                }

                const cfg = (hubConfig.games as Record<string, { pointsPerWin?: number } | undefined>)[
                  activeGameId
                ];
                const rec = await recordCompletedGameResult({
                  uid: currentUid,
                  playerName: currentName,
                  playerAvatar: currentAvatar,
                  gameId: activeGameId,
                  mode:
                    activePlayMode === 'bot'
                      ? 'bot'
                      : activePlayMode === 'pass_and_play'
                        ? 'pass_and_play'
                        : 'solo',
                  outcome: res.outcome,
                  score: res.score,
                  pointsPerWin: cfg?.pointsPerWin || 20,
                  opponentName: activePlayMode === 'bot' ? 'Nexus Bot' : undefined,
                });
                if (res.outcome === 'win') {
                  triggerDrawWinToast(
                    rec?.pointsAwarded
                      ? `Victory! +${rec.pointsAwarded} pts awarded`
                      : res.summary || 'Victory!'
                  );
                }
                void handleRefreshHub();
              }}
            />
          )}
        </div>
      ) : (
        /* GAMES HUB LOBBY (Principle 02 Pull-to-Refresh) */
        <PullResistanceContainer
          onRefresh={handleRefreshHub}
          className="flex-1 overflow-y-auto p-3 sm:p-4 pb-[max(2.5rem,calc(1.5rem+env(safe-area-inset-bottom,0px)))] space-y-4 custom-scrollbar"
        >
          {/* Active Fair Matchmaking Searching Banner */}
          {matchmakingGameId && (
            <div className="p-3.5 rounded-2xl bg-sky-500/15 border border-sky-400/50 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Loader2 className="w-5 h-5 text-sky-400 animate-spin shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">
                    Searching fair opponent for {getGameCatalogMeta(matchmakingGameId).name}...
                  </p>
                  <p className="text-[11px] text-sky-300 tabular-nums">
                    Elapsed: {matchmakingWaitSec}s · ELO band expanding safely
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMatchmakingGameId(null);
                  void cancelMatchmaking();
                }}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-slate-200 shrink-0"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Incoming Multiplayer Invites */}
          {invites.length > 0 && (
            <div className="space-y-2">
              {invites.map((inv) => {
                const gm = getGameCatalogMeta(inv.gameId);
                return (
                  <div
                    key={inv.inviteId}
                    className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/50 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">
                        {gm.emoji} {inv.fromName} invited you to {gm.name}!
                      </p>
                      <p className="text-[11px] text-emerald-300">Room Code: {inv.roomCode}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void respondToGameInvite(currentUid, inv.inviteId, 'declined')}
                        className="px-2.5 py-1.5 rounded-xl bg-white/10 text-xs text-slate-300"
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAcceptInvite(inv)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-bold"
                      >
                        Join Match
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Join By Room Code + Navigation Tabs */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto touch-pan-x no-scrollbar pb-1">
              {[
                { id: 'games', label: 'Games', icon: Gamepad2 },
                { id: 'leaderboards', label: 'Leaderboard', icon: Crown },
                { id: 'stats', label: 'Stats', icon: History },
                { id: 'profile', label: 'Gaming Profile', icon: User },
                { id: 'groups', label: 'Groups', icon: Shield },
                { id: 'community', label: 'Community', icon: Globe },
                { id: 'tournaments', label: 'Tournament', icon: Trophy },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setHubTab(t.id as HubTab)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 ${
                      hubTab === t.id
                        ? 'bg-emerald-500 text-[#052E1E]'
                        : 'bg-[#182229] text-slate-300 border border-[#2A3942]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {t.label}
                  </button>
                );
              })}
            </div>

            {hubConfig.allowOnlineMultiplayer && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => {
                    setJoinCodeInput(e.target.value.toUpperCase());
                    if (roomError) setRoomError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && joinCodeInput.trim() && !busyRoom) {
                      void handleJoinRoom(joinCodeInput);
                    }
                  }}
                  placeholder="Room Code (e.g. AB12CD)"
                  maxLength={10}
                  aria-label="Enter multiplayer room code"
                  className="bg-[#182229] border border-[#2A3942] rounded-xl px-3 py-2 text-xs text-white placeholder-slate-400 w-44 focus:outline-none focus:border-emerald-400 font-mono tracking-wider"
                />
                <button
                  type="button"
                  disabled={!joinCodeInput.trim() || busyRoom}
                  onClick={() => void handleJoinRoom(joinCodeInput)}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 disabled:opacity-45"
                >
                  {busyRoom ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Joining...</span>
                    </>
                  ) : (
                    'Join'
                  )}
                </button>
              </div>
            )}
          </div>

          {roomError && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300 flex items-center justify-between gap-2">
              <span>{roomError}</span>
              <button
                type="button"
                onClick={() => setRoomError('')}
                className="text-rose-200 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {roomSuccess && (
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{roomSuccess}</span>
            </div>
          )}

          {hubTab === 'games' && (
            <>
              {/* Featured Games Showcase */}
              {!search.trim() && catFilter === 'all' && featuredGamesList.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-white">
                    <span className="flex items-center gap-1.5 text-emerald-400">
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                      <span>Featured Games</span>
                    </span>
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider">
                      Popular Esports Arenas
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {featuredGamesList.map((fg) => (
                      <div
                        key={fg.id}
                        className="relative overflow-hidden p-4 rounded-2xl bg-gradient-to-br from-[#0B132B] via-[#0F1D36] to-[#0A1128] border border-emerald-500/30 shadow-lg flex flex-col justify-between group hover:border-emerald-400 transition"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className="w-12 h-12 rounded-2xl flex items-center justify-center text-3xl shadow-md border border-white/10"
                            style={{
                              background: `linear-gradient(135deg, ${fg.accentFrom}, ${fg.accentTo})`,
                            }}
                          >
                            {fg.emoji}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[9px] font-black uppercase tracking-wider">
                            Featured
                          </span>
                        </div>
                        <div className="mt-3">
                          <h4 className="text-sm font-black text-white group-hover:text-emerald-300 transition">
                            {fg.name}
                          </h4>
                          <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">
                            {fg.tagline}
                          </p>
                        </div>
                        <div className="mt-3 pt-2.5 border-t border-emerald-500/15 flex items-center justify-between">
                          <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
                            <Globe className="w-3 h-3" /> Online 1v1
                          </span>
                          <button
                            type="button"
                            onClick={() => openSetup(fg)}
                            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-black shadow-sm flex items-center gap-1 transition"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>Play</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search Chess, Carrom, Pool, Uno, Ludo, 2048..."
                    className="w-full bg-[#182229] border border-[#2A3942] rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400"
                  />
                </div>
                <div className="flex items-center gap-1 overflow-x-auto">
                  {(['all', 'board', 'cards', 'sports', 'arcade', 'puzzle'] as CatFilter[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCatFilter(c)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold capitalize shrink-0 ${
                        catFilter === c
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                          : 'bg-[#182229] text-slate-400 border border-[#2A3942]'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {enabledGames.map((meta) => {
                  const cfg = hubConfig.games[meta.id];
                  const mpOn =
                    hubConfig.allowOnlineMultiplayer &&
                    cfg?.multiplayerEnabled !== false &&
                    meta.supportsOnlineMultiplayer;
                  return (
                    <button
                      key={meta.id}
                      type="button"
                      onClick={() => openSetup(meta)}
                      className="group p-3.5 rounded-2xl bg-[#182229] hover:bg-[#1E2B33] border border-[#2A3942] hover:border-emerald-400/50 text-left flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="w-10 h-10 rounded-xl flex items-center justify-center text-2xl shadow"
                            style={{
                              background: `linear-gradient(135deg, ${meta.accentFrom}, ${meta.accentTo})`,
                            }}
                          >
                            {meta.emoji}
                          </span>
                          {cfg?.featured && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase">
                              Featured
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-white mt-2.5 group-hover:text-emerald-300 truncate">
                          {meta.name}
                        </h3>
                        <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2 leading-snug">
                          {meta.tagline}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-1 mt-3 pt-2 border-t border-white/5 text-[10px] text-slate-400">
                        <span className="capitalize">{meta.category}</span>
                        {mpOn && (
                          <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                            <Globe className="w-3 h-3" /> Online MP
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {hubTab === 'leaderboards' && (
            <GameLeaderboardProPanel
              currentUid={currentUid}
              currentAvatar={currentAvatar}
              friendUids={friendUids}
              dynamicGames={dynamicGames.map((d) => ({
                id: d.id,
                name: d.name,
                category: d.category,
              }))}
            />
          )}

          {hubTab === 'profile' && (
            <GamingProfileSection
              currentUid={currentUid}
              currentName={currentName}
              currentAvatar={currentAvatar}
              dynamicGames={dynamicGames}
              onOpenTournament={() => setHubTab('tournaments')}
            />
          )}

          {hubTab === 'groups' && (
            <GamingCommunityHub
              currentUid={currentUid}
              currentName={currentName}
              currentAvatar={currentAvatar}
              dynamicGames={dynamicGames}
              initialTab="teams"
              activeTabOverride="teams"
              allowedTabs={['teams']}
            />
          )}

          {hubTab === 'community' && (
            <GamingCommunityHub
              currentUid={currentUid}
              currentName={currentName}
              currentAvatar={currentAvatar}
              dynamicGames={dynamicGames}
              initialInspectUid={inspectPlayerUid}
              initialTab="servers"
              allowedTabs={['servers', 'communities', 'feed']}
            />
          )}

          {hubTab === 'tournaments' && (
            <EsportsSection
              currentUid={currentUid}
              currentName={currentName}
              currentAvatar={currentAvatar}
              isAdmin={isAdmin}
              tournaments={tournaments}
              dynamicGames={dynamicGames}
              allowTournaments={hubConfig.allowTournaments}
              onLaunchMatchRoom={(room) => {
                finishHandledForRoomRef.current = '';
                setMatchResultBanner(null);
                setActiveRoomId(room.roomId);
                setActiveRoom(room);
                setActivePlayMode('online');
                setActiveGameId(room.gameId);
              }}
              onOpenPlayerProfile={(uid) => {
                setInspectPlayerUid(uid);
                setHubTab('profile');
              }}
            />
          )}

          {hubTab === 'stats' && (
            <div className="space-y-4 max-w-2xl mx-auto">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <History className="w-4 h-4 text-emerald-400" /> My Career Stats &amp; History
                </h2>
                <button
                  type="button"
                  disabled={refreshingHub}
                  onClick={() => void handleRefreshHub()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-slate-300 hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingHub ? 'animate-spin text-emerald-400' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
              {statsError && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300 flex items-center justify-between gap-2">
                  <span>{statsError}</span>
                  <button
                    type="button"
                    onClick={() => void handleRefreshHub()}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/20 font-bold text-[11px]"
                  >
                    Retry
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  { label: 'Played', val: myStats?.totalPlayed || 0 },
                  { label: 'Wins', val: myStats?.wins || 0 },
                  { label: 'Best Streak', val: myStats?.bestStreak || 0 },
                  { label: 'Total Points', val: myStats?.points || 0 },
                ].map((box) => (
                  <div key={box.label} className="p-3 rounded-2xl bg-[#182229] border border-[#2A3942] text-center">
                    <p className="text-[11px] text-slate-400">{box.label}</p>
                    <p className="text-xl font-black text-emerald-300 mt-0.5 tabular-nums">
                      <RollingNumber value={box.val} />
                    </p>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl bg-[#182229] border border-[#2A3942] divide-y divide-[#222E35]">
                {loadingStats && myHistory.length === 0 ? (
                  <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                    <span>Loading match history...</span>
                  </div>
                ) : myHistory.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400">
                    No completed matches yet. Play any game to start tracking your stats!
                  </p>
                ) : (
                  myHistory.map((h) => (
                    <div key={h.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-semibold text-white">
                          {h.gameName} ({h.mode})
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {new Date(h.playedAtMs).toLocaleString()}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] tabular-nums ${
                          h.outcome === 'win'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : h.outcome === 'draw'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {h.outcome} · {h.score} pts
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </PullResistanceContainer>
      )}

      {/* Mode & Difficulty Launch Modal (Principle 05 Ease-Out) */}
      <EaseOutPresence
        open={Boolean(setupGame)}
        variant="modal"
        className="fixed inset-0 z-[1180] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      >
        {setupGame && (
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-emerald-500/35 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  className="w-12 h-12 rounded-2xl flex items-center justify-center text-3xl"
                  style={{
                    background: `linear-gradient(135deg, ${setupGame.accentFrom}, ${setupGame.accentTo})`,
                  }}
                >
                  {setupGame.emoji}
                </span>
                <div>
                  <h2 className="text-base font-bold text-white">{setupGame.name}</h2>
                  <p className="text-xs text-slate-400">{setupGame.tagline}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSetupGame(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-[11px] text-emerald-200">
              {setupGame.controlsHint}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-300">Select Mode:</p>
              <div className="grid grid-cols-2 gap-2">
                {setupGame.supportsBot && (
                  <button
                    type="button"
                    onClick={() => setSelectedMode('bot')}
                    className={`min-h-[44px] p-2.5 rounded-xl text-xs font-bold border ${
                      selectedMode === 'bot'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400'
                        : 'bg-[#182229] text-slate-300 border-[#2A3942]'
                    }`}
                  >
                    🤖 Solo vs Bot
                  </button>
                )}
                {!setupGame.supportsBot && (
                  <button
                    type="button"
                    onClick={() => setSelectedMode('solo')}
                    className={`min-h-[44px] p-2.5 rounded-xl text-xs font-bold border ${
                      selectedMode === 'solo'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400'
                        : 'bg-[#182229] text-slate-300 border-[#2A3942]'
                    }`}
                  >
                    ⚡ Solo Arcade
                  </button>
                )}
                {setupGame.supportsPassAndPlay && (
                  <button
                    type="button"
                    onClick={() => setSelectedMode('pass_and_play')}
                    className={`min-h-[44px] p-2.5 rounded-xl text-xs font-bold border ${
                      selectedMode === 'pass_and_play'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400'
                        : 'bg-[#182229] text-slate-300 border-[#2A3942]'
                    }`}
                  >
                    👥 Pass &amp; Play
                  </button>
                )}
                {hubConfig.allowOnlineMultiplayer &&
                  hubConfig.games[setupGame.id]?.multiplayerEnabled !== false &&
                  setupGame.supportsOnlineMultiplayer && (
                    <button
                      type="button"
                      onClick={() => setSelectedMode('online')}
                      className={`min-h-[44px] p-2.5 rounded-xl text-xs font-bold border col-span-2 ${
                        selectedMode === 'online'
                          ? 'bg-sky-500/20 text-sky-300 border-sky-400'
                          : 'bg-[#182229] text-slate-300 border-[#2A3942]'
                      }`}
                    >
                      🌐 Online Multiplayer (Room Code / Fair Matchmaking)
                    </button>
                  )}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-300">Difficulty:</p>
              <div className="grid grid-cols-3 gap-2">
                {(['easy', 'medium', 'hard'] as GameDifficulty[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDifficulty(d)}
                    className={`min-h-[40px] py-2 rounded-xl text-xs font-bold capitalize border ${
                      difficulty === d
                        ? 'bg-amber-400/20 text-amber-300 border-amber-400'
                        : 'bg-[#182229] text-slate-300 border-[#2A3942]'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            {roomError && <p className="text-xs text-rose-400">{roomError}</p>}

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={busyRoom}
                onClick={() => void launchLocalOrOnline()}
                className="w-full min-h-[46px] py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-[#052E1E] font-black text-sm shadow-lg"
              >
                {busyRoom
                  ? 'Creating Room...'
                  : selectedMode === 'online'
                    ? 'Create Multiplayer Room'
                    : 'Play Now'}
              </button>

              {selectedMode === 'online' && (
                <button
                  type="button"
                  disabled={busyRoom}
                  onClick={() => void handleFindFairMatch(setupGame.id, difficulty)}
                  className="w-full min-h-[44px] py-2.5 rounded-2xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-200 font-bold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Swords className="w-4 h-4" /> Find Fair Match (Quick Queue)
                </button>
              )}
            </div>
          </div>
        )}
      </EaseOutPresence>

      </div>
  );
};
