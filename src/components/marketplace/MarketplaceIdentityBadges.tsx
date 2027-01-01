import React from 'react';
import { BadgeCheck, ShoppingBag, Store } from 'lucide-react';
import type { MarketplacePublicIdentity } from '../../types/marketplace';
import {
  useMarketplaceIdentity,
  useMarketplaceIdentityActions,
} from '../../services/marketplaceIdentityService';

interface MarketplaceIdentityBadgesProps {
  uid?: string | null;
  displayName?: string;
  avatar?: string;
  username?: string;
  identityOverride?: MarketplacePublicIdentity | null;
  size?: 'xs' | 'sm' | 'md';
  compact?: boolean;
  forceShowHidden?: boolean;
  stopPropagation?: boolean;
  className?: string;
}

export const MarketplaceIdentityBadges: React.FC<MarketplaceIdentityBadgesProps> = ({
  uid,
  displayName = 'NEXUS Member',
  avatar,
  username,
  identityOverride,
  size = 'sm',
  compact = false,
  forceShowHidden = false,
  stopPropagation = true,
  className = '',
}) => {
  const hookIdentity = useMarketplaceIdentity(identityOverride ? null : uid);
  const identity = identityOverride ?? hookIdentity;
  const actions = useMarketplaceIdentityActions();

  if (!identity || !uid) return null;

  const canShowBuyer = identity.isBuyer && (forceShowHidden || identity.showBuyerBadge);
  const canShowSeller =
    identity.isVerifiedSeller &&
    Boolean(identity.sellerId) &&
    (forceShowHidden || identity.showSellerBadge);

  if (!canShowBuyer && !canShowSeller) return null;

  const sizeClass =
    size === 'xs'
      ? 'px-1.5 py-[1px] text-[9px] gap-0.5'
      : size === 'md'
      ? 'px-2.5 py-1 text-[11px] gap-1.5'
      : 'px-2 py-0.5 text-[10px] gap-1';

  const iconClass = size === 'xs' ? 'w-2.5 h-2.5' : size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3';

  return (
    <span className={`inline-flex flex-wrap items-center gap-1 align-middle ${className}`}>
      {canShowSeller && (
        <button
          type="button"
          title={`Open ${identity.storeName || displayName}'s Verified Seller Store`}
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            if (identity.sellerId) actions.openSellerStore(identity.sellerId);
          }}
          className={`inline-flex items-center rounded-full border border-[#25D366]/45 bg-[#25D366]/15 font-bold uppercase tracking-wide text-emerald-700 transition hover:scale-[1.03] hover:bg-[#25D366]/25 active:scale-[0.98] dark:border-[#25D366]/50 dark:bg-[#25D366]/15 dark:text-[#25D366] ${sizeClass}`}
        >
          <BadgeCheck className={`${iconClass} shrink-0`} />
          <span>{compact ? 'SELLER' : 'VERIFIED SELLER'}</span>
        </button>
      )}
      {canShowBuyer && !compact && (
        <button
          type="button"
          title={`Open ${displayName}'s Public Buyer Profile`}
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            actions.openBuyerProfile({ uid, name: displayName, avatar, username });
          }}
          className={`inline-flex items-center rounded-full border border-sky-400/40 bg-sky-500/10 font-bold uppercase tracking-wide text-sky-700 transition hover:scale-[1.03] hover:bg-sky-500/20 active:scale-[0.98] dark:border-sky-400/35 dark:bg-sky-500/12 dark:text-sky-300 ${sizeClass}`}
        >
          <ShoppingBag className={`${iconClass} shrink-0`} />
          <span>BUYER</span>
        </button>
      )}
      {canShowBuyer && compact && !canShowSeller && (
        <button
          type="button"
          title={`Open ${displayName}'s Public Buyer Profile`}
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            actions.openBuyerProfile({ uid, name: displayName, avatar, username });
          }}
          className={`inline-flex items-center rounded-full border border-sky-400/35 bg-sky-500/10 font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300 ${sizeClass}`}
        >
          <Store className={`${iconClass} shrink-0 hidden`} />
          <ShoppingBag className={`${iconClass} shrink-0`} />
          <span>BUYER</span>
        </button>
      )}
    </span>
  );
};
