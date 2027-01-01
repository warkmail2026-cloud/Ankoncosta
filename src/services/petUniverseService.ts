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
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { resolveApiUrl } from './apiClient';
import type {
  OwnedPetInstance,
  PetAccessoryCategory,
  PetAdminAuditLogEntry,
  PetCameraPreferences,
  PetCareActionLog,
  PetCatalogItem,
  PetCoinTransactionRecord,
  PetCoinTxSource,
  PetCoinWalletRecord,
  PetEvolutionHistoryEntry,
  PetEvolutionStageId,
  PetPersonalityId,
  PetPurchaseHistoryEntry,
  PetSpeechLanguage,
  PetSystemConfig,
  PetUniverseAccessoryItem,
  PetUniverseUserProfile,
  PetXpProfile,
  VirtualPetSpecies,
} from '../types';
import { DEFAULT_PET_CAMERA_PREFS } from '../types';
import {
  DEFAULT_PET_UNIVERSE_CONFIG,
  getMergedAccessoriesCatalog,
  getMergedPetCatalog,
  getResolvedAbilitiesForPet,
  PET_LEVEL_REWARDS,
  PET_UNIVERSE_CATALOG,
  pickDeterministicSpeechLine,
} from './petUniverseCatalog';
import { getPetDateKey } from './petXpEngine';
import { runSecurePetXpReward } from './petProgressionService';
import { resolvePetArtworkUrl } from './petStoreArtwork';

export interface AccountXpSummary {
  accountId: string;
  xpTotal: number;
  xpSpent: number;
  xpAvailable: number;
  level: number;
  balance: number;
  status: 'active' | 'frozen';
}

async function callUniverseApi<T>(path: string, method: 'GET' | 'POST', body?: unknown): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const token = await user.getIdToken();
  const res = await fetch(resolveApiUrl(path), {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(method === 'POST' ? { body: JSON.stringify(body || {}) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

function notifyAccountXpChanged(xpRemaining?: number): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus:account-xp-updated', { detail: { xpRemaining } }));
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeSerialCode(catalogId: string): string {
  const slug = catalogId.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || 'PET';
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `NX-${slug}-${rand}`;
}

export function createStarterOwnedPet(
  catalogItem: PetCatalogItem = PET_UNIVERSE_CATALOG[0],
  nickname?: string,
  personalityOverride?: PetPersonalityId
): OwnedPetInstance {
  const defaultAbilities = getResolvedAbilitiesForPet(catalogItem.id).map((a) => a.id);
  return {
    instanceId: `pet_${catalogItem.id}`,
    catalogId: catalogItem.id,
    species: catalogItem.species,
    nickname: (nickname || catalogItem.name).trim().slice(0, 32) || catalogItem.name.slice(0, 32),
    rarity: catalogItem.rarity,
    personality: personalityOverride || catalogItem.defaultPersonality,
    acquiredAtMs: Date.now(),
    acquiredVia: 'starter',
    isFavorite: true,
    imageUrl: resolvePetArtworkUrl(catalogItem.id, catalogItem.imageUrl),
    serialCode: makeSerialCode(catalogItem.id),
    specialAbility: catalogItem.specialAbility,
    editionLabel: catalogItem.editionLabel,
    unlockedAbilityIds: defaultAbilities.slice(0, 1),
    abilityUpgradeLevels: defaultAbilities[0] ? { [defaultAbilities[0]]: 1 } : {},
    abilityCooldowns: {},
    activeBuffsUntilMs: {},
    careHappiness: 88,
    careHunger: 86,
    careEnergy: 92,
    equippedSlots: {},
  };
}

export function createDefaultUniverseProfile(
  uid: string,
  displayName?: string
): PetUniverseUserProfile {
  const starter = createStarterOwnedPet(PET_UNIVERSE_CATALOG[0]);
  const today = getPetDateKey();
  return {
    uid,
    displayName: (displayName || '').slice(0, 80),
    equippedPetId: starter.instanceId,
    ownedPets: [starter],
    ownedAccessoryIds: [],
    ownedHouseItemIds: ['furn_sofa', 'plant_monstera', 'toy_ball'],
    claimedLevelRewards: [],
    claimedMissions: [],
    careCooldowns: {},
    careLogs: [],
    purchaseHistory: [],
    evolutionHistory: [],
    cameraPrefs: { ...DEFAULT_PET_CAMERA_PREFS },
    speechEnabled: true,
    speechLanguage: 'mixed',
    speechFrequencySec: 18,
    activePersonality: starter.personality,
    aiDialogueEnabled: true,
    housePrivacy: 'friends',
    mysteryBoxesOpenedToday: 0,
    mysteryBoxDateKey: today,
    miniGamesPlayedToday: 0,
    miniGameDateKey: today,
    updatedAtMs: Date.now(),
  };
}

// ============================================================
// STRICTLY ISOLATED PET COINS WALLET (pet_coin_wallets + pet_coin_transactions)
// Never touches NEXUS Bank XP or Pet XP!
// ============================================================

export function subscribePetCoinWallet(
  uid: string,
  onChange: (wallet: PetCoinWalletRecord) => void
): () => void {
  if (!uid) return () => {};
  const fallback: PetCoinWalletRecord = {
    uid,
    balance: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
    totalEarned: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
    totalSpent: 0,
    updatedAtMs: 0,
  };
  return onSnapshot(
    doc(db, 'pet_coin_wallets', uid),
    (snap) => {
      if (snap.exists()) {
        onChange(snap.data() as PetCoinWalletRecord);
      } else {
        onChange(fallback);
      }
    },
    () => onChange(fallback)
  );
}

export async function ensurePetCoinWalletInitialized(
  uid: string,
  starterCoins = DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins
): Promise<PetCoinWalletRecord> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) throw new Error('Sign in required.');
  const ref = doc(db, 'pet_coin_wallets', uid);
  return runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (snap.exists()) {
      return snap.data() as PetCoinWalletRecord;
    }
    const initAmount = Math.max(0, Math.min(2000, Math.round(starterCoins)));
    const rec: PetCoinWalletRecord = {
      uid,
      balance: initAmount,
      totalEarned: initAmount,
      totalSpent: 0,
      updatedAtMs: Date.now(),
    };
    trx.set(ref, { ...rec, updatedAt: serverTimestamp() });
    if (initAmount > 0) {
      const txId = makeId('coin_init');
      const tx: PetCoinTransactionRecord = {
        id: txId,
        uid,
        delta: initAmount,
        balanceAfter: initAmount,
        source: 'starter_bonus',
        reason: 'Starter Pet Coins welcome bonus',
        createdAtMs: Date.now(),
      };
      trx.set(doc(db, 'pet_coin_transactions', txId), tx);
    }
    return rec;
  });
}

export async function adjustPetCoinsAtomic(params: {
  uid: string;
  delta: number;
  source: PetCoinTxSource;
  reason: string;
  refId?: string;
}): Promise<PetCoinWalletRecord> {
  const user = auth.currentUser;
  if (!user?.uid) throw new Error('Sign in required.');
  const safeDelta = Math.round(params.delta);
  const walletRef = doc(db, 'pet_coin_wallets', params.uid);
  const txId = makeId('pc_tx');

  return runTransaction(db, async (trx) => {
    const snap = await trx.get(walletRef);
    const cur: PetCoinWalletRecord = snap.exists()
      ? (snap.data() as PetCoinWalletRecord)
      : {
          uid: params.uid,
          balance: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalEarned: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalSpent: 0,
          updatedAtMs: Date.now(),
        };

    const nextBalance = cur.balance + safeDelta;
    if (nextBalance < 0) {
      throw new Error(`Not enough Pet Coins (need ${Math.abs(safeDelta)}, have ${cur.balance}).`);
    }

    const updated: PetCoinWalletRecord = {
      uid: params.uid,
      balance: Math.min(10_000_000, nextBalance),
      totalEarned: cur.totalEarned + (safeDelta > 0 ? safeDelta : 0),
      totalSpent: cur.totalSpent + (safeDelta < 0 ? Math.abs(safeDelta) : 0),
      updatedAtMs: Date.now(),
    };

    const txRecord: PetCoinTransactionRecord = {
      id: txId,
      uid: params.uid,
      delta: safeDelta,
      balanceAfter: updated.balance,
      source: params.source,
      reason: params.reason.slice(0, 120),
      refId: params.refId,
      createdAtMs: Date.now(),
    };

    trx.set(walletRef, { ...updated, updatedAt: serverTimestamp() });
    trx.set(doc(db, 'pet_coin_transactions', txId), txRecord);
    return updated;
  });
}

export async function fetchPetCoinTransactions(uid: string, maxItems = 30): Promise<PetCoinTransactionRecord[]> {
  if (!uid) return [];
  try {
    const q = query(
      collection(db, 'pet_coin_transactions'),
      where('uid', '==', uid),
      orderBy('createdAtMs', 'desc'),
      limit(Math.min(60, maxItems))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PetCoinTransactionRecord);
  } catch {
    return [];
  }
}

// ============================================================
// USER UNIVERSE PROFILE (OWNED PETS, EQUIP, CARE, CAMERA, REWARDS)
// ============================================================

export function subscribePetUniverseProfile(
  uid: string,
  displayName: string | undefined,
  onChange: (profile: PetUniverseUserProfile) => void
): () => void {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'pet_universe_profiles', uid),
    (snap) => {
      if (snap.exists()) {
        onChange(snap.data() as PetUniverseUserProfile);
      } else {
        onChange(createDefaultUniverseProfile(uid, displayName));
      }
    },
    () => onChange(createDefaultUniverseProfile(uid, displayName))
  );
}

export async function ensurePetUniverseProfileInitialized(
  uid: string,
  displayName?: string,
  starterCoins = DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins
): Promise<PetUniverseUserProfile> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) throw new Error('Sign in required.');
  await ensurePetCoinWalletInitialized(uid, starterCoins);
  const ref = doc(db, 'pet_universe_profiles', uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data() as PetUniverseUserProfile;
  const fresh = createDefaultUniverseProfile(uid, displayName);
  await setDoc(ref, { ...fresh, updatedAt: serverTimestamp() });
  return fresh;
}

export function getEquippedPet(profile: PetUniverseUserProfile): OwnedPetInstance {
  return (
    profile.ownedPets.find((p) => p.instanceId === profile.equippedPetId) ||
    profile.ownedPets[0] ||
    createStarterOwnedPet()
  );
}

export async function purchasePetCatalogItem(params: {
  uid: string;
  item: PetCatalogItem;
  paymentMethod: 'coins' | 'xp';
  petConfig?: PetSystemConfig;
  customNickname?: string;
  personality?: PetPersonalityId;
}): Promise<{ profile: PetUniverseUserProfile; adoptedPet: OwnedPetInstance }> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) throw new Error('Sign in required.');
  const { item } = params;
  if (!item.enabled) throw new Error('This Pet is currently unavailable.');

  // Always route XP-based adoption through the atomic server NEXUS Bank Account XP endpoint
  if (params.paymentMethod === 'xp') {
    const res = await purchasePetWithAccountXpServer({
      catalogId: item.id,
      customNickname: params.customNickname,
      equipNow: true,
    });
    return { profile: res.profile, adoptedPet: res.adoptedPet };
  }

  const profileRef = doc(db, 'pet_universe_profiles', params.uid);
  const walletRef = doc(db, 'pet_coin_wallets', params.uid);
  const coinTxId = makeId('buy_pet');

  const safeNickname =
    (params.customNickname || '').trim().replace(/\s+/g, ' ').slice(0, 32) || item.name.slice(0, 32);

  return runTransaction(db, async (trx) => {
    const [pSnap, wSnap] = await Promise.all([trx.get(profileRef), trx.get(walletRef)]);

    const prof: PetUniverseUserProfile = pSnap.exists()
      ? (pSnap.data() as PetUniverseUserProfile)
      : createDefaultUniverseProfile(params.uid, user.displayName || undefined);

    if (prof.ownedPets.some((p) => p.catalogId === item.id)) {
      throw new Error(`You already own ${item.name}! Every companion in the store is unique.`);
    }

    const wallet: PetCoinWalletRecord = wSnap.exists()
      ? (wSnap.data() as PetCoinWalletRecord)
      : {
          uid: params.uid,
          balance: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalEarned: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalSpent: 0,
          updatedAtMs: Date.now(),
        };

    if (wallet.balance < item.priceCoins) {
      throw new Error(`Need ${item.priceCoins} Pet Coins (you have ${wallet.balance}).`);
    }

    const nextBal = wallet.balance - item.priceCoins;
    trx.set(walletRef, {
      ...wallet,
      balance: nextBal,
      totalSpent: wallet.totalSpent + item.priceCoins,
      updatedAtMs: Date.now(),
    });
    if (item.priceCoins > 0) {
      const tx: PetCoinTransactionRecord = {
        id: coinTxId,
        uid: params.uid,
        delta: -item.priceCoins,
        balanceAfter: nextBal,
        source: 'shop_pet_buy',
        reason: `Bought unique pet: ${safeNickname} (${item.name})`,
        refId: item.id,
        createdAtMs: Date.now(),
      };
      trx.set(doc(db, 'pet_coin_transactions', coinTxId), tx);
    }

    const newOwned: OwnedPetInstance = {
      ...createStarterOwnedPet(item, safeNickname, params.personality),
      acquiredVia: 'shop_coins',
    };

    const nextProf: PetUniverseUserProfile = {
      ...prof,
      ownedPets: [...prof.ownedPets, newOwned],
      equippedPetId: newOwned.instanceId,
      activePersonality: newOwned.personality,
      purchaseHistory: [
        {
          id: coinTxId,
          kind: 'pet' as const,
          itemId: item.id,
          itemName: `${safeNickname} · ${item.name}`,
          costCoins: item.priceCoins,
          purchasedAtMs: Date.now(),
        },
        ...(prof.purchaseHistory || []),
      ].slice(0, 60),
      updatedAtMs: Date.now(),
    };
    trx.set(profileRef, nextProf);
    return { profile: nextProf, adoptedPet: newOwned };
  });
}

export async function claimDailyPetStoreCoins(
  uid: string,
  bonusCoins = 80
): Promise<{ awarded: number; newBalance: number; dateKey: string }> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) throw new Error('Sign in required.');
  const today = getPetDateKey();
  const safeBonus = Math.max(10, Math.min(250, Math.round(bonusCoins)));
  const profileRef = doc(db, 'pet_universe_profiles', uid);
  const walletRef = doc(db, 'pet_coin_wallets', uid);
  const txId = `store_daily_${uid}_${today}`;

  return runTransaction(db, async (trx) => {
    const [pSnap, wSnap] = await Promise.all([trx.get(profileRef), trx.get(walletRef)]);
    const prof: PetUniverseUserProfile = pSnap.exists()
      ? (pSnap.data() as PetUniverseUserProfile)
      : createDefaultUniverseProfile(uid, user.displayName || undefined);

    if (prof.dailyCoinBonusDateKey === today) {
      throw new Error('Daily Pet Store Coin bonus already claimed today! Come back tomorrow.');
    }

    const wallet: PetCoinWalletRecord = wSnap.exists()
      ? (wSnap.data() as PetCoinWalletRecord)
      : {
          uid,
          balance: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalEarned: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalSpent: 0,
          updatedAtMs: Date.now(),
        };

    const nextBalance = Math.min(10_000_000, wallet.balance + safeBonus);
    trx.set(walletRef, {
      ...wallet,
      balance: nextBalance,
      totalEarned: wallet.totalEarned + safeBonus,
      updatedAtMs: Date.now(),
    });
    trx.set(doc(db, 'pet_coin_transactions', txId), {
      id: txId,
      uid,
      delta: safeBonus,
      balanceAfter: nextBalance,
      source: 'daily_store_checkin' as PetCoinTxSource,
      reason: 'Daily Pet Store check-in bonus',
      refId: today,
      createdAtMs: Date.now(),
    });
    trx.set(profileRef, {
      ...prof,
      dailyCoinBonusDateKey: today,
      updatedAtMs: Date.now(),
    });
    return { awarded: safeBonus, newBalance: nextBalance, dateKey: today };
  });
}

export async function renameOwnedPetInstance(
  uid: string,
  instanceId: string,
  nickname: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) throw new Error('Sign in required.');
  const cleanName = nickname.trim().replace(/\s+/g, ' ').slice(0, 32);
  if (!cleanName) throw new Error('Enter a valid pet name.');
  const ref = doc(db, 'pet_universe_profiles', uid);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) return;
    const prof = snap.data() as PetUniverseUserProfile;
    trx.set(ref, {
      ...prof,
      ownedPets: prof.ownedPets.map((p) =>
        p.instanceId === instanceId ? { ...p, nickname: cleanName } : p
      ),
      updatedAtMs: Date.now(),
    });
  });
}

export async function purchaseAndEquipAccessory(params: {
  uid: string;
  accessory: PetUniverseAccessoryItem;
  currentLevel: number;
}): Promise<PetUniverseUserProfile> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) throw new Error('Sign in required.');
  const { accessory, currentLevel } = params;
  if (currentLevel < accessory.minLevel) {
    throw new Error(`Requires Pet Level ${accessory.minLevel}.`);
  }

  const profileRef = doc(db, 'pet_universe_profiles', params.uid);
  const walletRef = doc(db, 'pet_coin_wallets', params.uid);
  const txId = makeId('buy_acc');

  return runTransaction(db, async (trx) => {
    const [pSnap, wSnap] = await Promise.all([trx.get(profileRef), trx.get(walletRef)]);
    const prof: PetUniverseUserProfile = pSnap.exists()
      ? (pSnap.data() as PetUniverseUserProfile)
      : createDefaultUniverseProfile(params.uid);
    const wallet: PetCoinWalletRecord = wSnap.exists()
      ? (wSnap.data() as PetCoinWalletRecord)
      : {
          uid: params.uid,
          balance: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalEarned: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalSpent: 0,
          updatedAtMs: Date.now(),
        };

    const alreadyOwned = prof.ownedAccessoryIds.includes(accessory.id);
    if (!alreadyOwned && wallet.balance < accessory.priceCoins) {
      throw new Error(`Need ${accessory.priceCoins} Pet Coins (have ${wallet.balance}).`);
    }

    if (!alreadyOwned && accessory.priceCoins > 0) {
      const nextBal = wallet.balance - accessory.priceCoins;
      trx.set(walletRef, {
        ...wallet,
        balance: nextBal,
        totalSpent: wallet.totalSpent + accessory.priceCoins,
        updatedAtMs: Date.now(),
      });
      trx.set(doc(db, 'pet_coin_transactions', txId), {
        id: txId,
        uid: params.uid,
        delta: -accessory.priceCoins,
        balanceAfter: nextBal,
        source: 'shop_accessory_buy',
        reason: `Bought ${accessory.name}`,
        refId: accessory.id,
        createdAtMs: Date.now(),
      });
    }

    const ownedAccessories = alreadyOwned
      ? prof.ownedAccessoryIds
      : [...prof.ownedAccessoryIds, accessory.id];

    const updatedPets = prof.ownedPets.map((p) => {
      if (p.instanceId !== prof.equippedPetId) return p;
      return {
        ...p,
        equippedSlots: {
          ...(p.equippedSlots || {}),
          [accessory.category]: accessory.id,
        },
      };
    });

    const nextProf: PetUniverseUserProfile = {
      ...prof,
      ownedAccessoryIds: ownedAccessories,
      ownedPets: updatedPets,
      purchaseHistory: alreadyOwned
        ? prof.purchaseHistory
        : [
            {
              id: txId,
              kind: 'accessory' as const,
              itemId: accessory.id,
              itemName: accessory.name,
              costCoins: accessory.priceCoins,
              purchasedAtMs: Date.now(),
            },
            ...(prof.purchaseHistory || []),
          ].slice(0, 60),
      updatedAtMs: Date.now(),
    };
    trx.set(profileRef, nextProf);
    return nextProf;
  });
}

export async function toggleEquipAccessorySlot(params: {
  uid: string;
  category: PetAccessoryCategory;
  accessoryId: string | null;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) throw new Error('Sign in required.');
  const ref = doc(db, 'pet_universe_profiles', params.uid);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    const prof: PetUniverseUserProfile = snap.exists()
      ? (snap.data() as PetUniverseUserProfile)
      : createDefaultUniverseProfile(params.uid);
    const updatedPets = prof.ownedPets.map((p) => {
      if (p.instanceId !== prof.equippedPetId) return p;
      const nextSlots = { ...(p.equippedSlots || {}) };
      if (!params.accessoryId || nextSlots[params.category] === params.accessoryId) {
        delete nextSlots[params.category];
      } else {
        nextSlots[params.category] = params.accessoryId;
      }
      return { ...p, equippedSlots: nextSlots };
    });
    trx.set(ref, { ...prof, ownedPets: updatedPets, updatedAtMs: Date.now() });
  });
}

export async function equipOwnedPetInstance(uid: string, instanceId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) return;
  const ref = doc(db, 'pet_universe_profiles', uid);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) return;
    const prof = snap.data() as PetUniverseUserProfile;
    const target = prof.ownedPets.find((p) => p.instanceId === instanceId);
    if (!target) return;
    trx.set(ref, {
      ...prof,
      equippedPetId: instanceId,
      activePersonality: target.personality,
      updatedAtMs: Date.now(),
    });
  });
}

export async function toggleFavoriteOwnedPet(uid: string, instanceId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) return;
  const ref = doc(db, 'pet_universe_profiles', uid);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    if (!snap.exists()) return;
    const prof = snap.data() as PetUniverseUserProfile;
    trx.set(ref, {
      ...prof,
      ownedPets: prof.ownedPets.map((p) =>
        p.instanceId === instanceId ? { ...p, isFavorite: !p.isFavorite } : p
      ),
      updatedAtMs: Date.now(),
    });
  });
}

export async function performUniversePetCare(params: {
  uid: string;
  action: PetCareActionLog['action'];
  cooldownSec?: number;
}): Promise<{ ok: boolean; waitSec?: number; log?: PetCareActionLog }> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) throw new Error('Sign in required.');
  const cooldownMs = Math.max(2, params.cooldownSec ?? 6) * 1000;
  const now = Date.now();
  const ref = doc(db, 'pet_universe_profiles', params.uid);

  return runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    const prof: PetUniverseUserProfile = snap.exists()
      ? (snap.data() as PetUniverseUserProfile)
      : createDefaultUniverseProfile(params.uid);

    const lastAt = Number(prof.careCooldowns?.[params.action] || 0);
    if (lastAt > 0 && now - lastAt < cooldownMs) {
      return { ok: false, waitSec: Math.ceil((cooldownMs - (now - lastAt)) / 1000) };
    }

    let logEntry: PetCareActionLog | undefined;
    const nextPets = prof.ownedPets.map((p) => {
      if (p.instanceId !== prof.equippedPetId) return p;
      let h = p.careHappiness ?? 80;
      let hunger = p.careHunger ?? 80;
      let energy = p.careEnergy ?? 85;
      if (params.action === 'feed') {
        hunger = Math.min(100, hunger + 24);
        h = Math.min(100, h + 8);
      } else if (params.action === 'play') {
        h = Math.min(100, h + 18);
        energy = Math.max(15, energy - 10);
      } else if (params.action === 'sleep') {
        energy = Math.min(100, energy + 28);
        h = Math.min(100, h + 6);
      } else if (params.action === 'wake') {
        energy = Math.max(60, energy);
        h = Math.min(100, h + 5);
      } else if (params.action === 'hug') {
        h = Math.min(100, h + 15);
      }
      logEntry = {
        id: makeId('care'),
        action: params.action,
        happinessAfter: h,
        hungerAfter: hunger,
        energyAfter: energy,
        atMs: now,
      };
      return {
        ...p,
        careHappiness: h,
        careHunger: hunger,
        careEnergy: energy,
      };
    });

    trx.set(ref, {
      ...prof,
      ownedPets: nextPets,
      careCooldowns: { ...(prof.careCooldowns || {}), [params.action]: now },
      careLogs: logEntry ? [logEntry, ...(prof.careLogs || [])].slice(0, 40) : prof.careLogs,
      updatedAtMs: now,
    });
    return { ok: true, log: logEntry };
  });
}

export async function claimLevelMilestoneReward(params: {
  uid: string;
  level: number;
  currentLevel: number;
}): Promise<{ coinsAwarded: number; unlockedAccessoryId?: string }> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) throw new Error('Sign in required.');
  const def = PET_LEVEL_REWARDS.find((r) => r.level === params.level);
  if (!def) throw new Error('Reward tier not found.');
  if (params.currentLevel < def.level) {
    throw new Error(`Reach Level ${def.level} first to claim this reward.`);
  }

  const profileRef = doc(db, 'pet_universe_profiles', params.uid);
  const walletRef = doc(db, 'pet_coin_wallets', params.uid);
  const txId = `lvl_reward_${params.uid}_L${def.level}`;

  return runTransaction(db, async (trx) => {
    const [pSnap, wSnap] = await Promise.all([trx.get(profileRef), trx.get(walletRef)]);
    const prof: PetUniverseUserProfile = pSnap.exists()
      ? (pSnap.data() as PetUniverseUserProfile)
      : createDefaultUniverseProfile(params.uid);
    if ((prof.claimedLevelRewards || []).includes(def.level)) {
      throw new Error(`Level ${def.level} reward already claimed!`);
    }

    const wallet: PetCoinWalletRecord = wSnap.exists()
      ? (wSnap.data() as PetCoinWalletRecord)
      : {
          uid: params.uid,
          balance: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalEarned: DEFAULT_PET_UNIVERSE_CONFIG.starterPetCoins,
          totalSpent: 0,
          updatedAtMs: Date.now(),
        };
    const nextBalance = wallet.balance + def.rewardCoins;
    trx.set(walletRef, {
      ...wallet,
      balance: nextBalance,
      totalEarned: wallet.totalEarned + def.rewardCoins,
      updatedAtMs: Date.now(),
    });
    trx.set(doc(db, 'pet_coin_transactions', txId), {
      id: txId,
      uid: params.uid,
      delta: def.rewardCoins,
      balanceAfter: nextBalance,
      source: 'level_reward',
      reason: `Level ${def.level}: ${def.title}`,
      refId: `lv_${def.level}`,
      createdAtMs: Date.now(),
    });

    const nextAccessories =
      def.unlocksAccessoryId && !prof.ownedAccessoryIds.includes(def.unlocksAccessoryId)
        ? [...prof.ownedAccessoryIds, def.unlocksAccessoryId]
        : prof.ownedAccessoryIds;

    const evolutionHistory: PetEvolutionHistoryEntry[] = def.unlocksEvolutionStage
      ? [
          {
            id: makeId('evo'),
            fromStage: 'baby' as PetEvolutionStageId,
            toStage: def.unlocksEvolutionStage,
            levelAtEvolution: def.level,
            evolvedAtMs: Date.now(),
          },
          ...(prof.evolutionHistory || []),
        ].slice(0, 30)
      : prof.evolutionHistory || [];

    trx.set(profileRef, {
      ...prof,
      claimedLevelRewards: [...(prof.claimedLevelRewards || []), def.level],
      ownedAccessoryIds: nextAccessories,
      evolutionHistory,
      updatedAtMs: Date.now(),
    });

    return { coinsAwarded: def.rewardCoins, unlockedAccessoryId: def.unlocksAccessoryId };
  });
}

export async function savePetUniverseCameraPrefs(
  uid: string,
  cameraPrefs: PetCameraPreferences
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) return;
  await setDoc(
    doc(db, 'pet_universe_profiles', uid),
    { cameraPrefs, updatedAtMs: Date.now() },
    { merge: true }
  );
}

export async function savePetUniverseSpeechAndPersonality(
  uid: string,
  patch: Partial<
    Pick<
      PetUniverseUserProfile,
      | 'speechEnabled'
      | 'speechLanguage'
      | 'speechFrequencySec'
      | 'activePersonality'
      | 'aiDialogueEnabled'
      | 'housePrivacy'
    >
  >
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== uid) return;
  const ref = doc(db, 'pet_universe_profiles', uid);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    const prof: PetUniverseUserProfile = snap.exists()
      ? (snap.data() as PetUniverseUserProfile)
      : createDefaultUniverseProfile(uid);
    const nextPets =
      patch.activePersonality
        ? prof.ownedPets.map((p) =>
            p.instanceId === prof.equippedPetId ? { ...p, personality: patch.activePersonality! } : p
          )
        : prof.ownedPets;
    trx.set(ref, { ...prof, ...patch, ownedPets: nextPets, updatedAtMs: Date.now() });
  });
}

export async function recordConfirmedEvolution(params: {
  uid: string;
  fromStage: PetEvolutionStageId;
  toStage: PetEvolutionStageId;
  levelAtEvolution: number;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) return;
  const ref = doc(db, 'pet_universe_profiles', params.uid);
  await runTransaction(db, async (trx) => {
    const snap = await trx.get(ref);
    const prof: PetUniverseUserProfile = snap.exists()
      ? (snap.data() as PetUniverseUserProfile)
      : createDefaultUniverseProfile(params.uid);
    const entry: PetEvolutionHistoryEntry = {
      id: makeId('evo'),
      fromStage: params.fromStage,
      toStage: params.toStage,
      levelAtEvolution: params.levelAtEvolution,
      evolvedAtMs: Date.now(),
    };
    trx.set(ref, {
      ...prof,
      evolutionHistory: [entry, ...(prof.evolutionHistory || [])].slice(0, 30),
      updatedAtMs: Date.now(),
    });
  });
  await runSecurePetXpReward({
    source: 'special_event',
    achievementMeta: {
      id: `evo_${params.toStage}`,
      title: `Evolved to ${params.toStage}`,
      emoji: '🧬',
      rewardXp: 15,
    },
  }).catch(() => {});
}

export async function requestPetSpeechDialogue(params: {
  petName: string;
  species: VirtualPetSpecies;
  personality: PetPersonalityId;
  language: PetSpeechLanguage;
  mood: 'happy' | 'hungry' | 'sleepy' | 'excited' | 'sad' | 'any';
  useGemini: boolean;
  config?: PetSystemConfig;
}): Promise<string> {
  const customLines = params.config?.universeConfig?.customSpeechLines;
  const localLine = pickDeterministicSpeechLine({
    language: params.language,
    personality: params.personality,
    mood: params.mood,
    customLines,
  });
  if (!params.useGemini) return localLine;

  try {
    const user = auth.currentUser;
    if (!user) return localLine;
    const token = await user.getIdToken();
    const res = await fetch(resolveApiUrl('/api/pet-universe/ai-dialogue'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        petName: params.petName,
        species: params.species,
        personality: params.personality,
        language: params.language,
        mood: params.mood,
        useGemini: true,
      }),
    });
    if (!res.ok) return localLine;
    const data = (await res.json()) as { ok?: boolean; text?: string };
    return data.ok && data.text ? data.text : localLine;
  } catch {
    return localLine;
  }
}

export function resolveCatalogList(config?: PetSystemConfig): PetCatalogItem[] {
  return getMergedPetCatalog(config?.universeConfig);
}

export function resolveAccessoryById(
  id?: string,
  config?: PetSystemConfig
): PetUniverseAccessoryItem | undefined {
  if (!id) return undefined;
  return getMergedAccessoriesCatalog(config?.universeConfig, true).find((a) => a.id === id);
}

// ============================================================
// SERVER-AUTHORITATIVE PET UNIVERSE 2.0 & CONTROL CENTER APIs
// ============================================================

export async function fetchAccountXpSummary(): Promise<AccountXpSummary> {
  return callUniverseApi<AccountXpSummary>('/api/pet-universe/account-xp', 'GET');
}

export async function fetchUniverseProfileFromServer(): Promise<{
  profile: PetUniverseUserProfile;
  xpSummary: AccountXpSummary;
  petXpProfile: PetXpProfile;
}> {
  return callUniverseApi<{
    profile: PetUniverseUserProfile;
    xpSummary: AccountXpSummary;
    petXpProfile: PetXpProfile;
  }>('/api/pet-universe/profile', 'GET');
}

export async function purchasePetWithAccountXpServer(params: {
  catalogId: string;
  customNickname?: string;
  equipNow?: boolean;
  idempotencyKey?: string;
}): Promise<{
  profile: PetUniverseUserProfile;
  adoptedPet: OwnedPetInstance;
  purchase: PetPurchaseHistoryEntry;
  xpRemaining: number;
  xpSpent: number;
}> {
  const res = await callUniverseApi<{
    profile: PetUniverseUserProfile;
    adoptedPet: OwnedPetInstance;
    purchase: PetPurchaseHistoryEntry;
    xpRemaining: number;
    xpSpent: number;
  }>('/api/pet-universe/store/purchase-pet', 'POST', {
    ...params,
    idempotencyKey: params.idempotencyKey || makeId('buy_pet'),
  });
  notifyAccountXpChanged(res.xpRemaining);
  return res;
}

export async function purchasePetWithBankCardServer(params: {
  catalogId: string;
  customNickname?: string;
  equipNow?: boolean;
}): Promise<{
  profile: PetUniverseUserProfile;
  adoptedPet: OwnedPetInstance;
  purchase: PetPurchaseHistoryEntry;
  bankAccount: { balance: number };
}> {
  return callUniverseApi<{
    profile: PetUniverseUserProfile;
    adoptedPet: OwnedPetInstance;
    purchase: PetPurchaseHistoryEntry;
    bankAccount: { balance: number };
  }>('/api/pet-universe/store/purchase-pet-bank-card', 'POST', params);
}

export async function purchaseUniverseItemWithXpServer(params: {
  kind: 'accessory' | 'house_item';
  itemId: string;
  idempotencyKey?: string;
}): Promise<{
  profile: PetUniverseUserProfile;
  xpRemaining: number;
  purchase: PetPurchaseHistoryEntry;
}> {
  const res = await callUniverseApi<{
    profile: PetUniverseUserProfile;
    xpRemaining: number;
    purchase: PetPurchaseHistoryEntry;
  }>('/api/pet-universe/store/purchase-item', 'POST', {
    ...params,
    idempotencyKey: params.idempotencyKey || makeId('buy_item'),
  });
  notifyAccountXpChanged(res.xpRemaining);
  return res;
}

export async function activatePetAbilityServer(params: {
  petInstanceId?: string;
  abilityId: string;
}): Promise<{
  profile: PetUniverseUserProfile;
  effectValue: number;
  activeUntilMs: number;
}> {
  return callUniverseApi('/api/pet-universe/abilities/activate', 'POST', params);
}

export async function upgradePetAbilityServer(params: {
  petInstanceId?: string;
  abilityId: string;
  idempotencyKey?: string;
}): Promise<{
  profile: PetUniverseUserProfile;
  abilityId: string;
  newUpgradeLevel: number;
  newEffectValue: number;
  xpRemaining: number;
}> {
  const res = await callUniverseApi<{
    profile: PetUniverseUserProfile;
    abilityId: string;
    newUpgradeLevel: number;
    newEffectValue: number;
    xpRemaining: number;
  }>('/api/pet-universe/abilities/upgrade', 'POST', {
    ...params,
    idempotencyKey: params.idempotencyKey || makeId('ab_upg'),
  });
  notifyAccountXpChanged(res.xpRemaining);
  return res;
}

export async function performUniverseCareServer(params: {
  action: 'feed' | 'play' | 'sleep' | 'hug';
}): Promise<{
  profile: PetUniverseUserProfile;
  pet: OwnedPetInstance;
  moodBonusPct: number;
}> {
  return callUniverseApi('/api/pet-universe/care', 'POST', params);
}

export async function advancePetEvolutionServer(params: {
  stageId: PetEvolutionStageId;
  idempotencyKey?: string;
}): Promise<{
  profile: PetUniverseUserProfile;
  xpRemaining?: number;
}> {
  const res = await callUniverseApi<{
    profile: PetUniverseUserProfile;
    xpRemaining?: number;
  }>('/api/pet-universe/evolve', 'POST', {
    ...params,
    idempotencyKey: params.idempotencyKey || makeId('evo'),
  });
  if (typeof res.xpRemaining === 'number') notifyAccountXpChanged(res.xpRemaining);
  return res;
}

export async function claimUniverseMissionServer(missionId: string): Promise<{
  profile: PetUniverseUserProfile;
  petXpAwarded: number;
  petXpProfile: PetXpProfile;
}> {
  return callUniverseApi('/api/pet-universe/missions/claim', 'POST', { missionId });
}

export interface PetAdminOverviewAnalytics {
  totalOwners: number;
  totalPetsOwned: number;
  totalStoreXpSpent: number;
  avgPetLevel: number;
  rarityDistribution: Record<string, number>;
  popularPets: Array<{ catalogId: string; name: string; count: number; rarity: string }>;
  mostUsedAbilities: Array<{ abilityId: string; uses: number; upgrades: number }>;
  evolutionDistribution: Record<string, number>;
  totalMiniGamePlays: number;
  suspiciousScoresCount: number;
  totalRacesRecorded: number;
  totalMysteryBoxesOpened: number;
  missionsClaimedCount: number;
  suspiciousScores: Array<{
    id: string;
    uid: string;
    displayName: string;
    gameId: string;
    score: number;
    durationSec: number;
    flagReason?: string;
    createdAtMs: number;
  }>;
  flaggedUsers: Array<{
    uid: string;
    displayName: string;
    flags: number;
    lastReason: string;
    suspended: boolean;
  }>;
  recentMysteryHistory: Array<Record<string, unknown>>;
  recentRaceHistory: Array<Record<string, unknown>>;
  catalogTotalCount: number;
}

export async function fetchPetAdminControlOverview(): Promise<{
  analytics: PetAdminOverviewAnalytics;
  auditLogs: PetAdminAuditLogEntry[];
}> {
  return callUniverseApi('/api/pet-admin/overview', 'GET');
}

export interface PetAdminUserRow {
  uid: string;
  displayName: string;
  email: string;
  ownedPetsCount: number;
  equippedPetName: string;
  equippedSpecies: string;
  petXp: number;
  petLevel: number;
  evolutionStage: PetEvolutionStageId;
  suspended: boolean;
  suspiciousFlags: number;
}

export async function searchPetAdminUsers(q = ''): Promise<PetAdminUserRow[]> {
  const res = await callUniverseApi<{ users: PetAdminUserRow[] }>(
    `/api/pet-admin/users?q=${encodeURIComponent(q)}`,
    'GET'
  );
  return res.users || [];
}

export async function inspectPetAdminUser(targetUid: string): Promise<{
  universeProfile: PetUniverseUserProfile;
  petXpProfile: PetXpProfile;
  accountXp: AccountXpSummary | null;
  xpTransactions: Array<Record<string, unknown>>;
  mysteryHistory: Array<Record<string, unknown>>;
  miniGameScores: Array<Record<string, unknown>>;
}> {
  return callUniverseApi(`/api/pet-admin/users/${encodeURIComponent(targetUid)}`, 'GET');
}

export async function runPetAdminUserAction(
  targetUid: string,
  payload: Record<string, unknown>
): Promise<{ universeProfile: PetUniverseUserProfile; audit: PetAdminAuditLogEntry }> {
  return callUniverseApi(`/api/pet-admin/users/${encodeURIComponent(targetUid)}/action`, 'POST', {
    ...payload,
    confirmed: true,
  });
}

export async function previewPetAdminXpCurve(proposedConfig: Partial<PetSystemConfig>): Promise<{
  trackedUsers: number;
  levelIncreaseCount: number;
  levelDecreaseCount: number;
  stageShiftCount: number;
  milestones: Array<{ level: number; currentTotalXp: number; proposedTotalXp: number }>;
}> {
  return callUniverseApi('/api/pet-admin/xp-preview', 'POST', { proposedConfig });
}

export async function runPetAdminGlobalReset(confirmPhrase: string): Promise<{
  resetUsers: number;
  audit: PetAdminAuditLogEntry;
}> {
  return callUniverseApi('/api/pet-admin/global-reset', 'POST', { confirmPhrase });
}
