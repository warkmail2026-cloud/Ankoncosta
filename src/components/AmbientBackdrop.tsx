import React from 'react';
import { useEffectiveMotionSystem } from '../motion/MotionContext';

interface AmbientBackdropProps {
  variant?: 'auth' | 'profile' | 'subtle';
  className?: string;
}

const STAR_POINTS = [
  { top: '10%', left: '14%', delay: '0s', duration: '4.2s', size: 3 },
  { top: '18%', left: '78%', delay: '0.9s', duration: '5.1s', size: 2.5 },
  { top: '28%', left: '44%', delay: '1.6s', duration: '4.7s', size: 2 },
  { top: '42%', left: '86%', delay: '0.4s', duration: '5.6s', size: 3 },
  { top: '58%', left: '18%', delay: '2.1s', duration: '4.4s', size: 2.5 },
  { top: '71%', left: '66%', delay: '1.1s', duration: '5.2s', size: 2 },
  { top: '82%', left: '30%', delay: '0.6s', duration: '4.9s', size: 3 },
  { top: '88%', left: '82%', delay: '1.8s', duration: '4.5s', size: 2 },
];

export const AmbientBackdrop: React.FC<AmbientBackdropProps> = ({
  variant = 'subtle',
  className = '',
}) => {
  const { enabled } = useEffectiveMotionSystem();
  const orbOpacity = variant === 'auth' ? 'opacity-35' : variant === 'profile' ? 'opacity-28' : 'opacity-18';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 overflow-hidden select-none z-0 ${className}`}
    >
      {/* Moving Gradient Mesh / Soft Blur Lights (GPU-composited) */}
      <div
        className={`${enabled ? 'ambient-orb-primary' : ''} absolute -top-24 -left-24 w-80 h-80 rounded-full bg-[#25D366]/20 blur-[90px] ${orbOpacity}`}
      />
      <div
        className={`${enabled ? 'ambient-orb-secondary' : ''} absolute top-1/3 -right-24 w-72 h-72 rounded-full bg-[#00A884]/20 blur-[90px] ${orbOpacity}`}
      />
      <div
        className={`${enabled ? 'ambient-orb-tertiary' : ''} absolute -bottom-24 left-1/4 w-72 h-72 rounded-full bg-[#53BDEB]/15 blur-[95px] ${orbOpacity}`}
      />

      {/* Lightweight Floating Twinkle Stars */}
      {enabled &&
        STAR_POINTS.map((star, idx) => (
          <span
            key={idx}
            className="ambient-star absolute rounded-full bg-emerald-300/75"
            style={{
              top: star.top,
              left: star.left,
              width: `${star.size}px`,
              height: `${star.size}px`,
              animationDelay: star.delay,
              animationDuration: star.duration,
            }}
          />
        ))}
    </div>
  );
};
