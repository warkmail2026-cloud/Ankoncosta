import React, { useEffect, useState } from 'react';
import { ChatEffectType } from '../types';

interface ChatEffectsOverlayProps {
  effect: ChatEffectType | null;
  triggerKey: number;
  disabled?: boolean;
}

const SYMBOLS: Record<Exclude<ChatEffectType, 'none'>, string[]> = {
  confetti: ['🎉', '✨', '🎊', '⭐', '🌟'],
  hearts: ['❤️', '💖', '💕', '💗', '💓'],
  fireworks: ['🎆', '🎇', '✨', '💥', '🌟'],
  sparkles: ['✨', '💫', '⭐', '🪄', '🌟'],
  petals: ['🌸', '🌺', '🌷', '💮', '🍃'],
  snow: ['❄️', '🌨️', '⛄', '❅', '✨'],
};

interface Particle {
  id: number;
  char: string;
  leftPct: number;
  delayMs: number;
  durationMs: number;
  sizePx: number;
}

export const ChatEffectsOverlay: React.FC<ChatEffectsOverlayProps> = ({
  effect,
  triggerKey,
  disabled = false,
}) => {
  const [particles, setParticles] = useState<Particle[]>([]);

  useEffect(() => {
    if (disabled || !effect || effect === 'none' || triggerKey <= 0) {
      return;
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const palette = SYMBOLS[effect] || SYMBOLS.sparkles;
    const next: Particle[] = Array.from({ length: 18 }, (_, i) => ({
      id: triggerKey * 100 + i,
      char: palette[i % palette.length],
      leftPct: 6 + ((i * 19) % 88),
      delayMs: (i % 6) * 90,
      durationMs: 1400 + (i % 5) * 260,
      sizePx: 18 + (i % 4) * 5,
    }));
    setParticles(next);

    const timer = window.setTimeout(() => {
      setParticles([]);
    }, 2700);
    return () => window.clearTimeout(timer);
  }, [effect, triggerKey, disabled]);

  if (particles.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden select-none"
    >
      {particles.map((p) => (
        <span
          key={p.id}
          style={{
            left: `${p.leftPct}%`,
            fontSize: `${p.sizePx}px`,
            animation: `cwfEffectDrop ${p.durationMs}ms ease-out ${p.delayMs}ms forwards`,
          }}
          className="absolute -top-6 opacity-0"
        >
          {p.char}
        </span>
      ))}
      <style>{`
        @keyframes cwfEffectDrop {
          0% { transform: translateY(0) scale(0.7) rotate(0deg); opacity: 0; }
          15% { opacity: 1; }
          85% { opacity: 0.95; }
          100% { transform: translateY(420px) scale(1.15) rotate(28deg); opacity: 0; }
        }
      `}</style>
    </div>
  );
};
