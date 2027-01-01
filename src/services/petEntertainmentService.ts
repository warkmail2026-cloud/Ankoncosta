import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { resolveApiUrl } from './apiClient';
import type {
  PetCoinWalletRecord,
  PetFashionEntry,
  PetFriendshipRecord,
  PetGiftCategory,
  PetGiftRecord,
  PetHouseCatalogItem,
  PetHouseLayoutRecord,
  PetHousePlacedItem,
  PetHouseRoomCategory,
  PetMiniGameId,
  PetMiniGameScoreRecord,
  PetMysteryBoxHistoryEntry,
  PetMysteryRewardTier,
  PetPersonalityId,
  PetRaceFormat,
  PetRaceRoomRecord,
  PetRarity,
  PetSystemConfig,
  PetUniverseUserProfile,
  PetVisitLogEntry,
  PetXpProfile,
  VirtualPetSpecies,
} from '../types';
import {
  DEFAULT_PET_UNIVERSE_CONFIG,
  getMergedHouseCatalog,
  getMergedMissionsCatalog,
  getMergedMysteryTiers,
  getMergedPetCatalog,
  PET_HOUSE_ROOMS,
  PET_RARITY_META,
} from './petUniverseCatalog';
import {
  adjustPetCoinsAtomic,
  createDefaultUniverseProfile,
} from './petUniverseService';
import { getPetDateKey } from './petXpEngine';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getWeeklyKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const startOfYear = new Date(d.getFullYear(), 0, 1);
  const diffDays = Math.floor((d.getTime() - startOfYear.getTime()) / 86_400_000);
  const week = Math.max(1, Math.ceil((diffDays + startOfYear.getDay() + 1) / 7));
  return `${d.getFullYear()}-W${String(week).padStart(2, '0')}`;
}

// ============================================================
// 1. MINI GAMES (Validated Submit + Coin Reward + Leaderboard/History)
// ============================================================

export async function submitMiniGameScore(params: {
  uid: string;
  displayName?: string;
  gameId: PetMiniGameId;
  score: number;
  durationSec: number;
  config?: PetSystemConfig;
}): Promise<{
  validatedScore: number;
  coinsAwarded: number;
  xpAwarded: number;
  abilityBonusPct?: number;
  profile?: PetUniverseUserProfile;
  scoreRecord?: PetMiniGameScoreRecord;
}> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) throw new Error('Sign in required.');
  const uCfg = params.config?.universeConfig || DEFAULT_PET_UNIVERSE_CONFIG;
  if (!uCfg.miniGamesEnabled) throw new Error('Mini games are temporarily paused by Admin.');

  const token = await user.getIdToken();
  const res = await fetch(resolveApiUrl('/api/pet-universe/minigame/validate'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      gameId: params.gameId,
      score: params.score,
      durationSec: params.durationSec,
      coinRewardCap: uCfg.miniGameCoinRewardCap,
    }),
  });

  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    validatedScore?: number;
    coinsAwarded?: number;
    xpAwarded?: number;
    abilityBonusPct?: number;
    scoreRecord?: PetMiniGameScoreRecord;
    profile?: PetUniverseUserProfile;
  };

  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not validate mini-game score.');
  }

  const validatedScore = Number(data.validatedScore || 0);
  const coinsAwarded = uCfg.coinRewardsEnabled ? Number(data.coinsAwarded || 0) : 0;
  const xpAwarded = Number(data.xpAwarded || 0);
  const record: PetMiniGameScoreRecord = data.scoreRecord || {
    id: makeId('mg'),
    uid: params.uid,
    displayName: (params.displayName || user.displayName || 'Player').slice(0, 48),
    gameId: params.gameId,
    score: validatedScore,
    coinsAwarded,
    xpAwarded,
    durationSec: Math.max(1, Math.round(params.durationSec)),
    createdAtMs: Date.now(),
  };

  await setDoc(doc(db, 'pet_minigame_scores', record.id), record).catch(() => {});

  if (coinsAwarded > 0) {
    await adjustPetCoinsAtomic({
      uid: params.uid,
      delta: coinsAwarded,
      source: 'minigame_reward',
      reason: `Mini-game (${params.gameId}) score ${validatedScore}`,
      refId: record.id,
    }).catch(() => {});
  }

  return {
    validatedScore,
    coinsAwarded,
    xpAwarded,
    abilityBonusPct: data.abilityBonusPct,
    profile: data.profile,
    scoreRecord: record,
  };
}

export async function fetchMiniGameHistory(uid: string, maxItems = 25): Promise<PetMiniGameScoreRecord[]> {
  if (!uid) return [];
  try {
    const q = query(
      collection(db, 'pet_minigame_scores'),
      where('uid', '==', uid),
      orderBy('createdAtMs', 'desc'),
      limit(Math.min(50, maxItems))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PetMiniGameScoreRecord);
  } catch {
    return [];
  }
}

export async function fetchMiniGameTopScores(gameId?: PetMiniGameId): Promise<PetMiniGameScoreRecord[]> {
  try {
    const q = gameId
      ? query(
          collection(db, 'pet_minigame_scores'),
          where('gameId', '==', gameId),
          orderBy('score', 'desc'),
          limit(12)
        )
      : query(collection(db, 'pet_minigame_scores'), orderBy('score', 'desc'), limit(15));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PetMiniGameScoreRecord);
  } catch {
    return [];
  }
}

// ============================================================
// 2. FAIR SKILL-BASED PET RACING (Zero Pay-to-Win Stats)
// ============================================================

export async function createOrJoinPetRaceRoom(params: {
  uid: string;
  displayName: string;
  petName: string;
  species: VirtualPetSpecies;
  roomId?: string;
  isPrivate?: boolean;
  maxParticipants?: number;
}): Promise<PetRaceRoomRecord> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) throw new Error('Sign in required.');
  const maxP = Math.max(2, Math.min(8, params.maxParticipants ?? 6));

  if (params.roomId) {
    const ref = doc(db, 'pet_race_rooms', params.roomId);
    return runTransaction(db, async (trx) => {
      const snap = await trx.get(ref);
      if (!snap.exists()) throw new Error('Race room not found.');
      const room = snap.data() as PetRaceRoomRecord;
      if (room.status !== 'waiting') throw new Error('This race has already started.');
      if (room.participants.some((p) => p.uid === params.uid)) return room;
      if (room.participants.length >= maxP) throw new Error('Race room is full.');
      const updated: PetRaceRoomRecord = {
        ...room,
        participants: [
          ...room.participants,
          {
            uid: params.uid,
            displayName: params.displayName.slice(0, 40),
            petName: params.petName.slice(0, 28),
            species: params.species,
            progressPct: 0,
            tapsCount: 0,
          },
        ],
        updatedAtMs: Date.now(),
      };
      trx.set(ref, updated);
      return updated;
    });
  }

  const roomId = makeId('race');
  const inviteCode = Math.random().toString(36).slice(2, 7).toUpperCase();
  const room: PetRaceRoomRecord = {
    id: roomId,
    hostUid: params.uid,
    hostName: params.displayName.slice(0, 40),
    isPrivate: Boolean(params.isPrivate),
    inviteCode,
    status: 'waiting',
    countdownSec: 3,
    participants: [
      {
        uid: params.uid,
        displayName: params.displayName.slice(0, 40),
        petName: params.petName.slice(0, 28),
        species: params.species,
        progressPct: 0,
        tapsCount: 0,
      },
    ],
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'pet_race_rooms', roomId), room);
  return room;
}

export async function listOpenPetRaceRooms(): Promise<PetRaceRoomRecord[]> {
  try {
    const q = query(
      collection(db, 'pet_race_rooms'),
      where('status', '==', 'waiting'),
      orderBy('createdAtMs', 'desc'),
      limit(15)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PetRaceRoomRecord).filter((r) => !r.isPrivate);
  } catch {
    return [];
  }
}

export function subscribePetRaceRoom(
  roomId: string,
  onChange: (room: PetRaceRoomRecord | null) => void
): () => void {
  if (!roomId) return () => {};
  return onSnapshot(
    doc(db, 'pet_race_rooms', roomId),
    (snap) => onChange(snap.exists() ? (snap.data() as PetRaceRoomRecord) : null),
    () => onChange(null)
  );
}

export async function startPetRaceRoom(roomId: string, uid: string): Promise<void> {
  const ref = doc(db, 'pet_race_rooms', roomId);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) return;
    const room = snap.data() as PetRaceRoomRecord;
    if (room.hostUid !== uid || room.status !== 'waiting') return;
    trx.set(ref, {
      ...room,
      status: 'racing',
      startedAtMs: Date.now(),
      updatedAtMs: Date.now(),
    });
  });
}

export async function sendRaceProgressTap(params: {
  roomId: string;
  uid: string;
  stepPct: number;
}): Promise<PetRaceRoomRecord | null> {
  const ref = doc(db, 'pet_race_rooms', params.roomId);
  // Pure skill step (rhythm/accuracy multiplier clamped cleanly regardless of Pet rarity/cost)
  const clampedStep = Math.max(2, Math.min(7.5, params.stepPct));
  return runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) return null;
    const room = snap.data() as PetRaceRoomRecord;
    if (room.status !== 'racing') return room;

    const existingFinished = room.participants.filter((p) => typeof p.finishedRank === 'number').length;
    let nextRank = existingFinished + 1;

    const updatedParticipants = room.participants.map((p) => {
      if (p.uid !== params.uid || p.progressPct >= 100) return p;
      const nextPct = Math.min(100, Number((p.progressPct + clampedStep).toFixed(1)));
      const finishedNow = nextPct >= 100 && typeof p.finishedRank !== 'number';
      const rank = finishedNow ? nextRank++ : p.finishedRank;
      return {
        ...p,
        progressPct: nextPct,
        tapsCount: p.tapsCount + 1,
        finishedRank: rank,
        finishTimeMs: finishedNow ? Date.now() - (room.startedAtMs || Date.now()) : p.finishTimeMs,
      };
    });

    const allDone = updatedParticipants.every((p) => p.progressPct >= 100);
    const updated: PetRaceRoomRecord = {
      ...room,
      participants: updatedParticipants,
      status: allDone ? 'finished' : 'racing',
      finishedAtMs: allDone ? Date.now() : room.finishedAtMs,
      updatedAtMs: Date.now(),
    };
    trx.set(ref, updated);
    return updated;
  });
}

export async function claimRacePodiumCoins(params: {
  roomId: string;
  uid: string;
  rank: number;
}): Promise<number> {
  const reward = params.rank === 1 ? 40 : params.rank === 2 ? 25 : 15;
  await adjustPetCoinsAtomic({
    uid: params.uid,
    delta: reward,
    source: 'race_reward',
    reason: `Pet Race Finish #${params.rank}`,
    refId: `race_${params.roomId}_${params.uid}`,
  });
  return reward;
}

export async function completePetRaceServer(params: {
  roomId?: string;
  format?: PetRaceFormat;
  rank: number;
  durationSec: number;
  tapsCount: number;
}): Promise<{
  rank: number;
  xpAwarded: number;
  speedBonusPct: number;
  raceRecord: PetRaceRoomRecord;
  profile: PetUniverseUserProfile;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const token = await user.getIdToken();
  const res = await fetch(resolveApiUrl('/api/pet-universe/racing/complete'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    rank?: number;
    xpAwarded?: number;
    speedBonusPct?: number;
    raceRecord?: PetRaceRoomRecord;
    profile?: PetUniverseUserProfile;
  };
  if (!res.ok || !data.ok || !data.profile || !data.raceRecord) {
    throw new Error(data.error || 'Could not finalize Pet Race.');
  }
  return {
    rank: Number(data.rank || params.rank),
    xpAwarded: Number(data.xpAwarded || 0),
    speedBonusPct: Number(data.speedBonusPct || 0),
    raceRecord: data.raceRecord,
    profile: data.profile,
  };
}

// ============================================================
// 3. PET FRIENDSHIPS (Mutual-Consent Requests + Level & Interactions)
// ============================================================

export function buildFriendshipDocId(uid1: string, uid2: string): string {
  return [uid1, uid2].sort().join('__');
}

export async function sendPetFriendRequest(params: {
  fromUid: string;
  fromName: string;
  fromPetName: string;
  fromSpecies: VirtualPetSpecies;
  toUid: string;
  toName: string;
  toPetName?: string;
  toSpecies?: VirtualPetSpecies;
}): Promise<void> {
  if (!params.fromUid || !params.toUid || params.fromUid === params.toUid) {
    throw new Error('Choose another friend to connect pets.');
  }
  const [uidA, uidB] = [params.fromUid, params.toUid].sort();
  const aIsSender = uidA === params.fromUid;
  const id = `${uidA}__${uidB}`;
  const ref = doc(db, 'pet_friendships', id);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    const cur = existing.data() as PetFriendshipRecord;
    if (cur.status === 'accepted') throw new Error('Your pets are already friends!');
    if (cur.status === 'pending') throw new Error('Pet friendship request already pending.');
  }
  const rec: PetFriendshipRecord = {
    id,
    uidA,
    uidB,
    nameA: (aIsSender ? params.fromName : params.toName).slice(0, 40),
    nameB: (aIsSender ? params.toName : params.fromName).slice(0, 40),
    petNameA: (aIsSender ? params.fromPetName : params.toPetName || 'Companion').slice(0, 32),
    petNameB: (aIsSender ? params.toPetName || 'Companion' : params.fromPetName).slice(0, 32),
    speciesA: aIsSender ? params.fromSpecies : params.toSpecies || 'cat',
    speciesB: aIsSender ? params.toSpecies || 'cat' : params.fromSpecies,
    status: 'pending',
    requestedBy: params.fromUid,
    friendshipXp: 10,
    friendshipLevel: 1,
    lastInteractionAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
  await setDoc(ref, rec);
}

export async function respondPetFriendRequest(
  friendshipId: string,
  uid: string,
  accept: boolean
): Promise<void> {
  const ref = doc(db, 'pet_friendships', friendshipId);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) return;
    const rec = snap.data() as PetFriendshipRecord;
    if (rec.uidA !== uid && rec.uidB !== uid) return;
    trx.set(ref, {
      ...rec,
      status: accept ? 'accepted' : 'declined',
      friendshipXp: accept ? Math.max(25, rec.friendshipXp) : rec.friendshipXp,
      updatedAtMs: Date.now(),
    });
  });
}

export function subscribeMyPetFriendships(
  uid: string,
  onChange: (list: PetFriendshipRecord[]) => void
): () => void {
  if (!uid) return () => {};
  let listA: PetFriendshipRecord[] = [];
  let listB: PetFriendshipRecord[] = [];
  const emit = () => {
    const map = new Map<string, PetFriendshipRecord>();
    for (const item of [...listA, ...listB]) map.set(item.id, item);
    onChange(Array.from(map.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs));
  };
  const uA = onSnapshot(
    query(collection(db, 'pet_friendships'), where('uidA', '==', uid), limit(40)),
    (snap) => {
      listA = snap.docs.map((d) => d.data() as PetFriendshipRecord);
      emit();
    },
    () => {}
  );
  const uB = onSnapshot(
    query(collection(db, 'pet_friendships'), where('uidB', '==', uid), limit(40)),
    (snap) => {
      listB = snap.docs.map((d) => d.data() as PetFriendshipRecord);
      emit();
    },
    () => {}
  );
  return () => {
    uA();
    uB();
  };
}

export async function sendPetFriendInteraction(friendshipId: string, uid: string): Promise<number> {
  const ref = doc(db, 'pet_friendships', friendshipId);
  return runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) throw new Error('Friendship not found.');
    const rec = snap.data() as PetFriendshipRecord;
    if (rec.status !== 'accepted') throw new Error('Accept friendship first.');
    if (Date.now() - rec.lastInteractionAtMs < 10_000) {
      throw new Error('Wait a few seconds before sending another friendly pet high-five!');
    }
    const nextXp = rec.friendshipXp + 15;
    const nextLevel = Math.min(20, 1 + Math.floor(nextXp / 50));
    trx.set(ref, {
      ...rec,
      friendshipXp: nextXp,
      friendshipLevel: nextLevel,
      lastInteractionAtMs: Date.now(),
      updatedAtMs: Date.now(),
    });
    return nextLevel;
  });
}

// ============================================================
// 4. PET HOUSE VISITS & GIFTS
// ============================================================

export async function logPetHouseVisit(params: {
  hostUid: string;
  visitorUid: string;
  visitorName: string;
  visitorPetName: string;
  reactionEmoji?: string;
}): Promise<void> {
  const id = makeId('visit');
  const entry: PetVisitLogEntry = {
    id,
    hostUid: params.hostUid,
    visitorUid: params.visitorUid,
    visitorName: params.visitorName.slice(0, 40),
    visitorPetName: params.visitorPetName.slice(0, 32),
    reactionEmoji: params.reactionEmoji || '👋',
    visitedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'pet_visit_logs', id), entry);
}

export async function fetchHostVisitLogs(hostUid: string): Promise<PetVisitLogEntry[]> {
  if (!hostUid) return [];
  try {
    const q = query(
      collection(db, 'pet_visit_logs'),
      where('hostUid', '==', hostUid),
      orderBy('visitedAtMs', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PetVisitLogEntry);
  } catch {
    return [];
  }
}

export async function sendPetGift(params: {
  fromUid: string;
  fromName: string;
  toUid: string;
  toName: string;
  category: PetGiftCategory;
  itemName: string;
  itemEmoji: string;
  coinsValue: number;
  message?: string;
}): Promise<void> {
  if (!params.fromUid || !params.toUid || params.fromUid === params.toUid) {
    throw new Error('Select a friend to send a gift to.');
  }
  const cost = Math.max(10, Math.min(300, Math.round(params.coinsValue)));
  const id = makeId('gift');
  await adjustPetCoinsAtomic({
    uid: params.fromUid,
    delta: -cost,
    source: 'gift_send',
    reason: `Sent ${params.itemName} to ${params.toName}`,
    refId: id,
  });
  const gift: PetGiftRecord = {
    id,
    fromUid: params.fromUid,
    fromName: params.fromName.slice(0, 40),
    toUid: params.toUid,
    toName: params.toName.slice(0, 40),
    category: params.category,
    itemName: params.itemName.slice(0, 48),
    itemEmoji: params.itemEmoji.slice(0, 8),
    coinsValue: cost,
    message: (params.message || '').slice(0, 120),
    opened: false,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'pet_gifts', id), gift);
}

export function subscribeMyPetGifts(uid: string, onChange: (gifts: PetGiftRecord[]) => void): () => void {
  if (!uid) return () => {};
  const q = query(
    collection(db, 'pet_gifts'),
    where('toUid', '==', uid),
    orderBy('createdAtMs', 'desc'),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => onChange(snap.docs.map((d) => d.data() as PetGiftRecord)),
    () => onChange([])
  );
}

export async function openReceivedPetGift(giftId: string, uid: string): Promise<number> {
  const ref = doc(db, 'pet_gifts', giftId);
  const gift = await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) throw new Error('Gift not found.');
    const g = snap.data() as PetGiftRecord;
    if (g.toUid !== uid) throw new Error('Not your gift.');
    if (g.opened) throw new Error('Gift already opened.');
    trx.set(ref, { ...g, opened: true });
    return g;
  });
  const bonusCoins = Math.max(10, Math.round(gift.coinsValue * 0.8));
  await adjustPetCoinsAtomic({
    uid,
    delta: bonusCoins,
    source: 'mission_reward',
    reason: `Opened gift ${gift.itemName} from ${gift.fromName}`,
    refId: giftId,
  });
  return bonusCoins;
}

// ============================================================
// 5. DAILY/WEEKLY MISSIONS & 5 LEADERBOARDS
// ============================================================

export interface PetUniverseMissionItem {
  id: string;
  claimKey: string;
  scope: 'daily' | 'weekly';
  title: string;
  emoji: string;
  description: string;
  rewardCoins: number;
  rewardXp: number;
  progress: number;
  target: number;
  completed: boolean;
  claimed: boolean;
}

export function buildPetUniverseMissions(params: {
  universeProfile: PetUniverseUserProfile;
  petXpProfile: PetXpProfile;
  config?: PetSystemConfig;
}): PetUniverseMissionItem[] {
  const today = getPetDateKey();
  const week = getWeeklyKey();
  const claimed = new Set(params.universeProfile.claimedMissions || []);
  const counters = params.universeProfile.missionCounters || {};
  const adminDefs = getMergedMissionsCatalog(params.config?.universeConfig);

  const gamesToday =
    params.universeProfile.miniGameDateKey === today
      ? params.universeProfile.miniGamesPlayedToday || 0
      : counters[`daily_${today}_minigame`] || 0;
  const boxesToday =
    params.universeProfile.mysteryBoxDateKey === today
      ? params.universeProfile.mysteryBoxesOpenedToday || 0
      : 0;
  const careTodayFromLogs = (params.universeProfile.careLogs || []).filter(
    (l) => getPetDateKey(l.atMs) === today
  ).length;

  return adminDefs.map((def) => {
    const periodPrefix = def.frequency === 'weekly' ? `weekly_${week}` : `daily_${today}`;
    const claimKey = `${periodPrefix}_${def.id}`;
    const counterVal = counters[`${periodPrefix}_${def.metric}`] || 0;

    let progress = counterVal;
    if (def.metric === 'minigame') progress = Math.max(counterVal, def.frequency === 'daily' ? gamesToday : counterVal);
    if (def.metric === 'care_any') progress = Math.max(counterVal, def.frequency === 'daily' ? careTodayFromLogs : counterVal);
    if (def.metric === 'race') progress = Math.max(counterVal, def.frequency === 'daily' ? (params.universeProfile.raceDateKey === today ? params.universeProfile.racesPlayedToday || 0 : 0) : counterVal);
    if (def.metric === 'feed' || def.metric === 'play' || def.metric === 'hug') {
      const logCount = (params.universeProfile.careLogs || []).filter(
        (l) => l.action === def.metric && (def.frequency === 'weekly' || getPetDateKey(l.atMs) === today)
      ).length;
      progress = Math.max(counterVal, logCount);
    }
    if (def.id.includes('mystery')) progress = Math.max(counterVal, boxesToday);

    const completed = progress >= def.target;
    return {
      id: def.id,
      claimKey,
      scope: def.frequency,
      title: def.title,
      emoji: def.emoji || '🎯',
      description: def.description,
      rewardCoins: 0,
      rewardXp: def.rewardXp,
      progress: Math.min(def.target, progress),
      target: def.target,
      completed,
      claimed: claimed.has(claimKey),
    };
  });
}

export async function claimPetUniverseMission(
  uid: string,
  mission: PetUniverseMissionItem
): Promise<{ profile?: PetUniverseUserProfile; petXpAwarded?: number }> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) throw new Error('Sign in required.');
  if (!mission.completed) throw new Error('Complete the mission goal first!');

  const token = await user.getIdToken();
  const res = await fetch(resolveApiUrl('/api/pet-universe/missions/claim'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ missionId: mission.id }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    profile?: PetUniverseUserProfile;
    petXpAwarded?: number;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not claim mission reward.');
  }
  return { profile: data.profile, petXpAwarded: data.petXpAwarded };
}

export interface PetLeaderboardRow {
  uid: string;
  label: string;
  value: number;
  subLabel: string;
  badge?: string;
}

export async function fetchPetUniverseLeaderboards(): Promise<{
  xpLevel: PetLeaderboardRow[];
  coins: PetLeaderboardRow[];
  collectionValue: PetLeaderboardRow[];
  miniGames: PetLeaderboardRow[];
  fashionVotes: PetLeaderboardRow[];
}> {
  const [xpSnap, coinSnap, profSnap, mgSnap, fashSnap] = await Promise.all([
    getDocs(query(collection(db, 'pet_xp_profiles'), orderBy('totalXp', 'desc'), limit(15))).catch(() => null),
    getDocs(query(collection(db, 'pet_coin_wallets'), orderBy('totalEarned', 'desc'), limit(15))).catch(() => null),
    getDocs(query(collection(db, 'pet_universe_profiles'), orderBy('updatedAtMs', 'desc'), limit(25))).catch(() => null),
    getDocs(query(collection(db, 'pet_minigame_scores'), orderBy('score', 'desc'), limit(15))).catch(() => null),
    getDocs(query(collection(db, 'pet_fashion_entries'), orderBy('votesCount', 'desc'), limit(15))).catch(() => null),
  ]);

  const nameByUid = new Map<string, string>();
  const profDocs = (profSnap?.docs || []).map((d) => d.data() as PetUniverseUserProfile);
  for (const p of profDocs) {
    if (p.displayName) nameByUid.set(p.uid, p.displayName);
  }

  const xpLevel: PetLeaderboardRow[] = (xpSnap?.docs || []).map((d) => {
    const x = d.data() as PetXpProfile;
    return {
      uid: x.uid || d.id,
      label: nameByUid.get(x.uid || d.id) || `Trainer ${(x.uid || d.id).slice(0, 6)}`,
      value: Number(x.totalXp || 0),
      subLabel: `Lv.${x.level || 1} • ${x.evolutionStage || 'baby'}`,
      badge: `Lv.${x.level || 1}`,
    };
  });

  const coins: PetLeaderboardRow[] = (coinSnap?.docs || []).map((d) => {
    const c = d.data() as PetCoinWalletRecord;
    return {
      uid: c.uid || d.id,
      label: nameByUid.get(c.uid || d.id) || `Trainer ${(c.uid || d.id).slice(0, 6)}`,
      value: Number(c.balance || 0),
      subLabel: `Total earned: ${c.totalEarned || 0} Coins`,
      badge: '🪙',
    };
  });

  const valueByRarity = new Map<string, number>();
  for (const cat of getMergedPetCatalog(undefined, true)) {
    valueByRarity.set(cat.id, cat.collectionValue);
  }

  const collectionValue: PetLeaderboardRow[] = profDocs
    .map((p) => {
      const totalVal = (p.ownedPets || []).reduce((sum, pet) => {
        const base = valueByRarity.get(pet.catalogId) || Math.round(100 * PET_RARITY_META[pet.rarity].valueMultiplier);
        return sum + base;
      }, 0);
      return {
        uid: p.uid,
        label: p.displayName || `Trainer ${p.uid.slice(0, 6)}`,
        value: totalVal,
        subLabel: `${(p.ownedPets || []).length} Pets • ${(p.ownedAccessoryIds || []).length} Accessories`,
        badge: `${(p.ownedPets || []).length}🐾`,
      };
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 15);

  const miniGames: PetLeaderboardRow[] = (mgSnap?.docs || []).map((d) => {
    const m = d.data() as PetMiniGameScoreRecord;
    return {
      uid: m.uid,
      label: m.displayName || nameByUid.get(m.uid) || `Player ${m.uid.slice(0, 6)}`,
      value: m.score,
      subLabel: `${m.gameId.replace('_', ' ')} • +${m.coinsAwarded} Coins`,
      badge: '🎮',
    };
  });

  const fashionVotes: PetLeaderboardRow[] = (fashSnap?.docs || [])
    .map((d) => d.data() as PetFashionEntry)
    .filter((e) => !e.moderatedHidden)
    .map((e) => ({
      uid: e.uid,
      label: `${e.petName} (${e.ownerName})`,
      value: e.votesCount,
      subLabel: `"${e.outfitTitle}" • ${e.likesCount} Likes`,
      badge: '👑',
    }));

  return { xpLevel, coins, collectionValue, miniGames, fashionVotes };
}

// ============================================================
// 6. GAMEPLAY-ONLY MYSTERY REWARD BOX (Free Daily Limit, Transparent Odds)
// ============================================================

export async function openMysteryRewardBox(params: {
  uid: string;
  config?: PetSystemConfig;
  boxId?: string;
}): Promise<
  PetMysteryBoxHistoryEntry & {
    profile?: PetUniverseUserProfile;
    xpRemaining?: number;
    luckBonusPct?: number;
  }
> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) throw new Error('Sign in required.');
  const uCfg = params.config?.universeConfig || DEFAULT_PET_UNIVERSE_CONFIG;
  if (!uCfg.mysteryBoxEnabled) throw new Error('Mystery Reward Box is paused by Admin.');

  const token = await user.getIdToken();
  const tiers = getMergedMysteryTiers(uCfg);
  const res = await fetch(resolveApiUrl('/api/pet-universe/mystery-box/roll'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      boxId: params.boxId,
      tiers,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    tier?: PetMysteryRewardTier;
    coinsWon?: number;
    xpWon?: number;
    luckBonusPct?: number;
    unlockedItemName?: string;
    profile?: PetUniverseUserProfile;
    xpRemaining?: number;
    historyEntry?: PetMysteryBoxHistoryEntry;
  };
  if (!res.ok || !data.ok || !data.tier) {
    throw new Error(data.error || 'Could not open Mystery Box.');
  }

  const entry: PetMysteryBoxHistoryEntry = data.historyEntry || {
    id: makeId('mbox'),
    uid: params.uid,
    tierId: data.tier.id,
    rewardLabel: data.tier.label,
    emoji: data.tier.emoji,
    rarity: data.tier.rarity,
    coinsWon: Number(data.coinsWon || 0),
    xpWon: Number(data.xpWon || 0),
    unlockedItemName: data.unlockedItemName,
    openedAtMs: Date.now(),
  };

  if (entry.coinsWon > 0) {
    await adjustPetCoinsAtomic({
      uid: params.uid,
      delta: entry.coinsWon,
      source: 'mystery_box',
      reason: `Mystery Box: ${entry.rewardLabel}`,
      refId: entry.id,
    }).catch(() => {});
  }

  await setDoc(doc(db, 'pet_mystery_history', entry.id), entry).catch(() => {});
  return {
    ...entry,
    profile: data.profile,
    xpRemaining: data.xpRemaining,
    luckBonusPct: data.luckBonusPct,
  };
}

export async function fetchMysteryBoxHistory(uid: string): Promise<PetMysteryBoxHistoryEntry[]> {
  if (!uid) return [];
  try {
    const q = query(
      collection(db, 'pet_mystery_history'),
      where('uid', '==', uid),
      orderBy('openedAtMs', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PetMysteryBoxHistoryEntry);
  } catch {
    return [];
  }
}

// ============================================================
// 7. PET FASHION SHOW (Fair 1-Vote-Per-Entry + Likes + Report Moderation)
// ============================================================

export async function submitFashionShowEntry(params: {
  uid: string;
  ownerName: string;
  petName: string;
  species: VirtualPetSpecies;
  rarity: PetRarity;
  personality: PetPersonalityId;
  outfitTitle: string;
  equippedAccessoryIds: string[];
}): Promise<PetFashionEntry> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) throw new Error('Sign in required.');
  const week = getWeeklyKey();
  const id = `fashion_${week}_${params.uid}`;
  const entry: PetFashionEntry = {
    id,
    uid: params.uid,
    ownerName: params.ownerName.slice(0, 40),
    petName: params.petName.slice(0, 32),
    species: params.species,
    rarity: params.rarity,
    personality: params.personality,
    outfitTitle: (params.outfitTitle || 'Emerald Runway Look').slice(0, 48),
    equippedAccessoryIds: params.equippedAccessoryIds.slice(0, 9),
    themeWeekKey: week,
    votesCount: 0,
    likesCount: 0,
    voterUids: [],
    reportedByUids: [],
    moderatedHidden: false,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'pet_fashion_entries', id), entry);
  return entry;
}

export function subscribeFashionShowEntries(onChange: (entries: PetFashionEntry[]) => void): () => void {
  const q = query(
    collection(db, 'pet_fashion_entries'),
    orderBy('votesCount', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) =>
      onChange(
        snap.docs
          .map((d) => d.data() as PetFashionEntry)
          .filter((e) => !e.moderatedHidden)
      ),
    () => onChange([])
  );
}

export async function voteFashionEntryOnce(entryId: string, voterUid: string): Promise<void> {
  const ref = doc(db, 'pet_fashion_entries', entryId);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) throw new Error('Entry not found.');
    const entry = snap.data() as PetFashionEntry;
    if (entry.uid === voterUid) throw new Error('You cannot vote for your own pet entry.');
    if ((entry.voterUids || []).includes(voterUid)) {
      throw new Error('You have already voted for this runway entry.');
    }
    trx.set(ref, {
      ...entry,
      votesCount: entry.votesCount + 1,
      voterUids: [...(entry.voterUids || []), voterUid],
    });
  });
}

export async function likeFashionEntry(entryId: string): Promise<void> {
  const ref = doc(db, 'pet_fashion_entries', entryId);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) return;
    const entry = snap.data() as PetFashionEntry;
    trx.set(ref, { ...entry, likesCount: (entry.likesCount || 0) + 1 });
  });
}

export async function reportFashionEntry(entryId: string, reporterUid: string): Promise<void> {
  const ref = doc(db, 'pet_fashion_entries', entryId);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) return;
    const entry = snap.data() as PetFashionEntry;
    const reports = new Set(entry.reportedByUids || []);
    reports.add(reporterUid);
    const list = Array.from(reports);
    trx.set(ref, {
      ...entry,
      reportedByUids: list,
      moderatedHidden: list.length >= 3,
    });
  });
}

// ============================================================
// 8. PET HOUSE & ROOM DECORATION (6 Rooms, Drag/Rotate/Scale, Clamped Bounds)
// ============================================================

export function createDefaultPetHouseLayout(uid: string): PetHouseLayoutRecord {
  const defaultRoom = PET_HOUSE_ROOMS[0];
  return {
    uid,
    activeRoom: defaultRoom.id,
    roomThemes: {
      living_room: {
        wallpaperColor: defaultRoom.defaultWallpaper,
        floorColor: defaultRoom.defaultFloor,
      },
    },
    placedItems: [
      { placementId: 'init_sofa', itemId: 'furn_sofa', roomCategory: 'living_room', xPct: 28, yPct: 68, rotationDeg: 0, scale: 1 },
      { placementId: 'init_plant', itemId: 'plant_monstera', roomCategory: 'living_room', xPct: 76, yPct: 66, rotationDeg: 0, scale: 1 },
      { placementId: 'init_ball', itemId: 'toy_ball', roomCategory: 'playground', xPct: 48, yPct: 72, rotationDeg: 0, scale: 1 },
    ],
    updatedAtMs: Date.now(),
  };
}

export function subscribePetHouseLayout(
  uid: string,
  onChange: (layout: PetHouseLayoutRecord) => void
): () => void {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'pet_house_layouts', uid),
    (snap) => onChange(snap.exists() ? (snap.data() as PetHouseLayoutRecord) : createDefaultPetHouseLayout(uid)),
    () => onChange(createDefaultPetHouseLayout(uid))
  );
}

export async function purchaseHouseItemWithCoins(uid: string, item: PetHouseCatalogItem): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) throw new Error('Sign in required.');
  const profRef = doc(db, 'pet_universe_profiles', uid);
  const profSnap = await getDoc(profRef);
  const prof: PetUniverseUserProfile = profSnap.exists()
    ? (profSnap.data() as PetUniverseUserProfile)
    : createDefaultUniverseProfile(uid);

  if ((prof.ownedHouseItemIds || []).includes(item.id)) return;

  await adjustPetCoinsAtomic({
    uid,
    delta: -item.priceCoins,
    source: 'shop_house_buy',
    reason: `Bought House Item: ${item.name}`,
    refId: item.id,
  });

  await setDoc(
    profRef,
    {
      ownedHouseItemIds: [...(prof.ownedHouseItemIds || []), item.id],
      updatedAtMs: Date.now(),
    },
    { merge: true }
  );
}

export function clampHouseItemPlacement(item: PetHousePlacedItem): PetHousePlacedItem {
  return {
    ...item,
    xPct: Math.max(8, Math.min(92, Math.round(item.xPct))),
    yPct: Math.max(12, Math.min(88, Math.round(item.yPct))),
    rotationDeg: ((Math.round(item.rotationDeg) % 360) + 360) % 360,
    scale: Math.max(0.7, Math.min(1.4, Number(item.scale.toFixed(2)))),
  };
}

export async function savePetHouseLayout(
  uid: string,
  layout: PetHouseLayoutRecord
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) return;
  const clamped: PetHouseLayoutRecord = {
    ...layout,
    uid,
    placedItems: (layout.placedItems || []).slice(0, 48).map(clampHouseItemPlacement),
    updatedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'pet_house_layouts', uid), clamped);
}

export async function restoreDefaultPetHouseLayout(uid: string): Promise<PetHouseLayoutRecord> {
  const fresh = createDefaultPetHouseLayout(uid);
  await setDoc(doc(db, 'pet_house_layouts', uid), fresh);
  return fresh;
}

export function resolveHouseRoomList() {
  return PET_HOUSE_ROOMS;
}

export function resolveHouseCatalog(config?: PetSystemConfig): PetHouseCatalogItem[] {
  return getMergedHouseCatalog(config?.universeConfig);
}
