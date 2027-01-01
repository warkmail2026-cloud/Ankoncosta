import React from 'react';
import type { CheckoutProviderId } from '../../services/nexusCheckoutService';

export type PaymentBrandId = CheckoutProviderId | 'nexus_nxc' | 'nexus_xp';

interface PaymentMethodLogoProps {
  brand: PaymentBrandId;
  className?: string;
}

const BkashMark: React.FC<{ className: string; tag?: string }> = ({ className, tag }) => (
  <svg viewBox="0 0 64 40" className={className} aria-label={tag ? `bKash ${tag}` : 'bKash'}>
    <rect width="64" height="40" rx="8" fill="#E2136E" />
    <polygon points="18,12 31,19 25,29" fill="#FFFFFF" fillOpacity="0.96" />
    <polygon points="29,9 39,17 31,19" fill="#FFC2DE" />
    <polygon points="39,17 48,14 40,24" fill="#FFFFFF" fillOpacity="0.88" />
    <polygon points="25,29 31,19 36,27" fill="#FF8EC2" />
    {tag && (
      <>
        <rect x="33" y="27" width="28" height="10" rx="3" fill="#0B141A" fillOpacity="0.82" />
        <text
          x="47"
          y="34.5"
          textAnchor="middle"
          fontSize="6.5"
          fontWeight="800"
          fill="#FFFFFF"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {tag}
        </text>
      </>
    )}
  </svg>
);

const NagadMark: React.FC<{ className: string; tag?: string; gradId: string }> = ({
  className,
  tag,
  gradId,
}) => (
  <svg viewBox="0 0 64 40" className={className} aria-label={tag ? `Nagad ${tag}` : 'Nagad'}>
    <defs>
      <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#F7941D" />
        <stop offset="100%" stopColor="#E1251B" />
      </linearGradient>
    </defs>
    <rect width="64" height="40" rx="8" fill={`url(#${gradId})`} />
    <circle cx="32" cy="19" r="10.2" fill="none" stroke="#FFFFFF" strokeWidth="2.3" />
    <path
      d="M27.6 23.4V14.6L36.4 23.4V14.6"
      stroke="#FFFFFF"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
    {tag && (
      <>
        <rect x="33" y="27" width="28" height="10" rx="3" fill="#0B141A" fillOpacity="0.82" />
        <text
          x="47"
          y="34.5"
          textAnchor="middle"
          fontSize="6.5"
          fontWeight="800"
          fill="#FFFFFF"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {tag}
        </text>
      </>
    )}
  </svg>
);

export const PaymentMethodLogo: React.FC<PaymentMethodLogoProps> = ({
  brand,
  className = 'h-7 w-11 shrink-0',
}) => {
  switch (brand) {
    case 'visa':
      return (
        <svg viewBox="0 0 64 40" className={className} aria-label="Visa">
          <rect width="64" height="40" rx="8" fill="#1434CB" />
          <path
            d="M25.6 26.8H21.7L24.1 13.2H28L25.6 26.8ZM41.5 13.5C40.7 13.2 39.4 12.9 37.9 12.9C34.1 12.9 31.4 14.9 31.4 17.8C31.4 20 33.4 21.1 34.9 21.8C36.4 22.5 36.9 23 36.9 23.7C36.9 24.7 35.6 25.2 34.4 25.2C32.7 25.2 31.8 24.9 30.4 24.3L29.8 24L29.2 27.5C30.2 27.9 32.1 28.3 34 28.3C38 28.3 40.7 26.3 40.7 23.2C40.7 21.5 39.7 20.2 37.5 19.2C36.2 18.5 35.3 18.1 35.3 17.3C35.3 16.7 36.1 16 37.6 16C38.9 16 39.9 16.2 40.6 16.6L41 16.7L41.5 13.5ZM51.6 13.2H48.5C47.5 13.2 46.8 13.5 46.4 14.5L40.4 26.8H44.5L45.3 24.5H50.3L50.8 26.8H54.4L51.6 13.2ZM46.4 21.5L48.1 16.9L49.1 21.5H46.4ZM20.1 13.2L16.3 22.5L15.9 20.4C15.2 18 13 15.5 10.6 14.2L14.1 26.8H18.2L24.4 13.2H20.1Z"
            fill="#FFFFFF"
          />
          <path d="M13.3 13.2H7L6.9 13.5C11.9 14.7 15.2 17.7 16.4 21.4L15 14.6C14.8 13.6 14.1 13.2 13.3 13.2Z" fill="#FAA61A" />
        </svg>
      );
    case 'mastercard':
      return (
        <svg viewBox="0 0 64 40" className={className} aria-label="Mastercard">
          <rect width="64" height="40" rx="8" fill="#181C24" />
          <circle cx="25.5" cy="20" r="10.5" fill="#EB001B" />
          <circle cx="38.5" cy="20" r="10.5" fill="#F79E1B" fillOpacity="0.92" />
          <path d="M32 11.7A10.5 10.5 0 0 1 32 28.3A10.5 10.5 0 0 1 32 11.7Z" fill="#FF5F00" />
        </svg>
      );
    case 'amex':
      return (
        <svg viewBox="0 0 64 40" className={className} aria-label="American Express">
          <rect width="64" height="40" rx="8" fill="#006FCF" />
          <rect x="2" y="2" width="60" height="36" rx="6" fill="none" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="1" />
          <text
            x="32"
            y="24"
            textAnchor="middle"
            fontSize="12.5"
            fontWeight="800"
            letterSpacing="0.8"
            fill="#FFFFFF"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            AMEX
          </text>
        </svg>
      );
    case 'bank_transfer':
      return (
        <svg viewBox="0 0 64 40" className={className} aria-label="Bank Transfer">
          <rect width="64" height="40" rx="8" fill="#0F2520" stroke="#CBD5E1" strokeOpacity="0.45" strokeWidth="1.2" />
          <polygon points="32,8 14,17 50,17" fill="#D4AF37" />
          <rect x="18" y="19" width="4.5" height="9" rx="1" fill="#E2E8F0" />
          <rect x="29.75" y="19" width="4.5" height="9" rx="1" fill="#E2E8F0" />
          <rect x="41.5" y="19" width="4.5" height="9" rx="1" fill="#E2E8F0" />
          <rect x="14" y="29.5" width="36" height="3" rx="1.2" fill="#25D366" />
        </svg>
      );
    case 'paypal':
      return (
        <svg viewBox="0 0 64 40" className={className} aria-label="PayPal">
          <rect width="64" height="40" rx="8" fill="#0A1F44" />
          <path
            d="M27.3 11H35.2C39.2 11 41.3 13 40.7 16.6C40 21 36.8 23.1 32.8 23.1H30.1L28.9 29.8H24.6L27.3 11Z"
            fill="#0079C1"
          />
          <path
            d="M23.5 9H31.8C36 9 38.4 11.2 37.7 15.1C36.9 19.7 33.5 22 29.3 22H26.4L25.1 29.2H20.3L23.5 9Z"
            fill="#28A9E0"
          />
        </svg>
      );
    case 'stripe':
      return (
        <svg viewBox="0 0 64 40" className={className} aria-label="Stripe">
          <rect width="64" height="40" rx="8" fill="#635BFF" />
          <path
            d="M28.6 17.6C28.6 16.7 29.4 16.3 30.6 16.3C32.4 16.3 34.7 16.8 36.5 17.8V13C34.5 12.2 32.5 11.9 30.6 11.9C25.8 11.9 22.6 14.4 22.6 18.6C22.6 25.1 31.6 24.1 31.6 26.9C31.6 28 30.7 28.4 29.3 28.4C27.3 28.4 24.7 27.6 22.7 26.5V31.4C24.9 32.4 27.2 32.8 29.3 32.8C34.3 32.8 37.7 30.4 37.7 26.1C37.6 19.1 28.6 20.3 28.6 17.6Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case 'bkash':
      return <BkashMark className={className} />;
    case 'bkash_personal':
      return <BkashMark className={className} tag="PER" />;
    case 'bkash_agent':
      return <BkashMark className={className} tag="AGT" />;
    case 'bkash_merchant':
      return <BkashMark className={className} tag="MRC" />;
    case 'nagad':
      return <NagadMark className={className} gradId="nagadGradDef" />;
    case 'nagad_personal':
      return <NagadMark className={className} tag="PER" gradId="nagadGradPer" />;
    case 'nagad_agent':
      return <NagadMark className={className} tag="AGT" gradId="nagadGradAgt" />;
    case 'nagad_merchant':
      return <NagadMark className={className} tag="MRC" gradId="nagadGradMrc" />;
    case 'rocket':
      return (
        <svg viewBox="0 0 64 40" className={className} aria-label="Rocket">
          <rect width="64" height="40" rx="8" fill="#8C3494" />
          <path d="M32 8C36 12 38 17 38 22H26C26 17 28 12 32 8Z" fill="#FFFFFF" />
          <circle cx="32" cy="17.5" r="2.4" fill="#8C3494" />
          <path d="M26 22L22 27H27L29 22M38 22L42 27H37L35 22" fill="#E9D5FF" />
          <path d="M29.5 26H34.5L32 32L29.5 26Z" fill="#FBBF24" />
        </svg>
      );
    case 'nexus_nxc':
      return (
        <svg viewBox="0 0 64 40" className={className} aria-label="NEXUS Balance">
          <rect width="64" height="40" rx="8" fill="#0D281E" stroke="#25D366" strokeWidth="1.5" />
          <path d="M22 26V14L32 25L42 14V26" stroke="#25D366" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      );
    case 'nexus_xp':
      return (
        <svg viewBox="0 0 64 40" className={className} aria-label="XP Wallet">
          <rect width="64" height="40" rx="8" fill="#291E0B" stroke="#FBBF24" strokeWidth="1.5" />
          <path d="M32 9L35.2 16.4L43 17.3L37 22.6L38.6 30.3L32 26.3L25.4 30.3L27 22.6L21 17.3L28.8 16.4L32 9Z" fill="#FBBF24" />
        </svg>
      );
  }
};
