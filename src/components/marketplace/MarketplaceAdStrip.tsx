import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import type { MarketplaceAd, MarketplaceAdPlacement, MarketplaceAdTheme } from '../../types/marketplace';
import {
  recordMarketplaceAdClick,
  recordMarketplaceAdImpressions,
} from '../../services/marketplaceService';

interface MarketplaceAdStripProps {
  ads: MarketplaceAd[];
  placement: MarketplaceAdPlacement;
  onAction: (ad: MarketplaceAd) => void;
}

const THEME_CLASSES: Record<MarketplaceAdTheme, { wrap: string; btn: string; label: string }> = {
  emerald_gold: {
    wrap: 'from-[#041A12] via-[#062B1E] to-[#0B3E2E] border-[#D4AF37]/35',
    btn: 'bg-[#D4AF37] text-[#041A12] hover:bg-[#F5D67B]',
    label: 'text-[#F5D67B]',
  },
  sunset: {
    wrap: 'from-[#7C2D12] via-[#C2410C] to-[#EA580C] border-amber-300/35',
    btn: 'bg-[#FFE600] text-[#06281E] hover:bg-[#FFF04D]',
    label: 'text-amber-200',
  },
  midnight: {
    wrap: 'from-[#0F172A] via-[#1E293B] to-[#334155] border-sky-400/30',
    btn: 'bg-white text-[#0F172A] hover:bg-slate-100',
    label: 'text-sky-300',
  },
  crimson: {
    wrap: 'from-[#450A0A] via-[#7F1D1D] to-[#991B1B] border-rose-300/35',
    btn: 'bg-white text-[#7F1D1D] hover:bg-rose-50',
    label: 'text-rose-200',
  },
};

export const MarketplaceAdStrip: React.FC<MarketplaceAdStripProps> = ({
  ads,
  placement,
  onAction,
}) => {
  const slotAds = useMemo(
    () => ads.filter((a) => a.active && a.placement === placement),
    [ads, placement]
  );
  const [idx, setIdx] = useState(0);
  const impressedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setIdx(0);
  }, [slotAds.length]);

  useEffect(() => {
    if (slotAds.length <= 1) return;
    const t = window.setInterval(() => {
      setIdx((prev) => (prev + 1) % slotAds.length);
    }, 6000);
    return () => window.clearInterval(t);
  }, [slotAds.length]);

  const active = slotAds[idx % Math.max(1, slotAds.length)];

  useEffect(() => {
    if (!active || impressedRef.current.has(active.id)) return;
    impressedRef.current.add(active.id);
    void recordMarketplaceAdImpressions([active.id]);
  }, [active]);

  if (!active) return null;

  const theme = THEME_CLASSES[active.accentTheme] || THEME_CLASSES.emerald_gold;
  const isExternal = active.targetType === 'external_url' && /^https?:\/\//i.test(active.targetValue || '');

  const handleClick = () => {
    void recordMarketplaceAdClick(active.id);
    if (!isExternal) onAction(active);
  };

  return (
    <section
      aria-label={`Sponsored ad: ${active.title}`}
      className="bg-[#062219] px-3 pb-3 sm:px-4"
    >
      <div className="mx-auto max-w-7xl">
        <div
          className={`group relative overflow-hidden rounded-2xl border bg-gradient-to-r text-white shadow-md ${theme.wrap}`}
        >
          {active.imageUrl && (
            <img
              src={active.imageUrl}
              alt={active.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
          <div
            className={`pointer-events-none absolute inset-0 ${
              active.imageUrl
                ? 'bg-gradient-to-r from-[#041A12]/90 via-[#041A12]/65 to-[#041A12]/25'
                : 'bg-[radial-gradient(circle_at_85%_20%,rgba(255,255,255,0.14),transparent_52%)]'
            }`}
          />

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 p-4 sm:min-h-[120px] sm:p-5">
            <div className="max-w-xl space-y-1">
              <p className={`text-[10.5px] font-bold uppercase tracking-[0.14em] ${theme.label}`}>
                {active.badgeLabel || 'Sponsored'} · Marketplace Ad
              </p>
              <h3 className="font-[var(--font-display)] text-lg font-black leading-tight text-white sm:text-xl">
                {active.title}
              </h3>
              {active.subtitle && (
                <p className="text-xs leading-relaxed text-white/85">{active.subtitle}</p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {isExternal ? (
                <a
                  href={active.targetValue}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleClick}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 text-xs font-extrabold shadow transition ${theme.btn}`}
                >
                  <span>{active.ctaLabel || 'Learn More'}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={handleClick}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 text-xs font-extrabold shadow transition ${theme.btn}`}
                >
                  <span>{active.ctaLabel || 'Shop Now'}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {slotAds.length > 1 && (
            <>
              <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1 opacity-85 transition group-hover:opacity-100">
                <button
                  type="button"
                  onClick={() => setIdx((i) => (i - 1 + slotAds.length) % slotAds.length)}
                  aria-label="Previous ad"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIdx((i) => (i + 1) % slotAds.length)}
                  aria-label="Next ad"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="relative z-20 flex justify-center gap-1.5 pb-2.5">
                {slotAds.map((a, i) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setIdx(i)}
                    aria-label={`Ad ${i + 1}`}
                    className={`h-1.5 rounded-full transition-all ${
                      i === idx % slotAds.length ? 'w-5 bg-white' : 'w-1.5 bg-white/40'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
