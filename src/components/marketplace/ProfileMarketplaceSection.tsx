import React, { useState } from 'react';
import {
  Activity,
  BadgeCheck,
  ChevronRight,
  Layers,
  Package,
  ShoppingBag,
  Star,
  Store,
} from 'lucide-react';
import {
  useMarketplaceIdentity,
  useMarketplaceIdentityActions,
} from '../../services/marketplaceIdentityService';

interface ProfileMarketplaceSectionProps {
  uid?: string | null;
  displayName?: string;
  avatar?: string;
  username?: string;
  isOwner?: boolean;
  className?: string;
}

type SectionTab = 'overview' | 'store' | 'reviews' | 'collections';

export const ProfileMarketplaceSection: React.FC<ProfileMarketplaceSectionProps> = ({
  uid,
  displayName = 'NEXUS Member',
  avatar,
  username,
  isOwner = false,
  className = '',
}) => {
  const identity = useMarketplaceIdentity(uid);
  const actions = useMarketplaceIdentityActions();
  const [activeTab, setActiveTab] = useState<SectionTab>('overview');

  if (!uid || !identity) return null;

  const canShowStore =
    identity.isVerifiedSeller &&
    Boolean(identity.sellerId) &&
    (isOwner || identity.showStoreOnPublicProfile);
  const canShowProducts =
    canShowStore && (isOwner || identity.showProductsOnPublicProfile);
  const canShowReviews = isOwner || identity.showPublicReviews;
  const canShowCollections = isOwner || identity.showShoppingCollections;

  // Hide entire section for external visitors if the owner hid everything & has no store
  if (!isOwner && !canShowStore && !canShowReviews && !canShowCollections) {
    return null;
  }

  return (
    <div
      className={`rounded-2xl border border-slate-200/80 bg-white/80 p-3.5 shadow-sm backdrop-blur-sm dark:border-[#24323B] dark:bg-[#111B21]/90 ${className}`}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#25D366]/15 text-[#25D366]">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-extrabold tracking-tight text-slate-900 dark:text-white">
              Marketplace
            </p>
            <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">
              {identity.isVerifiedSeller
                ? 'Buyer & Verified Seller'
                : 'Verified NEXUS Buyer'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => actions.openMarketplace({ view: 'tab', tab: 'home' })}
          className="inline-flex items-center gap-0.5 rounded-lg bg-[#25D366]/15 px-2.5 py-1 text-[10px] font-bold text-emerald-700 transition hover:bg-[#25D366]/25 dark:text-[#25D366]"
        >
          Open <ChevronRight className="h-3 w-3" />
        </button>
      </div>

      {/* Role-aware pill switcher */}
      <div className="mb-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
            activeTab === 'overview'
              ? 'bg-[#25D366] text-[#0B141A]'
              : 'bg-slate-100 text-slate-600 dark:bg-[#0B141A] dark:text-[#8696A0]'
          }`}
        >
          Activity
        </button>
        {canShowStore && (
          <button
            type="button"
            onClick={() => setActiveTab('store')}
            className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
              activeTab === 'store'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-slate-100 text-slate-600 dark:bg-[#0B141A] dark:text-[#8696A0]'
            }`}
          >
            {isOwner ? 'My Store' : 'Store'}
          </button>
        )}
        {canShowReviews && (
          <button
            type="button"
            onClick={() => setActiveTab('reviews')}
            className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
              activeTab === 'reviews'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-slate-100 text-slate-600 dark:bg-[#0B141A] dark:text-[#8696A0]'
            }`}
          >
            Reviews
          </button>
        )}
        {canShowCollections && (
          <button
            type="button"
            onClick={() => setActiveTab('collections')}
            className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
              activeTab === 'collections'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-slate-100 text-slate-600 dark:bg-[#0B141A] dark:text-[#8696A0]'
            }`}
          >
            Collections
          </button>
        )}
      </div>

      {/* Tab Body */}
      {activeTab === 'store' && canShowStore && identity.sellerId ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => actions.openSellerStore(identity.sellerId!)}
            className="flex w-full items-center justify-between rounded-xl border border-[#25D366]/35 bg-[#25D366]/10 p-3 text-left transition hover:bg-[#25D366]/15"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#25D366]/20 text-[#25D366]">
                {identity.storeLogoUrl ? (
                  <img
                    src={identity.storeLogoUrl}
                    alt={identity.storeName || 'Store'}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Store className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="flex items-center gap-1 truncate text-xs font-bold text-slate-900 dark:text-white">
                  {identity.storeName || 'Verified Store'}
                  <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#25D366]" />
                </p>
                <p className="text-[10px] text-slate-600 dark:text-[#8696A0] tabular-nums">
                  {canShowProducts ? `${identity.storeProductsCount} Products` : 'Products hidden'}
                  {identity.showStoreFollowers || isOwner
                    ? ` • ${identity.storeFollowersCount} Followers`
                    : ''}
                  {identity.storeRatingAvg > 0 ? ` • ★ ${identity.storeRatingAvg.toFixed(1)}` : ''}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-lg bg-[#25D366] px-2.5 py-1 text-[10px] font-bold text-[#0B141A]">
              Visit
            </span>
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => actions.openMarketplace({ view: 'seller_studio' })}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2 text-[11px] font-bold text-slate-700 transition hover:border-[#25D366]/40 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200"
            >
              <Package className="h-3.5 w-3.5 text-[#25D366]" /> Manage My Products & Orders
            </button>
          )}
        </div>
      ) : activeTab === 'reviews' ? (
        <button
          type="button"
          onClick={() => actions.openBuyerProfile({ uid, name: displayName, avatar, username })}
          className="flex w-full items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-left text-xs transition hover:border-sky-400/50 dark:border-[#202C33] dark:bg-[#0B141A]"
        >
          <span className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
            <Star className="h-4 w-4 text-amber-400" />
            {identity.buyerReviewsCount} Public Buyer Review{identity.buyerReviewsCount === 1 ? '' : 's'}
            {canShowStore ? ' • Seller Reviews inside Store' : ''}
          </span>
          <ChevronRight className="h-4 w-4 text-slate-400" />
        </button>
      ) : activeTab === 'collections' ? (
        <button
          type="button"
          onClick={() => actions.openBuyerProfile({ uid, name: displayName, avatar, username })}
          className="flex w-full items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-left text-xs transition hover:border-[#25D366]/50 dark:border-[#202C33] dark:bg-[#0B141A]"
        >
          <span className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
            <Layers className="h-4 w-4 text-[#25D366]" />
            {identity.publicCollectionsCount} Public Shopping Collection
            {identity.publicCollectionsCount === 1 ? '' : 's'}
          </span>
          <ChevronRight className="h-4 w-4 text-slate-400" />
        </button>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => actions.openBuyerProfile({ uid, name: displayName, avatar, username })}
            className="flex items-center justify-between rounded-xl border border-sky-400/30 bg-sky-500/5 p-2.5 text-left transition hover:bg-sky-500/10"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Activity className="h-4 w-4 shrink-0 text-sky-500" />
              <div className="min-w-0">
                <p className="truncate text-[11px] font-bold text-slate-900 dark:text-white">
                  Buyer Profile
                </p>
                <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">
                  {identity.buyerReviewsCount} reviews • {identity.publicCollectionsCount} lists
                </p>
              </div>
            </div>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          </button>

          {canShowStore && identity.sellerId ? (
            <button
              type="button"
              onClick={() => actions.openSellerStore(identity.sellerId!)}
              className="flex items-center justify-between rounded-xl border border-[#25D366]/35 bg-[#25D366]/5 p-2.5 text-left transition hover:bg-[#25D366]/10"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Store className="h-4 w-4 shrink-0 text-[#25D366]" />
                <div className="min-w-0">
                  <p className="flex items-center gap-1 truncate text-[11px] font-bold text-slate-900 dark:text-white">
                    {identity.storeName || 'Seller Store'}
                    <BadgeCheck className="h-3 w-3 shrink-0 text-[#25D366]" />
                  </p>
                  <p className="text-[10px] text-emerald-700 dark:text-[#25D366]">
                    {canShowProducts ? `${identity.storeProductsCount} Products` : 'Visit Store'}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>
          ) : isOwner ? (
            <button
              type="button"
              onClick={() => actions.openMarketplace({ view: 'seller_studio' })}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-left transition hover:border-[#25D366]/40 dark:border-[#202C33] dark:bg-[#0B141A]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Store className="h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-bold text-slate-900 dark:text-white">
                    Become a Seller
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">
                    {identity.sellerStatus === 'pending'
                      ? 'Application pending'
                      : 'VIP eligible'}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
};
