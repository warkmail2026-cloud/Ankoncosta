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
  setDoc,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, db, storage } from '../firebase';
import {
  DEFAULT_PET_ANIMATION_PACKS,
  DEFAULT_PET_SYSTEM_CONFIG,
  type PetAnimationPack,
  type PetAnimationState,
  type PetAssetKind,
  type PetAssetRecord,
  type PetConfigHistoryEntry,
  type PetPositionPct,
  type PetSystemConfig,
  type PetUserStatsRecord,
  type UserPetOverride,
  type VirtualPetSpecies,
} from '../types';
import { tryHybridR2Upload } from './hybridStorageService';
import {
  getEffectiveAccessoriesCatalog,
  getEffectiveEvolutionStages,
  getEffectiveXpConfig,
} from './petProgressionService';
import { DEFAULT_PET_UNIVERSE_CONFIG } from './petUniverseCatalog';

const PET_CONFIG_DOC_PATH = ['app_config', 'pet_system_config'] as const;
const LOCAL_CONFIG_CACHE_KEY = 'cwf_pet_system_config_v1';
const LOCAL_OVERRIDE_PREFIX = 'cwf_pet_override_v1_';
const LOCAL_POS_PREFIX = 'cwf_pet_pos_v1_';
const LOCAL_HIDDEN_PREFIX = 'cwf_pet_hidden_v1_';

export type PetSoundEvent = 'tap' | 'feed' | 'play' | 'jump' | 'sleep' | 'levelup' | 'hug';

const VALID_SPECIES = new Set<VirtualPetSpecies>([
  'cat',
  'puppy',
  'bunny',
  'fox',
  'panda',
  'penguin',
  'tiger',
  'lion',
  'dragon',
  'dinosaur',
  'wolf',
  'bear',
  'unicorn',
  'phoenix',
  'griffin',
  'celestial',
  'starlight_kit',
]);

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function normalizePetSystemConfig(raw?: Partial<PetSystemConfig> | null): PetSystemConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const def = DEFAULT_PET_SYSTEM_CONFIG;

  const minX = clamp(Number(src.allowedBounds?.minX ?? def.allowedBounds.minX), 2, 48);
  const maxX = clamp(Number(src.allowedBounds?.maxX ?? def.allowedBounds.maxX), Math.max(minX + 10, 52), 98);
  const minY = clamp(Number(src.allowedBounds?.minY ?? def.allowedBounds.minY), 2, 48);
  const maxY = clamp(Number(src.allowedBounds?.maxY ?? def.allowedBounds.maxY), Math.max(minY + 10, 52), 98);

  const packs: PetAnimationPack[] =
    Array.isArray(src.animationPacks) && src.animationPacks.length > 0
      ? src.animationPacks.slice(0, 30).map((p) => ({
          id: String(p.id || `pack_${Date.now()}`).slice(0, 64),
          name: String(p.name || 'Custom Pack').slice(0, 64),
          description: String(p.description || '').slice(0, 240),
          species: p.species || 'all',
          published: Boolean(p.published),
          defaultIdleState: p.defaultIdleState || 'idle',
          states: p.states && typeof p.states === 'object' ? p.states : {},
          createdAtMs: Number(p.createdAtMs) || 0,
          updatedAtMs: Number(p.updatedAtMs) || 0,
          updatedByEmail: p.updatedByEmail,
        }))
      : DEFAULT_PET_ANIMATION_PACKS;

  const rawSpecies = src.defaultSpecies;
  const defaultSpecies: VirtualPetSpecies =
    rawSpecies && VALID_SPECIES.has(rawSpecies) ? rawSpecies : def.defaultSpecies;

  return {
    ...def,
    ...src,
    defaultSpecies,
    defaultName: String(src.defaultName ?? def.defaultName).trim().slice(0, 32) || 'Mochi',
    customDefaultAssetUrl: typeof src.customDefaultAssetUrl === 'string' ? src.customDefaultAssetUrl.trim() : '',
    customDefaultAssetKind: src.customDefaultAssetKind || 'image',
    petSizePx: Math.round(clamp(Number(src.petSizePx ?? def.petSizePx), 44, 120)),
    opacity: clamp(Number(src.opacity ?? def.opacity), 0.5, 1),
    animationSpeed: clamp(Number(src.animationSpeed ?? def.animationSpeed), 0.5, 2),
    animationIntensity:
      src.animationIntensity === 'subtle' || src.animationIntensity === 'lively'
        ? src.animationIntensity
        : 'normal',
    idleSleepTimeoutSec: Math.round(clamp(Number(src.idleSleepTimeoutSec ?? def.idleSleepTimeoutSec), 10, 300)),
    defaultIdleState: src.defaultIdleState || 'idle',
    activePackId: String(src.activePackId || packs[0]?.id || 'nexus-rig-classic'),
    animationPacks: packs,
    activeStateOverrides:
      src.activeStateOverrides && typeof src.activeStateOverrides === 'object'
        ? src.activeStateOverrides
        : {},
    movementSpeed: clamp(Number(src.movementSpeed ?? def.movementSpeed), 0.4, 2),
    wanderIntervalSec: Math.round(clamp(Number(src.wanderIntervalSec ?? def.wanderIntervalSec), 6, 60)),
    allowedBounds: { minX, maxX, minY, maxY },
    defaultPosition: {
      xPct: clamp(Number(src.defaultPosition?.xPct ?? def.defaultPosition.xPct), minX, maxX),
      yPct: clamp(Number(src.defaultPosition?.yPct ?? def.defaultPosition.yPct), minY, maxY),
    },
    soundVolume: clamp(Number(src.soundVolume ?? def.soundVolume), 0, 1),
    xpConfig: getEffectiveXpConfig(src),
    evolutionStages: getEffectiveEvolutionStages(src),
    levelXpOverrides:
      src.levelXpOverrides && typeof src.levelXpOverrides === 'object'
        ? Object.fromEntries(
            Object.entries(src.levelXpOverrides)
              .filter(([k, v]) => {
                const lv = Number(k);
                return Number.isInteger(lv) && lv >= 2 && lv <= 100 && typeof v === 'number' && v >= 10 && v <= 50000;
              })
              .map(([k, v]) => [k, Math.round(v)])
          )
        : {},
    evolutionAccessories: getEffectiveAccessoriesCatalog(src),
    universeConfig: {
      ...DEFAULT_PET_UNIVERSE_CONFIG,
      ...(src.universeConfig && typeof src.universeConfig === 'object' ? src.universeConfig : {}),
      minZoom: clamp(Number(src.universeConfig?.minZoom ?? DEFAULT_PET_UNIVERSE_CONFIG.minZoom), 0.5, 1.0),
      maxZoom: clamp(Number(src.universeConfig?.maxZoom ?? DEFAULT_PET_UNIVERSE_CONFIG.maxZoom), 1.2, 2.5),
      defaultZoom: clamp(Number(src.universeConfig?.defaultZoom ?? DEFAULT_PET_UNIVERSE_CONFIG.defaultZoom), 0.65, 2.0),
      defaultSizePx: Math.round(clamp(Number(src.universeConfig?.defaultSizePx ?? DEFAULT_PET_UNIVERSE_CONFIG.defaultSizePx), 44, 136)),
      customCatalogPets: Array.isArray(src.universeConfig?.customCatalogPets)
        ? src.universeConfig!.customCatalogPets.slice(0, 200)
        : DEFAULT_PET_UNIVERSE_CONFIG.customCatalogPets,
      customSpeechLines: Array.isArray(src.universeConfig?.customSpeechLines)
        ? src.universeConfig!.customSpeechLines.slice(0, 200)
        : DEFAULT_PET_UNIVERSE_CONFIG.customSpeechLines,
      mysteryRewardTable:
        Array.isArray(src.universeConfig?.mysteryRewardTable) &&
        src.universeConfig!.mysteryRewardTable.length > 0
          ? src.universeConfig!.mysteryRewardTable.slice(0, 20)
          : DEFAULT_PET_UNIVERSE_CONFIG.mysteryRewardTable,
    },
    version: Math.max(1, Math.round(Number(src.version ?? 1))),
    publishedAtMs: Number(src.publishedAtMs) || 0,
    updatedAtMs: Number(src.updatedAtMs) || 0,
  };
}

// ============================================================
// LOCAL CACHE & POSITION STORAGE (ZERO UNNECESSARY FIRESTORE WRITES)
// ============================================================

export function getCachedPetSystemConfig(): PetSystemConfig {
  try {
    const raw = localStorage.getItem(LOCAL_CONFIG_CACHE_KEY);
    if (raw) {
      return normalizePetSystemConfig(JSON.parse(raw) as Partial<PetSystemConfig>);
    }
  } catch {
    // Ignore storage read failures
  }
  return DEFAULT_PET_SYSTEM_CONFIG;
}

function setCachedPetSystemConfig(cfg: PetSystemConfig): void {
  try {
    localStorage.setItem(LOCAL_CONFIG_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota failures
  }
}

export function getSavedPetPosition(uid: string, chatId: string): PetPositionPct | null {
  if (!uid || !chatId) return null;
  try {
    const raw = localStorage.getItem(`${LOCAL_POS_PREFIX}${uid}_${chatId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PetPositionPct>;
    if (typeof parsed.xPct === 'number' && typeof parsed.yPct === 'number') {
      return {
        xPct: clamp(parsed.xPct, 0, 100),
        yPct: clamp(parsed.yPct, 0, 100),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function savePetPositionLocal(uid: string, chatId: string, pos: PetPositionPct): void {
  if (!uid || !chatId) return;
  try {
    localStorage.setItem(
      `${LOCAL_POS_PREFIX}${uid}_${chatId}`,
      JSON.stringify({
        xPct: Math.round(clamp(pos.xPct, 0, 100) * 100) / 100,
        yPct: Math.round(clamp(pos.yPct, 0, 100) * 100) / 100,
      })
    );
  } catch {
    // ignore
  }
}

export function clearSavedPetPosition(uid: string, chatId: string): void {
  if (!uid || !chatId) return;
  try {
    localStorage.removeItem(`${LOCAL_POS_PREFIX}${uid}_${chatId}`);
  } catch {
    // ignore
  }
}

export function resetAllLocalPetPositionsForUser(uid: string): void {
  if (!uid) return;
  try {
    const prefix = `${LOCAL_POS_PREFIX}${uid}_`;
    const hiddenPrefix = `${LOCAL_HIDDEN_PREFIX}${uid}_`;
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(prefix) || k.startsWith(hiddenPrefix))) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

export function getPetHiddenLocally(uid: string, chatId: string): boolean {
  if (!uid || !chatId) return false;
  try {
    return localStorage.getItem(`${LOCAL_HIDDEN_PREFIX}${uid}_${chatId}`) === '1';
  } catch {
    return false;
  }
}

export function setPetHiddenLocally(uid: string, chatId: string, hidden: boolean): void {
  if (!uid || !chatId) return;
  try {
    if (hidden) {
      localStorage.setItem(`${LOCAL_HIDDEN_PREFIX}${uid}_${chatId}`, '1');
    } else {
      localStorage.removeItem(`${LOCAL_HIDDEN_PREFIX}${uid}_${chatId}`);
    }
  } catch {
    // ignore
  }
}

// ============================================================
// DEDUPLICATED REAL-TIME SUBSCRIPTIONS (1 LISTENER FOR WHOLE APP)
// ============================================================

let configMemoryCache: PetSystemConfig | null = null;
const configListeners = new Set<(cfg: PetSystemConfig) => void>();
let configUnsub: (() => void) | null = null;

function ensureConfigListener(): void {
  if (configUnsub || !auth.currentUser) return;
  configUnsub = onSnapshot(
    doc(db, PET_CONFIG_DOC_PATH[0], PET_CONFIG_DOC_PATH[1]),
    (snap) => {
      const next = snap.exists()
        ? normalizePetSystemConfig(snap.data() as Partial<PetSystemConfig>)
        : DEFAULT_PET_SYSTEM_CONFIG;
      configMemoryCache = next;
      setCachedPetSystemConfig(next);
      configListeners.forEach((cb) => cb(next));
    },
    (err) => {
      console.warn('[PetSystem] Config snapshot fallback:', err instanceof Error ? err.message : err);
    }
  );
}

export function subscribePetSystemConfig(onChange: (cfg: PetSystemConfig) => void): () => void {
  const initial = configMemoryCache || getCachedPetSystemConfig();
  onChange(initial);
  configListeners.add(onChange);
  ensureConfigListener();

  return () => {
    configListeners.delete(onChange);
    if (configListeners.size === 0 && configUnsub) {
      configUnsub();
      configUnsub = null;
    }
  };
}

const overrideListeners = new Map<string, Set<(ov: UserPetOverride | null) => void>>();
const overrideUnsubs = new Map<string, () => void>();
const overrideCaches = new Map<string, UserPetOverride | null>();

export function subscribeUserPetOverride(
  uid: string,
  onChange: (ov: UserPetOverride | null) => void
): () => void {
  if (!uid) {
    onChange(null);
    return () => {};
  }

  let initial: UserPetOverride | null = overrideCaches.has(uid) ? overrideCaches.get(uid) || null : null;
  if (!overrideCaches.has(uid)) {
    try {
      const raw = localStorage.getItem(`${LOCAL_OVERRIDE_PREFIX}${uid}`);
      if (raw) initial = JSON.parse(raw) as UserPetOverride;
    } catch {
      initial = null;
    }
  }
  onChange(initial);

  let set = overrideListeners.get(uid);
  if (!set) {
    set = new Set();
    overrideListeners.set(uid, set);
  }
  set.add(onChange);

  if (!overrideUnsubs.has(uid) && auth.currentUser) {
    const unsub = onSnapshot(
      doc(db, 'user_pet_overrides', uid),
      (snap) => {
        const val = snap.exists() ? (snap.data() as UserPetOverride) : null;
        overrideCaches.set(uid, val);
        try {
          if (val) {
            localStorage.setItem(`${LOCAL_OVERRIDE_PREFIX}${uid}`, JSON.stringify(val));
          } else {
            localStorage.removeItem(`${LOCAL_OVERRIDE_PREFIX}${uid}`);
          }
        } catch {
          // ignore
        }
        overrideListeners.get(uid)?.forEach((cb) => cb(val));
      },
      () => {
        // Non-fatal fallback
      }
    );
    overrideUnsubs.set(uid, unsub);
  }

  return () => {
    const currentSet = overrideListeners.get(uid);
    if (currentSet) {
      currentSet.delete(onChange);
      if (currentSet.size === 0) {
        overrideListeners.delete(uid);
        overrideUnsubs.get(uid)?.();
        overrideUnsubs.delete(uid);
      }
    }
  };
}

export interface EffectivePetSettings {
  enabled: boolean;
  canDrag: boolean;
  speciesOverride?: VirtualPetSpecies;
  nameOverride?: string;
  customAssetUrl: string;
  customAssetKind: PetAssetKind;
  sizePx: number;
  activePack: PetAnimationPack | null;
  stateAssets: Partial<Record<PetAnimationState, PetAnimationPack['states'][PetAnimationState]>>;
}

export function resolveEffectivePetSettings(
  config: PetSystemConfig,
  override: UserPetOverride | null,
  isGroup: boolean
): EffectivePetSettings {
  const globallyEnabled = Boolean(config.enabled);
  const channelEnabled = isGroup ? config.showInGroupChats : config.showInDirectChats;
  const userEnabled = override ? override.enabled !== false : true;
  const enabled = globallyEnabled && channelEnabled && userEnabled;

  const activePack =
    config.animationPacks.find((p) => p.id === config.activePackId && p.published) ||
    config.animationPacks.find((p) => p.id === config.activePackId) ||
    config.animationPacks[0] ||
    null;

  const stateAssets: EffectivePetSettings['stateAssets'] = {
    ...(activePack?.states || {}),
    ...(config.activeStateOverrides || {}),
  };

  const canDrag =
    config.dragEnabled &&
    config.allowFreeMove &&
    !(override?.forcePositionLocked === true);

  const customAssetUrl =
    (override?.customAssetUrl || '').trim() || (config.customDefaultAssetUrl || '').trim();

  const sizePx = Math.round(
    clamp(override?.sizeOverridePx ?? config.petSizePx, 44, 120)
  );

  return {
    enabled,
    canDrag,
    speciesOverride:
      override?.assignedSpecies && VALID_SPECIES.has(override.assignedSpecies)
        ? override.assignedSpecies
        : undefined,
    nameOverride: override?.assignedName?.trim() || undefined,
    customAssetUrl,
    customAssetKind: config.customDefaultAssetKind || 'image',
    sizePx,
    activePack,
    stateAssets,
  };
}

// ============================================================
// LIGHTWEIGHT WEB AUDIO SYNTHESIZER (ZERO EXTERNAL ASSET LOAD)
// ============================================================

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function playPetSound(
  event: PetSoundEvent,
  config: Pick<
    PetSystemConfig,
    | 'soundEnabled'
    | 'soundVolume'
    | 'soundOnTap'
    | 'soundOnFeed'
    | 'soundOnPlay'
    | 'soundOnJump'
    | 'soundOnSleep'
    | 'soundOnLevelUp'
  >,
  forcePlay = false
): void {
  if (!forcePlay) {
    if (!config.soundEnabled) return;
    if (event === 'tap' && !config.soundOnTap) return;
    if (event === 'feed' && !config.soundOnFeed) return;
    if (event === 'play' && !config.soundOnPlay) return;
    if (event === 'jump' && !config.soundOnJump) return;
    if (event === 'sleep' && !config.soundOnSleep) return;
    if (event === 'levelup' && !config.soundOnLevelUp) return;
    if (event === 'hug' && !config.soundOnTap) return;
  }

  const ctx = getAudioContext();
  if (!ctx) return;
  const vol = clamp(config.soundVolume ?? 0.45, 0.05, 1) * 0.14;
  const now = ctx.currentTime;

  const tone = (freqStart: number, freqEnd: number, startOffset: number, dur: number, type: OscillatorType = 'sine') => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now + startOffset);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + startOffset + dur);
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.linearRampToValueAtTime(vol, now + startOffset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + dur + 0.02);
  };

  try {
    if (event === 'tap') {
      tone(520, 780, 0, 0.11, 'sine');
    } else if (event === 'hug') {
      tone(440, 620, 0, 0.12, 'sine');
      tone(620, 880, 0.11, 0.16, 'triangle');
    } else if (event === 'feed') {
      tone(380, 480, 0, 0.07, 'triangle');
      tone(460, 580, 0.09, 0.07, 'triangle');
      tone(560, 720, 0.18, 0.11, 'sine');
    } else if (event === 'play') {
      tone(540, 880, 0, 0.09, 'sine');
      tone(660, 990, 0.1, 0.12, 'sine');
    } else if (event === 'jump') {
      tone(290, 720, 0, 0.16, 'sine');
    } else if (event === 'sleep') {
      tone(360, 220, 0, 0.28, 'sine');
      tone(290, 180, 0.24, 0.34, 'sine');
    } else if (event === 'levelup') {
      tone(523, 523, 0, 0.09, 'triangle');
      tone(659, 659, 0.09, 0.09, 'triangle');
      tone(784, 784, 0.18, 0.1, 'triangle');
      tone(1046, 1120, 0.28, 0.24, 'sine');
    }
  } catch {
    // Silent fallback if browser blocks autoplay audio
  }
}

export function triggerPetHaptic(enabled: boolean, pattern: number | number[] = 12): void {
  if (!enabled || typeof navigator === 'undefined') return;
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore
  }
}

// ============================================================
// THROTTLED USER STATS TRACKING (MAX 1 WRITE PER ~30 SECONDS)
// ============================================================

const pendingStatsDelta = new Map<
  string,
  {
    taps: number;
    drags: number;
    feed: number;
    play: number;
    nap: number;
    hug: number;
    species: VirtualPetSpecies;
    petName?: string;
    level: number;
    lastChatId?: string;
    displayName?: string;
    email?: string;
  }
>();
let statsFlushTimer: number | null = null;

export function recordPetInteractionStat(params: {
  uid: string;
  displayName?: string;
  email?: string;
  petName?: string;
  species: VirtualPetSpecies;
  level: number;
  chatId?: string;
  kind: 'tap' | 'drag' | 'feed' | 'play' | 'nap' | 'hug';
}): void {
  if (!params.uid || !auth.currentUser || auth.currentUser.uid !== params.uid) return;
  const cur = pendingStatsDelta.get(params.uid) || {
    taps: 0,
    drags: 0,
    feed: 0,
    play: 0,
    nap: 0,
    hug: 0,
    species: params.species,
    petName: params.petName,
    level: params.level,
    lastChatId: params.chatId,
    displayName: params.displayName,
    email: params.email,
  };
  cur.species = params.species;
  cur.level = params.level;
  if (params.petName) cur.petName = params.petName;
  if (params.chatId) cur.lastChatId = params.chatId;
  if (params.displayName) cur.displayName = params.displayName;
  if (params.email) cur.email = params.email;
  if (params.kind === 'tap') cur.taps += 1;
  else if (params.kind === 'drag') cur.drags += 1;
  else if (params.kind === 'feed') cur.feed += 1;
  else if (params.kind === 'play') cur.play += 1;
  else if (params.kind === 'nap') cur.nap += 1;
  else if (params.kind === 'hug') cur.hug += 1;
  pendingStatsDelta.set(params.uid, cur);

  if (!statsFlushTimer) {
    statsFlushTimer = window.setTimeout(() => {
      statsFlushTimer = null;
      void flushPendingPetStats();
    }, 25_000);
  }
}

export async function flushPendingPetStats(): Promise<void> {
  if (pendingStatsDelta.size === 0 || !auth.currentUser) return;
  const entries = Array.from(pendingStatsDelta.entries());
  pendingStatsDelta.clear();

  for (const [uid, delta] of entries) {
    if (uid !== auth.currentUser.uid) continue;
    try {
      const refDoc = doc(db, 'pet_user_stats', uid);
      const snap = await getDoc(refDoc);
      const prev = snap.exists() ? (snap.data() as Partial<PetUserStatsRecord>) : {};
      const tapsCount = Math.min(1000000, Number(prev.tapsCount || 0) + delta.taps);
      const dragsCount = Math.min(1000000, Number(prev.dragsCount || 0) + delta.drags);
      const feedCount = Math.min(1000000, Number(prev.feedCount || 0) + delta.feed);
      const playCount = Math.min(1000000, Number(prev.playCount || 0) + delta.play);
      const napCount = Math.min(1000000, Number(prev.napCount || 0) + delta.nap);
      const hugCount = Math.min(1000000, Number(prev.hugCount || 0) + delta.hug);
      const totalInteractions = Math.min(
        5000000,
        tapsCount + dragsCount + feedCount + playCount + napCount + hugCount
      );
      const now = Date.now();
      const payload: PetUserStatsRecord = {
        uid,
        displayName: (delta.displayName || prev.displayName || '').slice(0, 80),
        email: (delta.email || prev.email || '').slice(0, 120),
        petName: (delta.petName || prev.petName || 'Mochi').slice(0, 32),
        species: delta.species || prev.species || 'cat',
        level: Math.max(1, Number(delta.level || prev.level || 1)),
        tapsCount,
        dragsCount,
        feedCount,
        playCount,
        napCount,
        hugCount,
        totalInteractions,
        lastChatId: (delta.lastChatId || prev.lastChatId || '').slice(0, 128),
        lastActiveAtMs: now,
        updatedAtMs: now,
      };
      await setDoc(refDoc, payload);
    } catch {
      // Silently ignore stats failures so chat UX is never affected
    }
  }
}

// ============================================================
// ADMIN CRUD & ASSET MANAGEMENT
// ============================================================

export async function savePetSystemConfigAdmin(
  config: PetSystemConfig,
  opts?: { saveHistoryLabel?: string; publish?: boolean }
): Promise<PetSystemConfig> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin sign-in required.');

  const now = Date.now();
  const normalized = normalizePetSystemConfig(config);
  const next: PetSystemConfig = {
    ...normalized,
    version: opts?.publish ? normalized.version + 1 : normalized.version,
    publishedAtMs: opts?.publish ? now : normalized.publishedAtMs || now,
    updatedAtMs: now,
    updatedByUid: user.uid,
    updatedByEmail: user.email || '',
  };

  await setDoc(doc(db, PET_CONFIG_DOC_PATH[0], PET_CONFIG_DOC_PATH[1]), next);
  configMemoryCache = next;
  setCachedPetSystemConfig(next);
  configListeners.forEach((cb) => cb(next));

  if (opts?.saveHistoryLabel) {
    const historyId = `v${next.version}_${now}`;
    const entry: PetConfigHistoryEntry = {
      id: historyId,
      version: next.version,
      label: opts.saveHistoryLabel.slice(0, 120),
      configSnapshot: next,
      savedByUid: user.uid,
      savedByEmail: user.email || '',
      createdAtMs: now,
    };
    try {
      await setDoc(doc(db, 'pet_config_history', historyId), entry);
    } catch (err) {
      console.warn('[PetAdmin] History snapshot skipped:', err);
    }
  }

  return next;
}

export async function fetchPetConfigHistoryAdmin(): Promise<PetConfigHistoryEntry[]> {
  const q = query(collection(db, 'pet_config_history'), orderBy('createdAtMs', 'desc'), limit(20));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as PetConfigHistoryEntry);
}

export async function fetchAllUserPetOverridesAdmin(): Promise<UserPetOverride[]> {
  const snap = await getDocs(query(collection(db, 'user_pet_overrides'), limit(300)));
  return snap.docs.map((d) => d.data() as UserPetOverride);
}

export async function saveUserPetOverrideAdmin(override: UserPetOverride): Promise<void> {
  const adminUid = auth.currentUser?.uid;
  if (!adminUid) throw new Error('Admin sign-in required.');
  const cleanId = override.uid.trim();
  if (!cleanId) throw new Error('User UID is required.');
  await setDoc(doc(db, 'user_pet_overrides', cleanId), {
    ...override,
    uid: cleanId,
    updatedAtMs: Date.now(),
    updatedByUid: adminUid,
  });
}

export async function deleteUserPetOverrideAdmin(uid: string): Promise<void> {
  await deleteDoc(doc(db, 'user_pet_overrides', uid));
}

export async function fetchAllPetUserStatsAdmin(): Promise<PetUserStatsRecord[]> {
  const q = query(collection(db, 'pet_user_stats'), orderBy('totalInteractions', 'desc'), limit(250));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as PetUserStatsRecord);
}

export async function resetUserPetStatsAdmin(uid: string): Promise<void> {
  await deleteDoc(doc(db, 'pet_user_stats', uid));
}

export async function fetchPetAssetsAdmin(): Promise<PetAssetRecord[]> {
  const q = query(collection(db, 'pet_assets'), orderBy('createdAtMs', 'desc'), limit(150));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as PetAssetRecord);
}

function detectAssetKind(file: File): PetAssetKind {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (mime.includes('gif') || ext === 'gif') return 'gif';
  if (mime.includes('svg') || ext === 'svg') return 'svg';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'webm'].includes(ext)) return 'audio';
  if (mime.includes('json') || ext === 'json') return 'lottie_json';
  return 'image';
}

export async function uploadPetAssetAdmin(params: {
  file: File;
  displayName?: string;
  speciesTag?: VirtualPetSpecies | 'all';
  stateTag?: PetAnimationState | 'default';
  spriteColumns?: number;
  spriteFrames?: number;
  spriteFps?: number;
  kindOverride?: PetAssetKind;
  onProgress?: (pct: number) => void;
}): Promise<PetAssetRecord> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin sign-in required.');

  const { file } = params;
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Asset file must be 15 MB or smaller.');
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const assetId = `pet_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const storagePath = `pet_assets/${user.uid}/${assetId}_${safeName}`;
  const kind = params.kindOverride || detectAssetKind(file);
  let url = '';
  let provider: 'firebase' | 'r2' = 'firebase';

  // Primary: Firebase Storage uploadBytesResumable
  try {
    const storageRef = ref(storage, storagePath);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
    });
    await new Promise<void>((resolve, reject) => {
      task.on(
        'state_changed',
        (snap) => {
          if (snap.totalBytes > 0) {
            params.onProgress?.(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
          }
        },
        reject,
        () => resolve()
      );
    });
    url = await getDownloadURL(storageRef);
  } catch (storageErr) {
    // Graceful fallback: existing Hybrid R2 storage if configured
    const r2Result = await tryHybridR2Upload({
      mediaType: kind === 'audio' ? 'voice' : 'avatars',
      file,
      fileName: `${assetId}_${safeName}`,
      mimeType: file.type || 'application/octet-stream',
      onProgress: params.onProgress,
    });
    if (!r2Result) {
      throw new Error(
        storageErr instanceof Error
          ? `Upload failed (${storageErr.message}). Check Firebase Storage or R2 configuration.`
          : 'Upload failed. Check storage permissions.'
      );
    }
    url = r2Result.url;
    provider = 'r2';
  }

  const record: PetAssetRecord = {
    id: assetId,
    name: (params.displayName || file.name).trim().slice(0, 80),
    kind,
    url,
    storagePath,
    provider,
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    speciesTag: params.speciesTag || 'all',
    stateTag: params.stateTag || 'default',
    spriteColumns: params.spriteColumns,
    spriteFrames: params.spriteFrames,
    spriteFps: params.spriteFps,
    uploadedByUid: user.uid,
    uploadedByEmail: user.email || '',
    createdAtMs: Date.now(),
  };

  await setDoc(doc(db, 'pet_assets', assetId), record);
  return record;
}

export async function addExternalPetAssetAdmin(params: {
  name: string;
  url: string;
  kind: PetAssetKind;
  speciesTag?: VirtualPetSpecies | 'all';
  stateTag?: PetAnimationState | 'default';
  spriteColumns?: number;
  spriteFrames?: number;
  spriteFps?: number;
}): Promise<PetAssetRecord> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin sign-in required.');
  const cleanUrl = params.url.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Asset URL must start with https:// or http://');
  }
  const assetId = `pet_ext_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: PetAssetRecord = {
    id: assetId,
    name: params.name.trim().slice(0, 80) || 'External Pet Asset',
    kind: params.kind,
    url: cleanUrl,
    storagePath: '',
    provider: 'external',
    mimeType: params.kind === 'svg' ? 'image/svg+xml' : params.kind === 'gif' ? 'image/gif' : 'image/png',
    sizeBytes: 0,
    speciesTag: params.speciesTag || 'all',
    stateTag: params.stateTag || 'default',
    spriteColumns: params.spriteColumns,
    spriteFrames: params.spriteFrames,
    spriteFps: params.spriteFps,
    uploadedByUid: user.uid,
    uploadedByEmail: user.email || '',
    createdAtMs: Date.now(),
  };
  await setDoc(doc(db, 'pet_assets', assetId), record);
  return record;
}

export async function deletePetAssetAdmin(asset: PetAssetRecord): Promise<void> {
  if (asset.provider === 'firebase' && asset.storagePath) {
    try {
      await deleteObject(ref(storage, asset.storagePath));
    } catch {
      // File may already be deleted; still clean metadata record
    }
  }
  await deleteDoc(doc(db, 'pet_assets', asset.id));
}
