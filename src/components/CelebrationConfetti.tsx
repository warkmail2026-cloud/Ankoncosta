import React, { useEffect, useState } from 'react';

interface CelebrationConfettiProps {
  active: boolean;
  durationMs?: number;
}

const CONFETTI_PIECES = [
  { left: '8%', color: '#25D366', delay: '0ms', dx: '-18px', rot: '220deg', size: 7 },
  { left: '16%', color: '#53BDEB', delay: '60ms', dx: '14px', rot: '-180deg', size: 6 },
  { left: '24%', color: '#FBBF24', delay: '30ms', dx: '-12px', rot: '260deg', size: 8 },
  { left: '32%', color: '#EC4899', delay: '90ms', dx: '20px', rot: '-240deg', size: 6 },
  { left: '40%', color: '#25D366', delay: '20ms', dx: '-16px', rot: '190deg', size: 7 },
  { left: '48%', color: '#34D399', delay: '70ms', dx: '12px', rot: '300deg', size: 8 },
  { left: '54%', color: '#F59E0B', delay: '10ms', dx: '-22px', rot: '-210deg', size: 6 },
  { left: '62%', color: '#53BDEB', delay: '80ms', dx: '18px', rot: '240deg', size: 7 },
  { left: '70%', color: '#A78BFA', delay: '40ms', dx: '-10px', rot: '-280deg', size: 8 },
  { left: '78%', color: '#25D366', delay: '100ms', dx: '15px', rot: '210deg', size: 6 },
  { left: '86%', color: '#F472B6', delay: '50ms', dx: '-14px', rot: '-190deg', size: 7 },
  { left: '92%', color: '#FBBF24', delay: '110ms', dx: '10px', rot: '250deg', size: 6 },
];

export const CelebrationConfetti: React.FC<CelebrationConfettiProps> = ({
  active,
  durationMs = 2400,
}) => {
  const [visible, setVisible] = useState(active);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [active, durationMs]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[120] overflow-hidden select-none"
    >
      {CONFETTI_PIECES.map((piece, idx) => (
        <span
          key={idx}
          className="confetti-piece absolute -top-4 rounded-xs"
          style={
            {
              left: piece.left,
              width: `${piece.size}px`,
              height: `${Math.round(piece.size * 1.4)}px`,
              backgroundColor: piece.color,
              animationDelay: piece.delay,
              '--cf-dx': piece.dx,
              '--cf-rot': piece.rot,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};
