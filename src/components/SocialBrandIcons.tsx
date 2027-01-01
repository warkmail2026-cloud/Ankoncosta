import React from 'react';
import type { SocialPlatformKey } from '../services/supportCenterService';

export interface SocialBrandIconProps {
  platform: SocialPlatformKey | string;
  className?: string;
}

/**
 * Authentic full-color official brand logos & crisp contact channel marks
 * rendered at consistent dimensions with zero Unicode emojis.
 */
export const SocialBrandIcon: React.FC<SocialBrandIconProps> = ({
  platform,
  className = 'w-6 h-6',
}) => {
  switch (platform) {
    case 'facebook':
    case 'facebook_page':
    case 'facebook_group':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="12" fill="#1877F2" />
          <path
            d="M16.67 15.47l.53-3.47h-3.33V9.75c0-.95.46-1.87 1.96-1.87h1.52V4.92s-1.38-.24-2.7-.24c-2.76 0-4.56 1.67-4.56 4.7v2.62H7.04v3.47h3.05V24a12.1 12.1 0 0 0 3.78 0v-8.53h2.8z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'whatsapp':
    case 'whatsapp_channel':
    case 'whatsapp_community':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="12" fill="#25D366" />
          <path
            d="M12.04 5.2a6.77 6.77 0 0 0-5.85 10.17l-.83 3.04 3.11-.82a6.77 6.77 0 0 0 3.57 1.01h.01a6.77 6.77 0 0 0-.01-13.4zm3.95 9.6c-.17.48-.99.92-1.36.97-.35.05-.79.07-1.27-.08-.29-.09-.67-.22-1.15-.43-2.02-.87-3.34-2.9-3.44-3.04-.1-.13-.82-1.09-.82-2.08 0-.99.52-1.48.7-1.68.18-.2.4-.25.53-.25h.38c.12 0 .29-.05.45.34.17.4.57 1.38.62 1.48.05.1.08.22.02.35-.07.13-.1.22-.2.33-.1.12-.21.26-.3.35-.1.1-.2.21-.09.4.12.2.52.86 1.12 1.39.77.69 1.42.9 1.62 1 .2.1.32.08.43-.05.12-.13.5-.58.63-.78.13-.2.27-.17.45-.1.18.07 1.17.55 1.37.65.2.1.33.15.38.23.05.08.05.48-.12.96z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'telegram':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="12" fill="#26A5E4" />
          <path
            d="M17.4 7.36l-1.97 9.29c-.15.66-.54.82-1.09.51l-3.02-2.22-1.46 1.4c-.16.16-.3.3-.61.3l.22-3.07 5.59-5.05c.24-.22-.05-.34-.38-.12l-6.91 4.35-2.97-.93c-.65-.2-.66-.65.13-.96l11.61-4.47c.54-.2 1.01.13.83.96z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="nexus-ig-grad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="30%" stopColor="#DD2A7B" />
              <stop offset="65%" stopColor="#8134AF" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="24" height="24" rx="6" fill="url(#nexus-ig-grad)" />
          <rect
            x="5"
            y="5"
            width="14"
            height="14"
            rx="4"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.8"
          />
          <circle cx="12" cy="12" r="3.3" fill="none" stroke="#FFFFFF" strokeWidth="1.8" />
          <circle cx="16.2" cy="7.8" r="1.1" fill="#FFFFFF" />
        </svg>
      );

    case 'messenger':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="nexus-msgr-grad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0099FF" />
              <stop offset="55%" stopColor="#A033FF" />
              <stop offset="100%" stopColor="#FF5280" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="12" fill="url(#nexus-msgr-grad)" />
          <path
            d="M12 5.2c-3.9 0-6.9 2.86-6.9 6.66 0 1.98.81 3.7 2.13 4.89.11.1.18.24.18.39l.04 1.22c.01.39.41.64.77.48l1.36-.6c.11-.05.24-.06.36-.03.65.18 1.34.27 2.06.27 3.9 0 6.9-2.86 6.9-6.66S15.9 5.2 12 5.2zm.7 8.95l-1.76-1.88-3.42 1.88 3.76-3.99 1.8 1.88 3.38-1.88-3.76 3.99z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="0" y="3" width="24" height="18" rx="5.2" fill="#FF0000" />
          <polygon points="9.8,8.1 16.4,12 9.8,15.9" fill="#FFFFFF" />
        </svg>
      );

    case 'email':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="12" fill="#0EA5E9" />
          <rect x="5" y="7" width="14" height="10" rx="2" fill="none" stroke="#FFFFFF" strokeWidth="1.8" />
          <path d="M5.7 8.1L12 12.6l6.3-4.5" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'phone':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="12" fill="#10B981" />
          <path
            d="M16.95 14.98l-2.08-.9c-.44-.19-.95-.06-1.25.32l-.68.85a8.6 8.6 0 0 1-3.9-3.9l.85-.68c.38-.3.51-.81.32-1.25l-.9-2.08a1.05 1.05 0 0 0-1.22-.6l-1.93.49c-.54.14-.91.63-.88 1.19.34 5.26 4.58 9.5 9.84 9.84.56.03 1.05-.34 1.19-.88l.49-1.93a1.05 1.05 0 0 0-.6-1.22z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'website':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="12" fill="#6366F1" />
          <circle cx="12" cy="12" r="6.4" fill="none" stroke="#FFFFFF" strokeWidth="1.7" />
          <ellipse cx="12" cy="12" rx="3" ry="6.4" fill="none" stroke="#FFFFFF" strokeWidth="1.5" />
          <path d="M5.8 12h12.4M6.9 8.7h10.2M6.9 15.3h10.2" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );

    case 'twitter':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="12" fill="#0F172A" />
          <path
            d="M15.9 6.5h2l-4.37 5 5.14 6.8h-4.02l-3.15-4.12-3.6 4.12h-2l4.67-5.34-4.93-6.46h4.12l2.85 3.77 3.29-3.77zm-.7 10.6h1.11L9.22 7.64H8.03l7.17 9.46z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'discord':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="12" fill="#5865F2" />
          <path
            d="M16.9 8.5a11.3 11.3 0 0 0-2.8-.87l-.14.28a10 10 0 0 0-3.92 0l-.14-.28a11.3 11.3 0 0 0-2.8.87c-1.77 2.64-2.25 5.21-2.01 7.75a11.4 11.4 0 0 0 3.43 1.73l.73-1a7.4 7.4 0 0 1-1.15-.55l.28-.21a8 8 0 0 0 6.84 0l.28.21c-.37.22-.76.4-1.15.55l.73 1a11.4 11.4 0 0 0 3.43-1.73c.28-2.94-.48-5.49-2.01-7.75zM9.67 14.69c-.67 0-1.22-.62-1.22-1.38 0-.76.54-1.38 1.22-1.38.68 0 1.23.62 1.22 1.38 0 .76-.54 1.38-1.22 1.38zm4.66 0c-.67 0-1.22-.62-1.22-1.38 0-.76.54-1.38 1.22-1.38.68 0 1.23.62 1.22 1.38 0 .76-.54 1.38-1.22 1.38z"
            fill="#FFFFFF"
          />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="12" fill="#25D366" />
          <circle cx="12" cy="12" r="5" fill="#0B141A" />
        </svg>
      );
  }
};
