import React, { useEffect, useState } from 'react';
import { ArrowLeft, BadgeCheck, Heart, MessageCircle, Share2, Star, Store } from 'lucide-react';
import type { MarketplaceCoupon, MarketplaceCurrency, MarketplaceProduct, MarketplaceReview, MarketplaceSeller } from '../../types/marketplace';
import { claimVoucherApi, fetchStoreDetail, fetchVoucherCenter, toggleFollowStore } from '../../services/marketplaceService';
import { MarketplaceProductCard } from './MarketplaceProductCard';
import { DarazVoucherTicket } from './DarazVoucherTicket';

interface MarketplaceStorefrontProps {
  sellerId: string;
  currency: MarketplaceCurrency;
  exchangeRate: number;
  wishlistedIds: string[];
  onBack: () => void;
  onOpenProduct: (productId: string) => void;
  onToggleWishlist: (productId: string) => void;
  onQuickAddCart: (product: MarketplaceProduct) => void;
  onAskSeller: (seller: MarketplaceSeller) => void;
  onToast: (msg: string) => void;
}

export const MarketplaceStorefront: React.FC<MarketplaceStorefrontProps> = ({
  sellerId,
  currency,
  exchangeRate,
  wishlistedIds,
  onBack,
  onOpenProduct,
  onToggleWishlist,
  onQuickAddCart,
  onAskSeller,
  onToast,
}) => {
  const [loading, setLoading] = useState(true);
  const [seller, setSeller] = useState<MarketplaceSeller | null>(null);
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [reviews, setReviews] = useState<MarketplaceReview[]>([]);
  const [coupons, setCoupons] = useState<MarketplaceCoupon[]>([]);
  const [tab, setTab] = useState<'products' | 'reviews' | 'coupons'>('products');
  const [following, setFollowing] = useState(false);
  const [claimedCodes, setClaimedCodes] = useState<string[]>([]);
  const [claimingCode, setClaimingCode] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchStoreDetail(sellerId),
      fetchVoucherCenter().catch(() => null),
    ])
      .then(([res, vRes]) => {
        setSeller(res.seller);
        setProducts(res.products);
        setReviews(res.reviews);
        setCoupons(res.coupons);
        if (vRes?.claimedCodes) {
          setClaimedCodes(vRes.claimedCodes);
        }
      })
      .catch((err) => onToast(err instanceof Error ? err.message : 'Unable to load store.'))
      .finally(() => setLoading(false));
  }, [onToast, sellerId]);

  if (loading) return <div className="p-6"><div className="h-56 animate-pulse rounded-3xl bg-slate-200 dark:bg-[#111B21]" /></div>;
  if (!seller) {
    return (
      <div className="p-10 text-center">
        <p className="text-sm text-slate-500">Store not found.</p>
        <button type="button" onClick={onBack} className="mt-4 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A]">Back</button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 pb-28 md:p-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

      {/* Cover Banner */}
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-[#24323B] dark:bg-[#111B21]">
        <div className="relative h-36 w-full bg-gradient-to-r from-[#064E3B] via-[#0B141A] to-[#065F46] sm:h-48">
          {seller.coverUrl && <img src={seller.coverUrl} alt={seller.storeName} className="h-full w-full object-cover opacity-85" />}
        </div>
        <div className="flex flex-wrap items-end justify-between gap-4 p-5 pt-0">
          <div className="-mt-10 flex items-end gap-4">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-emerald-500/15 text-[#25D366] shadow-md dark:border-[#111B21]">
              {seller.logoUrl ? <img src={seller.logoUrl} alt={seller.storeName} className="h-full w-full object-cover" /> : <Store className="h-8 w-8" />}
            </div>
            <div className="pb-1">
              <div className="flex items-center gap-1.5">
                <h1 className="font-[var(--font-display)] text-xl font-bold text-slate-900 dark:text-white">{seller.storeName}</h1>
                {seller.verifiedBadge && <BadgeCheck className="h-5 w-5 text-[#25D366]" />}
              </div>
              <div className="mt-0.5 flex flex-wrap gap-3 text-xs text-slate-500 dark:text-[#8696A0] tabular-nums">
                <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" /> {seller.ratingAvg > 0 ? seller.ratingAvg.toFixed(1) : 'New'}</span>
                <span>{seller.followersCount} Followers</span>
                <span>{products.length} Products</span>
                {seller.city && <span>{seller.city}</span>}
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await toggleFollowStore(seller.sellerId);
                  setFollowing(res.following);
                  setSeller((prev) => (prev ? { ...prev, followersCount: res.followersCount } : prev));
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Sign in to follow stores.');
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold ${
                following
                  ? 'border-[#25D366] bg-[#25D366]/15 text-emerald-800 dark:text-[#25D366]'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${following ? 'fill-current' : ''}`} /> {following ? 'Following' : 'Follow'}
            </button>
            <button
              type="button"
              onClick={async () => {
                const text = `Check out ${seller.storeName} (${seller.verifiedBadge ? 'Verified Seller' : 'Store'}) on NEXUS Marketplace Pro!`;
                try {
                  if (navigator.share) {
                    await navigator.share({ title: seller.storeName, text, url: window.location.href });
                  } else {
                    await navigator.clipboard.writeText(`${text}\n${window.location.href}`);
                    onToast('Store link copied to share in chat.');
                  }
                } catch {
                  onToast('Share cancelled.');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200"
            >
              <Share2 className="h-3.5 w-3.5" /> Share Store
            </button>
            <button
              type="button"
              onClick={() => onAskSeller(seller)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 text-xs font-bold text-[#0B141A]"
            >
              <MessageCircle className="h-3.5 w-3.5" /> Chat Seller
            </button>
          </div>
        </div>
        {seller.description && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600 dark:border-[#202C33] dark:text-slate-300">{seller.description}</p>}
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        {(['products', 'reviews', 'coupons'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-xl px-4 py-2 text-xs font-bold capitalize ${
              tab === t ? 'bg-[#25D366] text-[#0B141A]' : 'bg-white text-slate-600 border border-slate-200 dark:bg-[#111B21] dark:border-[#24323B] dark:text-slate-300'
            }`}
          >
            {t} {t === 'products' ? `(${products.length})` : t === 'reviews' ? `(${reviews.length})` : `(${coupons.length})`}
          </button>
        ))}
      </div>

      {tab === 'products' ? (
        products.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
            This store has not published any active products yet.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {products.map((p) => (
              <MarketplaceProductCard
                key={p.id}
                product={p}
                currency={currency}
                exchangeRate={exchangeRate}
                wishlisted={wishlistedIds.includes(p.id)}
                onOpen={onOpenProduct}
                onToggleWishlist={onToggleWishlist}
                onQuickAddCart={onQuickAddCart}
              />
            ))}
          </div>
        )
      ) : tab === 'reviews' ? (
        <div className="space-y-3">
          {reviews.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">No store reviews yet.</p>
          ) : (
            reviews.map((r) => (
              <div key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 dark:text-white">{r.buyerName}</span>
                  <span className="text-amber-500">{'★'.repeat(r.rating)}</span>
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{r.comment}</p>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {coupons.length === 0 ? (
            <p className="col-span-full rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">No active store coupons.</p>
          ) : (
            coupons.map((c) => {
              const isClaimed = claimedCodes.some((code) => code.toUpperCase() === c.code.toUpperCase());
              return (
                <DarazVoucherTicket
                  key={c.id}
                  coupon={{
                    ...c,
                    claimed: isClaimed,
                    storeName: seller.storeName,
                  }}
                  currency={currency}
                  exchangeRate={exchangeRate}
                  claiming={claimingCode === c.code}
                  onAction={async () => {
                    if (isClaimed) return;
                    setClaimingCode(c.code);
                    try {
                      const res = await claimVoucherApi(c.code);
                      setClaimedCodes(res.claimedCodes || [...claimedCodes, c.code.toUpperCase()]);
                      onToast(`Store voucher ${c.code} claimed!`);
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : 'Unable to claim voucher.';
                      onToast(msg);
                      if (msg.toLowerCase().includes('already claimed')) {
                        setClaimedCodes((prev) => Array.from(new Set([...prev, c.code.toUpperCase()])));
                      }
                    } finally {
                      setClaimingCode(null);
                    }
                  }}
                />
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
