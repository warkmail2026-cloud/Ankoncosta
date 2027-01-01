import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { OperationType, auth, db, handleFirestoreError, storage } from '../firebase';
import { DEFAULT_GAMES_HUB_CONFIG, getGameCatalogMeta } from '../data/gamesCatalog';
import {
  DynamicGameDefinition,
  EsportsGameMode,
  EsportsRewardPayout,
  EsportsScoringRules,
  EsportsTeamSize,
  GameConfigItem,
  GameDifficulty,
  GameId,
  GameInviteRecord,
  GameMatchHistoryRecord,
  GameRoomState,
  GameTournamentRecord,
  GameUserStatsRecord,
  GamesHubConfig,
  GamingProfile,
  TournamentChatMessage,
  TournamentEntryRequirement,
  TournamentTransactionRecord,
} from '../types';

const GAMES_CONFIG_DOC = doc(db, 'app_config', 'games_config');

export interface LeaderboardRow {
  uid: string;
  name: string;
  avatar?: string;
  points: number;
  wins: number;
  bestStreak?: number;
  bestScore?: number;
}

// Local event emitters so UI updates instantaneously on local/HTTP mutations
type RoomListener = (room: GameRoomState | null) => void;
const roomListeners = new Map<string, Set<RoomListener>>();
const latestRooms = new Map<string, GameRoomState>();

function safeDocId(raw: string, maxLen = 120): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || `id_${Date.now()}`).slice(0, maxLen);
}

function stripUndefinedDeep<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((v) => stripUndefinedDeep(v)) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    Object.entries(input as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    });
    return out as T;
  }
  return input;
}

export function formatReadableGameError(err: unknown): string {
  if (!err) return 'An unexpected error occurred. Please try again.';
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed.error?.toLowerCase().includes('permission')) {
        return 'Permission denied for this game action. Please verify you are signed in and try again.';
      }
      return parsed.error || 'Database operation failed. Please try again.';
    } catch {
      // fall through
    }
  }
  if (raw.toLowerCase().includes('permission_denied') || raw.toLowerCase().includes('permission-denied') || raw.toLowerCase().includes('missing or insufficient permissions')) {
    return 'Permission denied. Please verify your Nexus account session and try again.';
  }
  if (raw.toLowerCase().includes('failed-precondition') || raw.toLowerCase().includes('requires an index')) {
    return 'Database index warming up. Retrying automatically...';
  }
  return raw;
}

function notifyRoomSnapshot(room: GameRoomState | null, roomId?: string): void {
  const id = room?.roomId || roomId || '';
  if (!id) return;
  if (room) {
    const prev = latestRooms.get(id);
    if (
      prev &&
      (prev.moveSeq ?? 0) > (room.moveSeq ?? 0) &&
      prev.updatedAtMs > room.updatedAtMs &&
      prev.status === room.status
    ) {
      return;
    }
    latestRooms.set(id, room);
  }
  const listeners = roomListeners.get(id);
  if (listeners) {
    listeners.forEach((cb) => cb(room));
  }
}

function toFirestoreRoomPayload(room: GameRoomState): Record<string, unknown> {
  const participantUids = Object.keys(room.players || {}).slice(0, 2);
  if (participantUids.length === 0 && room.hostUid) {
    participantUids.push(room.hostUid);
  }
  const now = Date.now();
  return stripUndefinedDeep({
    roomId: safeDocId(room.roomId),
    code: String(room.code || room.roomId).toUpperCase().slice(0, 24),
    gameId: String(room.gameId || 'tictactoe').slice(0, 128),
    hostUid: String(room.hostUid || participantUids[0] || '').slice(0, 128),
    participantUids,
    players: room.players || {},
    status: room.status || 'waiting',
    difficulty: room.difficulty || 'medium',
    turnUid: String(room.turnUid || room.hostUid || '').slice(0, 128),
    winnerUid: room.winnerUid ? String(room.winnerUid).slice(0, 128) : undefined,
    forfeitByUid: room.forfeitByUid ? String(room.forfeitByUid).slice(0, 128) : undefined,
    boardState: room.boardState || {},
    moveSeq: typeof room.moveSeq === 'number' ? room.moveSeq : 0,
    startedAtMs: room.startedAtMs,
    finishedAtMs: room.finishedAtMs,
    tournamentId: room.tournamentId,
    tournamentMatchId: room.tournamentMatchId,
    completionNonce: room.completionNonce,
    createdAtMs: typeof room.createdAtMs === 'number' && room.createdAtMs > 0 ? room.createdAtMs : now,
    updatedAtMs: typeof room.updatedAtMs === 'number' && room.updatedAtMs > 0 ? room.updatedAtMs : now,
  });
}

async function syncRoomToFirestore(room: GameRoomState, throwOnPerm = false): Promise<void> {
  if (!room?.roomId) return;
  const rid = safeDocId(room.roomId);
  try {
    await setDoc(doc(db, 'game_rooms', rid), toFirestoreRoomPayload(room), { merge: true });
  } catch (err) {
    if (throwOnPerm) {
      handleFirestoreError(err, OperationType.WRITE, `game_rooms/${rid}`);
    }
    console.warn('[gamesMultiplayerService] Firestore room sync warning:', err);
  }
}

async function apiGamesRequest<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: Record<string, unknown>;
    keepalive?: boolean;
  } = {}
): Promise<T> {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : '';
  if (!token) {
    throw new Error('Please sign in with an active Nexus account to play online.');
  }
  const res = await fetch(path, {
    method: options.method || 'GET',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    keepalive: options.keepalive,
  });
  const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Game service request failed (${res.status}).`);
    (err as Error & { status?: number; payload?: T }).status = res.status;
    (err as Error & { status?: number; payload?: T }).payload = data;
    throw err;
  }
  return data;
}

export function subscribeGamesHubConfig(
  callback: (cfg: GamesHubConfig) => void
): () => void {
  return onSnapshot(
    GAMES_CONFIG_DOC,
    (snap) => {
      if (!snap.exists()) {
        callback(DEFAULT_GAMES_HUB_CONFIG);
        return;
      }
      const data = snap.data() as Partial<GamesHubConfig>;
      const mergedGames = { ...DEFAULT_GAMES_HUB_CONFIG.games };
      if (data.games && typeof data.games === 'object') {
        (Object.keys(mergedGames) as GameId[]).forEach((gid) => {
          const override = (data.games as Partial<Record<GameId, Partial<GameConfigItem>>>)[gid];
          if (override) {
            mergedGames[gid] = { ...mergedGames[gid], ...override, id: gid };
          }
        });
      }
      callback({
        hubEnabled: data.hubEnabled ?? DEFAULT_GAMES_HUB_CONFIG.hubEnabled,
        allowOnlineMultiplayer:
          data.allowOnlineMultiplayer ?? DEFAULT_GAMES_HUB_CONFIG.allowOnlineMultiplayer,
        allowTournaments:
          data.allowTournaments ?? DEFAULT_GAMES_HUB_CONFIG.allowTournaments,
        games: mergedGames,
        updatedAtMs: data.updatedAtMs || 0,
        updatedByUid: data.updatedByUid,
      });
    },
    () => callback(DEFAULT_GAMES_HUB_CONFIG)
  );
}

export async function saveGamesHubConfig(
  cfg: GamesHubConfig,
  adminUid: string
): Promise<void> {
  await setDoc(
    GAMES_CONFIG_DOC,
    {
      ...cfg,
      updatedAtMs: Date.now(),
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

// === MULTIPLAYER ROOMS (Firestore Primary + Backend API Sync) ===
export async function createGameRoom(params: {
  gameId: GameId | string;
  hostUid: string;
  hostName: string;
  hostAvatar?: string;
  difficulty: GameDifficulty;
  initialBoardState?: Record<string, unknown>;
}): Promise<GameRoomState> {
  const user = auth.currentUser;
  if (!user || !params.hostUid) {
    throw new Error('Please sign in with an active Nexus account to create a room.');
  }

  let room: GameRoomState;
  try {
    const res = await apiGamesRequest<{ ok: true; room: GameRoomState }>('/api/games/rooms', {
      method: 'POST',
      body: {
        gameId: params.gameId,
        difficulty: params.difficulty,
        hostName: params.hostName,
        hostAvatar: params.hostAvatar || '',
        initialBoardState: params.initialBoardState,
      },
    });
    room = res.room;
  } catch (apiErr) {
    // Fallback to direct Firestore room creation if server endpoint unavailable
    console.warn('[createGameRoom] API unavailable, creating directly in Firestore:', apiErr);
    const now = Date.now();
    const roomId = safeDocId(`room_${now}_${Math.random().toString(36).slice(2, 8)}`);
    room = {
      roomId,
      code: generateRoomCode(),
      gameId: params.gameId as GameId,
      status: 'waiting',
      hostUid: params.hostUid,
      difficulty: params.difficulty,
      turnUid: params.hostUid,
      moveSeq: 0,
      players: {
        [params.hostUid]: {
          uid: params.hostUid,
          name: (params.hostName || 'Player 1').slice(0, 80),
          avatar: (params.hostAvatar || '').slice(0, 65536),
          ready: false,
          connected: true,
          score: 0,
          joinedAtMs: now,
          lastActiveMs: now,
        },
      },
      boardState: params.initialBoardState || {},
      createdAtMs: now,
      updatedAtMs: now,
    };
  }

  await syncRoomToFirestore(room, true);
  notifyRoomSnapshot(room);
  return room;
}

export async function joinGameRoomByCode(params: {
  codeOrRoomId: string;
  uid: string;
  name: string;
  avatar?: string;
  autoReady?: boolean;
}): Promise<GameRoomState> {
  const user = auth.currentUser;
  if (!user || !params.uid) {
    throw new Error('Please sign in to join a multiplayer room.');
  }
  const rawInput = params.codeOrRoomId.trim();
  const normalizedCode = rawInput.toUpperCase();
  if (!normalizedCode || normalizedCode.length < 3) {
    throw new Error('Please enter a valid Room Code (minimum 3 characters).');
  }

  // 1. Check Firestore room snapshot first so we have accurate capacity & status validation
  let fsRoom: GameRoomState | null = null;
  try {
    const directSnap = await getDoc(doc(db, 'game_rooms', safeDocId(rawInput)));
    if (directSnap.exists()) {
      fsRoom = directSnap.data() as GameRoomState;
    } else {
      const qRooms = query(
        collection(db, 'game_rooms'),
        where('status', 'in', ['waiting', 'active']),
        limit(60)
      );
      const qSnap = await getDocs(qRooms);
      const found = qSnap.docs.find((d) => {
        const data = d.data() as GameRoomState;
        return (
          String(data.code || '').toUpperCase() === normalizedCode ||
          d.id === rawInput ||
          data.roomId === rawInput
        );
      });
      if (found) {
        fsRoom = found.data() as GameRoomState;
      }
    }
  } catch (err) {
    console.warn('[joinGameRoomByCode] Firestore lookup warning:', err);
  }

  if (fsRoom) {
    const existingPlayers = fsRoom.players || {};
    const alreadyMember = Boolean(existingPlayers[params.uid]);
    if (fsRoom.status === 'finished') {
      throw new Error('This match room has already finished.');
    }
    if (!alreadyMember && Object.keys(existingPlayers).length >= 2) {
      throw new Error('This room is already full (2/2 players).');
    }
  }

  // 2. Try authoritative server API join and mirror result to Firestore
  let joinedRoom: GameRoomState | null = null;
  try {
    const res = await apiGamesRequest<{ ok: true; room: GameRoomState }>('/api/games/rooms/join', {
      method: 'POST',
      body: {
        codeOrRoomId: rawInput,
        name: params.name,
        avatar: params.avatar || '',
        autoReady: params.autoReady ?? false,
      },
    });
    joinedRoom = res.room;
  } catch (apiErr) {
    if (!fsRoom) {
      throw apiErr instanceof Error
        ? apiErr
        : new Error('Room not found. Double-check the Room Code and try again.');
    }
    // Recover seamlessly from Firestore when server memory reset or room lives in Firestore
    const now = Date.now();
    const players = { ...(fsRoom.players || {}) };
    const existing = players[params.uid];
    if (existing) {
      players[params.uid] = {
        ...existing,
        name: (params.name || existing.name || 'Player').slice(0, 80),
        avatar: (params.avatar || existing.avatar || '').slice(0, 65536),
        connected: true,
        lastActiveMs: now,
        ready: params.autoReady ? true : existing.ready,
      };
    } else {
      players[params.uid] = {
        uid: params.uid,
        name: (params.name || 'Challenger').slice(0, 80),
        avatar: (params.avatar || '').slice(0, 65536),
        ready: Boolean(params.autoReady),
        connected: true,
        score: 0,
        joinedAtMs: now,
        lastActiveMs: now,
      };
    }
    const pList = Object.values(players);
    const shouldStart =
      fsRoom.status === 'waiting' && pList.length === 2 && pList.every((p) => p.ready);
    joinedRoom = {
      ...fsRoom,
      players,
      status: shouldStart ? 'active' : fsRoom.status,
      startedAtMs: shouldStart ? fsRoom.startedAtMs || now : fsRoom.startedAtMs,
      updatedAtMs: now,
    };
  }

  await syncRoomToFirestore(joinedRoom, true);
  notifyRoomSnapshot(joinedRoom);
  return joinedRoom;
}

export async function setRoomReady(roomId: string, ready: boolean): Promise<GameRoomState> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Please sign in to ready up.');
  }
  let updated: GameRoomState | null = null;
  try {
    const res = await apiGamesRequest<{ ok: true; room: GameRoomState }>(
      `/api/games/rooms/${encodeURIComponent(roomId)}/ready`,
      {
        method: 'POST',
        body: { ready },
      }
    );
    updated = res.room;
  } catch (apiErr) {
    const snap = await getDoc(doc(db, 'game_rooms', safeDocId(roomId)));
    if (!snap.exists()) {
      throw apiErr;
    }
    const room = snap.data() as GameRoomState;
    const now = Date.now();
    const players = { ...(room.players || {}) };
    if (!players[uid]) {
      throw new Error('You are not a participant of this room.');
    }
    players[uid] = {
      ...players[uid],
      ready,
      connected: true,
      lastActiveMs: now,
    };
    const pList = Object.values(players);
    const allReady = pList.length === 2 && pList.every((p) => p.ready);
    updated = {
      ...room,
      players,
      status: allReady && room.status === 'waiting' ? 'active' : room.status,
      startedAtMs: allReady && room.status === 'waiting' ? now : room.startedAtMs,
      updatedAtMs: now,
    };
  }

  await syncRoomToFirestore(updated, false);
  notifyRoomSnapshot(updated);
  return updated;
}

export async function submitGameMove(
  roomId: string,
  payload: {
    boardState?: Record<string, unknown>;
    boardStatePatch?: Record<string, unknown>;
    nextTurnUid?: string;
    playerScore?: number;
    enforceTurn?: boolean;
    expectedMoveSeq?: number;
  }
): Promise<GameRoomState> {
  const uid = auth.currentUser?.uid;
  try {
    const res = await apiGamesRequest<{ ok: true; room: GameRoomState }>(
      `/api/games/rooms/${encodeURIComponent(roomId)}/move`,
      {
        method: 'POST',
        body: payload as Record<string, unknown>,
      }
    );
    await syncRoomToFirestore(res.room, false);
    notifyRoomSnapshot(res.room);
    return res.room;
  } catch (err) {
    const withPayload = err as Error & { payload?: { room?: GameRoomState }; status?: number };
    if (withPayload.payload?.room) {
      notifyRoomSnapshot(withPayload.payload.room);
      throw err;
    }
    // Firestore direct fallback if server cold-restarted and lost memory room
    if (uid) {
      const snap = await getDoc(doc(db, 'game_rooms', safeDocId(roomId)));
      if (snap.exists()) {
        const room = snap.data() as GameRoomState;
        const now = Date.now();
        const nextBoard = payload.boardState
          ? payload.boardState
          : { ...(room.boardState || {}), ...(payload.boardStatePatch || {}) };
        const players = { ...(room.players || {}) };
        if (players[uid]) {
          players[uid] = {
            ...players[uid],
            lastActiveMs: now,
            connected: true,
            score: typeof payload.playerScore === 'number' ? payload.playerScore : players[uid].score,
          };
        }
        const nextRoom: GameRoomState = {
          ...room,
          boardState: nextBoard,
          players,
          turnUid: payload.nextTurnUid || room.turnUid,
          moveSeq: (room.moveSeq || 0) + 1,
          updatedAtMs: now,
        };
        await syncRoomToFirestore(nextRoom, false);
        notifyRoomSnapshot(nextRoom);
        return nextRoom;
      }
    }
    throw err;
  }
}

export async function updateGameRoomState(
  roomId: string,
  patch: Partial<Pick<GameRoomState, 'status' | 'turnUid' | 'winnerUid' | 'boardState'>> & {
    boardStatePatch?: Record<string, unknown>;
    playerScorePatch?: { uid: string; score: number };
    enforceTurn?: boolean;
  }
): Promise<void> {
  if (patch.status === 'finished' && patch.winnerUid) {
    await finishGameRoom(roomId, patch.winnerUid, patch.boardState);
    return;
  }
  await submitGameMove(roomId, {
    boardState: patch.boardState,
    boardStatePatch: patch.boardStatePatch,
    nextTurnUid: patch.turnUid,
    playerScore: patch.playerScorePatch?.score,
    enforceTurn: patch.enforceTurn,
  });
}

export async function sendRoomHeartbeat(
  roomId: string,
  connected = true,
  keepalive = false
): Promise<GameRoomState | null> {
  try {
    const res = await apiGamesRequest<{ ok: true; room: GameRoomState }>(
      `/api/games/rooms/${encodeURIComponent(roomId)}/heartbeat`,
      {
        method: 'POST',
        body: { connected },
        keepalive,
      }
    );
    if (connected) {
      await syncRoomToFirestore(res.room, false);
      notifyRoomSnapshot(res.room);
    }
    return res.room;
  } catch {
    return null;
  }
}

export async function claimDisconnectForfeit(
  roomId: string
): Promise<{ room: GameRoomState; pointsAwarded?: number }> {
  const res = await apiGamesRequest<{ ok: true; room: GameRoomState; pointsAwarded?: number }>(
    `/api/games/rooms/${encodeURIComponent(roomId)}/claim-forfeit`,
    { method: 'POST', body: {} }
  );
  await syncRoomToFirestore(res.room, false);
  notifyRoomSnapshot(res.room);
  return { room: res.room, pointsAwarded: res.pointsAwarded };
}

export async function finishGameRoom(
  roomId: string,
  winnerUid: string | 'draw',
  finalBoardState?: Record<string, unknown>,
  scores?: Record<string, number>
): Promise<GameRoomState | null> {
  try {
    const res = await apiGamesRequest<{ ok: true; room: GameRoomState }>(
      `/api/games/rooms/${encodeURIComponent(roomId)}/finish`,
      {
        method: 'POST',
        body: {
          winnerUid,
          finalBoardState,
          scores,
        },
      }
    );
    await syncRoomToFirestore(res.room, false);
    notifyRoomSnapshot(res.room);
    return res.room;
  } catch {
    try {
      const snap = await getDoc(doc(db, 'game_rooms', safeDocId(roomId)));
      if (!snap.exists()) return null;
      const room = snap.data() as GameRoomState;
      const now = Date.now();
      const players = { ...(room.players || {}) };
      if (scores) {
        Object.entries(scores).forEach(([pUid, sc]) => {
          if (players[pUid] && typeof sc === 'number') {
            players[pUid] = { ...players[pUid], score: sc };
          }
        });
      }
      const finished: GameRoomState = {
        ...room,
        status: 'finished',
        winnerUid,
        boardState: finalBoardState || room.boardState,
        players,
        finishedAtMs: now,
        updatedAtMs: now,
      };
      await syncRoomToFirestore(finished, false);
      notifyRoomSnapshot(finished);
      return finished;
    } catch {
      return null;
    }
  }
}

export async function deleteGameRoom(roomId: string, _code?: string): Promise<void> {
  await apiGamesRequest(`/api/games/rooms/${encodeURIComponent(roomId)}`, {
    method: 'DELETE',
  }).catch(() => {});
  await deleteDoc(doc(db, 'game_rooms', safeDocId(roomId))).catch(() => {});
  latestRooms.delete(roomId);
  notifyRoomSnapshot(null, roomId);
}

export function subscribeGameRoom(
  roomId: string,
  currentUid: string | undefined,
  onUpdate: (room: GameRoomState | null) => void
): () => void {
  if (!roomId) {
    onUpdate(null);
    return () => {};
  }

  let listeners = roomListeners.get(roomId);
  if (!listeners) {
    listeners = new Set();
    roomListeners.set(roomId, listeners);
  }
  listeners.add(onUpdate);

  const cached = latestRooms.get(roomId);
  if (cached) onUpdate(cached);

  let closed = false;

  // 1. Primary Firestore real-time room listener (instant peer join, ready, move, and finish updates)
  const fsRoomRef = doc(db, 'game_rooms', safeDocId(roomId));
  const unsubFirestore = onSnapshot(
    fsRoomRef,
    (snap) => {
      if (closed) return;
      if (snap.exists()) {
        notifyRoomSnapshot(snap.data() as GameRoomState, roomId);
      }
    },
    (err) => {
      console.warn('[subscribeGameRoom] Firestore listener warning:', err);
    }
  );

  // 2. Authoritative server initial & fallback sync
  const syncFromServer = async () => {
    if (closed) return;
    try {
      const res = await apiGamesRequest<{ ok: true; room: GameRoomState }>(
        `/api/games/rooms/${encodeURIComponent(roomId)}`
      );
      if (!closed && res.room) {
        notifyRoomSnapshot(res.room, roomId);
      }
    } catch {
      // ignore transient poll failures; Firestore listener remains authoritative
    }
  };
  void syncFromServer();

  const pollTimer = window.setInterval(() => {
    const cur = latestRooms.get(roomId);
    if (cur?.status === 'finished') return;
    void syncFromServer();
  }, 2500);

  // 3. Periodic presence heartbeat while in room
  const heartbeatTimer = currentUid
    ? window.setInterval(() => {
        const cur = latestRooms.get(roomId);
        if (cur?.status === 'finished') return;
        void sendRoomHeartbeat(roomId, true);
      }, 6500)
    : 0;

  return () => {
    closed = true;
    window.clearInterval(pollTimer);
    if (heartbeatTimer) window.clearInterval(heartbeatTimer);
    unsubFirestore();
    listeners?.delete(onUpdate);
    if (listeners && listeners.size === 0) {
      roomListeners.delete(roomId);
    }
    if (currentUid) {
      void sendRoomHeartbeat(roomId, false, true);
    }
  };
}

// === FAIR MATCHMAKING ===
export async function joinMatchmaking(params: {
  gameId: GameId | string;
  difficulty: GameDifficulty;
  name: string;
  avatar?: string;
}): Promise<{ status: 'matched' | 'searching'; room?: GameRoomState; queueCount?: number }> {
  const res = await apiGamesRequest<{
    ok: true;
    status: 'matched' | 'searching';
    room?: GameRoomState;
    queueCount?: number;
  }>('/api/games/matchmaking/join', {
    method: 'POST',
    body: {
      gameId: params.gameId,
      difficulty: params.difficulty,
      name: params.name,
      avatar: params.avatar || '',
    },
  });
  if (res.room) {
    await syncRoomToFirestore(res.room, false);
    notifyRoomSnapshot(res.room);
  }
  return { status: res.status, room: res.room, queueCount: res.queueCount };
}

export async function pollMatchmakingStatus(): Promise<{
  status: 'idle' | 'searching' | 'matched';
  room?: GameRoomState;
}> {
  const res = await apiGamesRequest<{
    ok: true;
    status: 'idle' | 'searching' | 'matched';
    room?: GameRoomState;
  }>('/api/games/matchmaking/status');
  if (res.room) {
    await syncRoomToFirestore(res.room, false);
    notifyRoomSnapshot(res.room);
  }
  return { status: res.status, room: res.room };
}

export async function cancelMatchmaking(): Promise<void> {
  await apiGamesRequest('/api/games/matchmaking/cancel', { method: 'POST', body: {} }).catch(
    () => {}
  );
}

// === FRIEND INVITES (Firestore Real-Time Notifications & Security Rules) ===
export async function sendGameInviteToFriend(params: {
  room: GameRoomState;
  fromUid: string;
  fromName: string;
  fromAvatar?: string;
  gameName?: string;
  toUid: string;
  toName?: string;
}): Promise<GameInviteRecord> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.fromUid) {
    throw new Error('Please sign in with an active Nexus account to send match invitations.');
  }
  if (!params.toUid || !params.fromUid) {
    throw new Error('Missing player identification for invitation.');
  }
  if (params.fromUid === params.toUid) {
    throw new Error('You cannot send a match invitation to yourself.');
  }
  if (!params.room || !params.room.roomId) {
    throw new Error('Invalid or expired game room. Please create a new room first.');
  }
  if (params.room.status !== 'waiting') {
    throw new Error('Match has already started or finished.');
  }
  if (Object.keys(params.room.players || {}).length >= 2) {
    throw new Error('This room is already full (2/2 players).');
  }

  // Ensure the room exists in Firestore before inviting so recipient's join always resolves
  await syncRoomToFirestore(params.room, false);

  const cleanRoomId = safeDocId(params.room.roomId, 60);
  const cleanToUid = safeDocId(params.toUid, 50);
  const inviteId = safeDocId(`inv_${cleanRoomId}_${cleanToUid}`, 120);
  const inviteRef = doc(db, 'game_invites', inviteId);
  const now = Date.now();

  const invite: GameInviteRecord = {
    inviteId,
    roomId: safeDocId(params.room.roomId),
    roomCode: String(params.room.code || params.room.roomId).toUpperCase().slice(0, 24),
    gameId: String(params.room.gameId || 'carrom').slice(0, 128),
    gameName: (params.gameName || getGameCatalogMeta(params.room.gameId).name || 'Nexus Game').slice(0, 120),
    fromUid: params.fromUid,
    fromName: (params.fromName || 'Player').slice(0, 80),
    fromAvatar: (params.fromAvatar || '').slice(0, 65536),
    toUid: params.toUid,
    toName: (params.toName || 'Friend').slice(0, 80),
    status: 'pending',
    createdAtMs: now,
  };

  try {
    const existingSnap = await getDoc(inviteRef);
    if (existingSnap.exists()) {
      const existing = existingSnap.data() as GameInviteRecord;
      if (existing.status === 'pending' && now - (existing.createdAtMs || 0) < 900_000) {
        throw new Error(`Invitation already sent to ${invite.toName || 'this friend'} for Room ${invite.roomCode}.`);
      }
      await updateDoc(inviteRef, {
        status: 'pending',
        roomId: invite.roomId,
        roomCode: invite.roomCode,
        gameId: invite.gameId,
        gameName: invite.gameName,
        createdAtMs: now,
        updatedAtMs: now,
      });
    } else {
      await setDoc(inviteRef, {
        ...invite,
        updatedAtMs: now,
      });
    }
    return invite;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Invitation already sent')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `game_invites/${inviteId}`);
  }
}

export function subscribeMyGameInvites(
  uid: string,
  callback: (invites: GameInviteRecord[]) => void,
  onError?: (message: string) => void
): () => void {
  if (!uid || !auth.currentUser) {
    callback([]);
    return () => {};
  }
  const qInv = query(collection(db, 'game_invites'), where('toUid', '==', uid), limit(40));
  return onSnapshot(
    qInv,
    (snap) => {
      const now = Date.now();
      const list = snap.docs
        .map((d) => d.data() as GameInviteRecord)
        .filter(
          (inv) =>
            Boolean(inv && inv.inviteId) &&
            inv.status === 'pending' &&
            now - (inv.createdAtMs || 0) < 900_000
        )
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      callback(list);
    },
    (err) => {
      const msg = formatReadableGameError(err);
      console.warn('[subscribeMyGameInvites] Firestore listener error:', msg);
      onError?.(msg);
      callback([]);
    }
  );
}

export function subscribeSentGameInvites(
  senderUid: string,
  callback: (invites: GameInviteRecord[]) => void,
  onError?: (message: string) => void
): () => void {
  if (!senderUid || !auth.currentUser) {
    callback([]);
    return () => {};
  }
  const qSent = query(collection(db, 'game_invites'), where('fromUid', '==', senderUid), limit(40));
  return onSnapshot(
    qSent,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as GameInviteRecord)
        .filter((inv) => Boolean(inv && inv.inviteId))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      callback(list);
    },
    (err) => {
      const msg = formatReadableGameError(err);
      console.warn('[subscribeSentGameInvites] Firestore listener error:', msg);
      onError?.(msg);
      callback([]);
    }
  );
}

export async function respondToGameInvite(
  uid: string,
  inviteId: string,
  status: 'accepted' | 'declined' | 'expired',
  _fromUid?: string
): Promise<void> {
  if (!uid || !inviteId || !auth.currentUser) return;
  const now = Date.now();
  const refDoc = doc(db, 'game_invites', safeDocId(inviteId));
  try {
    await updateDoc(refDoc, {
      status,
      respondedAtMs: now,
      updatedAtMs: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `game_invites/${inviteId}`);
  }
}

// === STATS, HISTORY & LEADERBOARDS (Firestore Real-Time + Automatic Stats Calculation) ===
export function calculateStatsFromMatchHistory(
  uid: string,
  name: string,
  avatar: string,
  history: GameMatchHistoryRecord[],
  existingStats?: GameUserStatsRecord | null
): GameUserStatsRecord {
  const chronological = [...history].sort((a, b) => (a.playedAtMs || 0) - (b.playedAtMs || 0));
  let totalPlayed = 0;
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let currentStreak = 0;
  let bestStreak = 0;
  let computedPoints = 0;

  for (const item of chronological) {
    totalPlayed += 1;
    if (item.outcome === 'win') {
      wins += 1;
      currentStreak += 1;
      if (currentStreak > bestStreak) bestStreak = currentStreak;
    } else if (item.outcome === 'loss') {
      losses += 1;
      currentStreak = 0;
    } else {
      draws += 1;
    }
    const pts =
      typeof item.pointsAwarded === 'number'
        ? item.pointsAwarded
        : item.outcome === 'win'
          ? 20
          : item.outcome === 'draw'
            ? 8
            : 2;
    computedPoints += Math.max(0, pts);
  }

  const finalPlayed = Math.max(totalPlayed, existingStats?.totalPlayed || 0);
  const finalWins = totalPlayed > 0 ? wins : existingStats?.wins || 0;
  const finalLosses = totalPlayed > 0 ? losses : existingStats?.losses || 0;
  const finalDraws = totalPlayed > 0 ? draws : existingStats?.draws || 0;
  const finalBestStreak = Math.max(bestStreak, existingStats?.bestStreak || 0);
  const finalCurrentStreak = totalPlayed > 0 ? currentStreak : existingStats?.currentStreak || 0;
  const finalPoints = Math.max(computedPoints, existingStats?.points || 0);

  return {
    uid,
    name: (existingStats?.name || name || 'Nexus Player').slice(0, 80),
    avatar: (existingStats?.avatar || avatar || '').slice(0, 65536),
    totalPlayed: finalPlayed,
    wins: finalWins,
    losses: finalLosses,
    draws: finalDraws,
    points: finalPoints,
    currentStreak: finalCurrentStreak,
    bestStreak: finalBestStreak,
    updatedAtMs: Math.max(existingStats?.updatedAtMs || 0, Date.now()),
  };
}

export async function recordCompletedGameResult(params: {
  uid: string;
  playerName: string;
  playerAvatar?: string;
  gameId: GameId | string;
  mode: 'solo' | 'bot' | 'pass_and_play' | 'multiplayer';
  outcome: 'win' | 'loss' | 'draw';
  score: number;
  pointsPerWin?: number;
  opponentName?: string;
  durationSec?: number;
  matchNonce?: string;
}): Promise<{ pointsAwarded?: number; stats?: GameUserStatsRecord } | null> {
  if (!params.uid || !auth.currentUser) return null;

  const now = Date.now();
  const defaultAwarded =
    params.outcome === 'win'
      ? Math.max(10, params.pointsPerWin || 25)
      : params.outcome === 'draw'
        ? 8
        : 2;

  let serverAwarded: number | undefined;
  let serverStats: GameUserStatsRecord | undefined;

  try {
    const serverMode =
      params.mode === 'pass_and_play'
        ? 'pass_play'
        : params.mode === 'bot'
          ? 'bot'
          : params.mode === 'multiplayer'
            ? 'online'
            : 'solo';
    const res = await apiGamesRequest<{
      ok: true;
      pointsAwarded?: number;
      stats?: GameUserStatsRecord;
    }>('/api/games/complete-match', {
      method: 'POST',
      body: {
        gameId: params.gameId,
        mode: serverMode,
        outcome: params.outcome,
        score: params.score,
        playerName: params.playerName,
        playerAvatar: params.playerAvatar || '',
        opponentName: params.opponentName,
        durationSec: params.durationSec,
        matchNonce:
          params.matchNonce || `${params.gameId}_${now}_${Math.random().toString(36).slice(2, 7)}`,
      },
    });
    serverAwarded = res.pointsAwarded;
    serverStats = res.stats;
  } catch {
    // Non-fatal: Firestore persistence below ensures stats/history/leaderboards still record reliably
  }

  const pointsAwarded = typeof serverAwarded === 'number' ? serverAwarded : defaultAwarded;
  const meta = getGameCatalogMeta(params.gameId);
  const cleanNonce = safeDocId(
    params.matchNonce || `${params.gameId}_${now}_${Math.random().toString(36).slice(2, 7)}`,
    64
  );
  const historyId = safeDocId(`gh_${cleanNonce}`, 120);

  const historyItem: Record<string, unknown> = stripUndefinedDeep({
    id: historyId,
    uid: params.uid,
    gameId: String(params.gameId).slice(0, 128),
    gameName: (meta.name || String(params.gameId)).slice(0, 120),
    mode: params.mode,
    outcome: params.outcome,
    score: Math.max(0, Math.round(Number(params.score) || 0)),
    pointsAwarded,
    opponentName: params.opponentName ? params.opponentName.slice(0, 80) : undefined,
    durationSec: typeof params.durationSec === 'number' ? Math.max(0, Math.round(params.durationSec)) : undefined,
    matchNonce: cleanNonce,
    playedAtMs: now,
  });

  try {
    await setDoc(doc(db, 'game_history', historyId), historyItem, { merge: true });

    // Read current Firestore stats + match history to recalculate exact totals
    const [statsSnap, histSnap] = await Promise.all([
      getDoc(doc(db, 'game_user_stats', params.uid)),
      getDocs(query(collection(db, 'game_history'), where('uid', '==', params.uid), limit(100))),
    ]);

    const existingStats = statsSnap.exists() ? (statsSnap.data() as GameUserStatsRecord) : serverStats || null;
    const allHist = histSnap.docs.map((d) => d.data() as GameMatchHistoryRecord);
    const recalculated = calculateStatsFromMatchHistory(
      params.uid,
      params.playerName || 'Nexus Player',
      params.playerAvatar || '',
      allHist,
      existingStats
    );
    // Keep server-authoritative point totals if higher
    const mergedPoints = Math.max(
      recalculated.points,
      (existingStats?.points || 0) + (statsSnap.exists() ? pointsAwarded : 0),
      serverStats?.points || 0
    );
    const finalStats: GameUserStatsRecord = {
      ...recalculated,
      name: (params.playerName || recalculated.name || 'Nexus Player').slice(0, 80),
      avatar: (params.playerAvatar || recalculated.avatar || '').slice(0, 65536),
      points: mergedPoints,
      updatedAtMs: now,
    };

    await setDoc(doc(db, 'game_user_stats', params.uid), stripUndefinedDeep(finalStats), {
      merge: true,
    });

    // Update per-game leaderboard entry
    const lbId = safeDocId(`${params.gameId}__${params.uid}`, 170);
    const lbRef = doc(db, 'game_leaderboards', lbId);
    const prevLbSnap = await getDoc(lbRef);
    const prevLb = prevLbSnap.exists() ? (prevLbSnap.data() as Record<string, unknown>) : {};
    const prevLbPts = typeof prevLb.points === 'number' ? prevLb.points : 0;
    const prevLbWins = typeof prevLb.wins === 'number' ? prevLb.wins : 0;
    const prevBestScore = typeof prevLb.bestScore === 'number' ? prevLb.bestScore : 0;

    await setDoc(
      lbRef,
      stripUndefinedDeep({
        id: lbId,
        gameId: String(params.gameId).slice(0, 128),
        uid: params.uid,
        name: finalStats.name,
        avatar: finalStats.avatar || '',
        points: prevLbPts + pointsAwarded,
        wins: prevLbWins + (params.outcome === 'win' ? 1 : 0),
        bestScore: Math.max(prevBestScore, Math.round(Number(params.score) || 0)),
        bestStreak: finalStats.bestStreak,
        updatedAtMs: now,
      }),
      { merge: true }
    );

    return { pointsAwarded, stats: finalStats };
  } catch (err) {
    console.warn('[recordCompletedGameResult] Firestore write warning:', err);
    return { pointsAwarded, stats: serverStats };
  }
}

export async function fetchMyStatsAndHistory(targetUid?: string): Promise<{
  stats: GameUserStatsRecord | null;
  history: GameMatchHistoryRecord[];
}> {
  const uid = targetUid || auth.currentUser?.uid || '';
  if (!uid) return { stats: null, history: [] };

  const [fsRes, serverRes] = await Promise.allSettled([
    (async () => {
      const [statsSnap, histSnap] = await Promise.all([
        getDoc(doc(db, 'game_user_stats', uid)),
        getDocs(query(collection(db, 'game_history'), where('uid', '==', uid), limit(60))),
      ]);
      const fsStats = statsSnap.exists() ? (statsSnap.data() as GameUserStatsRecord) : null;
      const fsHist = histSnap.docs
        .map((d) => d.data() as GameMatchHistoryRecord)
        .sort((a, b) => (b.playedAtMs || 0) - (a.playedAtMs || 0));
      return { stats: fsStats, history: fsHist };
    })(),
    apiGamesRequest<{
      ok: true;
      stats: GameUserStatsRecord | null;
      history: GameMatchHistoryRecord[];
    }>('/api/games/stats'),
  ]);

  const fsData = fsRes.status === 'fulfilled' ? fsRes.value : { stats: null, history: [] };
  const srvData = serverRes.status === 'fulfilled' ? serverRes.value : { stats: null, history: [] };

  const mapHist = new Map<string, GameMatchHistoryRecord>();
  [...srvData.history, ...fsData.history].forEach((h) => {
    if (h?.id) mapHist.set(h.id, h);
  });
  const mergedHistory = Array.from(mapHist.values()).sort(
    (a, b) => (b.playedAtMs || 0) - (a.playedAtMs || 0)
  );

  const baseStats = fsData.stats || srvData.stats;
  const computed = calculateStatsFromMatchHistory(
    uid,
    auth.currentUser?.displayName || baseStats?.name || 'Nexus Player',
    auth.currentUser?.photoURL || baseStats?.avatar || '',
    mergedHistory,
    baseStats
  );

  return {
    stats: mergedHistory.length > 0 || baseStats ? computed : null,
    history: mergedHistory,
  };
}

export function subscribeMyGameStatsAndHistory(
  uid: string,
  onStats: (stats: GameUserStatsRecord | null) => void,
  onHistory: (history: GameMatchHistoryRecord[]) => void,
  onError?: (msg: string) => void
): () => void {
  if (!uid || !auth.currentUser) {
    onStats(null);
    onHistory([]);
    return () => {};
  }
  let closed = false;
  let latestStatsDoc: GameUserStatsRecord | null = null;
  let latestHistList: GameMatchHistoryRecord[] = [];
  let serverStatsCache: GameUserStatsRecord | null = null;
  let serverHistCache: GameMatchHistoryRecord[] = [];

  const emitMerged = () => {
    if (closed) return;
    const histMap = new Map<string, GameMatchHistoryRecord>();
    [...serverHistCache, ...latestHistList].forEach((h) => {
      if (h?.id) histMap.set(h.id, h);
    });
    const combinedHist = Array.from(histMap.values()).sort(
      (a, b) => (b.playedAtMs || 0) - (a.playedAtMs || 0)
    );
    onHistory(combinedHist);

    const existing = latestStatsDoc || serverStatsCache;
    if (combinedHist.length === 0 && !existing) {
      onStats(null);
      return;
    }
    const computed = calculateStatsFromMatchHistory(
      uid,
      existing?.name || auth.currentUser?.displayName || 'Nexus Player',
      existing?.avatar || auth.currentUser?.photoURL || '',
      combinedHist,
      existing
    );
    onStats(computed);
  };

  void apiGamesRequest<{
    ok: true;
    stats: GameUserStatsRecord | null;
    history: GameMatchHistoryRecord[];
  }>('/api/games/stats')
    .then((res) => {
      if (closed) return;
      serverStatsCache = res.stats || null;
      serverHistCache = res.history || [];
      emitMerged();
    })
    .catch(() => {});

  const unsubStats = onSnapshot(
    doc(db, 'game_user_stats', uid),
    (snap) => {
      latestStatsDoc = snap.exists() ? (snap.data() as GameUserStatsRecord) : null;
      emitMerged();
    },
    (err) => {
      const msg = formatReadableGameError(err);
      console.warn('[subscribeMyGameStatsAndHistory] stats listener error:', msg);
      onError?.(msg);
    }
  );

  const qHist = query(collection(db, 'game_history'), where('uid', '==', uid), limit(60));
  const unsubHist = onSnapshot(
    qHist,
    (snap) => {
      latestHistList = snap.docs.map((d) => d.data() as GameMatchHistoryRecord);
      emitMerged();
    },
    (err) => {
      const msg = formatReadableGameError(err);
      console.warn('[subscribeMyGameStatsAndHistory] history listener error:', msg);
      onError?.(msg);
    }
  );

  return () => {
    closed = true;
    unsubStats();
    unsubHist();
  };
}

const CLIENT_AVATAR_CACHE_TTL_MS = 5 * 60 * 1000;
const CLIENT_AVATAR_MISS_TTL_MS = 30 * 1000;
const clientAvatarCache = new Map<string, { url: string; ts: number }>();

export function isRenderableGameAvatar(url?: string | null): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) {
    const markerIdx = trimmed.indexOf(';base64,');
    if (markerIdx === -1) return false;
    const b64 = trimmed.slice(markerIdx + 8);
    if (trimmed.length === 500 || b64.length < 64) return false;
    if (trimmed.length <= 520 && b64.length % 4 !== 0) return false;
    return true;
  }
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('blob:')
  );
}

function pickValidDocAvatar(data?: Record<string, unknown> | null): string {
  if (!data) return '';
  const candidates = [data.avatarUrl, data.avatar, data.photoURL];
  for (const c of candidates) {
    if (typeof c === 'string' && isRenderableGameAvatar(c)) {
      return c.trim();
    }
  }
  return '';
}

export async function resolveLeaderboardPlayerAvatars(
  uids: string[]
): Promise<Record<string, string>> {
  const uniqueUids = Array.from(new Set(uids.filter((u) => typeof u === 'string' && u.trim()))).slice(0, 30);
  if (uniqueUids.length === 0) return {};

  const now = Date.now();
  const result: Record<string, string> = {};
  const toFetch: string[] = [];

  for (const uid of uniqueUids) {
    const cached = clientAvatarCache.get(uid);
    if (cached) {
      const ttl = cached.url ? CLIENT_AVATAR_CACHE_TTL_MS : CLIENT_AVATAR_MISS_TTL_MS;
      if (now - cached.ts < ttl) {
        if (cached.url) result[uid] = cached.url;
        continue;
      }
    }
    toFetch.push(uid);
  }

  if (toFetch.length > 0 && auth.currentUser) {
    await Promise.all(
      toFetch.map(async (uid) => {
        try {
          const [gpSnap, userSnap] = await Promise.all([
            getDoc(doc(db, 'gaming_profiles', uid)).catch(() => null),
            getDoc(doc(db, 'users', uid)).catch(() => null),
          ]);
          let resolved =
            pickValidDocAvatar(gpSnap?.exists() ? (gpSnap.data() as Record<string, unknown>) : null) ||
            pickValidDocAvatar(userSnap?.exists() ? (userSnap.data() as Record<string, unknown>) : null);

          if (!resolved) {
            const statsSnap = await getDoc(doc(db, 'game_user_stats', uid)).catch(() => null);
            resolved = pickValidDocAvatar(
              statsSnap?.exists() ? (statsSnap.data() as Record<string, unknown>) : null
            );
          }

          if (!resolved && auth.currentUser?.uid === uid && isRenderableGameAvatar(auth.currentUser.photoURL)) {
            resolved = auth.currentUser.photoURL || '';
          }

          clientAvatarCache.set(uid, { url: resolved, ts: Date.now() });
          if (resolved) result[uid] = resolved;
        } catch {
          // Ignore per-user lookup errors
        }
      })
    );
  }

  return result;
}

function mergeLeaderboardRows(
  primary: LeaderboardRow[],
  secondary: LeaderboardRow[]
): LeaderboardRow[] {
  const byUid = new Map<string, LeaderboardRow>();
  [...secondary, ...primary].forEach((row) => {
    if (!row?.uid) return;
    const prev = byUid.get(row.uid);
    const cleanRowAvatar = isRenderableGameAvatar(row.avatar) ? row.avatar!.trim() : '';
    if (!prev) {
      byUid.set(row.uid, { ...row, avatar: cleanRowAvatar });
    } else {
      const cleanPrevAvatar = isRenderableGameAvatar(prev.avatar) ? prev.avatar!.trim() : '';
      byUid.set(row.uid, {
        uid: row.uid,
        name: row.name || prev.name || 'Player',
        avatar: cleanRowAvatar || cleanPrevAvatar || '',
        points: Math.max(row.points || 0, prev.points || 0),
        wins: Math.max(row.wins || 0, prev.wins || 0),
        bestStreak: Math.max(row.bestStreak || 0, prev.bestStreak || 0),
        bestScore: Math.max(row.bestScore || 0, prev.bestScore || 0),
      });
    }
  });
  return Array.from(byUid.values()).sort((a, b) => {
    if ((b.points || 0) !== (a.points || 0)) return (b.points || 0) - (a.points || 0);
    return (b.wins || 0) - (a.wins || 0);
  });
}

export async function fetchLeaderboard(
  gameId: GameId | string | 'overall'
): Promise<LeaderboardRow[]> {
  const [fsRows, srvRows] = await Promise.all([
    (async (): Promise<LeaderboardRow[]> => {
      try {
        if (gameId === 'overall') {
          const q = query(
            collection(db, 'game_user_stats'),
            where('points', '>=', 0),
            orderBy('points', 'desc'),
            limit(50)
          );
          const snap = await getDocs(q);
          return snap.docs.map((d) => {
            const data = d.data() as GameUserStatsRecord;
            return {
              uid: data.uid || d.id,
              name: data.name || 'Player',
              avatar: isRenderableGameAvatar(data.avatar) ? data.avatar : '',
              points: Number(data.points) || 0,
              wins: Number(data.wins) || 0,
              bestStreak: Number(data.bestStreak) || 0,
            };
          });
        }
        const q = query(
          collection(db, 'game_leaderboards'),
          where('points', '>=', 0),
          orderBy('points', 'desc'),
          limit(150)
        );
        const snap = await getDocs(q);
        return snap.docs
          .map((d) => d.data() as Record<string, unknown>)
          .filter((data) => String(data.gameId || '') === String(gameId))
          .slice(0, 50)
          .map((data) => ({
            uid: String(data.uid || ''),
            name: String(data.name || 'Player'),
            avatar:
              typeof data.avatar === 'string' && isRenderableGameAvatar(data.avatar)
                ? data.avatar
                : '',
            points: Number(data.points) || 0,
            wins: Number(data.wins) || 0,
            bestStreak: Number(data.bestStreak) || 0,
            bestScore: Number(data.bestScore) || 0,
          }));
      } catch (err) {
        console.warn('[fetchLeaderboard] Firestore error:', err);
        return [];
      }
    })(),
    apiGamesRequest<{ ok: true; rows: LeaderboardRow[] }>(
      `/api/games/leaderboard?gameId=${encodeURIComponent(gameId)}`
    )
      .then((r) => r.rows || [])
      .catch(() => [] as LeaderboardRow[]),
  ]);

  const merged = mergeLeaderboardRows(fsRows, srvRows);
  const missingUids = merged
    .slice(0, 30)
    .filter((r) => !isRenderableGameAvatar(r.avatar))
    .map((r) => r.uid);
  if (missingUids.length === 0) return merged;

  const avatarMap = await resolveLeaderboardPlayerAvatars(missingUids);
  return merged.map((row) =>
    !isRenderableGameAvatar(row.avatar) && avatarMap[row.uid]
      ? { ...row, avatar: avatarMap[row.uid] }
      : row
  );
}

export function subscribeGlobalGameLeaderboard(
  gameId: GameId | string | 'overall',
  callback: (rows: LeaderboardRow[]) => void,
  onError?: (msg: string) => void
): () => void {
  if (!auth.currentUser) {
    callback([]);
    return () => {};
  }
  let closed = false;
  let fsRows: LeaderboardRow[] = [];
  let srvRows: LeaderboardRow[] = [];
  const enrichedMap = new Map<string, string>();
  const resolvingUids = new Set<string>();

  const applyAndEmit = () => {
    if (closed) return;
    const merged = mergeLeaderboardRows(fsRows, srvRows).map((row) => {
      if (isRenderableGameAvatar(row.avatar)) return row;
      const resolved = enrichedMap.get(row.uid);
      return resolved ? { ...row, avatar: resolved } : row;
    });
    callback(merged);

    const missing = merged
      .slice(0, 25)
      .filter((r) => !isRenderableGameAvatar(r.avatar) && !resolvingUids.has(r.uid))
      .map((r) => r.uid);
    if (missing.length > 0) {
      missing.forEach((u) => resolvingUids.add(u));
      void resolveLeaderboardPlayerAvatars(missing).then((resolved) => {
        if (closed) return;
        let updated = false;
        for (const [uid, url] of Object.entries(resolved)) {
          if (url && enrichedMap.get(uid) !== url) {
            enrichedMap.set(uid, url);
            updated = true;
          }
        }
        if (updated) {
          const next = mergeLeaderboardRows(fsRows, srvRows).map((row) => {
            if (isRenderableGameAvatar(row.avatar)) return row;
            const url = enrichedMap.get(row.uid);
            return url ? { ...row, avatar: url } : row;
          });
          callback(next);
        }
      });
    }
  };

  void apiGamesRequest<{ ok: true; rows: LeaderboardRow[] }>(
    `/api/games/leaderboard?gameId=${encodeURIComponent(gameId)}`
  )
    .then((r) => {
      if (closed) return;
      srvRows = r.rows || [];
      applyAndEmit();
    })
    .catch(() => {});

  const qTarget =
    gameId === 'overall'
      ? query(
          collection(db, 'game_user_stats'),
          where('points', '>=', 0),
          orderBy('points', 'desc'),
          limit(50)
        )
      : query(
          collection(db, 'game_leaderboards'),
          where('points', '>=', 0),
          orderBy('points', 'desc'),
          limit(150)
        );

  const unsub = onSnapshot(
    qTarget,
    (snap) => {
      if (gameId === 'overall') {
        fsRows = snap.docs.map((d) => {
          const data = d.data() as GameUserStatsRecord;
          return {
            uid: data.uid || d.id,
            name: data.name || 'Player',
            avatar: isRenderableGameAvatar(data.avatar) ? data.avatar : '',
            points: Number(data.points) || 0,
            wins: Number(data.wins) || 0,
            bestStreak: Number(data.bestStreak) || 0,
          };
        });
      } else {
        fsRows = snap.docs
          .map((d) => d.data() as Record<string, unknown>)
          .filter((data) => String(data.gameId || '') === String(gameId))
          .slice(0, 50)
          .map((data) => ({
            uid: String(data.uid || ''),
            name: String(data.name || 'Player'),
            avatar:
              typeof data.avatar === 'string' && isRenderableGameAvatar(data.avatar)
                ? data.avatar
                : '',
            points: Number(data.points) || 0,
            wins: Number(data.wins) || 0,
            bestStreak: Number(data.bestStreak) || 0,
            bestScore: Number(data.bestScore) || 0,
          }));
      }
      applyAndEmit();
    },
    (err) => {
      const msg = formatReadableGameError(err);
      console.warn('[subscribeGlobalGameLeaderboard] Firestore listener error:', msg);
      onError?.(msg);
    }
  );

  return () => {
    closed = true;
    unsub();
  };
}

export async function fetchActiveGameRooms(): Promise<GameRoomState[]> {
  const [fsRooms, srvRooms] = await Promise.all([
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'game_rooms'), where('status', 'in', ['waiting', 'active']), limit(40))
        );
        return snap.docs.map((d) => d.data() as GameRoomState);
      } catch {
        return [] as GameRoomState[];
      }
    })(),
    apiGamesRequest<{ ok: true; rooms: GameRoomState[] }>('/api/games/rooms')
      .then((r) => r.rooms || [])
      .catch(() => [] as GameRoomState[]),
  ]);

  const byId = new Map<string, GameRoomState>();
  [...srvRooms, ...fsRooms].forEach((r) => {
    if (r?.roomId) byId.set(r.roomId, r);
  });
  return Array.from(byId.values()).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
}

export function subscribeActiveGameRooms(
  callback: (rooms: GameRoomState[]) => void
): () => void {
  if (!auth.currentUser) {
    callback([]);
    return () => {};
  }
  let closed = false;
  let fsRooms: GameRoomState[] = [];
  let srvRooms: GameRoomState[] = [];

  const emit = () => {
    if (closed) return;
    const byId = new Map<string, GameRoomState>();
    [...srvRooms, ...fsRooms].forEach((r) => {
      if (r?.roomId) byId.set(r.roomId, r);
    });
    callback(
      Array.from(byId.values()).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
    );
  };

  void apiGamesRequest<{ ok: true; rooms: GameRoomState[] }>('/api/games/rooms')
    .then((r) => {
      if (closed) return;
      srvRooms = r.rooms || [];
      emit();
    })
    .catch(() => {});

  const qRooms = query(
    collection(db, 'game_rooms'),
    where('status', 'in', ['waiting', 'active']),
    limit(40)
  );
  const unsub = onSnapshot(
    qRooms,
    (snap) => {
      fsRooms = snap.docs.map((d) => d.data() as GameRoomState);
      emit();
    },
    () => {}
  );

  return () => {
    closed = true;
    unsub();
  };
}

export async function resetLeaderboardForGame(
  gameId: GameId | string | 'overall',
  uid?: string
): Promise<void> {
  await apiGamesRequest('/api/games/admin/reset-leaderboard', {
    method: 'POST',
    body: { gameId, uid },
  }).catch(() => {});

  try {
    if (gameId === 'overall') {
      if (uid) {
        await deleteDoc(doc(db, 'game_user_stats', uid)).catch(() => {});
      } else {
        const snap = await getDocs(query(collection(db, 'game_user_stats'), limit(100)));
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
      }
    } else {
      const snap = await getDocs(query(collection(db, 'game_leaderboards'), limit(150)));
      const matches = snap.docs.filter((d) => {
        const data = d.data() as Record<string, unknown>;
        return String(data.gameId || '') === String(gameId) && (!uid || String(data.uid) === uid);
      });
      await Promise.all(matches.map((d) => deleteDoc(d.ref).catch(() => {})));
    }
  } catch (err) {
    console.warn('[resetLeaderboardForGame] Firestore cleanup warning:', err);
  }
}

// === TOURNAMENTS (Firestore Real-Time + Esports Backend Sync) ===
function mirrorEsportsTournamentFirestore(trn: GameTournamentRecord): void {
  if (!trn?.id) return;
  try {
    const clean = stripUndefinedDeep({
      ...trn,
      updatedAtMs: trn.updatedAtMs || Date.now(),
    });
    void setDoc(doc(db, 'esports_tournaments', trn.id), clean as Record<string, unknown>, {
      merge: true,
    }).catch((err) => {
      console.warn('[mirrorEsportsTournamentFirestore] Sync warning:', err);
    });
  } catch {
    // non-fatal mirror
  }
}

export async function fetchTournaments(includeDrafts = false): Promise<GameTournamentRecord[]> {
  const [fsTrns, srvTrns] = await Promise.all([
    (async () => {
      try {
        const q = includeDrafts
          ? query(collection(db, 'esports_tournaments'), limit(50))
          : query(
              collection(db, 'esports_tournaments'),
              where('status', 'in', [
                'published',
                'open',
                'registration_closed',
                'live',
                'paused',
                'completed',
                'cancelled',
              ]),
              limit(50)
            );
        const snap = await getDocs(q);
        return snap.docs.map((d) => d.data() as GameTournamentRecord);
      } catch {
        return [] as GameTournamentRecord[];
      }
    })(),
    apiGamesRequest<{ ok: true; tournaments: GameTournamentRecord[] }>('/api/games/tournaments')
      .then((r) => r.tournaments || [])
      .catch(() => [] as GameTournamentRecord[]),
  ]);

  const byId = new Map<string, GameTournamentRecord>();
  [...fsTrns, ...srvTrns].forEach((t) => {
    if (t?.id) byId.set(t.id, t);
  });
  return Array.from(byId.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
}

export function subscribeTournaments(
  callback: (tournaments: GameTournamentRecord[]) => void,
  includeDrafts = false,
  onError?: (msg: string) => void
): () => void {
  if (!auth.currentUser) {
    callback([]);
    return () => {};
  }
  let closed = false;
  let fsList: GameTournamentRecord[] = [];
  let srvList: GameTournamentRecord[] = [];

  const emit = () => {
    if (closed) return;
    const byId = new Map<string, GameTournamentRecord>();
    // Put Firestore first, then overwrite with fresher updatedAtMs if either source is newer
    [...fsList, ...srvList].forEach((t) => {
      if (!t?.id) return;
      const prev = byId.get(t.id);
      if (!prev || (t.updatedAtMs || t.createdAtMs || 0) >= (prev.updatedAtMs || prev.createdAtMs || 0)) {
        byId.set(t.id, t);
      }
    });
    callback(
      Array.from(byId.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    );
  };

  void apiGamesRequest<{ ok: true; tournaments: GameTournamentRecord[] }>('/api/games/tournaments')
    .then((r) => {
      if (closed) return;
      srvList = r.tournaments || [];
      emit();
    })
    .catch(() => {});

  const qTrn = includeDrafts
    ? query(collection(db, 'esports_tournaments'), limit(50))
    : query(
        collection(db, 'esports_tournaments'),
        where('status', 'in', [
          'published',
          'open',
          'registration_closed',
          'live',
          'paused',
          'completed',
          'cancelled',
        ]),
        limit(50)
      );

  const unsubFs = onSnapshot(
    qTrn,
    (snap) => {
      fsList = snap.docs.map((d) => d.data() as GameTournamentRecord);
      emit();
    },
    (err) => {
      const msg = formatReadableGameError(err);
      console.warn('[subscribeTournaments] Firestore listener error:', msg);
      onError?.(msg);
    }
  );

  const poll = window.setInterval(() => {
    void apiGamesRequest<{ ok: true; tournaments: GameTournamentRecord[] }>('/api/games/tournaments')
      .then((r) => {
        if (closed) return;
        srvList = r.tournaments || [];
        emit();
      })
      .catch(() => {});
  }, 6000);

  return () => {
    closed = true;
    window.clearInterval(poll);
    unsubFs();
  };
}

export async function uploadTournamentBanner(tournamentId: string, file: File): Promise<string> {
  const uid = auth.currentUser?.uid || 'anon';
  const cleanId = (tournamentId || 'draft').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `tournament_banners/${cleanId}/${uid}/${Date.now()}_${safeName}`;
  try {
    const sRef = storageRef(storage, path);
    const snap = await uploadBytes(sRef, file, { contentType: file.type || 'image/png' });
    return await getDownloadURL(snap.ref);
  } catch {
    return await new Promise<string>((resolve, reject) => {
      const img = new Image();
      const reader = new FileReader();
      reader.onload = () => {
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const maxW = 640;
          const scale = img.width > maxW ? maxW / img.width : 1;
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx2d = canvas.getContext('2d');
          ctx2d?.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.72).slice(0, 65000));
        };
        img.onerror = () => resolve(String(reader.result || '').slice(0, 65000));
        img.src = String(reader.result || '');
      };
      reader.onerror = () => reject(new Error('Failed to read banner image.'));
      reader.readAsDataURL(file);
    });
  }
}

export async function createTournament(params: {
  title: string;
  description?: string;
  rulesText?: string;
  gameId: GameId | string;
  bannerUrl?: string;
  entryRequirement?: TournamentEntryRequirement;
  minPoints?: number;
  entryFeePts?: number;
  maxPlayers: number;
  maxTeams?: number;
  mode?: EsportsGameMode;
  teamSize?: EsportsTeamSize;
  totalRounds?: number;
  qualifyPerRound?: number;
  scoringRules?: EsportsScoringRules;
  prizeLabel: string;
  prizePoolPts?: number;
  prizeBreakdown?: Array<{ rank: number; label: string; points: number }>;
  scheduledStartAtMs?: number;
  status?: 'draft' | 'open';
  autoJoinCreator?: boolean;
  rewardType?: 'xp' | 'money' | 'both';
  moneyPrizeAmount?: number;
  moneyCurrency?: string;
  isOfficialAdmin?: boolean;
  tournamentChatEnabled?: boolean;
  createdByUid?: string;
  createdByName?: string;
  creatorAvatar?: string;
  visibility?: 'public' | 'private';
  joinCode?: string;
}): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    '/api/games/tournaments',
    {
      method: 'POST',
      body: {
        title: params.title,
        description: params.description || '',
        rulesText: params.rulesText || '',
        gameId: params.gameId,
        bannerUrl: params.bannerUrl || '',
        entryRequirement: params.entryRequirement || 'none',
        minPoints: params.minPoints || 0,
        entryFeePts: params.entryFeePts || 0,
        maxPlayers: Math.max(2, Math.min(256, params.maxPlayers || 16)),
        maxTeams: params.maxTeams,
        mode: params.mode || 'solo',
        teamSize: params.teamSize,
        totalRounds: params.totalRounds || 3,
        qualifyPerRound: params.qualifyPerRound || 4,
        scoringRules: params.scoringRules,
        prizeLabel: params.prizeLabel || 'Champion Crown + 250 pts',
        prizePoolPts: params.prizePoolPts ?? 250,
        rewardType: params.rewardType || 'xp',
        moneyPrizeAmount: params.moneyPrizeAmount || 0,
        moneyCurrency: params.moneyCurrency || 'USD',
        isOfficialAdmin: Boolean(params.isOfficialAdmin),
        tournamentChatEnabled: params.tournamentChatEnabled !== false,
        prizeBreakdown: params.prizeBreakdown,
        scheduledStartAtMs: params.scheduledStartAtMs,
        status: params.status || 'open',
        autoJoinCreator: params.autoJoinCreator,
        visibility: params.visibility || 'public',
        joinCode: params.joinCode,
        createdByName: params.createdByName,
        creatorAvatar: params.creatorAvatar,
      },
    }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function editEsportsTournament(
  tournamentId: string,
  updates: Record<string, unknown>
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}`,
    { method: 'PUT', body: updates }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function publishEsportsTournament(
  tournamentId: string
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/publish`,
    { method: 'POST', body: {} }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function joinTournament(
  tournamentId: string,
  uid: string,
  name: string,
  options?: {
    joinCode?: string;
    avatar?: string;
    teamAction?: 'create' | 'join';
    teamId?: string;
    teamName?: string;
    teamTag?: string;
    externalTeamId?: string;
  }
): Promise<GameTournamentRecord> {
  try {
    const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
      `/api/games/tournaments/${encodeURIComponent(tournamentId)}/register`,
      {
        method: 'POST',
        body: {
          name,
          joinCode: options?.joinCode,
          avatar: options?.avatar,
          teamAction: options?.teamAction,
          teamId: options?.teamId,
          teamName: options?.teamName,
          teamTag: options?.teamTag,
          externalTeamId: options?.externalTeamId,
        },
      }
    );
    mirrorEsportsTournamentFirestore(res.tournament);
    return res.tournament;
  } catch (apiErr) {
    // Fallback if tournament exists only in Firestore (e.g., server cold start)
    const snap = await getDoc(doc(db, 'esports_tournaments', tournamentId));
    if (!snap.exists()) throw apiErr;
    const trn = snap.data() as GameTournamentRecord;
    if (trn.status !== 'open' && trn.status !== 'published') throw apiErr;
    const activeUid = uid || auth.currentUser?.uid || '';
    if (!activeUid) throw apiErr;
    const participants = { ...(trn.participants || {}) };
    if (Object.keys(participants).length >= (trn.maxPlayers || 64)) {
      throw new Error('Tournament is already full.');
    }
    if (!participants[activeUid]) {
      const now = Date.now();
      participants[activeUid] = {
        uid: activeUid,
        name: (name || 'Player').slice(0, 80),
        avatar: options?.avatar || '',
        joinedAtMs: now,
      };
      const updated: GameTournamentRecord = {
        ...trn,
        participants,
        updatedAtMs: now,
      };
      await updateDoc(doc(db, 'esports_tournaments', tournamentId), {
        participants,
        updatedAtMs: now,
      });
      return updated;
    }
    return trn;
  }
}

export async function withdrawTournament(tournamentId: string): Promise<GameTournamentRecord> {
  try {
    const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
      `/api/games/tournaments/${encodeURIComponent(tournamentId)}/withdraw`,
      { method: 'POST', body: {} }
    );
    mirrorEsportsTournamentFirestore(res.tournament);
    return res.tournament;
  } catch (apiErr) {
    const uid = auth.currentUser?.uid;
    const snap = await getDoc(doc(db, 'esports_tournaments', tournamentId));
    if (!snap.exists() || !uid) throw apiErr;
    const trn = snap.data() as GameTournamentRecord;
    const participants = { ...(trn.participants || {}) };
    delete participants[uid];
    const now = Date.now();
    await updateDoc(doc(db, 'esports_tournaments', tournamentId), {
      participants,
      updatedAtMs: now,
    });
    return { ...trn, participants, updatedAtMs: now };
  }
}

export async function closeTournamentRegistration(
  tournamentId: string
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/close-registration`,
    { method: 'POST', body: {} }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function startEsportsTournament(
  tournamentId: string,
  groupsCount = 2
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/start`,
    { method: 'POST', body: { groupsCount } }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function generateTournamentBracket(
  tournamentId: string
): Promise<GameTournamentRecord> {
  return startEsportsTournament(tournamentId, 2);
}

export async function pauseEsportsTournament(tournamentId: string): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/pause`,
    { method: 'POST', body: {} }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function resumeEsportsTournament(tournamentId: string): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/resume`,
    { method: 'POST', body: {} }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function endEsportsTournament(tournamentId: string): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/end`,
    { method: 'POST', body: {} }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function cancelEsportsTournament(tournamentId: string): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/cancel`,
    { method: 'POST', body: {} }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function deleteEsportsTournament(tournamentId: string): Promise<void> {
  await apiGamesRequest<{ ok: true }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}`,
    { method: 'DELETE' }
  ).catch(() => {});
  await deleteDoc(doc(db, 'esports_tournaments', tournamentId)).catch(() => {});
}

export async function submitEsportsRoundResult(
  tournamentId: string,
  roundIndex: number,
  payload: {
    groupId: string;
    participantId: string;
    kills: number;
    placement: number;
    survivalMinutes: number;
    bonusPoints?: number;
    verifyNow?: boolean;
  }
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/rounds/${roundIndex}/results`,
    { method: 'POST', body: payload }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function verifyEsportsRoundResult(
  tournamentId: string,
  roundIndex: number,
  payload: {
    groupId: string;
    participantId: string;
    kills?: number;
    placement?: number;
    survivalMinutes?: number;
    bonusPoints?: number;
    corrected?: boolean;
  }
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/rounds/${roundIndex}/verify`,
    { method: 'POST', body: payload }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function advanceEsportsRound(
  tournamentId: string,
  options?: { advanceCount?: number; nextGroupsCount?: number }
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/advance-round`,
    { method: 'POST', body: options || {} }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function submitEsportsDispute(
  tournamentId: string,
  payload: { roundIndex: number; groupId: string; reason: string }
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/disputes`,
    { method: 'POST', body: payload }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function resolveEsportsDispute(
  tournamentId: string,
  disputeId: string,
  payload: {
    reject?: boolean;
    resolutionNote?: string;
    kills?: number;
    placement?: number;
    survivalMinutes?: number;
    bonusPoints?: number;
  }
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/disputes/${encodeURIComponent(
      disputeId
    )}/resolve`,
    { method: 'POST', body: payload }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function issueEsportsRewards(
  tournamentId: string
): Promise<{ tournament: GameTournamentRecord; payouts: EsportsRewardPayout[] }> {
  const res = await apiGamesRequest<{
    ok: true;
    tournament: GameTournamentRecord;
    payouts: EsportsRewardPayout[];
  }>(`/api/games/tournaments/${encodeURIComponent(tournamentId)}/issue-rewards`, {
    method: 'POST',
    body: {},
  });
  mirrorEsportsTournamentFirestore(res.tournament);
  for (const p of res.payouts || []) {
    try {
      void setDoc(
        doc(db, 'tournament_rewards', p.payoutId),
        stripUndefinedDeep(p as unknown as Record<string, unknown>),
        { merge: true }
      ).catch(() => {});

      void creditPlayerNexusXp({
        uid: p.recipientUid,
        nexusAccountId: p.nexusAccountId,
        pointsAwarded: p.pointsAwarded,
        tournamentId: p.tournamentId,
        tournamentTitle: p.tournamentTitle,
        rank: p.rank,
        rewardType: p.rewardType,
        moneyAwarded: p.moneyAwarded,
        moneyCurrency: p.moneyCurrency,
      }).catch((err) => {
        console.warn('[issueEsportsRewards] Auto-credit warning:', err);
      });
    } catch {
      // non-fatal
    }
  }
  return { tournament: res.tournament, payouts: res.payouts || [] };
}

export async function fetchEsportsRewardHistory(): Promise<EsportsRewardPayout[]> {
  try {
    const res = await apiGamesRequest<{ ok: true; payouts: EsportsRewardPayout[] }>(
      '/api/games/tournaments/rewards/history'
    );
    return res.payouts || [];
  } catch {
    return [];
  }
}

export async function spectateEsportsGroup(
  tournamentId: string,
  groupId: string
): Promise<{
  ok: boolean;
  supported: boolean;
  roomActive?: boolean;
  room?: GameRoomState;
  reason?: string;
}> {
  return apiGamesRequest(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/spectate/${encodeURIComponent(
      groupId
    )}`
  );
}

export async function launchTournamentMatchRoom(
  tournamentId: string,
  matchId: string
): Promise<{ room: GameRoomState; tournament: GameTournamentRecord }> {
  const res = await apiGamesRequest<{
    ok: true;
    room: GameRoomState;
    tournament: GameTournamentRecord;
  }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(
      matchId
    )}/launch-room`,
    { method: 'POST', body: {} }
  );
  await syncRoomToFirestore(res.room, false);
  notifyRoomSnapshot(res.room);
  return { room: res.room, tournament: res.tournament };
}

export async function disputeTournamentMatch(
  tournamentId: string,
  matchId: string,
  reason: string
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(
      matchId
    )}/dispute`,
    { method: 'POST', body: { reason } }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function adminResolveTournamentMatch(
  tournamentId: string,
  matchId: string,
  winnerUid: string
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/admin-resolve-match`,
    { method: 'POST', body: { matchId, winnerUid } }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function adminDeclareTournamentWinner(
  tournamentId: string,
  winnerUid: string
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/admin-declare-winner`,
    { method: 'POST', body: { winnerUid } }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

export async function adminSuspendTournamentPlayer(
  tournamentId: string,
  uid: string,
  reason: string
): Promise<GameTournamentRecord> {
  const res = await apiGamesRequest<{ ok: true; tournament: GameTournamentRecord }>(
    `/api/games/tournaments/${encodeURIComponent(tournamentId)}/admin-suspend`,
    { method: 'POST', body: { uid, reason } }
  );
  mirrorEsportsTournamentFirestore(res.tournament);
  return res.tournament;
}

// === DYNAMIC GAME MANAGEMENT SERVICE ===
export async function uploadGameAsset(
  gameId: string,
  file: File,
  kind: 'logo' | 'banner'
): Promise<string> {
  const cleanId = (gameId || 'temp').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `game_assets/${cleanId}/${kind}_${Date.now()}_${safeName}`;

  try {
    const sRef = storageRef(storage, path);
    const snap = await uploadBytes(sRef, file, {
      contentType: file.type || 'image/png',
      customMetadata: { gameId: cleanId, assetKind: kind },
    });
    return await getDownloadURL(snap.ref);
  } catch (err) {
    console.warn('[uploadGameAsset] Storage upload failed, converting to dataURL:', err);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });
  }
}

export async function fetchDynamicGames(includeAll = false): Promise<DynamicGameDefinition[]> {
  try {
    const res = await apiGamesRequest<{ ok: true; games: DynamicGameDefinition[] }>(
      `/api/games/dynamic${includeAll ? '?includeAll=true' : ''}`
    );
    return res.games || [];
  } catch (err) {
    console.warn('[fetchDynamicGames] Error:', err);
    return [];
  }
}

export async function saveDynamicGame(
  game: Partial<DynamicGameDefinition> & { name: string }
): Promise<DynamicGameDefinition> {
  const res = await apiGamesRequest<{ ok: true; game: DynamicGameDefinition }>(
    '/api/games/dynamic',
    {
      method: 'POST',
      body: {
        ...game,
        published: game.published ?? true,
      },
    }
  );
  try {
    if (res.game && res.game.id) {
      await setDoc(
        doc(db, 'dynamic_games', res.game.id),
        stripUndefinedDeep({
          ...res.game,
          updatedAt: serverTimestamp(),
        }),
        { merge: true }
      );
    }
  } catch (fsErr) {
    console.warn('[saveDynamicGame] Firestore sync warning:', fsErr);
  }
  return res.game;
}

export async function updateDynamicGame(
  id: string,
  updates: Partial<DynamicGameDefinition>
): Promise<DynamicGameDefinition> {
  const res = await apiGamesRequest<{ ok: true; game: DynamicGameDefinition }>(
    `/api/games/dynamic/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: updates as Record<string, unknown>,
    }
  );
  try {
    if (res.game && res.game.id) {
      await setDoc(
        doc(db, 'dynamic_games', res.game.id),
        stripUndefinedDeep({
          ...res.game,
          updatedAt: serverTimestamp(),
        }),
        { merge: true }
      );
    }
  } catch (fsErr) {
    console.warn('[updateDynamicGame] Firestore sync warning:', fsErr);
  }
  return res.game;
}

export async function deleteDynamicGame(id: string): Promise<void> {
  await apiGamesRequest<{ ok: true; id: string }>(
    `/api/games/dynamic/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    }
  );
  try {
    await deleteDoc(doc(db, 'dynamic_games', id));
  } catch (fsErr) {
    console.warn('[deleteDynamicGame] Firestore delete warning:', fsErr);
  }
}

export function subscribeDynamicGames(
  callback: (games: DynamicGameDefinition[]) => void,
  includeAll = false
): () => void {
  let active = true;
  const cachedGames = new Map<string, DynamicGameDefinition>();

  const emit = () => {
    if (!active) return;
    let list = Array.from(cachedGames.values());
    if (!includeAll) {
      list = list.filter((g) => g.published !== false && g.status !== 'disabled');
    }
    list.sort((a, b) => {
      const oA = typeof a.displayOrder === 'number' ? a.displayOrder : 999;
      const oB = typeof b.displayOrder === 'number' ? b.displayOrder : 999;
      if (oA !== oB) return oA - oB;
      return (b.createdAtMs || 0) - (a.createdAtMs || 0);
    });
    callback(list);
  };

  void fetchDynamicGames(includeAll).then((initial) => {
    if (active && initial && initial.length > 0) {
      initial.forEach((g) => cachedGames.set(g.id, g));
      emit();
    }
  });

  let unsubFirestore = () => {};
  try {
    const colRef = collection(db, 'dynamic_games');
    unsubFirestore = onSnapshot(
      colRef,
      (snapshot) => {
        if (!active) return;
        snapshot.docs.forEach((d) => {
          const data = d.data() as DynamicGameDefinition;
          cachedGames.set(d.id, { ...data, id: d.id });
        });
        emit();
      },
      (err) => {
        console.warn('[subscribeDynamicGames] Firestore listener:', err);
      }
    );
  } catch (err) {
    console.warn('[subscribeDynamicGames] Firestore init warning:', err);
  }

  return () => {
    active = false;
    unsubFirestore();
  };
}

// ============================================================
// TOURNAMENT CHAT & REAL-TIME STRATEGY MESSAGES
// ============================================================
export function subscribeTournamentMessages(
  tournamentId: string,
  callback: (messages: TournamentChatMessage[]) => void
): () => void {
  if (!tournamentId) {
    callback([]);
    return () => {};
  }
  try {
    const colRef = collection(db, 'esports_tournaments', tournamentId, 'messages');
    const q = query(colRef, orderBy('createdAtMs', 'asc'), limit(150));
    return onSnapshot(
      q,
      (snapshot) => {
        const list: TournamentChatMessage[] = snapshot.docs.map((d) => ({
          ...(d.data() as TournamentChatMessage),
          id: d.id,
        }));
        callback(list);
      },
      (err) => {
        console.warn('[subscribeTournamentMessages] Snapshot warning:', err);
      }
    );
  } catch (err) {
    console.warn('[subscribeTournamentMessages] Init warning:', err);
    return () => {};
  }
}

export async function sendTournamentMessage(
  tournamentId: string,
  payload: {
    senderUid: string;
    senderName: string;
    senderAvatar?: string;
    isOrganizer?: boolean;
    isAdmin?: boolean;
    text: string;
    roomCode?: string;
  }
): Promise<void> {
  if (!tournamentId || !payload.text.trim()) return;
  const msgId = `tmsg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const docRef = doc(db, 'esports_tournaments', tournamentId, 'messages', msgId);
  const data: TournamentChatMessage = {
    id: msgId,
    tournamentId,
    senderUid: payload.senderUid,
    senderName: payload.senderName || 'Nexus Player',
    senderAvatar: payload.senderAvatar || '',
    isOrganizer: Boolean(payload.isOrganizer),
    isAdmin: Boolean(payload.isAdmin),
    text: payload.text.trim().slice(0, 1000),
    roomCode: payload.roomCode?.toUpperCase(),
    createdAtMs: Date.now(),
  };
  await setDoc(docRef, stripUndefinedDeep(data as unknown as Record<string, unknown>));
}

// ============================================================
// AUTOMATIC XP CREDITING, PROFILE UPDATE & TRANSACTION RECORDING
// ============================================================
export async function creditPlayerNexusXp(params: {
  uid: string;
  nexusAccountId?: string;
  pointsAwarded: number;
  tournamentId: string;
  tournamentTitle: string;
  rank?: number;
  rewardType?: 'xp' | 'money' | 'both';
  moneyAwarded?: number;
  moneyCurrency?: string;
}): Promise<{
  success: boolean;
  duplicate?: boolean;
  newXp?: number;
  newLevel?: number;
}> {
  const { uid, pointsAwarded, tournamentId, tournamentTitle, rank } = params;
  if (!uid || !tournamentId) return { success: false };

  // Idempotency: prevent duplicate XP rewards
  const rankKey = rank ?? 1;
  const txId = `tx_${safeDocId(tournamentId)}_${rankKey}_${safeDocId(uid)}`;
  const txRef = doc(db, 'tournament_transactions', txId);

  try {
    const existingTxSnap = await getDoc(txRef);
    if (existingTxSnap.exists()) {
      return { success: true, duplicate: true };
    }
  } catch {
    // proceed defensively
  }

  const now = Date.now();
  const nexusAccountId = params.nexusAccountId || `NXS-${uid.slice(0, 8).toUpperCase()}`;
  const rewardType = params.rewardType || 'xp';

  const txRecord: TournamentTransactionRecord = {
    txId,
    recipientUid: uid,
    nexusAccountId,
    tournamentId,
    tournamentTitle,
    rank,
    rewardType,
    pointsAwarded: Math.max(0, pointsAwarded),
    moneyAwarded: params.moneyAwarded,
    moneyCurrency: params.moneyCurrency || 'USD',
    status: 'credited',
    timestamp: now,
  };

  // 1. Record immutable transaction in tournament_transactions
  try {
    await setDoc(txRef, stripUndefinedDeep(txRecord as unknown as Record<string, unknown>));
  } catch (err) {
    console.warn('[creditPlayerNexusXp] Could not write transaction record:', err);
  }

  // 2. Fetch and update GamingProfile in Firestore
  let updatedXp = pointsAwarded;
  let updatedLevel = 1;
  try {
    const profileRef = doc(db, 'gaming_profiles', uid);
    const profSnap = await getDoc(profileRef);
    if (profSnap.exists()) {
      const currentProfile = profSnap.data() as GamingProfile;
      updatedXp = Math.max(0, (currentProfile.xp || 0) + pointsAwarded);
      updatedLevel = Math.max(1, Math.floor(updatedXp / 250) + 1);
      const isWinner = rank === 1;
      await updateDoc(profileRef, {
        xp: updatedXp,
        level: updatedLevel,
        tournamentsPlayed: (currentProfile.tournamentsPlayed || 0) + 1,
        tournamentsWon: (currentProfile.tournamentsWon || 0) + (isWinner ? 1 : 0),
        updatedAtMs: now,
      });
    } else {
      updatedLevel = Math.max(1, Math.floor(pointsAwarded / 250) + 1);
      await setDoc(profileRef, {
        uid,
        gamingUsername: `Player_${uid.slice(0, 6)}`,
        displayName: 'Nexus Champion',
        bio: 'Competitive Esports Player in Nexus Chat',
        favoriteGames: [],
        xp: pointsAwarded,
        level: updatedLevel,
        achievements: [],
        tournamentsWon: rank === 1 ? 1 : 0,
        tournamentsPlayed: 1,
        followersCount: 0,
        followingCount: 0,
        friendsCount: 0,
        createdAtMs: now,
        updatedAtMs: now,
      });
    }
  } catch (err) {
    console.warn('[creditPlayerNexusXp] Could not update gaming profile:', err);
  }

  // 3. Update game_user_stats
  try {
    const statsRef = doc(db, 'game_user_stats', uid);
    const statsSnap = await getDoc(statsRef);
    if (statsSnap.exists()) {
      const curStats = statsSnap.data() as GameUserStatsRecord;
      await updateDoc(statsRef, {
        points: (curStats.points || 0) + pointsAwarded,
        wins: (curStats.wins || 0) + (rank === 1 ? 1 : 0),
        updatedAtMs: now,
      });
    }
  } catch (err) {
    console.warn('[creditPlayerNexusXp] Could not update stats:', err);
  }

  return { success: true, duplicate: false, newXp: updatedXp, newLevel: updatedLevel };
}

/**
 * Subscribes to a player's real-time Gaming Profile from Firestore.
 */
export function subscribeGamingProfile(
  uid: string,
  callback: (profile: GamingProfile | null) => void
): () => void {
  if (!uid) {
    callback(null);
    return () => {};
  }
  const profRef = doc(db, 'gaming_profiles', uid);
  return onSnapshot(
    profRef,
    (snap) => {
      if (snap.exists()) {
        callback(snap.data() as GamingProfile);
      } else {
        callback(null);
      }
    },
    (err) => {
      console.warn('[subscribeGamingProfile] snapshot error:', err);
      callback(null);
    }
  );
}

/**
 * Updates a player's Gaming Profile.
 */
export async function updateGamingProfile(
  uid: string,
  updates: Partial<GamingProfile>
): Promise<void> {
  if (!uid) return;
  const profRef = doc(db, 'gaming_profiles', uid);
  const snap = await getDoc(profRef);
  const now = Date.now();
  if (snap.exists()) {
    await updateDoc(profRef, stripUndefinedDeep({ ...updates, updatedAtMs: now }));
  } else {
    const newProf: GamingProfile = {
      uid,
      gamingUsername: updates.gamingUsername || `Player_${uid.slice(0, 6)}`,
      displayName: updates.displayName || 'Nexus Player',
      bio: updates.bio || 'Passionate Gamer in Nexus Chat Pro',
      favoriteGames: updates.favoriteGames || [],
      xp: updates.xp || 0,
      level: updates.level || 1,
      achievements: updates.achievements || [],
      tournamentsWon: updates.tournamentsWon || 0,
      tournamentsPlayed: updates.tournamentsPlayed || 0,
      followersCount: 0,
      followingCount: 0,
      friendsCount: 0,
      createdAtMs: now,
      updatedAtMs: now,
      ...updates,
    };
    await setDoc(profRef, stripUndefinedDeep(newProf as unknown as Record<string, unknown>));
  }
}

/**
 * Subscribes to verified Tournament Transactions for a specific player.
 */
export function subscribeUserTournamentTransactions(
  uid: string,
  callback: (txs: TournamentTransactionRecord[]) => void
): () => void {
  if (!uid) {
    callback([]);
    return () => {};
  }
  const q = query(
    collection(db, 'tournament_transactions'),
    where('recipientUid', '==', uid),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      const records: TournamentTransactionRecord[] = [];
      snap.forEach((d) => {
        records.push({ id: d.id, ...d.data() } as unknown as TournamentTransactionRecord);
      });
      // Sort descending by timestamp
      records.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      callback(records);
    },
    (err) => {
      console.warn('[subscribeUserTournamentTransactions] error:', err);
      callback([]);
    }
  );
}


