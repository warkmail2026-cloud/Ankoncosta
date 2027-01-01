import React, { useEffect, useState } from 'react';
import type {
  PetAccessoryCategory,
  PetAnimationIntensity,
  PetAnimationState,
  PetAnimationStateAsset,
  PetAssetKind,
  PetEvolutionStageId,
  VirtualPetSpecies,
} from '../types';
import { resolveAccessoryById } from '../services/petUniverseService';

export interface LiveAnimatedPetProps {
  species: VirtualPetSpecies;
  state?: PetAnimationState;
  size?: number;
  equippedAccessory?: string;
  equippedSlots?: Partial<Record<PetAccessoryCategory, string>>;
  evolutionStage?: PetEvolutionStageId;
  evolutionAuraColor?: string;
  evolutionScaleFactor?: number;
  celebrationKey?: number;
  lookX?: number; // -1..1 pupil horizontal tracking
  lookY?: number; // -1..1 pupil vertical tracking
  flipX?: boolean;
  animationSpeed?: number;
  intensity?: PetAnimationIntensity;
  blinkingEnabled?: boolean;
  breathingEnabled?: boolean;
  headTiltEnabled?: boolean;
  glowEnabled?: boolean;
  particleBurstKey?: number;
  particleBurstEnabled?: boolean;
  customAssetUrl?: string;
  customAssetKind?: PetAssetKind;
  stateAssetOverride?: PetAnimationStateAsset;
  paused?: boolean;
  className?: string;
}

interface SpeciesPalette {
  body: string;
  bodyShade: string;
  belly: string;
  earInner: string;
  cheek: string;
  accent: string;
  glow: string;
  tail: string;
  nose: string;
}

export const SPECIES_PALETTES: Record<VirtualPetSpecies, SpeciesPalette> = {
  cat: {
    body: '#FDE4BA',
    bodyShade: '#F5C989',
    belly: '#FFF9ED',
    earInner: '#FDA4AF',
    cheek: '#FB7185',
    accent: '#F59E0B',
    glow: 'rgba(245, 158, 11, 0.32)',
    tail: '#F2B86B',
    nose: '#FB7185',
  },
  puppy: {
    body: '#E8C39A',
    bodyShade: '#C89B6C',
    belly: '#FFF6EA',
    earInner: '#9C6D46',
    cheek: '#FB7185',
    accent: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.3)',
    tail: '#B98456',
    nose: '#3F2A1D',
  },
  bunny: {
    body: '#FFF5F7',
    bodyShade: '#F8D7E1',
    belly: '#FFFFFF',
    earInner: '#F9A8D4',
    cheek: '#F472B6',
    accent: '#EC4899',
    glow: 'rgba(244, 114, 182, 0.3)',
    tail: '#FFFFFF',
    nose: '#F472B6',
  },
  fox: {
    body: '#FB923C',
    bodyShade: '#EA580C',
    belly: '#FFF7ED',
    earInner: '#431407',
    cheek: '#FDA4AF',
    accent: '#F97316',
    glow: 'rgba(249, 115, 22, 0.34)',
    tail: '#FB923C',
    nose: '#271710',
  },
  dragon: {
    body: '#34D399',
    bodyShade: '#059669',
    belly: '#FEF3C7',
    earInner: '#FBBF24',
    cheek: '#6EE7B7',
    accent: '#10B981',
    glow: 'rgba(37, 211, 102, 0.36)',
    tail: '#10B981',
    nose: '#064E3B',
  },
  panda: {
    body: '#F8FAFC',
    bodyShade: '#E2E8F0',
    belly: '#FFFFFF',
    earInner: '#1E293B',
    cheek: '#FDA4AF',
    accent: '#25D366',
    glow: 'rgba(37, 211, 102, 0.28)',
    tail: '#1E293B',
    nose: '#0F172A',
  },
  penguin: {
    body: '#334155',
    bodyShade: '#1E293B',
    belly: '#F8FAFC',
    earInner: '#38BDF8',
    cheek: '#FDA4AF',
    accent: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.34)',
    tail: '#1E293B',
    nose: '#F59E0B',
  },
  tiger: {
    body: '#FDBA74',
    bodyShade: '#EA580C',
    belly: '#FFF7ED',
    earInner: '#292524',
    cheek: '#FDA4AF',
    accent: '#F97316',
    glow: 'rgba(249, 115, 22, 0.36)',
    tail: '#FB923C',
    nose: '#FB7185',
  },
  lion: {
    body: '#FCD34D',
    bodyShade: '#D97706',
    belly: '#FEF9C3',
    earInner: '#92400E',
    cheek: '#FCA5A5',
    accent: '#F59E0B',
    glow: 'rgba(245, 158, 11, 0.36)',
    tail: '#D97706',
    nose: '#78350F',
  },
  dinosaur: {
    body: '#86EFAC',
    bodyShade: '#16A34A',
    belly: '#ECFCCB',
    earInner: '#22C55E',
    cheek: '#FDA4AF',
    accent: '#4ADE80',
    glow: 'rgba(74, 222, 128, 0.34)',
    tail: '#22C55E',
    nose: '#14532D',
  },
  wolf: {
    body: '#CBD5E1',
    bodyShade: '#64748B',
    belly: '#F8FAFC',
    earInner: '#334155',
    cheek: '#93C5FD',
    accent: '#60A5FA',
    glow: 'rgba(96, 165, 250, 0.34)',
    tail: '#94A3B8',
    nose: '#0F172A',
  },
  bear: {
    body: '#C08457',
    bodyShade: '#8B5A2B',
    belly: '#F5E0C3',
    earInner: '#6B3F1D',
    cheek: '#FDA4AF',
    accent: '#D97706',
    glow: 'rgba(217, 119, 6, 0.3)',
    tail: '#8B5A2B',
    nose: '#3B2314',
  },
  unicorn: {
    body: '#FDF4FF',
    bodyShade: '#F5D0FE',
    belly: '#FFFFFF',
    earInner: '#F0ABFC',
    cheek: '#F472B6',
    accent: '#E879F9',
    glow: 'rgba(232, 121, 249, 0.38)',
    tail: '#C084FC',
    nose: '#F472B6',
  },
  phoenix: {
    body: '#FB7185',
    bodyShade: '#E11D48',
    belly: '#FDE68A',
    earInner: '#FBBF24',
    cheek: '#FDE047',
    accent: '#F97316',
    glow: 'rgba(251, 146, 60, 0.44)',
    tail: '#F59E0B',
    nose: '#FBBF24',
  },
  griffin: {
    body: '#E2E8F0',
    bodyShade: '#94A3B8',
    belly: '#FEF3C7',
    earInner: '#FBBF24',
    cheek: '#FDA4AF',
    accent: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.38)',
    tail: '#CA8A04',
    nose: '#F59E0B',
  },
  celestial: {
    body: '#312E81',
    bodyShade: '#1E1B4B',
    belly: '#A5B4FC',
    earInner: '#34D399',
    cheek: '#38BDF8',
    accent: '#25D366',
    glow: 'rgba(52, 211, 153, 0.42)',
    tail: '#4F46E5',
    nose: '#6EE7B7',
  },
  starlight_kit: {
    body: '#A7F3D0',
    bodyShade: '#10B981',
    belly: '#ECFDF5',
    earInner: '#FDE68A',
    cheek: '#F9A8D4',
    accent: '#38BDF8',
    glow: 'rgba(34, 211, 238, 0.46)',
    tail: '#34D399',
    nose: '#F472B6',
  },
};

function getAmpMultiplier(intensity: PetAnimationIntensity): number {
  if (intensity === 'subtle') return 0.55;
  if (intensity === 'lively') return 1.35;
  return 1;
}

const SpritePlayer: React.FC<{
  url: string;
  columns: number;
  frames: number;
  fps: number;
  size: number;
  paused?: boolean;
}> = ({ url, columns, frames, fps, size, paused }) => {
  const [frame, setFrame] = useState(0);
  const safeCols = Math.max(1, columns);
  const safeFrames = Math.max(1, frames);
  const rows = Math.max(1, Math.ceil(safeFrames / safeCols));

  useEffect(() => {
    if (paused || safeFrames <= 1) return;
    const ms = Math.max(40, Math.round(1000 / Math.max(1, fps)));
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setFrame((prev) => (prev + 1) % safeFrames);
    }, ms);
    return () => window.clearInterval(id);
  }, [paused, safeFrames, fps]);

  const col = frame % safeCols;
  const row = Math.floor(frame / safeCols);
  const posX = safeCols > 1 ? (col / (safeCols - 1)) * 100 : 0;
  const posY = rows > 1 ? (row / (rows - 1)) * 100 : 0;

  return (
    <div
      style={{
        width: size,
        height: size,
        backgroundImage: `url("${url}")`,
        backgroundSize: `${safeCols * 100}% ${rows * 100}%`,
        backgroundPosition: `${posX}% ${posY}%`,
        backgroundRepeat: 'no-repeat',
      }}
      aria-hidden="true"
    />
  );
};

export const LiveAnimatedPet: React.FC<LiveAnimatedPetProps> = ({
  species,
  state = 'idle',
  size = 68,
  equippedAccessory = '',
  equippedSlots,
  evolutionStage = 'baby',
  evolutionAuraColor,
  evolutionScaleFactor = 1,
  celebrationKey = 0,
  lookX = 0,
  lookY = 0,
  flipX = false,
  animationSpeed = 1,
  intensity = 'normal',
  blinkingEnabled = true,
  breathingEnabled = true,
  headTiltEnabled = true,
  glowEnabled = true,
  particleBurstKey = 0,
  particleBurstEnabled = true,
  customAssetUrl = '',
  customAssetKind = 'image',
  stateAssetOverride,
  paused = false,
  className = '',
}) => {
  const [isBlinking, setIsBlinking] = useState(false);
  const [idleGlance, setIdleGlance] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [burstActive, setBurstActive] = useState(false);
  const [celebrating, setCelebrating] = useState(false);

  const pal = SPECIES_PALETTES[species] || SPECIES_PALETTES.cat;
  const amp = getAmpMultiplier(intensity);
  const spd = Math.max(0.4, Math.min(2.2, animationSpeed || 1));

  useEffect(() => {
    if (!blinkingEnabled || paused || state === 'sleeping') {
      setIsBlinking(false);
      return;
    }
    let alive = true;
    let blinkTimer = 0;
    let reopenTimer = 0;

    const scheduleNext = () => {
      const waitMs = 2200 + Math.random() * 3400;
      blinkTimer = window.setTimeout(() => {
        if (!alive) return;
        if (document.hidden) {
          scheduleNext();
          return;
        }
        setIsBlinking(true);
        reopenTimer = window.setTimeout(() => {
          if (!alive) return;
          setIsBlinking(false);
          if (Math.random() < 0.22) {
            blinkTimer = window.setTimeout(() => {
              if (!alive) return;
              setIsBlinking(true);
              reopenTimer = window.setTimeout(() => {
                if (alive) {
                  setIsBlinking(false);
                  scheduleNext();
                }
              }, 115);
            }, 140);
          } else {
            scheduleNext();
          }
        }, 130);
      }, waitMs);
    };

    scheduleNext();
    return () => {
      alive = false;
      window.clearTimeout(blinkTimer);
      window.clearTimeout(reopenTimer);
    };
  }, [blinkingEnabled, paused, state]);

  useEffect(() => {
    if (paused || state !== 'idle') {
      setIdleGlance({ x: 0, y: 0 });
      return;
    }
    const id = window.setInterval(() => {
      if (document.hidden) return;
      const roll = Math.random();
      if (roll < 0.4) {
        setIdleGlance({ x: 0, y: 0 });
      } else {
        setIdleGlance({
          x: (Math.random() - 0.5) * 3.2,
          y: (Math.random() - 0.5) * 1.6,
        });
      }
    }, 2800);
    return () => window.clearInterval(id);
  }, [paused, state]);

  useEffect(() => {
    if (!particleBurstKey || !particleBurstEnabled) return;
    setBurstActive(true);
    const t = window.setTimeout(() => setBurstActive(false), 900);
    return () => window.clearTimeout(t);
  }, [particleBurstKey, particleBurstEnabled]);

  useEffect(() => {
    if (!celebrationKey) return;
    setCelebrating(true);
    const t = window.setTimeout(() => setCelebrating(false), 2100);
    return () => window.clearTimeout(t);
  }, [celebrationKey]);

  const effectiveAsset = stateAssetOverride?.assetUrl
    ? {
        url: stateAssetOverride.assetUrl,
        kind: stateAssetOverride.kind || 'image',
        spriteColumns: stateAssetOverride.spriteColumns || 4,
        spriteFrames: stateAssetOverride.spriteFrames || 4,
        spriteFps: stateAssetOverride.spriteFps || 8,
      }
    : customAssetUrl
      ? {
          url: customAssetUrl,
          kind: customAssetKind || 'image',
          spriteColumns: 4,
          spriteFrames: 4,
          spriteFps: 8,
        }
      : null;

  const stateBodyClass =
    state === 'walking' || state === 'running'
      ? 'nx-pet-walk'
      : state === 'jumping' || state === 'excited' || state === 'level_up' || state === 'evolution'
        ? 'nx-pet-jump'
        : state === 'sleeping'
          ? 'nx-pet-sleep'
          : state === 'happy' || state === 'eating' || state === 'playing' || state === 'legendary'
            ? 'nx-pet-happy'
            : state === 'dragging'
              ? 'nx-pet-drag'
              : breathingEnabled
                ? 'nx-pet-breathe'
                : '';

  const isCheerfulExpression =
    state === 'happy' || state === 'excited' || state === 'playing' || state === 'level_up' || state === 'evolution' || state === 'legendary';
  const isBeakSpecies = species === 'penguin' || species === 'phoenix' || species === 'griffin';
  const isDarkFaceMask = species === 'celestial';
  const eyeColor = species === 'panda' || isDarkFaceMask ? '#FFFFFF' : '#1E1B18';

  const pupilDx = Math.max(-3.6, Math.min(3.6, lookX * 3.5 + (state === 'idle' ? idleGlance.x : 0)));
  const pupilDy = Math.max(-2.6, Math.min(2.6, lookY * 2.5 + (state === 'idle' ? idleGlance.y : 0)));

  // Resolve 9 accessory slots cleanly
  const hatAcc = resolveAccessoryById(equippedSlots?.hat);
  const crownAcc = resolveAccessoryById(equippedSlots?.crown);
  const glassesAcc = resolveAccessoryById(equippedSlots?.glasses);
  const clothesAcc = resolveAccessoryById(equippedSlots?.clothes);
  const wingsAcc = resolveAccessoryById(equippedSlots?.wings);
  const shoesAcc = resolveAccessoryById(equippedSlots?.shoes);
  const bgAcc = resolveAccessoryById(equippedSlots?.background);
  const auraAcc = resolveAccessoryById(equippedSlots?.aura);
  const fxAcc = resolveAccessoryById(equippedSlots?.effect);
  const legacyAccEmoji = equippedAccessory ? equippedAccessory.split(' ')[0] : '';

  const cssVars = {
    '--pet-amp': String(amp),
    '--pet-spd': String(spd * (state === 'running' ? 1.45 : 1)),
    width: `${size}px`,
    height: `${size}px`,
  } as React.CSSProperties;

  const isElevatedStage =
    evolutionStage === 'advanced' ||
    evolutionStage === 'elite' ||
    evolutionStage === 'teen' ||
    evolutionStage === 'adult' ||
    evolutionStage === 'legendary';

  return (
    <div
      className={`relative select-none pointer-events-none flex items-center justify-center ${
        paused ? 'nx-pet-paused' : ''
      } ${className}`}
      style={cssVars}
    >
      {/* Equipped Background Slot */}
      {bgAcc && (
        <div
          className="absolute inset-0 rounded-full opacity-35 blur-[1px] pointer-events-none"
          style={{
            background: bgAcc.id === 'bg_cosmos' ? 'radial-gradient(circle, #4338CA 0%, #0B141A 75%)' : 'radial-gradient(circle, #25D366 0%, #0B141A 75%)',
          }}
        />
      )}

      {/* Ambient Soft Glow */}
      {glowEnabled && (
        <div
          className={`absolute rounded-full blur-md transition-all duration-300 ${
            celebrating || state === 'evolution' || state === 'level_up'
              ? 'inset-[-6px] animate-ping'
              : evolutionStage === 'legendary' || state === 'legendary'
                ? 'inset-[-3px] animate-pulse'
                : 'inset-1'
          }`}
          style={{
            background: auraAcc?.tintColor || evolutionAuraColor || pal.glow,
            opacity: celebrating
              ? 0.78
              : state === 'sleeping'
                ? 0.28
                : evolutionStage === 'legendary' || state === 'legendary'
                  ? 0.88
                  : evolutionStage === 'elite' || evolutionStage === 'adult'
                    ? 0.75
                    : evolutionStage === 'advanced' || evolutionStage === 'teen'
                      ? 0.68
                      : isCheerfulExpression
                        ? 0.84
                        : 0.52,
          }}
        />
      )}

      {/* Evolution / Equipped Aura Ring */}
      {(isElevatedStage || celebrating || auraAcc) && (
        <div
          className="absolute inset-0 rounded-full border pointer-events-none transition-all duration-300"
          style={{
            borderColor:
              auraAcc?.tintColor ||
              (celebrating || evolutionStage === 'legendary'
                ? 'rgba(250, 204, 21, 0.76)'
                : evolutionStage === 'elite' || evolutionStage === 'adult'
                  ? 'rgba(168, 85, 247, 0.6)'
                  : 'rgba(37, 211, 102, 0.55)'),
            boxShadow:
              evolutionStage === 'legendary' || celebrating || auraAcc
                ? `0 0 14px ${auraAcc?.tintColor || 'rgba(250, 204, 21, 0.42)'}`
                : '0 0 10px rgba(37, 211, 102, 0.25)',
          }}
        />
      )}

      {/* Subtle Legendary Crown Sparkle */}
      {(evolutionStage === 'legendary' || state === 'legendary') && !paused && state !== 'sleeping' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-1.5 left-1 text-[10px] leading-none drop-shadow text-amber-300"
        >
          ✦
        </span>
      )}

      {/* Ground Contact Shadow */}
      <div
        className={`absolute bottom-[3px] left-1/2 -translate-x-1/2 rounded-full bg-black/45 blur-[2px] ${
          state === 'jumping' || state === 'excited' ? 'nx-pet-shadow-jump' : ''
        }`}
        style={{
          width: `${Math.round(size * 0.58)}px`,
          height: `${Math.max(5, Math.round(size * 0.12))}px`,
          opacity: state === 'dragging' ? 0.16 : 0.32,
          transition: 'opacity 200ms ease, transform 200ms ease',
        }}
      />

      {/* Character Container */}
      <div
        className={`relative w-full h-full flex items-center justify-center transition-transform duration-150 ${stateBodyClass}`}
        style={{
          transform: `${flipX ? 'scaleX(-1) ' : ''}scale(${Math.max(0.86, Math.min(1.16, evolutionScaleFactor || 1))})`,
        }}
      >
        {effectiveAsset ? (
          effectiveAsset.kind === 'sprite' ? (
            <SpritePlayer
              url={effectiveAsset.url}
              columns={effectiveAsset.spriteColumns}
              frames={effectiveAsset.spriteFrames}
              fps={effectiveAsset.spriteFps}
              size={Math.round(size * 0.94)}
              paused={paused}
            />
          ) : (
            <img
              src={effectiveAsset.url}
              alt={species}
              draggable={false}
              className="w-[92%] h-[92%] object-contain drop-shadow-md select-none pointer-events-none"
            />
          )
        ) : (
          <svg
            viewBox="0 0 100 100"
            className="w-full h-full overflow-visible drop-shadow-[0_4px_10px_rgba(0,0,0,0.3)]"
            aria-hidden="true"
          >
            {/* TAIL (behind body) */}
            <g className={state !== 'sleeping' ? 'nx-pet-tail' : undefined}>
              {(species === 'cat' || species === 'tiger' || species === 'starlight_kit') && (
                <path
                  d="M72 72 Q92 64 88 46 Q86 38 80 42 Q84 56 68 65 Z"
                  fill={pal.tail}
                  stroke="#3B2A1E"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              )}
              {(species === 'puppy' || species === 'wolf') && (
                <path
                  d="M72 71 Q89 60 86 50 Q80 51 76 59 L69 65 Z"
                  fill={pal.tail}
                  stroke="#27272A"
                  strokeWidth="2.2"
                />
              )}
              {species === 'fox' && (
                <g>
                  <path
                    d="M70 74 Q94 64 90 43 Q78 48 66 64 Z"
                    fill={pal.tail}
                    stroke="#431407"
                    strokeWidth="2.2"
                  />
                  <path d="M84 50 Q90 43 90 43 Q84 44 80 48 Z" fill="#FFF7ED" />
                </g>
              )}
              {(species === 'bunny' || species === 'bear') && (
                <circle cx="75" cy="74" r="7.5" fill={pal.tail} stroke="#5B3743" strokeWidth="2" />
              )}
              {(species === 'dragon' || species === 'celestial') && (
                <g>
                  <path
                    d="M68 74 Q91 74 91 56 Q85 59 81 66 L66 68 Z"
                    fill={pal.tail}
                    stroke="#064E3B"
                    strokeWidth="2"
                  />
                  <polygon points="89,52 96,57 88,61" fill={species === 'celestial' ? '#38BDF8' : '#FBBF24'} />
                </g>
              )}
              {species === 'dinosaur' && (
                <path d="M68 76 Q92 78 93 66 Q83 69 70 67 Z" fill={pal.tail} stroke="#14532D" strokeWidth="2.1" />
              )}
              {species === 'lion' && (
                <g>
                  <path d="M71 72 Q90 68 89 52" fill="none" stroke={pal.tail} strokeWidth="3.2" strokeLinecap="round" />
                  <circle cx="89" cy="50" r="4.5" fill="#92400E" />
                </g>
              )}
              {(species === 'unicorn' || species === 'phoenix') && (
                <path
                  d="M69 73 Q91 66 89 47 Q82 54 71 62 Z"
                  fill={species === 'unicorn' ? '#E879F9' : '#F97316'}
                  stroke="#581C87"
                  strokeWidth="1.8"
                />
              )}
              {species === 'griffin' && (
                <path d="M69 72 Q90 66 88 53 Q80 57 70 65 Z" fill={pal.tail} stroke="#334155" strokeWidth="2" />
              )}
              {species === 'panda' && <circle cx="74" cy="76" r="6.5" fill={pal.tail} />}
              {species === 'penguin' && <path d="M70 75 Q82 72 80 66 Q73 67 68 71 Z" fill={pal.tail} />}
            </g>

            {/* WINGS (species innate or equipped wing accessory) */}
            {(species === 'dragon' ||
              species === 'phoenix' ||
              species === 'griffin' ||
              species === 'celestial' ||
              wingsAcc) && (
              <g className={isCheerfulExpression || state === 'jumping' ? 'nx-pet-ear-l' : undefined}>
                <path
                  d="M27 62 Q8 46 15 36 Q24 46 31 54 Z"
                  fill={
                    wingsAcc?.id === 'wings_fairy'
                      ? '#E879F9'
                      : wingsAcc
                        ? '#F8FAFC'
                        : species === 'phoenix'
                          ? '#F97316'
                          : species === 'griffin'
                            ? '#CBD5E1'
                            : species === 'celestial'
                              ? '#6366F1'
                              : '#10B981'
                  }
                  stroke="#1E293B"
                  strokeWidth="1.8"
                />
                <path
                  d="M73 62 Q92 46 85 36 Q76 46 69 54 Z"
                  fill={
                    wingsAcc?.id === 'wings_fairy'
                      ? '#E879F9'
                      : wingsAcc
                        ? '#F8FAFC'
                        : species === 'phoenix'
                          ? '#F97316'
                          : species === 'griffin'
                            ? '#CBD5E1'
                            : species === 'celestial'
                              ? '#6366F1'
                              : '#10B981'
                  }
                  stroke="#1E293B"
                  strokeWidth="1.8"
                />
              </g>
            )}

            {/* EQUIPPED HERO CAPE / CLOTHES (behind chest if cape) */}
            {clothesAcc?.id === 'clothes_cape' && (
              <path d="M28 60 Q20 82 26 88 L74 88 Q80 82 72 60 Z" fill="#10B981" stroke="#064E3B" strokeWidth="1.8" />
            )}

            {/* BODY */}
            <ellipse
              cx="50"
              cy="70"
              rx="24"
              ry="20"
              fill={pal.body}
              stroke="#241F1C"
              strokeWidth="2.4"
            />
            <ellipse cx="50" cy="72" rx="14" ry="13" fill={pal.belly} opacity="0.92" />

            {/* Tiger body stripes */}
            {species === 'tiger' && (
              <g stroke="#292524" strokeWidth="1.8" strokeLinecap="round" opacity="0.75">
                <line x1="28" y1="68" x2="34" y2="69" />
                <line x1="29" y1="74" x2="35" y2="74" />
                <line x1="72" y1="68" x2="66" y2="69" />
                <line x1="71" y1="74" x2="65" y2="74" />
              </g>
            )}

            {/* Side flippers for penguin */}
            {species === 'penguin' && (
              <>
                <path d="M26 62 Q15 74 23 80 Q29 76 31 66 Z" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
                <path d="M74 62 Q85 74 77 80 Q71 76 69 66 Z" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
              </>
            )}

            {/* Winter scarf accessory */}
            {clothesAcc && clothesAcc.id !== 'clothes_cape' && (
              <path d="M32 58 Q50 65 68 58 L66 64 Q50 70 34 64 Z" fill="#EF4444" stroke="#7F1D1D" strokeWidth="1.4" />
            )}

            {/* PAWS / FEET (with optional shoes) */}
            <g className={state === 'walking' || state === 'running' ? 'nx-pet-paw-l-walk' : undefined}>
              <ellipse
                cx="39"
                cy="86"
                rx={species === 'penguin' ? 7 : 6.5}
                ry={species === 'penguin' ? 4.5 : 5}
                fill={shoesAcc ? '#38BDF8' : species === 'penguin' ? '#F59E0B' : species === 'panda' ? '#1E293B' : pal.bodyShade}
                stroke="#241F1C"
                strokeWidth="2.2"
              />
            </g>
            <g className={state === 'walking' || state === 'running' ? 'nx-pet-paw-r-walk' : undefined}>
              <ellipse
                cx="61"
                cy="86"
                rx={species === 'penguin' ? 7 : 6.5}
                ry={species === 'penguin' ? 4.5 : 5}
                fill={shoesAcc ? '#38BDF8' : species === 'penguin' ? '#F59E0B' : species === 'panda' ? '#1E293B' : pal.bodyShade}
                stroke="#241F1C"
                strokeWidth="2.2"
              />
            </g>

            {/* HEAD GROUP */}
            <g className={headTiltEnabled && state !== 'sleeping' && state !== 'dragging' ? 'nx-pet-head' : undefined}>
              {/* Lion fluffy mane behind head */}
              {species === 'lion' && (
                <circle
                  cx="50"
                  cy="42"
                  r="30"
                  fill="#B45309"
                  stroke="#78350F"
                  strokeWidth="2.2"
                  strokeDasharray="7 4"
                />
              )}

              {/* EARS / HORNS / CRESTS */}
              {(species === 'cat' || species === 'tiger' || species === 'starlight_kit') && (
                <>
                  <g className="nx-pet-ear-l">
                    <polygon points="27,36 23,14 42,27" fill={pal.body} stroke="#241F1C" strokeWidth="2.3" strokeLinejoin="round" />
                    <polygon points="29,33 27,20 38,28" fill={pal.earInner} />
                  </g>
                  <g className="nx-pet-ear-r">
                    <polygon points="73,36 77,14 58,27" fill={pal.body} stroke="#241F1C" strokeWidth="2.3" strokeLinejoin="round" />
                    <polygon points="71,33 73,20 62,28" fill={pal.earInner} />
                  </g>
                </>
              )}
              {(species === 'fox' || species === 'wolf' || species === 'griffin') && (
                <>
                  <g className="nx-pet-ear-l">
                    <polygon points="26,38 20,11 43,26" fill={pal.body} stroke="#27272A" strokeWidth="2.3" strokeLinejoin="round" />
                    <polygon points="29,34 25,18 38,28" fill={pal.earInner} />
                  </g>
                  <g className="nx-pet-ear-r">
                    <polygon points="74,38 80,11 57,26" fill={pal.body} stroke="#27272A" strokeWidth="2.3" strokeLinejoin="round" />
                    <polygon points="71,34 75,18 62,28" fill={pal.earInner} />
                  </g>
                </>
              )}
              {species === 'puppy' && (
                <>
                  <g className="nx-pet-ear-l">
                    <ellipse cx="23" cy="44" rx="8.5" ry="15" transform="rotate(14 23 44)" fill={pal.earInner} stroke="#3F2A1D" strokeWidth="2.2" />
                  </g>
                  <g className="nx-pet-ear-r">
                    <ellipse cx="77" cy="44" rx="8.5" ry="15" transform="rotate(-14 77 44)" fill={pal.earInner} stroke="#3F2A1D" strokeWidth="2.2" />
                  </g>
                </>
              )}
              {species === 'bunny' && (
                <>
                  <g className="nx-pet-ear-l">
                    <ellipse cx="35" cy="18" rx="8" ry="17" transform="rotate(-8 35 18)" fill={pal.body} stroke="#5B3743" strokeWidth="2.2" />
                    <ellipse cx="35" cy="19" rx="4.2" ry="11" transform="rotate(-8 35 19)" fill={pal.earInner} />
                  </g>
                  <g className="nx-pet-ear-r">
                    <ellipse cx="65" cy="18" rx="8" ry="17" transform="rotate(8 65 18)" fill={pal.body} stroke="#5B3743" strokeWidth="2.2" />
                    <ellipse cx="65" cy="19" rx="4.2" ry="11" transform="rotate(8 65 19)" fill={pal.earInner} />
                  </g>
                </>
              )}
              {(species === 'panda' || species === 'bear' || species === 'lion') && (
                <>
                  <circle cx="29" cy="24" r="8.5" fill={species === 'panda' ? '#1E293B' : pal.bodyShade} stroke="#241F1C" strokeWidth="2" />
                  <circle cx="71" cy="24" r="8.5" fill={species === 'panda' ? '#1E293B' : pal.bodyShade} stroke="#241F1C" strokeWidth="2" />
                </>
              )}
              {(species === 'dragon' || species === 'celestial') && (
                <>
                  <polygon points="34,27 29,11 43,23" fill={species === 'celestial' ? '#38BDF8' : '#FBBF24'} stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
                  <polygon points="66,27 71,11 57,23" fill={species === 'celestial' ? '#38BDF8' : '#FBBF24'} stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
                </>
              )}
              {species === 'unicorn' && (
                <>
                  <polygon points="31,31 27,17 40,26" fill={pal.bodyShade} stroke="#701A75" strokeWidth="1.8" />
                  <polygon points="69,31 73,17 60,26" fill={pal.bodyShade} stroke="#701A75" strokeWidth="1.8" />
                  <polygon points="45,23 50,4 55,23" fill="#FDE047" stroke="#A16207" strokeWidth="1.8" strokeLinejoin="round" />
                </>
              )}
              {species === 'phoenix' && (
                <path d="M42 23 Q47 7 51 18 Q56 6 60 23 Z" fill="#FBBF24" stroke="#B91C1C" strokeWidth="1.6" />
              )}
              {species === 'dinosaur' && (
                <>
                  <circle cx="42" cy="20" r="4" fill="#16A34A" stroke="#14532D" strokeWidth="1.5" />
                  <circle cx="50" cy="18" r="4.5" fill="#16A34A" stroke="#14532D" strokeWidth="1.5" />
                  <circle cx="58" cy="20" r="4" fill="#16A34A" stroke="#14532D" strokeWidth="1.5" />
                </>
              )}

              {/* HEAD SHAPE */}
              <ellipse
                cx="50"
                cy="42"
                rx="26"
                ry="22"
                fill={pal.body}
                stroke="#241F1C"
                strokeWidth="2.4"
              />

              {/* Penguin White Face Mask */}
              {species === 'penguin' && (
                <path
                  d="M31 44 C31 32 45 31 50 38 C55 31 69 32 69 44 C69 57 59 61 50 61 C41 61 31 57 31 44 Z"
                  fill="#F8FAFC"
                />
              )}

              {/* Celestial forehead star */}
              {species === 'celestial' && (
                <text x="50" y="29" fontSize="9" textAnchor="middle" fill="#6EE7B7">✦</text>
              )}

              {/* Fox/Wolf white cheeks */}
              {(species === 'fox' || species === 'wolf') && (
                <>
                  <path d="M25 46 Q35 61 50 62 Q43 52 29 44 Z" fill="#FFF7ED" />
                  <path d="M75 46 Q65 61 50 62 Q57 52 71 44 Z" fill="#FFF7ED" />
                </>
              )}

              {/* Tiger forehead stripes */}
              {species === 'tiger' && (
                <g stroke="#292524" strokeWidth="1.7" strokeLinecap="round">
                  <line x1="45" y1="24" x2="46" y2="29" />
                  <line x1="50" y1="22" x2="50" y2="30" />
                  <line x1="55" y1="24" x2="54" y2="29" />
                </g>
              )}

              {/* Panda eye patches */}
              {species === 'panda' && (
                <>
                  <ellipse cx="38" cy="41" rx="7.2" ry="6" transform="rotate(-14 38 41)" fill="#1E293B" />
                  <ellipse cx="62" cy="41" rx="7.2" ry="6" transform="rotate(14 62 41)" fill="#1E293B" />
                </>
              )}

              {/* BLUSH CHEEKS */}
              <ellipse cx="31" cy="48" rx="4.5" ry="2.6" fill={pal.cheek} opacity={isCheerfulExpression ? 0.8 : 0.42} />
              <ellipse cx="69" cy="48" rx="4.5" ry="2.6" fill={pal.cheek} opacity={isCheerfulExpression ? 0.8 : 0.42} />

              {/* EYES */}
              {state === 'sleeping' ? (
                <>
                  <path d="M33 42 Q38 46 43 42" fill="none" stroke={eyeColor} strokeWidth="2.4" strokeLinecap="round" />
                  <path d="M57 42 Q62 46 67 42" fill="none" stroke={eyeColor} strokeWidth="2.4" strokeLinecap="round" />
                </>
              ) : state === 'sad' ? (
                <>
                  <path d="M33 44 Q38 40 43 44" fill="none" stroke={eyeColor} strokeWidth="2.3" strokeLinecap="round" />
                  <path d="M57 44 Q62 40 67 44" fill="none" stroke={eyeColor} strokeWidth="2.3" strokeLinecap="round" />
                </>
              ) : isCheerfulExpression ? (
                <>
                  <path d="M33 43 Q38 37 43 43" fill="none" stroke={eyeColor} strokeWidth="2.7" strokeLinecap="round" />
                  <path d="M57 43 Q62 37 67 43" fill="none" stroke={eyeColor} strokeWidth="2.7" strokeLinecap="round" />
                </>
              ) : isBlinking ? (
                <>
                  <line x1="33" y1="42" x2="43" y2="42" stroke={eyeColor} strokeWidth="2.5" strokeLinecap="round" />
                  <line x1="57" y1="42" x2="67" y2="42" stroke={eyeColor} strokeWidth="2.5" strokeLinecap="round" />
                </>
              ) : (
                <>
                  <ellipse cx="38.5" cy="41.5" rx={state === 'dragging' ? 5.6 : 5} ry={state === 'dragging' ? 6.2 : 5.4} fill={eyeColor} />
                  <g style={{ transform: `translate(${pupilDx}px, ${pupilDy}px)`, transition: 'transform 120ms ease-out' }}>
                    {(species === 'panda' || isDarkFaceMask) && <circle cx="38.5" cy="41.5" r="2.8" fill="#0F172A" />}
                    <circle cx="37" cy="39.5" r="1.9" fill="#FFFFFF" />
                    <circle cx="40.2" cy="43.1" r="0.95" fill="#FFFFFF" opacity="0.85" />
                  </g>
                  <ellipse cx="61.5" cy="41.5" rx={state === 'dragging' ? 5.6 : 5} ry={state === 'dragging' ? 6.2 : 5.4} fill={eyeColor} />
                  <g style={{ transform: `translate(${pupilDx}px, ${pupilDy}px)`, transition: 'transform 120ms ease-out' }}>
                    {(species === 'panda' || isDarkFaceMask) && <circle cx="61.5" cy="41.5" r="2.8" fill="#0F172A" />}
                    <circle cx="60" cy="39.5" r="1.9" fill="#FFFFFF" />
                    <circle cx="63.2" cy="43.1" r="0.95" fill="#FFFFFF" opacity="0.85" />
                  </g>
                </>
              )}

              {/* EQUIPPED GLASSES OVER EYES */}
              {glassesAcc && (
                <g stroke="#0F172A" strokeWidth="1.8" fill={glassesAcc.id === 'glasses_cool' ? 'rgba(15,23,42,0.85)' : 'rgba(255,255,255,0.2)'}>
                  <rect x="30" y="36" width="16" height="10" rx="3" />
                  <rect x="54" y="36" width="16" height="10" rx="3" />
                  <line x1="46" y1="40" x2="54" y2="40" />
                </g>
              )}

              {/* NOSE / BEAK & MOUTH */}
              {isBeakSpecies ? (
                <polygon points="45,45 55,45 50,51.5" fill="#F59E0B" stroke="#78350F" strokeWidth="1.6" strokeLinejoin="round" />
              ) : (
                <>
                  <ellipse cx="50" cy="47" rx="3.1" ry="2.2" fill={pal.nose} />
                  {state === 'eating' ? (
                    <ellipse cx="50" cy="52" rx="3.2" ry="2.8" fill="#FB7185" stroke="#241F1C" strokeWidth="1.6" />
                  ) : state === 'sad' ? (
                    <path d="M45 53 Q50 49 55 53" fill="none" stroke={isDarkFaceMask ? '#E2E8F0' : '#241F1C'} strokeWidth="1.8" strokeLinecap="round" />
                  ) : isCheerfulExpression ? (
                    <path d="M44 50.5 Q50 57 56 50.5" fill="#FB7185" stroke="#241F1C" strokeWidth="1.8" strokeLinecap="round" />
                  ) : state === 'dragging' ? (
                    <circle cx="50" cy="52" r="2.3" fill="#FB7185" stroke="#241F1C" strokeWidth="1.6" />
                  ) : (
                    <path
                      d="M45 50.2 Q47.5 53 50 50.2 Q52.5 53 55 50.2"
                      fill="none"
                      stroke={isDarkFaceMask ? '#E2E8F0' : '#241F1C'}
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  )}
                </>
              )}

              {/* Whiskers for feline/bunny */}
              {(species === 'cat' || species === 'bunny' || species === 'tiger' || species === 'starlight_kit') && (
                <g stroke="#5C4438" strokeWidth="1.1" strokeLinecap="round" opacity="0.55">
                  <line x1="21" y1="45" x2="28" y2="46.5" />
                  <line x1="20" y1="49.5" x2="28" y2="49.5" />
                  <line x1="79" y1="45" x2="72" y2="46.5" />
                  <line x1="80" y1="49.5" x2="72" y2="49.5" />
                </g>
              )}

              {/* EQUIPPED HAT / CROWN / LEGACY ACCESSORY */}
              {crownAcc && (
                <text x="50" y="16" fontSize="18" textAnchor="middle" style={{ filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.35))' }}>
                  {crownAcc.emoji}
                </text>
              )}
              {hatAcc && (
                <text x="50" y="17" fontSize="19" textAnchor="middle" style={{ filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.35))' }}>
                  {hatAcc.emoji}
                </text>
              )}
              {!hatAcc && !crownAcc && legacyAccEmoji && (
                <text x="67" y="24" fontSize="19" textAnchor="middle" style={{ filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.35))' }}>
                  {legacyAccEmoji}
                </text>
              )}
            </g>
          </svg>
        )}
      </div>

      {/* Sleeping Floating Zzz */}
      {state === 'sleeping' && !paused && (
        <div className="pointer-events-none absolute -top-2 right-0 flex flex-col items-end font-bold text-sky-300 drop-shadow">
          <span className="nx-pet-zzz text-[11px] leading-none" style={{ animationDelay: '0s' }}>Z</span>
          <span className="nx-pet-zzz text-[9px] leading-none" style={{ animationDelay: '0.8s' }}>z</span>
          <span className="nx-pet-zzz text-[8px] leading-none" style={{ animationDelay: '1.6s' }}>z</span>
        </div>
      )}

      {/* Equipped Floating Effect Particle */}
      {fxAcc && !paused && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 -left-1 text-xs animate-bounce"
        >
          {fxAcc.emoji}
        </span>
      )}

      {/* Touch Reaction Heart / Sparkle Burst */}
      {burstActive && particleBurstEnabled && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="nx-pet-particle absolute text-sm" style={{ '--px': '-20px', '--py': '-32px' } as React.CSSProperties}>
            💖
          </span>
          <span className="nx-pet-particle absolute text-xs" style={{ '--px': '22px', '--py': '-28px', animationDelay: '80ms' } as React.CSSProperties}>
            ✨
          </span>
          <span className="nx-pet-particle absolute text-xs" style={{ '--px': '4px', '--py': '-40px', animationDelay: '140ms' } as React.CSSProperties}>
            💚
          </span>
        </div>
      )}

      {/* Level-Up / Evolution Celebration Burst */}
      {celebrating && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="nx-pet-particle absolute text-base" style={{ '--px': '-26px', '--py': '-42px' } as React.CSSProperties}>
            👑
          </span>
          <span className="nx-pet-particle absolute text-sm" style={{ '--px': '28px', '--py': '-38px', animationDelay: '90ms' } as React.CSSProperties}>
            🎉
          </span>
          <span className="nx-pet-particle absolute text-sm" style={{ '--px': '0px', '--py': '-48px', animationDelay: '160ms' } as React.CSSProperties}>
            ⭐
          </span>
        </div>
      )}
    </div>
  );
};
