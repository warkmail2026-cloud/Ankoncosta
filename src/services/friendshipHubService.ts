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
  updateDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from '../firebase';
import { compressImageFile } from './chatMediaService';
import {
  DigitalGardenSlot,
  DigitalGardenState,
  DigitalGardenTheme,
  DigitalLetterRecord,
  FriendshipQuizItem,
  FriendshipRecord,
  ListenTogetherRoom,
  MessageBottleRecord,
  OnThisDayMemoryItem,
  OurJourneyEntry,
  SharedGoalRecord,
  SpecialCountdownRecord,
  SurpriseGiftRecord,
  TimeCapsuleRecord,
  VirtualPetSpecies,
  VirtualPetState,
} from '../types';
import {
  DEFAULT_PET_SYSTEM_CONFIG as _DEF_PET_CFG,
  type PetSystemConfig,
} from '../types';
import {
  computePetLevelState,
  getEvolutionStageForLevel,
  getPetDateKey,
} from './petProgressionService';

export function getPairId(uidA: string, uidB: string): string {
  const [first, second] = [uidA.trim(), uidB.trim()].sort();
  return `pair_${first}_${second}`;
}

export function formatDurationSince(startMs: number, nowMs = Date.now()): {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  label: string;
} {
  if (!startMs || startMs > nowMs) {
    return { years: 0, months: 0, days: 0, totalDays: 0, label: 'Just started today' };
  }
  const totalDays = Math.max(0, Math.floor((nowMs - startMs) / 86_400_000));
  const start = new Date(startMs);
  const now = new Date(nowMs);
  let years = now.getFullYear() - start.getFullYear();
  let months = now.getMonth() - start.getMonth();
  let days = now.getDate() - start.getDate();

  if (days < 0) {
    months -= 1;
    const prevMonthDays = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} yr${years > 1 ? 's' : ''}`);
  if (months > 0) parts.push(`${months} mo${months > 1 ? 's' : ''}`);
  parts.push(`${days} day${days !== 1 ? 's' : ''}`);
  return {
    years: Math.max(0, years),
    months: Math.max(0, months),
    days: Math.max(0, days),
    totalDays,
    label: parts.join(' · '),
  };
}

export async function ensureFriendshipDoc(params: {
  myUid: string;
  myName: string;
  peerUid: string;
  peerName: string;
}): Promise<FriendshipRecord> {
  const pairId = getPairId(params.myUid, params.peerUid);
  const pairRef = doc(db, 'friendships', pairId);
  const snap = await getDoc(pairRef);
  if (snap.exists()) {
    return snap.data() as FriendshipRecord;
  }
  const memberIds: [string, string] = [params.myUid, params.peerUid].sort() as [string, string];
  const record: FriendshipRecord = {
    pairId,
    memberIds,
    memberNames: {
      [params.myUid]: params.myName || 'Friend',
      [params.peerUid]: params.peerName || 'Friend',
    },
    friendshipStartMs: Date.now(),
    anniversaryTitle: 'Friends Forever',
    theme: 'emerald',
    updatedAtMs: Date.now(),
  };
  await setDoc(pairRef, { ...record, updatedAt: serverTimestamp() });
  return record;
}

export function subscribeFriendshipDoc(
  pairId: string,
  onUpdate: (docData: FriendshipRecord | null) => void
): () => void {
  if (!pairId) return () => {};
  return onSnapshot(doc(db, 'friendships', pairId), (snap) => {
    onUpdate(snap.exists() ? (snap.data() as FriendshipRecord) : null);
  });
}

export async function updateFriendshipMeta(
  pairId: string,
  patch: Partial<Pick<FriendshipRecord, 'friendshipStartMs' | 'anniversaryTitle' | 'theme'>>
): Promise<void> {
  await setDoc(
    doc(db, 'friendships', pairId),
    {
      pairId,
      ...patch,
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function uploadFriendshipPhoto(
  pairId: string,
  uid: string,
  file: File
): Promise<string> {
  const dataUrl = await compressImageFile(file, 960, 0.78);
  try {
    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    const path = `friendship_media/${pairId}/${uid}/${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 7)}.jpg`;
    const storageRef = ref(storage, path);
    await uploadBytes(storageRef, blob, { contentType: 'image/jpeg' });
    return await getDownloadURL(storageRef);
  } catch {
    // Fallback to compact compressed data URL within 340KB Firestore budget
    return dataUrl.slice(0, 340_000);
  }
}

function subscribeSpaceCollection<T>(
  pairId: string,
  spaceName: string,
  orderField: string,
  onUpdate: (items: T[]) => void
): () => void {
  if (!pairId) return () => {};
  const q = query(
    collection(db, 'friendships', pairId, spaceName),
    orderBy(orderField, 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as T));
    },
    () => {}
  );
}

// ===== 1. TIME CAPSULE =====
export function subscribeTimeCapsules(
  pairId: string,
  onUpdate: (items: TimeCapsuleRecord[]) => void
): () => void {
  return subscribeSpaceCollection<TimeCapsuleRecord>(pairId, 'capsules', 'createdAtMs', onUpdate);
}

export async function createTimeCapsule(params: {
  pairId: string;
  senderUid: string;
  senderName: string;
  recipientUid: string;
  title: string;
  message: string;
  photoUrl?: string;
  openAtMs: number;
}): Promise<TimeCapsuleRecord> {
  const id = `cap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: TimeCapsuleRecord = {
    id,
    pairId: params.pairId,
    senderUid: params.senderUid,
    senderName: params.senderName.slice(0, 60),
    recipientUid: params.recipientUid,
    title: params.title.trim().slice(0, 100),
    message: params.message.trim().slice(0, 10_000),
    photoUrl: params.photoUrl,
    openAtMs: params.openAtMs,
    openedAtMs: 0,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'friendships', params.pairId, 'capsules', id), {
    ...record,
    updatedAt: serverTimestamp(),
  });
  return record;
}

export async function openTimeCapsule(
  pairId: string,
  capsule: TimeCapsuleRecord
): Promise<void> {
  if (Date.now() < capsule.openAtMs) {
    throw new Error('This Time Capsule is still sealed until its scheduled date.');
  }
  await updateDoc(doc(db, 'friendships', pairId, 'capsules', capsule.id), {
    openedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteTimeCapsule(pairId: string, capsuleId: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', pairId, 'capsules', capsuleId));
}

// ===== 2. OUR JOURNEY =====
export function subscribeOurJourney(
  pairId: string,
  onUpdate: (items: OurJourneyEntry[]) => void
): () => void {
  return subscribeSpaceCollection<OurJourneyEntry>(pairId, 'journey', 'milestoneAtMs', onUpdate);
}

export async function addOurJourneyEntry(params: {
  pairId: string;
  authorUid: string;
  authorName: string;
  title: string;
  note: string;
  emoji?: string;
  photoUrl?: string;
  milestoneAtMs: number;
}): Promise<OurJourneyEntry> {
  const id = `jrn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const entry: OurJourneyEntry = {
    id,
    pairId: params.pairId,
    authorUid: params.authorUid,
    authorName: params.authorName.slice(0, 60),
    title: params.title.trim().slice(0, 100),
    note: params.note.trim().slice(0, 4000),
    emoji: params.emoji || '❤️',
    photoUrl: params.photoUrl,
    milestoneAtMs: params.milestoneAtMs,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'friendships', params.pairId, 'journey', id), entry);
  return entry;
}

export async function deleteOurJourneyEntry(pairId: string, entryId: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', pairId, 'journey', entryId));
}

export function extractOnThisDayFromJourney(
  entries: OurJourneyEntry[],
  peerName: string,
  chatId?: string
): OnThisDayMemoryItem[] {
  const now = new Date();
  const m = now.getMonth();
  const d = now.getDate();
  const y = now.getFullYear();

  return entries
    .filter((entry) => {
      const dt = new Date(entry.milestoneAtMs);
      return dt.getMonth() === m && dt.getDate() === d && dt.getFullYear() < y;
    })
    .map((entry) => {
      const dt = new Date(entry.milestoneAtMs);
      const yearsAgo = Math.max(1, y - dt.getFullYear());
      return {
        id: entry.id,
        source: 'journey' as const,
        title: entry.title,
        preview: entry.note || `A milestone with ${peerName}`,
        dateLabel: dt.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }),
        yearsAgo,
        photoUrl: entry.photoUrl,
        chatId,
      };
    });
}

// ===== 3. DIGITAL GARDEN + EXTENSIONS =====
export const GARDEN_SPECIES_CATALOG: Array<{
  id: string;
  name: string;
  emoji: string;
  stages: string[];
  unlockLevel: number;
}> = [
  { id: 'rose', name: 'Friendship Rose', emoji: '🌹', stages: ['🌱', '🌿', '🌷', '🌹'], unlockLevel: 1 },
  { id: 'sunflower', name: 'Sunbeam Bloom', emoji: '🌻', stages: ['🌱', '🪴', '🌼', '🌻'], unlockLevel: 1 },
  { id: 'tulip', name: 'Pastel Tulip', emoji: '🌷', stages: ['🌱', '🌿', '🪷', '🌷'], unlockLevel: 1 },
  { id: 'sakura', name: 'Sakura Blossom', emoji: '🌸', stages: ['🌱', '🎋', '🌺', '🌸'], unlockLevel: 2 },
  { id: 'lotus', name: 'Crystal Lotus', emoji: '🪷', stages: ['💧', '🌿', '🫧', '🪷'], unlockLevel: 3 },
  { id: 'bamboo', name: 'Lucky Bamboo', emoji: '🎍', stages: ['🌱', '🎍', '🎋', '🌳'], unlockLevel: 4 },
  { id: 'palm', name: 'Island Palm', emoji: '🌴', stages: ['🥥', '🌱', '🪴', '🌴'], unlockLevel: 5 },
];

export const DEFAULT_GARDEN_STATE = (pairId: string): DigitalGardenState => ({
  id: 'state',
  pairId,
  theme: 'meadow',
  xp: 0,
  level: 1,
  wateringsCount: 0,
  unlockedSpecies: ['rose', 'sunflower', 'tulip'],
  unlockedDecorations: ['lantern'],
  activeDecorations: ['lantern'],
  achievements: [],
  slots: [],
  updatedAtMs: Date.now(),
});

export function subscribeDigitalGarden(
  pairId: string,
  onUpdate: (state: DigitalGardenState) => void
): () => void {
  if (!pairId) return () => {};
  return onSnapshot(doc(db, 'friendships', pairId, 'garden', 'state'), (snap) => {
    onUpdate(snap.exists() ? (snap.data() as DigitalGardenState) : DEFAULT_GARDEN_STATE(pairId));
  });
}

function computeGardenProgression(state: DigitalGardenState, extraXp: number): DigitalGardenState {
  const xp = state.xp + extraXp;
  const level = Math.max(1, Math.floor(xp / 100) + 1);
  const unlockedSpecies = new Set(state.unlockedSpecies || ['rose', 'sunflower', 'tulip']);
  GARDEN_SPECIES_CATALOG.forEach((sp) => {
    if (level >= sp.unlockLevel) unlockedSpecies.add(sp.id);
  });
  const unlockedDecorations = new Set(state.unlockedDecorations || ['lantern']);
  if (level >= 2) unlockedDecorations.add('fountain');
  if (level >= 3) unlockedDecorations.add('swing');
  if (level >= 4) unlockedDecorations.add('fireflies');

  const achievements = new Set(state.achievements || []);
  if ((state.slots || []).length >= 1) achievements.add('First Seed Planted');
  if ((state.wateringsCount || 0) >= 5) achievements.add('Green Thumb Duo');
  if (level >= 3) achievements.add('Blooming Sanctuary');
  if ((state.slots || []).filter((s: DigitalGardenSlot) => s.stage >= 3).length >= 3) achievements.add('Master Gardeners');

  return {
    ...state,
    xp,
    level,
    unlockedSpecies: Array.from(unlockedSpecies),
    unlockedDecorations: Array.from(unlockedDecorations),
    achievements: Array.from(achievements),
    updatedAtMs: Date.now(),
  };
}

export async function plantInGarden(
  pairId: string,
  current: DigitalGardenState,
  speciesId: string,
  uid: string
): Promise<void> {
  const sp = GARDEN_SPECIES_CATALOG.find((s) => s.id === speciesId) || GARDEN_SPECIES_CATALOG[0];
  const newSlot: DigitalGardenSlot = {
    slotId: `slot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    speciesId: sp.id,
    label: sp.name,
    emoji: sp.stages[0],
    stage: 0,
    hydration: 65,
    plantedByUid: uid,
    plantedAtMs: Date.now(),
    lastWateredAtMs: Date.now(),
  };
  const next = computeGardenProgression(
    {
      ...current,
      id: 'state',
      pairId,
      slots: [newSlot, ...(current.slots || [])].slice(0, 12),
    },
    25
  );
  await setDoc(doc(db, 'friendships', pairId, 'garden', 'state'), next);
}

export async function waterGardenSlot(
  pairId: string,
  current: DigitalGardenState,
  slotId: string
): Promise<void> {
  const slots = (current.slots || []).map((slot: DigitalGardenSlot) => {
    if (slot.slotId !== slotId) return slot;
    const sp = GARDEN_SPECIES_CATALOG.find((s) => s.id === slot.speciesId) || GARDEN_SPECIES_CATALOG[0];
    const nextHydration = Math.min(100, slot.hydration + 35);
    const nextStage = Math.min(3, slot.stage + (nextHydration >= 90 ? 1 : 0)) as 0 | 1 | 2 | 3;
    return {
      ...slot,
      hydration: nextHydration >= 100 && nextStage > slot.stage ? 70 : nextHydration,
      stage: nextStage,
      emoji: sp.stages[nextStage] || sp.emoji,
      lastWateredAtMs: Date.now(),
    };
  });
  const next = computeGardenProgression(
    {
      ...current,
      id: 'state',
      pairId,
      slots,
      wateringsCount: (current.wateringsCount || 0) + 1,
    },
    20
  );
  await setDoc(doc(db, 'friendships', pairId, 'garden', 'state'), next);
}

export async function updateGardenThemeAndDecor(
  pairId: string,
  current: DigitalGardenState,
  patch: { theme?: DigitalGardenTheme; activeDecorations?: string[] }
): Promise<void> {
  await setDoc(doc(db, 'friendships', pairId, 'garden', 'state'), {
    ...current,
    id: 'state',
    pairId,
    ...patch,
    updatedAtMs: Date.now(),
  });
}

// ===== 4. VIRTUAL PET (UNIVERSAL FOR 1-ON-1 DMs, GROUP CHATS & FRIENDSHIP HUB) =====
export const PET_SPECIES_META: Array<{
  id: VirtualPetSpecies;
  emoji: string;
  label: string;
  accent: string;
}> = [
  { id: 'cat', emoji: '🐱', label: 'Kitty', accent: 'from-amber-400/20 to-orange-500/15' },
  { id: 'puppy', emoji: '🐶', label: 'Puppy', accent: 'from-sky-400/20 to-indigo-500/15' },
  { id: 'fox', emoji: '🦊', label: 'Fox', accent: 'from-orange-400/20 to-rose-500/15' },
  { id: 'panda', emoji: '🐼', label: 'Panda', accent: 'from-slate-300/20 to-emerald-400/15' },
  { id: 'bunny', emoji: '🐰', label: 'Rabbit', accent: 'from-pink-400/20 to-rose-500/15' },
  { id: 'tiger', emoji: '🐯', label: 'Tiger', accent: 'from-amber-500/20 to-red-500/15' },
  { id: 'lion', emoji: '🦁', label: 'Lion', accent: 'from-yellow-400/20 to-amber-600/15' },
  { id: 'dragon', emoji: '🐲', label: 'Dragon', accent: 'from-emerald-400/20 to-teal-500/15' },
  { id: 'dinosaur', emoji: '🦕', label: 'Dinosaur', accent: 'from-lime-400/20 to-emerald-500/15' },
  { id: 'wolf', emoji: '🐺', label: 'Wolf', accent: 'from-slate-400/20 to-indigo-500/15' },
  { id: 'penguin', emoji: '🐧', label: 'Penguin', accent: 'from-cyan-400/20 to-blue-500/15' },
  { id: 'bear', emoji: '🐻', label: 'Bear', accent: 'from-amber-700/20 to-orange-800/15' },
  { id: 'unicorn', emoji: '🦄', label: 'Unicorn', accent: 'from-fuchsia-400/20 to-purple-500/15' },
  { id: 'phoenix', emoji: '🔥', label: 'Phoenix', accent: 'from-rose-500/20 to-amber-400/15' },
  { id: 'griffin', emoji: '🦅', label: 'Griffin', accent: 'from-yellow-500/20 to-sky-500/15' },
  { id: 'celestial', emoji: '🐉', label: 'Celestial', accent: 'from-violet-400/20 to-cyan-400/15' },
  { id: 'starlight_kit', emoji: '✨', label: 'Starlight', accent: 'from-yellow-300/25 to-emerald-400/15' },
];

export const PET_ACCESSORY_OPTIONS: string[] = [
  '🎀 Ribbon',
  '🕶️ Shades',
  '👑 Crown',
  '🧣 Scarf',
  '🎩 Top Hat',
  '🌸 Blossom',
];

export function getPetEmoji(species?: VirtualPetSpecies | string): string {
  const match = PET_SPECIES_META.find((s) => s.id === species);
  return match?.emoji || '🐱';
}

export function getPetMoodInfo(pet: VirtualPetState): {
  label: string;
  emoji: string;
  toneClass: string;
} {
  if (pet.hunger <= 30) {
    return { label: 'Hungry', emoji: '🍽️', toneClass: 'text-amber-400' };
  }
  if (pet.energy <= 25) {
    return { label: 'Sleepy', emoji: '😴', toneClass: 'text-sky-400' };
  }
  if (pet.happiness >= 85 && pet.hunger >= 60) {
    return { label: 'Joyful', emoji: '✨', toneClass: 'text-[#25D366]' };
  }
  if (pet.happiness <= 35) {
    return { label: 'Needs Play', emoji: '🎾', toneClass: 'text-rose-400' };
  }
  return { label: 'Cozy', emoji: '💚', toneClass: 'text-emerald-400' };
}

export interface ChatPetTarget {
  chatId: string;
  isGroup: boolean;
  myUid: string;
  myName: string;
  peerUid?: string;
  peerName?: string;
}

export function resolveChatPetLocation(target: ChatPetTarget): {
  path: string;
  pairId: string;
  chatType: 'dm' | 'group' | 'self';
  docRef: ReturnType<typeof doc>;
  needsFriendshipParent: boolean;
} {
  if (!target.isGroup && target.peerUid) {
    const pairId = getPairId(target.myUid, target.peerUid);
    const chatType: 'dm' | 'self' = target.peerUid === target.myUid ? 'self' : 'dm';
    return {
      path: `friendships/${pairId}/pet/state`,
      pairId,
      chatType,
      docRef: doc(db, 'friendships', pairId, 'pet', 'state'),
      needsFriendshipParent: true,
    };
  }
  if (target.isGroup) {
    return {
      path: `groupChats/${target.chatId}/pet/state`,
      pairId: target.chatId,
      chatType: 'group',
      docRef: doc(db, 'groupChats', target.chatId, 'pet', 'state'),
      needsFriendshipParent: false,
    };
  }
  return {
    path: `chats/${target.chatId}/pet/state`,
    pairId: target.chatId,
    chatType: 'dm',
    docRef: doc(db, 'chats', target.chatId, 'pet', 'state'),
    needsFriendshipParent: false,
  };
}

export function subscribeChatPet(
  target: ChatPetTarget | null,
  onUpdate: (pet: VirtualPetState | null) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!target || !target.chatId || !target.myUid) {
    onUpdate(null);
    return () => {};
  }
  const loc = resolveChatPetLocation(target);
  return onSnapshot(
    loc.docRef,
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as VirtualPetState) : null);
    },
    (err) => {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.toLowerCase().includes('permission')) {
        console.warn('[Pet] Snapshot permission deferred:', loc.path, msg);
      } else {
        console.warn('[Pet] Snapshot warning:', loc.path, msg);
      }
      onUpdate(null);
      onError?.(err);
    }
  );
}

export async function adoptChatPet(
  target: ChatPetTarget,
  name: string,
  species: VirtualPetSpecies
): Promise<VirtualPetState> {
  if (!auth.currentUser?.uid) {
    throw new Error('Sign in required to adopt a chat pet.');
  }
  const loc = resolveChatPetLocation(target);
  if (loc.needsFriendshipParent && target.peerUid) {
    await ensureFriendshipDoc({
      myUid: target.myUid,
      myName: target.myName || 'Friend',
      peerUid: target.peerUid,
      peerName: target.peerName || 'Friend',
    });
  }
  const cleanName = name.trim().slice(0, 32) || 'Mochi';
  const now = Date.now();
  const pet: VirtualPetState = {
    id: 'state',
    pairId: loc.pairId,
    chatId: target.chatId,
    chatType: loc.chatType,
    name: cleanName,
    species,
    hunger: 88,
    happiness: 92,
    energy: 86,
    xp: 0,
    level: 1,
    accessories: [],
    equippedAccessory: '',
    caredCount: 1,
    lastActionType: 'adopt',
    lastInteractionBy: target.isGroup
      ? `${target.myName || 'Member'} adopted ${cleanName} for the group`
      : `${target.myName || 'You'} adopted ${cleanName} together!`,
    lastInteractionAtMs: now,
    updatedAtMs: now,
  };
  try {
    await setDoc(loc.docRef, pet);
    return pet;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, loc.path);
  }
}

export type PetActionType = 'feed' | 'play' | 'nap' | 'hug' | 'accessory' | 'rename';

export interface PetInteractionOutcome {
  pet: VirtualPetState;
  xpAwarded: number;
  leveledUp: boolean;
  evolved: boolean;
  newStageName?: string;
  cooldownRemainingSec: number;
  dailyXpRemaining: number;
  statusMessage: string;
}

export async function interactChatPetDetailed(
  target: ChatPetTarget,
  pet: VirtualPetState,
  action: PetActionType,
  actorName: string,
  payload?: string,
  configFallback?: PetSystemConfig
): Promise<PetInteractionOutcome> {
  if (!auth.currentUser?.uid) {
    throw new Error('Sign in required to care for the chat pet.');
  }
  const loc = resolveChatPetLocation(target);
  if (loc.needsFriendshipParent && target.peerUid) {
    await ensureFriendshipDoc({
      myUid: target.myUid,
      myName: target.myName || actorName || 'Friend',
      peerUid: target.peerUid,
      peerName: target.peerName || 'Friend',
    });
  }

  let hunger = Math.max(0, Math.min(100, Number(pet.hunger ?? 80)));
  let happiness = Math.max(0, Math.min(100, Number(pet.happiness ?? 80)));
  let energy = Math.max(0, Math.min(100, Number(pet.energy ?? 80)));
  let accessories = Array.isArray(pet.accessories) ? [...pet.accessories].slice(0, 12) : [];
  let equippedAccessory = typeof pet.equippedAccessory === 'string' ? pet.equippedAccessory : '';
  let nextName = (pet.name || 'Mochi').trim().slice(0, 32) || 'Mochi';
  const cleanActor = (actorName || 'Someone').trim().slice(0, 36) || 'Someone';
  let note = `${cleanActor} cared for ${nextName}`;

  if (action === 'feed') {
    hunger = Math.min(100, hunger + 28);
    happiness = Math.min(100, happiness + 10);
    note = `${cleanActor} fed ${nextName} treats 🍓`;
  } else if (action === 'play') {
    happiness = Math.min(100, happiness + 26);
    energy = Math.max(10, energy - 10);
    hunger = Math.max(10, hunger - 6);
    note = `${cleanActor} played fetch with ${nextName} 🎾`;
  } else if (action === 'nap') {
    energy = Math.min(100, energy + 36);
    happiness = Math.min(100, happiness + 8);
    note = `${cleanActor} tucked ${nextName} in for a nap 🌙`;
  } else if (action === 'hug') {
    happiness = Math.min(100, happiness + 18);
    energy = Math.min(100, energy + 8);
    note = `${cleanActor} gave ${nextName} a warm hug 💕`;
  } else if (action === 'accessory' && payload) {
    const cleanAcc = payload.trim().slice(0, 48);
    if (accessories.includes(cleanAcc)) {
      accessories = accessories.filter((a) => a !== cleanAcc);
      if (equippedAccessory === cleanAcc) {
        equippedAccessory = accessories[accessories.length - 1] || '';
      }
      note = `${cleanActor} took off ${cleanAcc} from ${nextName}`;
    } else {
      accessories = [...accessories, cleanAcc].slice(-12);
      equippedAccessory = cleanAcc;
      note = `${cleanActor} styled ${nextName} with ${cleanAcc} ✨`;
    }
  } else if (action === 'rename' && payload) {
    const renamed = payload.trim().slice(0, 32);
    if (renamed.length >= 1) {
      nextName = renamed;
      note = `${cleanActor} renamed pet to ${nextName} 🏷️`;
    }
  }

  // Strictly preserve existing server-verified chat pet XP & level (client care/taps never level up)
  const prevPetXp = Math.max(0, Math.floor(Number(pet.xp ?? 0)));
  const prevPetLevel = Math.max(1, Math.floor(Number(pet.level ?? 1)));
  const activeCfg = configFallback || _DEF_PET_CFG;
  const now = Date.now();
  const nextStage = getEvolutionStageForLevel(prevPetLevel, activeCfg);

  const nextPet: VirtualPetState = {
    id: 'state',
    pairId: loc.pairId,
    chatId: target.chatId || pet.chatId || loc.pairId,
    chatType: loc.chatType,
    name: nextName,
    species: pet.species || 'cat',
    hunger,
    happiness,
    energy,
    xp: prevPetXp,
    level: prevPetLevel,
    accessories,
    equippedAccessory,
    caredCount: Number(pet.caredCount ?? 0) + 1,
    lastActionType: action,
    lastInteractionBy: note.slice(0, 120),
    lastInteractionAtMs: now,
    updatedAtMs: now,
    evolutionStage: nextStage.id,
    totalXpEarned: Math.max(prevPetXp, Number(pet.totalXpEarned ?? prevPetXp)),
    xpVersion: 3,
  };

  try {
    await setDoc(loc.docRef, nextPet);
    return {
      pet: nextPet,
      xpAwarded: 0,
      leveledUp: false,
      evolved: false,
      cooldownRemainingSec: 0,
      dailyXpRemaining: 0,
      statusMessage: note,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, loc.path);
  }
}

export async function interactChatPet(
  target: ChatPetTarget,
  pet: VirtualPetState,
  action: PetActionType,
  actorName: string,
  payload?: string
): Promise<VirtualPetState> {
  const res = await interactChatPetDetailed(target, pet, action, actorName, payload);
  return res.pet;
}

export async function creditChatPetBonusXp(
  target: ChatPetTarget,
  pet: VirtualPetState,
  xpDelta: number,
  note: string,
  configFallback?: PetSystemConfig
): Promise<VirtualPetState> {
  // Server-authoritative XP: client only computes merged display state without forging pet/state XP directly in Firestore
  if (!auth.currentUser?.uid) return pet;
  const safeDelta = Math.max(0, Math.min(30, Math.round(xpDelta)));
  if (safeDelta <= 0) return pet;

  const loc = resolveChatPetLocation(target);
  const activeCfg = configFallback || _DEF_PET_CFG;
  const prevPetXp = Math.max(0, Math.floor(Number(pet.xp ?? 0)));
  const prevPetLevel = Math.max(1, Math.floor(Number(pet.level ?? 1)));
  const nextXp = prevPetXp + safeDelta;
  const computedState = computePetLevelState(nextXp, activeCfg);
  const nextLevel = Math.max(prevPetLevel, Math.min(prevPetLevel + 1, computedState.level));
  const nextStage = getEvolutionStageForLevel(nextLevel, activeCfg);
  const now = Date.now();
  const todayKey = getPetDateKey(now);
  const prevDaily = pet.dailyXpDate === todayKey ? Math.max(0, Number(pet.dailyXpEarned || 0)) : 0;

  return {
    ...pet,
    id: 'state',
    pairId: loc.pairId,
    chatId: target.chatId || pet.chatId || loc.pairId,
    chatType: loc.chatType,
    xp: nextXp,
    level: nextLevel,
    evolutionStage: nextStage.id,
    totalXpEarned: Math.max(nextXp, Number(pet.totalXpEarned ?? nextXp)),
    dailyXpDate: todayKey,
    dailyXpEarned: prevDaily + safeDelta,
    lastXpAtMs: now,
    xpVersion: 3,
    lastInteractionBy: note.slice(0, 120),
    lastInteractionAtMs: now,
    updatedAtMs: now,
  };
}

export function subscribeVirtualPet(
  pairId: string,
  onUpdate: (pet: VirtualPetState | null) => void
): () => void {
  if (!pairId) return () => {};
  const path = `friendships/${pairId}/pet/state`;
  return onSnapshot(
    doc(db, 'friendships', pairId, 'pet', 'state'),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as VirtualPetState) : null);
    },
    (err) => {
      console.warn('[Pet] Friendship snapshot error:', path, err);
      onUpdate(null);
    }
  );
}

export async function adoptVirtualPet(
  pairId: string,
  name: string,
  species: VirtualPetSpecies
): Promise<void> {
  const cleanName = name.trim().slice(0, 32) || 'Mochi';
  const now = Date.now();
  const pet: VirtualPetState = {
    id: 'state',
    pairId,
    chatId: pairId,
    chatType: 'dm',
    name: cleanName,
    species,
    hunger: 88,
    happiness: 92,
    energy: 86,
    xp: 0,
    level: 1,
    accessories: [],
    equippedAccessory: '',
    caredCount: 1,
    lastActionType: 'adopt',
    lastInteractionBy: `Adopted ${cleanName} together!`,
    lastInteractionAtMs: now,
    updatedAtMs: now,
  };
  await setDoc(doc(db, 'friendships', pairId, 'pet', 'state'), pet);
}

export async function interactVirtualPet(
  pairId: string,
  pet: VirtualPetState,
  action: PetActionType,
  actorName: string,
  payload?: string
): Promise<void> {
  const myUid = auth.currentUser?.uid || '';
  if (!myUid) return;
  await interactChatPetDetailed(
    {
      chatId: pairId,
      isGroup: false,
      myUid,
      myName: actorName || 'Friend',
    },
    pet,
    action,
    actorName,
    payload
  );
}

// ===== 5. LISTEN TOGETHER =====
export function subscribeListenTogetherRoom(
  pairId: string,
  onUpdate: (room: ListenTogetherRoom | null) => void
): () => void {
  if (!pairId) return () => {};
  return onSnapshot(doc(db, 'friendships', pairId, 'listen_rooms', 'shared_room'), (snap) => {
    onUpdate(snap.exists() ? (snap.data() as ListenTogetherRoom) : null);
  });
}

export async function updateListenTogetherRoom(
  pairId: string,
  room: Partial<ListenTogetherRoom> & { updatedByUid: string; updatedByName: string }
): Promise<void> {
  await setDoc(
    doc(db, 'friendships', pairId, 'listen_rooms', 'shared_room'),
    {
      id: 'shared_room',
      pairId,
      isPlaying: false,
      positionSec: 0,
      queue: [],
      ...room,
      updatedAtMs: Date.now(),
    },
    { merge: true }
  );
}

// ===== 6. SPECIAL COUNTDOWN =====
export function subscribeCountdowns(
  pairId: string,
  onUpdate: (items: SpecialCountdownRecord[]) => void
): () => void {
  return subscribeSpaceCollection<SpecialCountdownRecord>(pairId, 'countdowns', 'targetAtMs', onUpdate);
}

export async function addSpecialCountdown(params: {
  pairId: string;
  creatorUid: string;
  title: string;
  emoji: string;
  targetAtMs: number;
  category: SpecialCountdownRecord['category'];
}): Promise<void> {
  const id = `cnt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const item: SpecialCountdownRecord = {
    id,
    pairId: params.pairId,
    creatorUid: params.creatorUid,
    title: params.title.trim().slice(0, 80),
    emoji: params.emoji || '🎉',
    targetAtMs: params.targetAtMs,
    category: params.category,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'friendships', params.pairId, 'countdowns', id), item);
}

export async function deleteSpecialCountdown(pairId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', pairId, 'countdowns', id));
}

// ===== 7. FRIENDSHIP QUIZ =====
export const FRIENDSHIP_QUIZ_PROMPTS: Array<{ question: string; options: string[] }> = [
  {
    question: 'What kind of spontaneous weekend hangout fits us best?',
    options: ['Midnight street food run', 'Cozy movie marathon', 'Long sunrise drive', 'Cafe hopping & deep talks'],
  },
  {
    question: 'Who is more likely to reply in 0.5 seconds at 2 AM?',
    options: ['Definitely me', 'Definitely you', 'Both of us simultaneously', 'Whoever has Wi-Fi'],
  },
  {
    question: 'Our ideal friendship soundtrack vibe is...',
    options: ['Acoustic indie & lo-fi', 'High-energy pop hits', 'Nostalgic classics', 'Rain sounds + chill beats'],
  },
  {
    question: 'If we won a surprise free trip tomorrow, where are we going?',
    options: ['Mountains & cabins', 'Neon big city', 'Tropical beach island', 'Cultural heritage tour'],
  },
];

export function subscribeFriendshipQuizzes(
  pairId: string,
  onUpdate: (items: FriendshipQuizItem[]) => void
): () => void {
  return subscribeSpaceCollection<FriendshipQuizItem>(pairId, 'quizzes', 'createdAtMs', onUpdate);
}

export async function createFriendshipQuiz(params: {
  pairId: string;
  creatorUid: string;
  question: string;
  options: string[];
}): Promise<void> {
  const id = `qz_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const quiz: FriendshipQuizItem = {
    id,
    pairId: params.pairId,
    creatorUid: params.creatorUid,
    question: params.question.trim().slice(0, 180),
    options: params.options.map((o) => o.trim().slice(0, 80)).filter(Boolean).slice(0, 6),
    answersByUid: {},
    revealed: false,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'friendships', params.pairId, 'quizzes', id), quiz);
}

export async function submitQuizAnswer(params: {
  pairId: string;
  quiz: FriendshipQuizItem;
  uid: string;
  answer: string;
}): Promise<void> {
  const answersByUid = {
    ...(params.quiz.answersByUid || {}),
    [params.uid]: params.answer,
  };
  const revealed = Object.keys(answersByUid).length >= 2;
  await setDoc(
    doc(db, 'friendships', params.pairId, 'quizzes', params.quiz.id),
    {
      ...params.quiz,
      answersByUid,
      revealed,
    },
    { merge: true }
  );
}

// ===== 8. SHARED GOALS =====
export function subscribeSharedGoals(
  pairId: string,
  onUpdate: (items: SharedGoalRecord[]) => void
): () => void {
  return subscribeSpaceCollection<SharedGoalRecord>(pairId, 'goals', 'createdAtMs', onUpdate);
}

export async function createSharedGoal(params: {
  pairId: string;
  creatorUid: string;
  title: string;
  category: string;
  targetDateMs?: number;
}): Promise<void> {
  const id = `gol_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const goal: SharedGoalRecord = {
    id,
    pairId: params.pairId,
    creatorUid: params.creatorUid,
    title: params.title.trim().slice(0, 120),
    category: params.category || 'Bucket List',
    completed: false,
    targetDateMs: params.targetDateMs,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'friendships', params.pairId, 'goals', id), goal);
}

export async function toggleSharedGoal(
  pairId: string,
  goal: SharedGoalRecord,
  uid: string
): Promise<void> {
  const completed = !goal.completed;
  await updateDoc(doc(db, 'friendships', pairId, 'goals', goal.id), {
    completed,
    completedByUid: completed ? uid : '',
    completedAtMs: completed ? Date.now() : 0,
  });
}

export async function deleteSharedGoal(pairId: string, goalId: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', pairId, 'goals', goalId));
}

// ===== 9. DIGITAL LETTER =====
export function subscribeDigitalLetters(
  pairId: string,
  onUpdate: (items: DigitalLetterRecord[]) => void
): () => void {
  return subscribeSpaceCollection<DigitalLetterRecord>(pairId, 'letters', 'createdAtMs', onUpdate);
}

export async function sendDigitalLetter(params: {
  pairId: string;
  senderUid: string;
  senderName: string;
  title: string;
  body: string;
  envelopeTheme: DigitalLetterRecord['envelopeTheme'];
  fontStyle: DigitalLetterRecord['fontStyle'];
}): Promise<void> {
  const id = `ltr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const letter: DigitalLetterRecord = {
    id,
    pairId: params.pairId,
    senderUid: params.senderUid,
    senderName: params.senderName.slice(0, 60),
    title: params.title.trim().slice(0, 100),
    body: params.body.trim().slice(0, 10_000),
    envelopeTheme: params.envelopeTheme,
    fontStyle: params.fontStyle,
    openedAtMs: 0,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'friendships', params.pairId, 'letters', id), letter);
}

export async function markDigitalLetterOpened(pairId: string, letterId: string): Promise<void> {
  await updateDoc(doc(db, 'friendships', pairId, 'letters', letterId), {
    openedAtMs: Date.now(),
  });
}

// ===== 10. SURPRISE GIFT =====
export function subscribeSurpriseGifts(
  pairId: string,
  onUpdate: (items: SurpriseGiftRecord[]) => void
): () => void {
  return subscribeSpaceCollection<SurpriseGiftRecord>(pairId, 'gifts', 'createdAtMs', onUpdate);
}

export async function sendSurpriseGift(params: {
  pairId: string;
  senderUid: string;
  senderName: string;
  title: string;
  cardMessage: string;
  giftEmoji: string;
  boxStyle: SurpriseGiftRecord['boxStyle'];
  photoUrl?: string;
}): Promise<void> {
  const id = `gft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const gift: SurpriseGiftRecord = {
    id,
    pairId: params.pairId,
    senderUid: params.senderUid,
    senderName: params.senderName.slice(0, 60),
    title: params.title.trim().slice(0, 80),
    cardMessage: params.cardMessage.trim().slice(0, 2000),
    giftEmoji: params.giftEmoji || '🎁',
    boxStyle: params.boxStyle,
    photoUrl: params.photoUrl,
    openedAtMs: 0,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'friendships', params.pairId, 'gifts', id), gift);
}

export async function unwrapSurpriseGift(pairId: string, giftId: string): Promise<void> {
  await updateDoc(doc(db, 'friendships', pairId, 'gifts', giftId), {
    openedAtMs: Date.now(),
  });
}

// ===== 11. MESSAGE IN A BOTTLE =====
export function subscribeMessageBottles(
  pairId: string,
  onUpdate: (items: MessageBottleRecord[]) => void
): () => void {
  return subscribeSpaceCollection<MessageBottleRecord>(pairId, 'bottles', 'createdAtMs', onUpdate);
}

export async function tossMessageBottle(params: {
  pairId: string;
  senderUid: string;
  senderName: string;
  note: string;
  oceanTheme: MessageBottleRecord['oceanTheme'];
  privacy: MessageBottleRecord['privacy'];
}): Promise<void> {
  const id = `btl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const bottle: MessageBottleRecord = {
    id,
    pairId: params.pairId,
    senderUid: params.senderUid,
    senderName: params.senderName.slice(0, 60),
    note: params.note.trim().slice(0, 4000),
    oceanTheme: params.oceanTheme,
    privacy: params.privacy,
    openedAtMs: 0,
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'friendships', params.pairId, 'bottles', id), bottle);
}

export async function openMessageBottle(pairId: string, bottleId: string): Promise<void> {
  await updateDoc(doc(db, 'friendships', pairId, 'bottles', bottleId), {
    openedAtMs: Date.now(),
  });
}
