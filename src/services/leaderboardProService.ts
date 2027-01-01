import { apiFetch, parseApiJson } from './apiClient';

export type LbProScope = 'global' | 'friends' | 'game';
export type LbProPeriod = 'daily' | 'weekly' | 'monthly' | 'all_time' | 'seasonal';

export interface LbProRow {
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

export interface LbProProfileSummary {
  uid: string;
  currentRank: number | null;
  totalGameXp: number;
  level: number;
  totalWins: number;
  totalLosses: number;
  totalDraws: number;
  bestStreak: number;
  highestRankAchieved: number | null;
  tournamentAchievements: Array<{ id: string; title: string; completedAtMs: number }>;
  recentHistory: Array<{
    id: string;
    gameId: string;
    gameName: string;
    outcome: 'win' | 'loss' | 'draw';
    score: number;
    pointsAwarded: number;
    playedAtMs: number;
  }>;
}

export interface LbProSeason {
  id: string;
  name: string;
  startsAtMs: number;
  endsAtMs: number;
  active: boolean;
  top3Snapshot?: Array<{ rank: number; uid: string; name: string; verifiedXp: number; wins: number }>;
  rewardsDistributedAtMs?: number;
}

export interface LbProConfig {
  enabled: boolean;
  scopes: { global: boolean; friends: boolean; gameWise: boolean };
  rankingPeriods: { daily: boolean; weekly: boolean; monthly: boolean; allTime: boolean; seasonal: boolean };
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
  suspiciousThresholds: { maxWinsPerHour: number; maxPointsPerMatch: number };
  activeSeason: LbProSeason;
  pastSeasons: LbProSeason[];
  updatedAtMs?: number;
}

export interface LbProAdminOverview {
  ok: boolean;
  config: LbProConfig;
  stats: {
    rankedPlayers: number;
    totalMatchesRecorded: number;
    activeDisputes: number;
    suspiciousAlerts: number;
    rewardsDistributedCount: number;
    top3: LbProRow[];
  };
  disputes: Array<{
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
  }>;
  suspiciousFlags: Array<{
    id: string;
    uid: string;
    name: string;
    gameId: string;
    reason: string;
    metricValue: number;
    detectedAtMs: number;
  }>;
}

export async function fetchLeaderboardPro(params: {
  scope: LbProScope;
  period: LbProPeriod;
  gameId?: string;
  friendUids?: string[];
}): Promise<{
  ok: boolean;
  disabled?: boolean;
  message?: string;
  rows: LbProRow[];
  myRank: number | null;
  profile?: LbProProfileSummary;
  config?: Partial<LbProConfig>;
}> {
  const q = new URLSearchParams();
  q.set('scope', params.scope);
  q.set('period', params.period);
  if (params.gameId) q.set('gameId', params.gameId);
  if (params.friendUids && params.friendUids.length > 0) {
    q.set('friendUids', params.friendUids.join(','));
  }
  const res = await apiFetch(`/api/games/leaderboard-pro?${q.toString()}`, {
    withAuth: true,
    cache: 'no-store',
  });
  return parseApiJson(res, 'Unable to load Game Leaderboard Pro.');
}

export async function submitLeaderboardDispute(payload: {
  gameId: string;
  matchId?: string;
  targetUid?: string;
  reason: string;
}): Promise<{ ok: boolean }> {
  const res = await apiFetch('/api/games/leaderboard-pro/dispute', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiJson(res, 'Unable to submit dispute.');
}

export async function fetchLeaderboardAdminOverview(): Promise<LbProAdminOverview> {
  const res = await apiFetch('/api/games/admin/leaderboard-config', {
    withAuth: true,
    cache: 'no-store',
  });
  return parseApiJson<LbProAdminOverview>(res, 'Unable to load leaderboard admin overview.');
}

export async function saveLeaderboardAdminConfig(
  patch: Partial<LbProConfig>
): Promise<{ ok: boolean; config: LbProConfig }> {
  const res = await apiFetch('/api/games/admin/leaderboard-config', {
    method: 'PUT',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseApiJson(res, 'Unable to save leaderboard settings.');
}

export async function startNewLeaderboardSeason(payload: {
  name: string;
  durationDays: number;
}): Promise<{ ok: boolean; activeSeason: LbProSeason }> {
  const res = await apiFetch('/api/games/admin/seasons', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiJson(res, 'Unable to start new season.');
}

export async function resolveLeaderboardDisputeAdmin(
  disputeId: string,
  status: 'resolved' | 'dismissed',
  adminNote?: string
): Promise<{ ok: boolean }> {
  const res = await apiFetch(`/api/games/admin/disputes/${encodeURIComponent(disputeId)}/resolve`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, adminNote }),
  });
  return parseApiJson(res, 'Unable to resolve dispute.');
}

export async function distributeLeaderboardRewardsAdmin(): Promise<{
  ok: boolean;
  awarded: Array<{ rank: number; uid: string; name: string; xp: number; status: string }>;
}> {
  const res = await apiFetch('/api/games/admin/distribute-rewards', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  return parseApiJson(res, 'Unable to distribute leaderboard rewards.');
}
