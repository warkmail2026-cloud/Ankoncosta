import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import { GoogleGenAI } from '@google/genai';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { enforceAndRecordAiQuota, isAuthorizedAdmin } from './serverBilling.ts';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import {
  creditGameXpReward,
  debitBankForPetPurchase,
  getAccountXpSummaryServer,
  spendAccountXpAtomicServer,
} from './serverBank.ts';
import {
  awardBonusPetXpServer,
  getServerPetSystemConfig,
  getUserPetXpProfileServer,
  listAllPetXpAdminSnapshot,
  setExactUserPetXpServer,
} from './serverPetXp.ts';
import {
  computeAbilityEffectValue,
  DEFAULT_PET_UNIVERSE_CONFIG,
  DEFAULT_RACE_ADMIN_CONFIG,
  getMergedAccessoriesCatalog,
  getMergedGiftCatalog,
  getMergedHouseCatalog,
  getMergedMiniGameDefs,
  getMergedMissionsCatalog,
  getMergedPersonalities,
  getMergedPetCatalog,
  getMergedMysteryBoxes,
  getMergedMysteryTiers,
  getResolvedAbilitiesForPet,
  pickDeterministicSpeechLine,
} from './src/services/petUniverseCatalog.ts';
import {
  computePetLevelState,
  getEvolutionStageForLevel,
  getPetDateKey,
  getTotalXpRequiredForLevel,
} from './src/services/petXpEngine.ts';
import type {
  OwnedPetInstance,
  PetAdminAuditLogEntry,
  PetEvolutionStageId,
  PetMiniGameId,
  PetMiniGameScoreRecord,
  PetMysteryBoxHistoryEntry,
  PetMysteryRewardTier,
  PetPersonalityId,
  PetPurchaseHistoryEntry,
  PetRaceFormat,
  PetRaceRoomRecord,
  PetSpeechLanguage,
  PetSystemConfig,
  PetUniverseConfig,
  PetUniverseUserProfile,
} from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const UNIVERSE_STORE_FILE = getServerDataFilePath('.pet-universe-store.json', __dirname);

interface PetUniverseServerStore {
  profiles: Record<string, PetUniverseUserProfile>;
  miniGameScores: PetMiniGameScoreRecord[];
  mysteryHistory: PetMysteryBoxHistoryEntry[];
  raceHistory: PetRaceRoomRecord[];
  auditLogs: PetAdminAuditLogEntry[];
  abilityUseCounts: Record<string, number>;
  abilityUpgradeCounts: Record<string, number>;
  totalStoreXpSpent: number;
  updatedAtMs: number;
}

const DEFAULT_STORE: PetUniverseServerStore = {
  profiles: {},
  miniGameScores: [],
  mysteryHistory: [],
  raceHistory: [],
  auditLogs: [],
  abilityUseCounts: {},
  abilityUpgradeCounts: {},
  totalStoreXpSpent: 0,
  updatedAtMs: 0,
};

let storeCache: PetUniverseServerStore | null = null;

function loadUniverseStore(): PetUniverseServerStore {
  if (storeCache) return storeCache;
  try {
    if (fs.existsSync(UNIVERSE_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(UNIVERSE_STORE_FILE, 'utf8')) as Partial<PetUniverseServerStore>;
      storeCache = {
        profiles: parsed.profiles && typeof parsed.profiles === 'object' ? parsed.profiles : {},
        miniGameScores: Array.isArray(parsed.miniGameScores) ? parsed.miniGameScores.slice(0, 600) : [],
        mysteryHistory: Array.isArray(parsed.mysteryHistory) ? parsed.mysteryHistory.slice(0, 500) : [],
        raceHistory: Array.isArray(parsed.raceHistory) ? parsed.raceHistory.slice(0, 300) : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs.slice(0, 500) : [],
        abilityUseCounts: parsed.abilityUseCounts && typeof parsed.abilityUseCounts === 'object' ? parsed.abilityUseCounts : {},
        abilityUpgradeCounts: parsed.abilityUpgradeCounts && typeof parsed.abilityUpgradeCounts === 'object' ? parsed.abilityUpgradeCounts : {},
        totalStoreXpSpent: Number(parsed.totalStoreXpSpent || 0),
        updatedAtMs: Number(parsed.updatedAtMs || 0),
      };
      return storeCache;
    }
  } catch {
    // Fallback below
  }
  storeCache = {
    ...DEFAULT_STORE,
    profiles: {},
    miniGameScores: [],
    mysteryHistory: [],
    raceHistory: [],
    auditLogs: [],
    abilityUseCounts: {},
    abilityUpgradeCounts: {},
  };
  return storeCache;
}

function saveUniverseStore(store: PetUniverseServerStore): void {
  store.miniGameScores = store.miniGameScores.slice(0, 600);
  store.mysteryHistory = store.mysteryHistory.slice(0, 500);
  store.raceHistory = store.raceHistory.slice(0, 300);
  store.auditLogs = store.auditLogs.slice(0, 500);
  store.updatedAtMs = Date.now();
  storeCache = store;
  try {
    const tmp = `${UNIVERSE_STORE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, UNIVERSE_STORE_FILE);
  } catch {
    // ignore ephemeral disk errors
  }
}

const uidQueues = new Map<string, Promise<unknown>>();
function runUidSerialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = uidQueues.get(key) || Promise.resolve();
  const next = prev.then(task, task);
  uidQueues.set(key, next.catch(() => {}));
  return next;
}

function extractBearerToken(header: unknown): string {
  if (typeof header !== 'string') return '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m?.[1]?.trim() || '';
}

function getFirestoreDocsBaseUrl(): string | null {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents`;
}

function fromFsValue(val: Record<string, unknown> | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return String(val.stringValue ?? '');
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const arr = (val.arrayValue as { values?: Array<Record<string, unknown>> })?.values || [];
    return arr.map((v) => fromFsValue(v));
  }
  if ('mapValue' in val) {
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) out[k] = fromFsValue(v);
    return out;
  }
  return undefined;
}

function toFsValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map((i) => toFsValue(i)) } };
  if (typeof val === 'object') {
    const fields: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function fetchFsDocRest(docPath: string, userToken?: string): Promise<Record<string, unknown> | null> {
  const baseUrl = getFirestoreDocsBaseUrl();
  if (!baseUrl) return null;
  const tok = userToken || (await getOptionalServiceAccountAccessToken().catch(() => ''));
  if (!tok) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const encoded = docPath.split('/').map((s) => encodeURIComponent(s)).join('/');
    const res = await fetch(`${baseUrl}/${encoded}`, {
      headers: { Authorization: `Bearer ${tok}` },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    if (!json.fields) return null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(json.fields)) out[k] = fromFsValue(v);
    return out;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function writeFsDocRest(
  docPath: string,
  data: Record<string, unknown>,
  userToken?: string
): Promise<boolean> {
  const baseUrl = getFirestoreDocsBaseUrl();
  if (!baseUrl) return false;
  const tok = userToken || (await getOptionalServiceAccountAccessToken().catch(() => ''));
  if (!tok) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const fields: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    const encoded = docPath.split('/').map((s) => encodeURIComponent(s)).join('/');
    const res = await fetch(`${baseUrl}/${encoded}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tok}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function getCurrentWeekKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const start = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const dayDiff = Math.floor((nowMs - start.getTime()) / 86_400_000);
  const week = Math.ceil((dayDiff + start.getUTCDay() + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function buildStarterUniverseProfile(uid: string, displayName?: string): PetUniverseUserProfile {
  const now = Date.now();
  const today = getPetDateKey(now);
  const starterId = `pet_${uid.slice(0, 6)}_starter`;
  const starterAbilities = getResolvedAbilitiesForPet('cat_mochi').map((a) => a.id);
  const starter: OwnedPetInstance = {
    instanceId: starterId,
    catalogId: 'cat_mochi',
    species: 'cat',
    nickname: 'Mochi',
    rarity: 'Common',
    personality: 'friendly',
    acquiredAtMs: now,
    acquiredVia: 'starter',
    unlockedAbilityIds: starterAbilities.slice(0, 1),
    abilityUpgradeLevels: { [starterAbilities[0] || 'cat_mochi_passive']: 1 },
    abilityCooldowns: {},
    activeBuffsUntilMs: {},
    careHappiness: 88,
    careHunger: 84,
    careEnergy: 90,
    equippedSlots: {},
  };
  return {
    uid,
    displayName: (displayName || 'Friend').slice(0, 60),
    equippedPetId: starterId,
    ownedPets: [starter],
    ownedAccessoryIds: [],
    ownedHouseItemIds: ['furn_table', 'plant_monstera'],
    claimedLevelRewards: [],
    claimedMissions: [],
    missionCounters: {},
    careCooldowns: {},
    careLogs: [],
    purchaseHistory: [],
    evolutionHistory: [],
    cameraPrefs: {
      zoom: 1,
      sizePx: 68,
      posX: 84,
      posY: 78,
      fullscreenDefault: false,
      animationSpeed: 1,
      dragSensitivity: 1,
      pinchZoomEnabled: true,
      doubleTapZoomEnabled: true,
    },
    speechEnabled: true,
    speechLanguage: 'mixed',
    speechFrequencySec: 18,
    activePersonality: 'friendly',
    aiDialogueEnabled: true,
    aiCallsToday: 0,
    aiCallsDateKey: today,
    housePrivacy: 'friends',
    mysteryBoxesOpenedToday: 0,
    mysteryBoxDateKey: today,
    miniGamesPlayedToday: 0,
    miniGameDateKey: today,
    racesPlayedToday: 0,
    raceDateKey: today,
    giftsSentToday: 0,
    giftDateKey: today,
    updatedAtMs: now,
  };
}

async function getOrHydrateUserProfile(
  store: PetUniverseServerStore,
  uid: string,
  displayName?: string,
  userToken?: string
): Promise<PetUniverseUserProfile> {
  const local = store.profiles[uid];
  const fsDoc = userToken ? await fetchFsDocRest(`pet_universe_profiles/${uid}`, userToken) : null;
  const fsTyped = fsDoc && typeof fsDoc.uid === 'string' ? (fsDoc as unknown as PetUniverseUserProfile) : null;

  let resolved: PetUniverseUserProfile;
  if (local && fsTyped) {
    resolved = (fsTyped.updatedAtMs || 0) > (local.updatedAtMs || 0) ? fsTyped : local;
  } else if (fsTyped) {
    resolved = fsTyped;
  } else if (local) {
    resolved = local;
  } else {
    resolved = buildStarterUniverseProfile(uid, displayName);
  }

  if (!Array.isArray(resolved.ownedPets) || resolved.ownedPets.length === 0) {
    const fallback = buildStarterUniverseProfile(uid, displayName || resolved.displayName);
    resolved = {
      ...fallback,
      ...resolved,
      ownedPets: fallback.ownedPets,
      equippedPetId: resolved.equippedPetId || fallback.equippedPetId,
    };
  }
  store.profiles[uid] = resolved;
  return resolved;
}

function getEffectiveUniverseConfig(sysCfg: PetSystemConfig): PetUniverseConfig {
  return {
    ...DEFAULT_PET_UNIVERSE_CONFIG,
    ...(sysCfg.universeConfig || {}),
  };
}

function assertNotFrozenOrSuspended(uCfg: PetUniverseConfig, profile: PetUniverseUserProfile): void {
  if (uCfg.globalMaintenanceMode) {
    throw new Error(uCfg.maintenanceMessage || 'Pet Universe is currently in maintenance mode.');
  }
  if (uCfg.emergencyFreeze) {
    throw new Error('Pet Universe actions are temporarily paused by Admin emergency freeze.');
  }
  if (profile.suspended) {
    throw new Error(profile.suspendedReason || 'Your Pet Universe access is currently suspended by Admin.');
  }
}

function bumpMissionCounter(profile: PetUniverseUserProfile, metric: string, nowMs = Date.now()): void {
  const todayKey = getPetDateKey(nowMs);
  const weekKey = getCurrentWeekKey(nowMs);
  const prev = { ...(profile.missionCounters || {}) };
  const dailyKey = `daily_${todayKey}_${metric}`;
  const weeklyKey = `weekly_${weekKey}_${metric}`;
  prev[dailyKey] = (prev[dailyKey] || 0) + 1;
  prev[weeklyKey] = (prev[weeklyKey] || 0) + 1;
  if (['feed', 'play', 'hug', 'sleep'].includes(metric)) {
    const anyD = `daily_${todayKey}_care_any`;
    const anyW = `weekly_${weekKey}_care_any`;
    prev[anyD] = (prev[anyD] || 0) + 1;
    prev[anyW] = (prev[anyW] || 0) + 1;
  }
  // Keep only recent keys to bound document size
  const keys = Object.keys(prev);
  if (keys.length > 40) {
    for (const k of keys.slice(0, keys.length - 30)) {
      if (!k.includes(todayKey) && !k.includes(weekKey)) delete prev[k];
    }
  }
  profile.missionCounters = prev;
}

function recordAudit(
  store: PetUniverseServerStore,
  entry: Omit<PetAdminAuditLogEntry, 'id' | 'createdAtMs'>
): PetAdminAuditLogEntry {
  const item: PetAdminAuditLogEntry = {
    id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    ...entry,
    createdAtMs: Date.now(),
  };
  store.auditLogs.unshift(item);
  store.auditLogs = store.auditLogs.slice(0, 500);
  return item;
}

function computeActiveAbilityBonusPct(
  pet: OwnedPetInstance | undefined,
  petLevel: number,
  uCfg: PetUniverseConfig,
  kind: 'pet_xp_bonus_pct' | 'mini_game_bonus_pct' | 'race_speed_boost' | 'care_mood_boost' | 'mystery_luck_boost' | 'friendship_xp_bonus'
): number {
  if (!pet || uCfg.abilitiesSystemEnabled === false) return 0;
  const abilities = getResolvedAbilitiesForPet(pet.catalogId, uCfg);
  const now = Date.now();
  const lockedSet = new Set(pet.lockedAbilityIds || []);
  const unlockedSet = new Set(pet.unlockedAbilityIds || []);
  let total = 0;

  for (const ab of abilities) {
    if (!ab.enabled || lockedSet.has(ab.id)) continue;
    if (ab.effectConfig?.kind !== kind) continue;
    const isUnlocked = petLevel >= ab.unlockLevel || unlockedSet.has(ab.id);
    if (!isUnlocked) continue;
    const activeUntil = pet.activeBuffsUntilMs?.[ab.id] || 0;
    const activeNow = ab.abilityType === 'passive' || ab.abilityType === 'evolution' || activeUntil > now;
    if (!activeNow) continue;
    const upLv = pet.abilityUpgradeLevels?.[ab.id] || 1;
    total += computeAbilityEffectValue(ab, upLv, uCfg.maxGlobalAbilityBonusPct || 45);
  }
  return Math.min(uCfg.maxGlobalAbilityBonusPct || 45, Math.round(total * 10) / 10);
}

const VALID_PERSONALITIES = new Set<string>([
  'funny',
  'friendly',
  'smart',
  'lazy',
  'naughty',
  'shy',
  'energetic',
  'caring',
  'adventurous',
  'playful',
]);
const VALID_LANGUAGES = new Set<PetSpeechLanguage>(['bn', 'banglish', 'en', 'mixed']);
const STAGE_ORDER: PetEvolutionStageId[] = ['baby', 'growing', 'advanced', 'elite', 'teen', 'adult', 'legendary'];

const GAME_BOUNDS: Record<PetMiniGameId, { maxScore: number; minDurationSec: number; maxCoins: number }> = {
  memory_match: { maxScore: 5000, minDurationSec: 4, maxCoins: 35 },
  pet_catch: { maxScore: 4000, minDurationSec: 5, maxCoins: 40 },
  pet_puzzle: { maxScore: 6000, minDurationSec: 3, maxCoins: 45 },
  pet_jump: { maxScore: 5000, minDurationSec: 3, maxCoins: 40 },
  pet_ball: { maxScore: 4500, minDurationSec: 4, maxCoins: 35 },
  pet_feeding: { maxScore: 4000, minDurationSec: 4, maxCoins: 40 },
};

const lastAiDialogueByUid = new Map<string, number>();

export function registerPetUniverseRoutes(app: express.Application): void {
  // =========================================================================
  // 1. LIVE ACCOUNT XP & PROFILE BOOTSTRAP
  // =========================================================================
  app.get('/api/pet-universe/account-xp', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const xpSummary = await getAccountXpSummaryServer({
        uid: authUser.uid,
        displayName: authUser.email?.split('@')[0],
        email: authUser.email,
        idToken: token,
      });
      res.json({ ok: true, ...xpSummary });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to load Account XP.' });
    }
  });

  app.get('/api/pet-universe/profile', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const data = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        saveUniverseStore(store);
        const xpSummary = await getAccountXpSummaryServer({
          uid: authUser.uid,
          displayName: profile.displayName,
          email: authUser.email,
          idToken: token,
        });
        const { profile: petXpProfile } = getUserPetXpProfileServer(authUser.uid);
        return { profile, xpSummary, petXpProfile };
      });
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to load Pet Universe profile.' });
    }
  });

  // =========================================================================
  // 2. XP-ONLY ATOMIC PET STORE PURCHASE
  // =========================================================================
  app.post('/api/pet-universe/store/purchase-pet', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as {
        catalogId?: string;
        customNickname?: string;
        equipNow?: boolean;
        idempotencyKey?: string;
      };
      const catalogId = String(body.catalogId || '').trim();
      if (!catalogId) {
        res.status(400).json({ ok: false, error: 'Missing pet catalogId.' });
        return;
      }

      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      if (!uCfg.petShopEnabled || !uCfg.allowXpPetPurchase) {
        res.status(403).json({ ok: false, error: 'The XP Pet Store is currently disabled by Admin.' });
        return;
      }
      if (uCfg.storePurchasesPaused) {
        res.status(403).json({ ok: false, error: 'Pet Store purchases are temporarily paused by Admin.' });
        return;
      }

      const result = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const catalog = getMergedPetCatalog(uCfg, true);
        const item = catalog.find((p) => p.id === catalogId);
        if (!item || item.enabled === false) {
          throw new Error('This Pet is currently unavailable in the Pet Store.');
        }
        if (item.releasePaused) {
          throw new Error(`${item.name} is temporarily paused by Admin.`);
        }
        const now = Date.now();
        if (item.scheduledReleaseAtMs && item.scheduledReleaseAtMs > now) {
          throw new Error(
            `${item.name} releases on ${new Date(item.scheduledReleaseAtMs).toLocaleDateString()}.`
          );
        }

        const ownedCountForCatalog = profile.ownedPets.filter((p) => p.catalogId === catalogId).length;
        const multiAllowed = Boolean(uCfg.allowMultiplePetOwnership || item.allowMultipleOwnership);
        const maxForPet = multiAllowed ? Math.max(1, item.purchaseLimitPerUser || 5) : 1;
        if (ownedCountForCatalog >= maxForPet) {
          throw new Error(
            multiAllowed
              ? `Purchase limit reached (${maxForPet} max per user for ${item.name}).`
              : `You already own ${item.name}! Duplicate adoption is disabled.`
          );
        }
        const maxTotalOwned = Math.max(1, uCfg.maxOwnedPetsPerUser || 24);
        if (profile.ownedPets.length >= maxTotalOwned) {
          throw new Error(`Pet Sanctuary capacity reached (${maxTotalOwned} pets maximum).`);
        }

        const xpSummary = await getAccountXpSummaryServer({
          uid: authUser.uid,
          displayName: profile.displayName,
          email: authUser.email,
          idToken: token,
        });
        const { profile: petXpProfile } = getUserPetXpProfileServer(authUser.uid);
        const effectiveUserLevel = Math.max(xpSummary.level || 1, petXpProfile.level || 1);
        const reqLevel = Math.max(1, item.requiredUserLevel || 1);
        if (effectiveUserLevel < reqLevel) {
          throw new Error(`Requires User/Pet Level ${reqLevel} (current: Lv.${effectiveUserLevel}).`);
        }

        const priceXp = Math.max(0, Math.round(item.priceXp ?? item.priceCoins ?? 0));
        const spendRes = await spendAccountXpAtomicServer({
          uid: authUser.uid,
          displayName: profile.displayName,
          email: authUser.email,
          idToken: token,
          xpAmount: priceXp,
          description: `Adopted ${item.name} (${item.rarity}) in Pet Store`,
          counterparty: 'NEXUS Pet Store',
          referenceId: catalogId,
          idempotencyKey: body.idempotencyKey,
        });

        const resolvedAbilities = getResolvedAbilitiesForPet(item.id, uCfg);
        const petLevelForUnlock = Math.max(1, petXpProfile.level || 1);
        const unlockedAbilityIds = resolvedAbilities
          .filter((ab) => petLevelForUnlock >= ab.unlockLevel)
          .map((ab) => ab.id);
        const abilityUpgradeLevels: Record<string, number> = {};
        for (const ab of resolvedAbilities) {
          abilityUpgradeLevels[ab.id] = 1;
        }

        const instanceId = `pet_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
        const newPet: OwnedPetInstance = {
          instanceId,
          catalogId: item.id,
          species: item.species,
          nickname: String(body.customNickname || item.name).trim().slice(0, 28) || item.name,
          rarity: item.rarity,
          personality: item.defaultPersonality,
          acquiredAtMs: now,
          acquiredVia: 'shop_xp',
          imageUrl: item.imageUrl,
          serialCode: `NX-${item.species.slice(0, 3).toUpperCase()}-${String(1000 + crypto.randomInt(0, 8999))}`,
          specialAbility: item.specialAbility,
          editionLabel: item.editionLabel,
          unlockedAbilityIds,
          abilityUpgradeLevels,
          abilityCooldowns: {},
          activeBuffsUntilMs: {},
          careHappiness: 95,
          careHunger: 90,
          careEnergy: 95,
          equippedSlots: {},
        };

        const purchaseEntry: PetPurchaseHistoryEntry = {
          id: `pur_${now.toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
          kind: 'pet',
          itemId: item.id,
          itemName: item.name,
          costCoins: 0,
          costXp: priceXp,
          paymentMethod: 'xp',
          purchasedAtMs: now,
        };

        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          equippedPetId: body.equipNow !== false ? instanceId : profile.equippedPetId,
          ownedPets: [...profile.ownedPets, newPet],
          purchaseHistory: [purchaseEntry, ...(profile.purchaseHistory || [])].slice(0, 120),
          updatedAtMs: now,
        };

        store.profiles[authUser.uid] = updatedProfile;
        store.totalStoreXpSpent += priceXp;
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${authUser.uid}`,
          updatedProfile as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return {
          profile: updatedProfile,
          adoptedPet: newPet,
          purchase: purchaseEntry,
          xpRemaining: spendRes.xpRemaining,
          xpSpent: priceXp,
        };
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Pet Store purchase failed.' });
    }
  });

  // =========================================================================
  // 2B. NEXUS BANK CARD ATOMIC PET STORE PURCHASE
  // =========================================================================
  app.post('/api/pet-universe/store/purchase-pet-bank-card', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as {
        catalogId?: string;
        customNickname?: string;
        equipNow?: boolean;
      };
      const catalogId = String(body.catalogId || '').trim();
      if (!catalogId) {
        res.status(400).json({ ok: false, error: 'Missing pet catalogId.' });
        return;
      }

      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      if (!uCfg.petShopEnabled) {
        res.status(403).json({ ok: false, error: 'The Pet Store is currently disabled by Admin.' });
        return;
      }
      if (uCfg.storePurchasesPaused) {
        res.status(403).json({ ok: false, error: 'Pet Store purchases are temporarily paused by Admin.' });
        return;
      }

      const result = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const catalog = getMergedPetCatalog(uCfg, true);
        const item = catalog.find((p) => p.id === catalogId);
        if (!item || item.enabled === false) {
          throw new Error('This Pet is currently unavailable in the Pet Store.');
        }

        const ownedCountForCatalog = profile.ownedPets.filter((p) => p.catalogId === catalogId).length;
        const multiAllowed = Boolean(uCfg.allowMultiplePetOwnership || item.allowMultipleOwnership);
        const maxForPet = multiAllowed ? Math.max(1, item.purchaseLimitPerUser || 5) : 1;
        if (ownedCountForCatalog >= maxForPet) {
          throw new Error(
            multiAllowed
              ? `Purchase limit reached (${maxForPet} max per user for ${item.name}).`
              : `You already own ${item.name}! Duplicate adoption is disabled.`
          );
        }

        const amountCredits = Math.max(1, Math.round(item.priceCoins || item.priceXp || 100));

        const bankRes = await debitBankForPetPurchase({
          uid: authUser.uid,
          email: authUser.email || '',
          displayName: profile.displayName,
          idToken: token,
          amountCredits,
          petName: item.name,
          referenceId: catalogId,
        });

        const resolvedAbilities = getResolvedAbilitiesForPet(item.id, uCfg);
        const instanceId = `pet_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
        const newPet: OwnedPetInstance = {
          instanceId,
          catalogId: item.id,
          species: item.species,
          nickname: String(body.customNickname || item.name).trim().slice(0, 28) || item.name,
          rarity: item.rarity,
          personality: item.defaultPersonality,
          acquiredAtMs: Date.now(),
          acquiredVia: 'shop_coins',
          imageUrl: item.imageUrl,
          serialCode: `NX-${item.species.slice(0, 3).toUpperCase()}-${String(1000 + crypto.randomInt(0, 8999))}`,
          specialAbility: item.specialAbility,
          editionLabel: item.editionLabel,
          unlockedAbilityIds: resolvedAbilities.map((a) => a.id).slice(0, 1),
          abilityUpgradeLevels: {},
          abilityCooldowns: {},
          activeBuffsUntilMs: {},
          careHappiness: 95,
          careHunger: 90,
          careEnergy: 95,
          equippedSlots: {},
        };

        const purchaseEntry: PetPurchaseHistoryEntry = {
          id: `pur_card_${Date.now().toString(36)}`,
          kind: 'pet',
          itemId: item.id,
          itemName: item.name,
          costCoins: amountCredits,
          costXp: 0,
          paymentMethod: 'bank_card',
          purchasedAtMs: Date.now(),
        };

        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          equippedPetId: body.equipNow !== false ? instanceId : profile.equippedPetId,
          ownedPets: [...profile.ownedPets, newPet],
          purchaseHistory: [purchaseEntry, ...(profile.purchaseHistory || [])].slice(0, 120),
          updatedAtMs: Date.now(),
        };

        store.profiles[authUser.uid] = updatedProfile;
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${authUser.uid}`,
          updatedProfile as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return {
          profile: updatedProfile,
          adoptedPet: newPet,
          purchase: purchaseEntry,
          bankAccount: bankRes.account,
        };
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Bank Card pet purchase failed.' });
    }
  });

  // =========================================================================
  // 3. SHOP ITEMS (FASHION ACCESSORIES, HOUSE DECOR, EVOLUTION, GIFTS) VIA ACCOUNT XP
  // =========================================================================
  app.post('/api/pet-universe/store/purchase-item', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as {
        kind?: 'accessory' | 'house_item';
        itemId?: string;
        idempotencyKey?: string;
      };
      const kind = body.kind;
      const itemId = String(body.itemId || '').trim();
      if (!kind || !itemId) {
        res.status(400).json({ ok: false, error: 'Invalid purchase request.' });
        return;
      }

      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);

      const out = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const now = Date.now();
        let itemName = '';
        let priceXp = 0;

        if (kind === 'accessory') {
          if (!uCfg.accessoriesShopEnabled) throw new Error('Pet Fashion shop is disabled by Admin.');
          const item = getMergedAccessoriesCatalog(uCfg).find((a) => a.id === itemId);
          if (!item) throw new Error('Accessory not found or disabled.');
          if (profile.ownedAccessoryIds.includes(itemId)) {
            throw new Error(`You already own ${item.name}!`);
          }
          const { profile: petXp } = getUserPetXpProfileServer(authUser.uid);
          if ((petXp.level || 1) < (item.minLevel || 1)) {
            throw new Error(`Requires Pet Level ${item.minLevel} to unlock ${item.name}.`);
          }
          itemName = item.name;
          priceXp = Math.max(0, Math.round(item.priceXp ?? item.priceCoins ?? 0));
        } else {
          if (!uCfg.petHouseEnabled) throw new Error('Pet House store is disabled by Admin.');
          const item = getMergedHouseCatalog(uCfg).find((h) => h.id === itemId);
          if (!item) throw new Error('Decor item not found or disabled.');
          if (profile.ownedHouseItemIds.includes(itemId)) {
            throw new Error(`You already own ${item.name}!`);
          }
          itemName = item.name;
          priceXp = Math.max(0, Math.round(item.priceXp ?? item.priceCoins ?? 0));
        }

        const spendRes = await spendAccountXpAtomicServer({
          uid: authUser.uid,
          displayName: profile.displayName,
          email: authUser.email,
          idToken: token,
          xpAmount: priceXp,
          description: `Purchased ${itemName} in Pet ${kind === 'accessory' ? 'Fashion' : 'House'}`,
          counterparty: 'NEXUS Pet Store',
          referenceId: itemId,
          idempotencyKey: body.idempotencyKey,
        });

        const purchaseEntry: PetPurchaseHistoryEntry = {
          id: `pur_${now.toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
          kind,
          itemId,
          itemName,
          costCoins: 0,
          costXp: priceXp,
          paymentMethod: 'xp',
          purchasedAtMs: now,
        };

        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          ownedAccessoryIds:
            kind === 'accessory'
              ? Array.from(new Set([...profile.ownedAccessoryIds, itemId]))
              : profile.ownedAccessoryIds,
          ownedHouseItemIds:
            kind === 'house_item'
              ? Array.from(new Set([...profile.ownedHouseItemIds, itemId]))
              : profile.ownedHouseItemIds,
          purchaseHistory: [purchaseEntry, ...(profile.purchaseHistory || [])].slice(0, 120),
          updatedAtMs: now,
        };

        store.profiles[authUser.uid] = updatedProfile;
        store.totalStoreXpSpent += priceXp;
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${authUser.uid}`,
          updatedProfile as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return { profile: updatedProfile, xpRemaining: spendRes.xpRemaining, purchase: purchaseEntry };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Item purchase failed.' });
    }
  });

  // =========================================================================
  // 4. UNIQUE 5-TIER ABILITY SYSTEM (ACTIVATE & UPGRADE)
  // =========================================================================
  app.post('/api/pet-universe/abilities/activate', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as { petInstanceId?: string; abilityId?: string };
      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      if (uCfg.abilitiesSystemEnabled === false) {
        res.status(403).json({ ok: false, error: 'Pet Abilities are temporarily disabled by Admin.' });
        return;
      }

      const out = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const petId = String(body.petInstanceId || profile.equippedPetId);
        const petIdx = profile.ownedPets.findIndex((p) => p.instanceId === petId);
        if (petIdx < 0) throw new Error('Equipped pet not found.');
        const pet = profile.ownedPets[petIdx];

        const abilities = getResolvedAbilitiesForPet(pet.catalogId, uCfg);
        const ability = abilities.find((a) => a.id === body.abilityId);
        if (!ability || !ability.enabled) throw new Error('Ability is unavailable.');
        if ((pet.lockedAbilityIds || []).includes(ability.id)) {
          throw new Error('This ability is locked for your companion by Admin.');
        }

        const { profile: petXpProfile } = getUserPetXpProfileServer(authUser.uid);
        const petLevel = Math.max(1, petXpProfile.level || 1);
        const stage = pet.evolvedStageOverride || getEvolutionStageForLevel(petLevel, sysCfg).id;

        if (petLevel < ability.unlockLevel && !(pet.unlockedAbilityIds || []).includes(ability.id)) {
          throw new Error(`Unlocks at Pet Level ${ability.unlockLevel} (current Lv.${petLevel}).`);
        }
        if (ability.evolutionRequirement) {
          const curIdx = STAGE_ORDER.indexOf(stage);
          const reqIdx = STAGE_ORDER.indexOf(ability.evolutionRequirement);
          if (curIdx < reqIdx && !(pet.unlockedAbilityIds || []).includes(ability.id)) {
            throw new Error(`Requires Evolution Stage "${ability.evolutionRequirement}" or higher.`);
          }
        }

        const now = Date.now();
        const lastUsedAt = pet.abilityCooldowns?.[ability.id] || 0;
        const cooldownMs = Math.max(0, ability.cooldownSec || 0) * 1000;
        if (cooldownMs > 0 && now - lastUsedAt < cooldownMs) {
          const remSec = Math.ceil((cooldownMs - (now - lastUsedAt)) / 1000);
          throw new Error(`${ability.name} is on cooldown (${remSec}s remaining).`);
        }

        const upLevel = pet.abilityUpgradeLevels?.[ability.id] || 1;
        const effectVal = computeAbilityEffectValue(ability, upLevel, uCfg.maxGlobalAbilityBonusPct || 45);
        const durationMs = Math.max(300, ability.effectConfig.durationSec || 600) * 1000;

        const nextPet: OwnedPetInstance = {
          ...pet,
          unlockedAbilityIds: Array.from(new Set([...(pet.unlockedAbilityIds || []), ability.id])),
          abilityCooldowns: { ...(pet.abilityCooldowns || {}), [ability.id]: now },
          activeBuffsUntilMs: { ...(pet.activeBuffsUntilMs || {}), [ability.id]: now + durationMs },
          careHappiness:
            ability.effectConfig.kind === 'care_mood_boost'
              ? Math.min(100, pet.careHappiness + Math.round(effectVal))
              : pet.careHappiness,
          careEnergy:
            ability.effectConfig.kind === 'care_mood_boost'
              ? Math.min(100, pet.careEnergy + Math.round(effectVal / 2))
              : pet.careEnergy,
        };

        const ownedPets = [...profile.ownedPets];
        ownedPets[petIdx] = nextPet;

        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          ownedPets,
          careLogs: [
            {
              id: `ab_${now.toString(36)}`,
              action: 'ability' as const,
              happinessAfter: nextPet.careHappiness,
              hungerAfter: nextPet.careHunger,
              energyAfter: nextPet.careEnergy,
              note: `Activated ${ability.name} (+${effectVal}%)`,
              atMs: now,
            },
            ...(profile.careLogs || []),
          ].slice(0, 40),
          updatedAtMs: now,
        };
        bumpMissionCounter(updatedProfile, 'ability', now);

        store.profiles[authUser.uid] = updatedProfile;
        store.abilityUseCounts[ability.id] = (store.abilityUseCounts[ability.id] || 0) + 1;
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${authUser.uid}`,
          updatedProfile as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return {
          profile: updatedProfile,
          ability,
          effectValue: effectVal,
          activeUntilMs: now + durationMs,
        };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to activate ability.' });
    }
  });

  app.post('/api/pet-universe/abilities/upgrade', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as {
        petInstanceId?: string;
        abilityId?: string;
        idempotencyKey?: string;
      };
      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      if (uCfg.abilitiesSystemEnabled === false) {
        res.status(403).json({ ok: false, error: 'Pet Abilities are disabled by Admin.' });
        return;
      }

      const out = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const petIdx = profile.ownedPets.findIndex(
          (p) => p.instanceId === (body.petInstanceId || profile.equippedPetId)
        );
        if (petIdx < 0) throw new Error('Companion pet not found.');
        const pet = profile.ownedPets[petIdx];

        const ability = getResolvedAbilitiesForPet(pet.catalogId, uCfg).find((a) => a.id === body.abilityId);
        if (!ability || !ability.enabled) throw new Error('Ability not available.');

        const currentLevel = pet.abilityUpgradeLevels?.[ability.id] || 1;
        const maxLv = Math.max(1, ability.maxUpgradeLevel || 5);
        if (currentLevel >= maxLv) {
          throw new Error(`${ability.name} is already at Max Upgrade Lv.${maxLv}.`);
        }

        const costXp = Math.max(10, Math.round((ability.upgradeCostXp || 50) * currentLevel));
        const spendRes = await spendAccountXpAtomicServer({
          uid: authUser.uid,
          displayName: profile.displayName,
          email: authUser.email,
          idToken: token,
          xpAmount: costXp,
          description: `Upgraded ${ability.name} to Tier Lv.${currentLevel + 1}`,
          counterparty: 'NEXUS Ability Lab',
          referenceId: ability.id,
          idempotencyKey: body.idempotencyKey,
        });

        const nextUpgradeLv = currentLevel + 1;
        const nextPet: OwnedPetInstance = {
          ...pet,
          unlockedAbilityIds: Array.from(new Set([...(pet.unlockedAbilityIds || []), ability.id])),
          abilityUpgradeLevels: { ...(pet.abilityUpgradeLevels || {}), [ability.id]: nextUpgradeLv },
        };
        const ownedPets = [...profile.ownedPets];
        ownedPets[petIdx] = nextPet;
        const now = Date.now();
        const purchaseEntry: PetPurchaseHistoryEntry = {
          id: `upg_${now.toString(36)}`,
          kind: 'ability_upgrade',
          itemId: ability.id,
          itemName: `${ability.name} (Tier ${nextUpgradeLv})`,
          costCoins: 0,
          costXp,
          paymentMethod: 'xp',
          purchasedAtMs: now,
        };

        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          ownedPets,
          purchaseHistory: [purchaseEntry, ...(profile.purchaseHistory || [])].slice(0, 120),
          updatedAtMs: now,
        };
        store.profiles[authUser.uid] = updatedProfile;
        store.abilityUpgradeCounts[ability.id] = (store.abilityUpgradeCounts[ability.id] || 0) + 1;
        store.totalStoreXpSpent += costXp;
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${authUser.uid}`,
          updatedProfile as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return {
          profile: updatedProfile,
          abilityId: ability.id,
          newUpgradeLevel: nextUpgradeLv,
          newEffectValue: computeAbilityEffectValue(ability, nextUpgradeLv, uCfg.maxGlobalAbilityBonusPct || 45),
          xpRemaining: spendRes.xpRemaining,
        };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Ability upgrade failed.' });
    }
  });

  // =========================================================================
  // 5. DEDICATED PET CARE + EVOLUTION + MISSION CLAIMS
  // =========================================================================
  app.post('/api/pet-universe/care', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as { action?: 'feed' | 'play' | 'sleep' | 'hug' };
      const action = body.action;
      if (!action || !['feed', 'play', 'sleep', 'hug'].includes(action)) {
        res.status(400).json({ ok: false, error: 'Invalid care action.' });
        return;
      }
      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      if (!uCfg.careSystemEnabled) {
        res.status(403).json({ ok: false, error: 'Pet Care System is temporarily disabled by Admin.' });
        return;
      }

      const out = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const now = Date.now();
        const cdSec = Math.max(1, uCfg.careCooldownSec || 6);
        const lastActionAt = profile.careCooldowns?.[action] || 0;
        if (now - lastActionAt < cdSec * 1000) {
          const wait = Math.ceil((cdSec * 1000 - (now - lastActionAt)) / 1000);
          throw new Error(`Wait ${wait}s before repeating ${action}.`);
        }

        const idx = Math.max(0, profile.ownedPets.findIndex((p) => p.instanceId === profile.equippedPetId));
        const target = profile.ownedPets[idx];
        const { profile: petXp } = getUserPetXpProfileServer(authUser.uid);
        const moodBonus = computeActiveAbilityBonusPct(target, petXp.level || 1, uCfg, 'care_mood_boost');
        const factor = 1 + moodBonus / 100;

        let careHappiness = target.careHappiness;
        let careHunger = target.careHunger;
        let careEnergy = target.careEnergy;

        if (action === 'feed') {
          careHunger = Math.min(100, careHunger + Math.round(24 * factor));
          careHappiness = Math.min(100, careHappiness + Math.round(10 * factor));
        } else if (action === 'play') {
          careHappiness = Math.min(100, careHappiness + Math.round(22 * factor));
          careEnergy = Math.max(10, careEnergy - 8);
          careHunger = Math.max(10, careHunger - 5);
        } else if (action === 'sleep') {
          careEnergy = Math.min(100, careEnergy + Math.round(28 * factor));
          careHappiness = Math.min(100, careHappiness + Math.round(8 * factor));
        } else {
          careHappiness = Math.min(100, careHappiness + Math.round(18 * factor));
          careEnergy = Math.min(100, careEnergy + Math.round(6 * factor));
        }

        const updatedPet: OwnedPetInstance = { ...target, careHappiness, careHunger, careEnergy };
        const ownedPets = [...profile.ownedPets];
        ownedPets[idx] = updatedPet;
        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          ownedPets,
          careCooldowns: { ...(profile.careCooldowns || {}), [action]: now },
          careLogs: [
            {
              id: `care_${now.toString(36)}`,
              action,
              happinessAfter: careHappiness,
              hungerAfter: careHunger,
              energyAfter: careEnergy,
              atMs: now,
            },
            ...(profile.careLogs || []),
          ].slice(0, 40),
          updatedAtMs: now,
        };
        bumpMissionCounter(updatedProfile, action, now);
        store.profiles[authUser.uid] = updatedProfile;
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${authUser.uid}`,
          updatedProfile as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return { profile: updatedProfile, pet: updatedPet, moodBonusPct: moodBonus };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Care action failed.' });
    }
  });

  app.post('/api/pet-universe/evolve', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as { stageId?: PetEvolutionStageId; idempotencyKey?: string };
      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      if (uCfg.petEvolutionEnabled === false || sysCfg.xpConfig?.levelRewardsEnabled === false) {
        res.status(403).json({ ok: false, error: 'Pet Evolution is temporarily disabled by Admin.' });
        return;
      }

      const out = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const idx = Math.max(0, profile.ownedPets.findIndex((p) => p.instanceId === profile.equippedPetId));
        const pet = profile.ownedPets[idx];
        const { profile: petXp } = getUserPetXpProfileServer(authUser.uid);
        const stages = (sysCfg.evolutionStages || []).filter((s) => s.enabled !== false);
        const targetStage = stages.find((s) => s.id === body.stageId);
        if (!targetStage) throw new Error('Requested evolution stage not found.');

        if ((petXp.level || 1) < targetStage.minLevel) {
          throw new Error(`Requires Pet Level ${targetStage.minLevel} to evolve into ${targetStage.name}.`);
        }
        const costXp = Math.max(0, Math.round(targetStage.xpCost || 0));
        let xpRemaining: number | undefined;
        if (costXp > 0) {
          const spendRes = await spendAccountXpAtomicServer({
            uid: authUser.uid,
            displayName: profile.displayName,
            email: authUser.email,
            idToken: token,
            xpAmount: costXp,
            description: `Evolved ${pet.nickname} to ${targetStage.name}`,
            counterparty: 'NEXUS Evolution Shrine',
            referenceId: targetStage.id,
            idempotencyKey: body.idempotencyKey,
          });
          xpRemaining = spendRes.xpRemaining;
        }

        const now = Date.now();
        const prevStage = pet.evolvedStageOverride || petXp.evolutionStage || 'baby';
        const resolvedAbilities = getResolvedAbilitiesForPet(pet.catalogId, uCfg)
          .filter((a) => (petXp.level || 1) >= a.unlockLevel)
          .map((a) => a.id);

        const nextPet: OwnedPetInstance = {
          ...pet,
          evolvedStageOverride: targetStage.id,
          unlockedAbilityIds: Array.from(new Set([...(pet.unlockedAbilityIds || []), ...resolvedAbilities])),
        };
        const ownedPets = [...profile.ownedPets];
        ownedPets[idx] = nextPet;
        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          ownedPets,
          evolutionHistory: [
            {
              id: `evo_${now.toString(36)}`,
              fromStage: prevStage,
              toStage: targetStage.id,
              levelAtEvolution: petXp.level || 1,
              costXp,
              evolvedAtMs: now,
            },
            ...(profile.evolutionHistory || []),
          ].slice(0, 30),
          updatedAtMs: now,
        };
        store.profiles[authUser.uid] = updatedProfile;
        if (costXp > 0) store.totalStoreXpSpent += costXp;
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${authUser.uid}`,
          updatedProfile as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return { profile: updatedProfile, stage: targetStage, xpRemaining };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Evolution failed.' });
    }
  });

  app.post('/api/pet-universe/missions/claim', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as { missionId?: string };
      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      if (!uCfg.missionsEnabled) {
        res.status(403).json({ ok: false, error: 'Daily Missions are disabled by Admin.' });
        return;
      }

      const out = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const mission = getMergedMissionsCatalog(uCfg).find((m) => m.id === body.missionId);
        if (!mission || !mission.enabled) throw new Error('Mission unavailable.');

        const now = Date.now();
        const periodPrefix =
          mission.frequency === 'weekly' ? `weekly_${getCurrentWeekKey(now)}` : `daily_${getPetDateKey(now)}`;
        const claimKey = `${periodPrefix}_${mission.id}`;
        const counterKey = `${periodPrefix}_${mission.metric}`;
        const progress = profile.missionCounters?.[counterKey] || 0;

        if ((profile.claimedMissions || []).includes(claimKey)) {
          throw new Error('Mission reward already claimed for this period.');
        }
        if (progress < mission.target) {
          throw new Error(`Mission progress ${progress}/${mission.target} — complete the goal first.`);
        }

        const equipped = profile.ownedPets.find((p) => p.instanceId === profile.equippedPetId);
        const xpAward = await awardBonusPetXpServer({
          uid: authUser.uid,
          displayName: profile.displayName,
          email: authUser.email,
          petName: equipped?.nickname,
          species: equipped?.species,
          deltaXp: mission.rewardXp,
          source: 'daily_mission',
          reason: `Mission Complete: ${mission.title}`,
          userToken: token,
          respectDailyLimit: false,
        });

        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          claimedMissions: [claimKey, ...(profile.claimedMissions || [])].slice(0, 120),
          updatedAtMs: now,
        };
        store.profiles[authUser.uid] = updatedProfile;
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${authUser.uid}`,
          updatedProfile as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return { profile: updatedProfile, mission, petXpAwarded: xpAward.xpAwarded, petXpProfile: xpAward.profile };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to claim mission.' });
    }
  });

  // =========================================================================
  // 6. AI PERSONALITY DIALOGUE (GEMINI INTERACTIONS API + SAFE FALLBACK)
  // =========================================================================
  app.post('/api/pet-universe/ai-dialogue', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }

      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);

      const body = (req.body || {}) as {
        petName?: string;
        species?: string;
        personality?: PetPersonalityId;
        language?: PetSpeechLanguage;
        mood?: 'happy' | 'hungry' | 'sleepy' | 'excited' | 'sad' | 'any';
        triggerType?: 'mood' | 'interaction' | 'special';
        useGemini?: boolean;
      };

      const personalities = getMergedPersonalities(uCfg);
      const matchedPers = personalities.find((p) => p.id === body.personality);
      const personality: PetPersonalityId = matchedPers
        ? matchedPers.id
        : VALID_PERSONALITIES.has(String(body.personality))
          ? (body.personality as PetPersonalityId)
          : 'friendly';
      const language: PetSpeechLanguage = VALID_LANGUAGES.has(body.language as PetSpeechLanguage)
        ? (body.language as PetSpeechLanguage)
        : 'mixed';
      const mood = body.mood || 'happy';

      const fallbackFromCustom =
        matchedPers &&
        ((body.triggerType === 'special' && matchedPers.dialogues.special[0]) ||
          (body.triggerType === 'interaction' && matchedPers.dialogues.interaction[0]) ||
          (mood !== 'any' && mood !== 'sad' && matchedPers.dialogues[mood]?.[0]));

      const fallbackText =
        fallbackFromCustom ||
        pickDeterministicSpeechLine({
          language,
          personality,
          mood,
          customLines: uCfg.customSpeechLines,
        }) ||
        uCfg.aiFallbackDialogue ||
        'Happy to chat with you! 💚';

      if (!uCfg.aiPersonalityEnabled) {
        res.json({ ok: true, text: fallbackText, source: 'deterministic' });
        return;
      }

      const store = loadUniverseStore();
      const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
      const todayKey = getPetDateKey();
      const callsToday = profile.aiCallsDateKey === todayKey ? profile.aiCallsToday || 0 : 0;
      const aiDailyLimit = Math.max(1, uCfg.aiDailyLimitPerUser || 25);

      const now = Date.now();
      const prevAt = lastAiDialogueByUid.get(authUser.uid) || 0;
      const envKey = (process.env.GEMINI_API_KEY || '').trim();

      if (
        !body.useGemini ||
        !uCfg.aiGeminiDialogueEnabled ||
        !envKey ||
        now - prevAt < 8_000 ||
        callsToday >= aiDailyLimit
      ) {
        res.json({ ok: true, text: fallbackText, source: 'deterministic' });
        return;
      }

      const quota = await enforceAndRecordAiQuota({ uid: authUser.uid, kind: 'text' }).catch(() => ({ allowed: false }));
      if (!quota.allowed) {
        res.json({ ok: true, text: fallbackText, source: 'deterministic' });
        return;
      }

      lastAiDialogueByUid.set(authUser.uid, now);
      const langInstruction =
        language === 'bn'
          ? 'Write ONLY in natural Bengali (বাংলা script).'
          : language === 'banglish'
            ? 'Write ONLY in natural friendly Banglish (Bengali written in Latin letters).'
            : language === 'en'
              ? 'Write ONLY in concise, warm English.'
              : 'Pick English, Banglish, or Bengali naturally.';

      const petLabel = String(body.petName || 'Mochi').slice(0, 28);
      const speciesLabel = String(body.species || 'cat').slice(0, 24);
      const traitsStr = matchedPers?.traits?.length ? `Traits: ${matchedPers.traits.join(', ')}. ` : '';

      const ai = new GoogleGenAI({
        apiKey: envKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `You are ${petLabel}, a virtual ${speciesLabel} pet with a "${personality}" personality (${traitsStr}mood: "${mood}", context: "${body.triggerType || 'mood'}"). Generate ONE playful, safe, heartwarming 1-sentence floating reaction line (max 15 words, include 1 emoji). ${langInstruction} Output only the text line without quotes.`,
        store: false,
      });

      const rawText = (interaction.output_text || '')
        .trim()
        .replace(/^["']|["']$/g, '')
        .slice(0, 140);

      profile.aiCallsDateKey = todayKey;
      profile.aiCallsToday = callsToday + 1;
      profile.updatedAtMs = now;
      store.profiles[authUser.uid] = profile;
      saveUniverseStore(store);

      res.json({
        ok: true,
        text: rawText || fallbackText,
        source: rawText ? 'gemini' : 'deterministic',
      });
    } catch {
      const body = (req.body || {}) as {
        personality?: PetPersonalityId;
        language?: PetSpeechLanguage;
        mood?: 'happy' | 'hungry' | 'sleepy' | 'excited' | 'sad' | 'any';
      };
      res.json({
        ok: true,
        text: pickDeterministicSpeechLine({
          language: body.language || 'mixed',
          personality: body.personality || 'friendly',
          mood: body.mood || 'happy',
        }),
        source: 'deterministic',
      });
    }
  });

  // =========================================================================
  // 7. MYSTERY REWARD BOX ROLL (TRANSPARENT ODDS + SERVER PERSISTENCE)
  // =========================================================================
  app.post('/api/pet-universe/mystery-box/roll', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }

      const body = (req.body || {}) as {
        boxId?: string;
        tiers?: PetMysteryRewardTier[];
        idempotencyKey?: string;
      };
      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      if (!uCfg.mysteryBoxEnabled) {
        res.status(403).json({ ok: false, error: 'Mystery Reward Boxes are currently disabled by Admin.' });
        return;
      }

      const out = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const now = Date.now();
        const today = getPetDateKey(now);
        const openedToday = profile.mysteryBoxDateKey === today ? profile.mysteryBoxesOpenedToday || 0 : 0;
        const dailyLimit = Math.max(1, uCfg.dailyMysteryBoxLimit || 3);
        if (openedToday >= dailyLimit) {
          throw new Error(`Daily Mystery Box limit reached (${openedToday}/${dailyLimit}). Come back tomorrow!`);
        }

        const box = getMergedMysteryBoxes(uCfg).find((b) => b.id === body.boxId) || getMergedMysteryBoxes(uCfg)[0];
        if (!box || !box.enabled) throw new Error('Mystery Box not available.');

        let xpRemaining: number | undefined;
        if (box.costXp > 0) {
          const spendRes = await spendAccountXpAtomicServer({
            uid: authUser.uid,
            displayName: profile.displayName,
            email: authUser.email,
            idToken: token,
            xpAmount: box.costXp,
            description: `Opened ${box.name}`,
            counterparty: 'NEXUS Mystery Vault',
            referenceId: box.id,
            idempotencyKey: body.idempotencyKey,
          });
          xpRemaining = spendRes.xpRemaining;
        }

        const enabledTiers = getMergedMysteryTiers(uCfg);
        const equipped = profile.ownedPets.find((p) => p.instanceId === profile.equippedPetId);
        const { profile: petXp } = getUserPetXpProfileServer(authUser.uid);
        const luckPct = computeActiveAbilityBonusPct(equipped, petXp.level || 1, uCfg, 'mystery_luck_boost');

        const sanitized = enabledTiers.map((t, idx) => {
          const rareBoost = ['Rare', 'Epic', 'Legendary', 'Mythical', 'Secret'].includes(t.rarity)
            ? 1 + luckPct / 100
            : 1;
          return {
            id: String(t.id || `tier_${idx}`).slice(0, 48),
            label: String(t.label || 'Mystery Reward').slice(0, 64),
            emoji: String(t.emoji || '🎁').slice(0, 8),
            rarity: t.rarity || 'Common',
            weightPct: Math.max(1, Math.min(100, Number(t.weightPct || 10) * rareBoost)),
            coinsMin: Math.max(0, Math.min(600, Number(t.coinsMin || 20))),
            coinsMax: Math.max(0, Math.min(800, Number(t.coinsMax || 60))),
            xpBonus: Math.max(0, Math.min(250, Number(t.xpBonus || 10))),
            unlocksAccessoryId: t.unlocksAccessoryId ? String(t.unlocksAccessoryId).slice(0, 64) : undefined,
            unlocksPetId: t.unlocksPetId ? String(t.unlocksPetId).slice(0, 64) : undefined,
          };
        });

        const totalWeight = sanitized.reduce((sum, t) => sum + t.weightPct, 0);
        const roll = crypto.randomInt(0, Math.max(1, Math.round(totalWeight * 100))) / 100;
        let acc = 0;
        let picked = sanitized[0];
        for (const tier of sanitized) {
          acc += tier.weightPct;
          if (roll <= acc) {
            picked = tier;
            break;
          }
        }

        const minC = Math.min(picked.coinsMin, picked.coinsMax);
        const maxC = Math.max(picked.coinsMin, picked.coinsMax);
        const coinsWon = minC === maxC ? minC : crypto.randomInt(minC, maxC + 1);
        let unlockedItemName: string | undefined;

        const nextOwnedAccessoryIds = [...profile.ownedAccessoryIds];
        if (picked.unlocksAccessoryId && !nextOwnedAccessoryIds.includes(picked.unlocksAccessoryId)) {
          nextOwnedAccessoryIds.push(picked.unlocksAccessoryId);
          unlockedItemName = picked.unlocksAccessoryId;
        }

        const nextOwnedPets = [...profile.ownedPets];
        if (picked.unlocksPetId && !nextOwnedPets.some((p) => p.catalogId === picked.unlocksPetId)) {
          const catPet = getMergedPetCatalog(uCfg).find((p) => p.id === picked.unlocksPetId);
          if (catPet) {
            nextOwnedPets.push({
              instanceId: `pet_box_${now.toString(36)}`,
              catalogId: catPet.id,
              species: catPet.species,
              nickname: catPet.name,
              rarity: catPet.rarity,
              personality: catPet.defaultPersonality,
              acquiredAtMs: now,
              acquiredVia: 'mystery_box',
              specialAbility: catPet.specialAbility,
              careHappiness: 95,
              careHunger: 90,
              careEnergy: 95,
              equippedSlots: {},
            });
            unlockedItemName = catPet.name;
          }
        }

        if (picked.xpBonus > 0) {
          await awardBonusPetXpServer({
            uid: authUser.uid,
            displayName: profile.displayName,
            email: authUser.email,
            petName: equipped?.nickname,
            species: equipped?.species,
            deltaXp: picked.xpBonus,
            source: 'special_event',
            reason: `Mystery Box (${picked.label})`,
            userToken: token,
            respectDailyLimit: false,
          }).catch(() => {});
        }

        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          ownedAccessoryIds: nextOwnedAccessoryIds,
          ownedPets: nextOwnedPets,
          mysteryBoxDateKey: today,
          mysteryBoxesOpenedToday: openedToday + 1,
          updatedAtMs: now,
        };

        const historyEntry: PetMysteryBoxHistoryEntry = {
          id: `box_${now.toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
          uid: authUser.uid,
          boxId: box.id,
          boxName: box.name,
          tierId: picked.id,
          rewardLabel: picked.label,
          emoji: picked.emoji,
          rarity: picked.rarity,
          coinsWon,
          xpWon: picked.xpBonus,
          unlockedItemName,
          openedAtMs: now,
        };

        store.profiles[authUser.uid] = updatedProfile;
        store.mysteryHistory.unshift(historyEntry);
        if (box.costXp > 0) store.totalStoreXpSpent += box.costXp;
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${authUser.uid}`,
          updatedProfile as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return {
          tier: picked,
          box,
          coinsWon,
          xpWon: picked.xpBonus,
          luckBonusPct: luckPct,
          unlockedItemName,
          profile: updatedProfile,
          xpRemaining,
          historyEntry,
          rolledAtMs: now,
        };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Mystery box roll failed.',
      });
    }
  });

  // =========================================================================
  // 8. ANTI-CHEAT MINI-GAME VALIDATION & SERVER REWARDS
  // =========================================================================
  app.post('/api/pet-universe/minigame/validate', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }

      const body = (req.body || {}) as {
        gameId?: PetMiniGameId;
        score?: number;
        durationSec?: number;
        coinRewardCap?: number;
      };
      const gameId = body.gameId;
      if (!gameId || !GAME_BOUNDS[gameId]) {
        res.status(400).json({ ok: false, error: 'Unknown mini-game ID.' });
        return;
      }

      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      if (!uCfg.miniGamesEnabled) {
        res.status(403).json({ ok: false, error: 'Pet Mini-Game Zone is disabled by Admin.' });
        return;
      }

      const out = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const def = getMergedMiniGameDefs(uCfg).find((g) => g.id === gameId);
        if (def && !def.enabled) {
          throw new Error(`${def.name} is currently disabled by Admin.`);
        }

        const bounds = GAME_BOUNDS[gameId];
        const maxPlausible = def?.maxPlausibleScore || bounds.maxScore;
        const rawScore = Number(body.score || 0);
        const durationSec = Math.max(0, Math.round(Number(body.durationSec || 0)));
        const now = Date.now();
        const today = getPetDateKey(now);
        const playedToday = profile.miniGameDateKey === today ? profile.miniGamesPlayedToday || 0 : 0;
        const dailyCap =
          def?.dailyPlayLimit && def.dailyPlayLimit > 0 ? def.dailyPlayLimit : Math.max(1, uCfg.dailyMiniGameCap || 25);

        if (playedToday >= dailyCap) {
          throw new Error(`Daily Mini-Game limit reached (${playedToday}/${dailyCap}).`);
        }

        // Anti-cheat: flag implausible durations or inflated scores
        const scorePerSec = durationSec > 0 ? rawScore / durationSec : rawScore;
        const isSuspicious =
          rawScore > maxPlausible ||
          durationSec < bounds.minDurationSec ||
          scorePerSec > 260;

        if (isSuspicious) {
          const flaggedRecord: PetMiniGameScoreRecord = {
            id: `mg_flag_${now.toString(36)}`,
            uid: authUser.uid,
            displayName: profile.displayName || 'Player',
            gameId,
            score: Math.round(rawScore),
            coinsAwarded: 0,
            xpAwarded: 0,
            durationSec,
            flaggedSuspicious: true,
            flagReason:
              durationSec < bounds.minDurationSec
                ? `Short session (${durationSec}s < ${bounds.minDurationSec}s)`
                : `Implausible score velocity (${Math.round(scorePerSec)}/s)`,
            createdAtMs: now,
          };
          store.miniGameScores.unshift(flaggedRecord);
          profile.suspiciousActivityFlags = (profile.suspiciousActivityFlags || 0) + 1;
          profile.lastSuspiciousReason = flaggedRecord.flagReason;
          store.profiles[authUser.uid] = profile;
          saveUniverseStore(store);
          throw new Error(flaggedRecord.flagReason || 'Score rejected by anti-cheat check.');
        }

        const score = Math.max(0, Math.min(maxPlausible, Math.round(rawScore)));
        const equipped = profile.ownedPets.find((p) => p.instanceId === profile.equippedPetId);
        const { profile: petXp } = getUserPetXpProfileServer(authUser.uid);
        const bonusPct = computeActiveAbilityBonusPct(equipped, petXp.level || 1, uCfg, 'mini_game_bonus_pct');

        const cap = Math.min(
          uCfg.miniGameCoinRewardCap || 45,
          def?.bonusXpMax || bounds.maxCoins,
          Math.max(5, Number(body.coinRewardCap ?? bounds.maxCoins))
        );
        const ratio = Math.min(1, score / Math.max(100, maxPlausible * 0.3));
        const baseCoins = score > 0 ? Math.max(6, Math.min(cap, Math.round(8 + ratio * (cap - 8)))) : 0;
        const coinsAwarded = Math.min(cap + 15, Math.round(baseCoins * (1 + bonusPct / 100)));

        const petXpGainRaw = score > 0 ? Math.round(((def?.baseXpReward || 12) + ratio * 18) * (1 + bonusPct / 100)) : 0;
        let petXpAwarded = 0;
        if (petXpGainRaw > 0) {
          const xpRes = await awardBonusPetXpServer({
            uid: authUser.uid,
            displayName: profile.displayName,
            email: authUser.email,
            petName: equipped?.nickname,
            species: equipped?.species,
            deltaXp: petXpGainRaw,
            source: 'play',
            reason: `Mini-Game: ${def?.name || gameId} (Score ${score})`,
            userToken: token,
          }).catch(() => ({ xpAwarded: 0 }));
          petXpAwarded = xpRes.xpAwarded || 0;
        }

        // Also credit modest Account XP into NEXUS Bank for gameplay effort
        if (score >= 40) {
          void creditGameXpReward({
            uid: authUser.uid,
            playerName: profile.displayName,
            idToken: token,
            xpAmount: Math.min(25, Math.max(4, Math.round(score / 45))),
            sourceKey: `pet_mg_${authUser.uid}_${now}`,
            description: `Pet Mini-Game: ${def?.name || gameId} (${score} pts)`,
          }).catch(() => {});
        }

        const scoreRecord: PetMiniGameScoreRecord = {
          id: `mg_${now.toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
          uid: authUser.uid,
          displayName: profile.displayName || 'Player',
          gameId,
          score,
          coinsAwarded,
          xpAwarded: petXpAwarded,
          durationSec,
          createdAtMs: now,
        };
        store.miniGameScores.unshift(scoreRecord);

        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          miniGameDateKey: today,
          miniGamesPlayedToday: playedToday + 1,
          updatedAtMs: now,
        };
        bumpMissionCounter(updatedProfile, 'minigame', now);
        store.profiles[authUser.uid] = updatedProfile;
        saveUniverseStore(store);

        return {
          gameId,
          validatedScore: score,
          durationSec,
          coinsAwarded,
          xpAwarded: petXpAwarded,
          abilityBonusPct: bonusPct,
          scoreRecord,
          profile: updatedProfile,
        };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Score validation failed.',
      });
    }
  });

  // =========================================================================
  // 9. PET RACING VALIDATION & REWARDS
  // =========================================================================
  app.post('/api/pet-universe/racing/complete', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as {
        roomId?: string;
        format?: PetRaceFormat;
        rank?: number;
        durationSec?: number;
        tapsCount?: number;
      };
      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      const raceCfg = { ...DEFAULT_RACE_ADMIN_CONFIG, ...(uCfg.raceConfig || {}) };
      if (!uCfg.petRacingEnabled || !raceCfg.enabled) {
        res.status(403).json({ ok: false, error: 'Pet Racing is currently disabled by Admin.' });
        return;
      }

      const out = await runUidSerialized(authUser.uid, async () => {
        const store = loadUniverseStore();
        const profile = await getOrHydrateUserProfile(store, authUser.uid, authUser.email?.split('@')[0], token);
        assertNotFrozenOrSuspended(uCfg, profile);

        const equipped = profile.ownedPets.find((p) => p.instanceId === profile.equippedPetId) || profile.ownedPets[0];
        const { profile: petXp } = getUserPetXpProfileServer(authUser.uid);
        if ((petXp.level || 1) < (raceCfg.entryMinLevel || 1)) {
          throw new Error(`Requires Pet Level ${raceCfg.entryMinLevel} to enter Pet Racing.`);
        }

        const now = Date.now();
        const today = getPetDateKey(now);
        const racesToday = profile.raceDateKey === today ? profile.racesPlayedToday || 0 : 0;
        if (racesToday >= (raceCfg.dailyRaceLimit || 12)) {
          throw new Error(`Daily Pet Racing limit reached (${racesToday}/${raceCfg.dailyRaceLimit}).`);
        }

        const durationSec = Math.max(0, Number(body.durationSec || 0));
        const rank = Math.max(1, Math.min(6, Math.round(Number(body.rank || 1))));
        const tapsCount = Math.max(0, Math.round(Number(body.tapsCount || 0)));
        const suspicious = durationSec < (raceCfg.minFinishSec || 3) || (durationSec > 0 && tapsCount / durationSec > 28);

        if (suspicious) {
          profile.suspiciousActivityFlags = (profile.suspiciousActivityFlags || 0) + 1;
          profile.lastSuspiciousReason = `Suspicious race finish (${durationSec.toFixed(1)}s, ${tapsCount} taps)`;
          store.profiles[authUser.uid] = profile;
          saveUniverseStore(store);
          throw new Error(profile.lastSuspiciousReason);
        }

        const speedBonusPct = computeActiveAbilityBonusPct(equipped, petXp.level || 1, uCfg, 'race_speed_boost');
        const baseXp =
          rank === 1
            ? raceCfg.winXpReward
            : rank === 2
              ? raceCfg.runnerUpXpReward
              : raceCfg.participationXpReward;
        const awardedPetXp = Math.round(baseXp * (1 + speedBonusPct / 100));

        const xpRes = await awardBonusPetXpServer({
          uid: authUser.uid,
          displayName: profile.displayName,
          email: authUser.email,
          petName: equipped?.nickname,
          species: equipped?.species,
          deltaXp: awardedPetXp,
          source: 'play',
          reason: `Pet Race #${rank} (${equipped?.nickname || 'Pet'})`,
          userToken: token,
        }).catch(() => ({ xpAwarded: 0 }));

        const roomRecord: PetRaceRoomRecord = {
          id: String(body.roomId || `race_${now.toString(36)}`).slice(0, 64),
          hostUid: authUser.uid,
          hostName: profile.displayName || 'Racer',
          format: body.format || 'solo_sprint',
          isPrivate: false,
          status: 'finished',
          participants: [
            {
              uid: authUser.uid,
              displayName: profile.displayName || 'Racer',
              petName: equipped?.nickname || 'Mochi',
              species: equipped?.species || 'cat',
              progressPct: 100,
              finishedRank: rank,
              finishTimeMs: Math.round(durationSec * 1000),
              tapsCount,
            },
          ],
          countdownSec: 0,
          rewardDistributed: true,
          createdAtMs: now - Math.round(durationSec * 1000),
          startedAtMs: now - Math.round(durationSec * 1000),
          finishedAtMs: now,
          updatedAtMs: now,
        };
        store.raceHistory.unshift(roomRecord);

        const updatedProfile: PetUniverseUserProfile = {
          ...profile,
          raceDateKey: today,
          racesPlayedToday: racesToday + 1,
          updatedAtMs: now,
        };
        bumpMissionCounter(updatedProfile, 'race', now);
        store.profiles[authUser.uid] = updatedProfile;
        saveUniverseStore(store);

        return {
          rank,
          xpAwarded: xpRes.xpAwarded || 0,
          speedBonusPct,
          raceRecord: roomRecord,
          profile: updatedProfile,
        };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to finalize race.' });
    }
  });

  // =========================================================================
  // 10. NEXUS PET CONTROL CENTER ADMIN APIs (STRICT RBAC + AUDIT LOGS)
  // =========================================================================
  app.get('/api/pet-admin/overview', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid || !(await isAuthorizedAdmin(authUser.uid, authUser.email, token))) {
        res.status(403).json({ ok: false, error: 'Admin permission required.' });
        return;
      }

      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);
      const store = loadUniverseStore();
      const xpSnap = listAllPetXpAdminSnapshot();
      const profilesList = Object.values(store.profiles);

      const petPopularity: Record<string, { catalogId: string; name: string; count: number; rarity: string }> = {};
      const rarityCounts: Record<string, number> = {};
      let totalPetsOwned = 0;

      for (const prof of profilesList) {
        for (const p of prof.ownedPets || []) {
          totalPetsOwned += 1;
          rarityCounts[p.rarity] = (rarityCounts[p.rarity] || 0) + 1;
          if (!petPopularity[p.catalogId]) {
            petPopularity[p.catalogId] = { catalogId: p.catalogId, name: p.nickname, count: 0, rarity: p.rarity };
          }
          petPopularity[p.catalogId].count += 1;
        }
      }

      const xpProfiles = xpSnap.profiles;
      const avgLevel =
        xpProfiles.length > 0
          ? Math.round((xpProfiles.reduce((s, p) => s + (p.level || 1), 0) / xpProfiles.length) * 10) / 10
          : 1;
      const evolutionCounts: Record<string, number> = {};
      for (const xpProf of xpProfiles) {
        evolutionCounts[xpProf.evolutionStage] = (evolutionCounts[xpProf.evolutionStage] || 0) + 1;
      }

      const suspiciousScores = store.miniGameScores.filter((s) => s.flaggedSuspicious).slice(0, 30);
      const flaggedUsers = profilesList
        .filter((p) => (p.suspiciousActivityFlags || 0) > 0 || p.suspended)
        .map((p) => ({
          uid: p.uid,
          displayName: p.displayName || p.uid.slice(0, 8),
          flags: p.suspiciousActivityFlags || 0,
          lastReason: p.lastSuspiciousReason || p.suspendedReason || '',
          suspended: Boolean(p.suspended),
        }));

      const mostUsedAbilities = Object.entries(store.abilityUseCounts || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([abilityId, uses]) => ({ abilityId, uses, upgrades: store.abilityUpgradeCounts?.[abilityId] || 0 }));

      res.json({
        ok: true,
        analytics: {
          totalOwners: profilesList.length,
          totalPetsOwned,
          totalStoreXpSpent: store.totalStoreXpSpent || 0,
          avgPetLevel: avgLevel,
          rarityDistribution: rarityCounts,
          popularPets: Object.values(petPopularity).sort((a, b) => b.count - a.count).slice(0, 12),
          mostUsedAbilities,
          evolutionDistribution: evolutionCounts,
          totalMiniGamePlays: store.miniGameScores.length,
          suspiciousScoresCount: suspiciousScores.length,
          totalRacesRecorded: store.raceHistory.length,
          totalMysteryBoxesOpened: store.mysteryHistory.length,
          missionsClaimedCount: profilesList.reduce((s, p) => s + (p.claimedMissions?.length || 0), 0),
          suspiciousScores,
          flaggedUsers,
          recentMysteryHistory: store.mysteryHistory.slice(0, 25),
          recentRaceHistory: store.raceHistory.slice(0, 20),
          catalogTotalCount: getMergedPetCatalog(uCfg, true).length,
        },
        auditLogs: store.auditLogs.slice(0, 80),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to load admin overview.' });
    }
  });

  app.get('/api/pet-admin/users', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid || !(await isAuthorizedAdmin(authUser.uid, authUser.email, token))) {
        res.status(403).json({ ok: false, error: 'Admin permission required.' });
        return;
      }
      const q = String(req.query.q || '').trim().toLowerCase();
      const store = loadUniverseStore();
      const xpSnap = listAllPetXpAdminSnapshot();
      const xpByUid = new Map(xpSnap.profiles.map((p) => [p.uid, p]));
      const uids = new Set<string>([...Object.keys(store.profiles), ...xpSnap.profiles.map((p) => p.uid)]);

      const users = Array.from(uids)
        .map((uid) => {
          const uProf = store.profiles[uid];
          const xProf = xpByUid.get(uid);
          const equipped = uProf?.ownedPets.find((p) => p.instanceId === uProf.equippedPetId) || uProf?.ownedPets[0];
          return {
            uid,
            displayName: uProf?.displayName || xProf?.displayName || uid.slice(0, 10),
            email: xProf?.email || '',
            ownedPetsCount: uProf?.ownedPets.length || 0,
            equippedPetName: equipped?.nickname || xProf?.petName || 'Mochi',
            equippedSpecies: equipped?.species || xProf?.species || 'cat',
            petXp: xProf?.totalXp || 0,
            petLevel: xProf?.level || 1,
            evolutionStage: equipped?.evolvedStageOverride || xProf?.evolutionStage || 'baby',
            suspended: Boolean(uProf?.suspended),
            suspiciousFlags: (uProf?.suspiciousActivityFlags || 0) + (xProf?.suspiciousCount || 0),
          };
        })
        .filter(
          (u) =>
            !q ||
            u.uid.toLowerCase().includes(q) ||
            u.displayName.toLowerCase().includes(q) ||
            u.email.toLowerCase().includes(q) ||
            u.equippedPetName.toLowerCase().includes(q)
        )
        .slice(0, 100);

      res.json({ ok: true, users });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to search users.' });
    }
  });

  app.get('/api/pet-admin/users/:uid', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid || !(await isAuthorizedAdmin(authUser.uid, authUser.email, token))) {
        res.status(403).json({ ok: false, error: 'Admin permission required.' });
        return;
      }
      const targetUid = String(req.params.uid || '').trim();
      const store = loadUniverseStore();
      const uProf = await getOrHydrateUserProfile(store, targetUid, undefined, token);
      saveUniverseStore(store);
      const xpSnap = getUserPetXpProfileServer(targetUid);
      const accountXp = await getAccountXpSummaryServer({ uid: targetUid, idToken: token }).catch(() => null);
      const allTxs = listAllPetXpAdminSnapshot().transactions.filter((t) => t.uid === targetUid).slice(0, 40);
      const userMystery = store.mysteryHistory.filter((h) => h.uid === targetUid).slice(0, 20);
      const userScores = store.miniGameScores.filter((s) => s.uid === targetUid).slice(0, 20);

      res.json({
        ok: true,
        universeProfile: uProf,
        petXpProfile: xpSnap.profile,
        userOverride: xpSnap.override,
        accountXp,
        xpTransactions: allTxs,
        mysteryHistory: userMystery,
        miniGameScores: userScores,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to inspect user.' });
    }
  });

  app.post('/api/pet-admin/users/:uid/action', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid || !(await isAuthorizedAdmin(authUser.uid, authUser.email, token))) {
        res.status(403).json({ ok: false, error: 'Admin permission required.' });
        return;
      }

      const targetUid = String(req.params.uid || '').trim();
      const body = (req.body || {}) as {
        action?:
          | 'grant_pet'
          | 'remove_pet'
          | 'set_pet_xp'
          | 'set_pet_level'
          | 'reset_progression'
          | 'unlock_ability'
          | 'lock_ability'
          | 'set_evolution_stage'
          | 'grant_item'
          | 'remove_item'
          | 'suspend_pet_access'
          | 'restore_pet_access';
        confirmed?: boolean;
        catalogId?: string;
        petInstanceId?: string;
        valueNum?: number;
        stageId?: PetEvolutionStageId;
        abilityId?: string;
        itemKind?: 'accessory' | 'house_item';
        itemId?: string;
        reason?: string;
      };

      if (!body.confirmed) {
        res.status(400).json({ ok: false, error: 'Admin confirmation flag required for user mutations.' });
        return;
      }

      const sysCfg = await getServerPetSystemConfig(token);
      const uCfg = getEffectiveUniverseConfig(sysCfg);

      const out = await runUidSerialized(targetUid, async () => {
        const store = loadUniverseStore();
        const prof = await getOrHydrateUserProfile(store, targetUid, undefined, token);
        const now = Date.now();
        let summary = '';

        switch (body.action) {
          case 'grant_pet': {
            const catItem = getMergedPetCatalog(uCfg, true).find((c) => c.id === body.catalogId);
            if (!catItem) throw new Error('Catalog Pet not found.');
            const instId = `pet_adm_${now.toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
            prof.ownedPets.push({
              instanceId: instId,
              catalogId: catItem.id,
              species: catItem.species,
              nickname: catItem.name,
              rarity: catItem.rarity,
              personality: catItem.defaultPersonality,
              acquiredAtMs: now,
              acquiredVia: 'admin_grant',
              imageUrl: catItem.imageUrl,
              specialAbility: catItem.specialAbility,
              unlockedAbilityIds: getResolvedAbilitiesForPet(catItem.id, uCfg).map((a) => a.id),
              abilityUpgradeLevels: {},
              abilityCooldowns: {},
              careHappiness: 100,
              careHunger: 100,
              careEnergy: 100,
              equippedSlots: {},
            });
            summary = `Granted ${catItem.name} to user.`;
            break;
          }
          case 'remove_pet': {
            if (!body.petInstanceId) throw new Error('petInstanceId required.');
            const before = prof.ownedPets.length;
            prof.ownedPets = prof.ownedPets.filter((p) => p.instanceId !== body.petInstanceId);
            if (prof.ownedPets.length === before) throw new Error('Pet instance not found.');
            if (prof.equippedPetId === body.petInstanceId) {
              prof.equippedPetId = prof.ownedPets[0]?.instanceId || '';
            }
            summary = `Removed pet instance ${body.petInstanceId}.`;
            break;
          }
          case 'set_pet_xp': {
            const xpVal = Math.max(0, Math.round(Number(body.valueNum || 0)));
            await setExactUserPetXpServer({
              targetUid,
              actorUid: authUser.uid,
              exactXp: xpVal,
              reason: body.reason || `Admin set Pet XP to ${xpVal}`,
              adminToken: token,
            });
            summary = `Set Pet XP to ${xpVal}.`;
            break;
          }
          case 'set_pet_level': {
            const lv = Math.max(1, Math.min(sysCfg.xpConfig?.maxLevel || 50, Math.round(Number(body.valueNum || 1))));
            const neededXp = getTotalXpRequiredForLevel(lv, sysCfg);
            await setExactUserPetXpServer({
              targetUid,
              actorUid: authUser.uid,
              exactXp: neededXp,
              reason: body.reason || `Admin set Pet Level to Lv.${lv}`,
              adminToken: token,
            });
            summary = `Set Pet Level to Lv.${lv} (${neededXp} XP).`;
            break;
          }
          case 'reset_progression': {
            await setExactUserPetXpServer({
              targetUid,
              actorUid: authUser.uid,
              resetAll: true,
              reason: body.reason || 'Admin reset Pet progression',
              adminToken: token,
            });
            prof.claimedLevelRewards = [];
            prof.evolutionHistory = [];
            prof.ownedPets = prof.ownedPets.map((p) => ({ ...p, evolvedStageOverride: undefined }));
            summary = 'Reset user Pet XP, level & evolution progression.';
            break;
          }
          case 'unlock_ability':
          case 'lock_ability': {
            const idx = Math.max(
              0,
              prof.ownedPets.findIndex((p) => p.instanceId === (body.petInstanceId || prof.equippedPetId))
            );
            const targetPet = prof.ownedPets[idx];
            if (!targetPet || !body.abilityId) throw new Error('Target pet or abilityId missing.');
            const unlocked = new Set(targetPet.unlockedAbilityIds || []);
            const locked = new Set(targetPet.lockedAbilityIds || []);
            if (body.action === 'unlock_ability') {
              unlocked.add(body.abilityId);
              locked.delete(body.abilityId);
              summary = `Unlocked ability ${body.abilityId}.`;
            } else {
              unlocked.delete(body.abilityId);
              locked.add(body.abilityId);
              summary = `Locked ability ${body.abilityId}.`;
            }
            prof.ownedPets[idx] = {
              ...targetPet,
              unlockedAbilityIds: Array.from(unlocked),
              lockedAbilityIds: Array.from(locked),
            };
            break;
          }
          case 'set_evolution_stage': {
            const stageId = body.stageId || 'baby';
            const idx = Math.max(
              0,
              prof.ownedPets.findIndex((p) => p.instanceId === (body.petInstanceId || prof.equippedPetId))
            );
            if (!prof.ownedPets[idx]) throw new Error('Target pet not found.');
            prof.ownedPets[idx] = { ...prof.ownedPets[idx], evolvedStageOverride: stageId };
            summary = `Set evolution stage to ${stageId}.`;
            break;
          }
          case 'grant_item': {
            if (!body.itemId) throw new Error('itemId required.');
            if (body.itemKind === 'house_item') {
              prof.ownedHouseItemIds = Array.from(new Set([...prof.ownedHouseItemIds, body.itemId]));
            } else {
              prof.ownedAccessoryIds = Array.from(new Set([...prof.ownedAccessoryIds, body.itemId]));
            }
            summary = `Granted ${body.itemKind || 'accessory'} (${body.itemId}).`;
            break;
          }
          case 'remove_item': {
            if (!body.itemId) throw new Error('itemId required.');
            if (body.itemKind === 'house_item') {
              prof.ownedHouseItemIds = prof.ownedHouseItemIds.filter((id) => id !== body.itemId);
            } else {
              prof.ownedAccessoryIds = prof.ownedAccessoryIds.filter((id) => id !== body.itemId);
            }
            summary = `Removed ${body.itemKind || 'accessory'} (${body.itemId}).`;
            break;
          }
          case 'suspend_pet_access': {
            prof.suspended = true;
            prof.suspendedReason = String(body.reason || 'Suspended by Pet Control Center Admin').slice(0, 140);
            summary = `Suspended Pet access (${prof.suspendedReason}).`;
            break;
          }
          case 'restore_pet_access': {
            prof.suspended = false;
            prof.suspendedReason = '';
            summary = 'Restored user Pet access.';
            break;
          }
          default:
            throw new Error('Unsupported admin action.');
        }

        prof.updatedAtMs = now;
        store.profiles[targetUid] = prof;
        const audit = recordAudit(store, {
          actorUid: authUser.uid,
          actorEmail: authUser.email,
          action: String(body.action),
          targetUid,
          summary,
        });
        saveUniverseStore(store);
        await writeFsDocRest(
          `pet_universe_profiles/${targetUid}`,
          prof as unknown as Record<string, unknown>,
          token
        ).catch(() => false);

        return { universeProfile: prof, audit };
      });

      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Admin user action failed.' });
    }
  });

  app.post('/api/pet-admin/xp-preview', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid || !(await isAuthorizedAdmin(authUser.uid, authUser.email, token))) {
        res.status(403).json({ ok: false, error: 'Admin permission required.' });
        return;
      }
      const sysCfg = await getServerPetSystemConfig(token);
      const body = (req.body || {}) as {
        proposedConfig?: Partial<PetSystemConfig>;
      };
      const proposedCfg: PetSystemConfig = {
        ...sysCfg,
        ...(body.proposedConfig || {}),
        xpConfig: { ...(sysCfg.xpConfig || {}), ...(body.proposedConfig?.xpConfig || {}) } as PetSystemConfig['xpConfig'],
      };

      const xpSnap = listAllPetXpAdminSnapshot().profiles;
      let levelIncreaseCount = 0;
      let levelDecreaseCount = 0;
      let stageShiftCount = 0;

      for (const p of xpSnap) {
        const cur = computePetLevelState(p.totalXp, sysCfg);
        const nxt = computePetLevelState(p.totalXp, proposedCfg);
        if (nxt.level > cur.level) levelIncreaseCount += 1;
        if (nxt.level < cur.level) levelDecreaseCount += 1;
        if (nxt.evolutionStage.id !== cur.evolutionStage.id) stageShiftCount += 1;
      }

      const milestones = [5, 10, 15, 25, 40, proposedCfg.xpConfig?.maxLevel || 50]
        .filter((lv, idx, arr) => lv <= (proposedCfg.xpConfig?.maxLevel || 50) && arr.indexOf(lv) === idx)
        .map((lv) => ({
          level: lv,
          currentTotalXp: getTotalXpRequiredForLevel(lv, sysCfg),
          proposedTotalXp: getTotalXpRequiredForLevel(lv, proposedCfg),
        }));

      res.json({
        ok: true,
        trackedUsers: xpSnap.length,
        levelIncreaseCount,
        levelDecreaseCount,
        stageShiftCount,
        milestones,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Preview failed.' });
    }
  });

  app.post('/api/pet-admin/global-reset', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const authUser = token ? await verifyFirebaseBearerToken(token) : null;
      if (!authUser?.uid || !(await isAuthorizedAdmin(authUser.uid, authUser.email, token))) {
        res.status(403).json({ ok: false, error: 'Admin permission required.' });
        return;
      }
      const body = (req.body || {}) as { confirmPhrase?: string };
      if (body.confirmPhrase !== 'RESET PET UNIVERSE') {
        res.status(400).json({ ok: false, error: 'Type exact confirmation phrase: RESET PET UNIVERSE' });
        return;
      }

      const store = loadUniverseStore();
      const uids = Object.keys(store.profiles);
      for (const uid of uids) {
        const old = store.profiles[uid];
        store.profiles[uid] = buildStarterUniverseProfile(uid, old.displayName);
        await setExactUserPetXpServer({
          targetUid: uid,
          actorUid: authUser.uid,
          resetAll: true,
          reason: 'Global Admin Reset',
          adminToken: token,
        }).catch(() => {});
      }
      store.miniGameScores = [];
      store.mysteryHistory = [];
      store.raceHistory = [];
      store.abilityUseCounts = {};
      store.abilityUpgradeCounts = {};
      store.totalStoreXpSpent = 0;
      const audit = recordAudit(store, {
        actorUid: authUser.uid,
        actorEmail: authUser.email,
        action: 'global_reset',
        summary: `Global Pet Universe reset executed across ${uids.length} accounts.`,
      });
      saveUniverseStore(store);

      res.json({ ok: true, resetUsers: uids.length, audit });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Global reset failed.' });
    }
  });
}
