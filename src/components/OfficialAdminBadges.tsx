import React from 'react';

type BadgeSize = 'xs' | 'sm' | 'md' | 'lg';

interface OfficialCrownBadgeProps {
  size?: BadgeSize;
  className?: string;
}

const CROWN_DIM: Record<BadgeSize, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-4.5 h-4.5',
  lg: 'w-5 h-5',
};

const SHIELD_DIM: Record<BadgeSize, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-4.5 h-4.5',
  lg: 'w-5 h-5',
};

export const OfficialCrownBadge: React.FC<OfficialCrownBadgeProps> = ({
  size = 'sm',
  className = '',
}) => (
  <span
    className={`official-admin-crown-shine inline-flex items-center justify-center shrink-0 align-middle drop-shadow-[0_0_8px_rgba(251,191,36,0.65)] ${className}`}
    title="Super Admin Golden Crown"
    aria-label="Golden Crown"
  >
    <svg viewBox="0 0 24 24" className={CROWN_DIM[size]} aria-hidden="true">
      <defs>
        <linearGradient id="nexusAdminCrownGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FEF3C7" />
          <stop offset="48%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>
      <path
        d="M3.2 18.2L2.1 7.6c-.1-.8.8-1.3 1.4-.8l4.2 3.5L11.1 4.5c.4-.7 1.4-.7 1.8 0l3.4 5.8 4.2-3.5c.6-.5 1.5 0 1.4.8l-1.1 10.6c-.1.7-.7 1.3-1.4 1.3H4.6c-.7 0-1.3-.6-1.4-1.3z"
        fill="url(#nexusAdminCrownGrad)"
        stroke="#FEF3C7"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <rect x="4.5" y="19.6" width="15" height="2" rx="1" fill="#F59E0B" />
      <circle cx="12" cy="3.8" r="1.2" fill="#FEF08A" />
      <circle cx="2.7" cy="6.6" r="1" fill="#FDE68A" />
      <circle cx="21.3" cy="6.6" r="1" fill="#FDE68A" />
    </svg>
  </span>
);

export const OfficialGreenShieldBadge: React.FC<OfficialCrownBadgeProps> = ({
  size = 'sm',
  className = '',
}) => (
  <span
    className={`official-admin-shield-pulse inline-flex items-center justify-center shrink-0 align-middle drop-shadow-[0_0_8px_rgba(37,211,102,0.65)] ${className}`}
    title="Verified Official NEXUS Admin"
    aria-label="Verified Green Shield"
  >
    <svg viewBox="0 0 24 24" className={SHIELD_DIM[size]} aria-hidden="true">
      <defs>
        <linearGradient id="nexusAdminShieldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#6EE7B7" />
          <stop offset="55%" stopColor="#25D366" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.2l7.8 3.2v5.8c0 5.1-3.3 9.7-7.8 11.1-4.5-1.4-7.8-6-7.8-11.1V5.4L12 2.2z"
        fill="url(#nexusAdminShieldGrad)"
        stroke="#A7F3D0"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <path
        d="M8.7 12.2l2.3 2.3 4.6-4.8"
        fill="none"
        stroke="#042F1E"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </span>
);

export const OfficialAdminOnlineDot: React.FC<{
  online?: boolean;
  label?: string;
  className?: string;
}> = ({ online = true, label, className = '' }) => {
  if (!online) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <span className="relative inline-flex items-center justify-center w-2.5 h-2.5">
        <span
          className="official-admin-online-breathe absolute inset-0 rounded-full bg-[#25D366]/55"
          aria-hidden="true"
        />
        <span className="relative w-2 h-2 rounded-full bg-[#34D399] shadow-[0_0_8px_#25D366]" />
      </span>
      {label && (
        <span className="text-[11px] font-semibold text-[#4ADE80]">{label}</span>
      )}
    </span>
  );
};

export const OfficialPillBadge: React.FC<{
  label?: string;
  size?: BadgeSize;
  className?: string;
}> = ({ label = 'OFFICIAL', size = 'xs', className = '' }) => {
  const sizeClass =
    size === 'lg' || size === 'md'
      ? 'px-2.5 py-1 text-[10px] tracking-wider'
      : 'px-1.5 py-[2px] text-[9px] tracking-wider';
  return (
    <span
      className={`official-admin-badge-glow inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#06281E] via-[#0B3B2B] to-[#0E2B20] border border-[#25D366]/70 text-[#6EE7B7] font-extrabold uppercase leading-none shrink-0 shadow-[0_0_12px_-3px_rgba(37,211,102,0.65)] ${sizeClass} ${className}`}
    >
      <span className="official-admin-online-breathe w-1.5 h-1.5 rounded-full bg-[#34D399]" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

interface OfficialAdminBadgesProps {
  size?: BadgeSize;
  showPill?: boolean;
  pillText?: string;
  className?: string;
}

export const OfficialAdminBadges: React.FC<OfficialAdminBadgesProps> = ({
  size = 'xs',
  showPill = true,
  pillText = 'OFFICIAL',
  className = '',
}) => (
  <span className={`inline-flex items-center gap-1 shrink-0 align-middle ${className}`}>
    <OfficialCrownBadge size={size} />
    <OfficialGreenShieldBadge size={size} />
    {showPill && <OfficialPillBadge size={size} label={pillText} />}
  </span>
);

export const OfficialAdminSubtitle: React.FC<{
  title?: string;
  compact?: boolean;
  className?: string;
}> = ({ title = 'OFFICIAL NEXUS ADMIN', compact = false, className = '' }) => (
  <span
    className={`inline-flex items-center gap-1 font-extrabold uppercase tracking-[0.09em] bg-gradient-to-r from-[#6EE7B7] via-[#25D366] to-[#FDE68A] bg-clip-text text-transparent ${
      compact ? 'text-[9.5px]' : 'text-[10.5px]'
    } ${className}`}
  >
    <span>{title}</span>
  </span>
);

export const OfficialAdminAvatarRing: React.FC<{
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}> = ({ children, size = 'md', className = '' }) => {
  const padClass =
    size === 'xl'
      ? 'p-[3.5px]'
      : size === 'lg'
        ? 'p-[3px]'
        : 'p-[2.5px]';
  const showSparks = size === 'lg' || size === 'xl';
  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 ${className}`}
    >
      {/* Circular emerald + gold outer aura */}
      <span
        aria-hidden="true"
        className="official-admin-ring-halo pointer-events-none absolute -inset-1.5 rounded-full"
      />
      {/* Rotating circular emerald/gold conic ring */}
      <span
        aria-hidden="true"
        className="official-admin-ring-rotator pointer-events-none absolute inset-0 rounded-full"
      />
      {/* Floating golden radial sparks for hero profile avatars */}
      {showSparks && (
        <>
          <span
            aria-hidden="true"
            className="official-admin-particle pointer-events-none absolute -top-1 left-2 w-1.5 h-1.5 bg-[#FDE68A] shadow-[0_0_8px_#FBBF24]"
            style={{ animationDelay: '0s' }}
          />
          <span
            aria-hidden="true"
            className="official-admin-particle pointer-events-none absolute top-3 -right-1.5 w-1 h-1 bg-[#34D399] shadow-[0_0_8px_#25D366]"
            style={{ animationDelay: '1.4s' }}
          />
          <span
            aria-hidden="true"
            className="official-admin-particle pointer-events-none absolute bottom-2 -left-1.5 w-1 h-1 bg-[#FBBF24] shadow-[0_0_8px_#FBBF24]"
            style={{ animationDelay: '2.6s' }}
          />
        </>
      )}
      <div className={`relative z-10 rounded-full ${padClass}`}>
        <div className="rounded-full bg-[#040B10] p-[2px] flex items-center justify-center">
          {children}
        </div>
      </div>
    </div>
  );
};

export const OfficialAdminProfileBackdrop: React.FC<{
  compact?: boolean;
  className?: string;
}> = ({ compact = false, className = '' }) => (
  <div
    aria-hidden="true"
    className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
  >
    {/* Smooth curved side energy arcs (strictly rounded-full radial geometry — zero rectangular neon box) */}
    <div
      className={`official-admin-energy-arc-left absolute -left-24 -top-24 rounded-full ${
        compact ? 'w-56 h-56' : 'w-80 h-80'
      }`}
    />
    <div
      className={`official-admin-energy-arc-right absolute -right-24 -bottom-24 rounded-full ${
        compact ? 'w-56 h-56' : 'w-80 h-80'
      }`}
    />
    {/* Subtle light sweep */}
    <div className="official-admin-light-sweep absolute inset-y-0 left-0 w-1/2" />
    {/* Floating golden & emerald luxury light particles */}
    <span
      className="official-admin-particle absolute left-[14%] bottom-6 w-1.5 h-1.5 bg-[#FDE68A]/85 shadow-[0_0_10px_#FBBF24]"
      style={{ animationDelay: '0.2s' }}
    />
    <span
      className="official-admin-particle absolute left-[28%] bottom-10 w-1 h-1 bg-[#34D399]/85 shadow-[0_0_8px_#25D366]"
      style={{ animationDelay: '1.5s' }}
    />
    <span
      className="official-admin-particle absolute right-[22%] bottom-8 w-1.5 h-1.5 bg-[#FBBF24]/85 shadow-[0_0_10px_#FBBF24]"
      style={{ animationDelay: '0.9s' }}
    />
    <span
      className="official-admin-particle absolute right-[12%] bottom-12 w-1 h-1 bg-[#6EE7B7]/85 shadow-[0_0_8px_#25D366]"
      style={{ animationDelay: '2.3s' }}
    />
    {!compact && (
      <>
        <span
          className="official-admin-particle absolute left-[46%] bottom-5 w-1 h-1 bg-[#FEF08A]/75 shadow-[0_0_8px_#FBBF24]"
          style={{ animationDelay: '3.1s' }}
        />
        <span
          className="official-admin-particle absolute right-[36%] bottom-4 w-1 h-1 bg-[#25D366]/80 shadow-[0_0_8px_#25D366]"
          style={{ animationDelay: '1.9s' }}
        />
      </>
    )}
  </div>
);
