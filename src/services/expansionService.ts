import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  Avatar3DProfile,
  CustomStickerItem,
  DEFAULT_EXPANSION_ACHIEVEMENTS,
  DEFAULT_EXPANSION_CHALLENGES,
  DEFAULT_EXPANSION_CONFIG,
  DEFAULT_EXPANSION_THEMES,
  ExpansionConfig,
  ExpansionFeatureKey,
  MemoryFrameItem,
  MemoryMapPin,
  MiniGameKind,
  MiniGameSession,
  PlaylistTrackItem,
  ProfileKudosRecord,
  SharedNoteRecord,
  TogetherCalendarEvent,
  UserAchievementProgress,
  UserPointsRecord,
} from '../types';

const HOLOGRAM_STORAGE_KEY = 'cwf_hologram_messages_enabled';

export function getLocalHologramEnabled(): boolean {
  try {
    return localStorage.getItem(HOLOGRAM_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setLocalHologramEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(HOLOGRAM_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent('cwf-hologram-change', { detail: { enabled } }));
  } catch {
    // Ignore storage errors
  }
}

export function playExpansionSfx(
  kind: 'celebration' | 'hologram' | 'win' | 'sticker' | 'level_up' | 'cheer'
): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notesByKind: Record<typeof kind, number[]> = {
      celebration: [523.25, 659.25, 783.99, 1046.5],
      hologram: [440, 660, 880],
      win: [587.33, 783.99, 987.77, 1174.66],
      sticker: [740, 987.77],
      level_up: [493.88, 659.25, 830.61, 1108.73],
      cheer: [523.25, 659.25, 1046.5],
    };

    const notes = notesByKind[kind];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'hologram' ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.001, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.07 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.24);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Non-blocking Web Audio SFX fallback
  }
}

export function normalizeExpansionConfig(raw?: Partial<ExpansionConfig> | null): ExpansionConfig {
  if (!raw) return DEFAULT_EXPANSION_CONFIG;
  return {
    masterEnabled: raw.masterEnabled ?? true,
    enabledFeatures: {
      ...DEFAULT_EXPANSION_CONFIG.enabledFeatures,
      ...(raw.enabledFeatures || {}),
    },
    enabledMiniGames: {
      ...DEFAULT_EXPANSION_CONFIG.enabledMiniGames,
      ...(raw.enabledMiniGames || {}),
    },
    supportedTranslatorLangs:
      Array.isArray(raw.supportedTranslatorLangs) && raw.supportedTranslatorLangs.length > 0
        ? raw.supportedTranslatorLangs
        : DEFAULT_EXPANSION_CONFIG.supportedTranslatorLangs,
    themeStoreItems:
      Array.isArray(raw.themeStoreItems) && raw.themeStoreItems.length > 0
        ? raw.themeStoreItems
        : DEFAULT_EXPANSION_THEMES,
    achievementRules:
      Array.isArray(raw.achievementRules) && raw.achievementRules.length > 0
        ? raw.achievementRules
        : DEFAULT_EXPANSION_ACHIEVEMENTS,
    challengeRules:
      Array.isArray(raw.challengeRules) && raw.challengeRules.length > 0
        ? raw.challengeRules
        : DEFAULT_EXPANSION_CHALLENGES,
    updatedAtMs: Number(raw.updatedAtMs || 0),
    updatedByUid: raw.updatedByUid,
  };
}

export function isExpansionFeatureActive(
  cfg: ExpansionConfig | null | undefined,
  key: ExpansionFeatureKey
): boolean {
  const effective = cfg || DEFAULT_EXPANSION_CONFIG;
  if (!effective.masterEnabled) return false;
  return effective.enabledFeatures?.[key] !== false;
}

export function subscribeExpansionConfig(
  onData: (cfg: ExpansionConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'expansion_config'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_EXPANSION_CONFIG);
        return;
      }
      onData(normalizeExpansionConfig(snap.data() as Partial<ExpansionConfig>));
    },
    () => {
      onData(DEFAULT_EXPANSION_CONFIG);
    }
  );
}

export async function saveExpansionConfig(cfg: ExpansionConfig, adminUid: string): Promise<void> {
  await setDoc(
    doc(db, 'app_config', 'expansion_config'),
    {
      masterEnabled: Boolean(cfg.masterEnabled),
      enabledFeatures: cfg.enabledFeatures,
      enabledMiniGames: cfg.enabledMiniGames,
      supportedTranslatorLangs: cfg.supportedTranslatorLangs.slice(0, 20),
      themeStoreItems: cfg.themeStoreItems.slice(0, 25),
      achievementRules: cfg.achievementRules.slice(0, 30),
      challengeRules: cfg.challengeRules.slice(0, 20),
      updatedAtMs: Date.now(),
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

// ===== 1. 3D AVATAR STUDIO =====
export const DEFAULT_AVATAR_3D: Omit<Avatar3DProfile, 'uid' | 'updatedAtMs'> = {
  skinTone: '#F1C27D',
  hairStyle: 'wavy',
  hairColor: '#1E293B',
  outfitStyle: 'hoodie',
  outfitColor: '#25D366',
  accessory: 'none',
  auraColor: '#38BDF8',
  expression: 'smile',
  animationStyle: 'float',
};

export function subscribeUserAvatar3D(
  uid: string,
  onData: (avatar: Avatar3DProfile | null) => void
): () => void {
  if (!uid) {
    onData(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'expansion_avatars', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as Avatar3DProfile);
    },
    () => onData(null)
  );
}

export async function saveMyAvatar3D(
  uid: string,
  avatar: Omit<Avatar3DProfile, 'uid' | 'updatedAtMs'>
): Promise<void> {
  await setDoc(doc(db, 'expansion_avatars', uid), {
    uid,
    skinTone: avatar.skinTone,
    hairStyle: avatar.hairStyle,
    hairColor: avatar.hairColor,
    outfitStyle: avatar.outfitStyle,
    outfitColor: avatar.outfitColor,
    accessory: avatar.accessory,
    auraColor: avatar.auraColor,
    expression: avatar.expression,
    animationStyle: avatar.animationStyle,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

// ===== 2. MEMORY MAP =====
export function subscribeMyMemoryPins(
  uid: string,
  onData: (pins: MemoryMapPin[]) => void
): () => void {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'memory_map_pins'), where('uid', '==', uid), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as MemoryMapPin)
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(list);
    },
    () => onData([])
  );
}

export function subscribePublicMemoryPinsForAdmin(
  onData: (pins: MemoryMapPin[]) => void
): () => void {
  const q = query(collection(db, 'memory_map_pins'), orderBy('createdAtMs', 'desc'), limit(40));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as MemoryMapPin)),
    () => onData([])
  );
}

export async function saveMemoryMapPin(
  pin: Omit<MemoryMapPin, 'id' | 'createdAtMs' | 'updatedAtMs'> & { id?: string }
): Promise<string> {
  const id = pin.id || `mmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  await setDoc(doc(db, 'memory_map_pins', id), {
    id,
    uid: pin.uid,
    authorName: pin.authorName.slice(0, 60),
    title: pin.title.trim().slice(0, 90),
    description: pin.description.trim().slice(0, 500),
    placeLabel: pin.placeLabel.trim().slice(0, 80) || 'Saved Memory',
    latitude: pin.locationConsentGranted && typeof pin.latitude === 'number' ? pin.latitude : null,
    longitude: pin.locationConsentGranted && typeof pin.longitude === 'number' ? pin.longitude : null,
    locationConsentGranted: Boolean(pin.locationConsentGranted),
    dateLabel: pin.dateLabel.slice(0, 32) || new Date().toISOString().slice(0, 10),
    photoUrl: (pin.photoUrl || '').slice(0, 320000),
    visibility: pin.visibility,
    sharedWithUids: (pin.sharedWithUids || []).slice(0, 50),
    flagged: Boolean(pin.flagged),
    createdAtMs: now,
    updatedAtMs: now,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export async function deleteMemoryMapPin(id: string): Promise<void> {
  await deleteDoc(doc(db, 'memory_map_pins', id));
}

// ===== 4. TOGETHER CALENDAR =====
export function subscribeTogetherCalendar(
  pairId: string,
  onData: (events: TogetherCalendarEvent[]) => void
): () => void {
  if (!pairId) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'friendships', pairId, 'calendar_events'), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TogetherCalendarEvent)
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr));
      onData(list);
    },
    () => onData([])
  );
}

export async function saveTogetherCalendarEvent(
  pairId: string,
  event: Omit<TogetherCalendarEvent, 'id' | 'pairId' | 'createdAtMs'>
): Promise<string> {
  const id = `cal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'friendships', pairId, 'calendar_events', id), {
    id,
    pairId,
    creatorUid: event.creatorUid,
    creatorName: event.creatorName.slice(0, 60),
    title: event.title.trim().slice(0, 80),
    dateStr: event.dateStr.slice(0, 16),
    category: event.category,
    notes: event.notes.trim().slice(0, 300),
    emoji: event.emoji.slice(0, 8) || '📅',
    reminderEnabled: Boolean(event.reminderEnabled),
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export async function deleteTogetherCalendarEvent(pairId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', pairId, 'calendar_events', id));
}

// ===== 5. LIVE MEMORY FRAME =====
export function subscribeMyMemoryFrames(
  uid: string,
  onData: (frames: MemoryFrameItem[]) => void
): () => void {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'memory_frames'), where('uid', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as MemoryFrameItem)
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(list);
    },
    () => onData([])
  );
}

export async function saveMemoryFrame(
  frame: Omit<MemoryFrameItem, 'id' | 'createdAtMs' | 'updatedAtMs'>
): Promise<string> {
  const id = `frm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  await setDoc(doc(db, 'memory_frames', id), {
    id,
    uid: frame.uid,
    title: frame.title.trim().slice(0, 80),
    caption: frame.caption.trim().slice(0, 300),
    photoUrl: frame.photoUrl.slice(0, 320000),
    frameStyle: frame.frameStyle,
    sharedWithUids: (frame.sharedWithUids || []).slice(0, 50),
    isPublic: Boolean(frame.isPublic),
    createdAtMs: now,
    updatedAtMs: now,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export async function deleteMemoryFrame(id: string): Promise<void> {
  await deleteDoc(doc(db, 'memory_frames', id));
}

// ===== 8. REAL-TIME FRIENDSHIP MINI GAMES =====
export function subscribeMiniGameSessions(
  uid: string,
  onData: (sessions: MiniGameSession[]) => void
): () => void {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'mini_game_sessions'),
    where('playerIds', 'array-contains', uid),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as MiniGameSession)
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
      onData(list);
    },
    () => onData([])
  );
}

export async function createMiniGameSession(params: {
  gameKind: MiniGameKind;
  creatorUid: string;
  creatorName: string;
  peerUid?: string;
}): Promise<string> {
  const id = `mg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  const playerIds = params.peerUid && params.peerUid !== params.creatorUid
    ? [params.creatorUid, params.peerUid]
    : [params.creatorUid];
  const titles: Record<MiniGameKind, string> = {
    tic_tac_toe: 'Tic-Tac-Toe Arena',
    quiz_battle: 'Friendship Quiz Battle',
    word_chain: 'Word Chain Challenge',
    memory_match: 'Memory Match Rush',
  };
  await setDoc(doc(db, 'mini_game_sessions', id), {
    id,
    gameKind: params.gameKind,
    title: titles[params.gameKind],
    creatorUid: params.creatorUid,
    creatorName: params.creatorName.slice(0, 60),
    playerIds,
    visibility: 'friends',
    status: 'active',
    turnUid: params.creatorUid,
    board: params.gameKind === 'tic_tac_toe' ? Array(9).fill('') : [],
    words: [],
    scores: { [params.creatorUid]: 0 },
    createdAtMs: now,
    updatedAtMs: now,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export async function updateMiniGameSession(
  id: string,
  patch: Partial<MiniGameSession>
): Promise<void> {
  await setDoc(
    doc(db, 'mini_game_sessions', id),
    {
      ...patch,
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

// ===== 9 & 25. ACHIEVEMENTS, POINTS & LEADERBOARD =====
export function subscribeUserAchievements(
  uid: string,
  onData: (progress: UserAchievementProgress) => void
): () => void {
  if (!uid) {
    onData({ uid: '', unlockedIds: [], updatedAtMs: 0 });
    return () => {};
  }
  return onSnapshot(
    doc(db, 'user_achievements', uid),
    (snap) => {
      if (!snap.exists()) {
        onData({ uid, unlockedIds: [], updatedAtMs: 0 });
        return;
      }
      onData(snap.data() as UserAchievementProgress);
    },
    () => onData({ uid, unlockedIds: [], updatedAtMs: 0 })
  );
}

export function subscribeUserPoints(
  uid: string,
  onData: (record: UserPointsRecord) => void
): () => void {
  if (!uid) {
    onData({
      uid: '',
      displayName: 'Friend',
      points: 0,
      challengeProgress: {},
      completedChallengeIds: [],
      updatedAtMs: 0,
    });
    return () => {};
  }
  return onSnapshot(
    doc(db, 'user_points', uid),
    (snap) => {
      if (!snap.exists()) {
        onData({
          uid,
          displayName: 'Friend',
          points: 0,
          challengeProgress: {},
          completedChallengeIds: [],
          updatedAtMs: 0,
        });
        return;
      }
      onData(snap.data() as UserPointsRecord);
    },
    () =>
      onData({
        uid,
        displayName: 'Friend',
        points: 0,
        challengeProgress: {},
        completedChallengeIds: [],
        updatedAtMs: 0,
      })
  );
}

export function subscribePointsLeaderboard(
  onData: (rows: UserPointsRecord[]) => void
): () => void {
  const q = query(collection(db, 'user_points'), orderBy('points', 'desc'), limit(20));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as UserPointsRecord)),
    () => onData([])
  );
}

export async function awardAchievementAndPoints(params: {
  uid: string;
  displayName: string;
  achievementId?: string;
  pointsDelta: number;
  challengeId?: string;
}): Promise<void> {
  if (!params.uid) return;
  const achRef = doc(db, 'user_achievements', params.uid);
  const ptsRef = doc(db, 'user_points', params.uid);

  const [achSnap, ptsSnap] = await Promise.all([getDoc(achRef), getDoc(ptsRef)]);
  const currentAch = achSnap.exists()
    ? (achSnap.data() as UserAchievementProgress)
    : { uid: params.uid, unlockedIds: [], updatedAtMs: 0 };
  const currentPts = ptsSnap.exists()
    ? (ptsSnap.data() as UserPointsRecord)
    : {
        uid: params.uid,
        displayName: params.displayName,
        points: 0,
        challengeProgress: {},
        completedChallengeIds: [],
        updatedAtMs: 0,
      };

  const nextUnlocked = [...currentAch.unlockedIds];
  let gained = Math.max(0, Math.round(params.pointsDelta));
  if (params.achievementId) {
    if (!nextUnlocked.includes(params.achievementId)) {
      nextUnlocked.push(params.achievementId);
    } else if (gained > 0 && !params.challengeId) {
      // Already unlocked this milestone badge
      gained = 0;
    }
  }

  const nextChallengeProgress = { ...(currentPts.challengeProgress || {}) };
  const nextCompleted = [...(currentPts.completedChallengeIds || [])];
  if (params.challengeId) {
    nextChallengeProgress[params.challengeId] = (nextChallengeProgress[params.challengeId] || 0) + 1;
    if (!nextCompleted.includes(params.challengeId) && nextChallengeProgress[params.challengeId] >= 2) {
      nextCompleted.push(params.challengeId);
    }
  }

  const batch = writeBatch(db);
  batch.set(achRef, {
    uid: params.uid,
    unlockedIds: nextUnlocked.slice(0, 60),
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
  batch.set(ptsRef, {
    uid: params.uid,
    displayName: params.displayName.slice(0, 60),
    points: Math.min(1_000_000, Math.max(0, (currentPts.points || 0) + gained)),
    challengeProgress: nextChallengeProgress,
    completedChallengeIds: nextCompleted.slice(0, 30),
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

// ===== 11. SHARED NOTES =====
export function subscribeSharedNotes(
  pairId: string,
  onData: (notes: SharedNoteRecord[]) => void
): () => void {
  if (!pairId) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'friendships', pairId, 'shared_notes'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as SharedNoteRecord)
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    () => onData([])
  );
}

export async function saveSharedNote(
  pairId: string,
  note: Omit<SharedNoteRecord, 'id' | 'pairId' | 'createdAtMs' | 'updatedAtMs'> & { id?: string }
): Promise<string> {
  const id = note.id || `note_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  await setDoc(doc(db, 'friendships', pairId, 'shared_notes', id), {
    id,
    pairId,
    authorUid: note.authorUid,
    authorName: note.authorName.slice(0, 60),
    title: note.title.trim().slice(0, 80),
    content: note.content.trim().slice(0, 3000),
    colorTheme: note.colorTheme,
    pinned: Boolean(note.pinned),
    createdAtMs: now,
    updatedAtMs: now,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export async function deleteSharedNote(pairId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', pairId, 'shared_notes', id));
}

// ===== 14. SHARED PLAYLIST =====
export function subscribeSharedPlaylist(
  pairId: string,
  onData: (tracks: PlaylistTrackItem[]) => void
): () => void {
  if (!pairId) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'friendships', pairId, 'shared_playlist'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as PlaylistTrackItem)
        .sort((a, b) => (b.upvoterUids?.length || 0) - (a.upvoterUids?.length || 0));
      onData(list);
    },
    () => onData([])
  );
}

export async function addPlaylistTrack(
  pairId: string,
  track: Omit<PlaylistTrackItem, 'id' | 'pairId' | 'upvoterUids' | 'createdAtMs'>
): Promise<string> {
  const id = `trk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'friendships', pairId, 'shared_playlist', id), {
    id,
    pairId,
    addedByUid: track.addedByUid,
    addedByName: track.addedByName.slice(0, 60),
    title: track.title.trim().slice(0, 100),
    artist: track.artist.trim().slice(0, 80),
    trackUrl: track.trackUrl.trim().slice(0, 400),
    upvoterUids: [track.addedByUid],
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export async function toggleUpvotePlaylistTrack(
  pairId: string,
  track: PlaylistTrackItem,
  uid: string
): Promise<void> {
  const has = track.upvoterUids.includes(uid);
  const next = has ? track.upvoterUids.filter((u) => u !== uid) : [...track.upvoterUids, uid];
  await setDoc(
    doc(db, 'friendships', pairId, 'shared_playlist', track.id),
    { upvoterUids: next.slice(0, 10), updatedAtMs: Date.now(), updatedAt: serverTimestamp() },
    { merge: true }
  );
}

export async function deletePlaylistTrack(pairId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', pairId, 'shared_playlist', id));
}

// ===== 16. CUSTOM STICKER MAKER =====
export function subscribeMyStickers(
  uid: string,
  onData: (stickers: CustomStickerItem[]) => void
): () => void {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'user_stickers'), where('uid', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as CustomStickerItem)
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(list);
    },
    () => onData([])
  );
}

export function subscribePublicStickersForAdmin(
  onData: (stickers: CustomStickerItem[]) => void
): () => void {
  const q = query(collection(db, 'user_stickers'), orderBy('createdAtMs', 'desc'), limit(40));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as CustomStickerItem)),
    () => onData([])
  );
}

export async function saveCustomSticker(
  sticker: Omit<CustomStickerItem, 'id' | 'createdAtMs'>
): Promise<string> {
  const id = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'user_stickers', id), {
    id,
    uid: sticker.uid,
    authorName: sticker.authorName.slice(0, 60),
    label: sticker.label.trim().slice(0, 40) || 'My Sticker',
    dataUrl: sticker.dataUrl.slice(0, 240000),
    visibility: sticker.visibility || 'private',
    flagged: false,
    createdAtMs: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export async function deleteCustomSticker(id: string): Promise<void> {
  await deleteDoc(doc(db, 'user_stickers', id));
}

// ===== 23. INTERACTIVE PROFILE KUDOS =====
export function subscribeProfileKudos(
  uid: string,
  onData: (kudos: ProfileKudosRecord) => void
): () => void {
  if (!uid) {
    onData({ uid: '', cheersCount: 0, recentCheeredBy: [], updatedAtMs: 0 });
    return () => {};
  }
  return onSnapshot(
    doc(db, 'profile_kudos', uid),
    (snap) => {
      if (!snap.exists()) {
        onData({ uid, cheersCount: 0, recentCheeredBy: [], updatedAtMs: 0 });
        return;
      }
      onData(snap.data() as ProfileKudosRecord);
    },
    () => onData({ uid, cheersCount: 0, recentCheeredBy: [], updatedAtMs: 0 })
  );
}

export async function sendProfileCheer(targetUid: string, actorUid: string): Promise<void> {
  if (!targetUid || !actorUid) return;
  const ref = doc(db, 'profile_kudos', targetUid);
  const snap = await getDoc(ref);
  const existing = snap.exists()
    ? (snap.data() as ProfileKudosRecord)
    : { uid: targetUid, cheersCount: 0, recentCheeredBy: [], updatedAtMs: 0 };
  const recent = Array.from(new Set([actorUid, ...(existing.recentCheeredBy || [])])).slice(0, 25);
  await setDoc(ref, {
    uid: targetUid,
    cheersCount: (existing.cheersCount || 0) + 1,
    recentCheeredBy: recent,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}
