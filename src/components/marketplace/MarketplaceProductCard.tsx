import React from 'react';
import { BadgeCheck, Heart, MessageCircle, ShoppingCart, Star, Truck } from 'lucide-react';
import type { MarketplaceCurrency, MarketplaceProduct } from '../../types/marketplace';
import { formatMarketplacePrice } from '../../services/marketplaceService';
import { MarketplaceImageSlider } from './MarketplaceImageSlider';

interface MarketplaceProductCardProps {
  product: MarketplaceProduct;
  currency: MarketplaceCurrency;
  exchangeRate: number;
  wishlisted?: boolean;
  showSoldBar?: boolean;
  onOpen: (productId: string) => void;
  onToggleWishlist?: (productId: string) => void;
  onQuickAddCart?: (product: MarketplaceProduct) => void;
  onChatSeller?: (product: MarketplaceProduct) => void;
}

export const MarketplaceProductCard: React.FC<MarketplaceProductCardProps> = ({
  product,
  currency,
  exchangeRate,
  wishlisted = false,
  showSoldBar = false,
  onOpen,
  onToggleWishlist,
  onQuickAddCart,
  onChatSeller,
}) => {
  const hasDiscount = product.hasValidDiscount && product.discountPercent > 0 && product.originalPriceBdt > product.sellingPriceBdt;
  const outOfStock = product.stockQty <= 0 || product.status === 'out_of_stock';
  const totalForBar = Math.max(1, product.soldCount + product.stockQty);
  const soldPct = Math.min(96, Math.max(8, Math.round((product.soldCount / totalForBar) * 100)));

  return (
    <article
      className="group relative flex flex-col overflow-hidden rounded-xl border border-slate-200/70 bg-white transition-all duration-200 hover:-translate-y-0.5 hover:border-[#F85606]/50 hover:shadow-[0_8px_22px_rgba(248,86,6,0.12)] dark:border-[#24323B] dark:bg-[#111B21] dark:hover:border-[#F85606]/60"
    >
      {/* Fixed 1:1 swipeable slider frame for consistent catalog rhythm */}
      <div className="relative w-full overflow-hidden">
        <MarketplaceImageSlider
          images={product.images}
          alt={product.name}
          variant="card"
          onCardClick={() => onOpen(product.id)}
          topLeftOverlay={
            hasDiscount ? (
              <span className="pointer-events-none absolute left-2 top-2 z-10 rounded-md bg-[#F85606] px-1.5 py-0.5 text-[10px] font-bold tracking-tight text-white shadow-sm tabular-nums">
                -{product.discountPercent}%
              </span>
            ) : undefined
          }
          fullOverlay={
            outOfStock ? (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/55">
                <span className="rounded-md bg-black/80 px-2.5 py-1 text-[11px] font-semibold text-white">
                  Out of Stock
                </span>
              </div>
            ) : undefined
          }
        />

        {onToggleWishlist && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWishlist(product.id);
            }}
            aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
            className={`absolute right-2 top-2 z-20 flex h-7 w-7 items-center justify-center rounded-full border backdrop-blur-sm transition ${
              wishlisted
                ? 'border-[#F85606]/40 bg-[#F85606] text-white'
                : 'border-slate-200/80 bg-white/90 text-slate-600 hover:text-[#F85606] dark:border-white/10 dark:bg-[#0B141A]/75 dark:text-slate-200'
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${wishlisted ? 'fill-current' : ''}`} />
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col p-2.5">
        <button
          type="button"
          onClick={() => onOpen(product.id)}
          className="text-left"
        >
          <h3 className="line-clamp-2 min-h-[2.5em] text-[12.5px] font-medium leading-snug text-slate-800 dark:text-slate-100">
            {product.name}
          </h3>
        </button>

        {/* Price block */}
        <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5 tabular-nums">
          <span className="text-[15.5px] font-extrabold tracking-tight text-[#F85606]">
            {formatMarketplacePrice(product.sellingPriceBdt, currency, exchangeRate)}
          </span>
          {hasDiscount && (
            <span className="text-[11px] text-slate-400 line-through dark:text-slate-500">
              {formatMarketplacePrice(product.originalPriceBdt, currency, exchangeRate)}
            </span>
          )}
        </div>

        {showSoldBar && (
          <div className="mt-1.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-orange-100 dark:bg-[#202C33]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#F85606] to-[#FF8A00]"
                style={{ width: `${soldPct}%` }}
              />
            </div>
            <p className="mt-0.5 text-[10px] font-semibold text-slate-500 tabular-nums dark:text-[#8696A0]">
              {product.soldCount > 0 ? `${product.soldCount} sold` : `${product.stockQty} left`}
            </p>
          </div>
        )}

        {/* Rating, store & sold */}
        <div className="mt-1.5 flex items-center justify-between gap-1 text-[10.5px] text-slate-500 dark:text-[#8696A0] tabular-nums">
          <span className="inline-flex items-center gap-0.5">
            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {product.ratingAvg > 0 ? product.ratingAvg.toFixed(1) : 'New'}
            </span>
            {product.reviewCount > 0 && <span>({product.reviewCount})</span>}
          </span>
          {!showSoldBar && (
            <span className="truncate">
              {product.soldCount > 0 ? `${product.soldCount} sold` : product.sellerIsOfficial ? 'Official' : ''}
            </span>
          )}
        </div>

        {/* Footer line: store/delivery hint + quick add */}
        <div className="mt-auto flex items-center justify-between gap-1.5 pt-2">
          {product.freeDeliveryEligible ? (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
              <Truck className="h-3 w-3" /> Free
            </span>
          ) : (
            <span className="inline-flex min-w-0 items-center gap-0.5 text-[10px] text-slate-500 dark:text-[#8696A0]">
              <span className="truncate">{product.sellerStoreName}</span>
              {(product.sellerVerified || product.sellerIsOfficial) && (
                <BadgeCheck className="h-3 w-3 shrink-0 text-[#F85606]" />
              )}
            </span>
          )}

          <div className="flex shrink-0 items-center gap-1">
            {onChatSeller && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChatSeller(product);
                }}
                aria-label={`Chat with ${product.sellerStoreName}`}
                title={`Chat with ${product.sellerStoreName}`}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-orange-200 bg-orange-50/70 text-[#F85606] transition hover:bg-[#F85606] hover:text-white dark:border-[#F85606]/30 dark:bg-[#F85606]/10 dark:hover:bg-[#F85606] dark:hover:text-white"
              >
                <MessageCircle className="h-3.5 w-3.5" />
              </button>
            )}
            {onQuickAddCart && !outOfStock && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickAddCart(product);
                }}
                aria-label={`Add ${product.name} to cart`}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[#F85606]/10 px-2 text-[10.5px] font-bold text-[#F85606] transition hover:bg-[#F85606] hover:text-white dark:bg-[#F85606]/15 dark:hover:bg-[#F85606] dark:hover:text-white"
              >
                <ShoppingCart className="h-3 w-3" />
                <span>Add</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
