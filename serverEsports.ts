import crypto from 'node:crypto';
import type express from 'express';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAuthorizedAdmin, resolveUserPlanId } from './serverBilling.ts';
import { creditGameXpReward } from './serverBank.ts';
import { sanitizeGameAvatar } from './serverGameAvatars.ts';

export type EsportsGameMode = 'solo' | 'duo' | 'trio' | 'squad';
export type EsportsTeamSize = 1 | 2 | 3 | 4;

export interface EsportsScoringRules {
  killPoints: number;
  placementPoints: Record<string, number>;
  survivalPointsPerMin: number;
  bonusPoints: number;
}

export interface EsportsTeamParticipant {
  teamId: string;
  teamName: string;
  teamTag?: string;
  captainUid: string;
  memberUids: string[];
  members: Array<{ uid: string; name: string; avatar?: string; joinedAtMs: number }>;
  groupId?: string;
  groupName?: string;
  seed?: number;
  totalXp: number;
  kills: number;
  placementSum: number;
  survivalMinutes: number;
  bonusPoints: number;
  eliminatedInRound?: number;
  qualifiedRoundIndex?: number;
  finalRank?: number;
  createdAtMs: number;
}

export interface EsportsRoundMatchResult {
  resultId: string;
  roundIndex: number;
  groupId: string;
  participantId: string;
  participantName: string;
  isTeam: boolean;
  memberUids: string[];
  kills: number;
  placement: number;
  survivalMinutes: number;
  bonusPoints: number;
  calculatedXp: number;
  source: 'official_game_api' | 'admin_manual' | 'player_submission';
  verificationStatus: 'pending_verification' | 'verified' | 'disputed' | 'corrected';
  roomId?: string;
  disputeNote?: string;
  disputeByUid?: string;
  submittedByUid: string;
  verifiedByUid?: string;
  verifiedAtMs?: number;
  createdAtMs: number;
}

export interface EsportsRoundGroup {
  groupId: string;
  groupName: string;
  roundIndex: number;
  roundLabel: string;
  participantIds: string[];
  status: 'pending' | 'live' | 'verifying' | 'completed';
  roomId?: string;
  roomCode?: string;
  results: Record<string, EsportsRoundMatchResult>;
  qualifiedIds: string[];
  eliminatedIds: string[];
}

export interface EsportsRoundConfig {
  roundIndex: number;
  label: string;
  isSemiFinal?: boolean;
  isFinal?: boolean;
  groupsCount: number;
  advanceCount: number;
  status: 'pending' | 'live' | 'verifying' | 'completed';
  groups: EsportsRoundGroup[];
  startedAtMs?: number;
  completedAtMs?: number;
}

export interface EsportsStandingRow {
  participantId: string;
  name: string;
  avatar?: string;
  isTeam: boolean;
  memberUids: string[];
  totalXp: number;
  kills: number;
  bestPlacement: number;
  survivalMinutes: number;
  bonusPoints: number;
  wins: number;
  qualified: boolean;
  eliminated: boolean;
  rank: number;
  groupName?: string;
}

export interface EsportsDisputeRecord {
  disputeId: string;
  roundIndex: number;
  groupId: string;
  participantId: string;
  participantName: string;
  reason: string;
  submittedByUid: string;
  submittedByName?: string;
  status: 'open' | 'resolved' | 'rejected';
  resolutionNote?: string;
  resolvedByUid?: string;
  createdAtMs: number;
  resolvedAtMs?: number;
}

export interface EsportsRewardPayout {
  payoutId: string;
  tournamentId: string;
  tournamentTitle: string;
  rank: number;
  recipientUid: string;
  recipientName: string;
  nexusAccountId?: string;
  teamId?: string;
  teamName?: string;
  rewardType?: 'xp' | 'money' | 'both';
  pointsAwarded: number;
  moneyAwarded?: number;
  moneyCurrency?: string;
  rewardTitle: string;
  status: 'pending' | 'credited' | 'issued_manual';
  transactionId?: string;
  issuedByUid: string;
  issuedAtMs: number;
}

export interface EsportsStoreContext {
  loadStore: () => any;
  saveStore: (store: any) => void;
  mirrorRtdb: (relPath: string, method: 'PUT' | 'PATCH' | 'DELETE', payload: unknown, idToken?: string) => Promise<void>;
  extractBearer: (authHeader?: string) => string;
  setNoCache: (res: express.Response) => void;
  generateRoomCode: (existing: Record<string, string>) => string;
  isValidGameId: (gameId: string, store: any) => boolean;
  getGameName: (gameId: string, store: any) => string;
  validGameIds: Set<string>;
  buildSeededRounds: (tournament: any, statsMap: Record<string, any>) => any[][];
  advanceTournamentWinner: (tournament: any, matchId: string, winnerUid: string, resolvedByUid?: string) => void;
}

export const DEFAULT_SCORING_RULES: EsportsScoringRules = {
  killPoints: 2,
  placementPoints: {
    '1': 15,
    '2': 10,
    '3': 7,
    '4': 5,
    '5': 3,
    '6': 2,
    '7': 1,
    '8': 1,
  },
  survivalPointsPerMin: 1,
  bonusPoints: 0,
};

export function resolveTeamSizeForMode(mode: EsportsGameMode, customSize?: unknown): EsportsTeamSize {
  if (mode === 'solo') return 1;
  if (mode === 'duo') return 2;
  if (mode === 'trio') return 3;
  if (mode === 'squad') return 4;
  const n = Number(customSize);
  if (n === 2 || n === 3 || n === 4) return n;
  return 1;
}

export function getIntegrationCapability(gameId: string, validGameIds: Set<string>, store: any) {
  const isBuiltin = validGameIds.has(gameId);
  if (isBuiltin) {
    return {
      supportsOfficialResultApi: true,
      supportsSpectatorRoom: true,
      integrationLabel: 'Official Nexus Online Room API (Auto-Verified Results & Live Spectator)',
    };
  }
  const dyn = store.dynamicGames?.[gameId];
  return {
    supportsOfficialResultApi: false,
    supportsSpectatorRoom: false,
    integrationLabel: dyn
      ? 'HTML5 / Custom Game (Manual Admin Verification — Live Spectating Unsupported)'
      : 'External Game (Manual Verification — Live Spectating Unsupported)',
  };
}

export function calculateParticipantXp(
  kills: number,
  placement: number,
  survivalMinutes: number,
  bonusPoints: number,
  rules: EsportsScoringRules
): number {
  const safeKills = Math.max(0, Math.round(Number(kills) || 0));
  const safePlacement = Math.max(1, Math.round(Number(placement) || 99));
  const safeSurvival = Math.max(0, Number(survivalMinutes) || 0);
  const safeBonus = Math.max(0, Math.round(Number(bonusPoints) || 0));

  const killXp = safeKills * (Number(rules.killPoints) || 0);
  const placeXp = Number(rules.placementPoints?.[String(safePlacement)] || 0);
  const survXp = Math.round(safeSurvival * (Number(rules.survivalPointsPerMin) || 0));
  return Math.max(0, Math.round(killXp + placeXp + survXp + safeBonus));
}

function getRoundLabel(roundIndex: number, totalRounds: number): {
  label: string;
  isSemiFinal: boolean;
  isFinal: boolean;
} {
  if (totalRounds <= 1 || roundIndex === totalRounds - 1) {
    return { label: 'Grand Final', isSemiFinal: false, isFinal: true };
  }
  if (totalRounds >= 2 && roundIndex === totalRounds - 2) {
    return { label: 'Semi-Final', isSemiFinal: true, isFinal: false };
  }
  if (totalRounds >= 3 && roundIndex === totalRounds - 3) {
    return { label: 'Quarter-Final', isSemiFinal: false, isFinal: false };
  }
  return { label: `Round ${roundIndex + 1} — Qualifiers`, isSemiFinal: false, isFinal: false };
}

function shuffleWithCrypto<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function distributeIntoGroups(
  participantIds: string[],
  roundIndex: number,
  roundLabel: string,
  desiredGroupsCount: number,
  teamMap: Record<string, EsportsTeamParticipant>,
  partMap: Record<string, any>
): EsportsRoundGroup[] {
  const count = participantIds.length;
  const groupCount = Math.max(1, Math.min(desiredGroupsCount, Math.max(1, Math.floor(count / 2))));
  // Sort by seed/points if present, then apply balanced snake draft with randomized tiering
  const shuffled = shuffleWithCrypto(participantIds);
  const groups: EsportsRoundGroup[] = [];
  for (let g = 0; g < groupCount; g++) {
    const letter = String.fromCharCode(65 + (g % 26));
    const groupId = `grp_r${roundIndex}_${g}`;
    groups.push({
      groupId,
      groupName: groupCount === 1 && roundLabel === 'Grand Final' ? 'Grand Final Lobby' : `${roundLabel} · Group ${letter}`,
      roundIndex,
      roundLabel,
      participantIds: [],
      status: 'live',
      results: {},
      qualifiedIds: [],
      eliminatedIds: [],
    });
  }

  shuffled.forEach((pid, idx) => {
    const gIdx = idx % groupCount;
    const grp = groups[gIdx];
    grp.participantIds.push(pid);
    if (teamMap[pid]) {
      teamMap[pid].groupId = grp.groupId;
      teamMap[pid].groupName = grp.groupName;
    }
    if (partMap[pid]) {
      partMap[pid].groupId = grp.groupId;
      partMap[pid].groupName = grp.groupName;
    }
  });

  return groups;
}

export function rebuildTournamentStandings(trn: any): EsportsStandingRow[] {
  const isTeamMode = (trn.mode || 'solo') !== 'solo';
  const suspended = trn.suspendedUids || {};
  const rounds: EsportsRoundConfig[] = trn.esportsRounds || [];

  const totals = new Map<
    string,
    {
      participantId: string;
      name: string;
      avatar?: string;
      isTeam: boolean;
      memberUids: string[];
      totalXp: number;
      kills: number;
      bestPlacement: number;
      survivalMinutes: number;
      bonusPoints: number;
      wins: number;
      qualified: boolean;
      eliminated: boolean;
      groupName?: string;
    }
  >();

  if (isTeamMode) {
    Object.values((trn.teams || {}) as Record<string, EsportsTeamParticipant>).forEach((team) => {
      if (team.memberUids.every((u) => Boolean(suspended[u]))) return;
      totals.set(team.teamId, {
        participantId: team.teamId,
        name: team.teamTag ? `[${team.teamTag}] ${team.teamName}` : team.teamName,
        avatar: team.members?.[0]?.avatar,
        isTeam: true,
        memberUids: team.memberUids,
        totalXp: 0,
        kills: 0,
        bestPlacement: 999,
        survivalMinutes: 0,
        bonusPoints: 0,
        wins: 0,
        qualified: false,
        eliminated: typeof team.eliminatedInRound === 'number',
        groupName: team.groupName,
      });
    });
  } else {
    Object.values((trn.participants || {}) as Record<string, any>).forEach((p) => {
      if (suspended[p.uid]) return;
      totals.set(p.uid, {
        participantId: p.uid,
        name: p.name,
        avatar: p.avatar,
        isTeam: false,
        memberUids: [p.uid],
        totalXp: 0,
        kills: 0,
        bestPlacement: 999,
        survivalMinutes: 0,
        bonusPoints: 0,
        wins: 0,
        qualified: false,
        eliminated: Boolean(p.eliminatedInRound !== undefined),
        groupName: p.groupName,
      });
    });
  }

  for (const round of rounds) {
    for (const grp of round.groups || []) {
      for (const pid of grp.participantIds || []) {
        const entry = totals.get(pid);
        if (entry && grp.groupName) {
          entry.groupName = grp.groupName;
        }
      }
      for (const res of Object.values(grp.results || {})) {
        if (res.verificationStatus !== 'verified' && res.verificationStatus !== 'corrected') {
          continue;
        }
        const entry = totals.get(res.participantId);
        if (!entry) continue;
        entry.totalXp += Number(res.calculatedXp) || 0;
        entry.kills += Number(res.kills) || 0;
        entry.survivalMinutes += Number(res.survivalMinutes) || 0;
        entry.bonusPoints += Number(res.bonusPoints) || 0;
        if (res.placement > 0 && res.placement < entry.bestPlacement) {
          entry.bestPlacement = res.placement;
        }
        if (res.placement === 1) {
          entry.wins += 1;
        }
      }
      for (const qId of grp.qualifiedIds || []) {
        const entry = totals.get(qId);
        if (entry) entry.qualified = true;
      }
      for (const eId of grp.eliminatedIds || []) {
        const entry = totals.get(eId);
        if (entry) {
          entry.eliminated = true;
          entry.qualified = false;
        }
      }
    }
  }

  const rows: EsportsStandingRow[] = Array.from(totals.values())
    .sort((a, b) => {
      if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
      if (b.totalXp !== a.totalXp) return b.totalXp - a.totalXp;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.kills !== a.kills) return b.kills - a.kills;
      return a.bestPlacement - b.bestPlacement;
    })
    .map((r, idx) => ({
      ...r,
      bestPlacement: r.bestPlacement === 999 ? 0 : r.bestPlacement,
      rank: idx + 1,
    }));

  // Sync aggregate stats back onto teams map
  if (isTeamMode && trn.teams) {
    for (const row of rows) {
      const t = trn.teams[row.participantId];
      if (t) {
        t.totalXp = row.totalXp;
        t.kills = row.kills;
        t.survivalMinutes = row.survivalMinutes;
        t.bonusPoints = row.bonusPoints;
        t.finalRank = row.rank;
      }
    }
  }

  trn.standings = rows;
  return rows;
}

export function autoFormMissingTeams(trn: any): void {
  const mode: EsportsGameMode = trn.mode || 'solo';
  if (mode === 'solo') return;
  const teamSize = resolveTeamSizeForMode(mode, trn.teamSize);
  if (!trn.teams) trn.teams = {};
  const suspended = trn.suspendedUids || {};

  const assignedUids = new Set<string>();
  Object.values(trn.teams as Record<string, EsportsTeamParticipant>).forEach((t) => {
    t.memberUids.forEach((u) => assignedUids.add(u));
  });

  const unassigned = Object.values((trn.participants || {}) as Record<string, any>).filter(
    (p) => !suspended[p.uid] && !assignedUids.has(p.uid)
  );

  // Fill any existing incomplete teams first, then create new balanced teams
  const incompleteTeams = Object.values(trn.teams as Record<string, EsportsTeamParticipant>).filter(
    (t) => t.memberUids.length < teamSize
  );

  for (const player of unassigned) {
    const openTeam = incompleteTeams.find((t) => t.memberUids.length < teamSize);
    if (openTeam) {
      openTeam.memberUids.push(player.uid);
      openTeam.members.push({
        uid: player.uid,
        name: player.name,
        avatar: player.avatar,
        joinedAtMs: player.joinedAtMs,
      });
      player.teamId = openTeam.teamId;
      player.teamName = openTeam.teamName;
    } else {
      const now = Date.now();
      const teamNum = Object.keys(trn.teams).length + 1;
      const teamId = `tm_${now}_${crypto.randomBytes(2).toString('hex')}`;
      const newTeam: EsportsTeamParticipant = {
        teamId,
        teamName: `Squad #${teamNum}`,
        teamTag: `SQ${teamNum}`,
        captainUid: player.uid,
        memberUids: [player.uid],
        members: [
          {
            uid: player.uid,
            name: player.name,
            avatar: player.avatar,
            joinedAtMs: player.joinedAtMs,
          },
        ],
        totalXp: 0,
        kills: 0,
        placementSum: 0,
        survivalMinutes: 0,
        bonusPoints: 0,
        createdAtMs: now,
      };
      trn.teams[teamId] = newTeam;
      incompleteTeams.push(newTeam);
      player.teamId = teamId;
      player.teamName = newTeam.teamName;
    }
  }
}

export function onTournamentRoomFinished(
  store: any,
  room: any,
  idToken?: string,
  mirrorRtdb?: EsportsStoreContext['mirrorRtdb']
): void {
  if (!room?.tournamentId || !store.tournaments?.[room.tournamentId]) return;
  const trn = store.tournaments[room.tournamentId];
  if (room.tournamentMatchId) {
    // Update esports group result if matching groupId exists
    const rounds: EsportsRoundConfig[] = trn.esportsRounds || [];
    for (const r of rounds) {
      const grp = (r.groups || []).find(
        (g) => g.groupId === room.tournamentMatchId || g.roomId === room.roomId
      );
      if (grp) {
        const rules: EsportsScoringRules = trn.scoringRules || DEFAULT_SCORING_RULES;
        const players = Object.values((room.players || {}) as Record<string, any>).sort(
          (a, b) => (b.score || 0) - (a.score || 0)
        );
        const now = Date.now();
        const durMin = room.startedAtMs
          ? Math.max(1, Math.round((now - room.startedAtMs) / 60000))
          : 1;
        players.forEach((p, idx) => {
          const isWin = room.winnerUid === p.uid;
          const placement = isWin ? 1 : idx + 1;
          const kills = isWin ? 1 : 0;
          const pid = trn.participants?.[p.uid]?.teamId || p.uid;
          const pName = trn.teams?.[pid]?.teamName || p.name;
          const calcXp = calculateParticipantXp(kills, placement, durMin, 0, rules);
          grp.results[pid] = {
            resultId: `res_${now}_${pid.slice(-4)}`,
            roundIndex: r.roundIndex,
            groupId: grp.groupId,
            participantId: pid,
            participantName: pName,
            isTeam: Boolean(trn.teams?.[pid]),
            memberUids: trn.teams?.[pid]?.memberUids || [p.uid],
            kills,
            placement,
            survivalMinutes: durMin,
            bonusPoints: 0,
            calculatedXp: calcXp,
            source: 'official_game_api',
            verificationStatus: 'verified',
            roomId: room.roomId,
            submittedByUid: 'system_game_engine',
            verifiedByUid: 'system_game_engine',
            verifiedAtMs: now,
            createdAtMs: now,
          };
        });
        grp.status = 'verifying';
        rebuildTournamentStandings(trn);
        trn.updatedAtMs = now;
        if (mirrorRtdb) {
          void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
        }
        break;
      }
    }
  }
}

export function registerEsportsRoutes(app: express.Application, ctx: EsportsStoreContext): void {
  const {
    loadStore,
    saveStore,
    mirrorRtdb,
    extractBearer,
    setNoCache,
    generateRoomCode,
    isValidGameId,
    buildSeededRounds,
    advanceTournamentWinner,
    validGameIds,
  } = ctx;

  // === LIST TOURNAMENTS ===
  app.get('/api/games/tournaments', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      const store = loadStore();
      const tournaments = Object.values(store.tournaments || {})
        .filter((t: any) => isAdmin || t.status !== 'draft' || t.createdByUid === authUser.uid)
        .sort((a: any, b: any) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      res.json({ ok: true, tournaments });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === REWARD LEDGER HISTORY ===
  app.get('/api/games/tournaments/rewards/history', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      const store = loadStore();
      const allRewards: EsportsRewardPayout[] = store.rewardLedger || [];
      const rewards = isAdmin
        ? allRewards
        : allRewards.filter((r) => r.recipientUid === authUser.uid);
      res.json({ ok: true, rewards });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === CREATE ESPORTS TOURNAMENT ===
  app.post('/api/games/tournaments', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      const body = (req.body || {}) as Record<string, unknown>;
      const title = String(body.title || '').trim().slice(0, 120);
      const gameId = String(body.gameId || '').trim();
      const store = loadStore();
      if (!title || !isValidGameId(gameId, store)) {
        res.status(400).json({ ok: false, error: 'Valid tournament title and active game are required.' });
        return;
      }

      const reqRaw = String(body.entryRequirement || 'none');
      const entryRequirement =
        reqRaw === 'min_points' || reqRaw === 'paid_or_vip' || reqRaw === 'vip_only' ? reqRaw : 'none';
      if ((entryRequirement === 'vip_only' || entryRequirement === 'paid_or_vip') && !isAdmin) {
        const plan = await resolveUserPlanId(authUser.uid, authUser.email, idToken);
        if (entryRequirement === 'vip_only' && plan !== 'vip') {
          res.status(403).json({ ok: false, error: 'Creating a VIP-only tournament requires VIP plan or Admin status.' });
          return;
        }
      }

      const modeRaw = String(body.mode || 'solo').toLowerCase();
      const mode: EsportsGameMode =
        modeRaw === 'duo' || modeRaw === 'trio' || modeRaw === 'squad' ? modeRaw : 'solo';
      const teamSize = resolveTeamSizeForMode(mode, body.teamSize);
      const maxPlayers = Math.max(2, Math.min(256, Math.round(Number(body.maxPlayers) || 16)));
      const maxTeams =
        mode === 'solo'
          ? maxPlayers
          : Math.max(2, Math.min(128, Math.round(Number(body.maxTeams) || Math.ceil(maxPlayers / teamSize))));
      const totalRounds = Math.max(1, Math.min(12, Math.round(Number(body.totalRounds) || 3)));
      const qualifyPerRound = Math.max(1, Math.min(64, Math.round(Number(body.qualifyPerRound) || 4)));

      const rawScoring = (body.scoringRules || {}) as Partial<EsportsScoringRules>;
      const scoringRules: EsportsScoringRules = {
        killPoints: Math.max(0, Math.min(100, Number(rawScoring.killPoints ?? DEFAULT_SCORING_RULES.killPoints))),
        placementPoints:
          rawScoring.placementPoints && typeof rawScoring.placementPoints === 'object'
            ? rawScoring.placementPoints
            : { ...DEFAULT_SCORING_RULES.placementPoints },
        survivalPointsPerMin: Math.max(
          0,
          Math.min(50, Number(rawScoring.survivalPointsPerMin ?? DEFAULT_SCORING_RULES.survivalPointsPerMin))
        ),
        bonusPoints: Math.max(0, Math.min(500, Number(rawScoring.bonusPoints ?? 0))),
      };

      const visibility: 'public' | 'private' = body.visibility === 'private' ? 'private' : 'public';
      const joinCode =
        visibility === 'private'
          ? typeof body.joinCode === 'string' && body.joinCode.trim()
            ? body.joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
            : crypto.randomBytes(3).toString('hex').toUpperCase()
          : undefined;

      const creatorName =
        typeof body.createdByName === 'string' && body.createdByName.trim()
          ? body.createdByName.trim().slice(0, 48)
          : authUser.email?.split('@')[0] || 'Organizer';
      const creatorAvatar =
        sanitizeGameAvatar(body.creatorAvatar) ||
        sanitizeGameAvatar(store.stats[authUser.uid]?.avatar);

      const requestedStatus = String(body.status || 'open');
      const initialStatus = isAdmin && requestedStatus === 'draft' ? 'draft' : 'open';
      const now = Date.now();
      const id = `trn_${now}_${crypto.randomBytes(2).toString('hex')}`;
      const integrationInfo = getIntegrationCapability(gameId, validGameIds, store);

      const prizePoolPts = Math.max(0, Math.min(1000000, Math.round(Number(body.prizePoolPts) || 250)));
      const prizeBreakdown = Array.isArray(body.prizeBreakdown) && body.prizeBreakdown.length > 0
        ? body.prizeBreakdown.slice(0, 10).map((b: any, i: number) => ({
            rank: Number(b.rank) || i + 1,
            label: String(b.label || `Rank #${i + 1}`).slice(0, 60),
            points: Math.max(0, Math.round(Number(b.points) || 0)),
          }))
        : [
            { rank: 1, label: '1st Place Champion', points: Math.round(prizePoolPts * 0.6) },
            { rank: 2, label: '2nd Place Runner-Up', points: Math.round(prizePoolPts * 0.25) },
            { rank: 3, label: '3rd Place Podium', points: Math.round(prizePoolPts * 0.15) },
          ];

      const autoJoinCreator = !isAdmin && body.autoJoinCreator !== false;
      const participants: Record<string, any> = {};
      if (autoJoinCreator) {
        participants[authUser.uid] = {
          uid: authUser.uid,
          name: creatorName,
          avatar: creatorAvatar,
          pointsAtJoin: store.stats[authUser.uid]?.points ?? 0,
          joinedAtMs: now,
        };
      }

      const tournament = {
        id,
        title,
        description: String(body.description || '').trim().slice(0, 1000),
        rulesText: String(body.rulesText || '').trim().slice(0, 5000),
        gameId,
        bannerUrl: typeof body.bannerUrl === 'string' ? body.bannerUrl.slice(0, 65536) : '',
        status: initialStatus,
        visibility,
        joinCode,
        entryRequirement,
        minPoints: Math.max(0, Math.min(50000, Number(body.minPoints) || 0)),
        entryFeePts: Math.max(0, Math.min(100000, Math.round(Number(body.entryFeePts) || 0))),
        maxPlayers,
        mode,
        teamSize,
        prizeLabel: String(body.prizeLabel || `Champion Crown + ${prizePoolPts} pts`).trim().slice(0, 160),
        prizePoolPts,
        rewardType: body.rewardType === 'money' || body.rewardType === 'both' ? body.rewardType : 'xp',
        moneyPrizeAmount: Math.max(0, Math.round(Number(body.moneyPrizeAmount) || 0)),
        moneyCurrency: String(body.moneyCurrency || 'USD').slice(0, 10),
        isOfficialAdmin: Boolean(isAdmin && body.isOfficialAdmin),
        tournamentChatEnabled: body.tournamentChatEnabled !== false,
        prizeBreakdown,
        totalRounds,
        currentRoundIndex: 0,
        qualifyPerRound,
        scoringRules,
        scheduledStartAtMs:
          typeof body.scheduledStartAtMs === 'number' && Number.isFinite(body.scheduledStartAtMs)
            ? body.scheduledStartAtMs
            : undefined,
        publishedAtMs: initialStatus === 'open' ? now : undefined,
        participants,
        teams: {},
        suspendedUids: {},
        rounds: [],
        esportsRounds: [],
        standings: [],
        disputes: [],
        rewards: [],
        integrationInfo,
        createdAtMs: now,
        updatedAtMs: now,
        createdByUid: authUser.uid,
        createdByName: creatorName,
      };

      store.tournaments[id] = tournament;
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${id}`, 'PUT', tournament, idToken);
      res.json({ ok: true, tournament });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === EDIT TOURNAMENT ===
  app.put('/api/games/tournaments/:id', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin && trn.createdByUid !== authUser.uid) {
        res.status(403).json({ ok: false, error: 'Admin or creator permissions required to edit tournament.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      if (typeof body.title === 'string' && body.title.trim()) {
        trn.title = body.title.trim().slice(0, 120);
      }
      if (typeof body.description === 'string') trn.description = body.description.trim().slice(0, 1000);
      if (typeof body.rulesText === 'string') trn.rulesText = body.rulesText.trim().slice(0, 5000);
      if (typeof body.bannerUrl === 'string') trn.bannerUrl = body.bannerUrl.slice(0, 65536);
      if (typeof body.gameId === 'string' && isValidGameId(body.gameId, store)) {
        trn.gameId = body.gameId;
        trn.integrationInfo = getIntegrationCapability(body.gameId, validGameIds, store);
      }
      if (typeof body.mode === 'string' && ['solo', 'duo', 'trio', 'squad'].includes(body.mode)) {
        trn.mode = body.mode as EsportsGameMode;
        trn.teamSize = resolveTeamSizeForMode(trn.mode, body.teamSize);
      }
      if (typeof body.maxPlayers === 'number') trn.maxPlayers = Math.max(2, Math.min(256, Math.round(body.maxPlayers)));
      if (typeof body.maxTeams === 'number') trn.maxTeams = Math.max(2, Math.min(128, Math.round(body.maxTeams)));
      if (typeof body.totalRounds === 'number') trn.totalRounds = Math.max(1, Math.min(12, Math.round(body.totalRounds)));
      if (typeof body.qualifyPerRound === 'number') trn.qualifyPerRound = Math.max(1, Math.min(64, Math.round(body.qualifyPerRound)));
      if (typeof body.prizeLabel === 'string') trn.prizeLabel = body.prizeLabel.trim().slice(0, 160);
      if (typeof body.prizePoolPts === 'number') trn.prizePoolPts = Math.max(0, Math.round(body.prizePoolPts));
      if (Array.isArray(body.prizeBreakdown)) trn.prizeBreakdown = body.prizeBreakdown.slice(0, 10);
      if (typeof body.entryFeePts === 'number') trn.entryFeePts = Math.max(0, Math.round(body.entryFeePts));
      if (body.scoringRules && typeof body.scoringRules === 'object') {
        trn.scoringRules = { ...(trn.scoringRules || DEFAULT_SCORING_RULES), ...(body.scoringRules as any) };
      }
      if (typeof body.scheduledStartAtMs === 'number') trn.scheduledStartAtMs = body.scheduledStartAtMs;
      if (typeof body.visibility === 'string' && (body.visibility === 'public' || body.visibility === 'private')) {
        trn.visibility = body.visibility;
      }
      if (typeof body.joinCode === 'string') trn.joinCode = body.joinCode.toUpperCase().slice(0, 8);
      trn.updatedAtMs = Date.now();
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === PUBLISH TOURNAMENT ===
  app.post('/api/games/tournaments/:id/publish', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin && trn.createdByUid !== authUser.uid) {
        res.status(403).json({ ok: false, error: 'Admin or creator permissions required.' });
        return;
      }
      const now = Date.now();
      trn.status = 'open';
      trn.publishedAtMs = now;
      trn.updatedAtMs = now;
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === REGISTER SOLO OR TEAM ===
  app.post('/api/games/tournaments/:id/register', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      if (trn.status !== 'open' && trn.status !== 'published') {
        res.status(409).json({ ok: false, error: 'Tournament registration is not open.' });
        return;
      }
      if (trn.suspendedUids?.[authUser.uid]) {
        res.status(403).json({
          ok: false,
          error: `You are suspended from this tournament (${trn.suspendedUids[authUser.uid].reason}).`,
        });
        return;
      }
      if (trn.participants?.[authUser.uid]) {
        res.status(409).json({ ok: false, error: 'Duplicate registration blocked: You are already registered.' });
        return;
      }
      if (Object.keys(trn.participants || {}).length >= trn.maxPlayers) {
        res.status(409).json({ ok: false, error: 'Tournament capacity is full.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      if (trn.visibility === 'private' && trn.joinCode) {
        const provided = String(body.joinCode || '').trim().toUpperCase();
        if (provided !== trn.joinCode.toUpperCase()) {
          res.status(403).json({ ok: false, error: 'Invalid tournament join code.' });
          return;
        }
      }

      const userStats = store.stats[authUser.uid];
      const userPoints = userStats?.points ?? 0;
      if (trn.entryRequirement === 'min_points' && userPoints < (trn.minPoints || 0)) {
        res.status(403).json({
          ok: false,
          error: `Requires at least ${trn.minPoints} points to enter (you have ${userPoints}).`,
        });
        return;
      }
      const entryFee = Number(trn.entryFeePts) || 0;
      if (entryFee > 0 && userPoints < entryFee) {
        res.status(403).json({
          ok: false,
          error: `Entry fee is ${entryFee} pts (you have ${userPoints} pts). Play matches to earn more points!`,
        });
        return;
      }
      if (trn.entryRequirement === 'paid_or_vip' || trn.entryRequirement === 'vip_only') {
        const plan = await resolveUserPlanId(authUser.uid, authUser.email, idToken);
        if (trn.entryRequirement === 'vip_only' && plan !== 'vip') {
          res.status(403).json({ ok: false, error: 'This tournament requires a VIP plan.' });
          return;
        }
        if (trn.entryRequirement === 'paid_or_vip' && plan === 'free') {
          res.status(403).json({ ok: false, error: 'This tournament requires a Paid or VIP plan.' });
          return;
        }
      }

      const name =
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, 48)
          : authUser.email?.split('@')[0] || 'Player';
      const avatar =
        sanitizeGameAvatar(body.avatar) || sanitizeGameAvatar(userStats?.avatar);
      const now = Date.now();

      const mode: EsportsGameMode = trn.mode || 'solo';
      const teamSize = resolveTeamSizeForMode(mode, trn.teamSize);
      let assignedTeamId: string | undefined;
      let assignedTeamName: string | undefined;

      if (mode !== 'solo') {
        if (!trn.teams) trn.teams = {};
        const teamAction = String(body.teamAction || (body.teamId ? 'join' : 'create'));
        if (teamAction === 'join' && typeof body.teamId === 'string' && trn.teams[body.teamId]) {
          const targetTeam: EsportsTeamParticipant = trn.teams[body.teamId];
          if (targetTeam.memberUids.length >= teamSize) {
            res.status(409).json({ ok: false, error: `Team "${targetTeam.teamName}" is already full (${teamSize}/${teamSize}).` });
            return;
          }
          targetTeam.memberUids.push(authUser.uid);
          targetTeam.members.push({ uid: authUser.uid, name, avatar, joinedAtMs: now });
          assignedTeamId = targetTeam.teamId;
          assignedTeamName = targetTeam.teamName;
        } else if (teamAction === 'create') {
          if (Object.keys(trn.teams).length >= (trn.maxTeams || 64)) {
            res.status(409).json({ ok: false, error: 'Maximum number of teams reached.' });
            return;
          }
          const teamName = String(body.teamName || `${name}'s Squad`).trim().slice(0, 48);
          const teamTag = String(body.teamTag || teamName.slice(0, 3)).trim().toUpperCase().slice(0, 6);
          const teamId =
            typeof body.externalTeamId === 'string' && body.externalTeamId.trim()
              ? body.externalTeamId.trim().slice(0, 64)
              : `tm_${now}_${crypto.randomBytes(2).toString('hex')}`;
          if (trn.teams[teamId]) {
            const existingT: EsportsTeamParticipant = trn.teams[teamId];
            if (existingT.memberUids.length >= teamSize) {
              res.status(409).json({ ok: false, error: 'Selected roster is already full for this tournament.' });
              return;
            }
            existingT.memberUids.push(authUser.uid);
            existingT.members.push({ uid: authUser.uid, name, avatar, joinedAtMs: now });
            assignedTeamId = existingT.teamId;
            assignedTeamName = existingT.teamName;
          } else {
            trn.teams[teamId] = {
              teamId,
              teamName,
              teamTag,
              captainUid: authUser.uid,
              memberUids: [authUser.uid],
              members: [{ uid: authUser.uid, name, avatar, joinedAtMs: now }],
              totalXp: 0,
              kills: 0,
              placementSum: 0,
              survivalMinutes: 0,
              bonusPoints: 0,
              createdAtMs: now,
            };
            assignedTeamId = teamId;
            assignedTeamName = teamName;
          }
        }
      }

      if (entryFee > 0 && store.stats[authUser.uid]) {
        store.stats[authUser.uid].points = Math.max(0, (store.stats[authUser.uid].points || 0) - entryFee);
        void mirrorRtdb(`game_user_stats/${authUser.uid}`, 'PUT', store.stats[authUser.uid], idToken);
      }

      trn.participants[authUser.uid] = {
        uid: authUser.uid,
        name,
        avatar,
        teamId: assignedTeamId,
        teamName: assignedTeamName,
        pointsAtJoin: userPoints,
        joinedAtMs: now,
      };
      trn.updatedAtMs = now;
      rebuildTournamentStandings(trn);
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === WITHDRAW ===
  app.post('/api/games/tournaments/:id/withdraw', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      if (trn.status !== 'open' && trn.status !== 'published') {
        res.status(409).json({ ok: false, error: 'Cannot withdraw once registration has closed or tournament started.' });
        return;
      }
      const existingPart = trn.participants?.[authUser.uid];
      if (existingPart) {
        const fee = Number(trn.entryFeePts) || 0;
        if (fee > 0 && store.stats[authUser.uid]) {
          store.stats[authUser.uid].points = (store.stats[authUser.uid].points || 0) + fee;
          void mirrorRtdb(`game_user_stats/${authUser.uid}`, 'PUT', store.stats[authUser.uid], idToken);
        }
        if (existingPart.teamId && trn.teams?.[existingPart.teamId]) {
          const team: EsportsTeamParticipant = trn.teams[existingPart.teamId];
          team.memberUids = team.memberUids.filter((u) => u !== authUser.uid);
          team.members = team.members.filter((m) => m.uid !== authUser.uid);
          if (team.memberUids.length === 0) {
            delete trn.teams[existingPart.teamId];
          } else if (team.captainUid === authUser.uid) {
            team.captainUid = team.memberUids[0];
          }
        }
        delete trn.participants[authUser.uid];
      }
      trn.updatedAtMs = Date.now();
      rebuildTournamentStandings(trn);
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === CLOSE REGISTRATION ===
  app.post('/api/games/tournaments/:id/close-registration', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin && trn.createdByUid !== authUser.uid) {
        res.status(403).json({ ok: false, error: 'Tournament creator or admin privileges required.' });
        return;
      }
      trn.status = 'registration_closed';
      trn.updatedAtMs = Date.now();
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === START TOURNAMENT (AUTO TEAM BALANCING, GROUP DIVISION & ROUND 1 GENERATION) ===
  const handleStartOrGenerate = async (req: express.Request, res: express.Response) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin && trn.createdByUid !== authUser.uid) {
        res.status(403).json({ ok: false, error: 'Tournament creator or admin privileges required.' });
        return;
      }

      const activeParts = Object.values((trn.participants || {}) as Record<string, any>).filter(
        (p) => !trn.suspendedUids?.[p.uid]
      );
      if (activeParts.length < 2) {
        res.status(400).json({ ok: false, error: 'At least 2 active players are required to start the tournament.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const requestedGroups = Math.max(1, Math.min(16, Math.round(Number(body.groupsCount) || 2)));

      autoFormMissingTeams(trn);

      const mode: EsportsGameMode = trn.mode || 'solo';
      const competitorIds: string[] =
        mode !== 'solo'
          ? Object.values((trn.teams || {}) as Record<string, EsportsTeamParticipant>)
              .filter((t) => !t.memberUids.every((u) => Boolean(trn.suspendedUids?.[u])))
              .map((t) => t.teamId)
          : activeParts.map((p) => p.uid);

      if (competitorIds.length < 2) {
        res.status(400).json({ ok: false, error: 'At least 2 teams or competitors are required to start.' });
        return;
      }

      const totalRounds = Math.max(1, Math.min(12, Number(trn.totalRounds) || 2));
      const round0Meta = getRoundLabel(0, totalRounds);
      const groupsCount = totalRounds === 1 ? 1 : Math.min(requestedGroups, Math.max(1, Math.floor(competitorIds.length / 2)));
      const groups = distributeIntoGroups(
        competitorIds,
        0,
        round0Meta.label,
        groupsCount,
        trn.teams || {},
        trn.participants || {}
      );

      const now = Date.now();
      const round0: EsportsRoundConfig = {
        roundIndex: 0,
        label: round0Meta.label,
        isSemiFinal: round0Meta.isSemiFinal,
        isFinal: round0Meta.isFinal,
        groupsCount: groups.length,
        advanceCount: Math.max(1, Math.min(competitorIds.length, Number(trn.qualifyPerRound) || Math.ceil(competitorIds.length / 2))),
        status: 'live',
        groups,
        startedAtMs: now,
      };

      trn.esportsRounds = [round0];
      trn.currentRoundIndex = 0;
      if (mode === 'solo') {
        trn.rounds = buildSeededRounds(trn, store.stats);
      }
      trn.status = 'live';
      trn.startedAtMs = now;
      trn.updatedAtMs = now;
      rebuildTournamentStandings(trn);
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  };

  app.post('/api/games/tournaments/:id/start', handleStartOrGenerate);
  app.post('/api/games/tournaments/:id/generate-bracket', handleStartOrGenerate);

  // === PAUSE / RESUME / END / CANCEL / DELETE ===
  app.post('/api/games/tournaments/:id/pause', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const now = Date.now();
      trn.status = 'paused';
      trn.pausedAtMs = now;
      trn.updatedAtMs = now;
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/tournaments/:id/resume', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      trn.status = 'live';
      trn.pausedAtMs = undefined;
      trn.updatedAtMs = Date.now();
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/tournaments/:id/cancel', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin && trn.createdByUid !== authUser.uid) {
        res.status(403).json({ ok: false, error: 'Admin or creator privileges required.' });
        return;
      }
      trn.status = 'cancelled';
      trn.updatedAtMs = Date.now();
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/tournaments/:id/end', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const standings = rebuildTournamentStandings(trn);
      const top = standings[0];
      const now = Date.now();
      trn.status = 'completed';
      if (top) {
        trn.winnerUid = top.memberUids[0] || top.participantId;
        trn.winnerName = top.name;
        if (top.isTeam) {
          trn.winnerTeamId = top.participantId;
          trn.winnerTeamName = top.name;
        }
      }
      trn.completedAtMs = now;
      trn.updatedAtMs = now;
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.delete('/api/games/tournaments/:id', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const store = loadStore();
      if (!store.tournaments[req.params.id]) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      delete store.tournaments[req.params.id];
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${req.params.id}`, 'DELETE', null, idToken);
      res.json({ ok: true, id: req.params.id });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === SUBMIT / VERIFY / CORRECT ROUND RESULTS ===
  app.post('/api/games/tournaments/:id/rounds/:roundIndex/results', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      if (!isAdmin && trn.createdByUid !== authUser.uid) {
        res.status(403).json({ ok: false, error: 'Only Admin or Tournament Organizer can submit official round scores.' });
        return;
      }
      const roundIdx = Math.max(0, Number(req.params.roundIndex) || 0);
      const round: EsportsRoundConfig | undefined = trn.esportsRounds?.[roundIdx];
      if (!round) {
        res.status(404).json({ ok: false, error: 'Round not found.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const groupId = String(body.groupId || round.groups[0]?.groupId || '').trim();
      const grp = round.groups.find((g) => g.groupId === groupId);
      if (!grp) {
        res.status(404).json({ ok: false, error: 'Group not found in round.' });
        return;
      }
      const participantId = String(body.participantId || '').trim();
      if (!grp.participantIds.includes(participantId)) {
        res.status(400).json({ ok: false, error: 'Participant is not assigned to this group.' });
        return;
      }

      const kills = Math.max(0, Math.round(Number(body.kills) || 0));
      const placement = Math.max(1, Math.round(Number(body.placement) || 1));
      const survivalMinutes = Math.max(0, Number(body.survivalMinutes) || 0);
      const bonusPoints = Math.max(0, Math.round(Number(body.bonusPoints) || 0));
      const rules: EsportsScoringRules = trn.scoringRules || DEFAULT_SCORING_RULES;
      const calculatedXp = calculateParticipantXp(kills, placement, survivalMinutes, bonusPoints, rules);

      const isTeam = Boolean(trn.teams?.[participantId]);
      const pName = isTeam
        ? trn.teams[participantId].teamName
        : trn.participants?.[participantId]?.name || 'Player';
      const memberUids = isTeam ? trn.teams[participantId].memberUids : [participantId];
      const verifyNow = isAdmin && body.verifyNow !== false;
      const now = Date.now();

      grp.results[participantId] = {
        resultId: `res_${now}_${crypto.randomBytes(2).toString('hex')}`,
        roundIndex: roundIdx,
        groupId: grp.groupId,
        participantId,
        participantName: pName,
        isTeam,
        memberUids,
        kills,
        placement,
        survivalMinutes,
        bonusPoints,
        calculatedXp,
        source: 'admin_manual',
        verificationStatus: verifyNow ? 'verified' : 'pending_verification',
        submittedByUid: authUser.uid,
        verifiedByUid: verifyNow ? authUser.uid : undefined,
        verifiedAtMs: verifyNow ? now : undefined,
        createdAtMs: now,
      };
      grp.status = 'verifying';
      trn.updatedAtMs = now;
      rebuildTournamentStandings(trn);
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/tournaments/:id/rounds/:roundIndex/verify', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin verification required.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const roundIdx = Math.max(0, Number(req.params.roundIndex) || 0);
      const round: EsportsRoundConfig | undefined = trn.esportsRounds?.[roundIdx];
      if (!round) {
        res.status(404).json({ ok: false, error: 'Round not found.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const groupId = String(body.groupId || '').trim();
      const participantId = String(body.participantId || '').trim();
      const grp = round.groups.find((g) => g.groupId === groupId);
      const result = grp?.results?.[participantId];
      if (!result) {
        res.status(404).json({ ok: false, error: 'Submitted result not found.' });
        return;
      }

      const rules: EsportsScoringRules = trn.scoringRules || DEFAULT_SCORING_RULES;
      if (body.kills !== undefined) result.kills = Math.max(0, Math.round(Number(body.kills) || 0));
      if (body.placement !== undefined) result.placement = Math.max(1, Math.round(Number(body.placement) || 1));
      if (body.survivalMinutes !== undefined) result.survivalMinutes = Math.max(0, Number(body.survivalMinutes) || 0);
      if (body.bonusPoints !== undefined) result.bonusPoints = Math.max(0, Math.round(Number(body.bonusPoints) || 0));

      result.calculatedXp = calculateParticipantXp(
        result.kills,
        result.placement,
        result.survivalMinutes,
        result.bonusPoints,
        rules
      );
      result.verificationStatus = body.corrected ? 'corrected' : 'verified';
      result.verifiedByUid = authUser.uid;
      result.verifiedAtMs = Date.now();

      trn.updatedAtMs = Date.now();
      rebuildTournamentStandings(trn);
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === ADVANCE ROUND (AUTO QUALIFY & GENERATE NEXT ROUND GROUPS) ===
  app.post('/api/games/tournaments/:id/advance-round', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required to advance tournament round.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const curIdx = Number(trn.currentRoundIndex) || 0;
      const round: EsportsRoundConfig | undefined = trn.esportsRounds?.[curIdx];
      if (!round) {
        res.status(400).json({ ok: false, error: 'No active round found. Start the tournament first.' });
        return;
      }

      const openDisputes = (trn.disputes || []).filter(
        (d: EsportsDisputeRecord) => d.roundIndex === curIdx && d.status === 'open'
      );
      if (openDisputes.length > 0) {
        res.status(409).json({
          ok: false,
          error: `Resolve ${openDisputes.length} open dispute(s) in this round before advancing.`,
        });
        return;
      }

      // Rank participants inside the current round using strictly VERIFIED / CORRECTED results
      const roundScores: Array<{ pid: string; xp: number; kills: number; placement: number }> = [];
      for (const grp of round.groups) {
        for (const pid of grp.participantIds) {
          const r = grp.results[pid];
          const isVerified =
            r && (r.verificationStatus === 'verified' || r.verificationStatus === 'corrected');
          roundScores.push({
            pid,
            xp: isVerified ? r.calculatedXp : 0,
            kills: isVerified ? r.kills : 0,
            placement: isVerified ? r.placement : 999,
          });
        }
      }

      const anyVerified = roundScores.some((s) => s.placement < 999);
      if (!anyVerified) {
        res.status(409).json({
          ok: false,
          error: 'At least one verified round result is required before advancing or finalizing.',
        });
        return;
      }

      roundScores.sort((a, b) => {
        if (b.xp !== a.xp) return b.xp - a.xp;
        if (b.kills !== a.kills) return b.kills - a.kills;
        return a.placement - b.placement;
      });

      const body = (req.body || {}) as Record<string, unknown>;
      const totalRounds = Math.max(1, Number(trn.totalRounds) || 2);
      const isLastRound = curIdx + 1 >= totalRounds || round.isFinal;

      const requestedAdvance = Math.max(
        1,
        Math.round(Number(body.advanceCount) || Number(round.advanceCount) || Number(trn.qualifyPerRound) || 2)
      );
      const advanceCount = isLastRound
        ? 1
        : Math.min(Math.max(2, requestedAdvance), Math.max(2, roundScores.length));

      const qualifiedSet = new Set(roundScores.slice(0, advanceCount).map((s) => s.pid));
      const now = Date.now();

      for (const grp of round.groups) {
        grp.qualifiedIds = grp.participantIds.filter((pid) => qualifiedSet.has(pid));
        grp.eliminatedIds = grp.participantIds.filter((pid) => !qualifiedSet.has(pid));
        grp.status = 'completed';
        for (const eId of grp.eliminatedIds) {
          if (trn.teams?.[eId]) trn.teams[eId].eliminatedInRound = curIdx;
          if (trn.participants?.[eId]) trn.participants[eId].eliminatedInRound = curIdx;
        }
        for (const qId of grp.qualifiedIds) {
          if (trn.teams?.[qId]) trn.teams[qId].qualifiedRoundIndex = curIdx + 1;
        }
      }
      round.status = 'completed';
      round.completedAtMs = now;

      if (isLastRound) {
        const standings = rebuildTournamentStandings(trn);
        const champ = standings[0];
        trn.status = 'completed';
        if (champ) {
          trn.winnerUid = champ.memberUids[0] || champ.participantId;
          trn.winnerName = champ.name;
          if (champ.isTeam) {
            trn.winnerTeamId = champ.participantId;
            trn.winnerTeamName = champ.name;
          }
        }
        trn.completedAtMs = now;
      } else {
        const nextIdx = curIdx + 1;
        const nextMeta = getRoundLabel(nextIdx, totalRounds);
        const qualifiedList = Array.from(qualifiedSet);
        const nextGroupsCount =
          nextMeta.isFinal || qualifiedList.length <= 4
            ? 1
            : nextMeta.isSemiFinal
              ? 2
              : Math.max(1, Math.min(Number(body.nextGroupsCount) || 2, Math.floor(qualifiedList.length / 2)));

        const nextGroups = distributeIntoGroups(
          qualifiedList,
          nextIdx,
          nextMeta.label,
          nextGroupsCount,
          trn.teams || {},
          trn.participants || {}
        );
        const nextRound: EsportsRoundConfig = {
          roundIndex: nextIdx,
          label: nextMeta.label,
          isSemiFinal: nextMeta.isSemiFinal,
          isFinal: nextMeta.isFinal,
          groupsCount: nextGroups.length,
          advanceCount: nextMeta.isFinal ? 1 : Math.max(2, Math.floor(qualifiedList.length / 2)),
          status: 'live',
          groups: nextGroups,
          startedAtMs: now,
        };
        trn.esportsRounds.push(nextRound);
        trn.currentRoundIndex = nextIdx;
        rebuildTournamentStandings(trn);
      }

      trn.updatedAtMs = now;
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === SUBMIT & RESOLVE DISPUTES ===
  app.post('/api/games/tournaments/:id/disputes', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      if (!trn.participants?.[authUser.uid]) {
        res.status(403).json({ ok: false, error: 'Only registered tournament participants can open a dispute.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const roundIndex = Math.max(0, Number(body.roundIndex) || Number(trn.currentRoundIndex) || 0);
      const groupId = String(body.groupId || '').trim();
      const reason = String(body.reason || '').trim().slice(0, 300);
      if (!reason) {
        res.status(400).json({ ok: false, error: 'Please explain your dispute reason.' });
        return;
      }
      const participantId = trn.participants[authUser.uid]?.teamId || authUser.uid;
      const participantName = trn.teams?.[participantId]?.teamName || trn.participants[authUser.uid].name;
      const now = Date.now();
      const dispute: EsportsDisputeRecord = {
        disputeId: `dsp_${now}_${crypto.randomBytes(2).toString('hex')}`,
        roundIndex,
        groupId,
        participantId,
        participantName,
        reason,
        submittedByUid: authUser.uid,
        submittedByName: trn.participants[authUser.uid].name,
        status: 'open',
        createdAtMs: now,
      };
      if (!trn.disputes) trn.disputes = [];
      trn.disputes.unshift(dispute);

      const grp = trn.esportsRounds?.[roundIndex]?.groups?.find((g: EsportsRoundGroup) => g.groupId === groupId);
      if (grp?.results?.[participantId]) {
        grp.results[participantId].verificationStatus = 'disputed';
        grp.results[participantId].disputeNote = reason;
        grp.results[participantId].disputeByUid = authUser.uid;
      }

      trn.updatedAtMs = now;
      rebuildTournamentStandings(trn);
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn, dispute });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/tournaments/:id/disputes/:disputeId/resolve', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const dispute: EsportsDisputeRecord | undefined = (trn.disputes || []).find(
        (d: EsportsDisputeRecord) => d.disputeId === req.params.disputeId
      );
      if (!dispute) {
        res.status(404).json({ ok: false, error: 'Dispute not found.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const now = Date.now();
      dispute.status = body.reject ? 'rejected' : 'resolved';
      dispute.resolutionNote = String(body.resolutionNote || 'Reviewed by Admin').slice(0, 300);
      dispute.resolvedByUid = authUser.uid;
      dispute.resolvedAtMs = now;

      const grp = trn.esportsRounds?.[dispute.roundIndex]?.groups?.find(
        (g: EsportsRoundGroup) => g.groupId === dispute.groupId
      );
      if (grp?.results?.[dispute.participantId]) {
        const resItem = grp.results[dispute.participantId];
        if (!body.reject) {
          const rules: EsportsScoringRules = trn.scoringRules || DEFAULT_SCORING_RULES;
          if (body.kills !== undefined) resItem.kills = Math.max(0, Number(body.kills) || 0);
          if (body.placement !== undefined) resItem.placement = Math.max(1, Number(body.placement) || 1);
          if (body.survivalMinutes !== undefined) resItem.survivalMinutes = Math.max(0, Number(body.survivalMinutes) || 0);
          if (body.bonusPoints !== undefined) resItem.bonusPoints = Math.max(0, Number(body.bonusPoints) || 0);
          resItem.calculatedXp = calculateParticipantXp(
            resItem.kills,
            resItem.placement,
            resItem.survivalMinutes,
            resItem.bonusPoints,
            rules
          );
          resItem.verificationStatus = 'corrected';
        } else {
          resItem.verificationStatus = 'verified';
        }
        resItem.verifiedByUid = authUser.uid;
        resItem.verifiedAtMs = now;
      }

      trn.updatedAtMs = now;
      rebuildTournamentStandings(trn);
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === ISSUE VERIFIED WINNER REWARDS & WALLET PAYOUTS ===
  app.post('/api/games/tournaments/:id/issue-rewards', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Only authorized Admins can issue tournament rewards.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      if (trn.status !== 'completed') {
        res.status(409).json({ ok: false, error: 'Complete the tournament with verified final rankings before issuing rewards.' });
        return;
      }

      const standings = rebuildTournamentStandings(trn);
      if (standings.length === 0) {
        res.status(400).json({ ok: false, error: 'No verified standings available for payouts.' });
        return;
      }

      if (!trn.rewards) trn.rewards = [];
      if (!store.rewardLedger) store.rewardLedger = [];

      const existingRecipients = new Set((trn.rewards as EsportsRewardPayout[]).map((r) => `${r.rank}_${r.recipientUid}`));
      const breakdown: Array<{ rank: number; label: string; points: number }> =
        Array.isArray(trn.prizeBreakdown) && trn.prizeBreakdown.length > 0
          ? trn.prizeBreakdown
          : [{ rank: 1, label: '1st Place Champion', points: Number(trn.prizePoolPts) || 250 }];

      const now = Date.now();
      const newPayouts: EsportsRewardPayout[] = [];

      for (const tier of breakdown) {
        const winnerRow = standings.find((s) => s.rank === tier.rank);
        if (!winnerRow) continue;
        const ptsPerMember =
          winnerRow.isTeam && winnerRow.memberUids.length > 0
            ? Math.max(1, Math.round(tier.points / winnerRow.memberUids.length))
            : tier.points;

        for (const uid of winnerRow.memberUids) {
          const dedupKey = `${tier.rank}_${uid}`;
          if (existingRecipients.has(dedupKey)) continue;
          existingRecipients.add(dedupKey);

          const memberName =
            trn.participants?.[uid]?.name || store.stats?.[uid]?.name || winnerRow.name;
          const rType = (trn as any).rewardType || 'xp';
          const totalMoney = Number((trn as any).moneyPrizeAmount) || 0;
          const moneyForTier = tier.rank === 1 ? Math.round(totalMoney * 0.6) : tier.rank === 2 ? Math.round(totalMoney * 0.25) : Math.round(totalMoney * 0.15);
          const moneyPerMember = winnerRow.isTeam && winnerRow.memberUids.length > 0
            ? Math.max(0, Math.round(moneyForTier / winnerRow.memberUids.length))
            : moneyForTier;

          const payout: EsportsRewardPayout = {
            payoutId: `pay_${now}_${crypto.randomBytes(2).toString('hex')}`,
            tournamentId: trn.id,
            tournamentTitle: trn.title,
            rank: tier.rank,
            recipientUid: uid,
            recipientName: memberName,
            nexusAccountId: `NXS-${uid.slice(0, 8).toUpperCase()}`,
            teamId: winnerRow.isTeam ? winnerRow.participantId : undefined,
            teamName: winnerRow.isTeam ? winnerRow.name : undefined,
            rewardType: rType,
            pointsAwarded: ptsPerMember,
            moneyAwarded: (rType === 'money' || rType === 'both') ? moneyPerMember : undefined,
            moneyCurrency: (trn as any).moneyCurrency || 'USD',
            rewardTitle: tier.label,
            status: 'credited',
            issuedByUid: authUser.uid,
            issuedAtMs: now,
          };
          newPayouts.push(payout);
          trn.rewards.push(payout);
          store.rewardLedger.unshift(payout);

          // Credit authorized Nexus Games Wallet / Points balance
          if (!store.stats[uid]) {
            store.stats[uid] = {
              uid,
              name: memberName,
              avatar: trn.participants?.[uid]?.avatar || '',
              totalPlayed: 0,
              wins: 0,
              losses: 0,
              draws: 0,
              points: 0,
              currentStreak: 0,
              bestStreak: 0,
              updatedAtMs: now,
            };
          }
          store.stats[uid].points = (store.stats[uid].points || 0) + ptsPerMember;
          store.stats[uid].updatedAtMs = now;
          void mirrorRtdb(`game_user_stats/${uid}`, 'PUT', store.stats[uid], idToken);

          if (ptsPerMember > 0) {
            await creditGameXpReward({
              uid,
              playerName: memberName,
              idToken,
              xpAmount: ptsPerMember,
              isTournament: true,
              sourceKey: `trn:${trn.id}:${tier.rank}:${uid}`,
              description: `Tournament #${tier.rank} Prize (${trn.title})`,
            }).catch(() => null);
          }
        }
      }

      if (newPayouts.length === 0) {
        res.json({ ok: true, tournament: trn, message: 'All configured rewards have already been credited.' });
        return;
      }

      trn.updatedAtMs = now;
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn, newPayouts });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === LAUNCH MATCH ROOM (FOR BUILT-IN ONLINE GAMES & GROUPS) ===
  app.post('/api/games/tournaments/:id/matches/:matchId/launch-room', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      if (trn.status === 'paused') {
        res.status(409).json({ ok: false, error: 'Tournament is currently paused by Admin.' });
        return;
      }

      // 1. Check legacy 1v1 bracket node first
      let targetNode: any = null;
      for (const round of trn.rounds || []) {
        const hit = round.find((m: any) => m.matchId === req.params.matchId);
        if (hit) {
          targetNode = hit;
          break;
        }
      }

      // 2. Also check Esports round group ID
      let targetGroup: EsportsRoundGroup | null = null;
      if (!targetNode) {
        for (const r of trn.esportsRounds || []) {
          const hit = (r.groups || []).find((g: EsportsRoundGroup) => g.groupId === req.params.matchId);
          if (hit) {
            targetGroup = hit;
            break;
          }
        }
      }

      if (!targetNode && !targetGroup) {
        res.status(404).json({ ok: false, error: 'Match or group not found.' });
        return;
      }

      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      const now = Date.now();

      if (targetGroup) {
        const groupMemberUids: string[] = [];
        for (const pid of targetGroup.participantIds) {
          if (trn.teams?.[pid]) {
            groupMemberUids.push(...trn.teams[pid].memberUids);
          } else {
            groupMemberUids.push(pid);
          }
        }
        if (!isAdmin && !groupMemberUids.includes(authUser.uid)) {
          res.status(403).json({ ok: false, error: 'Only members of this group or Admin can launch the match lobby.' });
          return;
        }
        if (targetGroup.roomId && store.rooms[targetGroup.roomId]) {
          res.json({ ok: true, room: store.rooms[targetGroup.roomId], tournament: trn });
          return;
        }
        const roomId = `rm_${now}_${crypto.randomBytes(3).toString('hex')}`;
        const code = generateRoomCode(store.roomCodes);
        const seed = crypto.randomInt(1, 2_000_000_000);
        const p1 = groupMemberUids[0] || authUser.uid;
        const p2 = groupMemberUids[1];
        const players: Record<string, any> = {
          [p1]: {
            uid: p1,
            name: trn.participants?.[p1]?.name || 'Player 1',
            avatar: trn.participants?.[p1]?.avatar || '',
            ready: true,
            connected: p1 === authUser.uid,
            score: 0,
            joinedAtMs: now,
            lastActiveMs: now,
          },
        };
        if (p2) {
          players[p2] = {
            uid: p2,
            name: trn.participants?.[p2]?.name || 'Player 2',
            avatar: trn.participants?.[p2]?.avatar || '',
            ready: true,
            connected: p2 === authUser.uid,
            score: 0,
            joinedAtMs: now,
            lastActiveMs: now,
          };
        }
        const room = {
          roomId,
          code,
          gameId: trn.gameId,
          status: p2 ? 'active' : 'waiting',
          hostUid: p1,
          difficulty: 'medium',
          turnUid: p1,
          seed,
          startedAtMs: now,
          tournamentId: trn.id,
          tournamentMatchId: targetGroup.groupId,
          moveSeq: 0,
          players,
          boardState: { seed, tournamentMatchId: targetGroup.groupId },
          createdAtMs: now,
          updatedAtMs: now,
        };
        store.rooms[roomId] = room;
        store.roomCodes[code] = roomId;
        targetGroup.roomId = roomId;
        targetGroup.roomCode = code;
        targetGroup.status = 'live';
        trn.updatedAtMs = now;
        saveStore(store);

        void mirrorRtdb(`game_rooms/${roomId}`, 'PUT', room, idToken);
        void mirrorRtdb(`game_room_codes/${code}`, 'PUT', roomId, idToken);
        void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
        res.json({ ok: true, room, tournament: trn });
        return;
      }

      // Legacy 1v1 node path
      const isParticipant =
        targetNode.player1Uid === authUser.uid || targetNode.player2Uid === authUser.uid;
      if (!isAdmin && !isParticipant) {
        res.status(403).json({ ok: false, error: 'Only match participants or admin can launch this match room.' });
        return;
      }
      if (!targetNode.player1Uid || !targetNode.player2Uid) {
        res.status(409).json({ ok: false, error: 'Waiting for both players to advance into this slot.' });
        return;
      }
      if (targetNode.roomId && store.rooms[targetNode.roomId]) {
        res.json({ ok: true, room: store.rooms[targetNode.roomId], tournament: trn });
        return;
      }
      const roomId = `rm_${now}_${crypto.randomBytes(3).toString('hex')}`;
      const code = generateRoomCode(store.roomCodes);
      const seed = crypto.randomInt(1, 2_000_000_000);
      const p1Name = targetNode.player1Name || 'Player 1';
      const p2Name = targetNode.player2Name || 'Player 2';
      const room = {
        roomId,
        code,
        gameId: trn.gameId,
        status: 'active',
        hostUid: targetNode.player1Uid,
        difficulty: 'medium',
        turnUid: targetNode.player1Uid,
        seed,
        startedAtMs: now,
        tournamentId: trn.id,
        tournamentMatchId: targetNode.matchId,
        moveSeq: 0,
        players: {
          [targetNode.player1Uid]: {
            uid: targetNode.player1Uid,
            name: p1Name,
            avatar: store.stats[targetNode.player1Uid]?.avatar || '',
            ready: true,
            connected: targetNode.player1Uid === authUser.uid,
            score: 0,
            joinedAtMs: now,
            lastActiveMs: now,
          },
          [targetNode.player2Uid]: {
            uid: targetNode.player2Uid,
            name: p2Name,
            avatar: store.stats[targetNode.player2Uid]?.avatar || '',
            ready: true,
            connected: targetNode.player2Uid === authUser.uid,
            score: 0,
            joinedAtMs: now,
            lastActiveMs: now,
          },
        },
        boardState: { seed, tournamentMatchId: targetNode.matchId },
        createdAtMs: now,
        updatedAtMs: now,
      };
      store.rooms[roomId] = room;
      store.roomCodes[code] = roomId;
      targetNode.roomId = roomId;
      targetNode.roomCode = code;
      targetNode.status = 'live';
      trn.updatedAtMs = now;
      saveStore(store);

      void mirrorRtdb(`game_rooms/${roomId}`, 'PUT', room, idToken);
      void mirrorRtdb(`game_room_codes/${code}`, 'PUT', roomId, idToken);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, room, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === REAL SPECTATOR VIEW (NO FAKE SIMULATION) ===
  app.get('/api/games/tournaments/:id/spectate/:groupId', async (req, res) => {
    setNoCache(res);
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, supported: false, error: 'Tournament not found.' });
        return;
      }
      const cap = getIntegrationCapability(trn.gameId, validGameIds, store);
      if (!cap.supportsSpectatorRoom) {
        res.json({
          ok: false,
          supported: false,
          reason: 'This game uses HTML5/external execution without an authoritative Nexus spectator feed.',
        });
        return;
      }
      let roomId = '';
      for (const r of trn.esportsRounds || []) {
        const g = (r.groups || []).find((x: EsportsRoundGroup) => x.groupId === req.params.groupId);
        if (g?.roomId) {
          roomId = g.roomId;
          break;
        }
      }
      if (!roomId || !store.rooms[roomId]) {
        res.json({
          ok: false,
          supported: true,
          roomActive: false,
          reason: 'Match room has not been launched by participants yet.',
        });
        return;
      }
      res.json({ ok: true, supported: true, roomActive: true, room: store.rooms[roomId] });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === LEGACY BRACKET DISPUTE & ADMIN RESOLVE/DECLARE/SUSPEND COMPATIBILITY ===
  app.post('/api/games/tournaments/:id/matches/:matchId/dispute', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      let targetNode: any = null;
      for (const round of trn.rounds || []) {
        const hit = round.find((m: any) => m.matchId === req.params.matchId);
        if (hit) {
          targetNode = hit;
          break;
        }
      }
      if (!targetNode) {
        res.status(404).json({ ok: false, error: 'Bracket match not found.' });
        return;
      }
      if (targetNode.player1Uid !== authUser.uid && targetNode.player2Uid !== authUser.uid) {
        res.status(403).json({ ok: false, error: 'Only match participants can submit a dispute.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const reason = String(body.reason || 'Result verification requested').trim().slice(0, 240);
      targetNode.status = 'disputed';
      targetNode.disputeNote = reason;
      targetNode.disputeByUid = authUser.uid;
      trn.updatedAtMs = Date.now();
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/tournaments/:id/admin-resolve-match', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const matchId = String(body.matchId || '').trim();
      const winnerUid = String(body.winnerUid || '').trim();
      if (!matchId || !winnerUid) {
        res.status(400).json({ ok: false, error: 'matchId and winnerUid are required.' });
        return;
      }
      advanceTournamentWinner(trn, matchId, winnerUid, authUser.uid);
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/tournaments/:id/admin-declare-winner', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const winnerUid = String(body.winnerUid || '').trim();
      const participant = trn.participants?.[winnerUid];
      const team = trn.teams?.[winnerUid];
      if (!participant && !team) {
        res.status(400).json({ ok: false, error: 'Winner must be a registered participant or team.' });
        return;
      }
      const now = Date.now();
      trn.status = 'completed';
      trn.winnerUid = team ? team.captainUid : winnerUid;
      trn.winnerName = team ? team.teamName : participant.name;
      if (team) {
        trn.winnerTeamId = team.teamId;
        trn.winnerTeamName = team.teamName;
      }
      trn.completedAtMs = now;
      trn.updatedAtMs = now;
      saveStore(store);

      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/tournaments/:id/admin-suspend', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const store = loadStore();
      const trn = store.tournaments[req.params.id];
      if (!trn) {
        res.status(404).json({ ok: false, error: 'Tournament not found.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const targetUid = String(body.uid || '').trim();
      const reason = String(body.reason || 'Disqualified by Tournament Admin').trim().slice(0, 180);
      if (!targetUid) {
        res.status(400).json({ ok: false, error: 'Target uid is required.' });
        return;
      }
      const now = Date.now();
      if (!trn.suspendedUids) trn.suspendedUids = {};
      trn.suspendedUids[targetUid] = { uid: targetUid, reason, suspendedAtMs: now };

      for (const round of trn.rounds || []) {
        for (const node of round) {
          if (
            (node.status === 'ready' || node.status === 'live' || node.status === 'disputed') &&
            (node.player1Uid === targetUid || node.player2Uid === targetUid)
          ) {
            const oppUid = node.player1Uid === targetUid ? node.player2Uid : node.player1Uid;
            if (oppUid) advanceTournamentWinner(trn, node.matchId, oppUid, authUser.uid);
          }
        }
      }

      trn.updatedAtMs = now;
      rebuildTournamentStandings(trn);
      saveStore(store);
      void mirrorRtdb(`game_tournaments/${trn.id}`, 'PUT', trn, idToken);
      res.json({ ok: true, tournament: trn });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });
}
