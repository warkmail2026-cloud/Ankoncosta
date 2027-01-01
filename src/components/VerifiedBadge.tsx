import React from 'react';

interface VerifiedBadgeProps {
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-[18px] h-[18px]',
};

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  size = 'sm',
  className = '',
}) => {
  return (
    <span
      title="Verified account"
      aria-label="Verified account"
      className={`inline-flex items-center justify-center shrink-0 align-middle ${SIZE_MAP[size]} ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="11" fill="#1877F2" />
        <path
          d="M7.5 12.4L10.4 15.3L16.7 8.8"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
};

export const VipBadge: React.FC<VerifiedBadgeProps> = ({
  size = 'sm',
  className = '',
}) => {
  return (
    <span
      title="VIP Member"
      aria-label="VIP Member"
      className={`inline-flex items-center justify-center shrink-0 align-middle ${SIZE_MAP[size]} ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-[0_1px_2px_rgba(245,158,11,0.45)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="nexusVipGold" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="55%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#D97706" />
          </linearGradient>
        </defs>
        <circle cx="12" cy="12" r="11" fill="url(#nexusVipGold)" />
        <path
          d="M6.4 15.8L5.3 9.2L9.2 12.1L12 7.5L14.8 12.1L18.7 9.2L17.6 15.8H6.4Z"
          fill="#111B21"
        />
      </svg>
    </span>
  );
};

export const PlanTierLogo: React.FC<{
  planId: 'free' | 'blue_badge' | 'paid' | 'vip' | (string & {});
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ planId, size = 'md', className = '' }) => {
  const box =
    size === 'sm' ? 'w-8 h-8 rounded-lg' : size === 'lg' ? 'w-12 h-12 rounded-2xl' : 'w-10 h-10 rounded-xl';
  const iconSize = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';

  if (planId === 'vip') {
    return (
      <span
        aria-label="VIP Plan emblem"
        className={`inline-flex items-center justify-center shrink-0 bg-gradient-to-br from-[#FDE047] via-[#D4AF37] to-[#92400E] text-[#1A1300] shadow-[0_6px_20px_rgba(212,175,55,0.32)] border border-[#FDE047]/40 ${box} ${className}`}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className={iconSize} aria-hidden="true">
          <path d="M5 17L3.2 8.2L8.4 12L12 6L15.6 12L20.8 8.2L19 17H5ZM5 19H19V21H5V19Z" />
        </svg>
      </span>
    );
  }
  if (planId === 'paid') {
    return (
      <span
        aria-label="Premium Plan emblem"
        className={`inline-flex items-center justify-center shrink-0 bg-gradient-to-br from-[#10B981] via-[#059669] to-[#047857] text-white shadow-[0_6px_20px_rgba(16,185,129,0.28)] border border-emerald-300/35 ${box} ${className}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={iconSize} aria-hidden="true">
          <path d="M3 16L4.6 7.5L9.2 11.4L12 6L14.8 11.4L19.4 7.5L21 16H3Z" />
          <path d="M4 19.5H20" />
        </svg>
      </span>
    );
  }
  if (planId === 'blue_badge') {
    return (
      <span
        aria-label="Blue Verified Plan emblem"
        className={`inline-flex items-center justify-center shrink-0 bg-gradient-to-br from-[#1877F2] via-[#0EA5E9] to-[#1D4ED8] text-white shadow-[0_6px_20px_rgba(24,119,242,0.3)] border border-sky-300/40 ${box} ${className}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={iconSize} aria-hidden="true">
          <circle cx="12" cy="12" r="9" strokeOpacity="0.4" />
          <path d="M7.5 12.4L10.4 15.3L16.7 8.8" />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-label="Free Plan emblem"
      className={`inline-flex items-center justify-center shrink-0 bg-gradient-to-br from-slate-200 to-slate-300 dark:from-[#2A3942] dark:to-[#182229] text-slate-700 dark:text-slate-200 border border-slate-300/60 dark:border-slate-600/40 ${box} ${className}`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={iconSize} aria-hidden="true">
        <circle cx="12" cy="8.5" r="3.5" />
        <path d="M5 19.5C5.6 15.9 8.4 14 12 14C15.6 14 18.4 15.9 19 19.5" />
      </svg>
    </span>
  );
};
