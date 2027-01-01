import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import {
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAuthorizedAdmin, resolveUserPlanId } from './serverBilling.ts';
import { generatePlayableGameBundle } from './serverGameTemplates.ts';
import { registerEsportsRoutes, onTournamentRoomFinished } from './serverEsports.ts';
import { registerLeaderboardProRoutes } from './serverLeaderboardPro.ts';
import { creditGameXpReward } from './serverBank.ts';
import { sanitizeGameAvatar, enrichRowsWithFirestoreAvatars } from './serverGameAvatars.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const GAMES_STORE_FILE = getServerDataFilePath('.games-store.json', __dirname);

export const VALID_GAME_IDS = new Set([
  'carrom',
  'pool8ball',
  'uno',
  'ludo',
  'chess',
  'checkers',
  'air_hockey',
  'bowling',
  'basketball',
  'car_racing',
  'snake',
  'tic_tac_toe',
  'connect_four',
  'sudoku',
  'word_search',
  'memory_match',
  'minesweeper',
  'fruit_slicing',
  'hangman',
  'rock_paper_scissors',
  'game_2048',
  'nexus_sky_flap',
]);

const TURN_STRICT_GAMES = new Set([
  'chess',
  'checkers',
  'tic_tac_toe',
  'connect_four',
  'ludo',
  'uno',
  'carrom',
  'pool8ball',
]);

const MAX_SCORE_BY_GAME: Record<string, number> = {
  carrom: 200,
  pool8ball: 200,
  uno: 1000,
  ludo: 100,
  chess: 1000,
  checkers: 100,
  air_hockey: 25,
  bowling: 300,
  basketball: 500,
  car_racing: 25000,
  snake: 5000,
  tic_tac_toe: 50,
  connect_four: 50,
  sudoku: 5000,
  word_search: 2000,
  memory_match: 1000,
  minesweeper: 5000,
  fruit_slicing: 10000,
  hangman: 1000,
  rock_paper_scissors: 25,
  game_2048: 131072,
  nexus_sky_flap: 2000,
};

const POINTS_PER_WIN: Record<string, number> = {
  carrom: 25,
  pool8ball: 25,
  uno: 25,
  ludo: 25,
  chess: 25,
  checkers: 25,
  air_hockey: 15,
  bowling: 15,
  basketball: 15,
  car_racing: 15,
  snake: 15,
  tic_tac_toe: 25,
  connect_four: 25,
  sudoku: 20,
  word_search: 20,
  memory_match: 20,
  minesweeper: 20,
  fruit_slicing: 15,
  hangman: 20,
  rock_paper_scissors: 15,
  game_2048: 20,
  nexus_sky_flap: 15,
};

const GAME_NAMES: Record<string, string> = {
  carrom: 'Carrom Board',
  pool8ball: '8 Ball Pool',
  uno: 'Nexus Uno',
  ludo: 'Ludo Classic',
  chess: 'Chess Master',
  checkers: 'Checkers',
  air_hockey: 'Air Hockey',
  bowling: 'Pro Bowling',
  basketball: 'Basketball Hoops',
  car_racing: 'Turbo Car Racing',
  snake: 'Snake Neo',
  tic_tac_toe: 'Tic Tac Toe',
  connect_four: 'Connect Four',
  sudoku: 'Sudoku 9×9',
  word_search: 'Word Search',
  memory_match: 'Memory Match',
  minesweeper: 'Minesweeper',
  fruit_slicing: 'Fruit Slicing',
  hangman: 'Hangman',
  rock_paper_scissors: 'Rock Paper Scissors',
  game_2048: '2048 Fusion',
  nexus_sky_flap: 'Nexus Sky Flap',
};

interface PlayerEntry {
  uid: string;
  name: string;
  avatar: string;
  ready: boolean;
  connected: boolean;
  score: number;
  joinedAtMs: number;
  lastActiveMs: number;
}

interface RoomRecord {
  roomId: string;
  code: string;
  gameId: string;
  status: 'waiting' | 'active' | 'finished';
  hostUid: string;
  difficulty: 'easy' | 'medium' | 'hard';
  turnUid: string;
  winnerUid?: string;
  seed: number;
  startedAtMs?: number;
  finishedAtMs?: number;
  forfeitByUid?: string;
  tournamentId?: string;
  tournamentMatchId?: string;
  completionNonce?: string;
  moveSeq: number;
  players: Record<string, PlayerEntry>;
  boardState: Record<string, unknown>;
  createdAtMs: number;
  updatedAtMs: number;
}

interface MatchmakingEntry {
  uid: string;
  name: string;
  avatar: string;
  gameId: string;
  difficulty: 'easy' | 'medium' | 'hard';
  points: number;
  joinedAtMs: number;
  matchedRoomId?: string;
  matchedAtMs?: number;
}

interface UserStatsRecord {
  uid: string;
  name: string;
  avatar: string;
  totalPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  points: number;
  currentStreak: number;
  bestStreak: number;
  updatedAtMs: number;
}

interface LeaderboardRow {
  uid: string;
  name: string;
  avatar?: string;
  bestScore: number;
  wins: number;
  points: number;
  updatedAtMs: number;
}

interface HistoryRecord {
  id: string;
  gameId: string;
  gameName: string;
  mode: 'solo' | 'bot' | 'pass_play' | 'online';
  outcome: 'win' | 'loss' | 'draw';
  score: number;
  pointsAwarded: number;
  opponentName?: string;
  durationSec?: number;
  roomId?: string;
  tournamentId?: string;
  playedAtMs: number;
}

interface TournamentMatchNode {
  matchId: string;
  roundIndex: number;
  roundLabel: string;
  slotIndex: number;
  player1Uid?: string;
  player1Name?: string;
  player2Uid?: string;
  player2Name?: string;
  winnerUid?: string;
  winnerName?: string;
  status: 'pending' | 'ready' | 'live' | 'completed' | 'disputed' | 'bye';
  roomId?: string;
  roomCode?: string;
  scheduledAtMs?: number;
  disputeNote?: string;
  disputeByUid?: string;
  resolvedByUid?: string;
  completedAtMs?: number;
}

interface TournamentRecord {
  id: string;
  title: string;
  description: string;
  gameId: string;
  status: 'open' | 'registration_closed' | 'live' | 'completed' | 'cancelled';
  visibility: 'public' | 'private';
  joinCode?: string;
  entryRequirement: 'none' | 'min_points' | 'paid_or_vip' | 'vip_only';
  minPoints: number;
  maxPlayers: number;
  prizeLabel: string;
  scheduledStartAtMs?: number;
  participants: Record<
    string,
    { uid: string; name: string; avatar?: string; pointsAtJoin: number; seed?: number; joinedAtMs: number }
  >;
  suspendedUids: Record<string, { uid: string; reason: string; suspendedAtMs: number }>;
  rounds: TournamentMatchNode[][];
  winnerUid?: string;
  winnerName?: string;
  completedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
  createdByUid: string;
  createdByName?: string;
}

export interface DynamicGameRecord {
  id: string;
  name: string;
  tagline: string;
  description?: string;
  category: string;
  rules?: string;
  logoUrl?: string;
  bannerUrl?: string;
  emoji: string;
  iconEmoji?: string;
  badge?: string;
  bannerBg?: string;
  accentFrom: string;
  accentTo: string;
  kind: 'builtin' | 'html5_bundle' | 'html5';
  templateKind?: string;
  htmlContent?: string;
  html5Bundle?: string;
  bundleUrl?: string;
  status: 'draft' | 'published' | 'disabled';
  published?: boolean;
  featured: boolean;
  displayOrder?: number;
  multiplayerEnabled: boolean;
  supportsBot: boolean;
  supportsPassAndPlay: boolean;
  supportsOnlineMultiplayer: boolean;
  minPlayers: number;
  maxPlayers: number;
  controlsHint: string;
  pointsPerWin: number;
  maxScore: number;
  createdByUid: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export const DEFAULT_DYNAMIC_GAMES: Record<string, DynamicGameRecord> = {
  cyber_brick_breaker: {
    id: 'cyber_brick_breaker',
    name: 'Cyber Brick Breaker',
    tagline: 'Neon paddle & laser physics — smash glowing cyber blocks',
    category: 'arcade',
    emoji: '🧱',
    accentFrom: '#8B5CF6',
    accentTo: '#4C1D95',
    kind: 'html5_bundle',
    status: 'published',
    featured: true,
    multiplayerEnabled: true,
    supportsBot: true,
    supportsPassAndPlay: false,
    supportsOnlineMultiplayer: true,
    minPlayers: 1,
    maxPlayers: 2,
    controlsHint: 'Drag paddle horizontally or use touch/mouse to bounce the plasma ball.',
    pointsPerWin: 25,
    maxScore: 10000,
    createdByUid: 'system',
    createdAtMs: 1700000000000,
    updatedAtMs: 1700000000000,
    htmlContent: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"><style>*{box-sizing:border-box;touch-action:none;}body{margin:0;background:#070B14;color:#E9EDEF;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;}#gameCanvas{background:#0B141A;border:2px solid #8B5CF6;border-radius:12px;max-width:95vw;max-height:85vh;box-shadow:0 0 25px rgba(139,92,246,0.3);}#hud{position:absolute;top:12px;left:16px;right:16px;display:flex;justify-content:space-between;font-weight:bold;font-size:14px;pointer-events:none;}</style></head><body><div id="hud"><span style="color:#A78BFA">SCORE: <span id="scoreVal">0</span></span><span style="color:#34D399">LIVES: <span id="livesVal">3</span></span></div><canvas id="gameCanvas" width="400" height="520"></canvas><script>const canvas=document.getElementById('gameCanvas');const ctx=canvas.getContext('2d');const scoreVal=document.getElementById('scoreVal');const livesVal=document.getElementById('livesVal');let score=0,lives=3,gameOver=false;const paddle={x:160,y:490,width:80,height:12};const ball={x:200,y:300,radius:6,dx:3.5,dy:-3.5};const brickRowCount=5,brickColumnCount=6,brickWidth=56,brickHeight=18,brickPadding=6,brickOffsetTop=50,brickOffsetLeft=16;const colors=['#EC4899','#8B5CF6','#3B82F6','#10B981','#F59E0B'];const bricks=[];for(let c=0;c<brickColumnCount;c++){bricks[c]=[];for(let r=0;r<brickRowCount;r++){bricks[c][r]={x:0,y:0,status:1,color:colors[r%colors.length]};}}function movePaddle(clientX){const rect=canvas.getBoundingClientRect();paddle.x=Math.max(0,Math.min(canvas.width-paddle.width,clientX-rect.left-paddle.width/2));}canvas.addEventListener('touchmove',(e)=>{if(e.touches.length>0)movePaddle(e.touches[0].clientX);});canvas.addEventListener('mousemove',(e)=>movePaddle(e.clientX));function draw(){ctx.clearRect(0,0,canvas.width,canvas.height);let remaining=0;for(let c=0;c<brickColumnCount;c++){for(let r=0;r<brickRowCount;r++){const b=bricks[c][r];if(b.status===1){remaining++;const bx=c*(brickWidth+brickPadding)+brickOffsetLeft;const by=r*(brickHeight+brickPadding)+brickOffsetTop;b.x=bx;b.y=by;ctx.fillStyle=b.color;ctx.shadowColor=b.color;ctx.shadowBlur=8;ctx.fillRect(bx,by,brickWidth,brickHeight);ctx.shadowBlur=0;}}}ctx.fillStyle='#8B5CF6';ctx.shadowColor='#8B5CF6';ctx.shadowBlur=10;ctx.fillRect(paddle.x,paddle.y,paddle.width,paddle.height);ctx.shadowBlur=0;ctx.beginPath();ctx.arc(ball.x,ball.y,ball.radius,0,Math.PI*2);ctx.fillStyle='#10B981';ctx.shadowColor='#10B981';ctx.shadowBlur=12;ctx.fill();ctx.closePath();ctx.shadowBlur=0;for(let c=0;c<brickColumnCount;c++){for(let r=0;r<brickRowCount;r++){const b=bricks[c][r];if(b.status===1&&ball.x>b.x&&ball.x<b.x+brickWidth&&ball.y>b.y&&ball.y<b.y+brickHeight){ball.dy=-ball.dy;b.status=0;score+=20;scoreVal.textContent=score;if(window.NEXUS_GAME_SDK)window.NEXUS_GAME_SDK.sendScore(score);}}}if(remaining===0&&!gameOver){gameOver=true;if(window.NEXUS_GAME_SDK)window.NEXUS_GAME_SDK.gameOver(score+100,'win');return;}if(ball.x+ball.dx>canvas.width-ball.radius||ball.x+ball.dx<ball.radius)ball.dx=-ball.dx;if(ball.y+ball.dy<ball.radius){ball.dy=-ball.dy;}else if(ball.y+ball.dy>canvas.height-ball.radius-20){if(ball.x>paddle.x&&ball.x<paddle.x+paddle.width){const hit=(ball.x-(paddle.x+paddle.width/2))/(paddle.width/2);ball.dx=hit*5;ball.dy=-Math.abs(ball.dy);}else if(ball.y+ball.dy>canvas.height-ball.radius){lives--;livesVal.textContent=lives;if(lives<=0){gameOver=true;if(window.NEXUS_GAME_SDK)window.NEXUS_GAME_SDK.gameOver(score,'loss');return;}else{ball.x=200;ball.y=300;ball.dx=3;ball.dy=-3;}}}ball.x+=ball.dx;ball.y+=ball.dy;if(!gameOver)requestAnimationFrame(draw);}requestAnimationFrame(draw);</script></body></html>`,
  },
};

interface GamesStore {
  rooms: Record<string, RoomRecord>;
  roomCodes: Record<string, string>;
  matchmaking: Record<string, MatchmakingEntry>;
  stats: Record<string, UserStatsRecord>;
  leaderboards: Record<string, Record<string, LeaderboardRow>>;
  history: Record<string, HistoryRecord[]>;
  tournaments: Record<string, TournamentRecord>;
  processedNonces: Record<string, number>;
  dynamicGames: Record<string, DynamicGameRecord>;
  rewardLedger?: unknown[];
}

const DEFAULT_STORE: GamesStore = {
  rooms: {},
  roomCodes: {},
  matchmaking: {},
  stats: {},
  leaderboards: {},
  history: {},
  tournaments: {},
  processedNonces: {},
  dynamicGames: { ...DEFAULT_DYNAMIC_GAMES },
  rewardLedger: [],
};

let memoryStore: GamesStore | null = null;

function loadStore(): GamesStore {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(GAMES_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(GAMES_STORE_FILE, 'utf8')) as Partial<GamesStore>;
      memoryStore = {
        rooms: parsed.rooms || {},
        roomCodes: parsed.roomCodes || {},
        matchmaking: parsed.matchmaking || {},
        stats: parsed.stats || {},
        leaderboards: parsed.leaderboards || {},
        history: parsed.history || {},
        tournaments: parsed.tournaments || {},
        processedNonces: parsed.processedNonces || {},
        dynamicGames:
          parsed.dynamicGames && Object.keys(parsed.dynamicGames).length > 0
            ? parsed.dynamicGames
            : { ...DEFAULT_DYNAMIC_GAMES },
        rewardLedger: Array.isArray(parsed.rewardLedger) ? parsed.rewardLedger : [],
      };
      // Scrub legacy 500-char truncated data:image avatars on load so UI never receives corrupt images
      let scrubbed = false;
      for (const st of Object.values(memoryStore.stats)) {
        if (st && st.avatar) {
          const clean = sanitizeGameAvatar(st.avatar);
          if (clean !== st.avatar) {
            st.avatar = clean;
            scrubbed = true;
          }
        }
      }
      for (const gameMap of Object.values(memoryStore.leaderboards)) {
        for (const row of Object.values(gameMap || {})) {
          if (row && row.avatar) {
            const clean = sanitizeGameAvatar(row.avatar);
            if (clean !== row.avatar) {
              row.avatar = clean;
              scrubbed = true;
            }
          }
        }
      }
      if (scrubbed) {
        saveStore(memoryStore);
      }
      return memoryStore;
    }
  } catch {
    // ignore corrupt disk cache and start clean
  }
  memoryStore = {
    rooms: {},
    roomCodes: {},
    matchmaking: {},
    stats: {},
    leaderboards: {},
    history: {},
    tournaments: {},
    processedNonces: {},
    dynamicGames: { ...DEFAULT_DYNAMIC_GAMES },
    rewardLedger: [],
  };
  return memoryStore;
}

function saveStore(store: GamesStore): void {
  memoryStore = store;
  // Prune old nonces (> 7 days) & stale finished rooms (> 24h) to keep disk tidy
  const now = Date.now();
  const nonceEntries = Object.entries(store.processedNonces);
  if (nonceEntries.length > 3000) {
    for (const [k, ts] of nonceEntries) {
      if (now - ts > 7 * 86400_000) delete store.processedNonces[k];
    }
  }
  try {
    const tmp = `${GAMES_STORE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store), 'utf8');
    fs.renameSync(tmp, GAMES_STORE_FILE);
  } catch {
    // ignore read-only fs in ephemeral edge environments
  }
}

function getRtdbBaseUrl(): string {
  const cfg = readFirebaseAppletConfig(__dirname);
  const url = String(cfg?.databaseURL || '').trim().replace(/\/+$/, '');
  return url;
}

async function mirrorRtdb(
  relPath: string,
  method: 'PUT' | 'PATCH' | 'DELETE',
  payload: unknown,
  idToken?: string
): Promise<void> {
  const base = getRtdbBaseUrl();
  if (!base || !idToken) return;
  try {
    const cleanPath = relPath.replace(/^\/+/, '');
    const url = `${base}/${cleanPath}.json?auth=${encodeURIComponent(idToken)}`;
    await fetch(url, {
      method,
      headers: method === 'DELETE' ? undefined : { 'Content-Type': 'application/json' },
      body: method === 'DELETE' ? undefined : JSON.stringify(payload),
    }).catch(() => {});
  } catch {
    // RTDB mirror is best-effort; authoritative store remains intact
  }
}

function extractBearer(authHeader?: string): string {
  const h = String(authHeader || '').trim();
  if (!h.toLowerCase().startsWith('bearer ')) return '';
  return h.slice(7).trim();
}

function setNoCache(res: express.Response): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
}

function generateRoomCode(existing: Record<string, string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt++) {
    let out = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      out += chars[bytes[i] % chars.length];
    }
    if (!existing[out]) return out;
  }
  return `NX${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function isValidGameId(gameId: string, store: GamesStore): boolean {
  if (VALID_GAME_IDS.has(gameId)) return true;
  const dyn = store.dynamicGames?.[gameId];
  return Boolean(dyn && dyn.status !== 'disabled' && dyn.published !== false);
}

function getGameName(gameId: string, store: GamesStore): string {
  if (GAME_NAMES[gameId]) return GAME_NAMES[gameId];
  const dyn = store.dynamicGames?.[gameId];
  if (dyn) return dyn.name;
  return gameId;
}

function getMaxScore(gameId: string, store?: GamesStore): number {
  if (MAX_SCORE_BY_GAME[gameId]) return MAX_SCORE_BY_GAME[gameId];
  if (store?.dynamicGames?.[gameId]) {
    return store.dynamicGames[gameId].maxScore || 50000;
  }
  return 50000;
}

function getPointsPerWin(gameId: string, store?: GamesStore): number {
  if (POINTS_PER_WIN[gameId]) return POINTS_PER_WIN[gameId];
  if (store?.dynamicGames?.[gameId]) {
    return store.dynamicGames[gameId].pointsPerWin || 25;
  }
  return 20;
}

function sanitizeScore(
  raw: unknown,
  gameId: string,
  store?: GamesStore
): { ok: boolean; value: number; error?: string } {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, value: 0, error: 'Score must be a valid non-negative number.' };
  }
  const max = getMaxScore(gameId, store);
  if (num > max) {
    return {
      ok: false,
      value: 0,
      error: `Score ${num} exceeds verified ceiling (${max}) for ${gameId}.`,
    };
  }
  return { ok: true, value: Math.round(num) };
}

function recordPlayerResult(
  store: GamesStore,
  params: {
    uid: string;
    name: string;
    avatar: string;
    gameId: string;
    mode: 'solo' | 'bot' | 'pass_play' | 'online';
    outcome: 'win' | 'loss' | 'draw';
    score: number;
    opponentName?: string;
    durationSec?: number;
    roomId?: string;
    tournamentId?: string;
  }
): { pointsAwarded: number; stats: UserStatsRecord; lbRow: LeaderboardRow; historyItem: HistoryRecord } {
  const now = Date.now();
  const baseWinPts = getPointsPerWin(params.gameId, store);
  const multiplier = params.mode === 'online' ? 1.25 : 1;
  const pointsAwarded =
    params.outcome === 'win'
      ? Math.round(baseWinPts * multiplier)
      : params.outcome === 'draw'
        ? 5
        : 2;

  const cleanIncomingAvatar = sanitizeGameAvatar(params.avatar);
  const prev: UserStatsRecord = store.stats[params.uid] || {
    uid: params.uid,
    name: params.name || 'Player',
    avatar: cleanIncomingAvatar,
    totalPlayed: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    points: 0,
    currentStreak: 0,
    bestStreak: 0,
    updatedAtMs: now,
  };

  const nextStreak = params.outcome === 'win' ? (prev.currentStreak || 0) + 1 : 0;
  const nextStats: UserStatsRecord = {
    uid: params.uid,
    name: params.name || prev.name || 'Player',
    avatar: cleanIncomingAvatar || sanitizeGameAvatar(prev.avatar),
    totalPlayed: (prev.totalPlayed || 0) + 1,
    wins: (prev.wins || 0) + (params.outcome === 'win' ? 1 : 0),
    losses: (prev.losses || 0) + (params.outcome === 'loss' ? 1 : 0),
    draws: (prev.draws || 0) + (params.outcome === 'draw' ? 1 : 0),
    points: (prev.points || 0) + pointsAwarded,
    currentStreak: nextStreak,
    bestStreak: Math.max(prev.bestStreak || 0, nextStreak),
    updatedAtMs: now,
  };
  store.stats[params.uid] = nextStats;

  if (!store.leaderboards[params.gameId]) {
    store.leaderboards[params.gameId] = {};
  }
  const prevLb = store.leaderboards[params.gameId][params.uid] || {
    uid: params.uid,
    name: params.name || 'Player',
    avatar: cleanIncomingAvatar,
    bestScore: 0,
    wins: 0,
    points: 0,
    updatedAtMs: now,
  };
  const nextLb: LeaderboardRow = {
    uid: params.uid,
    name: params.name || prevLb.name || 'Player',
    avatar: cleanIncomingAvatar || sanitizeGameAvatar(prevLb.avatar) || nextStats.avatar,
    bestScore: Math.max(prevLb.bestScore || 0, params.score),
    wins: (prevLb.wins || 0) + (params.outcome === 'win' ? 1 : 0),
    points: (prevLb.points || 0) + pointsAwarded,
    updatedAtMs: now,
  };
  store.leaderboards[params.gameId][params.uid] = nextLb;

  const histItem: HistoryRecord = {
    id: `h_${now}_${crypto.randomBytes(3).toString('hex')}`,
    gameId: params.gameId,
    gameName: getGameName(params.gameId, store),
    mode: params.mode,
    outcome: params.outcome,
    score: params.score,
    pointsAwarded,
    opponentName: params.opponentName,
    durationSec: params.durationSec,
    roomId: params.roomId,
    tournamentId: params.tournamentId,
    playedAtMs: now,
  };
  const existingHist = store.history[params.uid] || [];
  store.history[params.uid] = [histItem, ...existingHist].slice(0, 60);

  return { pointsAwarded, stats: nextStats, lbRow: nextLb, historyItem: histItem };
}

function roundLabelForSize(roundSize: number): string {
  if (roundSize === 1) return 'Final';
  if (roundSize === 2) return 'Semi-Finals';
  if (roundSize === 4) return 'Quarter-Finals';
  return `Round of ${roundSize * 2}`;
}

function advanceTournamentWinner(
  tournament: TournamentRecord,
  matchId: string,
  winnerUid: string,
  resolvedByUid?: string
): void {
  const now = Date.now();
  const rounds = tournament.rounds || [];
  let foundRound = -1;
  let foundSlot = -1;
  let winnerName = tournament.participants?.[winnerUid]?.name || 'Champion';

  for (let r = 0; r < rounds.length; r++) {
    for (let s = 0; s < rounds[r].length; s++) {
      const node = rounds[r][s];
      if (node.matchId === matchId) {
        foundRound = r;
        foundSlot = s;
        if (node.player1Uid === winnerUid && node.player1Name) winnerName = node.player1Name;
        if (node.player2Uid === winnerUid && node.player2Name) winnerName = node.player2Name;
        node.winnerUid = winnerUid;
        node.winnerName = winnerName;
        node.status = 'completed';
        node.resolvedByUid = resolvedByUid;
        node.completedAtMs = now;
        break;
      }
    }
    if (foundRound !== -1) break;
  }

  if (foundRound === -1) return;

  if (foundRound + 1 < rounds.length) {
    const nextSlot = Math.floor(foundSlot / 2);
    const nextNode = rounds[foundRound + 1][nextSlot];
    if (nextNode) {
      if (foundSlot % 2 === 0) {
        nextNode.player1Uid = winnerUid;
        nextNode.player1Name = winnerName;
      } else {
        nextNode.player2Uid = winnerUid;
        nextNode.player2Name = winnerName;
      }
      if (nextNode.player1Uid && nextNode.player2Uid && nextNode.status === 'pending') {
        nextNode.status = 'ready';
      }
    }
  } else {
    // Final match finished — crown tournament winner
    tournament.status = 'completed';
    tournament.winnerUid = winnerUid;
    tournament.winnerName = winnerName;
    tournament.completedAtMs = now;
  }
  tournament.updatedAtMs = now;
}

function buildSeededRounds(
  tournament: TournamentRecord,
  statsMap: Record<string, UserStatsRecord>
): TournamentMatchNode[][] {
  const activeParts = Object.values(tournament.participants || {}).filter(
    (p) => !tournament.suspendedUids?.[p.uid]
  );
  const seeded = [...activeParts].sort((a, b) => {
    const pa = statsMap[a.uid]?.points ?? a.pointsAtJoin ?? 0;
    const pb = statsMap[b.uid]?.points ?? b.pointsAtJoin ?? 0;
    if (pb !== pa) return pb - pa;
    return a.joinedAtMs - b.joinedAtMs;
  });

  seeded.forEach((p, idx) => {
    p.seed = idx + 1;
  });

  const count = Math.max(2, seeded.length);
  let bracketSize = 2;
  while (bracketSize < count) bracketSize *= 2;
  const numRounds = Math.round(Math.log2(bracketSize));

  // Standard seeded pairing order: 1 vs N, 2 vs N-1...
  const firstRoundCount = bracketSize / 2;
  const round1: TournamentMatchNode[] = [];
  for (let s = 0; s < firstRoundCount; s++) {
    const p1 = seeded[s];
    const p2 = seeded[bracketSize - 1 - s];
    const hasBoth = Boolean(p1 && p2);
    const byeWinner = p1 && !p2 ? p1 : !p1 && p2 ? p2 : undefined;
    round1.push({
      matchId: `m_r0_${s}`,
      roundIndex: 0,
      roundLabel: roundLabelForSize(firstRoundCount),
      slotIndex: s,
      player1Uid: p1?.uid,
      player1Name: p1?.name,
      player2Uid: p2?.uid,
      player2Name: p2?.name,
      winnerUid: byeWinner?.uid,
      winnerName: byeWinner?.name,
      status: hasBoth ? 'ready' : byeWinner ? 'bye' : 'pending',
    });
  }

  const rounds: TournamentMatchNode[][] = [round1];
  for (let r = 1; r < numRounds; r++) {
    const matchCount = bracketSize / Math.pow(2, r + 1);
    const nodes: TournamentMatchNode[] = [];
    for (let s = 0; s < matchCount; s++) {
      nodes.push({
        matchId: `m_r${r}_${s}`,
        roundIndex: r,
        roundLabel: roundLabelForSize(matchCount),
        slotIndex: s,
        status: 'pending',
      });
    }
    rounds.push(nodes);
  }

  // Propagate round-1 BYEs cleanly into round 2
  round1.forEach((node, s) => {
    if (node.status === 'bye' && node.winnerUid && rounds[1]) {
      const nextNode = rounds[1][Math.floor(s / 2)];
      if (nextNode) {
        if (s % 2 === 0) {
          nextNode.player1Uid = node.winnerUid;
          nextNode.player1Name = node.winnerName;
        } else {
          nextNode.player2Uid = node.winnerUid;
          nextNode.player2Name = node.winnerName;
        }
        if (nextNode.player1Uid && nextNode.player2Uid) {
          nextNode.status = 'ready';
        }
      }
    }
  });

  return rounds;
}

export function registerGameRoutes(app: express.Application): void {
  // === ROOMS ===
  app.get('/api/games/rooms', async (req, res) => {
    setNoCache(res);
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const rooms = Object.values(store.rooms)
        .filter((r) => Date.now() - r.updatedAtMs < 6 * 3600_000)
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        .slice(0, 40);
      res.json({ ok: true, rooms });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.get('/api/games/rooms/:roomId', async (req, res) => {
    setNoCache(res);
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const room = store.rooms[req.params.roomId];
      if (!room) {
        res.status(404).json({ ok: false, error: 'Game room not found.' });
        return;
      }
      res.json({ ok: true, room });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/rooms', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as Record<string, unknown>;
      const gameId = String(body.gameId || '').trim();
      const store = loadStore();
      if (!isValidGameId(gameId, store)) {
        res.status(400).json({ ok: false, error: 'Invalid game identifier.' });
        return;
      }
      const difficulty =
        body.difficulty === 'easy' || body.difficulty === 'hard' ? body.difficulty : 'medium';
      const now = Date.now();
      const roomId = `rm_${now}_${crypto.randomBytes(3).toString('hex')}`;
      const code = generateRoomCode(store.roomCodes);
      const seed = crypto.randomInt(1, 2_000_000_000);
      const hostName =
        typeof body.hostName === 'string' && body.hostName.trim()
          ? body.hostName.trim().slice(0, 48)
          : authUser.email?.split('@')[0] || 'Player 1';
      const hostAvatar = sanitizeGameAvatar(body.hostAvatar);

      const room: RoomRecord = {
        roomId,
        code,
        gameId,
        status: 'waiting',
        hostUid: authUser.uid,
        difficulty,
        turnUid: authUser.uid,
        seed,
        moveSeq: 0,
        players: {
          [authUser.uid]: {
            uid: authUser.uid,
            name: hostName,
            avatar: hostAvatar,
            ready: true,
            connected: true,
            score: 0,
            joinedAtMs: now,
            lastActiveMs: now,
          },
        },
        boardState:
          body.initialBoardState && typeof body.initialBoardState === 'object'
            ? { ...(body.initialBoardState as Record<string, unknown>), seed }
            : { seed },
        createdAtMs: now,
        updatedAtMs: now,
      };

      store.rooms[roomId] = room;
      store.roomCodes[code] = roomId;
      saveStore(store);

      void mirrorRtdb(`game_rooms/${roomId}`, 'PUT', room, idToken);
      void mirrorRtdb(`game_room_codes/${code}`, 'PUT', roomId, idToken);

      res.json({ ok: true, room });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/rooms/join', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as Record<string, unknown>;
      const rawCode = String(body.codeOrRoomId || '').trim();
      if (!rawCode) {
        res.status(400).json({ ok: false, error: 'Room code or room ID is required.' });
        return;
      }

      const store = loadStore();
      const roomId = rawCode.startsWith('rm_') ? rawCode : store.roomCodes[rawCode.toUpperCase()];
      const room = roomId ? store.rooms[roomId] : undefined;
      if (!room) {
        res.status(404).json({ ok: false, error: 'Room not found. Verify the 6-character code.' });
        return;
      }
      if (room.status === 'finished') {
        res.status(409).json({ ok: false, error: 'This match has already finished.' });
        return;
      }

      const playerUids = Object.keys(room.players);
      if (!room.players[authUser.uid] && playerUids.length >= 2) {
        res.status(409).json({ ok: false, error: 'This multiplayer room is already full (2/2).' });
        return;
      }

      const now = Date.now();
      const playerName =
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, 48)
          : authUser.email?.split('@')[0] || 'Player 2';
      const playerAvatar = sanitizeGameAvatar(body.avatar);

      const existing = room.players[authUser.uid];
      room.players[authUser.uid] = {
        uid: authUser.uid,
        name: playerName,
        avatar: playerAvatar || sanitizeGameAvatar(existing?.avatar),
        ready: existing ? existing.ready : Boolean(body.autoReady),
        connected: true,
        score: existing?.score || 0,
        joinedAtMs: existing?.joinedAtMs || now,
        lastActiveMs: now,
      };

      const allPlayers = Object.values(room.players);
      if (room.status === 'waiting' && allPlayers.length >= 2 && allPlayers.every((p) => p.ready)) {
        room.status = 'active';
        room.startedAtMs = room.startedAtMs || now;
      }
      room.updatedAtMs = now;
      saveStore(store);

      void mirrorRtdb(`game_rooms/${room.roomId}`, 'PUT', room, idToken);
      res.json({ ok: true, room });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/rooms/:roomId/ready', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const room = store.rooms[req.params.roomId];
      if (!room) {
        res.status(404).json({ ok: false, error: 'Room not found.' });
        return;
      }
      const player = room.players[authUser.uid];
      if (!player) {
        res.status(403).json({ ok: false, error: 'You are not a participant in this room.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const ready = typeof body.ready === 'boolean' ? body.ready : !player.ready;
      const now = Date.now();
      player.ready = ready;
      player.connected = true;
      player.lastActiveMs = now;

      const allPlayers = Object.values(room.players);
      if (room.status === 'waiting' && allPlayers.length >= 2 && allPlayers.every((p) => p.ready)) {
        room.status = 'active';
        room.startedAtMs = room.startedAtMs || now;
      }
      room.updatedAtMs = now;
      saveStore(store);

      void mirrorRtdb(`game_rooms/${room.roomId}`, 'PUT', room, idToken);
      res.json({ ok: true, room });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/rooms/:roomId/move', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const room = store.rooms[req.params.roomId];
      if (!room) {
        res.status(404).json({ ok: false, error: 'Room not found.' });
        return;
      }
      const player = room.players[authUser.uid];
      if (!player) {
        res.status(403).json({ ok: false, error: 'Only room participants can submit moves.' });
        return;
      }
      if (room.status !== 'active') {
        res.status(409).json({
          ok: false,
          error:
            room.status === 'waiting'
              ? 'Match has not started yet — wait for both players to mark Ready.'
              : 'Match has already finished.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const isTurnBased = TURN_STRICT_GAMES.has(room.gameId);
      const enforceTurn =
        typeof body.enforceTurn === 'boolean' ? body.enforceTurn : isTurnBased;

      if (enforceTurn && room.turnUid && room.turnUid !== authUser.uid) {
        res.status(403).json({ ok: false, error: 'Not your turn yet.' });
        return;
      }

      if (body.expectedMoveSeq !== undefined && Number(body.expectedMoveSeq) !== room.moveSeq) {
        res.status(409).json({
          ok: false,
          error: 'Board state changed concurrently. Syncing latest state.',
          room,
        });
        return;
      }

      const now = Date.now();
      player.connected = true;
      player.lastActiveMs = now;

      if (body.playerScore !== undefined) {
        const sCheck = sanitizeScore(body.playerScore, room.gameId);
        if (!sCheck.ok) {
          res.status(400).json({ ok: false, error: sCheck.error });
          return;
        }
        player.score = sCheck.value;
      }

      if (body.boardStatePatch && typeof body.boardStatePatch === 'object') {
        const patch = body.boardStatePatch as Record<string, unknown>;
        const nextBoard = { ...(room.boardState || {}) };
        for (const [k, v] of Object.entries(patch)) {
          if (k === 'scores' && v && typeof v === 'object') {
            const incomingScores = v as Record<string, unknown>;
            const prevScores: Record<string, number> =
              nextBoard.scores && typeof nextBoard.scores === 'object'
                ? { ...(nextBoard.scores as Record<string, number>) }
                : {};
            const myRaw = incomingScores[authUser.uid];
            if (myRaw !== undefined) {
              const sCheck = sanitizeScore(myRaw, room.gameId);
              if (!sCheck.ok) {
                res.status(400).json({ ok: false, error: sCheck.error });
                return;
              }
              prevScores[authUser.uid] = sCheck.value;
              player.score = sCheck.value;
            }
            if (authUser.uid === room.hostUid) {
              for (const [uidKey, val] of Object.entries(incomingScores)) {
                if (room.players[uidKey]) {
                  const chk = sanitizeScore(val, room.gameId);
                  if (chk.ok) prevScores[uidKey] = chk.value;
                }
              }
            }
            nextBoard.scores = prevScores;
          } else if (
            (k === 'progress' || k === 'alive' || k === 'paddles' || k === 'picks' || k === 'finishedBy') &&
            v &&
            typeof v === 'object' &&
            !Array.isArray(v)
          ) {
            const prevMap =
              nextBoard[k] && typeof nextBoard[k] === 'object' && !Array.isArray(nextBoard[k])
                ? { ...(nextBoard[k] as Record<string, unknown>) }
                : {};
            Object.assign(prevMap, v as Record<string, unknown>);
            nextBoard[k] = prevMap;
          } else {
            nextBoard[k] = v;
          }
        }
        nextBoard.seed = room.seed;
        room.boardState = nextBoard;
      } else if (body.boardState && typeof body.boardState === 'object') {
        room.boardState = { ...(body.boardState as Record<string, unknown>), seed: room.seed };
      }

      if (typeof body.nextTurnUid === 'string' && room.players[body.nextTurnUid]) {
        room.turnUid = body.nextTurnUid;
      }

      room.moveSeq = (room.moveSeq || 0) + 1;
      room.updatedAtMs = now;
      saveStore(store);

      void mirrorRtdb(`game_rooms/${room.roomId}`, 'PUT', room, idToken);
      res.json({ ok: true, room });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/rooms/:roomId/heartbeat', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const room = store.rooms[req.params.roomId];
      if (!room || !room.players[authUser.uid]) {
        res.status(404).json({ ok: false, error: 'Room or player not found.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const connected = typeof body.connected === 'boolean' ? body.connected : true;
      const now = Date.now();
      room.players[authUser.uid].connected = connected;
      if (connected) {
        room.players[authUser.uid].lastActiveMs = now;
      }
      room.updatedAtMs = now;
      saveStore(store);

      void mirrorRtdb(
        `game_rooms/${room.roomId}/players/${authUser.uid}`,
        'PATCH',
        { connected, lastActiveMs: room.players[authUser.uid].lastActiveMs },
        idToken
      );
      res.json({ ok: true, room });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/rooms/:roomId/claim-forfeit', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const room = store.rooms[req.params.roomId];
      if (!room) {
        res.status(404).json({ ok: false, error: 'Room not found.' });
        return;
      }
      if (!room.players[authUser.uid]) {
        res.status(403).json({ ok: false, error: 'Only room participants can claim forfeit.' });
        return;
      }
      if (room.status !== 'active') {
        res.json({ ok: true, room, alreadyFinished: room.status === 'finished' });
        return;
      }

      const opp = Object.values(room.players).find((p) => p.uid !== authUser.uid);
      if (!opp) {
        res.status(400).json({ ok: false, error: 'No opponent in room yet.' });
        return;
      }
      const now = Date.now();
      const elapsedOfflineMs = now - (opp.lastActiveMs || now);
      if (opp.connected && elapsedOfflineMs < 25000) {
        res.status(409).json({
          ok: false,
          error: 'Opponent is still within the 25-second reconnect grace window.',
          remainingMs: Math.max(0, 25000 - elapsedOfflineMs),
        });
        return;
      }
      if (!opp.connected && elapsedOfflineMs < 25000) {
        res.status(409).json({
          ok: false,
          error: `Wait ${Math.ceil((25000 - elapsedOfflineMs) / 1000)}s for opponent reconnect grace window.`,
          remainingMs: 25000 - elapsedOfflineMs,
        });
        return;
      }

      room.status = 'finished';
      room.winnerUid = authUser.uid;
      room.forfeitByUid = opp.uid;
      room.finishedAtMs = now;
      room.updatedAtMs = now;

      const dur = room.startedAtMs ? Math.max(1, Math.round((now - room.startedAtMs) / 1000)) : undefined;
      const p1Res = recordPlayerResult(store, {
        uid: authUser.uid,
        name: room.players[authUser.uid].name,
        avatar: room.players[authUser.uid].avatar,
        gameId: room.gameId,
        mode: 'online',
        outcome: 'win',
        score: room.players[authUser.uid].score || 100,
        opponentName: opp.name,
        durationSec: dur,
        roomId: room.roomId,
        tournamentId: room.tournamentId,
      });
      const p2Res = recordPlayerResult(store, {
        uid: opp.uid,
        name: opp.name,
        avatar: opp.avatar,
        gameId: room.gameId,
        mode: 'online',
        outcome: 'loss',
        score: opp.score || 0,
        opponentName: room.players[authUser.uid].name,
        durationSec: dur,
        roomId: room.roomId,
        tournamentId: room.tournamentId,
      });

      if (room.tournamentId && room.tournamentMatchId && store.tournaments[room.tournamentId]) {
        advanceTournamentWinner(
          store.tournaments[room.tournamentId],
          room.tournamentMatchId,
          authUser.uid
        );
        onTournamentRoomFinished(store, room, idToken, mirrorRtdb);
        void mirrorRtdb(
          `game_tournaments/${room.tournamentId}`,
          'PUT',
          store.tournaments[room.tournamentId],
          idToken
        );
      }

      saveStore(store);
      void mirrorRtdb(`game_rooms/${room.roomId}`, 'PUT', room, idToken);
      void mirrorRtdb(`game_user_stats/${authUser.uid}`, 'PUT', p1Res.stats, idToken);
      void mirrorRtdb(`game_user_stats/${opp.uid}`, 'PUT', p2Res.stats, idToken);

      const bankXp = await creditGameXpReward({
        uid: authUser.uid,
        playerName: room.players[authUser.uid].name,
        idToken,
        outcome: 'win',
        isOnlineGame: true,
        isTournament: Boolean(room.tournamentId),
        sourceKey: `room_forfeit:${room.roomId}:${authUser.uid}`,
        description: `Won ${room.gameId} online match vs ${opp.name} (forfeit)`,
      }).catch(() => ({ ok: false, xpAwarded: 0 }));

      res.json({ ok: true, room, pointsAwarded: p1Res.pointsAwarded, bankXpAwarded: bankXp.xpAwarded });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/rooms/:roomId/finish', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const room = store.rooms[req.params.roomId];
      if (!room) {
        res.status(404).json({ ok: false, error: 'Room not found.' });
        return;
      }
      if (!room.players[authUser.uid]) {
        res.status(403).json({ ok: false, error: 'Only match participants can finish a room.' });
        return;
      }
      if (room.status === 'finished') {
        res.json({ ok: true, room, alreadyFinished: true });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const winnerUid = String(body.winnerUid || '').trim();
      if (winnerUid !== 'draw' && !room.players[winnerUid]) {
        res.status(400).json({ ok: false, error: 'Invalid winner UID for this room.' });
        return;
      }

      const scoresMap =
        body.scores && typeof body.scores === 'object'
          ? (body.scores as Record<string, unknown>)
          : {};
      for (const [uidKey, rawScore] of Object.entries(scoresMap)) {
        if (room.players[uidKey]) {
          const check = sanitizeScore(rawScore, room.gameId);
          if (!check.ok) {
            res.status(400).json({ ok: false, error: check.error });
            return;
          }
          room.players[uidKey].score = check.value;
        }
      }

      const now = Date.now();
      room.status = 'finished';
      room.winnerUid = winnerUid;
      room.finishedAtMs = now;
      room.updatedAtMs = now;
      if (body.finalBoardState && typeof body.finalBoardState === 'object') {
        room.boardState = {
          ...(body.finalBoardState as Record<string, unknown>),
          seed: room.seed,
        };
      }

      const dur = room.startedAtMs ? Math.max(1, Math.round((now - room.startedAtMs) / 1000)) : undefined;
      const participants = Object.values(room.players);
      const awards: Record<string, number> = {};

      for (const p of participants) {
        const opp = participants.find((o) => o.uid !== p.uid);
        const outcome: 'win' | 'loss' | 'draw' =
          winnerUid === 'draw' ? 'draw' : winnerUid === p.uid ? 'win' : 'loss';
        const r = recordPlayerResult(store, {
          uid: p.uid,
          name: p.name,
          avatar: p.avatar,
          gameId: room.gameId,
          mode: 'online',
          outcome,
          score: p.score || 0,
          opponentName: opp?.name,
          durationSec: dur,
          roomId: room.roomId,
          tournamentId: room.tournamentId,
        });
        awards[p.uid] = r.pointsAwarded;
        void mirrorRtdb(`game_user_stats/${p.uid}`, 'PUT', r.stats, idToken);
        void mirrorRtdb(`game_leaderboards/${room.gameId}/${p.uid}`, 'PUT', r.lbRow, idToken);
        void mirrorRtdb(`game_history/${p.uid}/${r.historyItem.id}`, 'PUT', r.historyItem, idToken);
      }

      if (
        room.tournamentId &&
        room.tournamentMatchId &&
        winnerUid !== 'draw' &&
        store.tournaments[room.tournamentId]
      ) {
        advanceTournamentWinner(
          store.tournaments[room.tournamentId],
          room.tournamentMatchId,
          winnerUid
        );
        onTournamentRoomFinished(store, room, idToken, mirrorRtdb);
        void mirrorRtdb(
          `game_tournaments/${room.tournamentId}`,
          'PUT',
          store.tournaments[room.tournamentId],
          idToken
        );
      }

      saveStore(store);
      void mirrorRtdb(`game_rooms/${room.roomId}`, 'PUT', room, idToken);

      const bankXpAwards: Record<string, number> = {};
      for (const p of participants) {
        const outcome: 'win' | 'loss' | 'draw' =
          winnerUid === 'draw' ? 'draw' : winnerUid === p.uid ? 'win' : 'loss';
        const resXp = await creditGameXpReward({
          uid: p.uid,
          playerName: p.name,
          idToken: p.uid === authUser.uid ? idToken : undefined,
          outcome,
          isOnlineGame: true,
          isTournament: Boolean(room.tournamentId),
          sourceKey: `room_finish:${room.roomId}:${p.uid}`,
          description: `Online ${room.gameId} (${outcome.toUpperCase()})`,
        }).catch(() => ({ ok: false, xpAwarded: 0 }));
        bankXpAwards[p.uid] = resXp.xpAwarded;
      }

      res.json({ ok: true, room, awards, bankXpAwards });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.delete('/api/games/rooms/:roomId', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const room = store.rooms[req.params.roomId];
      if (!room) {
        res.json({ ok: true });
        return;
      }
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (room.hostUid !== authUser.uid && !isAdmin) {
        res.status(403).json({ ok: false, error: 'Only host or admin can close this room.' });
        return;
      }
      delete store.rooms[room.roomId];
      if (room.code) delete store.roomCodes[room.code];
      saveStore(store);

      void mirrorRtdb(`game_rooms/${room.roomId}`, 'DELETE', null, idToken);
      if (room.code) void mirrorRtdb(`game_room_codes/${room.code}`, 'DELETE', null, idToken);
      res.json({ ok: true });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === SOLO / BOT VERIFIED COMPLETION ===
  app.post('/api/games/complete-match', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as Record<string, unknown>;
      const gameId = String(body.gameId || '').trim();
      const store = loadStore();
      if (!isValidGameId(gameId, store)) {
        res.status(400).json({ ok: false, error: 'Invalid game identifier.' });
        return;
      }
      const mode =
        body.mode === 'bot' || body.mode === 'pass_play' || body.mode === 'solo'
          ? body.mode
          : 'solo';
      const outcome =
        body.outcome === 'win' || body.outcome === 'loss' || body.outcome === 'draw'
          ? body.outcome
          : null;
      if (!outcome) {
        res.status(400).json({ ok: false, error: 'Valid match outcome is required.' });
        return;
      }
      const sCheck = sanitizeScore(body.score ?? 0, gameId, store);
      if (!sCheck.ok) {
        res.status(400).json({ ok: false, error: sCheck.error });
        return;
      }
      const nonce = typeof body.matchNonce === 'string' ? body.matchNonce.trim().slice(0, 80) : '';
      if (nonce && store.processedNonces[`${authUser.uid}:${nonce}`]) {
        res.json({
          ok: true,
          duplicate: true,
          stats: store.stats[authUser.uid] || null,
        });
        return;
      }
      if (nonce) {
        store.processedNonces[`${authUser.uid}:${nonce}`] = Date.now();
      }

      const playerName =
        typeof body.playerName === 'string' && body.playerName.trim()
          ? body.playerName.trim().slice(0, 48)
          : authUser.email?.split('@')[0] || 'Player';
      const avatar = sanitizeGameAvatar(body.playerAvatar);
      const oppName = typeof body.opponentName === 'string' ? body.opponentName.slice(0, 48) : undefined;
      const dur =
        typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
          ? Math.max(1, Math.min(86400, Math.round(body.durationSec)))
          : undefined;

      const result = recordPlayerResult(store, {
        uid: authUser.uid,
        name: playerName,
        avatar,
        gameId,
        mode,
        outcome,
        score: sCheck.value,
        opponentName: oppName,
        durationSec: dur,
      });

      saveStore(store);
      void mirrorRtdb(`game_user_stats/${authUser.uid}`, 'PUT', result.stats, idToken);
      void mirrorRtdb(`game_leaderboards/${gameId}/${authUser.uid}`, 'PUT', result.lbRow, idToken);
      void mirrorRtdb(`game_history/${authUser.uid}/${result.historyItem.id}`, 'PUT', result.historyItem, idToken);

      const sourceKey = nonce
        ? `solo_nonce:${authUser.uid}:${nonce}`
        : `solo_hist:${result.historyItem.id}`;
      const bankXp = await creditGameXpReward({
        uid: authUser.uid,
        playerName,
        idToken,
        outcome,
        isOnlineGame: false,
        sourceKey,
        description: `${gameId} (${mode}) — ${outcome.toUpperCase()}`,
      }).catch(() => ({ ok: false, xpAwarded: 0 }));

      res.json({
        ok: true,
        pointsAwarded: result.pointsAwarded,
        bankXpAwarded: bankXp.xpAwarded,
        stats: result.stats,
        historyItem: result.historyItem,
      });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === FAIR MATCHMAKING QUEUE ===
  app.post('/api/games/matchmaking/join', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as Record<string, unknown>;
      const gameId = String(body.gameId || '').trim();
      const store = loadStore();
      if (!isValidGameId(gameId, store)) {
        res.status(400).json({ ok: false, error: 'Invalid game identifier.' });
        return;
      }
      const difficulty =
        body.difficulty === 'easy' || body.difficulty === 'hard' ? body.difficulty : 'medium';
      const playerName =
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, 48)
          : authUser.email?.split('@')[0] || 'Player';
      const playerAvatar = sanitizeGameAvatar(body.avatar);

      const now = Date.now();
      const myPoints = store.stats[authUser.uid]?.points ?? 0;

      // Clear expired entries (> 3 minutes)
      for (const [k, item] of Object.entries(store.matchmaking)) {
        if (!item.matchedRoomId && now - item.joinedAtMs > 180_000) {
          delete store.matchmaking[k];
        }
      }

      const existing = store.matchmaking[authUser.uid];
      if (existing?.matchedRoomId && store.rooms[existing.matchedRoomId]?.status !== 'finished') {
        res.json({
          ok: true,
          status: 'matched',
          room: store.rooms[existing.matchedRoomId],
        });
        return;
      }

      // Find best candidate waiting on the same gameId
      const candidates = Object.values(store.matchmaking).filter(
        (c) => c.uid !== authUser.uid && c.gameId === gameId && !c.matchedRoomId
      );

      let matchedOpp: MatchmakingEntry | null = null;
      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          const diffA = Math.abs(a.points - myPoints);
          const diffB = Math.abs(b.points - myPoints);
          return diffA - diffB;
        });
        const best = candidates[0];
        const waitSec = Math.max(0, (now - best.joinedAtMs) / 1000);
        const tolerance = waitSec >= 10 ? 10000 : 150 + waitSec * 50;
        if (Math.abs(best.points - myPoints) <= tolerance) {
          matchedOpp = best;
        }
      }

      if (matchedOpp) {
        const roomId = `rm_${now}_${crypto.randomBytes(3).toString('hex')}`;
        const code = generateRoomCode(store.roomCodes);
        const seed = crypto.randomInt(1, 2_000_000_000);
        const room: RoomRecord = {
          roomId,
          code,
          gameId,
          status: 'active',
          hostUid: matchedOpp.uid,
          difficulty,
          turnUid: matchedOpp.uid,
          seed,
          startedAtMs: now,
          moveSeq: 0,
          players: {
            [matchedOpp.uid]: {
              uid: matchedOpp.uid,
              name: matchedOpp.name,
              avatar: matchedOpp.avatar,
              ready: true,
              connected: true,
              score: 0,
              joinedAtMs: matchedOpp.joinedAtMs,
              lastActiveMs: now,
            },
            [authUser.uid]: {
              uid: authUser.uid,
              name: playerName,
              avatar: playerAvatar,
              ready: true,
              connected: true,
              score: 0,
              joinedAtMs: now,
              lastActiveMs: now,
            },
          },
          boardState: { seed },
          createdAtMs: now,
          updatedAtMs: now,
        };
        store.rooms[roomId] = room;
        store.roomCodes[code] = roomId;
        matchedOpp.matchedRoomId = roomId;
        matchedOpp.matchedAtMs = now;
        store.matchmaking[authUser.uid] = {
          uid: authUser.uid,
          name: playerName,
          avatar: playerAvatar,
          gameId,
          difficulty,
          points: myPoints,
          joinedAtMs: now,
          matchedRoomId: roomId,
          matchedAtMs: now,
        };
        saveStore(store);

        void mirrorRtdb(`game_rooms/${roomId}`, 'PUT', room, idToken);
        void mirrorRtdb(`game_room_codes/${code}`, 'PUT', roomId, idToken);

        res.json({ ok: true, status: 'matched', room });
        return;
      }

      store.matchmaking[authUser.uid] = {
        uid: authUser.uid,
        name: playerName,
        avatar: playerAvatar,
        gameId,
        difficulty,
        points: myPoints,
        joinedAtMs: now,
      };
      saveStore(store);
      res.json({ ok: true, status: 'searching', queueCount: candidates.length + 1 });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.get('/api/games/matchmaking/status', async (req, res) => {
    setNoCache(res);
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const entry = store.matchmaking[authUser.uid];
      if (!entry) {
        res.json({ ok: true, status: 'idle' });
        return;
      }
      if (entry.matchedRoomId && store.rooms[entry.matchedRoomId]) {
        const room = store.rooms[entry.matchedRoomId];
        delete store.matchmaking[authUser.uid];
        saveStore(store);
        res.json({ ok: true, status: 'matched', room });
        return;
      }
      res.json({ ok: true, status: 'searching', joinedAtMs: entry.joinedAtMs });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/matchmaking/cancel', async (req, res) => {
    setNoCache(res);
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      delete store.matchmaking[authUser.uid];
      saveStore(store);
      res.json({ ok: true });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === STATS & LEADERBOARD ===
  app.get('/api/games/stats', async (req, res) => {
    setNoCache(res);
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      res.json({
        ok: true,
        stats: store.stats[authUser.uid] || null,
        history: store.history[authUser.uid] || [],
      });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.get('/api/games/leaderboard', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      await verifyFirebaseBearerToken(req.headers.authorization);
      const gameId = String(req.query.gameId || 'overall').trim();
      const store = loadStore();
      if (gameId === 'overall') {
        const baseRows = Object.values(store.stats)
          .map((r) => ({
            ...r,
            avatar: sanitizeGameAvatar(r.avatar),
          }))
          .sort((a, b) => (b.points || 0) - (a.points || 0))
          .slice(0, 50);
        const rows = await enrichRowsWithFirestoreAvatars(
          baseRows,
          idToken,
          store.stats,
          () => saveStore(store)
        );
        res.json({ ok: true, rows });
        return;
      }
      const baseRows = Object.values(store.leaderboards[gameId] || {})
        .map((r) => ({
          ...r,
          avatar: sanitizeGameAvatar(r.avatar) || sanitizeGameAvatar(store.stats[r.uid]?.avatar),
        }))
        .sort((a, b) => (b.points || 0) - (a.points || 0))
        .slice(0, 50);
      const rows = await enrichRowsWithFirestoreAvatars(
        baseRows,
        idToken,
        store.stats,
        () => saveStore(store)
      );
      res.json({ ok: true, rows });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/games/admin/reset-leaderboard', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const gameId = String(body.gameId || 'overall').trim();
      const targetUid = typeof body.uid === 'string' && body.uid.trim() ? body.uid.trim() : '';
      const store = loadStore();
      if (gameId === 'overall') {
        if (targetUid) delete store.stats[targetUid];
        else store.stats = {};
        void mirrorRtdb(
          targetUid ? `game_user_stats/${targetUid}` : 'game_user_stats',
          'DELETE',
          null,
          idToken
        );
      } else {
        if (targetUid && store.leaderboards[gameId]) delete store.leaderboards[gameId][targetUid];
        else delete store.leaderboards[gameId];
        void mirrorRtdb(
          targetUid ? `game_leaderboards/${gameId}/${targetUid}` : `game_leaderboards/${gameId}`,
          'DELETE',
          null,
          idToken
        );
      }
      saveStore(store);
      res.json({ ok: true });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // === ESPORTS & TOURNAMENT SYSTEM ===
  registerEsportsRoutes(app, {
    loadStore,
    saveStore,
    mirrorRtdb,
    extractBearer,
    setNoCache,
    generateRoomCode,
    isValidGameId,
    getGameName,
    validGameIds: VALID_GAME_IDS,
    buildSeededRounds,
    advanceTournamentWinner,
  });

  // === NEXUS GAME LEADERBOARD PRO ===
  registerLeaderboardProRoutes(app, {
    loadStore,
    saveStore,
    extractBearer,
    setNoCache,
  });

  // === DYNAMIC GAME MANAGEMENT CRUD ===
  app.get('/api/games/dynamic', async (req, res) => {
    setNoCache(res);
    try {
      const store = loadStore();
      const includeAll = req.query.includeAll === 'true';
      let games = Object.values(store.dynamicGames || {});
      if (!includeAll) {
        games = games.filter((g) => g.published !== false && g.status !== 'disabled');
      }
      // Sort games by displayOrder (ascending) then createdAtMs (descending)
      games.sort((a, b) => {
        const orderA = typeof a.displayOrder === 'number' ? a.displayOrder : 999;
        const orderB = typeof b.displayOrder === 'number' ? b.displayOrder : 999;
        if (orderA !== orderB) return orderA - orderB;
        return (b.createdAtMs || 0) - (a.createdAtMs || 0);
      });
      res.json({ ok: true, games });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to fetch dynamic games',
      });
    }
  });

  app.post('/api/games/dynamic', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required to add or upload games.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const name = String(body.name || '').trim().slice(0, 80);
      if (!name) {
        res.status(400).json({ ok: false, error: 'Game name is required.' });
        return;
      }
      const rawId = String(body.id || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
        .slice(0, 40);
      const id =
        rawId && !VALID_GAME_IDS.has(rawId)
          ? rawId
          : `dyn_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;

      const desc = String(body.description || body.tagline || '').trim().slice(0, 500);
      const rules = String(body.rules || '').trim().slice(0, 5000);
      const category = String(body.category || 'arcade').trim().toLowerCase().slice(0, 40) || 'arcade';
      const templateKind = String(body.templateKind || 'meteor_dodge').trim();

      // If no custom HTML5 bundle provided, automatically generate a rich playable game!
      let html5Bundle =
        typeof body.html5Bundle === 'string' && body.html5Bundle.trim()
          ? body.html5Bundle
          : typeof body.htmlContent === 'string' && body.htmlContent.trim()
            ? body.htmlContent
            : '';

      if (!html5Bundle.trim()) {
        html5Bundle = generatePlayableGameBundle({
          name,
          category,
          rules,
          description: desc,
          templateKind,
        });
      }

      const store = loadStore();
      const now = Date.now();
      const iconEmoji = String(body.iconEmoji || body.emoji || '🎮').trim().slice(0, 8);
      const isPub = body.published !== false && body.status !== 'disabled';
      const logoUrl = typeof body.logoUrl === 'string' ? body.logoUrl.trim().slice(0, 65536) : '';
      const bannerUrl = typeof body.bannerUrl === 'string' ? body.bannerUrl.trim().slice(0, 65536) : '';
      const displayOrder = typeof body.displayOrder === 'number' ? body.displayOrder : 0;

      const gameRecord: DynamicGameRecord = {
        id,
        name,
        tagline: desc || 'In-App Community Game',
        description: desc,
        category,
        rules,
        logoUrl,
        bannerUrl,
        emoji: iconEmoji,
        iconEmoji,
        badge: typeof body.badge === 'string' ? body.badge.trim().slice(0, 20) : 'CUSTOM',
        bannerBg:
          typeof body.bannerBg === 'string'
            ? body.bannerBg.trim().slice(0, 100)
            : 'from-indigo-600 to-purple-800',
        accentFrom:
          typeof body.accentFrom === 'string' && body.accentFrom.startsWith('#')
            ? body.accentFrom
            : '#059669',
        accentTo:
          typeof body.accentTo === 'string' && body.accentTo.startsWith('#')
            ? body.accentTo
            : '#065F46',
        kind: 'html5_bundle',
        templateKind,
        htmlContent: html5Bundle,
        html5Bundle,
        status: isPub ? 'published' : 'disabled',
        published: isPub,
        featured: Boolean(body.featured),
        displayOrder,
        multiplayerEnabled: body.multiplayerEnabled !== false,
        supportsBot: Boolean(body.supportsBot),
        supportsPassAndPlay: Boolean(body.supportsPassAndPlay),
        supportsOnlineMultiplayer: body.supportsOnlineMultiplayer !== false,
        minPlayers: Math.max(1, Number(body.minPlayers) || 1),
        maxPlayers: Math.max(1, Number(body.maxPlayers) || 2),
        controlsHint:
          typeof body.controlsHint === 'string' && body.controlsHint.trim()
            ? body.controlsHint.trim().slice(0, 160)
            : 'Touch, mouse, or keyboard controls',
        pointsPerWin: Math.max(5, Math.min(200, Number(body.pointsPerWin) || 25)),
        maxScore: Math.max(100, Math.min(1_000_000, Number(body.maxScore) || 50000)),
        createdByUid: authUser.uid,
        createdAtMs: now,
        updatedAtMs: now,
      };

      store.dynamicGames[id] = gameRecord;
      saveStore(store);
      void mirrorRtdb(`game_dynamic/${id}`, 'PUT', gameRecord, idToken);
      res.json({ ok: true, game: gameRecord });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.put('/api/games/dynamic/:id', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required to edit games.' });
        return;
      }
      const store = loadStore();
      const id = req.params.id;
      const existing = store.dynamicGames[id];
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Game not found.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const now = Date.now();
      const nextDesc =
        typeof body.description === 'string'
          ? body.description.trim().slice(0, 500)
          : typeof body.tagline === 'string'
            ? body.tagline.trim().slice(0, 500)
            : existing.description || existing.tagline;
      const nextRules =
        typeof body.rules === 'string' ? body.rules.trim().slice(0, 5000) : existing.rules;
      const nextEmoji =
        typeof body.iconEmoji === 'string' && body.iconEmoji.trim()
          ? body.iconEmoji.trim().slice(0, 8)
          : typeof body.emoji === 'string' && body.emoji.trim()
            ? body.emoji.trim().slice(0, 8)
            : existing.iconEmoji || existing.emoji;
      const nextHtml =
        typeof body.html5Bundle === 'string' && body.html5Bundle.trim()
          ? body.html5Bundle
          : typeof body.htmlContent === 'string' && body.htmlContent.trim()
            ? body.htmlContent
            : existing.html5Bundle || existing.htmlContent;
      const nextPub =
        typeof body.published === 'boolean'
          ? body.published
          : typeof body.status === 'string'
            ? body.status === 'published'
            : existing.published ?? existing.status !== 'disabled';
      const nextLogo =
        typeof body.logoUrl === 'string' ? body.logoUrl.trim().slice(0, 65536) : existing.logoUrl;
      const nextBanner =
        typeof body.bannerUrl === 'string'
          ? body.bannerUrl.trim().slice(0, 65536)
          : existing.bannerUrl;
      const nextOrder =
        typeof body.displayOrder === 'number' ? body.displayOrder : existing.displayOrder;
      const nextFeatured =
        typeof body.featured === 'boolean' ? body.featured : existing.featured;
      const nextTemplateKind =
        typeof body.templateKind === 'string' ? body.templateKind : existing.templateKind;

      const updated: DynamicGameRecord = {
        ...existing,
        name:
          typeof body.name === 'string' && body.name.trim()
            ? body.name.trim().slice(0, 80)
            : existing.name,
        category: typeof body.category === 'string' && body.category.trim()
          ? body.category.trim().toLowerCase().slice(0, 40)
          : existing.category,
        tagline: nextDesc,
        description: nextDesc,
        rules: nextRules,
        logoUrl: nextLogo,
        bannerUrl: nextBanner,
        emoji: nextEmoji,
        iconEmoji: nextEmoji,
        badge: typeof body.badge === 'string' ? body.badge.trim().slice(0, 20) : existing.badge,
        bannerBg:
          typeof body.bannerBg === 'string' ? body.bannerBg.trim().slice(0, 100) : existing.bannerBg,
        templateKind: nextTemplateKind,
        htmlContent: nextHtml,
        html5Bundle: nextHtml,
        pointsPerWin:
          typeof body.pointsPerWin === 'number'
            ? Math.max(5, Math.min(200, body.pointsPerWin))
            : existing.pointsPerWin,
        maxScore:
          typeof body.maxScore === 'number'
            ? Math.max(100, Math.min(1_000_000, body.maxScore))
            : existing.maxScore,
        published: nextPub,
        status: nextPub ? 'published' : 'disabled',
        featured: Boolean(nextFeatured),
        displayOrder: nextOrder,
        updatedAtMs: now,
      };

      store.dynamicGames[id] = updated;
      saveStore(store);
      void mirrorRtdb(`game_dynamic/${id}`, 'PUT', updated, idToken);
      res.json({ ok: true, game: updated });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.delete('/api/games/dynamic/:id', async (req, res) => {
    setNoCache(res);
    try {
      const idToken = extractBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Admin privileges required to delete games.' });
        return;
      }
      const store = loadStore();
      const id = req.params.id;
      if (!store.dynamicGames[id]) {
        res.status(404).json({ ok: false, error: 'Game not found.' });
        return;
      }
      delete store.dynamicGames[id];
      saveStore(store);
      void mirrorRtdb(`game_dynamic/${id}`, 'DELETE', null, idToken);
      res.json({ ok: true, id });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });
}
