import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff, Gamepad2, Heart, Moon, Sparkles, Utensils } from 'lucide-react';
import type {
  PetAnimationState,
  PetPositionPct,
  PetSystemConfig,
  PetXpProfileRecord,
  UserPetOverride,
  VirtualPetSpecies,
  VirtualPetState,
} from '../types';
import {
  getPetHiddenLocally,
  getSavedPetPosition,
  playPetSound,
  recordPetInteractionStat,
  resolveEffectivePetSettings,
  savePetPositionLocal,
  setPetHiddenLocally,
  triggerPetHaptic,
} from '../services/petSystemService';
import { interactChatPetDetailed, type ChatPetTarget } from '../services/friendshipHubService';
import {
  computePetLevelState,
  fetchPetXpProfile,
  getEvolutionStageForLevel,
} from '../services/petProgressionService';
import { subscribeChatPetXpAwarded } from '../services/chatPetXpClient';
import { LiveAnimatedPet } from './LiveAnimatedPet';

interface ChatFloatingPetProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  uid: string;
  userEmail?: string;
  userName?: string;
  chatId: string;
  isGroup: boolean;
  pet: VirtualPetState | null;
  target: ChatPetTarget;
  config: PetSystemConfig;
  userOverride: UserPetOverride | null;
  canInteract: boolean;
  onOpenPetRoom: () => void;
  onNotice?: (msg: string) => void;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * TikTok-style interactive floating Pet strictly contained inside the active
 * chat conversation viewport. Never mounts outside ChatThreadView.
 */
export const ChatFloatingPet: React.FC<ChatFloatingPetProps> = ({
  containerRef,
  uid,
  userEmail,
  userName,
  chatId,
  isGroup,
  pet,
  target,
  config,
  userOverride,
  canInteract,
  onOpenPetRoom,
  onNotice,
}) => {
  const effective = resolveEffectivePetSettings(config, userOverride, isGroup);

  const [hiddenLocally, setHiddenLocally] = useState<boolean>(() =>
    getPetHiddenLocally(uid, chatId)
  );
  const [posPct, setPosPct] = useState<PetPositionPct>(() => {
    const saved = getSavedPetPosition(uid, chatId);
    const base = saved || config.defaultPosition;
    return {
      xPct: clamp(base.xPct, config.allowedBounds.minX, config.allowedBounds.maxX),
      yPct: clamp(base.yPct, config.allowedBounds.minY, config.allowedBounds.maxY),
    };
  });
  const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({ w: 360, h: 520 });
  const [animState, setAnimState] = useState<PetAnimationState>(config.defaultIdleState || 'idle');
  const [isDragging, setIsDragging] = useState(false);
  const [lookVec, setLookVec] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [flipX, setFlipX] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const [celebrationKey, setCelebrationKey] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [moodTip, setMoodTip] = useState<string | null>(null);
  const [pageHidden, setPageHidden] = useState<boolean>(
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [actionBusy, setActionBusy] = useState(false);
  const [verifiedProfile, setVerifiedProfile] = useState<PetXpProfileRecord | null>(null);

  // Refs for lag-free 60fps pointer dragging (no React re-render storm on move!)
  const nodeRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPxX: number;
    startPxY: number;
    curPxX: number;
    curPxY: number;
    lastClientX: number;
    lastClientY: number;
    moved: boolean;
    rafId: number;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    startPxX: 0,
    startPxY: 0,
    curPxX: 0,
    curPxY: 0,
    lastClientX: 0,
    lastClientY: 0,
    moved: false,
    rafId: 0,
  });

  const lastInteractionAtRef = useRef<number>(Date.now());
  const lastTapAtRef = useRef<number>(0);
  const reactionTimerRef = useRef<number>(0);
  const menuTimerRef = useRef<number>(0);
  const moodTipTimerRef = useRef<number>(0);

  const species: VirtualPetSpecies =
    effective.speciesOverride ||
    (config.allowUserSpeciesChoice ? pet?.species : config.defaultSpecies) ||
    config.defaultSpecies ||
    'cat';

  const petDisplayName = effective.nameOverride || pet?.name || config.defaultName || 'Mochi';
  const sizePx = effective.sizePx;
  const effectiveXp = Math.max(pet?.xp ?? 0, verifiedProfile?.totalXp ?? 0);
  const effectiveLv = Math.max(
    pet?.level ?? 1,
    verifiedProfile?.level ?? 1,
    computePetLevelState(effectiveXp, config).level
  );
  const evolutionStage = getEvolutionStageForLevel(effectiveLv, config);

  // Reload saved position & hidden preference whenever switching chats
  useEffect(() => {
    setHiddenLocally(getPetHiddenLocally(uid, chatId));
    const saved = getSavedPetPosition(uid, chatId);
    const base = saved || config.defaultPosition;
    setPosPct({
      xPct: clamp(base.xPct, config.allowedBounds.minX, config.allowedBounds.maxX),
      yPct: clamp(base.yPct, config.allowedBounds.minY, config.allowedBounds.maxY),
    });
    setMenuOpen(false);
    setAnimState(config.defaultIdleState || 'idle');
    lastInteractionAtRef.current = Date.now();
  }, [uid, chatId, config.defaultPosition.xPct, config.defaultPosition.yPct, config.allowedBounds.minX, config.allowedBounds.maxX, config.allowedBounds.minY, config.allowedBounds.maxY, config.defaultIdleState]);

  // Pause animations when tab/app goes to background (saves battery!)
  useEffect(() => {
    const onVis = () => setPageHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Measure chat conversation area strictly & re-clamp on keyboard/resize/orientation
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({ w: rect.width, h: rect.height });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [containerRef]);

  // Clamp helper converting % <-> px strictly within viewport AND admin-defined bounds
  const computeClampedPx = useCallback(
    (rawX: number, rawY: number, w: number, h: number) => {
      const pad = 8;
      const half = sizePx / 2;
      const vpMinX = half + pad;
      const vpMaxX = Math.max(vpMinX, w - half - pad);
      const vpMinY = half + pad;
      const vpMaxY = Math.max(vpMinY, h - half - pad);

      const boundMinX = clamp((config.allowedBounds.minX / 100) * w, vpMinX, vpMaxX);
      const boundMaxX = clamp((config.allowedBounds.maxX / 100) * w, boundMinX, vpMaxX);
      const boundMinY = clamp((config.allowedBounds.minY / 100) * h, vpMinY, vpMaxY);
      const boundMaxY = clamp((config.allowedBounds.maxY / 100) * h, boundMinY, vpMaxY);

      return {
        x: clamp(rawX, boundMinX, boundMaxX),
        y: clamp(rawY, boundMinY, boundMaxY),
      };
    },
    [sizePx, config.allowedBounds.minX, config.allowedBounds.maxX, config.allowedBounds.minY, config.allowedBounds.maxY]
  );

  const curPx = computeClampedPx(
    (posPct.xPct / 100) * containerSize.w,
    (posPct.yPct / 100) * containerSize.h,
    containerSize.w,
    containerSize.h
  );

  const showTempMood = useCallback((msg: string) => {
    setMoodTip(msg);
    window.clearTimeout(moodTipTimerRef.current);
    moodTipTimerRef.current = window.setTimeout(() => setMoodTip(null), 2100);
  }, []);

  const triggerTemporaryState = useCallback((next: PetAnimationState, ms: number) => {
    setAnimState(next);
    window.clearTimeout(reactionTimerRef.current);
    reactionTimerRef.current = window.setTimeout(() => {
      if (!dragRef.current.active) {
        setAnimState(config.defaultIdleState || 'idle');
      }
    }, ms);
  }, [config.defaultIdleState]);

  // Load verified server Pet XP & celebrate live Chat-Based XP level-ups / evolutions
  useEffect(() => {
    let active = true;
    void fetchPetXpProfile(uid).then((prof) => {
      if (active && prof) setVerifiedProfile(prof);
    });

    const unsubAward = subscribeChatPetXpAwarded((detail) => {
      if (!active) return;
      if (detail.profile) setVerifiedProfile(detail.profile);
      if (!detail.evaluated?.allowed) return;

      if (detail.evaluated.leveledUp || detail.evaluated.evolved) {
        setCelebrationKey((k) => k + 1);
        setBurstKey((k) => k + 1);
        playPetSound('levelup', config);
        triggerTemporaryState('jumping', 2000);
        const stageInfo = getEvolutionStageForLevel(detail.evaluated.newLevel, config);
        if (detail.evaluated.evolved) {
          showTempMood(`Evolution! ${stageInfo.emoji} ${stageInfo.name}`);
          onNotice?.(`${petDisplayName} evolved into ${stageInfo.name} (Lv.${detail.evaluated.newLevel})!`);
        } else {
          showTempMood(`Level Up! Lv.${detail.evaluated.newLevel}`);
          onNotice?.(`${petDisplayName} leveled up to Level ${detail.evaluated.newLevel}!`);
        }
      } else if (detail.evaluated.xpAwarded > 0 && config.showMoodTooltipOnTap && !isDragging) {
        setBurstKey((k) => k + 1);
        showTempMood(`+${detail.evaluated.xpAwarded} Chat XP · Lv.${detail.evaluated.newLevel}`);
      }
    });

    const onRevoked = (ev: Event) => {
      const custom = ev as CustomEvent<{ profile?: PetXpProfileRecord }>;
      if (active && custom.detail?.profile) {
        setVerifiedProfile(custom.detail.profile);
      } else if (active) {
        void fetchPetXpProfile(uid).then((prof) => {
          if (active && prof) setVerifiedProfile(prof);
        });
      }
    };
    window.addEventListener('nexus:pet-xp-revoked', onRevoked);

    return () => {
      active = false;
      unsubAward();
      window.removeEventListener('nexus:pet-xp-revoked', onRevoked);
    };
  }, [uid, config, petDisplayName, isDragging, showTempMood, triggerTemporaryState, onNotice]);

  // Autonomous playful idle behavior (walking, jumping, sleeping when inactive)
  useEffect(() => {
    if (pageHidden || isDragging || !effective.enabled || hiddenLocally) return;
    const intervalMs = Math.max(4500, Math.round((config.wanderIntervalSec || 18) * 1000 / Math.max(0.5, config.movementSpeed || 1)));

    const id = window.setInterval(() => {
      if (document.hidden || dragRef.current.active) return;
      const idleSec = (Date.now() - lastInteractionAtRef.current) / 1000;

      if (config.sleepingEnabled && idleSec >= (config.idleSleepTimeoutSec || 35)) {
        setAnimState('sleeping');
        return;
      }

      if (!config.autonomousWanderEnabled) {
        setAnimState(config.defaultIdleState || 'idle');
        return;
      }

      const roll = Math.random();
      if (config.jumpingEnabled && roll < 0.28) {
        triggerTemporaryState('jumping', 1500);
        playPetSound('jump', config);
      } else if (config.walkingEnabled && roll < 0.68 && effective.canDrag) {
        // Gentle short stroll within allowed bounds
        const deltaX = (Math.random() - 0.5) * 18;
        const deltaY = (Math.random() - 0.5) * 8;
        setFlipX(deltaX < 0);
        setPosPct((prev) => {
          const next = {
            xPct: clamp(prev.xPct + deltaX, config.allowedBounds.minX, config.allowedBounds.maxX),
            yPct: clamp(prev.yPct + deltaY, config.allowedBounds.minY, config.allowedBounds.maxY),
          };
          savePetPositionLocal(uid, chatId, next);
          return next;
        });
        triggerTemporaryState('walking', 1800);
      } else {
        setAnimState(config.defaultIdleState || 'idle');
      }
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [
    pageHidden,
    isDragging,
    effective.enabled,
    effective.canDrag,
    hiddenLocally,
    config,
    uid,
    chatId,
    triggerTemporaryState,
  ]);

  useEffect(() => {
    return () => {
      window.clearTimeout(reactionTimerRef.current);
      window.clearTimeout(menuTimerRef.current);
      window.clearTimeout(moodTipTimerRef.current);
      if (dragRef.current.rafId) cancelAnimationFrame(dragRef.current.rafId);
    };
  }, []);

  // Pointer Events (Android touch, iOS Safari, mouse — unified & zero page scrolling!)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!effective.enabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    lastInteractionAtRef.current = Date.now();

    const drag = dragRef.current;
    drag.active = true;
    drag.pointerId = e.pointerId;
    drag.startClientX = e.clientX;
    drag.startClientY = e.clientY;
    drag.lastClientX = e.clientX;
    drag.lastClientY = e.clientY;
    drag.startPxX = curPx.x;
    drag.startPxY = curPx.y;
    drag.curPxX = curPx.x;
    drag.curPxY = curPx.y;
    drag.moved = false;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Safe fallback
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      if (!effective.canDrag) return;
      drag.moved = true;
      setIsDragging(true);
      setMenuOpen(false);
      setAnimState('dragging');
      triggerPetHaptic(config.hapticFeedbackEnabled, 10);
    }

    if (!drag.moved || !effective.canDrag) return;

    e.preventDefault();
    e.stopPropagation();

    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const clamped = computeClampedPx(drag.startPxX + dx, drag.startPxY + dy, rect.width, rect.height);
    drag.curPxX = clamped.x;
    drag.curPxY = clamped.y;

    const vx = e.clientX - drag.lastClientX;
    const vy = e.clientY - drag.lastClientY;
    drag.lastClientX = e.clientX;
    drag.lastClientY = e.clientY;
    if (Math.abs(vx) > 0.6) setFlipX(vx < 0);

    // Direct GPU transform write inside rAF for silky-smooth 60fps Android dragging
    if (!drag.rafId) {
      drag.rafId = requestAnimationFrame(() => {
        drag.rafId = 0;
        if (nodeRef.current) {
          nodeRef.current.style.transform = `translate3d(${drag.curPxX - sizePx / 2}px, ${drag.curPxY - sizePx / 2}px, 0)`;
        }
        setLookVec({
          x: clamp(vx * 0.25, -1, 1),
          y: clamp(vy * 0.25, -1, 1),
        });
      });
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    drag.active = false;
    drag.pointerId = -1;
    if (drag.rafId) {
      cancelAnimationFrame(drag.rafId);
      drag.rafId = 0;
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    setLookVec({ x: 0, y: 0 });
    lastInteractionAtRef.current = Date.now();

    if (drag.moved) {
      setIsDragging(false);
      const el = containerRef.current;
      const w = el?.getBoundingClientRect().width || containerSize.w;
      const h = el?.getBoundingClientRect().height || containerSize.h;
      const nextPct: PetPositionPct = {
        xPct: clamp((drag.curPxX / Math.max(1, w)) * 100, config.allowedBounds.minX, config.allowedBounds.maxX),
        yPct: clamp((drag.curPxY / Math.max(1, h)) * 100, config.allowedBounds.minY, config.allowedBounds.maxY),
      };
      setPosPct(nextPct);
      savePetPositionLocal(uid, chatId, nextPct);
      triggerTemporaryState('happy', 650);
      recordPetInteractionStat({
        uid,
        displayName: userName,
        email: userEmail,
        petName: petDisplayName,
        species,
        level: pet?.level || 1,
        chatId,
        kind: 'drag',
      });
      return;
    }

    // Short TAP handling
    if (!config.touchReactionsEnabled || !config.tapReactionEnabled) return;
    const now = Date.now();
    const isDoubleTap = now - lastTapAtRef.current < 300;
    lastTapAtRef.current = now;

    if (isDoubleTap && config.doubleTapOpensRoom) {
      setMenuOpen(false);
      onOpenPetRoom();
      return;
    }

    setBurstKey((k) => k + 1);
    triggerPetHaptic(config.hapticFeedbackEnabled, 14);
    playPetSound('tap', config);
    triggerTemporaryState(config.jumpingEnabled && Math.random() < 0.25 ? 'jumping' : 'happy', 1500);
    if (config.showMoodTooltipOnTap) {
      showTempMood(
        pet || verifiedProfile ? `${petDisplayName} · Lv.${effectiveLv}` : `Tap twice for Pet Room!`
      );
    }
    if (config.showQuickActionsOnTap) {
      setMenuOpen((prev) => !prev);
      window.clearTimeout(menuTimerRef.current);
      menuTimerRef.current = window.setTimeout(() => setMenuOpen(false), 6000);
    }

    // Visual/sound/haptic delight only — XP is earned strictly from genuine chat messages
    recordPetInteractionStat({
      uid,
      displayName: userName,
      email: userEmail,
      petName: petDisplayName,
      species,
      level: effectiveLv,
      chatId,
      kind: 'tap',
    });
  };

  const handleQuickCare = async (action: 'feed' | 'play' | 'nap' | 'hug') => {
    if (actionBusy) return;
    lastInteractionAtRef.current = Date.now();
    if (!pet) {
      setMenuOpen(false);
      onOpenPetRoom();
      return;
    }
    if (!canInteract) {
      onNotice?.('Pet interactions are paused while messaging is restricted.');
      return;
    }
    setActionBusy(true);
    try {
      const outcome = await interactChatPetDetailed(
        target,
        pet,
        action,
        target.myName,
        undefined,
        config
      );
      const updated = outcome.pet;
      setBurstKey((k) => k + 1);
      triggerPetHaptic(config.hapticFeedbackEnabled, [10, 25, 10]);

      const xpLabel =
        outcome.xpAwarded > 0
          ? `+${outcome.xpAwarded} XP`
          : outcome.cooldownRemainingSec > 0
            ? `Cooldown ${outcome.cooldownRemainingSec}s`
            : 'Done!';

      if (action === 'nap') {
        playPetSound('sleep', config);
        triggerTemporaryState('sleeping', 4500);
        showTempMood(`Sweet dreams! ${xpLabel}`);
      } else if (action === 'play') {
        playPetSound('play', config);
        triggerTemporaryState('jumping', 1900);
        showTempMood(`So fun! ${xpLabel}`);
      } else if (action === 'feed') {
        playPetSound('feed', config);
        triggerTemporaryState('happy', 1800);
        showTempMood(`Yummy! ${xpLabel}`);
      } else {
        playPetSound('hug', config);
        triggerTemporaryState('happy', 1800);
        showTempMood(`Warm hug! ${xpLabel}`);
      }
      if (outcome.leveledUp || outcome.evolved) {
        setCelebrationKey((k) => k + 1);
        playPetSound('levelup', config);
        onNotice?.(
          outcome.evolved && outcome.newStageName
            ? `${updated.name} evolved into ${outcome.newStageName} (Lv.${updated.level})!`
            : `${updated.name} leveled up to Level ${updated.level}!`
        );
      }
      recordPetInteractionStat({
        uid,
        displayName: userName,
        email: userEmail,
        petName: updated.name,
        species: updated.species,
        level: updated.level,
        chatId,
        kind: action,
      });
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Unable to care for pet right now.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleHideLocally = () => {
    setPetHiddenLocally(uid, chatId, true);
    setHiddenLocally(true);
    setMenuOpen(false);
    onNotice?.('Pet hidden for this chat. Open Chat Pet in the menu to bring it back.');
  };

  if (!effective.enabled) return null;
  if (config.requireAdoptionToFloat && !pet && !userOverride?.assignedSpecies) return null;
  if (hiddenLocally && config.allowUserHideLocally) return null;

  // Position quick-action pill above or below pet so it never clips outside chat viewport
  const openBelow = curPx.y < 110;
  const alignRight = curPx.x > containerSize.w * 0.55;

  const stateAssetOverride = effective.stateAssets[animState];

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden z-[18]"
      aria-live="polite"
    >
      <div
        ref={nodeRef}
        role="button"
        tabIndex={0}
        aria-label={`${petDisplayName} interactive chat pet`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenPetRoom();
          }
        }}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: `${sizePx}px`,
          height: `${sizePx}px`,
          transform: `translate3d(${curPx.x - sizePx / 2}px, ${curPx.y - sizePx / 2}px, 0)`,
          opacity: isDragging ? Math.min(1, config.opacity + 0.08) : config.opacity,
          transition: isDragging
            ? 'none'
            : `transform ${Math.round(420 / Math.max(0.5, config.movementSpeed || 1))}ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease`,
          touchAction: effective.canDrag ? 'none' : 'manipulation',
          willChange: 'transform',
        }}
        className={`pointer-events-auto select-none outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] rounded-full ${
          effective.canDrag
            ? isDragging
              ? 'cursor-grabbing'
              : 'cursor-grab'
            : 'cursor-pointer'
        }`}
      >
        <LiveAnimatedPet
          species={species}
          state={animState}
          size={sizePx}
          equippedAccessory={config.showEquippedAccessory ? pet?.equippedAccessory : ''}
          evolutionStage={evolutionStage.id}
          evolutionAuraColor={evolutionStage.auraColor}
          evolutionScaleFactor={evolutionStage.scaleFactor}
          celebrationKey={celebrationKey}
          lookX={lookVec.x}
          lookY={lookVec.y}
          flipX={flipX}
          animationSpeed={config.animationSpeed}
          intensity={config.animationIntensity}
          blinkingEnabled={config.blinkingEnabled}
          breathingEnabled={config.breathingEnabled}
          headTiltEnabled={config.headTiltEnabled}
          glowEnabled={config.glowEnabled}
          particleBurstKey={burstKey}
          particleBurstEnabled={config.particleBurstEnabled}
          customAssetUrl={evolutionStage.customAssetUrl || effective.customAssetUrl}
          customAssetKind={effective.customAssetKind}
          stateAssetOverride={stateAssetOverride}
          paused={pageHidden}
        />

        {/* Compact Optional Name Tag */}
        {config.showNameBadge && !isDragging && (
          <div className="pointer-events-none absolute -bottom-2.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-black/65 backdrop-blur-sm border border-white/15 text-[9.5px] font-semibold text-white whitespace-nowrap shadow">
            {petDisplayName}
            {(pet || verifiedProfile) ? ` · Lv.${effectiveLv}` : ''}
          </div>
        )}

        {/* Transient Mood / Feedback Bubble */}
        {moodTip && !menuOpen && !isDragging && (
          <div
            className={`pointer-events-none absolute ${
              openBelow ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
            } ${alignRight ? 'right-0' : 'left-0'} px-2.5 py-1 rounded-xl bg-[#111B21]/92 border border-[#25D366]/40 text-[10.5px] font-semibold text-[#E9EDEF] whitespace-nowrap shadow-lg animate-fade-in`}
          >
            {moodTip}
          </div>
        )}

        {/* Compact Quick-Action Strip on Tap (auto-collapses so it never blocks chat) */}
        {menuOpen && !isDragging && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`absolute ${
              openBelow ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
            } ${alignRight ? 'right-0' : 'left-0'} flex items-center gap-1 p-1 rounded-2xl bg-[#111B21]/95 backdrop-blur-md border border-[#2A3942] shadow-2xl animate-fade-in`}
          >
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleQuickCare('feed')}
              title="Feed"
              aria-label="Feed pet"
              className="w-8 h-8 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 flex items-center justify-center"
            >
              <Utensils className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleQuickCare('play')}
              title="Play"
              aria-label="Play with pet"
              className="w-8 h-8 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center"
            >
              <Gamepad2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleQuickCare('nap')}
              title="Sleep"
              aria-label="Rest pet"
              className="w-8 h-8 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 flex items-center justify-center"
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleQuickCare('hug')}
              title="Hug"
              aria-label="Hug pet"
              className="w-8 h-8 rounded-xl bg-pink-500/15 hover:bg-pink-500/25 text-pink-300 flex items-center justify-center"
            >
              <Heart className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenPetRoom();
              }}
              title="Open Pet Room"
              aria-label="Open Pet Room"
              className="w-8 h-8 rounded-xl bg-[#25D366]/20 hover:bg-[#25D366]/30 text-[#25D366] flex items-center justify-center"
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            {config.allowUserHideLocally && (
              <button
                type="button"
                onClick={handleHideLocally}
                title="Hide in this chat"
                aria-label="Hide pet in this chat"
                className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/15 text-[#8696A0] flex items-center justify-center"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
