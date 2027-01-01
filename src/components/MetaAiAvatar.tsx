import React, { useId, useState } from 'react';

interface MetaAiAvatarProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  animate?: boolean;
  avatarUrl?: string;
  showOnlineDot?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<MetaAiAvatarProps['size']>, { box: string; ringWidth: number; dot: string }> = {
  xs: { box: 'w-7 h-7', ringWidth: 3, dot: 'w-2 h-2 border' },
  sm: { box: 'w-10 h-10', ringWidth: 4, dot: 'w-2.5 h-2.5 border-2' },
  md: { box: 'w-12 h-12', ringWidth: 4.5, dot: 'w-3 h-3 border-2' },
  lg: { box: 'w-16 h-16', ringWidth: 5, dot: 'w-3.5 h-3.5 border-2' },
};

export const MetaAiAvatar: React.FC<MetaAiAvatarProps> = ({
  size = 'md',
  animate = true,
  avatarUrl,
  showOnlineDot = false,
  className = '',
}) => {
  const gradId = useId();
  const glowId = useId();
  const cfg = SIZE_MAP[size];
  const [imgFailed, setImgFailed] = useState(false);

  const hasCustomImage = Boolean(avatarUrl && avatarUrl.trim().length > 0 && !imgFailed);

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 select-none ${cfg.box} ${className}`}
      aria-hidden="true"
    >
      <div
        className={`absolute inset-0 rounded-full bg-gradient-to-tr from-[#0082FB]/25 via-[#00C4FF]/20 to-[#8B5CF6]/25 dark:from-[#0082FB]/30 dark:via-[#25D366]/20 dark:to-[#A855F7]/30 ${
          animate ? 'animate-pulse' : ''
        }`}
      />
      {hasCustomImage ? (
        <div className="relative w-full h-full rounded-full p-[2px] bg-gradient-to-tr from-[#0082FB] via-[#00C4FF] to-[#8B5CF6]">
          <img
            src={avatarUrl}
            alt="AI Friend"
            onError={() => setImgFailed(true)}
            className="w-full h-full rounded-full object-cover bg-slate-900"
          />
        </div>
      ) : (
        <svg viewBox="0 0 48 48" className="relative w-full h-full">
          <defs>
            <linearGradient id={gradId} x1="6%" y1="92%" x2="94%" y2="8%">
              <stop offset="0%" stopColor="#0082FB" />
              <stop offset="32%" stopColor="#00C4FF" />
              <stop offset="62%" stopColor="#25D366" />
              <stop offset="86%" stopColor="#8B5CF6" />
              <stop offset="100%" stopColor="#EC4899" />
            </linearGradient>
            <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#0082FB" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="24" cy="24" r="20" fill={`url(#${glowId})`} />
          <circle
            cx="24"
            cy="24"
            r="15.5"
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={cfg.ringWidth}
            strokeLinecap="round"
          />
          <circle
            cx="24"
            cy="24"
            r="15.5"
            fill="none"
            stroke="rgba(255,255,255,0.32)"
            strokeWidth={1.1}
            strokeDasharray="16 82"
            strokeLinecap="round"
          />
        </svg>
      )}
      {showOnlineDot && (
        <span
          className={`absolute bottom-0 right-0 rounded-full bg-[#25D366] border-white dark:border-[#111B21] ${cfg.dot}`}
        />
      )}
    </div>
  );
};

interface AiFriendBadgeProps {
  label?: string;
  size?: 'xs' | 'sm';
  className?: string;
}

export const AiFriendBadge: React.FC<AiFriendBadgeProps> = ({
  label = 'AI',
  size = 'xs',
  className = '',
}) => {
  const cleanLabel = (label || 'AI').trim().slice(0, 8) || 'AI';
  return (
    <span
      title="Artificial Intelligence Assistant"
      aria-label={`${cleanLabel} verified AI badge`}
      className={`inline-flex items-center justify-center rounded-full bg-gradient-to-r from-[#0082FB] via-[#00A3FF] to-[#8B5CF6] text-white font-bold uppercase tracking-wider shrink-0 select-none shadow-xs ${
        size === 'sm' ? 'px-2 py-0.5 text-[10px] leading-none' : 'px-1.5 py-[2px] text-[9px] leading-none'
      } ${className}`}
    >
      {cleanLabel}
    </span>
  );
};
