import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  Clock,
  Flame,
  Heart,
  Loader2,
  Lock,
  Moon,
  Play,
  Sparkles,
  Utensils,
  Zap,
} from 'lucide-react';
import type {
  OwnedPetInstance,
  PetAbilityDefinition,
  PetAbilityType,
  PetAnimationState,
  PetSystemConfig,
  PetUniverseUserProfile,
  PetXpProfile,
} from '../../types';
import {
  activatePetAbilityServer,
  ensurePetUniverseProfileInitialized,
  fetchAccountXpSummary,
  fetchUniverseProfileFromServer,
  getEquippedPet,
  performUniverseCareServer,
  subscribePetUniverseProfile,
  upgradePetAbilityServer,
} from '../../services/petUniverseService';
import {
  computeAbilityEffectValue,
  getMergedPetCatalog,
  getResolvedAbilitiesForPet,
  PET_RARITY_META,
} from '../../services/petUniverseCatalog';
import { fetchPetXpProfile, getEvolutionStageForLevel } from '../../services/petProgressionService';
import { LiveAnimatedPet } from '../LiveAnimatedPet';

interface ViewProps {
  uid: string;
  userName?: string;
  petConfig?: PetSystemConfig;
  initialTab?: 'profile' | 'care' | 'animation';
  onNotice?: (msg: string) => void;
}

const ABILITY_TYPE_META: Record<PetAbilityType, { label: string; color: string; badgeBg: string }> = {
  passive: { label: 'Passive', color: 'text-sky-300', badgeBg: 'bg-sky-500/15 border-sky-500/35' },
  active: { label: 'Active', color: 'text-emerald-300', badgeBg: 'bg-emerald-500/15 border-emerald-500/35' },
  special: { label: 'Special', color: 'text-violet-300', badgeBg: 'bg-violet-500/15 border-violet-500/35' },
  exclusive: { label: 'Exclusive', color: 'text-amber-300', badgeBg: 'bg-amber-500/15 border-amber-500/35' },
  evolution: { label: 'Evolution', color: 'text-rose-300', badgeBg: 'bg-rose-500/15 border-rose-500/35' },
};

const ANIM_STATES: PetAnimationState[] = [
  'idle',
  'walking',
  'jumping',
  'sleeping',
  'happy',
  'excited',
  'playing',
];

export const PetProfileAndCareView: React.FC<ViewProps> = ({
  uid,
  userName,
  petConfig,
  initialTab = 'profile',
  onNotice,
}) => {
  const [tab, setTab] = useState<'profile' | 'care' | 'animation'>(initialTab);
  const [profile, setProfile] = useState<PetUniverseUserProfile | null>(null);
  const [petXp, setPetXp] = useState<PetXpProfile | null>(null);
  const [accountXpAvailable, setAccountXpAvailable] = useState<number>(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Animation stage controls
  const [animState, setAnimState] = useState<PetAnimationState>('idle');
  const [stageScale, setStageScale] = useState(1.25);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void ensurePetUniverseProfileInitialized(uid, userName);
    const unsub = subscribePetUniverseProfile(uid, userName, (p) => {
      if (active) setProfile(p);
    });
    void fetchUniverseProfileFromServer()
      .then((res) => {
        if (!active) return;
        setProfile(res.profile);
        setAccountXpAvailable(res.xpSummary.xpAvailable);
        if (res.petXpProfile) setPetXp(res.petXpProfile);
      })
      .catch(() => {});
    void fetchPetXpProfile(uid).then((xp) => {
      if (active && xp) setPetXp(xp);
    });
    void fetchAccountXpSummary()
      .then((s) => {
        if (active) setAccountXpAvailable(s.xpAvailable);
      })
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
  }, [uid, userName]);

  const equippedPet: OwnedPetInstance | undefined = useMemo(
    () => (profile ? getEquippedPet(profile) : undefined),
    [profile]
  );
  const catalogMeta = useMemo(
    () => getMergedPetCatalog(petConfig?.universeConfig, true).find((c) => c.id === equippedPet?.catalogId),
    [petConfig?.universeConfig, equippedPet?.catalogId]
  );
  const petLevel = Math.max(1, petXp?.level || 1);
  const stage = useMemo(
    () => getEvolutionStageForLevel(petLevel, petConfig),
    [petLevel, petConfig]
  );

  const abilities: PetAbilityDefinition[] = useMemo(() => {
    if (!equippedPet) return [];
    return getResolvedAbilitiesForPet(equippedPet.catalogId, petConfig?.universeConfig);
  }, [equippedPet, petConfig?.universeConfig]);

  const maxCapPct = petConfig?.universeConfig?.maxGlobalAbilityBonusPct || 45;

  const handleActivateAbility = async (ab: PetAbilityDefinition) => {
    if (!equippedPet || busyId) return;
    setBusyId(`act_${ab.id}`);
    try {
      const res = await activatePetAbilityServer({
        petInstanceId: equippedPet.instanceId,
        abilityId: ab.id,
      });
      setProfile(res.profile);
      setAnimState('excited');
      onNotice?.(`Activated ${ab.name}! (+${res.effectValue}% boost active)`);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Unable to activate ability.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpgradeAbility = async (ab: PetAbilityDefinition) => {
    if (!equippedPet || busyId) return;
    setBusyId(`upg_${ab.id}`);
    try {
      const res = await upgradePetAbilityServer({
        petInstanceId: equippedPet.instanceId,
        abilityId: ab.id,
      });
      setProfile(res.profile);
      setAccountXpAvailable(res.xpRemaining);
      setAnimState('happy');
      onNotice?.(`Upgraded ${ab.name} to Lv.${res.newUpgradeLevel} (+${res.newEffectValue}% power)!`);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Unable to upgrade ability.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCareAction = async (action: 'feed' | 'play' | 'sleep' | 'hug') => {
    if (busyId) return;
    setBusyId(`care_${action}`);
    try {
      const res = await performUniverseCareServer({ action });
      setProfile(res.profile);
      setAnimState(
        action === 'sleep' ? 'sleeping' : action === 'play' ? 'playing' : 'happy'
      );
      onNotice?.(
        `Care "${action}" complete! Happiness ${res.pet.careHappiness}%${
          res.moodBonusPct > 0 ? ` (+${res.moodBonusPct}% Ability Boost)` : ''
        }`
      );
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not complete Pet Care action.');
    } finally {
      setBusyId(null);
    }
  };

  const rarityMeta = equippedPet ? PET_RARITY_META[equippedPet.rarity] || PET_RARITY_META.Common : PET_RARITY_META.Common;

  return (
    <div className="space-y-4">
      {/* Navigation Tabs */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#111B21] border border-[#2A3942] text-xs">
        <button
          type="button"
          onClick={() => setTab('profile')}
          className={`py-2 rounded-xl font-semibold ${
            tab === 'profile' ? 'bg-[#25D366] text-[#0B141A]' : 'text-[#AEBAC1] hover:bg-[#202C33]'
          }`}
        >
          🐾 Pet Profile &amp; Abilities
        </button>
        <button
          type="button"
          onClick={() => setTab('care')}
          className={`py-2 rounded-xl font-semibold ${
            tab === 'care' ? 'bg-[#25D366] text-[#0B141A]' : 'text-[#AEBAC1] hover:bg-[#202C33]'
          }`}
        >
          🍎 Pet Care Station
        </button>
        <button
          type="button"
          onClick={() => setTab('animation')}
          className={`py-2 rounded-xl font-semibold ${
            tab === 'animation' ? 'bg-[#25D366] text-[#0B141A]' : 'text-[#AEBAC1] hover:bg-[#202C33]'
          }`}
        >
          ✨ Live Animation
        </button>
      </div>

      {tab === 'profile' && equippedPet && (
        <div className="space-y-4">
          {/* Active Pet Hero Profile Card */}
          <div className="p-4 rounded-2xl bg-[#111B21] border border-[#25D366]/35 flex flex-col sm:flex-row items-center gap-4">
            <div className="w-24 h-24 rounded-2xl bg-[#182229] border border-[#2A3942] flex items-center justify-center shrink-0">
              <LiveAnimatedPet
                species={equippedPet.species}
                state={animState}
                size={76}
                equippedSlots={equippedPet.equippedSlots}
                evolutionStage={equippedPet.evolvedStageOverride || stage.id}
              />
            </div>

            <div className="flex-1 min-w-0 w-full space-y-2 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <h4 className="text-base font-bold text-[#E9EDEF] truncate">{equippedPet.nickname}</h4>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${rarityMeta.bg} ${rarityMeta.color} ${rarityMeta.border}`}>
                  {equippedPet.rarity}
                </span>
                <span className="text-xs font-semibold text-[#25D366]">
                  Lv.{petLevel} · {stage.emoji} {stage.name}
                </span>
              </div>

              <p className="text-xs text-[#8696A0]">
                {catalogMeta?.description || `${equippedPet.species} companion`} · Serial {equippedPet.serialCode || 'STARTER'}
              </p>

              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                <div className="p-2 rounded-xl bg-[#182229] border border-[#2A3942]">
                  <p className="text-[#8696A0]">Happiness</p>
                  <p className="font-bold text-rose-300 tabular-nums">{equippedPet.careHappiness ?? 85}%</p>
                </div>
                <div className="p-2 rounded-xl bg-[#182229] border border-[#2A3942]">
                  <p className="text-[#8696A0]">Hunger</p>
                  <p className="font-bold text-amber-300 tabular-nums">{equippedPet.careHunger ?? 80}%</p>
                </div>
                <div className="p-2 rounded-xl bg-[#182229] border border-[#2A3942]">
                  <p className="text-[#8696A0]">Energy</p>
                  <p className="font-bold text-[#25D366] tabular-nums">{equippedPet.careEnergy ?? 90}%</p>
                </div>
              </div>
            </div>
          </div>

          {/* 5-Tier Ability System */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-xs font-bold uppercase tracking-wider text-[#8696A0] flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-[#25D366]" />
                <span>5-Tier Companion Abilities ({abilities.length})</span>
              </h5>
              <span className="text-[11px] font-semibold text-amber-300 tabular-nums">
                Upgrade Balance: {accountXpAvailable.toLocaleString()} Account XP
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {abilities.map((ab) => {
                const tMeta = ABILITY_TYPE_META[ab.abilityType] || ABILITY_TYPE_META.passive;
                const lockedByAdmin = (equippedPet.lockedAbilityIds || []).includes(ab.id);
                const unlocked =
                  !lockedByAdmin &&
                  (petLevel >= ab.unlockLevel || (equippedPet.unlockedAbilityIds || []).includes(ab.id));
                const upLv = equippedPet.abilityUpgradeLevels?.[ab.id] || 1;
                const effectPct = computeAbilityEffectValue(ab, upLv, maxCapPct);
                const activeUntil = equippedPet.activeBuffsUntilMs?.[ab.id] || 0;
                const isBuffActive = ab.abilityType === 'passive' || ab.abilityType === 'evolution' || activeUntil > nowMs;
                const lastCd = equippedPet.abilityCooldowns?.[ab.id] || 0;
                const remCdSec = Math.max(0, Math.ceil((lastCd + ab.cooldownSec * 1000 - nowMs) / 1000));
                const nextUpgCost = Math.max(10, Math.round((ab.upgradeCostXp || 50) * upLv));
                const canUpgrade = unlocked && upLv < (ab.maxUpgradeLevel || 5);

                return (
                  <div
                    key={ab.id}
                    className={`p-3.5 rounded-2xl bg-[#111B21] border ${
                      isBuffActive && unlocked ? 'border-[#25D366]/55' : 'border-[#2A3942]'
                    } flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-lg">{ab.emoji || '✨'}</span>
                        <h6 className="text-xs font-bold text-[#E9EDEF]">{ab.name}</h6>
                        <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${tMeta.badgeBg} ${tMeta.color}`}>
                          {tMeta.label}
                        </span>
                        <span className="text-[10px] font-mono text-[#25D366]">
                          Tier {upLv}/{ab.maxUpgradeLevel} (+{effectPct}%)
                        </span>
                      </div>
                      <p className="text-[11px] text-[#8696A0]">{ab.description}</p>
                      <p className="text-[10px] text-[#8696A0]">
                        Unlock Lv.{ab.unlockLevel} · Cooldown {ab.cooldownSec > 0 ? `${ab.cooldownSec}s` : 'Always On'}
                        {activeUntil > nowMs ? ` · Active for ${Math.ceil((activeUntil - nowMs) / 1000)}s` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!unlocked ? (
                        <span className="px-3 py-1.5 rounded-xl bg-[#202C33] text-[#8696A0] text-[11px] font-semibold inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          {lockedByAdmin ? 'Locked by Admin' : `Unlocks Lv.${ab.unlockLevel}`}
                        </span>
                      ) : (
                        <>
                          {ab.abilityType !== 'passive' && ab.abilityType !== 'evolution' && (
                            <button
                              type="button"
                              disabled={remCdSec > 0 || busyId === `act_${ab.id}`}
                              onClick={() => void handleActivateAbility(ab)}
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 ${
                                remCdSec > 0
                                  ? 'bg-[#202C33] text-[#8696A0]'
                                  : 'bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A]'
                              }`}
                            >
                              {busyId === `act_${ab.id}` ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : remCdSec > 0 ? (
                                <Clock className="w-3 h-3" />
                              ) : (
                                <Flame className="w-3 h-3" />
                              )}
                              <span>{remCdSec > 0 ? `${remCdSec}s` : isBuffActive ? 'Active' : 'Activate'}</span>
                            </button>
                          )}

                          {canUpgrade && (
                            <button
                              type="button"
                              disabled={accountXpAvailable < nextUpgCost || busyId === `upg_${ab.id}`}
                              onClick={() => void handleUpgradeAbility(ab)}
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 border ${
                                accountXpAvailable >= nextUpgCost
                                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
                                  : 'bg-[#202C33] border-[#2A3942] text-[#8696A0] opacity-65'
                              }`}
                            >
                              {busyId === `upg_${ab.id}` ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <ArrowUpCircle className="w-3 h-3" />
                              )}
                              <span>Upgrade ({nextUpgCost} XP)</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === 'care' && equippedPet && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] flex flex-col items-center gap-3 text-center">
            <LiveAnimatedPet
              species={equippedPet.species}
              state={animState}
              size={88}
              equippedSlots={equippedPet.equippedSlots}
            />
            <div className="w-full max-w-md space-y-2 text-xs">
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-[#AEBAC1]">Happiness</span>
                  <span className="font-mono text-rose-300">{equippedPet.careHappiness ?? 85}%</span>
                </div>
                <div className="h-2 rounded-full bg-[#182229] overflow-hidden">
                  <div className="h-full bg-rose-400 transition-all" style={{ width: `${equippedPet.careHappiness ?? 85}%` }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-[#AEBAC1]">Fullness / Nutrition</span>
                  <span className="font-mono text-amber-300">{equippedPet.careHunger ?? 80}%</span>
                </div>
                <div className="h-2 rounded-full bg-[#182229] overflow-hidden">
                  <div className="h-full bg-amber-400 transition-all" style={{ width: `${equippedPet.careHunger ?? 80}%` }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-[#AEBAC1]">Energy</span>
                  <span className="font-mono text-[#25D366]">{equippedPet.careEnergy ?? 90}%</span>
                </div>
                <div className="h-2 rounded-full bg-[#182229] overflow-hidden">
                  <div className="h-full bg-[#25D366] transition-all" style={{ width: `${equippedPet.careEnergy ?? 90}%` }} />
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { id: 'feed' as const, label: 'Feed Treat', icon: Utensils, sub: '+24 Fullness' },
              { id: 'play' as const, label: 'Play Toy', icon: Play, sub: '+22 Happiness' },
              { id: 'sleep' as const, label: 'Cozy Nap', icon: Moon, sub: '+28 Energy' },
              { id: 'hug' as const, label: 'Warm Hug', icon: Heart, sub: '+18 Bond' },
            ].map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.id}
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => void handleCareAction(act.id)}
                  className="p-3.5 rounded-2xl bg-[#111B21] hover:bg-[#182229] border border-[#2A3942] hover:border-[#25D366]/50 flex flex-col items-center gap-1.5 text-center transition-colors disabled:opacity-50"
                >
                  <Icon className="w-5 h-5 text-[#25D366]" />
                  <span className="text-xs font-bold text-[#E9EDEF]">{act.label}</span>
                  <span className="text-[10px] text-[#8696A0]">{act.sub}</span>
                </button>
              );
            })}
          </div>

          {(profile?.careLogs || []).length > 0 && (
            <div className="p-3.5 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-1.5">
              <h6 className="text-[11px] font-bold uppercase tracking-wider text-[#8696A0]">Recent Care Log</h6>
              {(profile?.careLogs || []).slice(0, 6).map((l) => (
                <p key={l.id} className="text-[11px] text-[#AEBAC1] flex items-center justify-between gap-2">
                  <span className="capitalize">
                    {l.action === 'ability' ? `⚡ ${(l as { note?: string }).note || 'Ability'}` : `🐾 ${l.action}`}
                  </span>
                  <span className="text-[#8696A0]">{new Date(l.atMs).toLocaleTimeString()}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'animation' && equippedPet && (
        <div className="p-5 rounded-3xl bg-[#111B21] border border-[#25D366]/35 flex flex-col items-center gap-4">
          <div className="h-52 w-full rounded-2xl bg-[#0D161C] border border-[#2A3942] flex items-center justify-center overflow-hidden">
            <div style={{ transform: `scale(${stageScale})`, transition: 'transform 0.2s ease' }}>
              <LiveAnimatedPet
                species={equippedPet.species}
                state={animState}
                size={96}
                equippedSlots={equippedPet.equippedSlots}
                evolutionStage={equippedPet.evolvedStageOverride || stage.id}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {ANIM_STATES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setAnimState(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize ${
                  animState === st
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#202C33] text-[#AEBAC1] hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <label className="w-full max-w-xs space-y-1 text-xs text-[#E9EDEF]">
            <div className="flex justify-between">
              <span className="flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-[#25D366]" /> Companion Stage Zoom
              </span>
              <span className="font-mono text-[#25D366]">{Math.round(stageScale * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.8}
              max={1.8}
              step={0.05}
              value={stageScale}
              onChange={(e) => setStageScale(Number(e.target.value))}
              className="w-full accent-[#25D366]"
            />
          </label>
        </div>
      )}
    </div>
  );
};
