import express from 'express';
import fs from 'fs';
import path from 'path';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAuthorizedAdmin } from './serverBilling.ts';
import { creditGameXpReward } from './serverBank.ts';
import { sanitizeGameAvatar, enrichRowsWithFirestoreAvatars } from './serverGameAvatars.ts';

export type LeaderboardScope = 'global' | 'friends' | 'game';
export type LeaderboardPeriod = 'daily' | 'weekly' | 'monthly' | 'all_time' | 'seasonal';

export interface LeaderboardSeasonRecord {
  id: string;
  name: string;
  startsAtMs: number;
  endsAtMs: number;
  active: boolean;
  top3Snapshot?: Array<{
    rank: number;
    uid: string;
    name: string;
    verifiedXp: number;
    wins: number;
  }>;
  rewardsDistributedAtMs?: number;
}

export interface LeaderboardDisputeRecord {
  id: string;
  reporterUid: string;
  reporterName: string;
  targetUid?: string;
  gameId: string;
  matchId?: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  adminNote?: string;
  createdAtMs: number;
  resolvedAtMs?: number;
  resolvedByUid?: string;
}

export interface LeaderboardSuspiciousFlag {
  id: string;
  uid: string;
  name: string;
  gameId: string;
  reason: string;
  metricValue: number;
  detectedAtMs: number;
}

export interface LeaderboardProConfig {
  enabled: boolean;
  scopes: {
    global: boolean;
    friends: boolean;
    gameWise: boolean;
  };
  rankingPeriods: {
    daily: boolean;
    weekly: boolean;
    monthly: boolean;
    allTime: boolean;
    seasonal: boolean;
  };
  xpRewards: {
    win: number;
    draw: number;
    loss: number;
    tournamentWin: number;
    rank1Bonus: number;
    rank2Bonus: number;
    rank3Bonus: number;
  };
  tournamentRewardsEnabled: boolean;
  rewardDistributionEnabled: boolean;
  suspiciousThresholds: {
    maxWinsPerHour: number;
    maxPointsPerMatch: number;
  };
  activeSeason: LeaderboardSeasonRecord;
  pastSeasons: LeaderboardSeasonRecord[];
  updatedAtMs: number;
  updatedByUid: string;
}

interface LeaderboardProStore {
  config: LeaderboardProConfig;
  disputes: LeaderboardDisputeRecord[];
  distributedRewardKeys: Record<string, number>;
  highestRanks: Record<string, { rank: number; achievedAtMs: number; scope: string }>;
}

interface MinimalGameStats {
  uid: string;
  name: string;
  avatar?: string;
  totalPlayed?: number;
  wins?: number;
  losses?: number;
  draws?: number;
  points?: number;
  bestStreak?: number;
  streak?: number;
  updatedAtMs?: number;
}

interface MinimalGameLbRow {
  uid: string;
  name: string;
  avatar?: string;
  bestScore?: number;
  wins?: number;
  losses?: number;
  draws?: number;
  points?: number;
  updatedAtMs?: number;
}

interface MinimalHistoryRecord {
  id: string;
  gameId: string;
  gameName: string;
  mode: string;
  outcome: 'win' | 'loss' | 'draw';
  score: number;
  pointsAwarded: number;
  opponentName?: string;
  tournamentId?: string;
  playedAtMs: number;
}

interface MinimalTournamentRecord {
  id: string;
  title: string;
  winnerUid?: string;
  status: string;
  completedAtMs?: number;
}

export interface LeaderboardProDeps {
  loadStore: () => {
    stats: Record<string, MinimalGameStats>;
    leaderboards: Record<string, Record<string, MinimalGameLbRow>>;
    history: Record<string, MinimalHistoryRecord[]>;
    tournaments?: Record<string, MinimalTournamentRecord>;
  };
  saveStore?: (store: any) => void;
  extractBearer: (authHeader?: string) => string;
  setNoCache: (res: express.Response) => void;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'leaderboard-pro-store.json');

function makeDefaultConfig(): LeaderboardProConfig {
  const now = Date.now();
  const seasonEnd = now + 30 * 86_400_000;
  return {
    enabled: true,
    scopes: {
      global: true,
      friends: true,
      gameWise: true,
    },
    rankingPeriods: {
      daily: true,
      weekly: true,
      monthly: true,
      allTime: true,
      seasonal: true,
    },
    xpRewards: {
      win: 25,
      draw: 10,
      loss: 5,
      tournamentWin: 150,
      rank1Bonus: 500,
      rank2Bonus: 300,
      rank3Bonus: 150,
    },
    tournamentRewardsEnabled: true,
    rewardDistributionEnabled: true,
    suspiciousThresholds: {
      maxWinsPerHour: 25,
      maxPointsPerMatch: 250,
    },
    activeSeason: {
      id: 'season_1',
      name: 'Season 1 — Genesis',
      startsAtMs: now - 86_400_000,
      endsAtMs: seasonEnd,
      active: true,
    },
    pastSeasons: [],
    updatedAtMs: now,
    updatedByUid: 'system',
  };
}

function loadProStore(): LeaderboardProStore {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<LeaderboardProStore>;
      const def = makeDefaultConfig();
      return {
        config: {
          ...def,
          ...(parsed.config || {}),
          scopes: { ...def.scopes, ...(parsed.config?.scopes || {}) },
          rankingPeriods: { ...def.rankingPeriods, ...(parsed.config?.rankingPeriods || {}) },
          xpRewards: { ...def.xpRewards, ...(parsed.config?.xpRewards || {}) },
          suspiciousThresholds: {
            ...def.suspiciousThresholds,
            ...(parsed.config?.suspiciousThresholds || {}),
          },
          activeSeason: parsed.config?.activeSeason || def.activeSeason,
          pastSeasons: Array.isArray(parsed.config?.pastSeasons) ? parsed.config!.pastSeasons : [],
        },
        disputes: Array.isArray(parsed.disputes) ? parsed.disputes : [],
        distributedRewardKeys:
          parsed.distributedRewardKeys && typeof parsed.distributedRewardKeys === 'object'
            ? parsed.distributedRewardKeys
            : {},
        highestRanks:
          parsed.highestRanks && typeof parsed.highestRanks === 'object' ? parsed.highestRanks : {},
      };
    }
  } catch {
    // Fallback to clean default
  }
  return {
    config: makeDefaultConfig(),
    disputes: [],
    distributedRewardKeys: {},
    highestRanks: {},
  };
}

function saveProStore(proStore: LeaderboardProStore): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(proStore, null, 2), 'utf8');
    fs.renameSync(tmp, STORE_PATH);
  } catch (err) {
    console.error('[LeaderboardPro] Failed to persist store:', err);
  }
}

function computeLevelFromXp(xp: number): number {
  const safe = Math.max(0, Math.floor(xp || 0));
  return Math.max(1, Math.floor(Math.sqrt(safe / 100)) + 1);
}

function getPeriodCutoffMs(period: LeaderboardPeriod, activeSeason: LeaderboardSeasonRecord): number {
  const now = Date.now();
  if (period === 'daily') return now - 86_400_000;
  if (period === 'weekly') return now - 7 * 86_400_000;
  if (period === 'monthly') return now - 30 * 86_400_000;
  if (period === 'seasonal') return activeSeason?.startsAtMs || now - 30 * 86_400_000;
  return 0;
}

export interface ComputedLeaderboardRow {
  rank: number;
  uid: string;
  name: string;
  avatar: string;
  verifiedXp: number;
  points: number;
  level: number;
  wins: number;
  losses: number;
  draws: number;
  played: number;
  bestScore: number;
  bestStreak: number;
  updatedAtMs: number;
}

function buildRowsFromHistory(
  gameStore: ReturnType<LeaderboardProDeps['loadStore']>,
  gameId: string,
  cutoffMs: number,
  endMs?: number
): ComputedLeaderboardRow[] {
  const map = new Map<
    string,
    {
      uid: string;
      name: string;
      avatar: string;
      verifiedXp: number;
      wins: number;
      losses: number;
      draws: number;
      played: number;
      bestScore: number;
      bestStreak: number;
      updatedAtMs: number;
    }
  >();

  for (const [uid, records] of Object.entries(gameStore.history || {})) {
    if (!Array.isArray(records)) continue;
    for (const rec of records) {
      if (rec.playedAtMs < cutoffMs) continue;
      if (endMs && rec.playedAtMs > endMs) continue;
      if (gameId !== 'overall' && rec.gameId !== gameId) continue;

      const base = gameStore.stats[uid];
      let row = map.get(uid);
      if (!row) {
        row = {
          uid,
          name: base?.name || 'Player',
          avatar: sanitizeGameAvatar(base?.avatar),
          verifiedXp: 0,
          wins: 0,
          losses: 0,
          draws: 0,
          played: 0,
          bestScore: 0,
          bestStreak: base?.bestStreak || 0,
          updatedAtMs: rec.playedAtMs,
        };
        map.set(uid, row);
      }
      row.played += 1;
      row.verifiedXp += Math.max(0, Number(rec.pointsAwarded) || 0);
      if (rec.outcome === 'win') row.wins += 1;
      else if (rec.outcome === 'loss') row.losses += 1;
      else row.draws += 1;
      if ((Number(rec.score) || 0) > row.bestScore) row.bestScore = Number(rec.score) || 0;
      if (rec.playedAtMs > row.updatedAtMs) row.updatedAtMs = rec.playedAtMs;
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.verifiedXp - a.verifiedXp || b.wins - a.wins || a.played - b.played)
    .slice(0, 100)
    .map((r, idx) => ({
      rank: idx + 1,
      uid: r.uid,
      name: r.name,
      avatar: r.avatar,
      verifiedXp: Math.round(r.verifiedXp),
      points: Math.round(r.verifiedXp),
      level: computeLevelFromXp(r.verifiedXp),
      wins: r.wins,
      losses: r.losses,
      draws: r.draws,
      played: r.played,
      bestScore: r.bestScore,
      bestStreak: r.bestStreak,
      updatedAtMs: r.updatedAtMs,
    }));
}

function buildAllTimeRows(
  gameStore: ReturnType<LeaderboardProDeps['loadStore']>,
  gameId: string
): ComputedLeaderboardRow[] {
  if (gameId === 'overall') {
    return Object.values(gameStore.stats || {})
      .map((s) => {
        const pts = Math.max(0, Math.round(Number(s.points) || 0));
        return {
          rank: 0,
          uid: s.uid,
          name: s.name || 'Player',
          avatar: sanitizeGameAvatar(s.avatar),
          verifiedXp: pts,
          points: pts,
          level: computeLevelFromXp(pts),
          wins: Math.max(0, Number(s.wins) || 0),
          losses: Math.max(0, Number(s.losses) || 0),
          draws: Math.max(0, Number(s.draws) || 0),
          played: Math.max(0, Number(s.totalPlayed) || 0),
          bestScore: 0,
          bestStreak: Math.max(0, Number(s.bestStreak) || 0),
          updatedAtMs: Number(s.updatedAtMs) || 0,
        };
      })
      .sort((a, b) => b.verifiedXp - a.verifiedXp || b.wins - a.wins)
      .slice(0, 100)
      .map((r, idx) => ({ ...r, rank: idx + 1 }));
  }

  return Object.values(gameStore.leaderboards?.[gameId] || {})
    .map((s) => {
      const parent = gameStore.stats[s.uid];
      const pts = Math.max(0, Math.round(Number(s.points) || 0));
      return {
        rank: 0,
        uid: s.uid,
        name: s.name || parent?.name || 'Player',
        avatar: sanitizeGameAvatar(s.avatar) || sanitizeGameAvatar(parent?.avatar),
        verifiedXp: pts,
        points: pts,
        level: computeLevelFromXp(parent?.points || pts),
        wins: Math.max(0, Number(s.wins) || 0),
        losses: Math.max(0, Number(s.losses) || 0),
        draws: Math.max(0, Number(s.draws) || 0),
        played: Math.max(0, (Number(s.wins) || 0) + (Number(s.losses) || 0) + (Number(s.draws) || 0)),
        bestScore: Math.max(0, Number(s.bestScore) || 0),
        bestStreak: Math.max(0, Number(parent?.bestStreak) || 0),
        updatedAtMs: Number(s.updatedAtMs) || 0,
      };
    })
    .sort((a, b) => b.verifiedXp - a.verifiedXp || b.wins - a.wins || b.bestScore - a.bestScore)
    .slice(0, 100)
    .map((r, idx) => ({ ...r, rank: idx + 1 }));
}

function detectSuspiciousActivity(
  gameStore: ReturnType<LeaderboardProDeps['loadStore']>,
  thresholds: LeaderboardProConfig['suspiciousThresholds']
): LeaderboardSuspiciousFlag[] {
  const flags: LeaderboardSuspiciousFlag[] = [];
  const oneHourAgo = Date.now() - 3_600_000;
  for (const [uid, records] of Object.entries(gameStore.history || {})) {
    if (!Array.isArray(records) || records.length === 0) continue;
    const playerName = gameStore.stats[uid]?.name || uid;
    let winsLastHour = 0;
    for (const rec of records) {
      if (rec.playedAtMs >= oneHourAgo && rec.outcome === 'win') {
        winsLastHour += 1;
      }
      if ((Number(rec.pointsAwarded) || 0) > thresholds.maxPointsPerMatch) {
        flags.push({
          id: `pts_${uid}_${rec.id}`,
          uid,
          name: playerName,
          gameId: rec.gameId,
          reason: `Single match XP exceeded threshold (${rec.pointsAwarded} > ${thresholds.maxPointsPerMatch})`,
          metricValue: rec.pointsAwarded,
          detectedAtMs: rec.playedAtMs,
        });
      }
    }
    if (winsLastHour > thresholds.maxWinsPerHour) {
      flags.push({
        id: `rate_${uid}_${Math.floor(Date.now() / 3_600_000)}`,
        uid,
        name: playerName,
        gameId: 'overall',
        reason: `High win frequency in last hour (${winsLastHour} wins > ${thresholds.maxWinsPerHour})`,
        metricValue: winsLastHour,
        detectedAtMs: Date.now(),
      });
    }
  }
  return flags.sort((a, b) => b.detectedAtMs - a.detectedAtMs).slice(0, 50);
}

export function registerLeaderboardProRoutes(app: express.Application, deps: LeaderboardProDeps): void {
  // === USER: GET LEADERBOARD PRO (GLOBAL / FRIENDS / GAME-WISE / TIME-BASED) ===
  app.get('/api/games/leaderboard-pro', async (req, res) => {
    deps.setNoCache(res);
    try {
      const idToken = deps.extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const scopeRaw = String(req.query.scope || 'global').trim();
      const scope: LeaderboardScope =
        scopeRaw === 'friends' ? 'friends' : scopeRaw === 'game' ? 'game' : 'global';
      const periodRaw = String(req.query.period || 'all_time').trim();
      const period: LeaderboardPeriod =
        periodRaw === 'daily' ||
        periodRaw === 'weekly' ||
        periodRaw === 'monthly' ||
        periodRaw === 'seasonal'
          ? periodRaw
          : 'all_time';
      const gameId = scope === 'game' ? String(req.query.gameId || 'overall').trim() : 'overall';
      const friendUidsRaw = String(req.query.friendUids || '').trim();
      const friendSet = new Set<string>(
        friendUidsRaw
          ? friendUidsRaw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : []
      );
      friendSet.add(authUser.uid);

      const proStore = loadProStore();
      const cfg = proStore.config;

      if (!cfg.enabled) {
        res.json({
          ok: true,
          disabled: true,
          message: 'Leaderboards are currently paused by Admin.',
          rows: [],
          config: {
            enabled: false,
            scopes: cfg.scopes,
            rankingPeriods: cfg.rankingPeriods,
            activeSeason: cfg.activeSeason,
          },
        });
        return;
      }

      const gameStore = deps.loadStore();
      let rows: ComputedLeaderboardRow[];
      if (period === 'all_time') {
        rows = buildAllTimeRows(gameStore, gameId);
      } else {
        const cutoff = getPeriodCutoffMs(period, cfg.activeSeason);
        rows = buildRowsFromHistory(gameStore, gameId, cutoff);
      }

      if (scope === 'friends') {
        rows = rows
          .filter((r) => friendSet.has(r.uid))
          .map((r, idx) => ({ ...r, rank: idx + 1 }));
      }

      rows = await enrichRowsWithFirestoreAvatars(
        rows,
        idToken,
        gameStore.stats,
        deps.saveStore ? () => deps.saveStore?.(gameStore) : undefined
      );

      // Persist highest global rank achieved without altering verified scores
      if (scope === 'global' && period === 'all_time') {
        let changed = false;
        for (const r of rows) {
          const prev = proStore.highestRanks[r.uid];
          if (!prev || r.rank < prev.rank) {
            proStore.highestRanks[r.uid] = {
              rank: r.rank,
              achievedAtMs: Date.now(),
              scope: 'global',
            };
            changed = true;
          }
        }
        if (changed) saveProStore(proStore);
      }

      const myRow = rows.find((r) => r.uid === authUser.uid) || null;
      const myStats = gameStore.stats[authUser.uid] || null;
      const myHistory = (gameStore.history[authUser.uid] || []).slice(0, 12);
      const myTournaments = Object.values(gameStore.tournaments || {}).filter(
        (t) => t.status === 'completed' && t.winnerUid === authUser.uid
      );

      res.json({
        ok: true,
        scope,
        period,
        gameId,
        rows,
        myRank: myRow?.rank || null,
        profile: {
          uid: authUser.uid,
          currentRank: myRow?.rank || null,
          totalGameXp: Math.round(Number(myStats?.points) || 0),
          level: computeLevelFromXp(Number(myStats?.points) || 0),
          totalWins: Math.max(0, Number(myStats?.wins) || 0),
          totalLosses: Math.max(0, Number(myStats?.losses) || 0),
          totalDraws: Math.max(0, Number(myStats?.draws) || 0),
          bestStreak: Math.max(0, Number(myStats?.bestStreak) || 0),
          highestRankAchieved: proStore.highestRanks[authUser.uid]?.rank || myRow?.rank || null,
          tournamentAchievements: myTournaments.map((t) => ({
            id: t.id,
            title: t.title,
            completedAtMs: t.completedAtMs || 0,
          })),
          recentHistory: myHistory,
        },
        config: {
          enabled: cfg.enabled,
          scopes: cfg.scopes,
          rankingPeriods: cfg.rankingPeriods,
          xpRewards: cfg.xpRewards,
          activeSeason: cfg.activeSeason,
        },
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }
  });

  // === USER: SUBMIT MATCH / LEADERBOARD DISPUTE ===
  app.post('/api/games/leaderboard-pro/dispute', async (req, res) => {
    deps.setNoCache(res);
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        gameId?: string;
        matchId?: string;
        targetUid?: string;
        reason?: string;
      };
      const reason = String(body.reason || '').trim().slice(0, 400);
      if (reason.length < 5) {
        res.status(400).json({ ok: false, error: 'Please explain the dispute in at least 5 characters.' });
        return;
      }
      const proStore = loadProStore();
      const record: LeaderboardDisputeRecord = {
        id: `disp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        reporterUid: authUser.uid,
        reporterName: authUser.email?.split('@')[0] || 'Player',
        targetUid: typeof body.targetUid === 'string' ? body.targetUid.trim().slice(0, 80) : undefined,
        gameId: String(body.gameId || 'overall').trim().slice(0, 60),
        matchId: typeof body.matchId === 'string' ? body.matchId.trim().slice(0, 80) : undefined,
        reason,
        status: 'open',
        createdAtMs: Date.now(),
      };
      proStore.disputes.unshift(record);
      proStore.disputes = proStore.disputes.slice(0, 200);
      saveProStore(proStore);
      res.json({ ok: true, dispute: record });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }
  });

  // === ADMIN: GET FULL LEADERBOARD CONTROL OVERVIEW ===
  app.get('/api/games/admin/leaderboard-config', async (req, res) => {
    deps.setNoCache(res);
    try {
      const idToken = deps.extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }

      const proStore = loadProStore();
      const gameStore = deps.loadStore();
      const globalRows = buildAllTimeRows(gameStore, 'overall');
      const enrichedTop3 = await enrichRowsWithFirestoreAvatars(
        globalRows.slice(0, 3),
        idToken,
        gameStore.stats,
        deps.saveStore ? () => deps.saveStore?.(gameStore) : undefined
      );
      const suspiciousFlags = detectSuspiciousActivity(gameStore, proStore.config.suspiciousThresholds);
      const totalMatches = Object.values(gameStore.history || {}).reduce(
        (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
        0
      );

      res.json({
        ok: true,
        config: proStore.config,
        stats: {
          rankedPlayers: globalRows.length,
          totalMatchesRecorded: totalMatches,
          activeDisputes: proStore.disputes.filter((d) => d.status === 'open').length,
          suspiciousAlerts: suspiciousFlags.length,
          rewardsDistributedCount: Object.keys(proStore.distributedRewardKeys).length,
          top3: enrichedTop3,
        },
        disputes: proStore.disputes.slice(0, 100),
        suspiciousFlags,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }
  });

  // === ADMIN: UPDATE LEADERBOARD CONTROL CONFIG ===
  app.put('/api/games/admin/leaderboard-config', async (req, res) => {
    deps.setNoCache(res);
    try {
      const idToken = deps.extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const body = (req.body || {}) as Partial<LeaderboardProConfig>;
      const proStore = loadProStore();
      const cur = proStore.config;
      const clampNum = (v: unknown, fallback: number, max = 50000) => {
        const n = Number(v);
        if (!Number.isFinite(n)) return fallback;
        return Math.max(0, Math.min(max, Math.round(n)));
      };

      proStore.config = {
        ...cur,
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : cur.enabled,
        scopes: {
          global: body.scopes?.global !== undefined ? Boolean(body.scopes.global) : cur.scopes.global,
          friends: body.scopes?.friends !== undefined ? Boolean(body.scopes.friends) : cur.scopes.friends,
          gameWise: body.scopes?.gameWise !== undefined ? Boolean(body.scopes.gameWise) : cur.scopes.gameWise,
        },
        rankingPeriods: {
          daily: body.rankingPeriods?.daily !== undefined ? Boolean(body.rankingPeriods.daily) : cur.rankingPeriods.daily,
          weekly: body.rankingPeriods?.weekly !== undefined ? Boolean(body.rankingPeriods.weekly) : cur.rankingPeriods.weekly,
          monthly: body.rankingPeriods?.monthly !== undefined ? Boolean(body.rankingPeriods.monthly) : cur.rankingPeriods.monthly,
          allTime: body.rankingPeriods?.allTime !== undefined ? Boolean(body.rankingPeriods.allTime) : cur.rankingPeriods.allTime,
          seasonal: body.rankingPeriods?.seasonal !== undefined ? Boolean(body.rankingPeriods.seasonal) : cur.rankingPeriods.seasonal,
        },
        xpRewards: {
          win: clampNum(body.xpRewards?.win, cur.xpRewards.win, 5000),
          draw: clampNum(body.xpRewards?.draw, cur.xpRewards.draw, 5000),
          loss: clampNum(body.xpRewards?.loss, cur.xpRewards.loss, 5000),
          tournamentWin: clampNum(body.xpRewards?.tournamentWin, cur.xpRewards.tournamentWin, 25000),
          rank1Bonus: clampNum(body.xpRewards?.rank1Bonus, cur.xpRewards.rank1Bonus, 50000),
          rank2Bonus: clampNum(body.xpRewards?.rank2Bonus, cur.xpRewards.rank2Bonus, 50000),
          rank3Bonus: clampNum(body.xpRewards?.rank3Bonus, cur.xpRewards.rank3Bonus, 50000),
        },
        tournamentRewardsEnabled:
          body.tournamentRewardsEnabled !== undefined
            ? Boolean(body.tournamentRewardsEnabled)
            : cur.tournamentRewardsEnabled,
        rewardDistributionEnabled:
          body.rewardDistributionEnabled !== undefined
            ? Boolean(body.rewardDistributionEnabled)
            : cur.rewardDistributionEnabled,
        suspiciousThresholds: {
          maxWinsPerHour: Math.max(5, clampNum(body.suspiciousThresholds?.maxWinsPerHour, cur.suspiciousThresholds.maxWinsPerHour, 500)),
          maxPointsPerMatch: Math.max(20, clampNum(body.suspiciousThresholds?.maxPointsPerMatch, cur.suspiciousThresholds.maxPointsPerMatch, 5000)),
        },
        updatedAtMs: Date.now(),
        updatedByUid: authUser.uid,
      };
      saveProStore(proStore);
      res.json({ ok: true, config: proStore.config });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }
  });

  // === ADMIN: START NEW SEASON (ARCHIVE OLD TOP-3 SNAPSHOT) ===
  app.post('/api/games/admin/seasons', async (req, res) => {
    deps.setNoCache(res);
    try {
      const idToken = deps.extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const body = (req.body || {}) as { name?: string; durationDays?: number };
      const seasonName = String(body.name || '').trim().slice(0, 60);
      if (!seasonName) {
        res.status(400).json({ ok: false, error: 'Season name is required.' });
        return;
      }
      const days = Math.max(1, Math.min(365, Math.round(Number(body.durationDays) || 30)));
      const proStore = loadProStore();
      const gameStore = deps.loadStore();
      const seasonalRows = buildRowsFromHistory(
        gameStore,
        'overall',
        proStore.config.activeSeason.startsAtMs
      );
      const archived: LeaderboardSeasonRecord = {
        ...proStore.config.activeSeason,
        active: false,
        top3Snapshot: seasonalRows.slice(0, 3).map((r) => ({
          rank: r.rank,
          uid: r.uid,
          name: r.name,
          verifiedXp: r.verifiedXp,
          wins: r.wins,
        })),
      };
      const now = Date.now();
      const nextSeason: LeaderboardSeasonRecord = {
        id: `season_${now}`,
        name: seasonName,
        startsAtMs: now,
        endsAtMs: now + days * 86_400_000,
        active: true,
      };
      proStore.config.pastSeasons = [archived, ...proStore.config.pastSeasons].slice(0, 20);
      proStore.config.activeSeason = nextSeason;
      proStore.config.updatedAtMs = now;
      proStore.config.updatedByUid = authUser.uid;
      saveProStore(proStore);
      res.json({ ok: true, activeSeason: nextSeason, archived });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }
  });

  // === ADMIN: RESOLVE / DISMISS DISPUTED RESULT ===
  app.post('/api/games/admin/disputes/:disputeId/resolve', async (req, res) => {
    deps.setNoCache(res);
    try {
      const idToken = deps.extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const disputeId = String(req.params.disputeId || '').trim();
      const body = (req.body || {}) as { status?: 'resolved' | 'dismissed'; adminNote?: string };
      const proStore = loadProStore();
      const disp = proStore.disputes.find((d) => d.id === disputeId);
      if (!disp) {
        res.status(404).json({ ok: false, error: 'Dispute not found.' });
        return;
      }
      disp.status = body.status === 'dismissed' ? 'dismissed' : 'resolved';
      disp.adminNote = typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0, 280) : undefined;
      disp.resolvedAtMs = Date.now();
      disp.resolvedByUid = authUser.uid;
      saveProStore(proStore);
      res.json({ ok: true, dispute: disp });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }
  });

  // === ADMIN: DISTRIBUTE TOP-3 SEASON REWARDS (IDEMPOTENT, NO DUPLICATE CLAIMS) ===
  app.post('/api/games/admin/distribute-rewards', async (req, res) => {
    deps.setNoCache(res);
    try {
      const idToken = deps.extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const proStore = loadProStore();
      if (!proStore.config.rewardDistributionEnabled) {
        res.status(400).json({ ok: false, error: 'Reward distribution is disabled in settings.' });
        return;
      }
      const season = proStore.config.activeSeason;
      const gameStore = deps.loadStore();
      const top3 = buildAllTimeRows(gameStore, 'overall').slice(0, 3);
      const bonuses = [
        proStore.config.xpRewards.rank1Bonus,
        proStore.config.xpRewards.rank2Bonus,
        proStore.config.xpRewards.rank3Bonus,
      ];
      const awarded: Array<{ rank: number; uid: string; name: string; xp: number; status: string }> = [];

      for (let i = 0; i < top3.length; i += 1) {
        const player = top3[i];
        const xp = Math.max(0, Math.round(bonuses[i] || 0));
        if (xp <= 0) continue;
        const rewardKey = `lb_reward_${season.id}_rank${i + 1}_${player.uid}`;
        if (proStore.distributedRewardKeys[rewardKey]) {
          awarded.push({ rank: i + 1, uid: player.uid, name: player.name, xp: 0, status: 'already_claimed' });
          continue;
        }
        try {
          await creditGameXpReward({
            uid: player.uid,
            playerName: player.name,
            xpAmount: xp,
            isTournament: true,
            sourceKey: rewardKey,
            description: `${season.name} Rank #${i + 1} Leaderboard Bonus`,
            idToken,
          });
          proStore.distributedRewardKeys[rewardKey] = Date.now();
          awarded.push({ rank: i + 1, uid: player.uid, name: player.name, xp, status: 'credited' });
        } catch (err) {
          awarded.push({
            rank: i + 1,
            uid: player.uid,
            name: player.name,
            xp: 0,
            status: err instanceof Error ? err.message : 'failed',
          });
        }
      }

      season.rewardsDistributedAtMs = Date.now();
      saveProStore(proStore);
      res.json({ ok: true, seasonId: season.id, awarded });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }
  });
}
