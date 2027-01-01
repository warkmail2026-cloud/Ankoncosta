import React, { useMemo } from 'react';
import type { NexusThemeAnimationId } from '../../services/chatThemesService';

interface ChatThemeEffectsLayerProps {
  effect: NexusThemeAnimationId;
  accentColor?: string;
  maxParticles?: number;
  className?: string;
}

interface ParticleSpec {
  id: number;
  leftPct: number;
  topPct: number;
  sizePx: number;
  delaySec: number;
  durationSec: number;
  opacity: number;
}

function makeParticles(count: number, seed: number): ParticleSpec[] {
  const safeCount = Math.max(4, Math.min(24, count));
  const out: ParticleSpec[] = [];
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  for (let i = 0; i < safeCount; i += 1) {
    out.push({
      id: i,
      leftPct: Math.round(rand() * 94) + 3,
      topPct: Math.round(rand() * 90) + 4,
      sizePx: Math.round(rand() * 14) + 6,
      delaySec: Number((rand() * 6).toFixed(2)),
      durationSec: Number((rand() * 7 + 8).toFixed(2)),
      opacity: Number((rand() * 0.4 + 0.18).toFixed(2)),
    });
  }
  return out;
}

/**
 * Lightweight GPU-composited background animation layer for chat threads.
 * Strictly pointer-events-none, low DOM count, pure transform/opacity CSS keyframes.
 */
export const ChatThemeEffectsLayer: React.FC<ChatThemeEffectsLayerProps> = React.memo(
  ({ effect, accentColor = '#25D366', maxParticles = 14, className = '' }) => {
    const particles = useMemo(() => {
      if (effect === 'none' || effect === 'aurora' || effect === 'gradient_drift' || effect === 'neon_pulse') {
        return [];
      }
      const cap = Math.min(maxParticles, effect === 'starfield' ? 20 : 12);
      const seed =
        effect === 'bubbles' ? 101 : effect === 'snow' ? 202 : effect === 'fireflies' ? 303 : 404;
      return makeParticles(cap, seed);
    }, [effect, maxParticles]);

    if (effect === 'none') return null;

    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none select-none absolute inset-0 overflow-hidden z-0 ${className}`}
      >
        {effect === 'gradient_drift' && (
          <div
            className="absolute -inset-[25%] nx-theme-fx-drift"
            style={{
              background: `radial-gradient(circle at 25% 30%, ${accentColor}33 0%, transparent 45%), radial-gradient(circle at 75% 70%, #818cf82b 0%, transparent 48%)`,
            }}
          />
        )}

        {effect === 'aurora' && (
          <>
            <div
              className="absolute -top-24 -left-24 w-[85%] h-[55%] rounded-full blur-3xl nx-theme-fx-aurora-a"
              style={{ background: `linear-gradient(120deg, ${accentColor}38, rgba(56,189,248,0.22), transparent)` }}
            />
            <div
              className="absolute -bottom-24 -right-24 w-[80%] h-[55%] rounded-full blur-3xl nx-theme-fx-aurora-b"
              style={{ background: 'linear-gradient(120deg, rgba(168,85,247,0.22), rgba(45,212,191,0.2), transparent)' }}
            />
          </>
        )}

        {effect === 'neon_pulse' && (
          <>
            <div
              className="absolute inset-x-0 top-0 h-44 nx-theme-fx-pulse"
              style={{
                background: `radial-gradient(ellipse at 50% -15%, ${accentColor}38 0%, transparent 72%)`,
              }}
            />
            <div
              className="absolute inset-x-0 bottom-0 h-40 nx-theme-fx-pulse-slow"
              style={{
                background: 'radial-gradient(ellipse at 50% 115%, rgba(236,72,153,0.26) 0%, transparent 72%)',
              }}
            />
          </>
        )}

        {effect === 'bubbles' &&
          particles.map((p) => (
            <span
              key={p.id}
              className="absolute rounded-full border nx-theme-fx-bubble"
              style={{
                left: `${p.leftPct}%`,
                bottom: '-24px',
                width: `${p.sizePx + 10}px`,
                height: `${p.sizePx + 10}px`,
                borderColor: `${accentColor}55`,
                backgroundColor: `${accentColor}14`,
                opacity: p.opacity,
                animationDuration: `${p.durationSec}s`,
                animationDelay: `${p.delaySec}s`,
              }}
            />
          ))}

        {effect === 'snow' &&
          particles.map((p) => (
            <span
              key={p.id}
              className="absolute rounded-full bg-white nx-theme-fx-snow"
              style={{
                left: `${p.leftPct}%`,
                top: '-12px',
                width: `${Math.max(3, Math.round(p.sizePx / 3))}px`,
                height: `${Math.max(3, Math.round(p.sizePx / 3))}px`,
                opacity: Math.min(0.75, p.opacity + 0.15),
                animationDuration: `${p.durationSec + 2}s`,
                animationDelay: `${p.delaySec}s`,
              }}
            />
          ))}

        {effect === 'fireflies' &&
          particles.map((p) => (
            <span
              key={p.id}
              className="absolute rounded-full nx-theme-fx-firefly"
              style={{
                left: `${p.leftPct}%`,
                top: `${p.topPct}%`,
                width: `${Math.max(4, Math.round(p.sizePx / 2.2))}px`,
                height: `${Math.max(4, Math.round(p.sizePx / 2.2))}px`,
                backgroundColor: '#d9f99d',
                boxShadow: '0 0 10px 2px rgba(163,230,53,0.65)',
                opacity: p.opacity,
                animationDuration: `${p.durationSec}s`,
                animationDelay: `${p.delaySec}s`,
              }}
            />
          ))}

        {effect === 'starfield' &&
          particles.map((p) => (
            <span
              key={p.id}
              className="absolute rounded-full bg-white nx-theme-fx-twinkle"
              style={{
                left: `${p.leftPct}%`,
                top: `${p.topPct}%`,
                width: `${Math.max(2, Math.round(p.sizePx / 5))}px`,
                height: `${Math.max(2, Math.round(p.sizePx / 5))}px`,
                opacity: p.opacity,
                animationDuration: `${Math.max(3, p.durationSec / 2)}s`,
                animationDelay: `${p.delaySec}s`,
              }}
            />
          ))}
      </div>
    );
  }
);

ChatThemeEffectsLayer.displayName = 'ChatThemeEffectsLayer';
