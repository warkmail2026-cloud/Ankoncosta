import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  ExternalLink,
  Flag,
  Gift,
  Heart,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RotateCcw,
  Scale,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Star,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { auth } from '../../firebase';
import type {
  MarketplaceCurrency,
  MarketplaceProduct,
  MarketplaceProductQuestion,
  MarketplaceReview,
  MarketplaceReviewBreakdown,
  MarketplaceReviewSortFilter,
  MarketplaceSeller,
  MarketplaceSellerPublicContact,
} from '../../types/marketplace';
import {
  answerProductQuestion,
  askProductQuestion,
  fetchProductDetail,
  fetchProductQuestions,
  formatMarketplacePrice,
  recordRecentlyViewed,
  reportMarketplaceProduct,
  reportSuspiciousSeller,
} from '../../services/marketplaceService';
import { MarketplaceProductCard } from './MarketplaceProductCard';
import { MarketplaceImageSlider } from './MarketplaceImageSlider';
import { SellerSocialContactBar } from './SellerSocialContactBar';
import { ProductReviewsSection } from './ProductReviewsSection';

interface MarketplaceProductDetailProps {
  productId: string;
  currency: MarketplaceCurrency;
  exchangeRate: number;
  wishlistedIds: string[];
  comparedIds?: string[];
  myAffiliateCode?: string | null;
  onBack: () => void;
  onOpenProduct: (productId: string) => void;
  onOpenStore: (sellerId: string) => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare?: (product: MarketplaceProduct) => void;
  onAddToCart: (product: MarketplaceProduct, quantity: number, variants: Record<string, string>) => Promise<void>;
  onBuyNow: (product: MarketplaceProduct, quantity: number, variants: Record<string, string>) => Promise<void>;
  onBuyAsGift?: (product: MarketplaceProduct, quantity: number, variants: Record<string, string>) => Promise<void>;
  onAskSeller: (seller: MarketplaceSeller, product: MarketplaceProduct) => void;
  onToast: (msg: string) => void;
}

export const MarketplaceProductDetail: React.FC<MarketplaceProductDetailProps> = ({
  productId,
  currency,
  exchangeRate,
  wishlistedIds,
  comparedIds = [],
  myAffiliateCode = null,
  onBack,
  onOpenProduct,
  onOpenStore,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onBuyNow,
  onBuyAsGift,
  onAskSeller,
  onToast,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [product, setProduct] = useState<MarketplaceProduct | null>(null);
  const [seller, setSeller] = useState<MarketplaceSeller | null>(null);
  const [effectiveContact, setEffectiveContact] = useState<MarketplaceSellerPublicContact | null>(null);
  const [reviews, setReviews] = useState<MarketplaceReview[]>([]);
  const [ratingBreakdown, setRatingBreakdown] = useState<MarketplaceReviewBreakdown | undefined>(undefined);
  const [reviewFilter, setReviewFilter] = useState<MarketplaceReviewSortFilter>('relevant');
  const [related, setRelated] = useState<MarketplaceProduct[]>([]);
  const [frequentlyBought, setFrequentlyBought] = useState<MarketplaceProduct[]>([]);
  const [qty, setQty] = useState(1);
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sellerLogoFailed, setSellerLogoFailed] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reporting, setReporting] = useState(false);
  const [questions, setQuestions] = useState<MarketplaceProductQuestion[]>([]);
  const [questionInput, setQuestionInput] = useState('');
  const [askingQuestion, setAskingQuestion] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [showSellerReportModal, setShowSellerReportModal] = useState(false);
  const [sellerReportReason, setSellerReportReason] = useState('');
  const [reportingSeller, setReportingSeller] = useState(false);

  const reloadReviewsOnly = async (nextFilter: MarketplaceReviewSortFilter) => {
    try {
      const res = await fetchProductDetail(productId, nextFilter);
      setReviews(res.reviews || []);
      setRatingBreakdown(res.ratingBreakdown);
      setProduct(res.product);
      if (res.effectiveContact !== undefined) setEffectiveContact(res.effectiveContact);
    } catch {
      // ignore transient reload failure
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setSellerLogoFailed(false);
    setQty(1);
    setSelectedVariants({});
    setReviewFilter('relevant');
    void recordRecentlyViewed(productId);
    fetchProductDetail(productId, 'relevant')
      .then((res) => {
        if (!active) return;
        setProduct(res.product);
        setSeller(res.seller);
        setEffectiveContact(res.effectiveContact ?? res.product.contactOverride ?? res.seller?.publicContact ?? null);
        setReviews(res.reviews);
        setRatingBreakdown(res.ratingBreakdown);
        setRelated(res.related);
        setFrequentlyBought(res.frequentlyBought);
        // Pre-select first option per variant type
        const initialVars: Record<string, string> = {};
        for (const v of res.product.variants || []) {
          if (!initialVars[v.type]) initialVars[v.type] = v.value;
        }
        setSelectedVariants(initialVars);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load product.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    fetchProductQuestions(productId)
      .then((res) => {
        if (active) setQuestions(res.questions || []);
      })
      .catch(() => {
        if (active) setQuestions([]);
      });
    return () => {
      active = false;
    };
  }, [productId]);

  const variantGroups = useMemo(() => {
    const map = new Map<string, MarketplaceProduct['variants']>();
    for (const v of product?.variants || []) {
      const list = map.get(v.type) || [];
      list.push(v);
      map.set(v.type, list);
    }
    return Array.from(map.entries());
  }, [product]);

  const activePriceDelta = useMemo(() => {
    if (!product) return 0;
    let delta = 0;
    for (const [type, value] of Object.entries(selectedVariants)) {
      const match = product.variants.find((v) => v.type === type && v.value === value);
      if (match?.priceDeltaBdt) delta += match.priceDeltaBdt;
    }
    return delta;
  }, [product, selectedVariants]);

  const handleShare = async () => {
    if (!product) return;
    const text = `${product.name} — ${formatMarketplacePrice(product.sellingPriceBdt, currency, exchangeRate)} on NEXUS Marketplace Pro`;
    try {
      if (navigator.share) {
        await navigator.share({ title: product.name, text, url: window.location.href });
      } else {
        await navigator.clipboard.writeText(`${text}\n${window.location.href}`);
        onToast('Product link copied to clipboard.');
      }
    } catch {
      onToast('Share cancelled.');
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
        <div className="h-8 w-32 animate-pulse rounded-xl bg-slate-200 dark:bg-[#202C33]" />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="aspect-square animate-pulse rounded-3xl bg-slate-200 dark:bg-[#202C33]" />
          <div className="space-y-4">
            <div className="h-8 w-3/4 animate-pulse rounded-xl bg-slate-200 dark:bg-[#202C33]" />
            <div className="h-12 w-1/2 animate-pulse rounded-xl bg-slate-200 dark:bg-[#202C33]" />
            <div className="h-32 w-full animate-pulse rounded-2xl bg-slate-200 dark:bg-[#202C33]" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <p className="text-sm text-rose-500">{error || 'Product not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 rounded-xl bg-[#F85606] px-4 py-2 text-xs font-bold text-white"
        >
          Back to Marketplace
        </button>
      </div>
    );
  }

  const displaySelling = product.sellingPriceBdt + activePriceDelta;
  const displayOriginal = product.originalPriceBdt + activePriceDelta;
  const hasDiscount = product.hasValidDiscount && displayOriginal > displaySelling && product.discountPercent > 0;
  const wishlisted = wishlistedIds.includes(product.id);
  const outOfStock = product.stockQty <= 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 pb-28 md:p-6">
      {/* Top action bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleWishlist(product.id)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              wishlisted
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                : 'border-slate-200 bg-white text-slate-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200'
            }`}
          >
            <Heart className={`h-4 w-4 ${wishlisted ? 'fill-current' : ''}`} />
            {wishlisted ? 'Saved' : 'Wishlist'}
          </button>
          {onToggleCompare && (
            <button
              type="button"
              onClick={() => onToggleCompare(product)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                comparedIds.includes(product.id)
                  ? 'border-[#00A859] bg-[#00A859]/10 text-[#00A859]'
                  : 'border-slate-200 bg-white text-slate-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200'
              }`}
            >
              <Scale className="h-4 w-4" />
              {comparedIds.includes(product.id) ? 'Comparing' : 'Compare'}
            </button>
          )}
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200"
          >
            <Share2 className="h-4 w-4" /> Share
          </button>
          {myAffiliateCode && (
            <button
              type="button"
              onClick={() => {
                const refUrl = `${window.location.origin}/?ref=${encodeURIComponent(myAffiliateCode)}`;
                void navigator.clipboard?.writeText(refUrl).catch(() => {});
                onToast(`Affiliate link copied (${myAffiliateCode})`);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:bg-emerald-500/10 dark:text-[#00D676]"
            >
              Earn Link
            </button>
          )}
          <button
            type="button"
            onClick={() => setReportOpen(true)}
            aria-label="Report Product"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-500 hover:text-rose-500 dark:border-[#2A3942] dark:bg-[#111B21]"
          >
            <Flag className="h-3.5 w-3.5" />
          </button>
          {seller && (
            <button
              type="button"
              onClick={() => onAskSeller(seller, product)}
              className="hidden items-center gap-1.5 rounded-xl bg-[#F85606]/12 px-3 py-2 text-xs font-bold text-[#F85606] sm:inline-flex"
            >
              <MessageCircle className="h-4 w-4" /> Chat Seller
            </button>
          )}
        </div>
      </div>

      {/* Main PDP grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Gallery */}
        <div className="space-y-3 lg:col-span-6">
          <MarketplaceImageSlider
            images={product.images}
            alt={product.name}
            variant="detail"
            enableFullscreen
          />
          {product.videoUrl && (
            <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-[#24323B] dark:bg-[#111B21]">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8696A0]">
                Product Video
              </p>
              <a
                href={product.videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-emerald-700 underline dark:text-[#25D366]"
              >
                Watch product showcase video
              </a>
            </div>
          )}
        </div>

        {/* Buy box (Daraz App Style) */}
        <div className="space-y-3.5 lg:col-span-6">
          {/* Daraz-Style Vivid Orange Pricing Strip */}
          <div className="overflow-hidden rounded-2xl bg-gradient-to-r from-[#F85606] via-[#FF651A] to-[#FF8139] p-4 text-white shadow-[0_10px_28px_rgba(248,86,6,0.28)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2.5 tabular-nums">
                <span className="text-3xl font-black tracking-tight text-white">
                  {formatMarketplacePrice(displaySelling, currency, exchangeRate)}
                </span>
                {hasDiscount && (
                  <>
                    <span className="text-sm font-medium text-white/75 line-through">
                      {formatMarketplacePrice(displayOriginal, currency, exchangeRate)}
                    </span>
                    <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-black text-[#F85606] shadow-sm">
                      -{product.discountPercent}% OFF
                    </span>
                  </>
                )}
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold backdrop-blur-sm ${
                  outOfStock ? 'bg-black/30 text-rose-100' : 'bg-white/20 text-white'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${outOfStock ? 'bg-rose-300' : 'bg-emerald-300'}`} />
                {outOfStock ? 'Out of Stock' : `${product.stockQty} left`}
              </span>
            </div>
            {currency === 'BDT' && (
              <p className="mt-1.5 text-[11px] font-medium text-white/85 tabular-nums">
                Approx. {formatMarketplacePrice(displaySelling, 'USD', exchangeRate)} USD · Live rate ৳{exchangeRate}/$1
              </p>
            )}
          </div>

          {/* Title, Brand, Ratings & Sold Card */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] dark:border-[#24323B] dark:bg-[#111B21]">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {product.brand && (
                <span className="rounded-md bg-[#F85606]/10 px-2 py-0.5 font-extrabold uppercase tracking-wide text-[#F85606]">
                  {product.brand}
                </span>
              )}
              {seller?.isOfficialStore && (
                <span className="rounded-md bg-gradient-to-r from-purple-600 to-indigo-600 px-2 py-0.5 font-extrabold text-white">
                  Mall
                </span>
              )}
              <span className="text-slate-400">SKU: {product.sku}</span>
            </div>
            <h1 className="mt-2 font-[var(--font-display)] text-lg font-extrabold leading-snug text-slate-900 sm:text-xl dark:text-white">
              {product.name}
            </h1>
            {product.shortDescription && (
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{product.shortDescription}</p>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-[#202C33]">
              <div className="flex items-center gap-2 tabular-nums">
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 font-bold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {product.ratingAvg > 0 ? product.ratingAvg.toFixed(1) : 'New'}
                </span>
                <span className="text-slate-500 dark:text-[#8696A0]">
                  {product.reviewCount > 0 ? `${product.reviewCount} ratings` : 'No reviews yet'}
                </span>
                {product.soldCount > 0 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600">|</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{product.soldCount} Sold</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => onToggleWishlist(product.id)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  wishlisted ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-[#202C33]'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${wishlisted ? 'fill-current' : ''}`} />
                {wishlisted ? 'Saved' : 'Save'}
              </button>
            </div>
          </div>

          {/* Variants */}
          {variantGroups.map(([type, options]) => (
            <div key={type} className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8696A0]">
                {type}: <span className="text-slate-900 dark:text-white">{selectedVariants[type] || 'Select'}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {options.map((opt) => {
                  const selected = selectedVariants[type] === opt.value;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedVariants((prev) => ({ ...prev, [type]: opt.value }))}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                        selected
                          ? 'border-[#F85606] bg-[#F85606]/10 text-[#F85606]'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200'
                      }`}
                    >
                      {opt.swatchHex && (
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: opt.swatchHex }}
                        />
                      )}
                      <span>{opt.value}</span>
                      {opt.priceDeltaBdt ? (
                        <span className="text-[10px] opacity-75">
                          +{formatMarketplacePrice(opt.priceDeltaBdt, currency, exchangeRate)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Quantity + Actions */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Quantity</span>
              <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white dark:border-[#2A3942] dark:bg-[#111B21]">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="px-3 py-1.5 text-sm font-bold text-slate-700 dark:text-slate-200"
                >
                  −
                </button>
                <span className="min-w-[2.5rem] text-center text-sm font-bold tabular-nums">{qty}</span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(Math.max(1, product.stockQty), q + 1))}
                  className="px-3 py-1.5 text-sm font-bold text-slate-700 dark:text-slate-200"
                >
                  +
                </button>
              </div>
            </div>

            {product.buyMoreTiers && product.buyMoreTiers.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-[11px] dark:border-emerald-800/40 dark:bg-emerald-950/30">
                <span className="font-extrabold text-emerald-700 dark:text-[#00D676]">Buy More Save More:</span>
                {product.buyMoreTiers.map((tier, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setQty(Math.min(Math.max(1, product.stockQty), tier.minQty))}
                    className="rounded-lg bg-white px-2 py-0.5 font-bold text-slate-800 shadow-xs hover:text-[#00A859] dark:bg-[#111B21] dark:text-slate-100"
                  >
                    Buy {tier.minQty}+ → {tier.discountPercent}% Extra Off
                  </button>
                ))}
              </div>
            )}

            <div className="hidden grid-cols-2 gap-3 sm:grid">
              <button
                type="button"
                disabled={outOfStock || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onAddToCart(product, qty, selectedVariants);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#F85606] bg-[#F85606]/10 px-4 py-3 text-sm font-bold text-[#F85606] transition hover:bg-[#F85606]/20 disabled:opacity-50"
              >
                <ShoppingCart className="h-4 w-4" /> Add to Cart
              </button>
              <button
                type="button"
                disabled={outOfStock || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onBuyNow(product, qty, selectedVariants);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F85606] px-4 py-3 text-sm font-bold text-white shadow-[0_8px_20px_rgba(248,86,6,0.28)] transition hover:bg-[#E54500] disabled:opacity-50"
              >
                Buy Now
              </button>
            </div>
            {onBuyAsGift && product.isGiftEligible !== false && (
              <button
                type="button"
                disabled={outOfStock || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onBuyAsGift(product, qty, selectedVariants);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-pink-300 bg-pink-50 py-2.5 text-xs font-extrabold text-pink-700 hover:bg-pink-100 disabled:opacity-50 dark:border-pink-500/30 dark:bg-pink-500/10 dark:text-pink-300"
              >
                <Gift className="h-4 w-4" /> Send as Gift (with Gift Wrap Option)
              </button>
            )}
          </div>

          {/* Daraz-Style Delivery, Returns & Warranty Card */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.04)] dark:border-[#24323B] dark:bg-[#111B21]">
            <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 dark:border-[#202C33] dark:bg-[#0B141A] dark:text-[#8696A0]">
              Delivery &amp; Service
            </div>
            <div className="divide-y divide-slate-100 text-xs dark:divide-[#202C33]">
              <div className="flex items-start gap-3 px-4 py-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-[#F85606] dark:bg-[#F85606]/15">
                  <Truck className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-900 dark:text-white">Standard Delivery</p>
                    <span className="font-extrabold text-[#F85606] tabular-nums">
                      {product.freeDeliveryEligible
                        ? 'FREE'
                        : formatMarketplacePrice(product.deliveryFeeBdt, currency, exchangeRate)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8696A0]">
                    Estimated arrival: {product.estimatedDeliveryDays || '2–5 business days'} · Cash on Delivery available
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 px-4 py-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                  <RotateCcw className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-900 dark:text-white">
                    {product.returnPolicyDays > 0 ? `${product.returnPolicyDays}-Day Free Returns` : 'Non-returnable'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8696A0]">
                    {product.returnPolicyDays > 0
                      ? 'Easy step-by-step return with doorstep pickup or drop-off'
                      : 'Change of mind is not applicable for this item'}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 px-4 py-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-900 dark:text-white">Authenticity &amp; Warranty</p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8696A0]">
                    {product.warrantyInfo || '100% Authentic · Verified seller warranty protection'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Seller Information & Contact Seller */}
          {seller && (() => {
            const pc = seller.publicContact;
            const safeMailto = pc?.email
              ? `mailto:${encodeURIComponent(pc.email)}?subject=${encodeURIComponent(`Product Inquiry: ${product.name} (${product.id})`)}&body=${encodeURIComponent(`Hello ${seller.storeName},\n\nI have a question about "${product.name}" (ID: ${product.id}).\n`)}`
              : '';
            const waDigits = pc?.whatsappNumber ? pc.whatsappNumber.replace(/\D/g, '') : '';
            const safeWhatsapp = waDigits.length >= 8
              ? `https://wa.me/${waDigits}?text=${encodeURIComponent(`Hello ${seller.storeName}, I am interested in "${product.name}" (ID: ${product.id}) on NEXUS Marketplace.`)}`
              : '';
            let safeMessenger = '';
            if (pc?.messengerLink) {
              try {
                const parsed = new URL(pc.messengerLink);
                const allowedHosts = ['m.me', 'messenger.com', 'www.messenger.com', 'facebook.com', 'www.facebook.com', 'fb.me'];
                if (parsed.protocol === 'https:' && allowedHosts.includes(parsed.hostname.toLowerCase())) {
                  safeMessenger = parsed.toString();
                }
              } catch {
                safeMessenger = '';
              }
            }
            const safeTel = pc?.phone ? `tel:${pc.phone.replace(/[^\d+]/g, '')}` : '';
            const showNexusChat = pc ? pc.nexusChatEnabled : true;
            const contactVerified = Boolean(seller.verifiedBadge || pc?.verificationStatus === 'verified');

            return (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.03)] dark:border-[#24323B] dark:bg-[#111B21]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenStore(seller.sellerId)}
                    className="flex min-w-0 items-center gap-3 text-left"
                  >
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-[#32E36E]">
                      {seller.logoUrl && !sellerLogoFailed ? (
                        <img
                          src={seller.logoUrl}
                          alt={seller.storeName}
                          referrerPolicy="no-referrer"
                          onError={() => setSellerLogoFailed(true)}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Store className="h-5 w-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-slate-900 dark:text-white">{seller.storeName}</span>
                        {contactVerified && (
                          <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-[#32E36E]" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        {contactVerified ? 'Verified Seller' : 'Marketplace Seller'}
                        {seller.city ? ` • ${seller.city}` : ''}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenStore(seller.sellerId)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-emerald-500 hover:text-emerald-700 dark:border-[#2A3942] dark:text-slate-200"
                  >
                    Visit Store
                  </button>
                </div>

                {/* Seller Stats Strip */}
                <div className="grid grid-cols-4 gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-center dark:bg-[#0B141A]">
                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {seller.ratingAvg > 0 ? `${seller.ratingAvg.toFixed(1)}★` : 'New'}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">Rating</p>
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">{seller.totalProductsCount}</p>
                    <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">Products</p>
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">{seller.followersCount}</p>
                    <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">Followers</p>
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-emerald-700 dark:text-[#32E36E]">
                      {seller.responseRatePercent || 98}%
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">Response</p>
                  </div>
                </div>

                {pc?.storeAddress && (
                  <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span>{pc.storeAddress}</span>
                  </div>
                )}

                {/* Contact Seller Actions */}
                <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-[#24323B]">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                      Contact Seller
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSellerReportReason('');
                        setShowSellerReportModal(true);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Flag className="h-3 w-3" /> Report Seller
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {showNexusChat && (
                      <button
                        type="button"
                        onClick={() => onAskSeller(seller, product)}
                        className="inline-flex flex-1 min-w-[130px] items-center justify-center gap-1.5 rounded-xl bg-[#0B3E2E] px-3 py-2.5 text-xs font-bold text-white transition hover:bg-[#06281E]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" /> NEXUS Chat
                      </button>
                    )}
                    {safeWhatsapp && (
                      <a
                        href={safeWhatsapp}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-1 min-w-[130px] items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] px-3 py-2.5 text-xs font-bold text-white transition hover:bg-[#15803D]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                      </a>
                    )}
                    {safeMessenger && (
                      <a
                        href={safeMessenger}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-1 min-w-[130px] items-center justify-center gap-1.5 rounded-xl bg-[#0084FF] px-3 py-2.5 text-xs font-bold text-white transition hover:bg-[#006FE6]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Messenger
                      </a>
                    )}
                    {safeMailto && (
                      <a
                        href={safeMailto}
                        className="inline-flex flex-1 min-w-[130px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 transition hover:border-emerald-500 hover:text-emerald-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
                      >
                        <Mail className="h-3.5 w-3.5" /> Email Seller
                      </a>
                    )}
                    {safeTel && (
                      <a
                        href={safeTel}
                        className="inline-flex flex-1 min-w-[120px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 transition hover:border-emerald-500 hover:text-emerald-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
                      >
                        <Phone className="h-3.5 w-3.5" /> Call Seller
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Description & Technical Specs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21] lg:col-span-7">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Full Description</h2>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {product.fullDescription || product.shortDescription || 'No detailed description provided by seller.'}
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21] lg:col-span-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Specifications</h2>
          {Object.keys(product.specifications || {}).length === 0 ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-[#8696A0]">Standard manufacturer specifications.</p>
          ) : (
            <dl className="mt-3 divide-y divide-slate-100 text-xs dark:divide-[#202C33]">
              {Object.entries(product.specifications).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2">
                  <dt className="text-slate-500 dark:text-[#8696A0]">{k}</dt>
                  <dd className="text-right font-semibold text-slate-900 dark:text-slate-100">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      </div>

      {/* Seller Official Social Media & Contact Channels (Below Product Information) */}
      <SellerSocialContactBar
        seller={seller}
        product={product}
        effectiveContact={effectiveContact}
        onOpenStore={onOpenStore}
        onAskSeller={onAskSeller}
        onReportSeller={() => {
          setSellerReportReason('');
          setShowSellerReportModal(true);
        }}
      />

      {/* Ratings Summary, Sub-Ratings, Media & Verified Customer Reviews */}
      <ProductReviewsSection
        reviews={reviews}
        breakdown={ratingBreakdown}
        soldCount={product.soldCount}
        currentUid={auth.currentUser?.uid}
        activeFilter={reviewFilter}
        onFilterChange={(next) => {
          setReviewFilter(next);
          void reloadReviewsOnly(next);
        }}
        onReviewsChanged={setReviews}
        onRefreshProduct={() => void reloadReviewsOnly(reviewFilter)}
        onToast={onToast}
      />

      {/* Questions & Answers (Daraz-style Q&A) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Questions About This Product ({questions.length})
          </h2>
          <span className="text-xs text-slate-500 dark:text-[#8696A0]">Answered by the verified seller or admin</span>
        </div>

        <form
          className="mt-3 flex flex-col gap-2 sm:flex-row"
          onSubmit={async (e) => {
            e.preventDefault();
            const clean = questionInput.trim();
            if (clean.length < 5) {
              onToast('Please enter a question (at least 5 characters).');
              return;
            }
            setAskingQuestion(true);
            try {
              const res = await askProductQuestion(product.id, clean);
              setQuestions((prev) => [res.question, ...prev]);
              setQuestionInput('');
              onToast('Question posted! The seller has been notified.');
            } catch (err) {
              onToast(err instanceof Error ? err.message : 'Unable to post question.');
            } finally {
              setAskingQuestion(false);
            }
          }}
        >
          <input
            value={questionInput}
            onChange={(e) => setQuestionInput(e.target.value)}
            maxLength={500}
            placeholder="Ask about warranty, size, authenticity, or delivery..."
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-white"
          />
          <button
            type="submit"
            disabled={askingQuestion || questionInput.trim().length < 5}
            className="rounded-xl bg-[#F85606] px-4 py-2 text-xs font-bold text-white hover:bg-[#E54500] disabled:opacity-50"
          >
            {askingQuestion ? 'Posting...' : 'Ask Question'}
          </button>
        </form>

        {questions.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500 dark:text-[#8696A0]">
            No questions asked yet. Ask the seller anything before ordering.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-[#202C33]">
            {questions.map((q) => (
              <div key={q.id} className="space-y-2 py-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded bg-[#F85606]/15 text-[10px] font-extrabold text-[#F85606]">Q</span>
                    {q.question}
                  </p>
                  <span className="shrink-0 text-[10px] text-slate-400">
                    {q.askerName} · {new Date(q.createdAtMs).toLocaleDateString()}
                  </span>
                </div>
                {q.answer ? (
                  <p className="rounded-xl bg-slate-50 px-3 py-2 text-slate-700 dark:bg-[#0B141A] dark:text-slate-200">
                    <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded bg-emerald-500/15 text-[10px] font-extrabold text-emerald-700 dark:text-[#25D366]">A</span>
                    {q.answer}
                    <span className="ml-2 text-[10px] text-slate-400">
                      — {q.answeredByName || seller?.storeName || 'Seller'}
                    </span>
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <input
                      value={replyDrafts[q.id] || ''}
                      onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      placeholder="Seller / Admin reply..."
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] outline-none dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <button
                      type="button"
                      disabled={replyingId === q.id || (replyDrafts[q.id] || '').trim().length < 2}
                      onClick={async () => {
                        setReplyingId(q.id);
                        try {
                          const res = await answerProductQuestion(product.id, q.id, (replyDrafts[q.id] || '').trim());
                          setQuestions((prev) => prev.map((x) => (x.id === q.id ? res.question : x)));
                          setReplyDrafts((prev) => ({ ...prev, [q.id]: '' }));
                          onToast('Answer published.');
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : 'Only the seller or admin can answer.');
                        } finally {
                          setReplyingId(null);
                        }
                      }}
                      className="rounded-lg border border-[#25D366]/40 bg-[#25D366]/10 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 disabled:opacity-50 dark:text-[#25D366]"
                    >
                      {replyingId === q.id ? 'Sending...' : 'Reply'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Frequently Bought Together */}
      {frequentlyBought.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Frequently Bought Together</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {frequentlyBought.map((p) => (
              <MarketplaceProductCard
                key={p.id}
                product={p}
                currency={currency}
                exchangeRate={exchangeRate}
                wishlisted={wishlistedIds.includes(p.id)}
                onOpen={onOpenProduct}
                onToggleWishlist={onToggleWishlist}
                onQuickAddCart={(prod) => void onAddToCart(prod, 1, {})}
              />
            ))}
          </div>
        </section>
      )}

      {/* Related products */}
      {related.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Related Products</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {related.map((p) => (
              <MarketplaceProductCard
                key={p.id}
                product={p}
                currency={currency}
                exchangeRate={exchangeRate}
                wishlisted={wishlistedIds.includes(p.id)}
                onOpen={onOpenProduct}
                onToggleWishlist={onToggleWishlist}
                onQuickAddCart={(prod) => void onAddToCart(prod, 1, {})}
              />
            ))}
          </div>
        </section>
      )}

      {/* Sticky Mobile Daraz-Style Bottom Action Bar */}
      <div className="fixed bottom-16 left-0 right-0 z-[105] flex items-center gap-2 border-t border-slate-200/90 bg-white/98 px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-6px_20px_rgba(15,23,42,0.1)] backdrop-blur-md sm:hidden dark:border-[#24323B] dark:bg-[#111B21]/98">
        {seller && (
          <div className="flex items-center gap-1 pr-1">
            <button
              type="button"
              onClick={() => onOpenStore(seller.sellerId)}
              className="flex min-w-[44px] flex-col items-center gap-0.5 rounded-lg px-1.5 py-1 text-[10px] font-bold text-slate-600 active:bg-slate-100 dark:text-slate-300 dark:active:bg-[#202C33]"
            >
              <Store className="h-[18px] w-[18px] text-[#F85606]" />
              <span>Store</span>
            </button>
            <button
              type="button"
              onClick={() => onAskSeller(seller, product)}
              className="flex min-w-[44px] flex-col items-center gap-0.5 rounded-lg px-1.5 py-1 text-[10px] font-bold text-slate-600 active:bg-slate-100 dark:text-slate-300 dark:active:bg-[#202C33]"
            >
              <MessageCircle className="h-[18px] w-[18px] text-[#0D9488]" />
              <span>Chat</span>
            </button>
          </div>
        )}
        <button
          type="button"
          disabled={outOfStock || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onBuyNow(product, qty, selectedVariants);
            } finally {
              setBusy(false);
            }
          }}
          className="flex-1 rounded-xl bg-gradient-to-r from-[#F85606] to-[#FF7A2F] py-2.5 text-xs font-extrabold text-white shadow-md shadow-orange-500/25 active:scale-[0.98] disabled:opacity-50"
        >
          Buy Now
        </button>
        <button
          type="button"
          disabled={outOfStock || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onAddToCart(product, qty, selectedVariants);
            } finally {
              setBusy(false);
            }
          }}
          className="flex-1 rounded-xl bg-gradient-to-r from-[#FFB300] to-[#FFC933] py-2.5 text-xs font-extrabold text-slate-900 shadow-sm active:scale-[0.98] disabled:opacity-50"
        >
          Add to Cart
        </button>
      </div>

      {reportOpen && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto ios-scroll rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Report Product</h3>
              <button type="button" onClick={() => setReportOpen(false)} className="rounded-lg p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Flag counterfeit items, misleading pricing, or policy violations for Admin Fraud Review.
            </p>
            <textarea
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Describe the issue (min 5 characters)..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs outline-none dark:border-[#2A3942] dark:bg-[#0B141A]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold dark:border-[#2A3942]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reporting || reportReason.trim().length < 5}
                onClick={async () => {
                  setReporting(true);
                  try {
                    await reportMarketplaceProduct(product.id, reportReason.trim());
                    setReportOpen(false);
                    setReportReason('');
                    onToast('Product report submitted to Marketplace Fraud Desk.');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Unable to submit report.');
                  } finally {
                    setReporting(false);
                  }
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {reporting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showSellerReportModal && seller && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto ios-scroll rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Report Suspicious Seller</h3>
              <button type="button" onClick={() => setShowSellerReportModal(false)} className="rounded-lg p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">
              Report fake contact info, off-platform scam attempts, or suspicious activity for <span className="font-semibold text-slate-700 dark:text-slate-200">{seller.storeName}</span>.
            </p>
            <textarea
              rows={3}
              value={sellerReportReason}
              onChange={(e) => setSellerReportReason(e.target.value)}
              placeholder="Describe what happened (min 4 characters)..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs outline-none dark:border-[#2A3942] dark:bg-[#0B141A]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSellerReportModal(false)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold dark:border-[#2A3942]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reportingSeller || sellerReportReason.trim().length < 4}
                onClick={async () => {
                  setReportingSeller(true);
                  try {
                    await reportSuspiciousSeller(seller.sellerId, sellerReportReason.trim());
                    setShowSellerReportModal(false);
                    setSellerReportReason('');
                    onToast('Seller report sent to Admin Fraud Review.');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Unable to submit seller report.');
                  } finally {
                    setReportingSeller(false);
                  }
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {reportingSeller ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
