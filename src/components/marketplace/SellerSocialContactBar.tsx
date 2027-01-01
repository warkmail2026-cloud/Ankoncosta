import React from 'react';
import {
  BadgeCheck,
  ExternalLink,
  Flag,
  Globe,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Store,
} from 'lucide-react';
import type {
  MarketplaceProduct,
  MarketplaceSeller,
  MarketplaceSellerPublicContact,
} from '../../types/marketplace';

interface SellerSocialContactBarProps {
  seller?: MarketplaceSeller | null;
  product?: MarketplaceProduct | null;
  effectiveContact?: MarketplaceSellerPublicContact | null;
  onOpenStore?: (sellerId: string) => void;
  onAskSeller?: (seller: MarketplaceSeller, product: MarketplaceProduct) => void;
  onReportSeller?: () => void;
}

function safeHttps(raw?: string | null, allowedHosts?: string[]): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    const host = u.hostname.toLowerCase();
    if (!host || !host.includes('.')) return '';
    if (allowedHosts && allowedHosts.length > 0) {
      const ok = allowedHosts.some((h) => host === h || host.endsWith(`.${h}`));
      if (!ok) return '';
    }
    u.protocol = 'https:';
    return u.toString();
  } catch {
    return '';
  }
}

export const BrandIconSvg: React.FC<{
  platform:
    | 'whatsapp'
    | 'messenger'
    | 'facebook'
    | 'instagram'
    | 'telegram'
    | 'youtube'
    | 'website'
    | 'email'
    | 'phone'
    | 'nexus';
  className?: string;
}> = ({ platform, className = 'h-4 w-4' }) => {
  switch (platform) {
    case 'whatsapp':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2zm5.79 14.12c-.24.68-1.41 1.3-1.95 1.38-.51.08-1.15.11-1.85-.11-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.29-5.06-4.49-.15-.2-1.21-1.61-1.21-3.07 0-1.46.76-2.18 1.03-2.48.27-.3.59-.38.79-.38h.57c.18 0 .43-.07.67.51.24.59.84 2.04.91 2.19.07.15.12.33.02.53-.1.2-.15.33-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.3.76 1.26 1.64 2.04 1.13 1.01 2.08 1.32 2.38 1.47.3.15.48.12.66-.07.18-.2.76-.89.96-1.19.2-.3.4-.25.67-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.35.08.13.08.73-.16 1.41z" />
        </svg>
      );
    case 'messenger':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.27.57l.05 1.78c.02.57.61.94 1.13.71l1.98-.87c.17-.08.36-.1.54-.05.9.25 1.87.39 2.89.39 5.64 0 10-4.13 10-9.7S17.64 2 12 2zm5.89 7.45-2.94 4.66c-.47.74-1.47.92-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.19-.69-.64l2.94-4.66c.47-.74 1.47-.92 2.17-.4l2.34 1.75c.21.16.51.16.72 0l3.16-2.4c.42-.32.97.19.69.64z" />
        </svg>
      );
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M22 12c0-5.52-4.48-10-10-10S2 6.48 2 12c0 4.99 3.66 9.13 8.44 9.88v-6.99H7.9v-2.89h2.54V9.8c0-2.51 1.49-3.89 3.78-3.89 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56v1.87h2.78l-.44 2.89h-2.34v6.99C18.34 21.13 22 16.99 22 12z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2m-.2 2A3.6 3.6 0 0 0 4 7.6v8.8C4 18.39 5.61 20 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6C20 5.61 18.39 4 16.4 4H7.6m9.65 1.5a1.25 1.25 0 0 1 1.25 1.25A1.25 1.25 0 0 1 17.25 8 1.25 1.25 0 0 1 16 6.75a1.25 1.25 0 0 1 1.25-1.25M12 7a5 5 0 0 1 5 5 5 5 0 0 1-5 5 5 5 0 0 1-5-5 5 5 0 0 1 5-5m0 2a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
        </svg>
      );
    case 'telegram':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 0 0-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z" />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M21.58 7.19a2.75 2.75 0 0 0-1.94-1.94C17.93 4.8 12 4.8 12 4.8s-5.93 0-7.64.45A2.75 2.75 0 0 0 2.42 7.19C2 8.9 2 12 2 12s0 3.1.42 4.81a2.75 2.75 0 0 0 1.94 1.94C6.07 19.2 12 19.2 12 19.2s5.93 0 7.64-.45a2.75 2.75 0 0 0 1.94-1.94C22 15.1 22 12 22 12s0-3.1-.42-4.81zM10 15.2V8.8l5.5 3.2-5.5 3.2z" />
        </svg>
      );
    case 'email':
      return <Mail className={className} />;
    case 'phone':
      return <Phone className={className} />;
    case 'nexus':
      return <MessageCircle className={className} />;
    default:
      return <Globe className={className} />;
  }
};

export const SellerSocialContactBar: React.FC<SellerSocialContactBarProps> = ({
  seller,
  product,
  effectiveContact,
  onOpenStore,
  onAskSeller,
  onReportSeller,
}) => {
  const pc: MarketplaceSellerPublicContact | undefined =
    effectiveContact || product?.contactOverride || seller?.publicContact || undefined;
  const storeName = seller?.storeName || product?.sellerStoreName || 'Seller Store';
  const prodTitle = product?.name || 'Product';
  const prodId = product?.id || '';

  const safeTel = pc?.phone ? `tel:${pc.phone.replace(/[^\d+]/g, '')}` : '';
  const waDigits = pc?.whatsappNumber ? pc.whatsappNumber.replace(/\D/g, '') : '';
  const safeWhatsapp =
    waDigits.length >= 7
      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
          `Hello ${storeName}, I would like to inquire about "${prodTitle}"${prodId ? ` (${prodId})` : ''}.`
        )}`
      : '';
  const safeMessenger = safeHttps(pc?.messengerLink, ['m.me', 'messenger.com', 'facebook.com', 'fb.me']);
  const safeFbPage = safeHttps(pc?.facebookPageUrl, ['facebook.com', 'fb.com', 'fb.me']);
  const safeFbProfile = safeHttps(pc?.facebookProfileUrl, ['facebook.com', 'fb.com', 'fb.me']);
  const safeInstagram = safeHttps(pc?.instagramUrl, ['instagram.com', 'instagr.am']);
  const safeTelegram = safeHttps(pc?.telegramUrl, ['t.me', 'telegram.me', 'telegram.org']);
  const safeYoutube = safeHttps(pc?.youtubeUrl, ['youtube.com', 'youtu.be']);
  const safeWebsite = safeHttps(pc?.websiteUrl);
  const safeMailto = pc?.email
    ? `mailto:${encodeURIComponent(pc.email)}?subject=${encodeURIComponent(
        `Inquiry: ${prodTitle}`
      )}&body=${encodeURIComponent(`Hello ${storeName},\n\nI have a question regarding "${prodTitle}".\n`)}`
    : '';
  const extraLinks = (pc?.additionalSocialLinks || [])
    .map((item) => ({ ...item, safeUrl: safeHttps(item.url) }))
    .filter((item) => Boolean(item.label && item.safeUrl));

  const showNexusChat = pc ? pc.nexusChatEnabled !== false : true;
  const contactVerified = Boolean(seller?.verifiedBadge || pc?.verificationStatus === 'verified');

  const channelsCount = [
    showNexusChat && seller && product && onAskSeller,
    safeTel,
    safeWhatsapp,
    safeMessenger,
    safeFbPage,
    safeFbProfile,
    safeInstagram,
    safeTelegram,
    safeYoutube,
    safeMailto,
    safeWebsite,
    ...extraLinks,
  ].filter(Boolean).length;

  if (!seller && channelsCount === 0) return null;

  return (
    <section
      aria-label="Seller Official Contact & Social Channels"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(0,0,0,0.03)] dark:border-[#24323B] dark:bg-[#111B21]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-[#202C33]">
        <div className="flex min-w-0 items-center gap-3">
          {seller?.logoUrl ? (
            <img
              src={seller.logoUrl}
              alt={storeName}
              referrerPolicy="no-referrer"
              className="h-11 w-11 shrink-0 rounded-xl object-cover border border-slate-200 dark:border-[#2A3942]"
            />
          ) : (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-[#25D366]">
              <Store className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                Connect with {storeName}
              </h2>
              {contactVerified && (
                <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-[#25D366]" />
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">
              Direct verified seller social channels &amp; customer support
              {product?.contactOverride ? ' · Product-specific desk' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {seller && onOpenStore && (
            <button
              type="button"
              onClick={() => onOpenStore(seller.sellerId)}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-[#F85606] hover:text-[#F85606] dark:border-[#2A3942] dark:text-slate-200"
            >
              Visit Store
            </button>
          )}
          {onReportSeller && (
            <button
              type="button"
              onClick={onReportSeller}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
            >
              <Flag className="h-3.5 w-3.5" /> Report
            </button>
          )}
        </div>
      </div>

      {pc?.storeAddress && (
        <div className="mt-3 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F85606]" />
          <span>{pc.storeAddress}</span>
        </div>
      )}

      {channelsCount === 0 ? (
        <p className="mt-4 text-xs text-slate-500 dark:text-[#8696A0]">
          This seller has not configured public social or external contact links yet.
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {showNexusChat && seller && product && onAskSeller && (
            <button
              type="button"
              onClick={() => onAskSeller(seller, product)}
              className="group flex items-center gap-2.5 rounded-xl bg-[#0B3E2E] px-3.5 py-2.5 text-left text-xs font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#06281E] hover:shadow-md active:scale-95"
            >
              <BrandIconSvg platform="nexus" className="h-4 w-4 shrink-0 text-[#25D366] transition-transform group-hover:scale-110" />
              <span className="truncate">NEXUS Chat</span>
            </button>
          )}

          {safeWhatsapp && (
            <a
              href={safeWhatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2.5 rounded-xl bg-[#25D366] px-3.5 py-2.5 text-xs font-bold text-[#0B141A] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#1EBE5D] hover:shadow-md active:scale-95"
            >
              <BrandIconSvg platform="whatsapp" className="h-4 w-4 shrink-0 transition-transform group-hover:scale-110" />
              <span className="truncate">WhatsApp</span>
            </a>
          )}

          {safeMessenger && (
            <a
              href={safeMessenger}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2.5 rounded-xl bg-[#0084FF] px-3.5 py-2.5 text-xs font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#0073E6] hover:shadow-md active:scale-95"
            >
              <BrandIconSvg platform="messenger" className="h-4 w-4 shrink-0 transition-transform group-hover:scale-110" />
              <span className="truncate">Messenger</span>
            </a>
          )}

          {safeFbPage && (
            <a
              href={safeFbPage}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2.5 rounded-xl bg-[#1877F2] px-3.5 py-2.5 text-xs font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#1465D0] hover:shadow-md active:scale-95"
            >
              <BrandIconSvg platform="facebook" className="h-4 w-4 shrink-0 transition-transform group-hover:scale-110" />
              <span className="truncate">Facebook Page</span>
            </a>
          )}

          {safeFbProfile && (
            <a
              href={safeFbProfile}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2.5 rounded-xl border border-[#1877F2]/40 bg-[#1877F2]/10 px-3.5 py-2.5 text-xs font-bold text-[#1877F2] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#1877F2]/15 hover:shadow-sm active:scale-95 dark:text-sky-300"
            >
              <BrandIconSvg platform="facebook" className="h-4 w-4 shrink-0 transition-transform group-hover:scale-110" />
              <span className="truncate">FB Profile</span>
            </a>
          )}

          {safeInstagram && (
            <a
              href={safeInstagram}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-[#833AB4] via-[#FD1D1D] to-[#F77737] px-3.5 py-2.5 text-xs font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:opacity-95 hover:shadow-md active:scale-95"
            >
              <BrandIconSvg platform="instagram" className="h-4 w-4 shrink-0 transition-transform group-hover:scale-110" />
              <span className="truncate">Instagram</span>
            </a>
          )}

          {safeTelegram && (
            <a
              href={safeTelegram}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2.5 rounded-xl bg-[#229ED9] px-3.5 py-2.5 text-xs font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#1D8BC0] hover:shadow-md active:scale-95"
            >
              <BrandIconSvg platform="telegram" className="h-4 w-4 shrink-0 transition-transform group-hover:scale-110" />
              <span className="truncate">Telegram</span>
            </a>
          )}

          {safeYoutube && (
            <a
              href={safeYoutube}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2.5 rounded-xl bg-[#FF0000] px-3.5 py-2.5 text-xs font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#DC0000] hover:shadow-md active:scale-95"
            >
              <BrandIconSvg platform="youtube" className="h-4 w-4 shrink-0 transition-transform group-hover:scale-110" />
              <span className="truncate">YouTube</span>
            </a>
          )}

          {safeTel && (
            <a
              href={safeTel}
              className="group flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-800 transition-all duration-150 hover:-translate-y-0.5 hover:border-emerald-500 hover:text-emerald-700 hover:shadow-sm active:scale-95 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
            >
              <BrandIconSvg platform="phone" className="h-4 w-4 shrink-0 text-emerald-600 transition-transform group-hover:scale-110" />
              <span className="truncate">Call Seller</span>
            </a>
          )}

          {safeMailto && (
            <a
              href={safeMailto}
              className="group flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-800 transition-all duration-150 hover:-translate-y-0.5 hover:border-sky-500 hover:text-sky-700 hover:shadow-sm active:scale-95 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
            >
              <BrandIconSvg platform="email" className="h-4 w-4 shrink-0 text-sky-600 transition-transform group-hover:scale-110" />
              <span className="truncate">Email</span>
            </a>
          )}

          {safeWebsite && (
            <a
              href={safeWebsite}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-800 transition-all duration-150 hover:-translate-y-0.5 hover:border-slate-400 hover:shadow-sm active:scale-95 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
            >
              <BrandIconSvg platform="website" className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-hover:scale-110" />
              <span className="truncate">Website</span>
            </a>
          )}

          {extraLinks.map((extra) => (
            <a
              key={extra.id}
              href={extra.safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-800 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#F85606] hover:text-[#F85606] active:scale-95 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-[#F85606]" />
              <span className="truncate">{extra.label}</span>
            </a>
          ))}
        </div>
      )}
    </section>
  );
};
