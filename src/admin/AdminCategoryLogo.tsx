import React from 'react';

interface AdminCategoryLogoProps {
  categoryId: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'w-8 h-8 rounded-lg', svg: 'w-[18px] h-[18px]' },
  md: { box: 'w-11 h-11 rounded-2xl', svg: 'w-6 h-6' },
  lg: { box: 'w-12 h-12 rounded-2xl', svg: 'w-7 h-7' },
};

const BG_MAP: Record<string, string> = {
  user_management: 'bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] shadow-[0_6px_16px_rgba(37,99,235,0.35)]',
  communication: 'bg-gradient-to-br from-[#10B981] to-[#059669] shadow-[0_6px_16px_rgba(16,185,129,0.35)]',
  ai_automation: 'bg-gradient-to-br from-[#8B5CF6] via-[#6366F1] to-[#06B6D4] shadow-[0_6px_16px_rgba(99,102,241,0.38)]',
  finance_payments: 'bg-gradient-to-br from-[#F59E0B] to-[#D97706] shadow-[0_6px_16px_rgba(245,158,11,0.35)]',
  games_arcade: 'bg-gradient-to-br from-[#EC4899] via-[#A855F7] to-[#6366F1] shadow-[0_6px_16px_rgba(168,85,247,0.38)]',
  games_entertainment: 'bg-gradient-to-br from-[#EC4899] via-[#A855F7] to-[#6366F1] shadow-[0_6px_16px_rgba(168,85,247,0.38)]',
  pet_music: 'bg-gradient-to-br from-[#FB7185] to-[#E11D48] shadow-[0_6px_16px_rgba(225,29,72,0.35)]',
  app_features_modules: 'bg-gradient-to-br from-[#3B82F6] to-[#4F46E5] shadow-[0_6px_16px_rgba(79,70,229,0.35)]',
  appearance_customization: 'bg-gradient-to-br from-[#F472B6] via-[#C084FC] to-[#FBBF24] shadow-[0_6px_16px_rgba(244,114,182,0.35)]',
  security_permissions: 'bg-gradient-to-br from-[#059669] to-[#0F766E] shadow-[0_6px_16px_rgba(5,150,105,0.38)]',
  system_deployment: 'bg-gradient-to-br from-[#F97316] to-[#EA580C] shadow-[0_6px_16px_rgba(249,115,22,0.35)]',
  support_content: 'bg-gradient-to-br from-[#06B6D4] to-[#0284C7] shadow-[0_6px_16px_rgba(6,182,212,0.35)]',
  nexus_namedrop_pro: 'bg-gradient-to-br from-[#25D366] via-[#00A884] to-[#F59E0B] shadow-[0_6px_16px_rgba(37,211,102,0.4)]',
  marketplace_pro: 'bg-gradient-to-br from-[#10B981] via-[#059669] to-[#047857] shadow-[0_6px_16px_rgba(16,185,129,0.4)]',
};

function renderGlyph(categoryId: string, svgClass: string): React.ReactNode {
  switch (categoryId) {
    case 'user_management':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <circle cx="9.5" cy="8.5" r="3.4" fill="white" />
          <path d="M3.5 18.2c0-2.9 2.7-5 6-5s6 2.1 6 5" fill="white" fillOpacity="0.92" />
          <circle cx="17.5" cy="9.5" r="2.3" fill="white" fillOpacity="0.82" />
          <path d="M16.2 14.3c2.4.2 4.3 1.7 4.3 3.9h-3.6" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'communication':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <path
            d="M12 3.5c-4.97 0-9 3.63-9 8.1 0 1.98.79 3.8 2.11 5.21L4 20.5l4.26-1.31c1.16.34 2.42.52 3.74.52 4.97 0 9-3.63 9-8.11S16.97 3.5 12 3.5Z"
            fill="white"
          />
          <circle cx="8.5" cy="11.6" r="1.25" fill="#059669" />
          <circle cx="12" cy="11.6" r="1.25" fill="#059669" />
          <circle cx="15.5" cy="11.6" r="1.25" fill="#059669" />
        </svg>
      );
    case 'ai_automation':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <path
            d="M12 2.5L14.2 8.8L20.5 11L14.2 13.2L12 19.5L9.8 13.2L3.5 11L9.8 8.8L12 2.5Z"
            fill="white"
          />
          <path
            d="M18.2 15.2L19 17.4L21.2 18.2L19 19L18.2 21.2L17.4 19L15.2 18.2L17.4 17.4L18.2 15.2Z"
            fill="#FEF08A"
          />
        </svg>
      );
    case 'finance_payments':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <rect x="2.8" y="6" width="18.4" height="12.5" rx="3" fill="white" />
          <rect x="2.8" y="9.2" width="18.4" height="2.6" fill="#D97706" fillOpacity="0.8" />
          <rect x="5.4" y="13.8" width="5.5" height="2.1" rx="1" fill="#F59E0B" />
          <circle cx="17.2" cy="14.8" r="1.8" fill="#B45309" fillOpacity="0.85" />
        </svg>
      );
    case 'games_arcade':
    case 'games_entertainment':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <path
            d="M7.2 7.5h9.6c2.8 0 4.8 2.6 4.4 5.6l-.5 3.6c-.2 1.6-1.9 2.5-3.3 1.7L15 16.9H9l-2.4 1.5c-1.4.8-3.1-.1-3.3-1.7l-.5-3.6c-.4-3 1.6-5.6 4.4-5.6Z"
            fill="white"
          />
          <path d="M8.3 10.6v3.4M6.6 12.3H10" stroke="#7E22CE" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="15.4" cy="11.5" r="1.05" fill="#EC4899" />
          <circle cx="17.2" cy="13.1" r="1.05" fill="#6366F1" />
        </svg>
      );
    case 'pet_music':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <ellipse cx="12" cy="15.1" rx="4.2" ry="3.3" fill="white" />
          <circle cx="7.4" cy="11" r="1.7" fill="white" />
          <circle cx="10.2" cy="8.1" r="1.8" fill="white" />
          <circle cx="13.8" cy="8.1" r="1.8" fill="white" />
          <circle cx="16.6" cy="11" r="1.7" fill="white" />
          <path d="M11 15.2l1-1 1 1" stroke="#E11D48" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'app_features_modules':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <rect x="4" y="4" width="7" height="7" rx="2" fill="white" />
          <rect x="13" y="4" width="7" height="7" rx="2" fill="white" fillOpacity="0.82" />
          <rect x="4" y="13" width="7" height="7" rx="2" fill="white" fillOpacity="0.82" />
          <path d="M16.5 13v7M13 16.5h7" stroke="white" strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      );
    case 'appearance_customization':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <path
            d="M12 3.4C7.25 3.4 3.4 7.05 3.4 11.55c0 4.5 3.85 8.15 8.6 8.15 1.38 0 2.5-1.08 2.5-2.42 0-.62-.25-1.18-.65-1.6-.38-.4-.62-.93-.62-1.52 0-1.22 1.02-2.2 2.27-2.2h2.2c2.15 0 3.9-1.66 3.9-3.71 0-2.66-4.13-4.85-9.6-4.85Z"
            fill="white"
          />
          <circle cx="8" cy="10.2" r="1.35" fill="#EC4899" />
          <circle cx="11.2" cy="7.4" r="1.35" fill="#F59E0B" />
          <circle cx="15.3" cy="8.1" r="1.35" fill="#8B5CF6" />
          <circle cx="7.6" cy="14.2" r="1.3" fill="#06B6D4" />
        </svg>
      );
    case 'security_permissions':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <path
            d="M12 2.8l7.5 3.2v5.6c0 4.7-3.2 8.8-7.5 10.1-4.3-1.3-7.5-5.4-7.5-10.1V6L12 2.8Z"
            fill="white"
          />
          <path
            d="M9.1 12.1l2 2.1 4.1-4.3"
            stroke="#059669"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'system_deployment':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <rect x="4" y="4.2" width="16" height="5" rx="1.8" fill="white" />
          <rect x="4" y="10.3" width="16" height="5" rx="1.8" fill="white" fillOpacity="0.92" />
          <rect x="4" y="16.4" width="16" height="3.6" rx="1.6" fill="white" fillOpacity="0.82" />
          <circle cx="7.4" cy="6.7" r="1.05" fill="#EA580C" />
          <circle cx="7.4" cy="12.8" r="1.05" fill="#F97316" />
          <path d="M11 6.7h6.2M11 12.8h6.2" stroke="#EA580C" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'support_content':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <path
            d="M5 13v-1.2C5 7.7 8.1 4.5 12 4.5s7 3.2 7 7.3V13"
            stroke="white"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <rect x="3.4" y="11.8" width="3.7" height="6.2" rx="1.8" fill="white" />
          <rect x="16.9" y="11.8" width="3.7" height="6.2" rx="1.8" fill="white" />
          <path d="M18.8 18c0 1.6-2.4 2.6-5.2 2.6h-1.8" stroke="white" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="11.2" cy="20.6" r="1.2" fill="#E0F2FE" />
        </svg>
      );
    case 'nexus_namedrop_pro':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <path
            d="M4.8 8.2a10.2 10.2 0 0 1 14.4 0"
            stroke="white"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M7.6 11.2a6.2 6.2 0 0 1 8.8 0"
            stroke="#FEF08A"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="8.5" cy="15.8" r="2.6" fill="white" />
          <circle cx="15.5" cy="15.8" r="2.6" fill="white" fillOpacity="0.88" />
          <path d="M11.1 15.8h1.8" stroke="#0B141A" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'marketplace_pro':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <path d="M6.5 8.5h11l1.2 10.5a2 2 0 0 1-2 2.2H7.3a2 2 0 0 1-2-2.2L6.5 8.5Z" fill="white" />
          <path d="M9 8.5V6.8a3 3 0 0 1 6 0v1.7" stroke="white" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M9.6 13.8l1.6 1.6 3.3-3.4" stroke="#059669" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" className={svgClass} aria-hidden="true">
          <path d="M12 3L21 12L12 21L3 12L12 3Z" fill="white" />
          <circle cx="12" cy="12" r="3" fill="#0F766E" />
        </svg>
      );
  }
}

export const AdminCategoryLogo: React.FC<AdminCategoryLogoProps> = ({
  categoryId,
  size = 'md',
  className = '',
}) => {
  const sz = SIZE_MAP[size];
  const bg = BG_MAP[categoryId] || 'bg-gradient-to-br from-[#14B8A6] to-[#0F766E] shadow-[0_6px_14px_rgba(20,184,166,0.3)]';
  return (
    <div
      className={`${sz.box} ${bg} inline-flex items-center justify-center shrink-0 border border-white/20 ${className}`}
    >
      {renderGlyph(categoryId, sz.svg)}
    </div>
  );
};
