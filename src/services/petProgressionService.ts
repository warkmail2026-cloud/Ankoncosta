import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { resolveApiUrl } from './apiClient';
import {
  DEFAULT_PET_SYSTEM_CONFIG,
  type PetSystemConfig,
  type PetXpProfileRecord,
  type PetXpTransactionRecord,
  type PetXpTxSource,
  type VirtualPetSpecies,
} from '../types';
import {
  computePetLevelState,
  getEffectiveXpConfig,
  getEvolutionStageForLevel,
  getPetDateKey,
  type EvaluateXpResult,
} from './petXpEngine';

export * from './petXpEngine';

// ============================================================
// IN-MEMORY RAPID-TAP SPAM TRACKER (THROTTLES BEFORE FIRESTORE!)
// ============================================================
const tapWindowMap = new Map<string, number[]>();
const lastClientCooldownMs = new Map<string, number>();

export function checkClientTapAntiSpam(
  uid: string,
  config: PetSystemConfig
): { ok: boolean; isSuspiciousBurst: boolean; cooldownRemainingSec: number } {
  const xpCfg = getEffectiveXpConfig(config);
  const now = Date.now();
  const windowMs = xpCfg.suspiciousTapWindowSec * 1000;
  const prevHits = (tapWindowMap.get(uid) || []).filter((t) => now - t <= windowMs);
  prevHits.push(now);
  tapWindowMap.set(uid, prevHits);

  const isSuspiciousBurst = prevHits.length >= xpCfg.suspiciousTapThreshold;
  const lastMs = lastClientCooldownMs.get(uid) || 0;
  const cooldownMs = xpCfg.xpCooldownSec * 1000;
  if (lastMs > 0 && now - lastMs < cooldownMs) {
    return {
      ok: false,
      isSuspiciousBurst,
      cooldownRemainingSec: Math.max(1, Math.ceil((cooldownMs - (now - lastMs)) / 1000)),
    };
  }
  return { ok: true, isSuspiciousBurst, cooldownRemainingSec: 0 };
}

function makeUniqueTxId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

// ============================================================
// SECURE ATOMIC FIRESTORE TRANSACTIONS
// ============================================================

export interface PetXpTxOutcome extends EvaluateXpResult {
  profile: PetXpProfileRecord | null;
  transactionId?: string;
}

export async function runSecurePetXpReward(params: {
  source: PetXpTxSource;
  chatId?: string;
  petName?: string;
  species?: VirtualPetSpecies;
  displayName?: string;
  email?: string;
  deterministicTxId?: string;
  rewardKeyForDay?: string;
  achievementMeta?: { id: string; title: string; emoji: string; rewardXp: number };
  bypassCooldown?: boolean;
  configFallback?: PetSystemConfig;
}): Promise<PetXpTxOutcome> {
  const user = auth.currentUser;
  if (!user?.uid) {
    throw new Error('Sign in required to claim Pet XP bonus.');
  }
  const token = await user.getIdToken();
  const res = await fetch(resolveApiUrl('/api/pet-xp/claim-bonus'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      source: params.source,
      chatId: params.chatId,
      petName: params.petName,
      species: params.species,
      displayName: params.displayName,
      deterministicTxId: params.deterministicTxId,
      rewardKeyForDay: params.rewardKeyForDay,
      achievementMeta: params.achievementMeta,
    }),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string } & Partial<PetXpTxOutcome>;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not verify bonus XP on server.');
  }
  if (data.allowed && typeof window !== 'undefined' && data.profile) {
    window.dispatchEvent(
      new CustomEvent('nexus:pet-xp-awarded', {
        detail: {
          ok: true,
          profile: data.profile,
          evaluated: {
            allowed: Boolean(data.allowed),
            status: data.status || 'approved',
            isSuspicious: false,
            xpAwarded: data.xpAwarded || 0,
            components: [{ source: params.source, label: params.achievementMeta?.title || params.source, xp: data.xpAwarded || 0 }],
            newXp: data.newXp || data.profile.totalXp,
            newLevel: data.newLevel || data.profile.level,
            previousLevel: data.previousLevel || data.profile.level,
            leveledUp: Boolean(data.leveledUp),
            evolved: Boolean(data.evolved),
            previousStage: data.previousStage || 'baby',
            newStage: data.newStage || 'baby',
            dailyXpEarned: data.dailyXpEarned || data.profile.dailyXpEarned,
            dailyXpRemaining: data.dailyXpRemaining || 0,
            cooldownRemainingSec: 0,
            messageHash: '',
            recentTimestamps: [],
            reason: data.message || 'Bonus XP awarded',
          },
          levelState: computePetLevelState(data.profile.totalXp, params.configFallback),
        },
      })
    );
  }
  const st = getEvolutionStageForLevel(data.profile?.level || 1, params.configFallback);
  return {
    allowed: Boolean(data.allowed),
    status: data.status || 'rejected_disabled',
    xpAwarded: data.xpAwarded || 0,
    newXp: data.newXp || 0,
    newLevel: data.newLevel || 1,
    previousLevel: data.previousLevel || 1,
    leveledUp: Boolean(data.leveledUp),
    evolved: Boolean(data.evolved),
    previousStage: data.previousStage || st.id,
    newStage: data.newStage || st.id,
    dailyXpEarned: data.dailyXpEarned || 0,
    dailyXpRemaining: data.dailyXpRemaining ?? getEffectiveXpConfig(params.configFallback).dailyXpLimit,
    cooldownRemainingSec: data.cooldownRemainingSec || 0,
    message: data.message || 'Bonus check finished.',
    profile: data.profile || null,
    transactionId: data.transactionId,
  };
}

export async function flagSuspiciousPetTapActivity(_params: {
  chatId?: string;
  petName?: string;
  reason?: string;
}): Promise<void> {
  // Tapping never earns XP; rapid taps are ignored harmlessly without writing fake XP docs.
}

export async function fetchPetXpProfile(uid: string): Promise<PetXpProfileRecord | null> {
  if (!uid) return null;
  let firestoreProf: PetXpProfileRecord | null = null;
  try {
    const snap = await getDoc(doc(db, 'pet_xp_profiles', uid));
    if (snap.exists()) firestoreProf = snap.data() as PetXpProfileRecord;
  } catch {
    firestoreProf = null;
  }

  // Merge verified Express server XP profile when signed in as owner (covers AI Studio preview & APK)
  try {
    const curUser = auth.currentUser;
    if (curUser?.uid === uid) {
      const token = await curUser.getIdToken();
      const res = await fetch(resolveApiUrl('/api/pet-xp/profile'), {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; profile?: PetXpProfileRecord };
        if (data?.ok && data.profile) {
          if (!firestoreProf) return data.profile;
          return (data.profile.updatedAtMs || 0) >= (firestoreProf.updatedAtMs || 0)
            ? data.profile
            : firestoreProf;
        }
      }
    }
  } catch {
    // Fallback to Firestore profile
  }
  return firestoreProf;
}

export async function fetchUserPetXpTransactions(
  uid: string,
  maxItems = 25
): Promise<PetXpTransactionRecord[]> {
  if (!uid) return [];
  const merged = new Map<string, PetXpTransactionRecord>();

  try {
    const q = query(
      collection(db, 'pet_xp_transactions'),
      where('uid', '==', uid),
      orderBy('createdAtMs', 'desc'),
      limit(Math.min(60, maxItems))
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const row = d.data() as PetXpTransactionRecord;
      merged.set(row.id || d.id, row);
    }
  } catch {
    // ignore index/network error and fall back to backend API
  }

  try {
    const curUser = auth.currentUser;
    if (curUser?.uid === uid) {
      const token = await curUser.getIdToken();
      const res = await fetch(resolveApiUrl('/api/pet-xp/profile'), {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; transactions?: PetXpTransactionRecord[] };
        if (data?.ok && Array.isArray(data.transactions)) {
          for (const tx of data.transactions) {
            if (!merged.has(tx.id)) merged.set(tx.id, tx);
          }
        }
      }
    }
  } catch {
    // ignore
  }

  return Array.from(merged.values())
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    .slice(0, maxItems);
}

// ============================================================
// ADMIN XP MANAGEMENT & ANALYTICS
// ============================================================

export async function fetchAllPetXpProfilesAdmin(): Promise<PetXpProfileRecord[]> {
  const byUid = new Map<string, PetXpProfileRecord>();
  try {
    const q = query(collection(db, 'pet_xp_profiles'), orderBy('totalXp', 'desc'), limit(250));
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const row = d.data() as PetXpProfileRecord;
      byUid.set(row.uid || d.id, row);
    }
  } catch {
    // Continue to server API merge
  }
  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      const res = await fetch(resolveApiUrl('/api/pet-xp/admin/overview'), {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; profiles?: PetXpProfileRecord[] };
        if (data?.ok && Array.isArray(data.profiles)) {
          for (const p of data.profiles) {
            const existing = byUid.get(p.uid);
            if (!existing || (p.updatedAtMs || 0) >= (existing.updatedAtMs || 0)) {
              byUid.set(p.uid, p);
            }
          }
        }
      }
    }
  } catch {
    // ignore
  }
  return Array.from(byUid.values()).sort((a, b) => (b.totalXp || 0) - (a.totalXp || 0));
}

export async function fetchPetXpTransactionsAdmin(maxItems = 120): Promise<PetXpTransactionRecord[]> {
  const merged = new Map<string, PetXpTransactionRecord>();
  try {
    const q = query(
      collection(db, 'pet_xp_transactions'),
      orderBy('createdAtMs', 'desc'),
      limit(Math.min(250, maxItems))
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const row = d.data() as PetXpTransactionRecord;
      merged.set(row.id || d.id, row);
    }
  } catch {
    // Continue to server API merge
  }
  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      const res = await fetch(resolveApiUrl('/api/pet-xp/admin/overview'), {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; transactions?: PetXpTransactionRecord[] };
        if (data?.ok && Array.isArray(data.transactions)) {
          for (const tx of data.transactions) {
            if (!merged.has(tx.id)) merged.set(tx.id, tx);
          }
        }
      }
    }
  } catch {
    // ignore
  }
  return Array.from(merged.values())
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    .slice(0, maxItems);
}

export async function adminAdjustPetXpTransaction(params: {
  targetUid: string;
  targetDisplayName?: string;
  targetEmail?: string;
  deltaXp: number;
  resetAll?: boolean;
  reason?: string;
  config?: PetSystemConfig;
}): Promise<PetXpProfileRecord> {
  const adminUser = auth.currentUser;
  if (!adminUser?.uid) throw new Error('Admin sign-in required.');
  if (!params.targetUid.trim()) throw new Error('Target user UID is required.');

  const uid = params.targetUid.trim();
  const nowMs = Date.now();
  const todayKey = getPetDateKey(nowMs);
  const txId = makeUniqueTxId(params.resetAll ? 'adm_reset' : params.deltaXp >= 0 ? 'adm_add' : 'adm_sub');
  const profileRef = doc(db, 'pet_xp_profiles', uid);
  const txRef = doc(db, 'pet_xp_transactions', txId);

  const updated = await runTransaction(db, async (trx) => {
    const snap = await trx.get(profileRef);
    const prev = snap.exists() ? (snap.data() as PetXpProfileRecord) : null;
    const prevXp = Math.max(0, Number(prev?.totalXp || 0));
    const prevLv = Math.max(1, Number(prev?.level || 1));
    const cfg = params.config || DEFAULT_PET_SYSTEM_CONFIG;

    const newXp = params.resetAll ? 0 : Math.max(0, Math.min(10000000, prevXp + Math.round(params.deltaXp)));
    const nextState = computePetLevelState(newXp, cfg);

    const nextProfile: PetXpProfileRecord = {
      uid,
      displayName: (params.targetDisplayName || prev?.displayName || '').slice(0, 80),
      email: (params.targetEmail || prev?.email || '').slice(0, 120),
      petName: (prev?.petName || 'Mochi').slice(0, 32),
      species: prev?.species || 'cat',
      totalXp: newXp,
      level: params.resetAll ? 1 : nextState.level,
      evolutionStage: params.resetAll ? 'baby' : nextState.evolutionStage.id,
      dailyDateKey: params.resetAll ? todayKey : prev?.dailyDateKey || todayKey,
      dailyXpEarned: params.resetAll ? 0 : prev?.dailyXpEarned || 0,
      dailyTouchCount: params.resetAll ? 0 : prev?.dailyTouchCount || 0,
      dailyCareCount: params.resetAll ? 0 : prev?.dailyCareCount || 0,
      dailyPlayCount: params.resetAll ? 0 : prev?.dailyPlayCount || 0,
      dailyChatMessagesXp: params.resetAll ? 0 : prev?.dailyChatMessagesXp || 0,
      totalChatMessagesXp: params.resetAll ? 0 : prev?.totalChatMessagesXp || 0,
      dailyClaimedRewards: params.resetAll ? [] : prev?.dailyClaimedRewards || [],
      unlockedAchievementIds: params.resetAll ? [] : prev?.unlockedAchievementIds || [],
      claimedAchievementIds: params.resetAll ? [] : prev?.claimedAchievementIds || [],
      achievementHistory: params.resetAll ? [] : prev?.achievementHistory || [],
      lastXpAtMs: params.resetAll ? 0 : prev?.lastXpAtMs || 0,
      lastTouchAtMs: params.resetAll ? 0 : prev?.lastTouchAtMs || 0,
      lastCareAtMs: params.resetAll ? 0 : prev?.lastCareAtMs || 0,
      suspiciousCount: params.resetAll ? 0 : prev?.suspiciousCount || 0,
      updatedAtMs: nowMs,
    };

    const txRecord: PetXpTransactionRecord = {
      id: txId,
      uid,
      userEmail: (params.targetEmail || prev?.email || '').slice(0, 120),
      displayName: (params.targetDisplayName || prev?.displayName || '').slice(0, 80),
      petName: nextProfile.petName,
      source: params.resetAll ? 'admin_reset' : params.deltaXp >= 0 ? 'admin_add' : 'admin_deduct',
      xpDelta: newXp - prevXp,
      previousXp: prevXp,
      newXp,
      previousLevel: prevLv,
      newLevel: nextProfile.level,
      dateKey: todayKey,
      status: 'approved',
      reason: (params.reason || (params.resetAll ? 'Admin reset progression' : 'Admin XP adjustment')).slice(0, 120),
      actorUid: adminUser.uid,
      createdAtMs: nowMs,
    };

    trx.set(profileRef, { ...nextProfile, updatedAt: serverTimestamp() });
    trx.set(txRef, { ...txRecord, createdAt: serverTimestamp() });
    return nextProfile;
  });

  // Also sync Express server XP store so both backends remain consistent
  try {
    const token = await adminUser.getIdToken();
    await fetch(resolveApiUrl('/api/pet-xp/admin/adjust'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        targetUid: uid,
        targetDisplayName: params.targetDisplayName,
        targetEmail: params.targetEmail,
        deltaXp: params.deltaXp,
        resetAll: Boolean(params.resetAll),
        reason: params.reason || 'Admin XP adjustment',
        syncExactTotalXp: updated.totalXp,
      }),
    });
  } catch {
    // Non-fatal
  }

  return updated;
}
