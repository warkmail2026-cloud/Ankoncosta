import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  ChevronUp,
  Edit3,
  Flame,
  Gamepad2,
  Heart,
  Loader2,
  Lock,
  MessageSquarePlus,
  Moon,
  PawPrint,
  ShieldCheck,
  Sparkles,
  Trophy,
  Utensils,
  X,
} from 'lucide-react';
import type {
  PetAnimationState,
  PetDailyMissionItem,
  PetSystemConfig,
  PetXpProfileRecord,
  PetXpTransactionRecord,
  VirtualPetSpecies,
  VirtualPetState,
} from '../types';
import {
  adoptChatPet,
  creditChatPetBonusXp,
  getPetEmoji,
  getPetMoodInfo,
  interactChatPetDetailed,
  PET_SPECIES_META,
  type ChatPetTarget,
  type PetActionType,
} from '../services/friendshipHubService';
import {
  buildDailyMissions,
  computePetLevelState,
  fetchPetXpProfile,
  fetchUserPetXpTransactions,
  getEffectiveAccessoriesCatalog,
  getEffectiveXpConfig,
  getEvolutionStageForLevel,
  getPetDateKey,
  PET_ACHIEVEMENT_DEFS,
  runSecurePetXpReward,
  type PetAchievementDefinition,
} from '../services/petProgressionService';
import { subscribeChatPetXpAwarded } from '../services/chatPetXpClient';
import { useBackOverlay } from '../contexts/NavigationContext';
import { LiveAnimatedPet } from './LiveAnimatedPet';
import { PetUniverseHub } from './pet/PetUniverseHub';
import {
  clearSavedPetPosition,
  playPetSound,
  setPetHiddenLocally,
} from '../services/petSystemService';

interface ChatPetBannerDockProps {
  pet: VirtualPetState | null;
  chatTitle: string;
  isGroup: boolean;
  canInteract: boolean;
  target: ChatPetTarget;
  petConfig?: PetSystemConfig;
  onOpenModal: () => void;
  onCollapse: () => void;
  onActionNotice?: (msg: string) => void;
}

export const ChatPetBannerDock: React.FC<ChatPetBannerDockProps> = ({
  pet,
  chatTitle,
  isGroup,
  canInteract,
  target,
  petConfig,
  onOpenModal,
  onCollapse,
  onActionNotice,
}) => {
  const [busyAction, setBusyAction] = useState<PetActionType | null>(null);
  const [burstText, setBurstText] = useState<string | null>(null);
  const [verifiedLv, setVerifiedLv] = useState<number>(1);

  useEffect(() => {
    let active = true;
    if (target.myUid) {
      void fetchPetXpProfile(target.myUid).then((prof) => {
        if (active && prof?.level) setVerifiedLv(prof.level);
      });
    }
    const unsub = subscribeChatPetXpAwarded((d) => {
      if (active && d.profile?.level) setVerifiedLv(d.profile.level);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [target.myUid]);

  const handleQuickAction = async (action: 'feed' | 'play' | 'nap') => {
    if (!pet || !canInteract || busyAction) return;
    setBusyAction(action);
    try {
      const outcome = await interactChatPetDetailed(
        target,
        pet,
        action,
        target.myName,
        undefined,
        petConfig
      );
      let feedback = outcome.statusMessage;
      if (outcome.evolved) {
        feedback = `Evolved to ${outcome.newStageName}!`;
      } else if (outcome.leveledUp) {
        feedback = `Level Up! Lv.${outcome.pet.level}`;
      } else if (outcome.xpAwarded > 0) {
        const label =
          action === 'feed'
            ? 'Yummy treats!'
            : action === 'play'
              ? 'So much fun!'
              : 'Cozy nap!';
        feedback = `+${outcome.xpAwarded} XP · ${label}`;
      } else if (outcome.cooldownRemainingSec > 0) {
        feedback = `Care done · XP in ${outcome.cooldownRemainingSec}s`;
      }
      setBurstText(feedback);
      window.setTimeout(() => {
        setBurstText((cur) => (cur === feedback ? null : cur));
      }, 2400);
      if (outcome.evolved) {
        onActionNotice?.(`${outcome.pet.name} evolved into ${outcome.newStageName}!`);
      } else if (outcome.leveledUp) {
        onActionNotice?.(`${outcome.pet.name} leveled up to Level ${outcome.pet.level}!`);
      }
    } catch (err) {
      onActionNotice?.(err instanceof Error ? err.message : 'Could not update chat pet.');
    } finally {
      setBusyAction(null);
    }
  };

  if (!pet) {
    return (
      <div className="px-3 py-1.5 bg-white/95 dark:bg-[#142027]/95 border-b border-slate-200 dark:border-[#25D366]/20 flex items-center justify-between gap-2 z-10">
        <button
          type="button"
          onClick={onOpenModal}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
        >
          <span className="w-8 h-8 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-base shrink-0">
            🐾
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate group-hover:text-[#00A884] dark:group-hover:text-[#25D366] transition-colors">
              {isGroup ? 'Group Chat Pet' : `Shared Pet with ${chatTitle}`}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
              Adopt &amp; raise a live virtual pet inside this chat
            </p>
          </div>
        </button>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!canInteract}
            onClick={onOpenModal}
            className="min-h-[36px] px-3 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-semibold whitespace-nowrap disabled:opacity-50 transition-colors"
          >
            Adopt Pet
          </button>
          <button
            type="button"
            onClick={onCollapse}
            aria-label="Hide pet bar"
            title="Minimize to chat header"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  const effectiveBannerLv = Math.max(pet.level || 1, verifiedLv);
  const mood = getPetMoodInfo(pet);
  const emoji = getPetEmoji(pet.species);
  const stage = getEvolutionStageForLevel(effectiveBannerLv, petConfig);
  const equippedShort = pet.equippedAccessory ? pet.equippedAccessory.split(' ')[0] : '';

  return (
    <div className="px-2.5 sm:px-3.5 py-1.5 bg-white/95 dark:bg-[#142027]/95 border-b border-slate-200 dark:border-[#25D366]/25 flex items-center justify-between gap-2 z-10">
      <button
        type="button"
        onClick={onOpenModal}
        className="flex items-center gap-2 min-w-0 flex-1 text-left group"
      >
        <span className="relative w-9 h-9 rounded-xl bg-[#25D366]/12 border border-[#25D366]/30 flex items-center justify-center text-xl shrink-0 group-hover:scale-105 transition-transform select-none">
          <span>{emoji}</span>
          {equippedShort && (
            <span className="absolute -top-1.5 -right-1 text-xs leading-none">{equippedShort}</span>
          )}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 text-xs">
            <span className="font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
              {pet.name}
            </span>
            <span className="text-slate-400 dark:text-[#8696A0]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#00A884] dark:text-[#25D366] font-semibold tabular-nums shrink-0">
              Lv.{effectiveBannerLv}
            </span>
            <span className="hidden sm:inline text-slate-400 dark:text-[#8696A0]" aria-hidden="true">
              ·
            </span>
            <span className="hidden sm:inline text-[11px] font-medium text-slate-600 dark:text-[#AEBAC1] shrink-0">
              {stage.emoji} {stage.name}
            </span>
            <span className="hidden md:inline text-slate-400 dark:text-[#8696A0]" aria-hidden="true">
              ·
            </span>
            <span className={`hidden md:inline text-[11px] font-medium shrink-0 ${mood.toneClass}`}>
              {mood.emoji} {mood.label}
            </span>
          </div>
          {burstText ? (
            <p className="text-[11px] font-semibold text-[#00A884] dark:text-[#25D366] truncate">
              {burstText}
            </p>
          ) : (
            <div className="flex items-center gap-2 text-[10.5px] text-slate-500 dark:text-[#8696A0] tabular-nums truncate">
              <span>🍓 {pet.hunger}%</span>
              <span aria-hidden="true">·</span>
              <span>💕 {pet.happiness}%</span>
              <span aria-hidden="true">·</span>
              <span>⚡ {pet.energy}%</span>
            </div>
          )}
        </div>
      </button>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          disabled={!canInteract || busyAction !== null}
          onClick={() => void handleQuickAction('feed')}
          title="Feed treats"
          aria-label="Feed pet"
          className="min-h-[36px] min-w-[36px] px-2 rounded-xl bg-amber-500/12 hover:bg-amber-500/22 border border-amber-500/25 text-amber-600 dark:text-amber-300 text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-45 transition-colors"
        >
          {busyAction === 'feed' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <span>🍓</span>
          )}
          <span className="hidden md:inline">Feed</span>
        </button>
        <button
          type="button"
          disabled={!canInteract || busyAction !== null}
          onClick={() => void handleQuickAction('play')}
          title="Play fetch"
          aria-label="Play with pet"
          className="min-h-[36px] min-w-[36px] px-2 rounded-xl bg-rose-500/12 hover:bg-rose-500/22 border border-rose-500/25 text-rose-600 dark:text-rose-300 text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-45 transition-colors"
        >
          {busyAction === 'play' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <span>🎾</span>
          )}
          <span className="hidden md:inline">Play</span>
        </button>
        <button
          type="button"
          disabled={!canInteract || busyAction !== null}
          onClick={() => void handleQuickAction('nap')}
          title="Rest"
          aria-label="Rest pet"
          className="min-h-[36px] min-w-[36px] px-2 rounded-xl bg-sky-500/12 hover:bg-sky-500/22 border border-sky-500/25 text-sky-600 dark:text-sky-300 text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-45 transition-colors"
        >
          {busyAction === 'nap' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <span>🌙</span>
          )}
          <span className="hidden md:inline">Rest</span>
        </button>
        <button
          type="button"
          onClick={onOpenModal}
          title="Open Pet Room"
          aria-label="Open Pet Room"
          className="min-h-[36px] px-2.5 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/30 text-[#00A884] dark:text-[#25D366] text-xs font-semibold whitespace-nowrap transition-colors"
        >
          Room
        </button>
        <button
          type="button"
          onClick={onCollapse}
          aria-label="Minimize pet bar"
          title="Minimize to chat header"
          className="min-w-[34px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

interface ChatPetModalProps {
  open: boolean;
  onClose: () => void;
  pet: VirtualPetState | null;
  chatTitle: string;
  isGroup: boolean;
  canInteract: boolean;
  restrictedReason?: string;
  target: ChatPetTarget;
  petConfig?: PetSystemConfig;
  onRestoreFloating?: () => void;
  onPostUpdateToChat?: (summaryText: string) => Promise<void> | void;
}

export const ChatPetModal: React.FC<ChatPetModalProps> = ({
  open,
  onClose,
  pet,
  chatTitle,
  isGroup,
  canInteract,
  restrictedReason,
  target,
  petConfig,
  onRestoreFloating,
  onPostUpdateToChat,
}) => {
  const [adoptName, setAdoptName] = useState('Mochi');
  const [adoptSpecies, setAdoptSpecies] = useState<VirtualPetSpecies>('cat');
  const [busy, setBusy] = useState(false);
  const [claimBusyId, setClaimBusyId] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [pulseAction, setPulseAction] = useState<string | null>(null);
  const [celebrationBanner, setCelebrationBanner] = useState<string | null>(null);
  const [sharingToChat, setSharingToChat] = useState(false);
  const [stageAnim, setStageAnim] = useState<PetAnimationState>('idle');
  const [burstKey, setBurstKey] = useState(0);
  const [celebrationKey, setCelebrationKey] = useState(0);
  const [xpProfile, setXpProfile] = useState<PetXpProfileRecord | null>(null);
  const [xpTransactions, setXpTransactions] = useState<PetXpTransactionRecord[]>([]);
  const [profileLoading, setProfileLoading] = useState(false);
  const [universeHubOpen, setUniverseHubOpen] = useState(false);

  useBackOverlay(open, onClose, 'chat-pet-modal');

  const refreshXpProfile = useCallback(async () => {
    if (!target.myUid) return;
    setProfileLoading(true);
    try {
      const [prof, txs] = await Promise.all([
        fetchPetXpProfile(target.myUid),
        fetchUserPetXpTransactions(target.myUid, 12),
      ]);
      setXpProfile(prof);
      setXpTransactions(txs);
    } finally {
      setProfileLoading(false);
    }
  }, [target.myUid]);

  useEffect(() => {
    if (pet?.name) {
      setNameDraft(pet.name);
    }
    setActionErr(null);
    if (open && pet) {
      void refreshXpProfile();
    }
  }, [pet?.name, pet?.xp, open, refreshXpProfile]);

  useEffect(() => {
    if (!open) return;
    const unsub = subscribeChatPetXpAwarded((detail) => {
      if (detail.profile) setXpProfile(detail.profile);
      if (detail.transaction) {
        setXpTransactions((prev) => [
          detail.transaction!,
          ...prev.filter((tx) => tx.id !== detail.transaction!.id),
        ].slice(0, 12));
      }
    });
    const onRevoked = () => {
      void refreshXpProfile();
    };
    window.addEventListener('nexus:pet-xp-revoked', onRevoked);
    return () => {
      unsub();
      window.removeEventListener('nexus:pet-xp-revoked', onRevoked);
    };
  }, [open, refreshXpProfile]);

  const todayKey = getPetDateKey();
  const xpCfg = useMemo(() => getEffectiveXpConfig(petConfig), [petConfig]);
  const accessoriesCatalog = useMemo(
    () => getEffectiveAccessoriesCatalog(petConfig),
    [petConfig]
  );
  const missions = useMemo(
    () => buildDailyMissions(xpProfile, petConfig, todayKey),
    [xpProfile, petConfig, todayKey]
  );

  if (!open) return null;

  const triggerFeedback = (msg: string) => {
    setPulseAction(msg);
    window.setTimeout(() => {
      setPulseAction((cur) => (cur === msg ? null : cur));
    }, 2600);
  };

  const triggerCelebration = (msg: string) => {
    setCelebrationKey((k) => k + 1);
    setCelebrationBanner(msg);
    window.setTimeout(() => {
      setCelebrationBanner((cur) => (cur === msg ? null : cur));
    }, 4200);
  };

  const handleAdopt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canInteract || busy || !adoptName.trim()) return;
    setBusy(true);
    setActionErr(null);
    try {
      const created = await adoptChatPet(target, adoptName, adoptSpecies);
      // Award one-time "First Friend" adoption achievement cleanly if eligible
      await runSecurePetXpReward({
        source: 'achievement',
        chatId: target.chatId,
        petName: created.name,
        species: created.species,
        displayName: target.myName,
        deterministicTxId: `ach_${target.myUid}_first_adopt`,
        achievementMeta: {
          id: 'first_adopt',
          title: 'First Friend',
          emoji: '🐾',
          rewardXp: Math.min(25, xpCfg.achievementXp),
        },
        bypassCooldown: true,
        configFallback: petConfig,
      }).catch(() => null);
      await refreshXpProfile();
      triggerFeedback(`${created.name} joined your chat!`);
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to adopt pet right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleInteract = async (action: PetActionType, payload?: string) => {
    if (!pet || !canInteract || busy) return;
    setBusy(true);
    setActionErr(null);
    try {
      const outcome = await interactChatPetDetailed(
        target,
        pet,
        action,
        target.myName,
        payload,
        petConfig
      );
      setBurstKey((k) => k + 1);
      if (action === 'nap') {
        setStageAnim('sleeping');
        if (petConfig) playPetSound('sleep', petConfig);
      } else if (action === 'play') {
        setStageAnim('jumping');
        if (petConfig) playPetSound('play', petConfig);
      } else if (action === 'feed') {
        setStageAnim('happy');
        if (petConfig) playPetSound('feed', petConfig);
      } else if (action === 'hug') {
        setStageAnim('happy');
        if (petConfig) playPetSound('hug', petConfig);
      }
      if ((outcome.leveledUp || outcome.evolved) && petConfig) {
        playPetSound('levelup', petConfig);
      }
      window.setTimeout(() => setStageAnim('idle'), 2400);

      if (action === 'rename') {
        setRenaming(false);
        triggerFeedback(`Renamed to ${outcome.pet.name}`);
      } else if (outcome.evolved) {
        triggerCelebration(
          `Evolution! ${outcome.pet.name} evolved into ${outcome.newStageName}!`
        );
        triggerFeedback(`Lv.${outcome.pet.level} · ${outcome.newStageName}`);
      } else if (outcome.leveledUp) {
        triggerCelebration(`Level Up! ${outcome.pet.name} reached Level ${outcome.pet.level}!`);
        triggerFeedback(`+${outcome.xpAwarded} XP · Level ${outcome.pet.level}`);
      } else if (outcome.xpAwarded > 0) {
        triggerFeedback(`+${outcome.xpAwarded} XP · ${outcome.pet.lastInteractionBy}`);
      } else if (outcome.cooldownRemainingSec > 0) {
        triggerFeedback(
          `${outcome.pet.lastInteractionBy} (XP cooldown: ${outcome.cooldownRemainingSec}s)`
        );
      } else {
        triggerFeedback(outcome.statusMessage || outcome.pet.lastInteractionBy);
      }
      void refreshXpProfile();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to interact with pet.');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimMission = async (mission: PetDailyMissionItem) => {
    if (!pet || !canInteract || claimBusyId || mission.claimed || mission.progress < mission.target) {
      return;
    }
    setClaimBusyId(mission.id);
    setActionErr(null);
    try {
      const source =
        mission.id === 'daily_login'
          ? 'daily_login'
          : mission.id === 'daily_care'
            ? 'daily_care'
            : 'daily_mission';
      const txId =
        mission.id === 'daily_login'
          ? `login_${target.myUid}_${todayKey}`
          : `mission_${target.myUid}_${mission.id}_${todayKey}`;

      const outcome = await runSecurePetXpReward({
        source,
        chatId: target.chatId,
        petName: pet.name,
        species: pet.species,
        displayName: target.myName,
        deterministicTxId: txId,
        rewardKeyForDay: mission.id,
        bypassCooldown: true,
        configFallback: petConfig,
      });

      if (outcome.profile) setXpProfile(outcome.profile);
      if (outcome.allowed && outcome.xpAwarded > 0) {
        const updatedPet = await creditChatPetBonusXp(
          target,
          pet,
          outcome.xpAwarded,
          `${target.myName} claimed ${mission.title} (+${outcome.xpAwarded} XP)`,
          petConfig
        );
        setBurstKey((k) => k + 1);
        if (updatedPet.level > pet.level) {
          if (petConfig) playPetSound('levelup', petConfig);
          triggerCelebration(`Level Up! ${updatedPet.name} reached Level ${updatedPet.level}!`);
        }
        triggerFeedback(`Claimed ${mission.title}: +${outcome.xpAwarded} XP!`);
      } else {
        triggerFeedback(outcome.message || 'Mission already claimed.');
      }
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to claim mission reward.');
    } finally {
      setClaimBusyId(null);
    }
  };

  const handleClaimAchievement = async (ach: PetAchievementDefinition) => {
    if (!pet || !canInteract || claimBusyId) return;
    setClaimBusyId(ach.id);
    setActionErr(null);
    try {
      const txId = `ach_${target.myUid}_${ach.id}`;
      const outcome = await runSecurePetXpReward({
        source: 'achievement',
        chatId: target.chatId,
        petName: pet.name,
        species: pet.species,
        displayName: target.myName,
        deterministicTxId: txId,
        achievementMeta: {
          id: ach.id,
          title: ach.title,
          emoji: ach.emoji,
          rewardXp: Math.min(30, ach.rewardXpOverride ?? xpCfg.achievementXp),
        },
        bypassCooldown: true,
        configFallback: petConfig,
      });
      if (outcome.profile) setXpProfile(outcome.profile);
      if (outcome.allowed && outcome.xpAwarded > 0) {
        const updatedPet = await creditChatPetBonusXp(
          target,
          pet,
          outcome.xpAwarded,
          `${target.myName} unlocked ${ach.title} (+${outcome.xpAwarded} XP)`,
          petConfig
        );
        setCelebrationKey((k) => k + 1);
        if (updatedPet.level > pet.level && petConfig) {
          playPetSound('levelup', petConfig);
        }
        triggerCelebration(`Achievement Unlocked! ${ach.emoji} ${ach.title} (+${outcome.xpAwarded} XP)`);
      } else {
        triggerFeedback(outcome.message || 'Achievement already claimed.');
      }
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to claim achievement.');
    } finally {
      setClaimBusyId(null);
    }
  };

  const handleShareMoment = async () => {
    if (!pet || !onPostUpdateToChat || sharingToChat) return;
    setSharingToChat(true);
    setActionErr(null);
    try {
      const emoji = getPetEmoji(pet.species);
      const mood = getPetMoodInfo(pet);
      const effectiveXp = Math.max(pet.xp || 0, xpProfile?.totalXp || 0);
      const lvState = computePetLevelState(effectiveXp, petConfig);
      const acc = pet.equippedAccessory ? ` wearing ${pet.equippedAccessory}` : '';
      const text = `${emoji} ${pet.name}${acc} (Lv.${lvState.level} ${lvState.evolutionStage.name} · ${mood.label}) — ${lvState.totalXp} XP · Hunger ${pet.hunger}% · Happy ${pet.happiness}% · Energy ${pet.energy}%.`;
      await onPostUpdateToChat(text);
      onClose();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to share pet moment.');
    } finally {
      setSharingToChat(false);
    }
  };

  const selectedSpeciesMeta =
    PET_SPECIES_META.find((s) => s.id === (pet?.species || adoptSpecies)) || PET_SPECIES_META[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col animate-sheet-up">
        {/* Top Modal Header */}
        <div className="px-4 py-3.5 bg-slate-50 dark:bg-[#182229] border-b border-slate-200 dark:border-[#2A3942] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#00A884] dark:text-[#25D366] shrink-0">
              <PawPrint className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                {pet ? `${pet.name} · Chat Pet Room` : 'Adopt Shared Chat Pet'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                {isGroup
                  ? `Synced live for everyone in ${chatTitle}`
                  : `Synced live between you & ${chatTitle}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pet room"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-200/70 dark:hover:bg-[#2A3942] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto custom-scrollbar space-y-4">
          {!canInteract && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-600 dark:text-amber-300">
              {restrictedReason || 'Pet interactions are paused while messaging is restricted.'}
            </div>
          )}

          {actionErr && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 dark:text-rose-300">
              {actionErr}
            </div>
          )}

          {celebrationBanner && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#25D366]/18 border border-[#25D366]/45 text-xs font-bold text-[#00A884] dark:text-[#25D366] flex items-center gap-2 animate-bounce">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{celebrationBanner}</span>
            </div>
          )}

          {!pet ? (
            <form onSubmit={handleAdopt} className="space-y-4">
              <div
                className={`rounded-2xl bg-gradient-to-br ${selectedSpeciesMeta.accent} border border-slate-200 dark:border-[#2A3942] p-5 text-center flex flex-col items-center`}
              >
                <div className="mb-2">
                  <LiveAnimatedPet
                    species={adoptSpecies}
                    state="happy"
                    size={96}
                    animationSpeed={petConfig?.animationSpeed ?? 1}
                    intensity={petConfig?.animationIntensity ?? 'normal'}
                    blinkingEnabled={petConfig?.blinkingEnabled ?? true}
                    breathingEnabled={petConfig?.breathingEnabled ?? true}
                    headTiltEnabled={petConfig?.headTiltEnabled ?? true}
                    glowEnabled={petConfig?.glowEnabled ?? true}
                    customAssetUrl={petConfig?.customDefaultAssetUrl || ''}
                    customAssetKind={petConfig?.customDefaultAssetKind || 'image'}
                  />
                </div>
                <p className="text-base font-bold text-slate-900 dark:text-[#E9EDEF]">
                  {adoptName.trim() || 'Mochi'}
                </p>
                <p className="text-xs text-slate-600 dark:text-[#AEBAC1] mt-1">
                  Earn XP through genuine chatting, feed &amp; care together, and evolve across {xpCfg.maxLevel} levels
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-[#AEBAC1] mb-2">
                  Choose Pet Companion
                </p>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                  {PET_SPECIES_META.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => setAdoptSpecies(sp.id)}
                      className={`min-h-[58px] rounded-xl border p-1.5 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                        adoptSpecies === sp.id
                          ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                          : 'bg-slate-50 dark:bg-[#182229] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1] hover:border-[#25D366]/45'
                      }`}
                    >
                      <span className="text-xl leading-none">{sp.emoji}</span>
                      <span className="truncate max-w-full">{sp.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="chat-pet-name-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#AEBAC1] mb-1.5"
                >
                  Pet Name
                </label>
                <input
                  id="chat-pet-name-input"
                  type="text"
                  maxLength={32}
                  value={adoptName}
                  onChange={(e) => setAdoptName(e.target.value)}
                  placeholder="Enter pet name..."
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                />
              </div>

              <button
                type="submit"
                disabled={!canInteract || busy || !adoptName.trim()}
                className="w-full min-h-[46px] rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Adopting...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Adopt {adoptName.trim() || 'Pet'} in This Chat</span>
                  </>
                )}
              </button>
            </form>
          ) : (
            (() => {
              const mood = getPetMoodInfo(pet);
              const effectiveXp = Math.max(pet.xp || 0, xpProfile?.totalXp || 0);
              const lvState = computePetLevelState(effectiveXp, petConfig);
              const stage = lvState.evolutionStage;
              const dailyEarned =
                xpProfile?.dailyDateKey === todayKey ? xpProfile.dailyXpEarned : 0;
              const dailyChatXp =
                xpProfile?.dailyDateKey === todayKey ? (xpProfile.dailyChatMessagesXp || 0) : 0;
              const dailyRemaining = Math.max(0, xpCfg.dailyXpLimit - dailyEarned);
              const claimedAchSet = new Set(xpProfile?.claimedAchievementIds || []);

              return (
                <>
                  {/* Animated Stage & Evolution Card */}
                  <div
                    className={`rounded-2xl bg-gradient-to-br ${selectedSpeciesMeta.accent} border border-slate-200 dark:border-[#2A3942] p-4 sm:p-5 text-center space-y-3`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#00A884] dark:text-[#25D366] tabular-nums flex items-center gap-1.5">
                        <span>
                          Lv.{lvState.level}/{lvState.maxLevel}
                        </span>
                        <span className="text-slate-400 dark:text-[#8696A0]">·</span>
                        <span>{stage.emoji} {stage.name}</span>
                      </span>
                      <span className={`font-semibold ${mood.toneClass} shrink-0`}>
                        {mood.emoji} {mood.label}
                      </span>
                    </div>

                    {/* Balanced Progressive XP Bar */}
                    <div className="space-y-1 text-left">
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-[#AEBAC1] tabular-nums">
                        <span>Total {lvState.totalXp.toLocaleString()} XP</span>
                        <span>
                          {lvState.isMaxLevel
                            ? 'Max Level Reached'
                            : `${lvState.xpIntoCurrentLevel}/${lvState.xpNeededForNextLevel} XP · ${lvState.xpRemainingToNextLevel} to Lv.${lvState.level + 1}`}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200/80 dark:bg-[#202C33] overflow-hidden">
                        <div
                          className="h-full bg-[#25D366] transition-all duration-500"
                          style={{ width: `${Math.max(lvState.totalXp > 0 ? 4 : 0, lvState.progressPct)}%` }}
                        />
                      </div>
                    </div>

                    {/* Daily Chat XP Remaining Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white/70 dark:bg-[#111B21]/75 border border-slate-200/70 dark:border-[#2A3942] text-[11px]">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-[#E9EDEF] tabular-nums">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>
                          Chat XP today: {dailyChatXp}/{xpCfg.dailyXpLimit} · {dailyRemaining} left
                        </span>
                      </span>
                      <span className="text-slate-500 dark:text-[#8696A0] tabular-nums">
                        Chat cooldown: {xpCfg.chatXpCooldownSec}s
                      </span>
                    </div>

                    {xpCfg.specialEventActive && (
                      <div className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center justify-center gap-1.5">
                        <Flame className="w-3.5 h-3.5" />
                        <span>
                          {xpCfg.specialEventLabel || 'Special XP Event'} (+{xpCfg.specialEventXp} XP bonus)
                        </span>
                      </div>
                    )}

                    {/* Tap-to-hug Live Animated Pet Stage */}
                    <button
                      type="button"
                      disabled={!canInteract || busy}
                      onClick={() => void handleInteract('hug')}
                      title="Tap to give your pet a hug!"
                      className="relative inline-flex items-center justify-center w-28 h-28 rounded-3xl bg-white/60 dark:bg-[#111B21]/65 border border-white/40 dark:border-[#2A3942] hover:scale-105 active:scale-95 transition-transform select-none mx-auto"
                    >
                      <LiveAnimatedPet
                        species={pet.species}
                        state={stageAnim}
                        size={96}
                        equippedAccessory={pet.equippedAccessory}
                        evolutionStage={stage.id}
                        evolutionAuraColor={stage.auraColor}
                        evolutionScaleFactor={stage.scaleFactor}
                        celebrationKey={celebrationKey}
                        animationSpeed={petConfig?.animationSpeed ?? 1}
                        intensity={petConfig?.animationIntensity ?? 'normal'}
                        blinkingEnabled={petConfig?.blinkingEnabled ?? true}
                        breathingEnabled={petConfig?.breathingEnabled ?? true}
                        headTiltEnabled={petConfig?.headTiltEnabled ?? true}
                        glowEnabled={petConfig?.glowEnabled ?? true}
                        particleBurstKey={burstKey}
                        particleBurstEnabled={petConfig?.particleBurstEnabled ?? true}
                        customAssetUrl={stage.customAssetUrl || petConfig?.customDefaultAssetUrl || ''}
                        customAssetKind={petConfig?.customDefaultAssetKind || 'image'}
                      />
                    </button>

                    {/* Pet Name + Inline Rename */}
                    <div className="flex items-center justify-center gap-1.5">
                      {renaming ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={32}
                            value={nameDraft}
                            onChange={(e) => setNameDraft(e.target.value)}
                            aria-label="New pet name"
                            className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#111B21] border border-[#25D366]/50 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busy || !nameDraft.trim()}
                            onClick={() => void handleInteract('rename', nameDraft)}
                            aria-label="Save pet name"
                            className="w-8 h-8 rounded-lg bg-[#25D366] text-[#0B141A] flex items-center justify-center"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenaming(false);
                              setNameDraft(pet.name);
                            }}
                            aria-label="Cancel rename"
                            className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-[#202C33] text-slate-600 dark:text-[#AEBAC1] flex items-center justify-center"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <h4 className="text-lg font-bold text-slate-900 dark:text-white">
                            {pet.name}
                          </h4>
                          {canInteract && (
                            <button
                              type="button"
                              onClick={() => setRenaming(true)}
                              aria-label="Rename pet"
                              className="p-1.5 rounded-lg text-slate-500 dark:text-[#8696A0] hover:text-[#25D366]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>

                    <p className="text-xs text-slate-700 dark:text-[#AEBAC1] min-h-[16px]">
                      {pulseAction || pet.lastInteractionBy}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                      {stage.description}
                    </p>

                    {/* Stat Meters */}
                    <div className="grid grid-cols-3 gap-2 pt-1 text-left">
                      {[
                        { label: 'Hunger', val: pet.hunger, color: 'bg-amber-500' },
                        { label: 'Happy', val: pet.happiness, color: 'bg-rose-500' },
                        { label: 'Energy', val: pet.energy, color: 'bg-sky-500' },
                      ].map((stat) => (
                        <div
                          key={stat.label}
                          className="rounded-xl bg-white/80 dark:bg-[#111B21]/85 border border-slate-200/70 dark:border-[#2A3942] p-2.5"
                        >
                          <div className="flex justify-between text-[11px] font-semibold text-slate-700 dark:text-[#E9EDEF] tabular-nums mb-1">
                            <span>{stat.label}</span>
                            <span>{stat.val}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#2A3942] overflow-hidden">
                            <div
                              className={`h-full ${stat.color} transition-all duration-300`}
                              style={{ width: `${stat.val}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Primary Care Controls */}
                  <div className="grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      disabled={!canInteract || busy}
                      onClick={() => void handleInteract('feed')}
                      className="min-h-[54px] rounded-2xl bg-amber-500/12 hover:bg-amber-500/22 border border-amber-400/30 text-amber-700 dark:text-amber-300 text-xs font-semibold flex flex-col items-center justify-center gap-0.5 disabled:opacity-45 transition-colors"
                    >
                      <Utensils className="w-4 h-4" />
                      <span>Feed</span>
                      <span className="text-[9.5px] opacity-80">
                        {xpCfg.feedXp > 0 ? `+${xpCfg.feedXp} XP` : 'Care Mood'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!canInteract || busy}
                      onClick={() => void handleInteract('play')}
                      className="min-h-[54px] rounded-2xl bg-rose-500/12 hover:bg-rose-500/22 border border-rose-400/30 text-rose-600 dark:text-rose-300 text-xs font-semibold flex flex-col items-center justify-center gap-0.5 disabled:opacity-45 transition-colors"
                    >
                      <Gamepad2 className="w-4 h-4" />
                      <span>Play</span>
                      <span className="text-[9.5px] opacity-80">
                        {xpCfg.playXp > 0 ? `+${xpCfg.playXp} XP` : 'Play Mood'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!canInteract || busy}
                      onClick={() => void handleInteract('nap')}
                      className="min-h-[54px] rounded-2xl bg-sky-500/12 hover:bg-sky-500/22 border border-sky-400/30 text-sky-600 dark:text-sky-300 text-xs font-semibold flex flex-col items-center justify-center gap-0.5 disabled:opacity-45 transition-colors"
                    >
                      <Moon className="w-4 h-4" />
                      <span>Rest</span>
                      <span className="text-[9.5px] opacity-80">
                        {xpCfg.napXp > 0 ? `+${xpCfg.napXp} XP` : 'Rest Mood'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!canInteract || busy}
                      onClick={() => void handleInteract('hug')}
                      className="min-h-[54px] rounded-2xl bg-pink-500/12 hover:bg-pink-500/22 border border-pink-400/30 text-pink-600 dark:text-pink-300 text-xs font-semibold flex flex-col items-center justify-center gap-0.5 disabled:opacity-45 transition-colors"
                    >
                      <Heart className="w-4 h-4" />
                      <span>Hug</span>
                      <span className="text-[9.5px] opacity-80">
                        {xpCfg.hugXp > 0 ? `+${xpCfg.hugXp} XP` : 'Hug Mood'}
                      </span>
                    </button>
                  </div>

                  {/* Chat-Based Pet XP Rules & Recent Chat XP History */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>How to Earn Chat XP</span>
                      </span>
                      <span className="text-[10.5px] font-medium text-[#00A884] dark:text-[#25D366] tabular-nums">
                        {xpCfg.chatXpEnabled ? 'Server Verified' : 'Paused'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                      <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#22303A] flex items-center justify-between">
                        <span className="text-slate-600 dark:text-[#AEBAC1] truncate">Message</span>
                        <span className="font-bold text-[#25D366] tabular-nums">+{xpCfg.messageXp}</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#22303A] flex items-center justify-between">
                        <span className="text-slate-600 dark:text-[#AEBAC1] truncate">Reply</span>
                        <span className="font-bold text-[#25D366] tabular-nums">+{xpCfg.replyBonusXp}</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#22303A] flex items-center justify-between">
                        <span className="text-slate-600 dark:text-[#AEBAC1] truncate">2-Way Chat</span>
                        <span className="font-bold text-[#25D366] tabular-nums">+{xpCfg.twoWayBonusXp}</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#22303A] flex items-center justify-between">
                        <span className="text-slate-600 dark:text-[#AEBAC1] truncate">New Friend</span>
                        <span className="font-bold text-[#25D366] tabular-nums">+{xpCfg.firstFriendBonusXp}</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#22303A] flex items-center justify-between">
                        <span className="text-slate-600 dark:text-[#AEBAC1] truncate">Daily Chat</span>
                        <span className="font-bold text-[#25D366] tabular-nums">+{xpCfg.dailyChatBonusXp}</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#22303A] flex items-center justify-between">
                        <span className="text-slate-600 dark:text-[#AEBAC1] truncate">Spam/Taps</span>
                        <span className="font-semibold text-slate-400 dark:text-[#8696A0]">0 XP</span>
                      </div>
                    </div>

                    {xpTransactions.length > 0 && (
                      <div className="pt-2 border-t border-slate-200/70 dark:border-[#22303A] space-y-1">
                        <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-[#8696A0]">
                          Recent XP Activity
                        </p>
                        {xpTransactions.slice(0, 6).map((tx) => {
                          const revoked = tx.status === 'revoked';
                          return (
                            <div
                              key={tx.id}
                              className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-[#AEBAC1]"
                            >
                              <span className="truncate">
                                {tx.reason || tx.source.replace(/_/g, ' ')}
                              </span>
                              <span
                                className={`font-mono font-semibold shrink-0 ${
                                  revoked
                                    ? 'text-rose-500 dark:text-rose-400'
                                    : tx.xpDelta >= 0
                                      ? 'text-[#00A884] dark:text-[#25D366]'
                                      : 'text-amber-500'
                                }`}
                              >
                                {revoked ? 'revoked' : `${tx.xpDelta >= 0 ? '+' : ''}${tx.xpDelta} XP`}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Daily Missions */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">
                      <span className="flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>Daily Missions</span>
                      </span>
                      <span className="text-[11px] font-normal text-slate-500 dark:text-[#8696A0] tabular-nums">
                        {profileLoading
                          ? 'Syncing...'
                          : `${missions.filter((m) => m.claimed).length}/${missions.length} claimed`}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {missions.map((m) => {
                        const ready = m.progress >= m.target && !m.claimed;
                        return (
                          <div
                            key={m.id}
                            className="p-2.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#22303A] flex items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] truncate">
                                {m.title}
                              </p>
                              <p className="text-[10.5px] text-slate-500 dark:text-[#8696A0] truncate">
                                {m.description} ({m.progress}/{m.target})
                              </p>
                            </div>
                            {m.claimed ? (
                              <span className="px-2.5 py-1 rounded-lg bg-[#25D366]/12 text-[#00A884] dark:text-[#25D366] text-[10.5px] font-semibold flex items-center gap-1 shrink-0">
                                <Check className="w-3 h-3" /> Done
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={!canInteract || !ready || claimBusyId !== null}
                                onClick={() => void handleClaimMission(m)}
                                className={`min-h-[30px] px-2.5 rounded-lg text-[10.5px] font-bold shrink-0 transition-colors ${
                                  ready
                                    ? 'bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A]'
                                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-400 dark:text-[#8696A0]'
                                }`}
                              >
                                {claimBusyId === m.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  `+${m.rewardXp} XP`
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Style Wardrobe (Level-Gated Evolution Unlocks) */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>Accessories &amp; Style</span>
                      </span>
                      <span className="text-[11px] font-normal text-slate-500 dark:text-[#8696A0] tabular-nums">
                        {
                          accessoriesCatalog.filter(
                            (item) => item.enabled && lvState.level >= item.unlockLevel
                          ).length
                        }
                        /{accessoriesCatalog.filter((item) => item.enabled).length} unlocked
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {accessoriesCatalog
                        .filter((item) => item.enabled)
                        .map((item) => {
                          const accLabel = `${item.emoji} ${item.label}`;
                          const unlocked = lvState.level >= item.unlockLevel;
                          const active =
                            pet.equippedAccessory === accLabel ||
                            pet.equippedAccessory === item.label ||
                            pet.accessories?.includes(accLabel);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              disabled={!canInteract || busy || !unlocked}
                              onClick={() => void handleInteract('accessory', accLabel)}
                              title={
                                unlocked
                                  ? `Equip ${item.label}`
                                  : `Unlocks at Pet Level ${item.unlockLevel}`
                              }
                              className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                                !unlocked
                                  ? 'bg-slate-100/70 dark:bg-[#111B21]/60 border-slate-200 dark:border-[#22303A] text-slate-400 dark:text-[#6B7C85] cursor-not-allowed'
                                  : active
                                    ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                                    : 'bg-white dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1] hover:border-[#25D366]/45'
                              }`}
                            >
                              {!unlocked && <Lock className="w-3 h-3" />}
                              <span>{accLabel}</span>
                              {!unlocked && (
                                <span className="text-[10px] font-mono opacity-80">
                                  Lv.{item.unlockLevel}
                                </span>
                              )}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  {/* Achievement History & Milestones */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">
                      <span className="flex items-center gap-1.5">
                        <Trophy className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>Achievements &amp; Evolution Badges</span>
                      </span>
                      <span className="text-[11px] font-normal text-slate-500 dark:text-[#8696A0] tabular-nums">
                        {claimedAchSet.size}/{PET_ACHIEVEMENT_DEFS.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {PET_ACHIEVEMENT_DEFS.map((ach) => {
                        const claimed = claimedAchSet.has(ach.id);
                        const eligible =
                          ach.id === 'first_adopt' ||
                          (typeof ach.minLevel === 'number' && lvState.level >= ach.minLevel);
                        return (
                          <div
                            key={ach.id}
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                              claimed
                                ? 'bg-[#25D366]/10 border-[#25D366]/35'
                                : eligible
                                  ? 'bg-white dark:bg-[#111B21] border-amber-400/40'
                                  : 'bg-white/60 dark:bg-[#111B21]/60 border-slate-200/70 dark:border-[#22303A] opacity-70'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-lg shrink-0">{ach.emoji}</span>
                              <div className="min-w-0">
                                <p className="text-[11.5px] font-semibold text-slate-800 dark:text-[#E9EDEF] truncate">
                                  {ach.title}
                                </p>
                                <p className="text-[10px] text-slate-500 dark:text-[#8696A0] truncate">
                                  {ach.description}
                                </p>
                              </div>
                            </div>
                            {claimed ? (
                              <Check className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                            ) : eligible ? (
                              <button
                                type="button"
                                disabled={!canInteract || claimBusyId !== null}
                                onClick={() => void handleClaimAchievement(ach)}
                                className="px-2 py-1 rounded-lg bg-[#25D366] text-[#0B141A] text-[10px] font-bold shrink-0"
                              >
                                {claimBusyId === ach.id ? '...' : `+${ach.rewardXpOverride ?? xpCfg.achievementXp}`}
                              </button>
                            ) : (
                              <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {(xpProfile?.achievementHistory || []).length > 0 && (
                      <div className="pt-2 border-t border-slate-200/70 dark:border-[#22303A] space-y-1">
                        <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-[#8696A0]">
                          Recent History
                        </p>
                        {(xpProfile?.achievementHistory || []).slice(0, 4).map((entry) => (
                          <div
                            key={`${entry.id}_${entry.unlockedAtMs}`}
                            className="flex items-center justify-between text-[11px] text-slate-600 dark:text-[#AEBAC1]"
                          >
                            <span className="truncate">
                              {entry.emoji} {entry.title}
                            </span>
                            <span className="text-[#00A884] dark:text-[#25D366] font-mono shrink-0">
                              +{entry.rewardXp} XP
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Share Pet Moment right into Chat */}
                  {onPostUpdateToChat && (
                    <button
                      type="button"
                      disabled={!canInteract || sharingToChat}
                      onClick={() => void handleShareMoment()}
                      className="w-full min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200/80 dark:hover:bg-[#2A3942] border border-slate-200 dark:border-[#2A3942] text-slate-800 dark:text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                    >
                      {sharingToChat ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
                      ) : (
                        <MessageSquarePlus className="w-4 h-4 text-[#25D366]" />
                      )}
                      <span>Share Pet Update in Chat</span>
                    </button>
                  )}

                  {/* Open Full Pet Universe 2.0 & Entertainment 3.0 Hub */}
                  <button
                    type="button"
                    onClick={() => setUniverseHubOpen(true)}
                    className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#00A884] to-[#25D366] hover:brightness-105 text-[#0B141A] text-xs font-extrabold flex items-center justify-center gap-2 shadow-md transition-all"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Open Pet Universe Hub (Games, Shop, Racing &amp; House)</span>
                  </button>

                  {/* Show / Reset floating Pet inside this chat */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPetHiddenLocally(target.myUid, target.chatId, false);
                        onRestoreFloating?.();
                        triggerFeedback('Floating pet shown inside this chat!');
                      }}
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#25D366]/12 hover:bg-[#25D366]/20 border border-[#25D366]/30 text-[#00A884] dark:text-[#25D366] text-xs font-semibold transition-colors"
                    >
                      Show Pet in Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearSavedPetPosition(target.myUid, target.chatId);
                        onRestoreFloating?.();
                        triggerFeedback('Pet position reset to default!');
                      }}
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#182229] hover:bg-slate-200/80 dark:hover:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1] text-xs font-semibold transition-colors"
                    >
                      Reset Position
                    </button>
                  </div>
                </>
              );
            })()
          )}
        </div>
      </div>

      <PetUniverseHub
        open={universeHubOpen}
        onClose={() => setUniverseHubOpen(false)}
        uid={target.myUid}
        userName={target.myName}
        petConfig={petConfig}
        onNotice={(msg) => triggerFeedback(msg)}
      />
    </div>
  );
};
