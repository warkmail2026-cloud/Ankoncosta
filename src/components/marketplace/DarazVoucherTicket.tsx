import React, { useEffect, useState } from 'react';
import { Check, Clock, Sparkles, Store, Truck } from 'lucide-react';
import type { MarketplaceCoupon, MarketplaceCurrency } from '../../types/marketplace';
import { formatMarketplacePrice } from '../../services/marketplaceService';

export interface DarazVoucherTicketProps {
  coupon: MarketplaceCoupon & {
    claimed?: boolean;
    remainingClaims?: number;
    percentClaimed?: number;
    storeName?: string;
    isFreeDelivery?: boolean;
    userUsedCount?: number;
    isUsedUpByMe?: boolean;
    status?: 'active' | 'ending_soon' | 'upcoming' | 'expired' | 'paused' | 'depleted';
  };
  currency: MarketplaceCurrency;
  exchangeRate: number;
  serverOffsetMs?: number;
  compact?: boolean;
  claiming?: boolean;
  applied?: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

const ACCENT_MAP: Record<
  NonNullable<MarketplaceCoupon['accentTheme']> | 'teal' | 'expired',
  { stub: string; border: string; text: string; bar: string; btn: string }
> = {
  orange: {
    stub: 'bg-gradient-to-br from-[#F85606] to-[#FF7B2E] text-white',
    border: 'border-orange-200 dark:border-orange-500/30',
    text: 'text-[#F85606] dark:text-orange-400',
    bar: 'bg-[#F85606]',
    btn: 'bg-[#F85606] text-white hover:bg-[#E04E05]',
  },
  emerald: {
    stub: 'bg-gradient-to-br from-[#0D9488] to-[#14B8A6] text-white',
    border: 'border-teal-200 dark:border-teal-500/30',
    text: 'text-teal-700 dark:text-teal-400',
    bar: 'bg-teal-500',
    btn: 'bg-teal-600 text-white hover:bg-teal-700',
  },
  teal: {
    stub: 'bg-gradient-to-br from-[#0D9488] to-[#14B8A6] text-white',
    border: 'border-teal-200 dark:border-teal-500/30',
    text: 'text-teal-700 dark:text-teal-400',
    bar: 'bg-teal-500',
    btn: 'bg-teal-600 text-white hover:bg-teal-700',
  },
  purple: {
    stub: 'bg-gradient-to-br from-[#7C3AED] to-[#9333EA] text-white',
    border: 'border-purple-200 dark:border-purple-500/30',
    text: 'text-purple-700 dark:text-purple-400',
    bar: 'bg-purple-600',
    btn: 'bg-purple-600 text-white hover:bg-purple-700',
  },
  dark: {
    stub: 'bg-gradient-to-br from-[#1E293B] to-[#0F172A] text-white',
    border: 'border-slate-300 dark:border-slate-600',
    text: 'text-slate-800 dark:text-slate-200',
    bar: 'bg-slate-800 dark:bg-slate-300',
    btn: 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900',
  },
  expired: {
    stub: 'bg-slate-400 text-white',
    border: 'border-slate-200 dark:border-slate-700',
    text: 'text-slate-500 dark:text-slate-400',
    bar: 'bg-slate-400',
    btn: 'bg-slate-300 text-slate-600 cursor-not-allowed',
  },
};

function formatRemaining(ms: number): string {
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hrs)}h ${pad(mins)}m`;
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export const DarazVoucherTicket: React.FC<DarazVoucherTicketProps> = ({
  coupon,
  currency,
  exchangeRate,
  serverOffsetMs = 0,
  compact = false,
  claiming = false,
  applied = false,
  actionLabel,
  onAction,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now() + serverOffsetMs);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverOffsetMs]);

  const msToStart = (coupon.startsAtMs || 0) - nowMs;
  const msToEnd = (coupon.endsAtMs || 0) - nowMs;
  const isUpcoming = msToStart > 0 || coupon.status === 'upcoming';
  const isExpired = (coupon.endsAtMs > 0 && msToEnd <= 0) || coupon.status === 'expired';
  const isDepleted = coupon.status === 'depleted' || (coupon.usageLimitTotal > 0 && coupon.usedCount >= coupon.usageLimitTotal);
  const isPaused = coupon.active === false || coupon.status === 'paused';
  const isUsedUp = Boolean(coupon.isUsedUpByMe);
  const isEndingSoon = !isExpired && !isUpcoming && !isPaused && msToEnd > 0 && msToEnd <= 24 * 3600_000;
  const isUnusable = isExpired || isDepleted || isPaused || isUpcoming || isUsedUp;

  const isFreeShip = coupon.isFreeDelivery || coupon.scope === 'free_delivery';
  const accentKey = isExpired || isDepleted || isPaused
    ? 'expired'
    : isFreeShip
      ? 'teal'
      : coupon.accentTheme || (coupon.scope === 'seller' ? 'orange' : coupon.scope === 'category' ? 'purple' : 'orange');
  const style = ACCENT_MAP[accentKey];

  const isPercent = coupon.discountType === 'percent';
  const mainVal = isFreeShip
    ? 'FREE'
    : isPercent
      ? `${coupon.discountValue}%`
      : formatMarketplacePrice(coupon.discountValue, currency, exchangeRate);
  const subVal = isFreeShip ? 'SHIP' : 'OFF';

  const usedPct =
    typeof coupon.percentClaimed === 'number'
      ? Math.min(100, Math.max(0, coupon.percentClaimed))
      : coupon.usageLimitTotal > 0
        ? Math.min(100, Math.round((coupon.usedCount / coupon.usageLimitTotal) * 100))
        : 0;

  const isClaimed = Boolean(coupon.claimed);
  const expiryText = coupon.endsAtMs
    ? new Date(coupon.endsAtMs).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
    : 'Limited time';

  return (
    <div
      className={`relative flex overflow-hidden rounded-xl border bg-white shadow-[0_2px_8px_rgba(0,0,0,0.06)] transition dark:bg-[#111B21] ${
        isExpired ? 'opacity-75 grayscale-[35%]' : 'hover:shadow-[0_4px_14px_rgba(248,86,6,0.14)]'
      } ${style.border} ${compact ? 'min-w-[260px] shrink-0' : 'w-full'}`}
    >
      {/* Left colored stub */}
      <div
        className={`relative flex shrink-0 flex-col items-center justify-center border-r border-dashed border-white/60 px-2.5 text-center ${
          compact ? 'w-[88px] py-3' : 'w-[104px] py-3.5'
        } ${style.stub}`}
      >
        <span className="pointer-events-none absolute -right-2 -top-2 h-4 w-4 rounded-full bg-[#F5F5F5] shadow-inner dark:bg-[#0B141A]" />
        <span className="pointer-events-none absolute -bottom-2 -right-2 h-4 w-4 rounded-full bg-[#F5F5F5] shadow-inner dark:bg-[#0B141A]" />

        <div className="mb-1 opacity-90">
          {coupon.isFreeDelivery || coupon.scope === 'free_delivery' ? (
            <Truck className="h-3.5 w-3.5" />
          ) : coupon.scope === 'seller' ? (
            <Store className="h-3.5 w-3.5" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
        </div>
        <span className={`${compact ? 'text-lg' : 'text-xl'} font-black leading-none tracking-tight tabular-nums`}>
          {mainVal}
        </span>
        <span className="mt-0.5 text-[9.5px] font-extrabold uppercase tracking-wider opacity-95">
          {subVal}
        </span>
      </div>

      {/* Right ticket body */}
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className={`truncate text-[10px] font-extrabold uppercase tracking-wide ${style.text}`}>
              {coupon.badgeText || (coupon.scope === 'seller' ? coupon.storeName || 'Store Voucher' : coupon.scope === 'category' ? 'Category Deal' : 'Platform Voucher')}
            </span>
            {isExpired ? (
              <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-black uppercase text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                Expired
              </span>
            ) : isDepleted ? (
              <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-black uppercase text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                Sold Out
              </span>
            ) : isPaused ? (
              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                Paused
              </span>
            ) : isUsedUp ? (
              <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-black uppercase text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                Used
              </span>
            ) : isUpcoming ? (
              <span className="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 text-[9px] font-black uppercase text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
                Upcoming
              </span>
            ) : isEndingSoon ? (
              <span className="shrink-0 rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black uppercase text-white">
                Ending Soon
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs font-extrabold text-slate-900 dark:text-white">
            {coupon.title || `${coupon.code} Discount`}
          </p>
          <p className="truncate text-[10.5px] text-slate-500 dark:text-[#8696A0] tabular-nums">
            Min. spend {formatMarketplacePrice(coupon.minOrderAmountBdt || 0, currency, exchangeRate)}
            {coupon.maxDiscountBdt ? ` · Cap ${formatMarketplacePrice(coupon.maxDiscountBdt, currency, exchangeRate)}` : ''}
          </p>
        </div>

        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            {!compact && !isExpired && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#202C33]">
                <div className={`h-full rounded-full ${style.bar}`} style={{ width: `${Math.max(6, usedPct)}%` }} />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-slate-400">
              <span className="font-mono font-bold text-slate-600 dark:text-slate-300">{coupon.code}</span>
              {!isExpired && !isDepleted && !isUsedUp && (
                <span className="rounded bg-slate-100 px-1 py-0.5 text-[8.5px] font-bold uppercase text-slate-500 dark:bg-[#202C33] dark:text-slate-300">
                  1× / user
                </span>
              )}
              {isExpired ? (
                <span>Ended {expiryText}</span>
              ) : isUpcoming ? (
                <span className="inline-flex items-center gap-0.5 font-semibold text-sky-600 tabular-nums dark:text-sky-400">
                  <Clock className="h-2.5 w-2.5" /> Starts in {formatRemaining(msToStart)}
                </span>
              ) : coupon.endsAtMs > 0 ? (
                <span className={`inline-flex items-center gap-0.5 font-semibold tabular-nums ${isEndingSoon ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>
                  <Clock className="h-2.5 w-2.5" /> {formatRemaining(msToEnd)}
                </span>
              ) : null}
            </div>
          </div>

          {onAction && (() => {
            const isClaimAction = !actionLabel || actionLabel.trim().toLowerCase() === 'claim';
            const lockedClaimed = isClaimed && isClaimAction;
            return (
              <button
                type="button"
                disabled={claiming || isUnusable || lockedClaimed}
                onClick={() => {
                  if (lockedClaimed || isUnusable || claiming) return;
                  onAction();
                }}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-wide transition disabled:opacity-80 ${
                  applied
                    ? 'border border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : isUnusable
                      ? 'bg-slate-200 text-slate-500 cursor-not-allowed dark:bg-slate-700 dark:text-slate-400'
                      : lockedClaimed
                        ? 'border border-emerald-500/40 bg-emerald-50 text-emerald-700 cursor-not-allowed dark:bg-emerald-500/15 dark:text-emerald-300'
                        : style.btn
                }`}
              >
                {isExpired ? (
                  'Expired'
                ) : isDepleted ? (
                  'Full'
                ) : isPaused ? (
                  'Paused'
                ) : isUsedUp ? (
                  'Used'
                ) : isUpcoming ? (
                  'Soon'
                ) : applied ? (
                  <>
                    <Check className="h-3 w-3" /> Applied
                  </>
                ) : !isClaimAction ? (
                  actionLabel
                ) : claiming ? (
                  '...'
                ) : isClaimed ? (
                  <>
                    <Check className="h-3 w-3" /> Claimed
                  </>
                ) : (
                  'Claim'
                )}
              </button>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
