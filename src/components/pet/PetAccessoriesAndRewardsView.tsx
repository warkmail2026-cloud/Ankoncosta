import React, { useEffect, useMemo, useState } from 'react';
import { Check, Crown, Loader2, Lock, Sparkles, TrendingUp, Zap } from 'lucide-react';
import type {
  PetAccessoryCategory,
  PetEvolutionStageId,
  PetSystemConfig,
  PetUniverseUserProfile,
  PetXpProfile,
} from '../../types';
import {
  advancePetEvolutionServer,
  claimLevelMilestoneReward,
  ensurePetUniverseProfileInitialized,
  fetchAccountXpSummary,
  fetchUniverseProfileFromServer,
  getEquippedPet,
  subscribePetUniverseProfile,
  toggleEquipAccessorySlot,
  purchaseUniverseItemWithXpServer,
} from '../../services/petUniverseService';
import {
  getMergedAccessoriesCatalog,
  PET_LEVEL_REWARDS,
} from '../../services/petUniverseCatalog';
import {
  fetchPetXpProfile,
  getEvolutionStageForLevel,
} from '../../services/petProgressionService';
import { LiveAnimatedPet } from '../LiveAnimatedPet';

interface ViewProps {
  uid: string;
  petConfig?: PetSystemConfig;
  initialTab?: 'wardrobe' | 'evolution' | 'xp';
  onNotice?: (msg: string) => void;
}

export const PetAccessoriesAndRewardsView: React.FC<ViewProps> = ({
  uid,
  petConfig,
  initialTab = 'wardrobe',
  onNotice,
}) => {
  const [tab, setTab] = useState<'wardrobe' | 'evolution' | 'xp'>(initialTab);
  const [profile, setProfile] = useState<PetUniverseUserProfile | null>(null);
  const [xpProf, setXpProf] = useState<PetXpProfile | null>(null);
  const [accountXpAvailable, setAccountXpAvailable] = useState<number>(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void ensurePetUniverseProfileInitialized(uid);
    const unsub = subscribePetUniverseProfile(uid, undefined, (p) => active && setProfile(p));
    void fetchUniverseProfileFromServer()
      .then((res) => {
        if (!active) return;
        setProfile(res.profile);
        setAccountXpAvailable(res.xpSummary.xpAvailable);
        if (res.petXpProfile) setXpProf(res.petXpProfile);
      })
      .catch(() => {});
    void fetchPetXpProfile(uid).then((prof) => active && prof && setXpProf(prof));
    void fetchAccountXpSummary()
      .then((s) => active && setAccountXpAvailable(s.xpAvailable))
      .catch(() => {});
    const onXpEvt = (e: Event) => {
      const rem = (e as CustomEvent<{ xpRemaining?: number }>).detail?.xpRemaining;
      if (typeof rem === 'number') setAccountXpAvailable(rem);
    };
    window.addEventListener('nexus:account-xp-updated', onXpEvt);
    return () => {
      active = false;
      unsub();
      window.removeEventListener('nexus:account-xp-updated', onXpEvt);
    };
  }, [uid]);

  const level = Math.max(1, xpProf?.level || 1);
  const equippedPet = profile ? getEquippedPet(profile) : undefined;
  const ownedAccSet = new Set(profile?.ownedAccessoryIds || []);
  const accessories = useMemo(
    () => getMergedAccessoriesCatalog(petConfig?.universeConfig),
    [petConfig?.universeConfig]
  );

  const handleBuyOrEquip = async (acc: (typeof accessories)[number]) => {
    if (busyId) return;
    setBusyId(acc.id);
    try {
      if (ownedAccSet.has(acc.id)) {
        await toggleEquipAccessorySlot({
          uid,
          category: acc.category,
          accessoryId: acc.id,
        });
        onNotice?.(`Updated accessory slot (${acc.name})!`);
      } else {
        const res = await purchaseUniverseItemWithXpServer({
          kind: 'accessory',
          itemId: acc.id,
        });
        setProfile(res.profile);
        setAccountXpAvailable(res.xpRemaining);
        await toggleEquipAccessorySlot({
          uid,
          category: acc.category,
          accessoryId: acc.id,
        }).catch(() => {});
        onNotice?.(`Purchased & equipped ${acc.name} using Account XP!`);
      }
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not unlock/equip accessory.');
    } finally {
      setBusyId(null);
    }
  };

  const handleClaimLevel = async (def: (typeof PET_LEVEL_REWARDS)[number]) => {
    if (busyId) return;
    setBusyId(`lvl_${def.level}`);
    try {
      const res = await claimLevelMilestoneReward({
        uid,
        level: def.level,
        currentLevel: level,
      });
      onNotice?.(`Unlocked Level ${def.level} Milestone Reward! ${res.unlockedAccessoryId ? 'Bonus accessory unlocked!' : ''}`);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not claim milestone.');
    } finally {
      setBusyId(null);
    }
  };

  const currentStage = getEvolutionStageForLevel(level, petConfig);
  const evolutionStages = useMemo(() => {
    const raw = (petConfig?.evolutionStages || []).filter((s) => s.enabled !== false);
    if (raw.length > 0) return raw;
    return [
      { id: 'baby' as PetEvolutionStageId, name: 'Baby Form', minLevel: 1, emoji: '🥚', auraClass: 'none', scaleBonus: 1, xpCost: 0 },
      { id: 'advanced' as PetEvolutionStageId, name: 'Advanced Form', minLevel: 11, emoji: '🌱', auraClass: 'soft', scaleBonus: 1.08, xpCost: 120 },
      { id: 'elite' as PetEvolutionStageId, name: 'Elite Form', minLevel: 26, emoji: '🔥', auraClass: 'glow', scaleBonus: 1.15, xpCost: 300 },
      { id: 'legendary' as PetEvolutionStageId, name: 'Legendary Form', minLevel: 41, emoji: '👑', auraClass: 'legendary', scaleBonus: 1.24, xpCost: 600 },
    ];
  }, [petConfig?.evolutionStages]);

  const handleConfirmEvolve = async (targetStageId: PetEvolutionStageId, targetLabel: string) => {
    if (!equippedPet || busyId) return;
    setBusyId(`evolve_${targetStageId}`);
    try {
      const res = await advancePetEvolutionServer({ stageId: targetStageId });
      setProfile(res.profile);
      if (typeof res.xpRemaining === 'number') setAccountXpAvailable(res.xpRemaining);
      onNotice?.(`${equippedPet.nickname} evolved into ${targetLabel}!`);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Evolution step could not be completed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('wardrobe')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
              tab === 'wardrobe' ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#AEBAC1]'
            }`}
          >
            👗 Pet Fashion Wardrobe
          </button>
          <button
            type="button"
            onClick={() => setTab('xp')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
              tab === 'xp' ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#AEBAC1]'
            }`}
          >
            ⚡ Pet XP &amp; Milestones
          </button>
          <button
            type="button"
            onClick={() => setTab('evolution')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 ${
              tab === 'evolution' ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#AEBAC1]'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" /> Evolution (Lv.{level})
          </button>
        </div>

        <span className="text-[11px] font-bold text-amber-300 flex items-center gap-1 tabular-nums">
          <Zap className="w-3.5 h-3.5" /> {accountXpAvailable.toLocaleString()} Account XP
        </span>
      </div>

      {tab === 'evolution' && (
        <div className="space-y-3">
          <div className="p-4 rounded-2xl bg-[#111B21] border border-[#25D366]/35 flex flex-col items-center gap-2 text-center">
            <LiveAnimatedPet
              species={equippedPet?.species || 'cat'}
              size={86}
              equippedSlots={equippedPet?.equippedSlots}
              evolutionStage={equippedPet?.evolvedStageOverride || currentStage.id}
            />
            <h4 className="text-sm font-bold text-[#E9EDEF]">
              {equippedPet?.nickname || 'Your Pet'} · Level {level}
            </h4>
            <p className="text-xs text-[#25D366] font-semibold">
              Active Stage: {currentStage.emoji} {equippedPet?.evolvedStageOverride ? equippedPet.evolvedStageOverride.toUpperCase() : currentStage.name}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {evolutionStages.map((st) => {
              const unlocked = level >= st.minLevel;
              const isActive = (equippedPet?.evolvedStageOverride || currentStage.id) === st.id;
              const xpCost = Math.max(0, Number((st as { xpCost?: number }).xpCost || 0));
              const busy = busyId === `evolve_${st.id}`;

              return (
                <div
                  key={st.id}
                  className={`p-3.5 rounded-2xl bg-[#111B21] border ${
                    isActive ? 'border-[#25D366]' : 'border-[#2A3942]'
                  } flex items-center justify-between gap-2`}
                >
                  <div>
                    <p className="text-xs font-bold text-[#E9EDEF]">
                      {st.emoji} {st.name}
                    </p>
                    <p className="text-[11px] text-[#8696A0]">
                      Requires Lv.{st.minLevel}+ · {xpCost > 0 ? `${xpCost} Account XP` : 'Free Form'}
                    </p>
                    {(st as { unlockedAbilityName?: string }).unlockedAbilityName && (
                      <p className="text-[10px] text-[#25D366]">
                        Unlocks: {(st as { unlockedAbilityName?: string }).unlockedAbilityName}
                      </p>
                    )}
                  </div>
                  {unlocked ? (
                    <button
                      type="button"
                      disabled={busy || isActive || accountXpAvailable < xpCost}
                      onClick={() => void handleConfirmEvolve(st.id, st.name)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold ${
                        isActive
                          ? 'bg-[#25D366]/20 text-[#25D366]'
                          : 'bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] disabled:opacity-50'
                      }`}
                    >
                      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isActive ? 'Active Stage' : 'Evolve Now'}
                    </button>
                  ) : (
                    <span className="px-2.5 py-1 rounded-xl bg-[#202C33] text-[#8696A0] text-[11px] flex items-center gap-1">
                      <Lock className="w-3 h-3" /> Lv.{st.minLevel}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'wardrobe' && (
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
            9 Fashion Slots — Unlock with Account XP
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {accessories.map((acc) => {
              const owned = ownedAccSet.has(acc.id);
              const unlocked = level >= acc.minLevel;
              const equipped = equippedPet?.equippedSlots?.[acc.category as PetAccessoryCategory] === acc.id;
              const priceXp = Math.max(0, Math.round(acc.priceXp ?? acc.priceCoins ?? 0));
              const busy = busyId === acc.id;

              return (
                <div
                  key={acc.id}
                  className={`p-3.5 rounded-2xl bg-[#111B21] border ${
                    equipped ? 'border-[#25D366]' : 'border-[#2A3942]'
                  } flex items-center justify-between gap-3`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-11 h-11 rounded-xl bg-[#182229] border border-[#2A3942] flex items-center justify-center text-xl shrink-0">
                      {acc.emoji}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h5 className="text-xs font-bold text-[#E9EDEF] truncate">{acc.name}</h5>
                        <span className="text-[10px] font-mono text-[#8696A0]">Lv.{acc.minLevel}+</span>
                      </div>
                      <p className="text-[11px] text-[#8696A0] truncate">{acc.description}</p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {!unlocked ? (
                      <span className="px-2.5 py-1 rounded-xl bg-[#202C33] text-[#8696A0] text-xs flex items-center gap-1">
                        <Lock className="w-3 h-3" /> Lv.{acc.minLevel}
                      </span>
                    ) : equipped ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleBuyOrEquip(acc)}
                        className="px-3 py-1.5 rounded-xl bg-[#25D366]/20 text-[#25D366] text-xs font-bold flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" /> Unequip
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy || (!owned && accountXpAvailable < priceXp)}
                        onClick={() => void handleBuyOrEquip(acc)}
                        className="px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold flex items-center gap-1 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        <span>{owned ? 'Equip' : `${priceXp} XP`}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'xp' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-2xl bg-[#111B21] border border-[#2A3942]">
              <p className="text-[11px] text-[#8696A0]">Companion Level</p>
              <p className="text-base font-bold text-[#25D366]">Lv.{level}</p>
            </div>
            <div className="p-3 rounded-2xl bg-[#111B21] border border-[#2A3942]">
              <p className="text-[11px] text-[#8696A0]">Total Pet XP</p>
              <p className="text-base font-bold text-sky-300 tabular-nums">{(xpProf?.totalXp || 0).toLocaleString()}</p>
            </div>
            <div className="p-3 rounded-2xl bg-[#111B21] border border-[#2A3942]">
              <p className="text-[11px] text-[#8696A0]">Daily Pet XP</p>
              <p className="text-base font-bold text-amber-300 tabular-nums">{xpProf?.dailyXpEarned || 0}</p>
            </div>
            <div className="p-3 rounded-2xl bg-[#111B21] border border-[#2A3942]">
              <p className="text-[11px] text-[#8696A0]">Login Streak</p>
              <p className="text-base font-bold text-rose-300 tabular-nums">{xpProf?.loginStreakDays || 0} days</p>
            </div>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
              Level Milestone Rewards
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {PET_LEVEL_REWARDS.map((def) => {
                const claimed = (profile?.claimedLevelRewards || []).includes(def.level);
                const eligible = level >= def.level;
                const busy = busyId === `lvl_${def.level}`;

                return (
                  <div
                    key={def.level}
                    className={`p-3.5 rounded-2xl bg-[#111B21] border ${
                      claimed ? 'border-[#25D366]/40' : 'border-[#2A3942]'
                    } flex items-center justify-between gap-3`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center text-lg shrink-0">
                        {def.badgeEmoji}
                      </span>
                      <div className="min-w-0">
                        <h5 className="text-xs font-bold text-[#E9EDEF] truncate">
                          Lv.{def.level}: {def.title}
                        </h5>
                        <p className="text-[11px] text-[#8696A0] truncate">{def.description}</p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {claimed ? (
                        <span className="px-2.5 py-1 rounded-xl bg-[#25D366]/20 text-[#25D366] text-xs font-bold flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Claimed
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!eligible || busy}
                          onClick={() => void handleClaimLevel(def)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 ${
                            eligible
                              ? 'bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A]'
                              : 'bg-[#202C33] text-[#8696A0] opacity-60'
                          }`}
                        >
                          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crown className="w-3.5 h-3.5" />}
                          <span>{eligible ? 'Claim Unlock' : `Lv.${def.level}`}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
